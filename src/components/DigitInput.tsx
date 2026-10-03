'use client'

import { forwardRef } from 'react'

/**
 * Digit-only text input.
 *
 * Two behaviours that matter more than they look:
 *
 *  - `inputMode="numeric"` gives an Android/iOS numeric keypad with no shift bar.
 *  - Non-digits are stripped as they are typed, so a pasted "+91 98765-43210" or a
 *    stray space cannot end up in the value. Normalisation proper still happens
 *    server-side; this is only about not making the user fight the field.
 */
export const DigitInput = forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'> & {
    value: string
    onValueChange: (value: string) => void
    /** Maximum characters; also caps the PIN/OTP auto-advance logic. */
    maxLength?: number
  }
>(function DigitInput({ value, onValueChange, maxLength = 10, className = '', ...rest }, ref) {
  return (
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete={rest.autoComplete ?? 'off'}
      // `numeric` alone would allow a decimal point on some keyboards.
      pattern="[0-9]*"
      value={value}
      maxLength={maxLength}
      onChange={(event) => onValueChange(event.target.value.replace(/\D/g, '').slice(0, maxLength))}
      onPaste={(event) => {
        // Same stripping for a paste, which `onChange` handles on most browsers but
        // not consistently across all of them.
        const text = event.clipboardData.getData('text')
        if (text) {
          event.preventDefault()
          onValueChange(text.replace(/\D/g, '').slice(0, maxLength))
        }
      }}
      className={`field ${className}`}
      {...rest}
    />
  )
})
