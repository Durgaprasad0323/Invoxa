import React, { useEffect, useRef, useState } from 'react'

const INTRO_DURATION_MS = 3000
const FADE_DURATION_MS = 450

export default function IntroSplash() {
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return false
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [exiting, setExiting] = useState(false)
  const videoRef = useRef(null)
  const exitTimerRef = useRef(null)

  const triggerExit = () => {
    setExiting(prev => {
      if (prev) return prev
      exitTimerRef.current = window.setTimeout(() => {
        setVisible(false)
      }, FADE_DURATION_MS)
      return true
    })
  }

  useEffect(() => {
    if (!visible) return undefined

    const videoEl = videoRef.current
    if (videoEl) {
      videoEl.currentTime = 0
      const playPromise = videoEl.play()
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {})
      }
    }

    const durationTimer = window.setTimeout(() => {
      triggerExit()
    }, INTRO_DURATION_MS)

    return () => {
      window.clearTimeout(durationTimer)
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current)
      }
    }
  }, [visible])

  if (!visible) return null

  return (
    <div
      className={`krin-intro-splash ${exiting ? 'is-exiting' : ''}`}
      role="dialog"
      aria-label="Krinvoice intro animation"
    >
      <video
        ref={videoRef}
        className="krin-intro-video"
        src="/krinvoice-intro.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={triggerExit}
        onError={triggerExit}
      />

      <button
        type="button"
        className="krin-intro-skip"
        onClick={triggerExit}
        aria-label="Skip intro animation"
      >
        Skip
      </button>

      <div className="krin-intro-progress" aria-hidden="true">
        <div className="krin-intro-progress-bar" />
      </div>
    </div>
  )
}
