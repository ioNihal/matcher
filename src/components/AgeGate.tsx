'use client'

import { useState } from 'react'
/**
 * Blocking 18+ gate.
 *
 * Asks for a one-tap attestation rather than a date of birth, because we have no
 * use for a DOB: not for the matching logic, not for marketing, and not for
 * analytics. Collecting it would be data we have no business holding.
 *
 * The durable record is written server-side as `ageVerifiedAt` during registration;
 * this overlay only saves the user from re-answering on every navigation.
 */
export function AgeGate({ onAccept }: { onAccept: () => void }) {
  const [declined, setDeclined] = useState(false)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-plum-950/95 px-5 backdrop-blur-sm">
      <div className="card w-full max-w-sm p-7 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-blush-400">
          Before you start
        </p>

        <h2 className="mt-3 text-3xl">18 or older?</h2>

        <p className="mt-3 text-sm leading-relaxed text-mist">
          Find My Crush is for adults only. We do not ask for your date of birth — just your
          confirmation.
        </p>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={onAccept}
            className="w-full rounded-xl bg-violet-500 px-5 py-3.5 font-semibold transition hover:bg-violet-400"
          >
            Yes, I am 18 or older
          </button>
          <button
            type="button"
            onClick={() => setDeclined(true)}
            className="w-full rounded-xl border border-violet-400/25 px-5 py-3.5 font-semibold text-mist transition hover:text-cream"
          >
            No
          </button>
        </div>

        {declined ? (
          <p className="mt-5 text-sm text-blush-400">
            Then this service is not for you, and there is nothing further to do here.
          </p>
        ) : null}
      </div>
    </div>
  )
}
