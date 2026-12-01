"""
Accurate transcription of interview answers (faster-whisper, local, CPU).

Tuned for long technical answers with thinking pauses:
  • vad_filter=True splits the recording on silences into ≤30 s chunks, so a 3-minute
    answer is transcribed completely instead of being cut after the first window;
  • beam_size=5 for accuracy (answers are transcribed once, after the candidate stops);
  • NO hotwords and a SHORT plain prompt: measured on a 65 s jargon-heavy answer with
    3 s thinking pauses, hotwords or any vocabulary in the prompt made distil-whisper
    silently drop whole sentences (WER 16-25%); the plain prompt gave 2.4% WER;
  • a small, conservative post-correction list fixes known jargon mishearings
    ("cash layer" → "cache layer", "Rydis" → "Redis", "LOU eviction" → "LRU eviction");
  • classic Whisper hallucinations on noise ("Thank you.", "Bye.") are dropped.

Audio is processed in memory and never stored.
"""

from __future__ import annotations

import re
import threading
import time

import numpy as np

from services import voice_models

PROMPT = "A software engineering interview answer."
MIN_SPEECH_RMS = 0.004
HALLUCINATIONS = {"thank you.", "thanks for watching.", "bye.", "you", "thank you", "thanks.", ".", "okay."}

TECH_TERMS = [
    "API", "REST", "gRPC", "GraphQL", "HTTP", "TCP", "UDP", "DNS", "CDN", "TLS", "OAuth", "JWT",
    "SQL", "NoSQL", "PostgreSQL", "MySQL", "MongoDB", "Cassandra", "DynamoDB", "Redis", "Memcached",
    "Kafka", "RabbitMQ", "SQS", "Kubernetes", "Docker", "AWS", "GCP", "Azure", "Terraform",
    "LRU", "TTL", "LFU", "CAP theorem", "Raft", "Paxos", "gossip", "quorum", "sharding", "replication",
    "idempotent", "idempotency", "consistent hashing", "load balancer", "rate limiter", "circuit breaker",
    "p99", "p95", "latency", "throughput", "QPS", "SLO", "SLA", "microservices", "monolith",
    "React", "TypeScript", "JavaScript", "Python", "Java", "Golang", "Node.js", "Next.js",
    "GPU", "CUDA", "PyTorch", "TensorFlow", "embedding", "transformer", "RAG", "LLM", "quantization",
    "Big O", "hash map", "binary search", "heap", "trie", "DAG", "BFS", "DFS",
]

_lock = threading.Lock()  # one CTranslate2 model shared by all requests


def _hotwords(context: str) -> str:
    ctx = context or ""
    picked: list[str] = []
    # Terms from the question itself: acronyms, CamelCase, words with digits (p99, L4), hyphenated jargon.
    for tok in re.findall(r"[A-Za-z][A-Za-z0-9.+#-]{1,30}", ctx):
        if (re.search(r"[A-Z].*[A-Z]", tok) or re.search(r"\d", tok) or "-" in tok) and tok not in picked:
            picked.append(tok)
    lower = ctx.lower()
    for term in TECH_TERMS:
        if term.lower() in lower and term not in picked:
            picked.append(term)
    # A few always-useful terms keep common jargon spelled right even when the question doesn't name them.
    for term in ("API", "latency", "throughput", "cache", "database", "idempotent", "Kubernetes", "Kafka", "Redis"):
        if term not in picked:
            picked.append(term)
    return " ".join(picked[:40])


