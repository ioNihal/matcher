import 'dotenv/config'
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // `--tsconfig` points at scripts/tsconfig.json, which maps the `server-only`
    // guard to the test stub. Without it this fails the same way a bare `tsx` run
    // does, because a script is not a React Server Component.
    seed: 'tsx --tsconfig scripts/tsconfig.json scripts/seed.ts',
  },
  datasource: {
    // This URL is used by the Prisma CLI only. Migrations need a DIRECT
    // (unpooled) connection, so prefer DIRECT_URL when it is set.
    //
    // The running application never reads this file: `src/lib/db.ts` builds its
    // own pool from `env.DATABASE_URL` via the driver adapter, which is what
    // lets the app use a pooled url on serverless while migrations stay direct.
    url:
      process.env.DIRECT_URL ??
      process.env.DATABASE_URL_UNPOOLED ??
      process.env.DATABASE_URL!,
  },
})