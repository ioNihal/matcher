import Link from 'next/link'
import { Heart } from 'lucide-react'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'What Find My Crush stores, why, who can see it, and how to make us delete it.',
}

export default function PrivacyPage() {
  return (
    <main className="shell min-h-dvh py-10">
      <Link href="/" className="mb-8 flex items-center gap-2 font-display text-lg">
        <Heart className="size-5 fill-blush-500 text-blush-500" aria-hidden="true" />
        Find My Crush
      </Link>

      <h1 className="text-4xl">Privacy Policy</h1>
      <p className="mt-2 text-sm text-mist">Last updated: {TODAY}</p>

      <p className="mt-6 text-sm leading-relaxed text-mist">
        This policy is written to be read rather than to be defensible. It describes what we
        actually store, because the details of that list are the whole product promise.
      </p>

      <article className="mt-8 space-y-6 text-sm leading-relaxed text-mist">
        <Section title="What we store">
          <dl className="space-y-3">
            <Item
              term="Your mobile number"
              detail="In full, because it is the only thing that identifies you here. It is never shown to another user unless a match has already been formed, where both sides put their own number in."
            />
            <Item
              term="Your PIN"
              detail="Only as a slow one-way hash (argon2id). We cannot read your PIN, and neither can anyone who obtains a copy of our database."
            />
            <Item
              term="Numbers you add"
              detail="The numbers in your slots, along with when you added them. Never exposed to the person whose number it is."
            />
            <Item
              term="Verification codes"
              detail="Only a keyed hash of each code. The code itself is never written to the database or to any log."
            />
            <Item
              term="Your IP address"
              detail="Only as a keyed hash, used for rate limiting and abuse investigation. The original address is not retained."
            />
            <Item
              term="Session records"
              detail="A hashed token, your device's user-agent string, and timestamps. Used so you can see and revoke your signed-in devices."
            />
            <Item
              term="Audit logs"
              detail="Administrative actions, so that a change made by an operator is attributable."
            />
          </dl>
        </Section>

        <Section title="What we do not do">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>No advertising or analytics trackers. No third-party scripts at all.</li>
            <li>
              No sale, rental or sharing of your data with anyone, for any purpose, including
              advertising.
            </li>
            <li>No name, photograph, location, contacts or date of birth.</li>
            <li>
              No notification to anyone that their number was entered — not by SMS, email or any
              other channel.
            </li>
            <li>No lookup endpoint that could confirm whether a number has an account.</li>
          </ul>
        </Section>

        <Section title="Who can see what">
          <dl className="space-y-3">
            <Item
              term="Another user"
              detail="Nothing. Not the numbers you have added, not that you exist beyond a match, and not whether any given number is registered."
            />
            <Item
              term="The person whose number you added"
              detail="Nothing, unless they independently added you first and a match was formed."
            />
            <Item
              term="You"
              detail="Your own number, your PIN-adjacent settings, your slots, your matches, and your signed-in devices."
            />
            <Item
              term="Our operator"
              detail="Access to registered numbers, slots and matches for support and abuse
              handling. Every administrative action is written to an audit log. We do not offer
              this access through any self-service product."
            />
          </dl>
        </Section>

        <Section title="Why we are allowed to hold this">
          <p>
            The lawful basis is your consent, given at registration. You may withdraw it at any time
            by deleting your account, which we treat as a hard stop rather than an opt-out flag: the
            data is erased, not suppressed.
          </p>
        </Section>

        <Section title="How long we keep it">
          <p>
            Your data is kept while your account exists. Verification codes, rate-limit counters and
            expired sessions are pruned automatically within days. When you delete your account,
            your number and PIN hash are erased immediately; a minimal tombstone row is retained so
            that our own audit records remain coherent, and it contains no information that
            identifies you.
          </p>
        </Section>

        <Section title="Deleting your account">
          <p>
            Settings → Delete my account. It is immediate, irreversible, and destroys your matches
            for both people. There is no export, because there is nothing beyond the data listed
            above that you provided.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            To ask what we hold, or to have it erased, write to{' '}
            <span className="text-cream">privacy@findmycrush.in</span>. We respond to verified
            requests from the number on the account.
          </p>
        </Section>
      </article>

      <Link href="/terms" className="mt-10 inline-block text-sm text-cream underline underline-offset-4">
        Read the Terms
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

function Item({ term, detail }: { term: string; detail: string }) {
  return (
    <div>
      <dt className="font-semibold text-cream">{term}</dt>
      <dd className="mt-0.5">{detail}</dd>
    </div>
  )
}

const TODAY = new Date().toLocaleDateString('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
