import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'

/**
 * Compact 3-dot overflow action menu rendered with fixed viewport positioning
 * so table containers with overflow clipping never cut off the dropdown.
 */
export default function ActionMenu({ items = [], label = 'More actions', disabled = false }) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState({ top: 0, left: 0 })
  const buttonRef = useRef(null)
  const menuRef = useRef(null)

  const visibleItems = items.filter(Boolean)

  useEffect(() => {
    if (!open) return undefined

    const updatePosition = () => {
      const btn = buttonRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const menuWidth = 188
      const estimatedHeight = visibleItems.length * 36 + 12
      const spaceBelow = window.innerHeight - rect.bottom
      const openUpward = spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight
      const top = openUpward ? Math.max(8, rect.top - estimatedHeight - 6) : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6)
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth))
      setCoords({ top, left })
    }

    updatePosition()

    const handlePointerDown = event => {
      if (
        menuRef.current?.contains(event.target) ||
        buttonRef.current?.contains(event.target)
      ) return
      setOpen(false)
    }

    const handleKeyDown = event => {
      if (event.key === 'Escape') setOpen(false)
    }

    const handleScroll = () => setOpen(false)

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [open, visibleItems.length])

  if (!visibleItems.length) return null

  return (
    <div className="action-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className={`action-menu-trigger ${open ? 'is-open' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={label}
        onClick={event => {
          event.stopPropagation()
          setOpen(prev => !prev)
        }}
      >
        <Icon name="moreVertical" size={16} />
      </button>

      {open && createPortal(
        <div
          ref={menuRef}
          className="action-menu-popover"
          role="menu"
          style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          onClick={event => event.stopPropagation()}
        >
          {visibleItems.map((item, idx) => {
            if (item.href) {
              return (
                <a
                  key={item.key || item.label || idx}
                  href={item.href}
                  target={item.target || '_blank'}
                  rel="noopener noreferrer"
                  role="menuitem"
                  className={`action-menu-item ${item.danger ? 'is-danger' : ''}`}
                  onClick={() => setOpen(false)}
                >
                  {item.icon && <Icon name={item.icon} size={14} />}
                  <span>{item.label}</span>
                </a>
              )
            }

            return (
              <button
                key={item.key || item.label || idx}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.title}
                className={`action-menu-item ${item.danger ? 'is-danger' : ''}`}
                onClick={event => {
                  event.stopPropagation()
                  setOpen(false)
                  item.onClick?.()
                }}
              >
                {item.icon && <Icon name={item.icon} size={14} />}
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>,
        document.body
      )}
    </div>
  )
}
