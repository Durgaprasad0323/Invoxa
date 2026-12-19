import React, { useState } from 'react'

const BILLING_UNIT_OPTIONS = [
  ['Pcs', 'Piece (Pcs)'], ['Nos', 'Number (Nos)'], ['Kg', 'Kilogram (Kg)'], ['Gram', 'Gram (g)'],
  ['Litre', 'Litre (L)'], ['ml', 'Millilitre (ml)'], ['Meter', 'Metre (m)'], ['cm', 'Centimetre (cm)'],
  ['sq ft', 'Square foot (sq ft)'], ['sq m', 'Square metre (sq m)'], ['Box', 'Box'], ['Pack', 'Pack'],
  ['Set', 'Set'], ['Pair', 'Pair'], ['Dozen', 'Dozen'], ['Hour', 'Hour'], ['Day', 'Day'],
  ['Week', 'Week'], ['Month', 'Month'], ['Session', 'Session'], ['Trip', 'Trip'], ['Job', 'Job'],
  ['Service', 'Service'], ['Plate', 'Plate'], ['Test', 'Test'], ['Night', 'Night'], ['Term', 'Term']
]

const normalizedUnit = value => String(value || '').trim().toLowerCase()
const getKnownUnit = value => BILLING_UNIT_OPTIONS.find(([unit]) => normalizedUnit(unit) === normalizedUnit(value))
const isKnownUnit = value => Boolean(getKnownUnit(value))

export default function BillingUnitSelect({ value = '', onChange, label = 'Unit', className }) {
  const [customMode, setCustomMode] = useState(() => Boolean(value) && !isKnownUnit(value))
  const hasCustomValue = Boolean(value) && !isKnownUnit(value)
  const isCustomMode = hasCustomValue || (!value && customMode)

  return (
    <>
      <select
        aria-label={label}
        className={className}
        value={isCustomMode ? '__custom__' : (getKnownUnit(value)?.[0] || '')}
        onChange={event => {
          if (event.target.value === '__custom__') {
            setCustomMode(true)
            onChange('')
            return
          }
          setCustomMode(false)
          onChange(event.target.value)
        }}
      >
        <option value="">Select a unit</option>
        {BILLING_UNIT_OPTIONS.map(([unit, unitLabel]) => <option key={unit} value={unit}>{unitLabel}</option>)}
        <option value="__custom__">Other / custom unit…</option>
      </select>
      {isCustomMode && (
        <input
          aria-label={`Custom ${label.toLowerCase()}`}
          value={value || ''}
          onChange={event => onChange(event.target.value)}
          placeholder="Type a unit, e.g. pallet"
        />
      )}
    </>
  )
}
