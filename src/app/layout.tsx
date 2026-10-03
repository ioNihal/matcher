import type { Metadata, Viewport } from 'next'
import { Fraunces, Inter_Tight } from 'next/font/google'
import './globals.css'

/**
 * Fraunces carries personality and does the emotional work; Inter Tight keeps forms
 * and small text calm enough to read on a phone in poor light. Both are loaded with
 * `display: swap` so text is readable immediately rather than after the font lands.
 */
const fraunces = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-fraunces',
  axes: ['SOFT', 'WONK', 'opsz'],
})

const interTight = Inter_Tight({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter-tight',
})

export const metadata: Metadata = {
  title: {
    default: 'Find My Crush — add your number, wait for a match',
    template: '%s · Find My Crush',
  },
  description:
    'Put your number in three slots. If the same number lands in one of yours, you both match. Nobody finds out until then.',
  applicationName: 'Find My Crush',
  // No third-party analytics, fonts or scripts: the page must not phone home with
  // a visitor's IP before they have even agreed to anything.
  robots: { index: true, follow: true },
}

export const viewport: Viewport = {
  themeColor: '#12071a',
  width: 'device-width',
  initialScale: 1,
  // Deliberately not `maximum-scale: 1` or `user-scalable: no`; blocking zoom is an
  // accessibility failure.
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${interTight.variable}`}>
      <body>{children}</body>
    </html>
  )
}
