import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { MicStreamer, encodeWav } from "./voiceAudio"

/**
 * Identity guard for the technical interview: voice + face anti-impersonation.
 *
 * Calibration (once, before answering): the candidate reads a sentence aloud while
 * looking at the camera. The mic audio enrolls their voiceprint
 * (/interview/voice/enroll) and webcam frames captured *during the recording*
 * enroll their face (/interview/face/enroll) — so the voice and face reference
 * come from the same moment and the same person.
 *
 * Live: while the interview runs, a webcam frame is compared with the enrolled
 * face every few seconds (/interview/face/verify), and every spoken answer is
 * compared with the voiceprint (/interview/voice/verify). Frames and audio are
 * processed by the local backend and never stored — only scores.
 */

const API = "http://localhost:8000"
const FRAME_INTERVAL_MS = 600
const MAX_ENROLL_FRAMES = 12
const MIN_RECORD_S = 4
const MAX_RECORD_S = 12
const LIVE_CHECK_MS = 4000

export type IdentityPhase = "idle" | "recording" | "processing" | "enrolled" | "failed" | "skipped"

export interface FaceCheck {
  status: "verified" | "borderline" | "mismatch" | "no_face" | "multiple_faces" | "not_enrolled" | "error"
  similarity: number | null
  flagged: boolean
  reason?: string
  at: number
}

export interface VoiceCheck {
  status: string
  similarity: number | null
  flagged: boolean
  label: string
  at: number
}

export interface IdentityAlert {
  kind: "face_mismatch" | "multiple_faces" | "voice_mismatch"
  message: string
  at: number
}

export interface IdentityReport {
  face: any | null
  voice: any | null
  skipped: boolean
  liveChecks: number
  flaggedChecks: number
}

interface Options {
  videoRef: RefObject<HTMLVideoElement | null>
  cameraOn: boolean
  /** live face count from the in-browser proctoring model (guides the candidate during calibration) */
  facesInView: number
  /** true while the interview is running → live verification loop */
  monitoring: boolean
  candidateName: string
}

const newSessionId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `s-${Date.now()}-${Math.random().toString(36).slice(2)}`

function captureFrame(video: HTMLVideoElement | null, quality = 0.85): Promise<Blob | null> {
  if (!video || video.readyState < 2 || !video.videoWidth) return Promise.resolve(null)
  const canvas = document.createElement("canvas")
  const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  const ctx = canvas.getContext("2d")
  if (!ctx) return Promise.resolve(null)
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality))
}

async function postForm(path: string, form: FormData): Promise<any> {
  const res = await fetch(`${API}${path}`, { method: "POST", body: form })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
  return data
}

