import React from "react"
import { AnimatePresence, motion } from "framer-motion"
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  Mic,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  Smartphone,
  Square,
  Users,
  X,
} from "lucide-react"
import type { IdentityGuard } from "./useIdentityGuard"

/** Calibration prompt (read aloud + show your face) and live identity status for the tech interview. */

interface Props {
  guard: IdentityGuard
  cameraOn: boolean
  onStartCamera: () => void
  onToggleCamera?: () => void
  videoRef?: React.RefObject<HTMLVideoElement | null>
  proctor?: any
}

const faceTone: Record<string, string> = {
  verified: "bg-[#2e2a72] text-white border-transparent",
  borderline: "bg-amber-500 text-white border-transparent",
  mismatch: "bg-rose-600 text-white border-transparent",
  multiple_faces: "bg-rose-600 text-white border-transparent",
  no_face: "bg-amber-500 text-white border-transparent",
  error: "bg-[#2e2a72] text-white border-transparent",
}
const faceLabel: Record<string, string> = {
  verified: "Face verified",
  borderline: "Face: low confidence",
  mismatch: "Face mismatch",
  multiple_faces: "Multiple faces",
  no_face: "Face not visible",
  error: "Face check offline",
  not_enrolled: "Face not enrolled",
}

export function FaceMatchPill({ guard }: { guard: IdentityGuard }) {
  if (!guard.faceEnrolled || guard.phase !== "enrolled") return null
  const st = guard.live?.status ?? "verified"
  const good = st === "verified"
  return (
    <div
      className={`absolute bottom-2 right-2 z-20 flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono font-bold backdrop-blur-md ${good ? "bg-emerald-600/85 text-white" : st === "mismatch" || st === "multiple_faces" ? "bg-rose-600/90 text-white" : "bg-amber-400/90 text-neutral-950"
        }`}
      title="Live face match against the face enrolled during calibration"
    >
      <ScanFace size={11} />
      <span>
        {guard.live ? (faceLabel[st] ?? st) : "Face ID armed"}
        {guard.live?.similarity != null ? ` · ${Math.round(guard.live.similarity * 100)}%` : ""}
      </span>
    </div>
  )
}

