import Link from 'next/link'
import { Heart } from 'lucide-react'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Terms of Use',
  description: 'The terms you agree to when using Find My Crush.',
}

export default function TermsPage() {
  return (
    <main className="shell min-h-dvh py-10">
      <Link href="/" className="mb-8 flex items-center gap-2 font-display text-lg">
        <Heart className="size-5 fill-blush-500 text-blush-500" aria-hidden="true" />
        Find My Crush
      </Link>

      <h1 className="text-4xl">Terms of Use</h1>
      <p className="mt-2 text-sm text-mist">Last updated: {TODAY}</p>

      <article className="prose-invert mt-8 space-y-6 text-sm leading-relaxed text-mist">
        <Section title="Who this is for">
          <p>
            You must be at least 18 years old to use Find My Crush. By creating an account you
            confirm that you are 18 or older. We do not ask for your date of birth, because we have
            no use for it.
          </p>
        </Section>

        <Section title="What the service does">
          <p>
            You may enter up to three phone numbers into three slots. If someone else independently
            enters your number into one of their slots, the two entries form a match, and both of
            you are notified.
          </p>
          <p>
            A one-sided entry is private. No one is told that their number was entered, and you
            cannot see, query or infer whether a particular number has an account, whether it has
            already added you, or whether it exists at all.
          </p>
        </Section>

        <Section title="Slots, cooldowns and matches">
          <p>
            A slot locks the moment you submit a number, for the cooldown period shown at the time
            (30 days by default). The cooldown is frozen at submission: if we later change the
            setting, existing slots are unaffected.
          </p>
          <p>
            A slot frees up once its cooldown lapses. A matched slot never frees up. Matches are
            permanent and cannot be withdrawn, hidden or removed by either party.
          </p>
        </Section>

        <Section title="Acceptable use">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Do not use the service to harass, stalk, or track anyone.</li>
            <li>Do not submit numbers you do not have a reasonable basis to submit.</li>
            <li>
              Do not attempt to discover who has entered your number, including by automated
              probing. Doing so is a breach of these terms.
            </li>
            <li>Do not attempt to access accounts other than your own.</li>
          </ul>
          <p>
            We block accounts that break these rules, and we may erase an account and its data
            without notice where we reasonably believe these terms have been breached.
          </p>
        </Section>

        <Section title="No guarantee">
          <p>
            The service is provided as-is. We do not verify that a number belongs to the person who
            submitted it, beyond the SMS confirmation step. We make no promise that any match will
            occur, and no representation about the person on the other end of a match.
          </p>
        </Section>

        <Section title="Ending the service">
          <p>
            You can delete your account at any time from Settings. Deletion is immediate and
            irreversible. It destroys your matches, including from the other person's view.
          </p>
          <p>
            We may suspend or discontinue the service at any time. We will give reasonable notice
            before a material change to these terms.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about these terms can go to <span className="text-cream">legal@findmycrush.in</span>.
          </p>
        </Section>
      </article>

      <Link
        href="/privacy"
        className="mt-10 inline-block text-sm text-cream underline underline-offset-4"
      >
        Read the Privacy Policy
      </Link>
    </main>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 font-display text-xl text-cream">{title}</h2>
      {children}
    </section>
  )
}

const TODAY = new Date().toLocaleDateString('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
