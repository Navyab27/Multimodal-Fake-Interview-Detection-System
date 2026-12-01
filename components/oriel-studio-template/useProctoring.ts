import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { FaceLandmarker, FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision"

/**
 * Lightweight, in-browser proctoring for the mock interview.
 *
 * Everything runs on the user's machine (no video leaves the browser):
 *  - FaceLandmarker  -> face present? more than one face? head turned? eyes off-screen?
 *  - ObjectDetector  -> phone in frame? second person in frame?
 *  - Page visibility -> switched tab / minimised window
 *
 * It is deliberately lenient: a condition has to hold for a few seconds before
 * it is logged, and the result is a "focus report", never an automatic verdict.
 */

export type ProctorEventType =
  | "no_face"
  | "multiple_people"
  | "looking_away"
  | "phone"
  | "tab_switch"
  | "voice_mismatch"

export interface ProctorEvent {
  type: ProctorEventType
  /** ms since the session started */
  startedAt: number
  durationMs: number
}

export interface ProctorReport {
  durationMs: number
  events: ProctorEvent[]
  counts: Record<ProctorEventType, number>
  /** share of the session with no face or looking away, 0..1 */
  awayRatio: number
  verdict: "clean" | "minor" | "review"
}

export interface ProctorDiagnostics {
  faces: number
  phoneSeen: boolean
  peopleSeen: number
  isAway: boolean
}

export type ProctorStatus = "off" | "loading" | "running" | "error"

export const PROCTOR_LABELS: Record<ProctorEventType, string> = {
  no_face: "Face not visible",
  multiple_people: "Another person in frame",
  looking_away: "Looking away from screen",
  phone: "Phone detected",
  tab_switch: "Left the interview tab",
  voice_mismatch: "Unrecognised voice answered",
}

// ---- Tunables -------------------------------------------------------------
const LOCAL_WASM_URL = "/wasm"
const CDN_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm"
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
const OBJECT_MODEL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite"

const TICK_MS = 200 // face analysis ~5 fps
const OBJECT_EVERY = 2 // object detection every 2nd tick (~2.5 fps)
const GRACE_MS = 600 // condition must be gone this long before reset

/** How long a condition must hold before it is logged to event history */
const HOLD_MS: Record<Exclude<ProctorEventType, "tab_switch" | "voice_mismatch">, number> = {
  no_face: 1500,
  multiple_people: 1000,
  looking_away: 1500,
  phone: 800,
}

// Head pose (ratio of nose position inside the face box; 0.5 = facing camera)
const YAW_MIN = 0.3
const YAW_MAX = 0.7
const PITCH_MIN = 0.33
const PITCH_MAX = 0.78
// Gaze (blendshape scores 0..1)
const GAZE_SIDE = 0.6
const GAZE_UP = 0.55
// ---------------------------------------------------------------------------

type Tracked = Exclude<ProctorEventType, "tab_switch" | "voice_mismatch">
interface Track {
  since: number | null
  lastOn: number
  open: ProctorEvent | null
}

const newTracks = (): Record<Tracked, Track> => ({
  no_face: { since: null, lastOn: 0, open: null },
  multiple_people: { since: null, lastOn: 0, open: null },
  looking_away: { since: null, lastOn: 0, open: null },
  phone: { since: null, lastOn: 0, open: null },
})

export function useProctoring(videoRef: RefObject<HTMLVideoElement | null>, active: boolean) {
  const [status, setStatus] = useState<ProctorStatus>("off")
  const [warning, setWarning] = useState<ProctorEventType | null>(null)
  const [instantWarning, setInstantWarning] = useState<ProctorEventType | null>(null)
  const [tabSwitchAlert, setTabSwitchAlert] = useState<{ count: number; durationSeconds: number } | null>(null)
  const [tabSwitchCount, setTabSwitchCount] = useState(0)
  const [isTabActive, setIsTabActive] = useState(true)
  const [eventList, setEventList] = useState<ProctorEvent[]>([])
  const [diagnostics, setDiagnostics] = useState<ProctorDiagnostics>({
    faces: 0,
    phoneSeen: false,
    peopleSeen: 0,
    isAway: false,
  })

  const eventsRef = useRef<ProctorEvent[]>([])
  const tracksRef = useRef(newTracks())
  const startRef = useRef(0)
  const endRef = useRef(0)
  const warningRef = useRef<ProctorEventType | null>(null)

  const showWarning = (w: ProctorEventType | null) => {
    if (warningRef.current !== w) {
      warningRef.current = w
      setWarning(w)
    }
  }

  const clearTabSwitchAlert = useCallback(() => setTabSwitchAlert(null), [])

  useEffect(() => {
    if (!active) {
      setStatus("off")
      showWarning(null)
      setInstantWarning(null)
      setDiagnostics({ faces: 0, phoneSeen: false, peopleSeen: 0, isAway: false })
      return
    }

    let cancelled = false
    let timer: number | undefined
    let face: FaceLandmarker | null = null
    let objects: ObjectDetector | null = null
    let tick = 0
    let phoneSeen = false
    let peopleSeen = 0
    let hiddenEvent: ProctorEvent | null = null
    let hiddenAt = 0

    eventsRef.current = []
    tracksRef.current = newTracks()
    setEventList([])
    startRef.current = performance.now()
    endRef.current = 0
    setStatus("loading")

    const update = (type: Tracked, on: boolean, now: number) => {
      const t = tracksRef.current[type]
      if (on) {
        t.lastOn = now
        if (t.since === null) t.since = now
        if (t.open) {
          t.open.durationMs = now - t.since
          setEventList([...eventsRef.current])
        } else if (now - t.since >= HOLD_MS[type]) {
          t.open = { type, startedAt: t.since - startRef.current, durationMs: now - t.since }
          eventsRef.current.push(t.open)
          setEventList([...eventsRef.current])
        }
      } else if (t.since !== null && now - t.lastOn > GRACE_MS) {
        t.since = null
        t.open = null
      }
    }

    const analyse = () => {
      const video = videoRef.current
      if (!video || !face || document.hidden || video.readyState < 2 || !video.videoWidth) return
      const now = performance.now()

      const res = face.detectForVideo(video, now)
      const faces = res.faceLandmarks.length

      let away = false
      if (faces >= 1) {
        // Head pose from landmark geometry
        const lm = res.faceLandmarks[0]
        const nose = lm[1], left = lm[234], right = lm[454], top = lm[10], chin = lm[152]
        const yaw = (nose.x - left.x) / (right.x - left.x || 1)
        const pitch = (nose.y - top.y) / (chin.y - top.y || 1)
        const headAway = yaw < YAW_MIN || yaw > YAW_MAX || pitch < PITCH_MIN || pitch > PITCH_MAX

        // Eye gaze from blendshapes
        const b: Record<string, number> = {}
        for (const c of res.faceBlendshapes[0]?.categories ?? []) b[c.categoryName] = c.score
        const sideA = ((b.eyeLookOutLeft ?? 0) + (b.eyeLookInRight ?? 0)) / 2
        const sideB = ((b.eyeLookInLeft ?? 0) + (b.eyeLookOutRight ?? 0)) / 2
        const up = ((b.eyeLookUpLeft ?? 0) + (b.eyeLookUpRight ?? 0)) / 2
        const gazeAway = Math.max(sideA, sideB) > GAZE_SIDE || up > GAZE_UP

        away = headAway || gazeAway
      }

      if (objects && tick % OBJECT_EVERY === 0) {
        const det = objects.detectForVideo(video, now).detections
        const names = det.map((d) => d.categories[0]?.categoryName?.toLowerCase() || "")
        phoneSeen = names.some((n) => n.includes("phone") || n.includes("cell"))
        peopleSeen = names.filter((n) => n === "person").length
      }
      tick++

      update("no_face", faces === 0, now)
      update("multiple_people", faces > 1 || peopleSeen > 1, now)
      update("looking_away", away, now)
      update("phone", phoneSeen, now)

      setDiagnostics({ faces, phoneSeen, peopleSeen, isAway: away })

      // Immediate visual warning for snappy UX
      let instant: ProctorEventType | null = null
      if (faces > 1 || peopleSeen > 1) {
        instant = "multiple_people"
      } else if (phoneSeen) {
        instant = "phone"
      } else if (faces === 0) {
        instant = "no_face"
      } else if (away) {
        instant = "looking_away"
      }
      setInstantWarning(instant)

      const tr = tracksRef.current
      showWarning(
        tr.multiple_people.open
          ? "multiple_people"
          : tr.phone.open
          ? "phone"
          : tr.no_face.open
          ? "no_face"
          : tr.looking_away.open
          ? "looking_away"
          : null
      )
    }

    const onVisibility = () => {
      const now = performance.now()
      if (document.hidden) {
        hiddenAt = now
        setIsTabActive(false)
        setTabSwitchCount((c) => c + 1)
        hiddenEvent = { type: "tab_switch", startedAt: now - startRef.current, durationMs: 0 }
        eventsRef.current.push(hiddenEvent)
        setEventList([...eventsRef.current])
      } else {
        setIsTabActive(true)
        if (hiddenEvent && hiddenAt > 0) {
          const dur = now - hiddenAt
          hiddenEvent.durationMs = dur
          setEventList([...eventsRef.current])
          setTabSwitchAlert({
            count: eventsRef.current.filter((e) => e.type === "tab_switch").length,
            durationSeconds: Math.max(1, Math.round(dur / 1000)),
          })
          hiddenEvent = null
        }
      }
    }
    document.addEventListener("visibilitychange", onVisibility)

    ;(async () => {
      try {
        let fileset
        try {
          fileset = await FilesetResolver.forVisionTasks(LOCAL_WASM_URL)
        } catch (localErr) {
          console.warn("[proctoring] local wasm failed, using cdn", localErr)
          fileset = await FilesetResolver.forVisionTasks(CDN_WASM_URL)
        }

        const [f, o] = await Promise.all([
          FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: FACE_MODEL },
            runningMode: "VIDEO",
            numFaces: 3,
            outputFaceBlendshapes: true,
          }),
          ObjectDetector.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: OBJECT_MODEL },
            runningMode: "VIDEO",
            scoreThreshold: 0.5,
            categoryAllowlist: ["person", "cell phone"],
          }),
        ])
        if (cancelled) {
          f.close()
          o.close()
          return
        }
        face = f
        objects = o
        startRef.current = performance.now()
        setStatus("running")
        timer = window.setInterval(() => {
          try {
            analyse()
          } catch (e) {
            console.warn("[proctoring] frame skipped", e)
          }
        }, TICK_MS)
      } catch (e) {
        // Proctoring is best-effort: the interview carries on without it.
        console.warn("[proctoring] could not start", e)
        if (!cancelled) setStatus("error")
      }
    })()

    return () => {
      cancelled = true
      endRef.current = performance.now()
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisibility)
      face?.close()
      objects?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  /** Snapshot of everything observed so far. Safe to call before or after the camera stops. */
  const getReport = useCallback((): ProctorReport => {
    const end = endRef.current || performance.now()
    const durationMs = Math.max(0, end - startRef.current)
    const events = eventsRef.current.map((e) => ({ ...e }))

    const counts: Record<ProctorEventType, number> = {
      no_face: 0,
      multiple_people: 0,
      looking_away: 0,
      phone: 0,
      tab_switch: 0,
      voice_mismatch: 0,
    }
    let awayMs = 0
    let phoneMs = 0
    for (const e of events) {
      counts[e.type]++
      if (e.type === "no_face" || e.type === "looking_away") awayMs += e.durationMs
      if (e.type === "phone") phoneMs += e.durationMs
    }
    const awayRatio = durationMs ? Math.min(1, awayMs / durationMs) : 0

    // Lenient on purpose: one glance away or one tab switch is never "review".
    const review =
      phoneMs >= 5000 ||
      counts.multiple_people >= 2 ||
      counts.tab_switch >= 3 ||
      counts.voice_mismatch >= 1 ||
      awayRatio > 0.3
    const verdict: ProctorReport["verdict"] = review ? "review" : events.length ? "minor" : "clean"

    return { durationMs, events, counts, awayRatio, verdict }
  }, [])

  /** Record an event detected outside the camera pipeline (e.g. voice biometrics). */
  const logEvent = useCallback((type: ProctorEventType, durationMs = 0) => {
    if (!startRef.current) startRef.current = performance.now()
    eventsRef.current.push({ type, startedAt: performance.now() - startRef.current, durationMs })
    setEventList([...eventsRef.current])
  }, [])

  return {
    status,
    warning,
    instantWarning,
    tabSwitchAlert,
    clearTabSwitchAlert,
    tabSwitchCount,
    isTabActive,
    diagnostics,
    events: eventList,
    getReport,
    logEvent,
  }
}
