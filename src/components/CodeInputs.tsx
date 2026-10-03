'use client'

import { useEffect, useRef } from 'react'
import { DigitInput } from './DigitInput'

/**
 * Segmented one-time-code entry.
 *
 * Renders one box per digit because a single field is genuinely painful to use on a
 * phone, but keeps a real focusable input underneath so that:
 *  - screen readers announce a single labelled field rather than six unlabelled ones
 *  - the OS SMS autofill can paste the whole code into it
 *  - paste and backspace work as expected
 *
 * The visible boxes are a rendering of that one value, not six separate inputs.
 */
export function OtpInput({
  value,
  onValueChange,
  disabled,
  length = 6,
}: {
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  length?: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  // Autofocus on mount so a code arriving by SMS can be pasted straight away.
  useEffect(() => {
    if (!disabled) inputRef.current?.focus()
  }, [disabled])

  const digits = Array.from({ length }, (_, index) => value[index] ?? '')

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        aria-label={`${length}-digit verification code`}
        value={value}
        disabled={disabled}
        maxLength={length}
        onChange={(event) => onValueChange(event.target.value.replace(/\D/g, '').slice(0, length))}
        className="absolute inset-0 h-full w-full opacity-0"
      />

      <div className="pointer-events-none flex justify-between gap-2" aria-hidden="true">
        {digits.map((digit, index) => (
          <div
            key={index}
            className={[
              'flex h-14 flex-1 items-center justify-center rounded-xl border text-2xl font-semibold transition',
              digit
                ? 'border-violet-400 bg-violet-500/15 text-cream'
                : 'border-violet-400/20 bg-plum-950/40 text-transparent',
              index === value.length && !disabled ? 'animate-ring border-lime-400' : '',
            ].join(' ')}
          >
            {digit || '0'}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Four-digit PIN entry.
 *
 * Same single-input-behind-the-scenes approach as the OTP field, for the same
 * reasons: autofill, paste, and one accessible field.
 */
export function PinInput({
  value,
  onValueChange,
  disabled,
  autoFocus,
  label = '4-digit PIN',
}: {
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  autoFocus?: boolean
  label?: string
}) {
  return (
    <div>
      <DigitInput
        value={value}
        onValueChange={(next) => onValueChange(next.slice(0, 4))}
        disabled={disabled}
        maxLength={4}
        autoFocus={autoFocus}
        aria-label={label}
        placeholder="••••"
        // Centres the four digits, which makes a mistyped entry obvious at a glance.
        className="text-center text-2xl tracking-[0.6em]"
      />
    </div>
  )
}