export function useIdentityGuard({ videoRef, cameraOn, facesInView, monitoring, candidateName }: Options) {
  const [sessionId, setSessionId] = useState(newSessionId)
  const [availability, setAvailability] = useState<{ face: boolean; voice: boolean; checked: boolean }>({
    face: false,
    voice: false,
    checked: false,
  })
  const [phase, setPhase] = useState<IdentityPhase>("idle")
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [framesCaptured, setFramesCaptured] = useState(0)
  const [enrollResult, setEnrollResult] = useState<{ face: any | null; voice: any | null }>({ face: null, voice: null })
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState<FaceCheck | null>(null)
  const [voiceLast, setVoiceLast] = useState<VoiceCheck | null>(null)
  const [alert, setAlert] = useState<IdentityAlert | null>(null)
  const [stats, setStats] = useState({ liveChecks: 0, flaggedChecks: 0 })

  const facesRef = useRef(facesInView)
  facesRef.current = facesInView
  const micRef = useRef<MicStreamer | null>(null)
  const audioChunks = useRef<Float32Array[]>([])
  const frameBlobs = useRef<Blob[]>([])
  const timers = useRef<number[]>([])
  const startedAt = useRef(0)
  const answerMic = useRef<MicStreamer | null>(null)
  const answerChunks = useRef<Float32Array[]>([])
  const inFlight = useRef(false)

  const sentence = candidateName.trim()
    ? `My name is ${candidateName.trim()}, and I confirm that I am taking this interview myself, without any outside help.`
    : "I confirm that I am taking this interview myself, without any outside help."
  const faceEnrolled = Boolean(enrollResult.face?.enrolled)
  const voiceEnrolled = Boolean(enrollResult.voice?.enrolled)
  const required = availability.face || availability.voice
  const ready = phase === "enrolled" || phase === "skipped" || (availability.checked && !required)

  // Which checks does the backend support?
  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch(`${API}/interview/face/status`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${API}/interview/voice/status`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([f, v]) => {
      if (!cancelled) setAvailability({ face: Boolean(f?.available), voice: Boolean(v?.biometrics_available), checked: true })
    })
    return () => {
      cancelled = true
    }
  }, [])

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearInterval(t))
    timers.current = []
  }

  const stopMic = () => {
    micRef.current?.stop()
    micRef.current = null
  }

  useEffect(
    () => () => {
      clearTimers()
      stopMic()
      answerMic.current?.stop()
    },
    []
  )

  // ── Calibration ───────────────────────────────────────────────────────────
  const finishCalibration = useCallback(async () => {
    if (phase !== "recording") return
    clearTimers()
    stopMic()
    setPhase("processing")
    const elapsed = (Date.now() - startedAt.current) / 1000
    if (elapsed < MIN_RECORD_S) {
      setPhase("failed")
      setError(`Please read the whole sentence (at least ${MIN_RECORD_S} seconds).`)
      return
    }
    const jobs: Promise<void>[] = []
    let face: any = null
    let voice: any = null
    if (availability.face) {
      const form = new FormData()
      form.append("session_id", sessionId)
      frameBlobs.current.forEach((b, i) => form.append("frames", b, `frame-${i}.jpg`))
      jobs.push(
        (frameBlobs.current.length
          ? postForm("/interview/face/enroll", form)
          : Promise.resolve({ enrolled: false, reason: "No face was visible while you were speaking — look at the camera." })
        )
          .then((r) => void (face = r))
          .catch((e) => void (face = { enrolled: false, reason: e.message }))
      )
    }
    if (availability.voice) {
      const form = new FormData()
      form.append("session_id", sessionId)
      form.append("audio", encodeWav(audioChunks.current), "calibration.wav")
      jobs.push(
        postForm("/interview/voice/enroll", form)
          .then((r) => void (voice = r))
          .catch((e) => void (voice = { enrolled: false, reason: e.message }))
      )
    }
    await Promise.all(jobs)
    audioChunks.current = []
    frameBlobs.current = []
    setEnrollResult({ face, voice })
    const ok = (!availability.face || face?.enrolled) && (!availability.voice || voice?.enrolled)
    if (ok) {
      setPhase("enrolled")
      setError(null)
    } else {
      setPhase("failed")
      setError([face && !face.enrolled ? `Face: ${face.reason}` : "", voice && !voice.enrolled ? `Voice: ${voice.reason}` : ""]
        .filter(Boolean)
        .join("  "))
    }
  }, [phase, availability, sessionId])

  const finishRef = useRef(finishCalibration)
  finishRef.current = finishCalibration

  const startCalibration = useCallback(async () => {
    setError(null)
    if (availability.face && !cameraOn) {
      setError("Turn on your camera first — your face is captured while you read the sentence.")
      return
    }
    // Fresh session so a retry never mixes with a previous attempt.
    const sid = newSessionId()
    setSessionId(sid)
    setEnrollResult({ face: null, voice: null })
    setLive(null)
    setAlert(null)
    audioChunks.current = []
    frameBlobs.current = []
    setFramesCaptured(0)
    setRecordSeconds(0)
    if (availability.voice) {
      try {
        const mic = new MicStreamer((pcm) => audioChunks.current.push(pcm))
        await mic.start()
        micRef.current = mic
      } catch {
        setError("Microphone access was denied — allow the mic to record the calibration sentence.")
        return
      }
    }
    startedAt.current = Date.now()
    setPhase("recording")
    timers.current.push(
      window.setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000)
        setRecordSeconds(s)
        if (s >= MAX_RECORD_S) finishRef.current()
      }, 250)
    )
    if (availability.face) {
      timers.current.push(
        window.setInterval(async () => {
          // Only keep frames where exactly one face is in view (live hint from the in-browser detector).
          if (frameBlobs.current.length >= MAX_ENROLL_FRAMES || facesRef.current !== 1) return
          const blob = await captureFrame(videoRef.current)
          if (blob && frameBlobs.current.length < MAX_ENROLL_FRAMES) {
            frameBlobs.current.push(blob)
            setFramesCaptured(frameBlobs.current.length)
          }
        }, FRAME_INTERVAL_MS)
      )
    }
  }, [availability, cameraOn, videoRef])

  const skip = () => {
    clearTimers()
    stopMic()
    setPhase("skipped")
    setError(null)
  }

  const reset = useCallback(() => {
    clearTimers()
    stopMic()
    answerMic.current?.stop()
    answerMic.current = null
    setSessionId(newSessionId())
    setPhase("idle")
    setEnrollResult({ face: null, voice: null })
    setLive(null)
    setVoiceLast(null)
    setAlert(null)
    setError(null)
    setStats({ liveChecks: 0, flaggedChecks: 0 })
  }, [])

  // ── Live face verification loop ───────────────────────────────────────────
  useEffect(() => {
    if (!(monitoring && cameraOn && faceEnrolled && phase === "enrolled")) return
    const started = Date.now()
    const tick = async () => {
      if (inFlight.current || document.hidden) return
      const blob = await captureFrame(videoRef.current, 0.8)
      if (!blob) return
      inFlight.current = true
      try {
        const form = new FormData()
        form.append("session_id", sessionId)
        form.append("frame", blob, "live.jpg")
        form.append("label", `t+${Math.round((Date.now() - started) / 1000)}s`)
        const r = await postForm("/interview/face/verify", form)
        const check: FaceCheck = { status: r.status, similarity: r.similarity, flagged: r.flagged, reason: r.reason, at: Date.now() }
        setLive(check)
        setStats((s) => ({ liveChecks: s.liveChecks + 1, flaggedChecks: s.flaggedChecks + (r.flagged ? 1 : 0) }))
        if (r.flagged) {
          setAlert({
            kind: r.status === "multiple_faces" ? "multiple_faces" : "face_mismatch",
            message:
              r.status === "multiple_faces"
                ? "Another person appeared in the camera frame."
                : `The face on camera does not match the enrolled candidate (similarity ${r.similarity ?? "—"}).`,
            at: Date.now(),
          })
        }
      } catch {
        setLive((prev) => (prev ? { ...prev, status: "error" } : { status: "error", similarity: null, flagged: false, at: Date.now() }))
      } finally {
        inFlight.current = false
      }
    }
    tick()
    const id = window.setInterval(tick, LIVE_CHECK_MS)
    return () => window.clearInterval(id)
  }, [monitoring, cameraOn, faceEnrolled, phase, sessionId, videoRef])

  // ── Per-answer voice verification ─────────────────────────────────────────
  const startAnswerCapture = useCallback(async () => {
    if (!voiceEnrolled || answerMic.current) return
    answerChunks.current = []
    try {
      const mic = new MicStreamer((pcm) => answerChunks.current.push(pcm))
      await mic.start()
      answerMic.current = mic
    } catch {
      answerMic.current = null
    }
  }, [voiceEnrolled])

  const stopAnswerCapture = useCallback(
    async (label: string) => {
      const mic = answerMic.current
      if (!mic) return
      mic.stop()
      answerMic.current = null
      const chunks = answerChunks.current
      answerChunks.current = []
      if (!chunks.length) return
      try {
        const form = new FormData()
        form.append("session_id", sessionId)
        form.append("audio", encodeWav(chunks), "answer.wav")
        form.append("label", label)
        const r = await postForm("/interview/voice/verify", form)
        setVoiceLast({ status: r.status, similarity: r.similarity, flagged: r.flagged, label, at: Date.now() })
        if (r.flagged) {
          setAlert({
            kind: "voice_mismatch",
            message: r.partial
              ? "Part of that answer was spoken by a different voice."
              : `That answer's voice does not match the enrolled candidate (similarity ${r.similarity ?? "—"}).`,
            at: Date.now(),
          })
        }
      } catch {
        /* voice check is best-effort; the interview continues */
      }
    },
    [sessionId]
  )

  /** Voice-verify an answer from audio that was already recorded (shared with transcription — one mic). */
  const verifyAnswerAudio = useCallback(
    async (chunks: Float32Array[], label: string) => {
      if (!voiceEnrolled || !chunks.length) return
      try {
        const form = new FormData()
        form.append("session_id", sessionId)
        form.append("audio", encodeWav(chunks), "answer.wav")
        form.append("label", label)
        const r = await postForm("/interview/voice/verify", form)
        setVoiceLast({ status: r.status, similarity: r.similarity, flagged: r.flagged, label, at: Date.now() })
        if (r.flagged) {
          setAlert({
            kind: "voice_mismatch",
            message: r.partial
              ? "Part of that answer was spoken by a different voice."
              : `That answer's voice does not match the enrolled candidate (similarity ${r.similarity ?? "—"}).`,
            at: Date.now(),
          })
        }
      } catch {
        /* best-effort: the interview continues */
      }
    },
    [voiceEnrolled, sessionId]
  )

  const getReport = useCallback(async (): Promise<IdentityReport> => {
    const get = (path: string) =>
      fetch(`${API}${path}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    const [face, voice] = await Promise.all([
      faceEnrolled ? get(`/interview/face/report/${sessionId}`) : Promise.resolve(null),
      voiceEnrolled ? get(`/interview/voice/report/${sessionId}`) : Promise.resolve(null),
    ])
    return { face, voice, skipped: phase === "skipped", ...stats }
  }, [faceEnrolled, voiceEnrolled, sessionId, phase, stats])

  return {
    sessionId,
    availability,
    phase,
    ready,
    sentence,
    recordSeconds,
    minRecordSeconds: MIN_RECORD_S,
    maxRecordSeconds: MAX_RECORD_S,
    framesCaptured,
    maxFrames: MAX_ENROLL_FRAMES,
    facesInView,
    enrollResult,
    faceEnrolled,
    voiceEnrolled,
    error,
    setError,
    live,
    voiceLast,
    alert,
    clearAlert: () => setAlert(null),
    stats,
    startCalibration,
    finishCalibration,
    skip,
    reset,
    startAnswerCapture,
    stopAnswerCapture,
    verifyAnswerAudio,
    getReport,
  }
}

export type IdentityGuard = ReturnType<typeof useIdentityGuard>
