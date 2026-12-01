import { MicStreamer, rms, TARGET_SAMPLE_RATE } from "./voiceAudio"

/**
 * Hands-free answer capture for the technical interview.
 *
 *  • Records clean 16 kHz mono audio (echo-cancelled, noise-suppressed) for the whole answer —
 *    the final transcript comes from Whisper on the backend (/interview/transcribe), which is far
 *    more accurate on technical vocabulary than browser speech recognition.
 *  • Shows live captions while the candidate speaks (browser SpeechRecognition, display only —
 *    it is restarted automatically because Chrome stops it after short silences).
 *  • End-of-answer detection with an adaptive noise floor: the answer ends after `silenceMs` of
 *    silence *following real speech* (thinking pauses shorter than that never cut the answer),
 *    or when the candidate presses "Done", or at `maxMs`.
 */

export interface ListenResult {
  chunks: Float32Array[]
  durationMs: number
  speechMs: number
  hadSpeech: boolean
  captionText: string
}

interface Options {
  onLevel?: (level: number) => void // 0..1 for the mic meter
  onCaption?: (text: string) => void // live caption (final + interim)
  onSpeechStart?: () => void
  onAutoStop?: (reason: "silence" | "max") => void
  silenceMs?: number
  maxMs?: number
}

const FRAME_MS = (2048 / TARGET_SAMPLE_RATE) * 1000 // MicStreamer posts ~2048-sample frames (~128 ms)

export class AnswerListener {
  private mic: MicStreamer | null = null
  private chunks: Float32Array[] = []
  private recog: any = null
  private captionFinal = ""
  private captionInterim = ""
  private active = false
  private startedAt = 0
  private noiseFloor = 0.004
  private calibFrames = 0
  private speechFrames = 0
  private speechStarted = false
  private silentMs = 0
  private speechMs = 0
  private opts: Required<Omit<Options, "onLevel" | "onCaption" | "onSpeechStart" | "onAutoStop">> & Options

  constructor(opts: Options = {}) {
    this.opts = { silenceMs: 4000, maxMs: 4 * 60 * 1000, ...opts }
  }

  get isActive() {
    return this.active
  }

  async start(): Promise<void> {
    if (this.active) return
    this.chunks = []
    this.captionFinal = this.captionInterim = ""
    this.noiseFloor = 0.004
    this.calibFrames = this.speechFrames = 0
    this.speechStarted = false
    this.silentMs = this.speechMs = 0
    this.mic = new MicStreamer((pcm) => this.onFrame(pcm))
    await this.mic.start()
    this.active = true
    this.startedAt = performance.now()
    this.startCaptions()
  }

  private onFrame(pcm: Float32Array) {
    if (!this.active) return
    this.chunks.push(pcm)
    const level = rms(pcm)
    this.opts.onLevel?.(Math.min(1, level * 12))

    // First ~0.5 s: learn the room's noise floor (the candidate usually starts after a beat).
    if (this.calibFrames < 4 && !this.speechStarted) {
      this.calibFrames++
      this.noiseFloor = Math.max(0.002, (this.noiseFloor * (this.calibFrames - 1) + level) / this.calibFrames)
      return
    }
    const threshold = Math.max(0.012, this.noiseFloor * 3)
    const isSpeech = level > threshold
    if (isSpeech) {
      this.speechFrames++
      this.silentMs = 0
      this.speechMs += FRAME_MS
      // ~250 ms of sustained voice → the answer has really started (ignores clicks / coughs).
      if (!this.speechStarted && this.speechFrames >= 2) {
        this.speechStarted = true
        this.opts.onSpeechStart?.()
      }
    } else {
      this.speechFrames = 0
      if (this.speechStarted) this.silentMs += FRAME_MS
      // Slowly track background noise while nobody speaks.
      if (!this.speechStarted) this.noiseFloor = this.noiseFloor * 0.95 + level * 0.05
    }
    const elapsed = performance.now() - this.startedAt
    if (this.speechStarted && this.silentMs >= this.opts.silenceMs) this.opts.onAutoStop?.("silence")
    else if (elapsed >= this.opts.maxMs) this.opts.onAutoStop?.("max")
  }

  private startCaptions() {
    const SR = typeof window !== "undefined" && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
    if (!SR) return
    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = "en-US"
    rec.onresult = (e: any) => {
      let interim = ""
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) this.captionFinal += e.results[i][0].transcript + " "
        else interim += e.results[i][0].transcript
      }
      this.captionInterim = interim
      this.opts.onCaption?.((this.captionFinal + interim).trim())
    }
    rec.onerror = () => {}
    rec.onend = () => {
      // Chrome ends recognition after pauses — keep captions running for the whole answer.
      if (this.active && this.recog === rec) {
        try {
          rec.start()
        } catch {
          /* already restarting */
        }
      }
    }
    try {
      rec.start()
      this.recog = rec
    } catch {
      this.recog = null
    }
  }

  private stopCaptions() {
    const rec = this.recog
    this.recog = null
    if (rec) {
      rec.onend = null
      try {
        rec.abort()
      } catch {
        /* ignore */
      }
    }
  }

  /** Stop recording and return the captured answer. */
  stop(): ListenResult {
    const durationMs = this.active ? performance.now() - this.startedAt : 0
    this.active = false
    this.stopCaptions()
    this.mic?.stop()
    this.mic = null
    this.opts.onLevel?.(0)
    const chunks = this.chunks
    this.chunks = []
    return {
      chunks,
      durationMs,
      speechMs: this.speechMs,
      hadSpeech: this.speechStarted,
      captionText: (this.captionFinal + this.captionInterim).trim(),
    }
  }

  /** Abort without returning audio. */
  cancel() {
    this.stop()
  }
}
