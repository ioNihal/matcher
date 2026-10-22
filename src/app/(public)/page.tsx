import Link from 'next/link'
import { ShieldCheck, EyeOff, Hourglass } from 'lucide-react'
import { AgeGateOverlay } from '@/components/AgeGateOverlay'

/**
 * The landing page.
 *
 * Layout is deliberately not the usual hero → feature grid → CTA. The single most
 * important idea in this product is that a one-sided crush is *invisible*, so the
 * page leads with that mechanism, demonstrates it with a worked example, and only
 * then asks for anything.
 */
export default function LandingPage() {
  return (
// Height comes from the layout's flex column. `min-h-dvh` here would add a full
    // viewport on top of the header and footer, forcing a scrollbar on every visit.
    <main className="relative overflow-hidden">
      <Backdrop />

      <div className="relative">
        <section className="shell pt-10 pb-16">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-blush-400">
            Mutual, not speculative
          </p>

          <h1 className="mt-4 text-[clamp(2.6rem,11vw,4.25rem)] leading-[0.95]">
            <span className="text-shimmer">Put your number</span>
            <br />
            in three slots.
          </h1>

          <p className="mt-6 max-w-md text-lg leading-relaxed text-mist">
            If the same number lands in one of yours, you both match. Until then, nobody knows
            anything — not even that you tried.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
<Link
              href="/register"
              className="btn-primary min-h-13 px-7"
            >
              Create your slots
            </Link>
            <Link
              href="/login"
              className="btn-ghost min-h-13 px-7"
            >
              I already have an account
            </Link>
          </div>

          <p className="mt-5 text-xs text-mist/70">
            18+ only. No name, no photo, no profile. Just a number and a PIN.
          </p>
        </section>

        <HowItWorks />
        <Privacy />
      </div>

      <AgeGateOverlay />
    </main>
  )
}

/**
 * Decorative gradient field.
 *
 * Purely presentational, `aria-hidden`, and fixed so it does not repaint during
 * scroll. This is the only "visual" on the page: there are no stock photos of
 * couples, because a photo of two people implies a pairing this product has not
 * made yet.
 */
function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="animate-float absolute -top-24 -left-24 h-96 w-96 rounded-full bg-violet-600/25 blur-3xl" />
      <div
        className="animate-float absolute top-1/3 -right-32 h-[26rem] w-[26rem] rounded-full bg-blush-600/20 blur-3xl"
        style={{ animationDelay: '-3s' }}
      />
      <div
        className="animate-float absolute -bottom-32 left-1/4 h-80 w-80 rounded-full bg-lime-500/10 blur-3xl"
        style={{ animationDelay: '-6s' }}
      />
    </div>
  )
}


/**
 * The mechanism, shown as a concrete exchange rather than an abstract feature list.
 */
function HowItWorks() {
  const steps = [
    {
      icon: EyeOff,
      title: 'You add a number. That is all that happens.',
      body: 'No notification, no status, no "they are not interested". The other person is never told.',
    },
    {
      icon: Hourglass,
      title: 'The slot locks for 30 days.',
      body: 'Set at the moment you submit. Changing it later never shortens or extends a slot you already filled.',
    },
    {
      icon: ShieldCheck,
      title: 'If they add you back, you both find out.',
      body: 'Only then is a match created, and only then does anyone get a text.',
    },
  ]

  return (
    <section className="shell pb-16">
      <h2 className="text-3xl">How it actually works</h2>

      <ol className="mt-7 space-y-4">
        {steps.map(({ icon: Icon, title, body }, index) => (
          <li key={title} className="card flex gap-4 p-5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-violet-400">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-lg">
                <span className="mr-2 text-sm text-blush-400 tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-mist">{body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="card mt-6 p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mist">
          Worked example
        </p>
        <div className="mt-3 space-y-2 font-mono text-sm">
          <p className="text-mist">
            You add <span className="text-cream">98765 43210</span> → nothing visible to anyone
          </p>
          <p className="text-mist">
            They add <span className="text-cream">your number</span> → you both match
          </p>
          <p className="text-mist">
            They never add you → they will never know you tried
          </p>
        </div>
      </div>
    </section>
  )
}

/**
 * The privacy section.
 *
 * Written as plain promises rather than legal prose, because the legal pages exist
 * for the full detail and this section is what someone actually reads.
 */
function Privacy() {
  const promises = [
    'We never show anyone the numbers you have added.',
    'We never tell anyone that their number was entered.',
    'We store your PIN only as a slow one-way hash.',
    'We keep no advertising or analytics trackers on this site.',
    'Delete your account and your data is erased, including your matches.',
  ]

  return (
    <section className="shell pb-16">
      <h2 className="text-3xl">What we promise</h2>

      <ul className="mt-6 space-y-3">
        {promises.map((promise) => (
          <li key={promise} className="flex gap-3 text-sm leading-relaxed text-mist">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-lime-400" aria-hidden="true" />
            {promise}
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-mist/80">
        The fine print is in the{' '}
        <Link href="/privacy" className="text-cream underline underline-offset-4">
          Privacy Policy
        </Link>{' '}
        and{' '}
        <Link href="/terms" className="text-cream underline underline-offset-4">
          Terms
        </Link>
        . Both are written to be read.
      </p>
    </section>
  )
}