export default function IdentityCheckPanel({
  guard,
  cameraOn,
  onStartCamera,
  onToggleCamera,
  videoRef,
  proctor,
}: Props) {
  const { availability, phase } = guard
  if (!availability.checked || (!availability.face && !availability.voice)) return null

  const faceOk = guard.facesInView === 1
  const progress = Math.min(100, (guard.recordSeconds / guard.maxRecordSeconds) * 100)

  return (
    <div className="space-y-4">
      {/* Impersonation alert */}
      <AnimatePresence>
        {guard.alert && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex items-center justify-between rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-900 shadow-lg"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                {guard.alert.kind === "voice_mismatch" ? <Mic size={20} /> : <ScanFace size={20} />}
              </div>
              <div>
                <h4 className="text-sm font-bold tracking-wide">
                  {guard.alert.kind === "voice_mismatch"
                    ? "VOICE MISMATCH DETECTED"
                    : guard.alert.kind === "multiple_faces"
                      ? "ANOTHER PERSON IN FRAME"
                      : "FACE MISMATCH DETECTED — POSSIBLE IMPERSONATION"}
                </h4>
                <p className="text-xs text-rose-700">{guard.alert.message} This has been logged in the integrity report.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={guard.clearAlert}
              className="rounded-lg p-1.5 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
              title="Dismiss"
            >
              <X size={18} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Enrolled: compact live status bar */}
      {(phase === "enrolled" || phase === "skipped") && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs text-xs">
          <div className="flex items-center gap-2 flex-wrap font-semibold text-neutral-600">
            <ShieldCheck size={15} className={phase === "skipped" ? "text-amber-600" : "text-emerald-600"} />
            <span className="font-black text-neutral-900">Identity guard</span>
            {phase === "skipped" ? (
              <span className="text-amber-700">Skipped — this is noted in the integrity report.</span>
            ) : (
              <>
                {guard.faceEnrolled && (
                  <span className={`px-2 py-0.5 rounded-md border font-bold ${faceTone[guard.live?.status ?? "verified"] ?? faceTone.error}`}>
                    {guard.live ? faceLabel[guard.live.status] ?? guard.live.status : "Face enrolled"}
                    {guard.live?.similarity != null ? ` · ${Math.round(guard.live.similarity * 100)}%` : ""}
                  </span>
                )}
                {guard.voiceEnrolled && (
                  <span
                    className={`px-2 py-0.5 rounded-md border font-bold ${guard.voiceLast?.flagged ? faceTone.mismatch : guard.voiceLast?.status === "borderline" ? faceTone.borderline : faceTone.verified
                      }`}
                  >
                    {guard.voiceLast
                      ? `Voice ${guard.voiceLast.status.replace("_", " ")}${guard.voiceLast.similarity != null ? ` · ${Math.round(guard.voiceLast.similarity * 100)}%` : ""}`
                      : `Voice enrolled (${guard.enrollResult.voice?.quality ?? "ok"})`}
                  </span>
                )}
                <span className="text-neutral-400">
                  {guard.stats.liveChecks} live face checks{guard.stats.flaggedChecks ? ` · ${guard.stats.flaggedChecks} flagged` : ""}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={guard.reset}
            className="px-2.5 py-1 rounded-lg bg-[#2e2a72] hover:bg-[#232057] text-white font-bold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs transition-colors"
          >
            <RotateCcw size={11} className="text-white" /> Re-calibrate
          </button>
        </div>
      )}

      {/* Calibration card — 2-column layout matching design screenshot */}
      {(phase === "idle" || phase === "recording" || phase === "processing" || phase === "failed") && (
        <div className="rounded-3xl bg-white dark:bg-[#12111a] border border-neutral-200/80 dark:border-white/10 shadow-md p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left Column: Instructions, Sentence, Live Status Pills */}
            <div className="lg:col-span-6 space-y-4 sm:space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0 border border-[#2e2a72]/20 shadow-2xs">
                  <ScanFace size={22} className="text-[#2e2a72]" />
                </div>
                <span className="px-3 py-1 rounded-full bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20 text-[10.5px] font-extrabold uppercase tracking-wider">
                  Step 1 · Identity Check Before The Interview
                </span>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white tracking-tight leading-snug">
                  Read the sentence aloud while looking at the camera
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium leading-relaxed">
                  {availability.voice && availability.face
                    ? "Your voice and face are enrolled together, then checked continuously during the interview to prevent impersonation."
                    : availability.face
                      ? "Your face is enrolled and checked continuously during the interview to prevent impersonation."
                      : "Your voice is enrolled and every spoken answer is checked against it."}{" "}
                  Only similarity scores are kept — no images or audio are stored.
                </p>
              </div>

              {/* Quote box */}
              <blockquote className="p-5 rounded-2xl bg-[#F8F7FF] dark:bg-[#1a1828] border border-[#2e2a72]/15 dark:border-white/10 text-sm sm:text-[15px] font-bold text-neutral-900 dark:text-neutral-100 leading-relaxed">
                “{guard.sentence}”
              </blockquote>

              {/* Live Status Pills */}
              <div className="flex items-center gap-2.5 flex-wrap text-xs font-bold pt-1">
                {availability.face && (
                  <div className="px-3.5 py-2 rounded-xl bg-[#2e2a72] text-white flex items-center gap-2 shadow-2xs">
                    <Camera size={14} className="text-white" />
                    <span>
                      {!cameraOn
                        ? "Camera is off"
                        : faceOk
                          ? "Face in view ✓"
                          : guard.facesInView > 1
                            ? "Only you may be in frame"
                            : "Show your face to camera"}
                    </span>
                  </div>
                )}

                {availability.face && (
                  <div className="px-3.5 py-2 rounded-xl bg-[#2e2a72] text-white flex items-center gap-2 shadow-2xs">
                    <ScanFace size={14} className="text-white" />
                    <span>
                      Face frames: {guard.framesCaptured}/{guard.maxFrames}
                    </span>
                  </div>
                )}

                {availability.voice && (
                  <div className="px-3.5 py-2 rounded-xl bg-[#2e2a72] text-white flex items-center gap-2 shadow-2xs">
                    <Mic size={14} className={guard.phase === "recording" ? "animate-pulse text-rose-300" : "text-white"} />
                    <span>{guard.phase === "recording" ? `Recording… ${guard.recordSeconds}s` : "Microphone ready"}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Live Camera Standby Viewport */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-neutral-200/90 dark:border-white/10 bg-white dark:bg-[#151421] shadow-2xs overflow-hidden">
                {/* Camera Header Bar */}
                <div className="flex items-center justify-between px-4 py-2.5 bg-neutral-50 dark:bg-white/5 border-b border-neutral-200 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <div
                      className={`h-2.5 w-2.5 rounded-full ${cameraOn ? "bg-emerald-500 animate-pulse" : "bg-neutral-400"
                        }`}
                    />
                    <span className="text-[11px] font-bold text-neutral-800 dark:text-neutral-200 uppercase tracking-wide">
                      {cameraOn ? "Proctoring Camera" : "Camera Standby"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={onToggleCamera || onStartCamera}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#2e2a72] hover:bg-[#232057] text-white flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {cameraOn ? <CameraOff size={12} className="text-white" /> : <Camera size={12} className="text-white" />}
                    <span>{cameraOn ? "Turn Off" : "Enable"}</span>
                  </button>
                </div>

                {/* Video Viewport */}
                <div className="relative aspect-[16/9] w-full bg-[#0a0a0f] overflow-hidden flex items-center justify-center">
                  {cameraOn ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full scale-x-[-1] object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center p-6 text-center text-neutral-400">
                      <Camera size={28} className="mb-1 text-neutral-500" />
                      <span className="text-xs font-semibold text-neutral-300">Camera Off</span>
                      <button
                        type="button"
                        onClick={onStartCamera}
                        className="mt-3 px-4 py-2 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <Camera size={13} />
                        <span>Turn On Camera</span>
                      </button>
                    </div>
                  )}

                  {/* Overlays on camera */}
                  {cameraOn && (
                    <>
                      {proctor?.instantWarning === "phone" && (
                        <div className="absolute inset-x-2 top-2 z-20 flex items-center justify-center gap-1.5 rounded-lg bg-rose-600/95 px-2 py-1 text-white text-[10.5px] font-bold shadow-md">
                          <Smartphone size={13} className="animate-bounce" />
                          <span>🚨 PHONE DETECTED IN VIEW</span>
                        </div>
                      )}
                      {proctor?.instantWarning === "multiple_people" && (
                        <div className="absolute inset-x-2 top-2 z-20 flex items-center justify-center gap-1.5 rounded-lg bg-rose-600/95 px-2 py-1 text-white text-[10.5px] font-bold shadow-md">
                          <Users size={13} className="animate-bounce" />
                          <span>🚨 MULTIPLE PEOPLE IN FRAME</span>
                        </div>
                      )}
                      {proctor?.instantWarning === "looking_away" && (
                        <div className="absolute inset-x-2 top-2 z-20 flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/95 px-2 py-1 text-neutral-950 text-[10.5px] font-bold shadow-md">
                          <Eye size={13} />
                          <span>⚠️ LOOKING AWAY FROM SCREEN</span>
                        </div>
                      )}
                      <FaceMatchPill guard={guard} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Progress bar during recording */}
          {guard.phase === "recording" && (
            <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden">
              <div className="h-full bg-[#2e2a72] transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}

          {guard.error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{guard.error}</span>
            </div>
          )}

          {/* Card Bottom Footer */}
          <div className="pt-5 border-t border-neutral-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <span className="text-xs font-medium text-neutral-400">
              The interview starts automatically once your voice and face are verified.
            </span>

            <div className="flex items-center gap-2.5 shrink-0">
              {!cameraOn && (
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="px-4 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Camera size={14} className="text-white" />
                  <span>Turn on camera</span>
                </button>
              )}

              {guard.phase === "recording" ? (
                <button
                  type="button"
                  onClick={guard.finishCalibration}
                  disabled={guard.recordSeconds < guard.minRecordSeconds}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                >
                  <Square size={13} />
                  <span>Done reading</span>
                </button>
              ) : guard.phase === "processing" ? (
                <span className="px-5 py-2.5 rounded-xl bg-neutral-100 text-neutral-600 text-xs font-bold flex items-center gap-1.5">
                  <Activity size={13} className="animate-spin text-[#2e2a72]" />
                  <span>Verifying voice &amp; face…</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={guard.startCalibration}
                  disabled={!cameraOn}
                  className="px-5 py-2.5 rounded-xl bg-[#2e2a72] hover:bg-[#232057] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                >
                  {guard.phase === "failed" ? <RotateCcw size={13} /> : <Mic size={14} />}
                  <span>{guard.phase === "failed" ? "Try again" : "Start recording"}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {phase === "enrolled" && guard.enrollResult.face?.enrolled && guard.stats.liveChecks === 0 && (
        <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5 px-1">
          <CheckCircle2 size={12} />
          Identity enrolled ({guard.enrollResult.face.frames_used} face frames
          {guard.voiceEnrolled ? `, ${guard.enrollResult.voice?.speech_seconds}s of speech` : ""}). Live checks start now.
        </div>
      )}
    </div>
  )
}
