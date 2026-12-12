import React from 'react'

/**
 * Geometric Krinvoice emblem matching the brand logo:
 * Obsidian-navy geometric K strokes with the signature electric indigo triangle tip.
 */
export function KrinvoiceMark({ size = 32, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Top-left vertical wedge */}
      <polygon points="16,10 38,32 38,44 16,66" fill="#090B1A" />
      {/* Main rising diagonal arm */}
      <polygon points="16,74 72,18 88,34 32,90 16,90" fill="#090B1A" />
      {/* Signature electric cobalt-indigo tip */}
      <polygon points="72,18 88,18 88,34" fill="#4F46E5" />
      {/* Lower-right angled leg */}
      <polygon points="48,60 62,46 92,90 68,90" fill="#090B1A" />
    </svg>
  )
}

export default function KrinvoiceLogo({ size = 30, showText = true, className = '' }) {
  return (
    <span className={`krin-logo ${className}`}>
      <span className="krin-logo-mark-wrap">
        <KrinvoiceMark size={size} />
      </span>
      {showText && <span className="krin-logo-text">Krinvoice</span>}
    </span>
  )
}
