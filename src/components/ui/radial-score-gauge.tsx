"use client"

import React, { useEffect, useState } from "react"
import { motion, useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"

export interface RadialScoreGaugeProps {
  /** Score value from 0 to 100 */
  score: number
  /** Recommendation band shown at the bottom, e.g. "No Hire", "Strong Hire", "Hire" */
  band?: string
  /** Subtitle inside the circle below the percentage, defaults to "FINAL FIT SCORE" */
  label?: string
  /** Optional container class name */
  className?: string
  /** Optional size variant */
  size?: "sm" | "md" | "lg"
  /** Whether to animate on mount / value change */
  animated?: boolean
}

const sizeMap = {
  sm: {
    cardClass: "w-full max-w-[270px] aspect-square p-5",
    radius: 82,
    strokeWidth: 9,
    scoreText: "text-4xl",
    percentText: "text-xl",
    labelText: "text-[10px]",
    bandText: "text-base",
    tickOffset: 22,
  },
  md: {
    cardClass: "w-full max-w-[330px] aspect-square p-6 sm:p-7",
    radius: 96,
    strokeWidth: 10,
    scoreText: "text-5xl sm:text-[54px]",
    percentText: "text-2xl sm:text-[28px]",
    labelText: "text-[11.5px] sm:text-xs",
    bandText: "text-lg sm:text-[20px]",
    tickOffset: 25,
  },
  lg: {
    cardClass: "w-full max-w-[380px] aspect-square p-8",
    radius: 110,
    strokeWidth: 12,
    scoreText: "text-6xl sm:text-[62px]",
    percentText: "text-3xl",
    labelText: "text-xs",
    bandText: "text-xl sm:text-2xl",
    tickOffset: 28,
  },
}

/**
 * 270-degree Radial Score Gauge matching the VantaOS / ReqruitIQ Final Summary specification.
 * Displays circular background track, active progress arc with rounded caps, 0-25-50-75-100 ticks,
 * center score % + FINAL FIT SCORE, and bottom recommendation band.
 */
export function RadialScoreGauge({
  score = 0,
  band = "No Hire",
  label = "FINAL FIT SCORE",
  className,
  size = "md",
  animated = true,
}: RadialScoreGaugeProps) {
  const reduceMotion = useReducedMotion() === true
  const cfg = sizeMap[size] || sizeMap.md

  // Clamped numeric score
  const clampedScore = Math.min(100, Math.max(0, Math.round(Number.isFinite(score) ? score : 0)))
  const [displayScore, setDisplayScore] = useState(animated && !reduceMotion ? 0 : clampedScore)

  useEffect(() => {
    if (!animated || reduceMotion) {
      setDisplayScore(clampedScore)
      return
    }

    let start = 0
    const duration = 1000 // 1s
    const startTime = performance.now()

    const step = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(1, elapsed / duration)
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3)
      const current = Math.round(start + (clampedScore - start) * eased)
      setDisplayScore(current)

      if (progress < 1) {
        requestAnimationFrame(step)
      } else {
        setDisplayScore(clampedScore)
      }
    }

    const animId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(animId)
  }, [clampedScore, animated, reduceMotion])

  // Center of circle at (cx, cy)
  const cx = 150
  const cy = 138
  const r = cfg.radius
  const strokeWidth = cfg.strokeWidth

  // 270 degree sweep from -135deg (bottom-left) to +135deg (bottom-right)
  // 0deg is straight up (12 o'clock, 50 tick)
  const startAngleDeg = -135
  const endAngleDeg = 135
  const totalSweepDeg = 270

  const toRad = (deg: number) => (deg * Math.PI) / 180

  const getPoint = (angleDeg: number, radius: number) => {
    const rad = toRad(angleDeg)
    return {
      x: cx + radius * Math.sin(rad),
      y: cy - radius * Math.cos(rad),
    }
  }

  // Arc path string from startAngleDeg to endAngleDeg
  const pStart = getPoint(startAngleDeg, r)
  const pEnd = getPoint(endAngleDeg, r)
  const arcPath = `M ${pStart.x.toFixed(2)} ${pStart.y.toFixed(2)} A ${r} ${r} 0 1 1 ${pEnd.x.toFixed(2)} ${pEnd.y.toFixed(2)}`

  // Total arc length
  const arcLength = 2 * Math.PI * r * (totalSweepDeg / 360)

  // Fraction for active arc:
  // If score === 0, show a short capsule (~4.5% of arc) matching mockup image
  const pct = clampedScore / 100
  const effectivePct = clampedScore > 0 ? pct : 0.045
  const targetOffset = arcLength * (1 - effectivePct)

  // 5 tick marks: 0, 25, 50, 75, 100
  const ticks = [
    { value: 0, label: "0" },
    { value: 25, label: "25" },
    { value: 50, label: "50" },
    { value: 75, label: "75" },
    { value: 100, label: "100" },
  ]

  const rTickStart = r + strokeWidth / 2 + 1.5
  const rTickEnd = rTickStart + 8.5
  const rLabel = r + cfg.tickOffset + 5

  return (
    <div
      className={cn(
        "vanta-radial-gauge rounded-[32px] border border-[#cbc5f5] bg-white shadow-[0_8px_32px_rgba(101,88,232,0.06)] dark:bg-[#12111a] dark:border-[#5e4de6]/30 flex flex-col items-center justify-between select-none transition-all",
        cfg.cardClass,
        className
      )}
    >
      {/* Gauge Visual Box */}
      <div className="relative w-full aspect-[300/250] flex items-center justify-center">
        <svg
          viewBox="0 0 300 250"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          {/* Background Arc Track */}
          <path
            d={arcPath}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            className="text-[#ebe8fb] dark:text-[#211e3b]"
          />

          {/* Active Progress Arc */}
          <motion.path
            d={arcPath}
            fill="none"
            stroke="#6355e7"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={arcLength}
            initial={animated && !reduceMotion ? { strokeDashoffset: arcLength } : { strokeDashoffset: targetOffset }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{
              duration: animated && !reduceMotion ? 1.15 : 0,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="drop-shadow-[0_2px_10px_rgba(99,85,231,0.38)] dark:stroke-[#7869f8]"
          />

          {/* Radial Tick Marks and Numerical Labels */}
          {ticks.map((t) => {
            const angleDeg = startAngleDeg + (t.value / 100) * totalSweepDeg
            const p1 = getPoint(angleDeg, rTickStart)
            const p2 = getPoint(angleDeg, rTickEnd)
            const pL = getPoint(angleDeg, rLabel)

            return (
              <g key={t.value} className="pointer-events-none">
                {/* Radial Tick Line */}
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  className="text-[#b5b0e8] dark:text-[#4b4676]"
                />
                {/* Tick Number Label */}
                <text
                  x={pL.x}
                  y={pL.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="font-bold text-[12.5px] fill-[#58547f] dark:fill-[#9c97c8]"
                  style={{ fontFamily: "inherit" }}
                >
                  {t.label}
                </text>
              </g>
            )
          })}
        </svg>

        {/* Center Readout: Huge Percentage + FINAL FIT SCORE */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none -mt-1">
          <div className="flex items-baseline justify-center leading-none">
            <span
              className={cn(
                "vanta-gauge-score font-black tracking-tight text-[#1a1744] dark:text-white tabular-nums",
                cfg.scoreText
              )}
            >
              {displayScore}
            </span>
            <span
              className={cn(
                "vanta-gauge-score font-black text-[#1a1744] dark:text-white ml-0.5",
                cfg.percentText
              )}
            >
              %
            </span>
          </div>
          <span
            className={cn(
              "vanta-gauge-label mt-1.5 font-black uppercase tracking-[0.18em] text-[#1a1744] dark:text-[#e2e0fb] text-center",
              cfg.labelText
            )}
          >
            {label}
          </span>
        </div>
      </div>

      {/* Bottom Recommendation Band */}
      {band && (
        <div
          className={cn(
            "vanta-gauge-band font-bold text-[#524e7b] dark:text-[#c4c0ea] text-center tracking-tight pb-1 transition-colors",
            cfg.bandText
          )}
        >
          {band}
        </div>
      )}
    </div>
  )
}

// Named alias for convenience
export const FinalFitScoreMeter = RadialScoreGauge
export default RadialScoreGauge
