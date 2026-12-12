import React, { useEffect, useState } from 'react'

const INTRO_DURATION_MS = 2550
const FADE_DURATION_MS = 450

export default function IntroSplash() {
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return false
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    if (!visible) return undefined

    let unmountTimer = null
    const exitTimer = window.setTimeout(() => {
      setExiting(true)
      unmountTimer = window.setTimeout(() => {
        setVisible(false)
      }, FADE_DURATION_MS)
    }, INTRO_DURATION_MS)

    return () => {
      window.clearTimeout(exitTimer)
      if (unmountTimer) {
        window.clearTimeout(unmountTimer)
      }
    }
  }, [visible])

  if (!visible) return null

  return (
    <div
      className={`krin-intro-splash ${exiting ? 'is-exiting' : ''}`}
      role="presentation"
      aria-hidden="true"
    >
      <div className="krin-intro-aura" />
      <div className="krin-intro-grid" />

      <div className="krin-intro-stage">
        <div className="krin-intro-emblem-wrap">
          <svg
            className="krin-intro-emblem"
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="krinTipGrad" x1="72" y1="18" x2="88" y2="34" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#6366F1" />
                <stop offset="100%" stopColor="#06B6D4" />
              </linearGradient>
            </defs>
            <polygon
              className="krin-stroke krin-stroke-1"
              points="16,10 38,32 38,44 16,66"
              fill="#F8FAFC"
            />
            <polygon
              className="krin-stroke krin-stroke-2"
              points="16,74 72,18 88,34 32,90 16,90"
              fill="#F8FAFC"
            />
            <polygon
              className="krin-stroke krin-stroke-3"
              points="72,18 88,18 88,34"
              fill="url(#krinTipGrad)"
            />
            <polygon
              className="krin-stroke krin-stroke-4"
              points="48,60 62,46 92,90 68,90"
              fill="#F8FAFC"
            />
          </svg>
          <div className="krin-intro-sheen" />
        </div>

        <div className="krin-intro-wordmark">
          <span>Krinvoice</span>
        </div>
      </div>
    </div>
  )
}
