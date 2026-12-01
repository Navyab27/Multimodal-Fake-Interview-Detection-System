/**
 * Alex's single voice: Kokoro-82M neural TTS from the local backend (/interview/tts).
 *
 * Replaces the browser's speechSynthesis, whose voice depends on the OS/browser
 * (often a creaky compact voice, and Chrome's network voice cuts out on long text).
 * Text is split into sentences; sentence N+1 is synthesised while N plays, so Alex
 * starts speaking after the first sentence is ready instead of after the whole reply.
 */

const API = "http://localhost:8000"
const CACHE_MAX = 40

const cache = new Map<string, Promise<string>>() // sentence → object URL

function cleanForSpeech(text: string): string {
  return text
    .replace(/^\s*Alex:\s*/i, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>]+/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function splitSentences(text: string): string[] {
  const parts = cleanForSpeech(text).match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) ?? []
  const out: string[] = []
  for (const p of parts.map((s) => s.trim()).filter(Boolean)) {
    // Merge very short fragments ("Q1.", "Great!") into the previous sentence for natural prosody.
    if (out.length && (p.length < 18 || out[out.length - 1].length < 18)) out[out.length - 1] += " " + p
    else out.push(p)
  }
  return out
}

function synth(sentence: string): Promise<string> {
  const hit = cache.get(sentence)
  if (hit) return hit
  const p = fetch(`${API}/interview/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: sentence }),
  }).then(async (r) => {
    if (!r.ok) throw new Error(`TTS ${r.status}`)
    return URL.createObjectURL(await r.blob())
  })
  cache.set(sentence, p)
  p.catch(() => cache.delete(sentence))
  if (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value as string
    cache.get(oldest)?.then((u) => URL.revokeObjectURL(u)).catch(() => {})
    cache.delete(oldest)
  }
  return p
}

type Engine = "kokoro" | "browser"

// Kokoro must synthesise faster than real time (with prefetch) or Alex pauses mid-reply.
// On slow / low-power CPUs it can be 2x slower than real time, so the browser voice is used instead.
const MAX_KOKORO_RTF = 0.8
let engineCache: { engine: Engine; final: boolean; at: number } | null = null

async function pickEngine(): Promise<Engine> {
  if (engineCache && (engineCache.final || Date.now() - engineCache.at < 10_000)) return engineCache.engine
  try {
    const r = await fetch(`${API}/interview/voice/status`, { signal: AbortSignal.timeout(2000) })
    const st = await r.json()
    const rtf: number | null = st?.tts_rtf ?? null
    const loaded = Array.isArray(st?.loaded) && st.loaded.includes("kokoro")
    if (rtf != null) {
      engineCache = { engine: loaded && rtf <= MAX_KOKORO_RTF ? "kokoro" : "browser", final: true, at: Date.now() }
      console.info(`[Alex] voice engine: ${engineCache.engine} (Kokoro real-time factor ${rtf})`)
    } else {
      // Still warming up (or Kokoro missing) — speak with the browser voice now, re-check shortly.
      engineCache = { engine: "browser", final: !!st?.errors?.kokoro, at: Date.now() }
    }
  } catch {
    engineCache = { engine: "browser", final: false, at: Date.now() }
  }
  return engineCache.engine
}

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null
function browserVoices(): Promise<SpeechSynthesisVoice[]> {
  const api = window.speechSynthesis
  const now = api.getVoices()
  if (now.length) return Promise.resolve(now)
  voicesReady ??= new Promise((resolve) => {
    const done = () => resolve(api.getVoices())
    api.addEventListener("voiceschanged", done, { once: true })
    setTimeout(done, 1500)
  })
  return voicesReady
}

function bestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const en = voices.filter((v) => /^en/i.test(v.lang))
  const us = en.filter((v) => /en[-_]US/i.test(v.lang))
  const male = /guy|andrew|christopher|eric|brian|roger|steffan|davis|david|mark|male/i
  return (
    us.find((v) => /natural/i.test(v.name) && male.test(v.name)) ?? // Edge neural voices
    us.find((v) => /natural/i.test(v.name)) ??
    us.find((v) => /google us english/i.test(v.name)) ?? // Chrome
    us.find((v) => male.test(v.name)) ?? // Windows David / Mark
    us[0] ?? en[0] ?? null
  )
}

export class AlexVoice {
  private audio: HTMLAudioElement | null = typeof Audio !== "undefined" ? new Audio() : null
  private token = 0

  constructor() {
    if (typeof window !== "undefined") {
      void pickEngine() // decide early so the first line isn't delayed
      if (window.speechSynthesis) void browserVoices()
    }
  }

  /** Speak `text`; resolves when finished or interrupted. onStart fires when audio actually begins. */
  async speak(text: string, onStart?: () => void): Promise<"done" | "interrupted" | "unavailable"> {
    const my = ++this.token
    const sentences = splitSentences(text)
    if (!sentences.length) return "done"
    const engine = await pickEngine()
    if (my !== this.token) return "interrupted"
    if (engine === "browser" || !this.audio) return this.speakBrowser(sentences, my, onStart)
    let started = false
    let next: Promise<string> | null = synth(sentences[0])
    for (let i = 0; i < sentences.length; i++) {
      let url: string
      try {
        url = await next!
      } catch {
        if (started) return "interrupted"
        // Kokoro failed: fall back to the browser voice so Alex is never silent.
        engineCache = { engine: "browser", final: false, at: Date.now() }
        return this.speakBrowser(sentences, my, onStart)
      }
      if (my !== this.token) return "interrupted"
      next = i + 1 < sentences.length ? synth(sentences[i + 1]) : null // prefetch while this one plays
      if (!started) {
        started = true
        onStart?.()
      }
      const ok = await this.play(url, my)
      if (!ok) return "interrupted"
    }
    return "done"
  }

  private play(url: string, my: number): Promise<boolean> {
    const a = this.audio!
    return new Promise((resolve) => {
      const finish = (ok: boolean) => {
        a.onended = a.onerror = a.onpause = null
        resolve(ok && my === this.token)
      }
      a.onended = () => finish(true)
      a.onerror = () => finish(false)
      a.onpause = () => {
        if (!a.ended) finish(false)
      }
      a.src = url
      a.play().catch(() => finish(false))
    })
  }

  /** Queue one utterance per sentence: starts instantly, no gaps, and avoids Chrome cutting off long text. */
  private async speakBrowser(sentences: string[], my: number, onStart?: () => void): Promise<"done" | "interrupted" | "unavailable"> {
    const api = typeof window !== "undefined" ? window.speechSynthesis : undefined
    if (!api || typeof SpeechSynthesisUtterance === "undefined") return "unavailable"
    const voice = bestVoice(await browserVoices())
    if (my !== this.token) return "interrupted"
    api.cancel()
    return new Promise((resolve) => {
      let started = false
      sentences.forEach((sentence, i) => {
        const u = new SpeechSynthesisUtterance(sentence)
        if (voice) {
          u.voice = voice
          u.lang = voice.lang
        }
        u.rate = 1.02
        u.onstart = () => {
          if (!started && my === this.token) {
            started = true
            onStart?.()
          }
        }
        u.onerror = (e) => {
          if (my !== this.token || e.error === "interrupted" || e.error === "canceled") resolve("interrupted")
          else if (i === sentences.length - 1) resolve(started ? "done" : "unavailable")
        }
        if (i === sentences.length - 1) u.onend = () => resolve(my === this.token ? "done" : "interrupted")
        api.speak(u)
      })
      // Chrome on Windows can leave the queue paused after cancel(); nudge it.
      if (api.paused) api.resume()
    })
  }

  stop() {
    this.token++
    if (this.audio && !this.audio.paused) this.audio.pause()
    if (typeof window !== "undefined" && window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending))
      window.speechSynthesis.cancel()
  }
}
