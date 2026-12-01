"""
Live Alex — full-duplex, open-source voice interview over a WebSocket.
A free replacement for the Gemini Live blueprint in docs/alex-interviewer.md (§3, Blueprint 1/2):

    browser mic (PCM16 16 kHz) ──► Silero VAD endpointing + barge-in
                                   ──► faster-whisper STT (local)
                                   ──► Alex (interviewer.chat on Groq, intent-aware)
                                   ──► Kokoro-82M TTS, streamed sentence by sentence ──► browser speaker
                       + ECAPA voice verification of every answer (anti-impersonation)

Protocol
  client → server
    text   {"type":"start", session_id, company, role, questions[], jd_text, candidate_name, silence_ms?, voice?}
    binary PCM16 little-endian mono 16 kHz microphone frames (any size)
    text   {"type":"text", "text": "..."}                typed answer (fallback input)
    text   {"type":"context", "code": "...", "language": "python"}   latest editor contents
    text   {"type":"playback", "playing": bool}          is Alex audio currently audible?
    text   {"type":"mic", "enabled": bool}
    text   {"type":"end"}
  server → client
    {"type":"ready", ...status}             {"type":"vad", "speaking": bool}
    {"type":"barge_in"}                     candidate interrupted Alex → stop playback now
    {"type":"transcript", "text", "merged"} {"type":"thinking"}
    {"type":"alex", "kind": "start"|"turn", ...ChatResponse fields, "user_text", "voice_check"}
    {"type":"tts_start", "id", "sample_rate"}  + binary PCM16 frames  +  {"type":"tts_end", "id", "interrupted"}
    {"type":"error", "message"}
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections import deque
from typing import Optional

import numpy as np
from fastapi import WebSocket, WebSocketDisconnect

import interviewer
from services import voice_biometrics_service as voice_bio
from services import voice_models

logger = logging.getLogger(__name__)

SR = voice_models.SAMPLE_RATE
VAD_WINDOW = 512                      # Silero needs 512-sample windows at 16 kHz (32 ms)
PREROLL_WINDOWS = 10                  # keep ~320 ms before speech onset
DEFAULT_SILENCE_MS = 1300             # end-of-answer pause (interview answers have thinking pauses)
MIN_UTTERANCE_S = 0.35
MAX_UTTERANCE_S = 90.0
START_PROB, START_WINDOWS = 0.5, 3            # normal speech onset (~100 ms)
BARGE_PROB, BARGE_WINDOWS = 0.8, 9            # stricter while Alex is audible (~290 ms) — resists echo
END_PROB = 0.35
TTS_CHUNK_BYTES = voice_models.TTS_SAMPLE_RATE * 2 // 4   # 250 ms of PCM16 per frame

# Keep this SHORT: long prompts make distil-whisper stop early and drop the end of answers.
WHISPER_PROMPT = "A software engineering interview answer."


def transcribe(audio: np.ndarray) -> str:
    segments, _ = voice_models.get_whisper().transcribe(
        audio, beam_size=1, language="en", vad_filter=False,
        condition_on_previous_text=False, initial_prompt=WHISPER_PROMPT,
    )
    texts = []
    for seg in segments:
        # Drop Whisper's classic hallucinations on noise ("Thank you.", "Bye.").
        if seg.no_speech_prob > 0.6 and seg.avg_logprob < -1.0:
            continue
        texts.append(seg.text.strip())
    return " ".join(t for t in texts if t).strip()


def split_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    out: list[str] = []
    for p in parts:
        p = p.strip()
        if not p:
            continue
        # Merge very short fragments so prosody stays natural.
        if out and len(out[-1]) < 25:
            out[-1] = f"{out[-1]} {p}"
        else:
            out.append(p)
    return out


class LiveInterviewSession:
    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.send_lock = asyncio.Lock()
        self.closed = False

        # interview state
        self.session_id = f"live-{int(time.time() * 1000)}"
        self.company = self.role = self.jd_text = ""
        self.questions: list[str] = []
        self.asked: list[str] = []
        self.current_q = ""
        self.history: list[dict] = []
        self.code = self.code_language = ""
        self.voice = voice_models.DEFAULT_TTS_VOICE
        self.silence_ms = DEFAULT_SILENCE_MS
        self.started = False

        # audio / VAD state
        self.vad = voice_models.new_vad_model()
        self.mic_enabled = True
        self.buf = np.zeros(0, dtype=np.float32)
        self.preroll: deque[np.ndarray] = deque(maxlen=PREROLL_WINDOWS)
        self.in_speech = False
        self.onset_count = 0
        self.speech: list[np.ndarray] = []
        self.speech_samples = 0
        self.silence_samples = 0

        # turn pipeline
        self.playing = False                 # client says Alex audio is audible
        self.pending: list[dict] = []        # utterances not yet answered: {"audio", "text"}
        self.process_task: Optional[asyncio.Task] = None
        self.reply_committed = False
        self.tts_task: Optional[asyncio.Task] = None
        self.tts_seq = 0

    # ── transport ────────────────────────────────────────────────────────────
    async def send_json(self, payload: dict) -> None:
        if self.closed:
            return
        async with self.send_lock:
            try:
                await self.ws.send_text(json.dumps(payload))
            except Exception:
                self.closed = True

    async def send_bytes(self, data: bytes) -> None:
        if self.closed:
            return
        async with self.send_lock:
            try:
                await self.ws.send_bytes(data)
            except Exception:
                self.closed = True

    async def run(self) -> None:
        await self.send_json({"type": "ready", **voice_models.status()})
        try:
            while not self.closed:
                msg = await self.ws.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("bytes") is not None:
                    await self.on_audio(msg["bytes"])
                elif msg.get("text") is not None:
                    await self.on_control(json.loads(msg["text"]))
        except (WebSocketDisconnect, RuntimeError):
            pass
        except Exception as e:  # noqa: BLE001
            logger.exception("[live] session crashed")
            await self.send_json({"type": "error", "message": f"Live session error: {e}"})
        finally:
            self.closed = True
            for t in (self.process_task, self.tts_task):
                if t and not t.done():
                    t.cancel()

    # ── control messages ─────────────────────────────────────────────────────
    async def on_control(self, m: dict) -> None:
        kind = m.get("type")
        if kind == "start":
            await self.start(m)
        elif kind == "text":
            text = str(m.get("text") or "").strip()
            if text and self.started:
                await self.cancel_tts(notify=True)
                self.pending.append({"audio": None, "text": text, "typed": True})
                self.restart_processing()
        elif kind == "context":
            self.code = str(m.get("code") or "")
            self.code_language = str(m.get("language") or "")
        elif kind == "playback":
            self.playing = bool(m.get("playing"))
        elif kind == "mic":
            self.mic_enabled = bool(m.get("enabled"))
            if not self.mic_enabled:
                self.reset_vad()
        elif kind == "end":
            self.closed = True

    async def start(self, m: dict) -> None:
        self.session_id = str(m.get("session_id") or self.session_id)
        self.company = str(m.get("company") or "")
        self.role = str(m.get("role") or "")
        self.jd_text = str(m.get("jd_text") or "")
        self.questions = [q for q in (m.get("questions") or []) if isinstance(q, str) and q.strip()]
        self.voice = str(m.get("voice") or self.voice)
        self.silence_ms = int(m.get("silence_ms") or DEFAULT_SILENCE_MS)
        if not self.questions:
            await self.send_json({"type": "error", "message": "questions array cannot be empty"})
            return

        await self.send_json({"type": "thinking"})
        result = await interviewer.start_interview(
            self.company, self.role, self.questions, self.jd_text, str(m.get("candidate_name") or "")
        )
        self.current_q = result["next_question"]
        self.asked = [self.current_q] if self.current_q else []
        self.history = [{"role": "assistant", "content": result["speech"]}]
        self.started = True
        await self.send_json({"type": "alex", "kind": "start", **result})
        self.launch_tts(result["speech"])

    # ── microphone audio + VAD ───────────────────────────────────────────────
    def reset_vad(self) -> None:
        self.buf = np.zeros(0, dtype=np.float32)
        self.preroll.clear()
        self.in_speech = False
        self.onset_count = 0
        self.speech, self.speech_samples, self.silence_samples = [], 0, 0
        try:
            self.vad.reset_states()
        except Exception:
            pass

    async def on_audio(self, data: bytes) -> None:
        if not self.mic_enabled or not self.started:
            return
        self.buf = np.concatenate([self.buf, voice_bio.pcm16_to_float(data)])
        import torch

        while self.buf.size >= VAD_WINDOW:
            win, self.buf = self.buf[:VAD_WINDOW], self.buf[VAD_WINDOW:]
            prob = float(self.vad(torch.from_numpy(win.copy()), SR))
            await self.on_window(win, prob)

    async def on_window(self, win: np.ndarray, prob: float) -> None:
        alex_audible = self.playing or (self.tts_task is not None and not self.tts_task.done())
        start_prob, start_windows = (BARGE_PROB, BARGE_WINDOWS) if alex_audible else (START_PROB, START_WINDOWS)

        if not self.in_speech:
            self.preroll.append(win)
            self.onset_count = self.onset_count + 1 if prob >= start_prob else 0
            if self.onset_count >= start_windows:
                self.in_speech = True
                self.speech = list(self.preroll)
                self.speech_samples = sum(w.size for w in self.speech)
                self.silence_samples = 0
                self.preroll.clear()
                await self.send_json({"type": "vad", "speaking": True})
                if alex_audible:
                    await self.cancel_tts(notify=True)   # barge-in
            return

        self.speech.append(win)
        self.speech_samples += win.size
        self.silence_samples = self.silence_samples + win.size if prob < END_PROB else 0
        ended = self.silence_samples >= self.silence_ms * SR / 1000
        too_long = self.speech_samples >= MAX_UTTERANCE_S * SR
        if ended or too_long:
            audio = np.concatenate(self.speech)
            voiced_s = (self.speech_samples - self.silence_samples) / SR
            self.in_speech = False
            self.onset_count = 0
            self.speech, self.speech_samples, self.silence_samples = [], 0, 0
            await self.send_json({"type": "vad", "speaking": False})
            if voiced_s >= MIN_UTTERANCE_S:
                self.pending.append({"audio": audio, "text": None})
                self.restart_processing()

    # ── turn processing ──────────────────────────────────────────────────────
    def restart_processing(self) -> None:
        # The candidate kept talking before Alex committed a reply → merge into one answer.
        if self.process_task and not self.process_task.done() and not self.reply_committed:
            self.process_task.cancel()
        if self.process_task and not self.process_task.done() and self.reply_committed:
            return  # current reply is going out; the new utterance is picked up afterwards
        self.process_task = asyncio.create_task(self.process_pending())

    def _drop_pending(self, parts: list[dict]) -> None:
        ids = {id(p) for p in parts}
        self.pending = [p for p in self.pending if id(p) not in ids]

    async def process_pending(self) -> None:
        cancelled = False
        try:
            await self.send_json({"type": "thinking"})
            for part in self.pending:
                if part["text"] is None and part["audio"] is not None:
                    part["text"] = await asyncio.to_thread(transcribe, part["audio"])
            parts = list(self.pending)
            user_text = " ".join(p["text"] for p in parts if p.get("text")).strip()
            if not user_text:
                self._drop_pending(parts)
                await self.send_json({"type": "transcript", "text": "", "ignored": True})
                return
            await self.send_json({"type": "transcript", "text": user_text, "merged": len(parts) > 1})

            audios = [p["audio"] for p in parts if p.get("audio") is not None]
            question_no = max(1, len(self.asked))
            voice_job = (
                asyncio.create_task(asyncio.to_thread(
                    voice_bio.verify, self.session_id, np.concatenate(audios), question_no, self.current_q[:80]
                ))
                if audios and voice_bio.is_enrolled(self.session_id) else None
            )
            is_coding = bool(self.code.strip())
            result = await interviewer.chat(
                history=self.history, user_message=user_text, company=self.company, role=self.role,
                questions=self.questions, asked_questions=self.asked, current_question=self.current_q,
                jd_text=self.jd_text, code_snapshot=self.code if is_coding else "",
                code_language=self.code_language if is_coding else "",
            )
            voice_check = await voice_job if voice_job else (
                {"status": "typed"} if not audios else {"status": "not_enrolled"}
            )

            # ── commit: from here the reply belongs to these utterances ──
            self.reply_committed = True
            self._drop_pending(parts)
            answered_q = self.current_q
            self.history += [{"role": "user", "content": user_text}, {"role": "assistant", "content": result["speech"]}]
            if result["advanced"] and result["next_question"]:
                self.asked.append(result["next_question"])
                self.current_q = result["next_question"]
            await self.send_json({
                "type": "alex", "kind": "turn", **result,
                "user_text": user_text, "answered_question": answered_q, "voice_check": voice_check,
            })
            self.launch_tts(result["speech"])
        except asyncio.CancelledError:
            cancelled = True  # restart_processing() already queued a merged re-run
            raise
        except Exception as e:  # noqa: BLE001
            logger.exception("[live] turn failed")
            self.pending.clear()
            await self.send_json({"type": "error", "message": f"Alex couldn't process that answer: {e}"})
        finally:
            self.reply_committed = False
            if not cancelled and self.pending and not self.closed:
                # Utterances that arrived while this reply was being committed → answer them next.
                self.process_task = asyncio.create_task(self.process_pending())

    # ── text-to-speech streaming ─────────────────────────────────────────────
    def launch_tts(self, text: str) -> None:
        if self.tts_task and not self.tts_task.done():
            self.tts_task.cancel()
        self.tts_seq += 1
        self.tts_task = asyncio.create_task(self.stream_tts(text, self.tts_seq))

    async def cancel_tts(self, notify: bool) -> None:
        was_streaming = self.tts_task is not None and not self.tts_task.done()
        if was_streaming:
            self.tts_task.cancel()
            try:
                await self.tts_task
            except (asyncio.CancelledError, Exception):
                pass
        if notify and (was_streaming or self.playing):
            await self.send_json({"type": "barge_in"})
        self.playing = False

    async def stream_tts(self, text: str, tts_id: int) -> None:
        sentences = split_sentences(text)
        if not sentences:
            return
        await self.send_json({"type": "tts_start", "id": tts_id, "sample_rate": voice_models.TTS_SAMPLE_RATE})
        interrupted = False
        try:
            kokoro = voice_models.get_kokoro()
            for sentence in sentences:
                audio, sr = await asyncio.to_thread(kokoro.create, sentence, voice=self.voice, speed=1.0, lang="en-us")
                if sr != voice_models.TTS_SAMPLE_RATE:
                    audio = voice_bio.resample(audio, sr, voice_models.TTS_SAMPLE_RATE)
                pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype("<i2").tobytes()
                for i in range(0, len(pcm), TTS_CHUNK_BYTES):
                    await self.send_bytes(pcm[i:i + TTS_CHUNK_BYTES])
        except asyncio.CancelledError:
            interrupted = True
            raise
        finally:
            await self.send_json({"type": "tts_end", "id": tts_id, "interrupted": interrupted})
