/**
 * Stub for the `server-only` package.
 *
 * The real package exists purely as a build-time guard: it throws when a module
 * is pulled into a Client Component bundle. Outside the Next.js bundler — in
 * Vitest and in tsx scripts — that guard fires spuriously and blocks the module
 * from loading at all.
 *
 * Vitest aliases `server-only` here so the real guard still applies to
 * `next build`, where it actually matters.
 */
export {}