# Known Whisper mishearings of engineering jargon. Context-guarded so ordinary words stay intact
# (e.g. "cash" only becomes "cache" next to a caching word, never in "cash flow").
_CACHE_NEXT = r"(layer|hit|hits|miss|misses|invalidation|eviction|key|keys|server|servers|stampede|aside|line|lines|warming|policy|entry|entries|size|tier|cluster|node|nodes)"
TERM_FIXES: list[tuple[str, str]] = [
    (rf"\bcash(e|ed|ing)?(?=[\s,]+{_CACHE_NEXT}\b)", "cache"),
    (r"\b(local|distributed|write-through|write-back|read-through|in-memory|shared|browser|CDN|L1|L2|LRU) cash\b", r"\1 cache"),
    (r"\b(in|into|from) the cash\b(?!\s+(flow|register|drawer|box|machine|payment))", r"\1 the cache"),
    (r"\b(rydis|redes|reddis|readis|reddish|radis|ready's)\b", "Redis"),
    (r"\bLOU\b(?=\s+(eviction|cache|policy))", "LRU"),
    (r"\bL\.?R\.?U\.?\b", "LRU"),
    (r"\bT\.T\.L\.?\b", "TTL"),
    (r"\bP(9[059]|50)\b", r"p\1"),
    (r"\b(cooper ?netties|cuban ?at ?ease|kubernetties|cubernetes)\b", "Kubernetes"),
    (r"\b(post ?gress|postgress)( ?q ?l)?\b", "PostgreSQL"),
    (r"\bgraph ?q\.? ?l\b", "GraphQL"),
    (r"\bg ?r ?p ?c\b", "gRPC"),
    (r"\b(cafka|kafca)\b", "Kafka"),
    (r"\braft\b(?=\s+(consensus|protocol|algorithm|rather|leader|log|cluster|group))", "Raft"),
    (r"\bpaxos\b", "Paxos"),
    (r"\bdual[- ]rights?\b", "dual write"),
    (r"\bright[- ]ahead (log|logging)\b", r"write-ahead \1"),
    (r"\bright[- ]through\b(?=\s+(cache|caching|policy|strategy))", "write-through"),
    (r"\bright[- ]back\b(?=\s+(cache|caching|policy|strategy))", "write-back"),
    (r"\b(read|reed) replicas?\b", lambda m: m.group(0).replace(m.group(1), "read")),
    (r"\bidem ?potent\b", "idempotent"),
    (r"\bidem ?potency\b", "idempotency"),
    (r"\bmicro ?services\b", "microservices"),
    (r"\bmem ?cached\b", "Memcached"),
    (r"\bdynamo ?d ?b\b", "DynamoDB"),
    (r"\bmongo ?d ?b\b", "MongoDB"),
]


def fix_terms(text: str) -> str:
    for pattern, repl in TERM_FIXES:
        text = re.sub(pattern, repl, text, flags=re.IGNORECASE)
    return text


def transcribe(audio: np.ndarray, context: str = "") -> dict:
    """audio: mono float32 @ 16 kHz → {"text", "duration_s", "speech_s", "confidence", "segments"}."""
    started = time.perf_counter()
    duration = audio.size / voice_models.SAMPLE_RATE
    if duration < 0.3 or float(np.sqrt(np.mean(audio ** 2))) < MIN_SPEECH_RMS:
        return {"text": "", "duration_s": round(duration, 2), "speech_s": 0.0, "confidence": None, "segments": [],
                "reason": "no speech detected"}
    # Normalise quiet microphones so Whisper hears a consistent level.
    peak = float(np.max(np.abs(audio))) or 1.0
    if peak < 0.5:
        audio = audio * min(4.0, 0.7 / peak)
    with _lock:
        segments, info = voice_models.get_whisper().transcribe(
            audio.astype(np.float32),
            language="en",
            beam_size=5,
            best_of=5,
            temperature=[0.0, 0.2, 0.4],
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 600, "speech_pad_ms": 300},
            condition_on_previous_text=False,
            initial_prompt=PROMPT,
            no_speech_threshold=0.6,
            compression_ratio_threshold=2.4,
        )
        segs = []
        for seg in segments:
            text = seg.text.strip()
            if not text:
                continue
            if text.lower() in HALLUCINATIONS and (seg.no_speech_prob > 0.3 or seg.avg_logprob < -0.8):
                continue
            if seg.no_speech_prob > 0.6 and seg.avg_logprob < -1.0:
                continue
            segs.append({"start": round(seg.start, 2), "end": round(seg.end, 2), "text": text,
                         "logprob": round(seg.avg_logprob, 3)})
    text = fix_terms(re.sub(r"\s+", " ", " ".join(s["text"] for s in segs)).strip())
    speech_s = sum(s["end"] - s["start"] for s in segs)
    conf = float(np.exp(np.mean([s["logprob"] for s in segs]))) if segs else None
    return {
        "text": text,
        "duration_s": round(duration, 2),
        "speech_s": round(speech_s, 2),
        "confidence": round(conf, 3) if conf is not None else None,
        "segments": segs,
        "elapsed_ms": round((time.perf_counter() - started) * 1000),
    }
