import Link from 'next/link'
import { Heart } from 'lucide-react'

/**
 * The brand lockup, used in every header and footer.
 *
 * `asSpan` exists for the rare place that already sits inside a link — a link inside a
 * link is invalid HTML and assistive tech handles it badly.
 */
export function Wordmark({
  href = '/',
  asSpan = false,
  className = '',
}: {
  href?: string
  asSpan?: boolean
  className?: string
}) {
  const inner = (
    <>
      <Heart className="size-5 fill-blush-500 text-blush-500" aria-hidden="true" />
      Find My Crush
    </>
  )
  const classes = `flex items-center gap-2 font-display text-lg ${className}`

  if (asSpan) return <span className={classes}>{inner}</span>

  return (
    <Link href={href} className={`${classes} transition hover:text-cream`}>
      {inner}
    </Link>
  )
}
