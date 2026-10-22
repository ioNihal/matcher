import Link from 'next/link'
import { Wordmark } from '@/components/Wordmark'

/**
 * Site-wide footer.
 *
 * The privacy link is here on every page, not just the landing page, because the
 * landing page is the only place someone is asked to trust us with their phone number.
 * Someone who lands directly on /terms from a search engine should not have to go back
 * up to find the privacy policy.
 */
export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-violet-400/10">
      <div className="shell flex flex-col gap-4 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Wordmark asSpan />
          <p className="mt-1 text-xs text-mist">
            One-sided crushes stay invisible. Always.
          </p>
        </div>

        <nav aria-label="Legal" className="flex gap-5 text-sm">
          <Link href="/privacy" className="text-mist underline underline-offset-4 hover:text-cream">
            Privacy
          </Link>
          <Link href="/terms" className="text-mist underline underline-offset-4 hover:text-cream">
            Terms
          </Link>
        </nav>
      </div>
    </footer>
  )
}
