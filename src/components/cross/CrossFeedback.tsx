/**
 * What the user sees after tapping Cross here: a bottom sheet when nothing
 * was logged (or a choice is needed), and a banner with Undo when it was.
 */

import { useEffect, useState } from 'react'
import { CrossTarget, formatMiles } from '../../utils/autoCross'
import { isUnitedStates } from '../../utils/regions'
import { AutoCrossSheet, LoggedCrossing } from './useAutoCross'

const UNDO_VISIBLE_MS = 12000

interface CrossSheetProps {
  sheet: AutoCrossSheet
  onChoose: (place: CrossTarget) => void
  onRetry: () => void
  onManual: () => void
  onClose: () => void
}

export function CrossSheet({ sheet, onChoose, onRetry, onManual, onClose }: CrossSheetProps) {
  const secondary = 'flex-1 min-h-12 rounded-xl bg-gray-100 text-gray-700 font-semibold hover:bg-gray-200'

  let title: string
  let body: React.ReactNode
  let actions: React.ReactNode

  if (sheet.kind === 'choose') {
    const allStates = sheet.options.every(option => isUnitedStates(option.location))
    title = allStates ? 'Which state are you entering?' : 'Which state or country are you entering?'
    body = <p className="text-gray-600">You’re within a mile of {sheet.options.length} borders.</p>
    actions = (
      <>
        <div className="flex flex-col gap-2.5">
          {sheet.options.map((option, index) => (
            <button
              key={option.label}
              type="button"
              onClick={() => onChoose(option)}
              className={`min-h-[72px] rounded-2xl px-5 flex items-center justify-between ${
                index === 0
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'bg-blue-50 border-2 border-blue-200 text-blue-900 hover:bg-blue-100'
              }`}
            >
              <span className="text-[22px] font-extrabold text-left">{option.label}</span>
              <span className={`text-[15px] font-semibold ${index === 0 ? 'text-white/90' : 'text-blue-700'}`}>
                {formatMiles(option.distanceMeters)}{index === 0 ? ' · closest' : ''}
              </span>
            </button>
          ))}
        </div>
        <div className="flex gap-2.5">
          <button type="button" onClick={onManual} className={secondary}>Other…</button>
          <button type="button" onClick={onClose} className={secondary}>Cancel</button>
        </div>
      </>
    )
  } else if (sheet.kind === 'not-near-border') {
    title = `You’re still in ${sheet.label}`
    body = (
      <p className="text-gray-600">
        {sheet.nearest
          ? `The nearest border is ${sheet.nearest.label}, ${formatMiles(sheet.nearest.distanceMeters)} away. `
          : 'No border is nearby. '}
        Nothing was logged. Tap Cross here within a mile of the border, or pick the place yourself.
      </p>
    )
    actions = <ManualAndClose onManual={onManual} onClose={onClose} />
  } else if (sheet.kind === 'weak-signal') {
    title = 'Location is too rough to tell'
    body = (
      <p className="text-gray-600">
        Your phone only knows where you are to within {formatMiles(sheet.accuracyMeters)}. It needs about half a mile
        to tell which side of a border you’re on. Nothing was logged.
      </p>
    )
    actions = (
      <>
        <button type="button" onClick={onRetry} className="min-h-14 rounded-2xl bg-blue-600 text-white text-[17px] font-bold hover:bg-blue-700">
          Try again
        </button>
        <div className="flex gap-2.5">
          <button type="button" onClick={onManual} className={secondary}>Choose manually</button>
          <button type="button" onClick={onClose} className={secondary}>Close</button>
        </div>
      </>
    )
  } else if (sheet.kind === 'unknown-place') {
    title = 'Can’t tell where this is'
    body = <p className="text-gray-600">Your location isn’t inside any state or country outline (at sea, or right on a coastline). Nothing was logged.</p>
    actions = <ManualAndClose onManual={onManual} onClose={onClose} />
  } else {
    title = 'Couldn’t find your location'
    body = <p className="text-gray-600">{sheet.message}</p>
    actions = (
      <>
        <button type="button" onClick={onRetry} className="min-h-14 rounded-2xl bg-blue-600 text-white text-[17px] font-bold hover:bg-blue-700">
          Try again
        </button>
        <ManualAndClose onManual={onManual} onClose={onClose} primary={false} />
      </>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="cross-sheet-title"
        onClick={event => event.stopPropagation()}
        className="w-full max-w-lg rounded-t-3xl bg-white px-5 pt-3 pb-8 flex flex-col gap-4 shadow-2xl"
      >
        <div aria-hidden="true" className="self-center h-1.5 w-10 rounded-full bg-gray-300" />
        <div className="space-y-1.5">
          <h2 id="cross-sheet-title" className="text-2xl font-bold text-gray-900 leading-tight">{title}</h2>
          {body}
        </div>
        {actions}
      </section>
    </div>
  )
}

function ManualAndClose({ onManual, onClose, primary = true }: { onManual: () => void; onClose: () => void; primary?: boolean }) {
  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        onClick={onManual}
        className={primary
          ? 'min-h-14 rounded-2xl bg-blue-600 text-white text-[17px] font-bold hover:bg-blue-700'
          : 'min-h-12 rounded-xl bg-gray-100 text-gray-700 font-semibold hover:bg-gray-200'}
      >
        Choose a state or country
      </button>
      <button type="button" onClick={onClose} className="min-h-12 rounded-xl bg-gray-100 text-gray-700 font-semibold hover:bg-gray-200">
        Close
      </button>
    </div>
  )
}

interface UndoBannerProps {
  logged: LoggedCrossing
  onUndo: () => void
  onDismiss: () => void
}

/** "Entered Illinois · 2:14 PM" with a big Undo; hides itself after a while. */
export function UndoBanner({ logged, onUndo, onDismiss }: UndoBannerProps) {
  const [isUndoing, setIsUndoing] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, UNDO_VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [logged, onDismiss])

  const time = new Date(logged.entry.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-lg rounded-2xl bg-slate-900 text-white shadow-2xl px-4 py-3.5 flex items-center gap-3"
    >
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <circle cx="12" cy="12" r="10" /><path d="m7.5 12.5 3 3 6-6.5" />
      </svg>
      <div className="flex-1 min-w-0">
        <p className="font-bold">Entered {logged.entry.location.state ?? logged.entry.location.country} · {time}</p>
        <p className="text-[13px] text-slate-300">{logged.detail}</p>
      </div>
      <button
        type="button"
        disabled={isUndoing}
        onClick={async () => {
          setIsUndoing(true)
          try {
            await onUndo()
          } finally {
            setIsUndoing(false)
          }
        }}
        className="shrink-0 min-h-11 min-w-16 rounded-xl bg-white px-3.5 text-slate-900 font-extrabold hover:bg-slate-100 disabled:opacity-60"
      >
        Undo
      </button>
    </div>
  )
}
