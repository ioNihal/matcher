/**
 * Provisions the Postgres role and databases this project expects.
 *
 * Idempotent: safe to re-run. Safe to run against an existing installation — it
 * creates only what is missing and never drops or truncates anything.
 *
 *   POSTGRES_SUPERUSER_URL=postgresql://postgres:...@localhost:5432/postgres npm run db:setup
 *
 * Two databases are created:
 *   - findmycrush       the development/primary database
 *   - findmycrush_test  the database the integration suite TRUNCATES on every run
 *
 * Keeping the test database separate is not a preference. The suite deletes all
 * rows between tests, so pointing it at the primary database would quietly destroy
 * real data the first time someone ran `npm test`.
 */
import 'dotenv/config'
import pg from 'pg'

const { Client } = pg

const ROLE = process.env.POSTGRES_APP_ROLE ?? 'fmc_app'
const ROLE_PASSWORD = process.env.POSTGRES_APP_PASSWORD
const DATABASES = ['findmycrush', 'findmycrush_test']

function fail(message: string): never {
  console.error(`\n${message}\n`)
  process.exit(1)
}

async function roleExists(client: pg.Client, role: string): Promise<boolean> {
  const { rows } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])
  return rows.length > 0
}

async function databaseExists(client: pg.Client, name: string): Promise<boolean> {
  const { rows } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
  return rows.length > 0
}

async function main() {
  const superuserUrl = process.env.POSTGRES_SUPERUSER_URL
  if (!superuserUrl) {
    fail(
      'POSTGRES_SUPERUSER_URL is not set.\n' +
        'Set it to a superuser connection string, e.g.\n' +
        '  POSTGRES_SUPERUSER_URL="postgresql://postgres:postgres@localhost:5432/postgres"',
    )
  }

  if (process.env.NODE_ENV === 'production') {
    fail('Refusing to provision roles against what appears to be production.')
  }

  // CREATEDB is required: the integration suite runs `migrate reset` against the
  // test database, which needs to create and drop a shadow database.
  const needsPassword = ROLE_PASSWORD !== undefined && ROLE_PASSWORD !== ''

  const admin = new Client({ connectionString: superuserUrl })
  await admin.connect()

  if (await roleExists(admin, ROLE)) {
    console.log(`role ${ROLE} already exists`)
    if (needsPassword) {
      await admin.query(`ALTER ROLE "${ROLE}" WITH LOGIN CREATEDB PASSWORD $1`, [ROLE_PASSWORD])
      console.log(`  password reset`)
    }
  } else {
    await admin.query(
      `CREATE ROLE "${ROLE}" WITH LOGIN CREATEDB${needsPassword ? ' PASSWORD $1' : ''}`,
      needsPassword ? [ROLE_PASSWORD] : undefined,
    )
    console.log(`created role ${ROLE}`)
  }

  for (const name of DATABASES) {
    if (await databaseExists(admin, name)) {
      console.log(`database ${name} already exists`)
    } else {
      // CREATE DATABASE cannot run inside a transaction block, hence no BEGIN.
      await admin.query(`CREATE DATABASE "${name}" OWNER "${ROLE}"`)
      console.log(`created database ${name}`)
    }

    // Connect as the superuser again per database: grants are per-database, and the
    // role owns the database but still needs rights on the public schema, which is
    // owned by pg_database_owner in PG15+.
    const target = new Client({ connectionString: withDatabase(superuserUrl, name) })
    await target.connect()
    try {
      await target.query(`GRANT ALL ON SCHEMA public TO "${ROLE}"`)
      await target.query(`ALTER SCHEMA public OWNER TO "${ROLE}"`)
      await target.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${ROLE}"`)
      await target.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${ROLE}"`)
      await target.query(`
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT ALL ON TABLES TO "${ROLE}"
      `)
      await target.query(`
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT ALL ON SEQUENCES TO "${ROLE}"
      `)
      console.log(`  grants applied to ${name}`)
    } finally {
      await target.end()
    }
  }

  await admin.end()

  console.log('\nDone. Next:')
  console.log('  npm run db:deploy   # apply migrations')
  console.log('  npm run db:seed     # optional demo data')
  console.log('\nThen put the role password into DATABASE_URL, DIRECT_URL and TEST_DATABASE_URL.\n')
}

/** Swaps the database segment of a connection string, keeping credentials and port. */
function withDatabase(url: string, name: string): string {
  const parsed = new URL(url)
  parsed.pathname = `/${name}`
  return parsed.toString()
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
