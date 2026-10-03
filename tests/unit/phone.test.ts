import { describe, expect, it } from 'vitest'
import {
  formatPhoneForDisplay,
  InvalidPhoneError,
  isValidIndianPhone,
  maskPhone,
  normalizeIndianPhone,
  phoneLastTwo,
  redactPhones,
} from '@/lib/phone'

describe('normalizeIndianPhone', () => {
  const valid: Array<[string, string]> = [
    ['9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+91-98765-43210', '+919876543210'],
    ['+91 (98765) 43210', '+919876543210'],
    ['0091 98765 43210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['  9876543210  ', '+919876543210'],
    ['6xxxxxxxxx'.replace(/x/g, '1'), '+916111111111'],
    ['7000000000', '+917000000000'],
    ['8000000000', '+918000000000'],
  ]

  it.each(valid)('normalises %s', (input, expected) => {
    expect(normalizeIndianPhone(input)).toBe(expected)
  })

  const invalid: Array<[string, string]> = [
    ['', 'empty'],
    ['98765', 'too short'],
    ['987654321', '9 digits'],
    ['98765432101', '11 digits, not a country-code prefix'],
    ['+1 415 555 0123', 'US number'],
    ['+44 7911 123456', 'UK number'],
    ['011 2345 6789', 'landline with STD code'],
    ['1234567890', 'leading 1 is not a mobile prefix'],
    ['5876543210', 'leading 5 is not a mobile prefix'],
    ['0987654321', '9 digits after the trunk prefix'],
    ['0091987654321099', 'trailing digits'],
    ['+91 08765 43210', 'malformed country code grouping'],
    ['abc', 'letters'],
    ['++919876543210', 'double prefix'],
  ]

  it.each(invalid)('rejects %s (%s)', (input) => {
    expect(() => normalizeIndianPhone(input)).toThrow(InvalidPhoneError)
    expect(isValidIndianPhone(input)).toBe(false)
  })

  it('rejects non-string input without throwing a TypeError', () => {
    expect(() => normalizeIndianPhone(undefined as unknown as string)).toThrow(InvalidPhoneError)
    expect(() => normalizeIndianPhone(12345 as unknown as string)).toThrow(InvalidPhoneError)
  })

  it('produces identical output for every spelling of the same number', () => {
    const forms = ['9876543210', '09876543210', '+919876543210', '00919876543210', '+91 98765 43210']
    const normalised = new Set(forms.map(normalizeIndianPhone))
    expect(normalised.size).toBe(1)
  })
})

describe('masking', () => {
  it('masks all but the last two digits', () => {
    expect(maskPhone('+919876543210')).toBe('+91 ••••• 10')
    expect(maskPhone('+919876543210')).not.toContain('98765')
    expect(maskPhone('+919876543210')).not.toContain('43210')
  })

  it('falls back to a fully masked value for non-conforming input', () => {
    expect(maskPhone('garbage')).toBe('+91 ••••••••••')
  })

  it('extracts the last two digits', () => {
    expect(phoneLastTwo('+919876543210')).toBe('10')
    expect(phoneLastTwo('+916111111111')).toBe('11')
  })

  it('formats for display', () => {
    expect(formatPhoneForDisplay('+919876543210')).toBe('+91 98765 43210')
    expect(formatPhoneForDisplay('garbage')).toBe('garbage')
  })
})

describe('redactPhones', () => {
  it('scrubs E.164 numbers', () => {
    expect(redactPhones('user +919876543210 logged in')).toBe('user +91•••••••••• logged in')
    expect(redactPhones('dialed 919876543210 twice')).toBe('dialed +91•••••••••• twice')
  })

  it('scrubs bare 10-digit numbers, including grouped ones', () => {
    expect(redactPhones('target 9876543210')).toBe('target 98765•••••')
    expect(redactPhones('target 98765 43210')).toBe('target 98765 •••••')
  })

  it('leaves unrelated text untouched', () => {
    expect(redactPhones('crush submitted successfully')).toBe('crush submitted successfully')
    expect(redactPhones('order 1234567890 shipped')).toBe('order 1234567890 shipped')
  })

  it('never leaves a 10-digit run starting 6-9 intact', () => {
    const sample = 'a 6123456789 b 7123456789 c 8123456789 d 9123456789'
    const result = redactPhones(sample)
    expect(result).not.toMatch(/[6-9]\d{9}/)
  })
})