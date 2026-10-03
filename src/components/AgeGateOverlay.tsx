'use client'

import { useEffect, useState } from 'react'
import { AgeGate } from './AgeGate'

const STORAGE_KEY = 'fmc_age_ok'

/**
 * Renders the 18+ overlay until it has been accepted in this browser session.
 *
 * The surrounding page stays a server component so it remains fully indexable and
 * renders without JavaScript; this component only decides whether to cover it.
 *
 * This is a courtesy gate. The control that actually enforces the age requirement
 * is the server-side `ageVerifiedAt` timestamp written during registration, which
 * cannot be bypassed by clearing storage.
 */
export function AgeGateOverlay() {
  const [accepted, setAccepted] = useState<boolean | null>(null)

  // Resolved after mount rather than during render, so the server and client agree
  // on the first paint and there is no hydration mismatch.
  useEffect(() => {
    try {
      setAccepted(window.sessionStorage.getItem(STORAGE_KEY) === '1')
    } catch {
      setAccepted(false)
    }
  }, [])

  // Unresolved: render nothing rather than flashing the page past the gate.
  if (accepted !== false) return null

  return (
    <AgeGate
      onAccept={() => {
        try {
          window.sessionStorage.setItem(STORAGE_KEY, '1')
        } catch {
          // Private browsing can refuse storage; the gate still applies for this
          // page view.
        }
        setAccepted(true)
      }}
    />
  )
}
