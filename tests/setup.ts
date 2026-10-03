import 'dotenv/config'

/**
 * Runs before every test file.
 *
 * Points the whole application at the dedicated test database before any module
 * that reads `env` is imported, so no test can ever truncate or write to the
 * development database.
 */
// `NODE_ENV` is declared readonly by the current @types/node, though the value is
// still writable at runtime. Object.assign is the way to set it without fighting
// the type declaration, and it keeps the intent explicit.
Object.assign(process.env, { NODE_ENV: 'test' })

const testUrl = process.env.TEST_DATABASE_URL

if (!testUrl) {
  throw new Error(
    'TEST_DATABASE_URL is not set. The integration suite runs against a real ' +
      'Postgres database because it tests transaction and locking behaviour that ' +
      'cannot be verified against a mock.',
  )
}

if (testUrl === process.env.DATABASE_URL) {
  throw new Error(
    'TEST_DATABASE_URL must differ from DATABASE_URL. Refusing to run tests ' +
      'against the development database, because the suite truncates tables.',
  )
}

process.env.DATABASE_URL = testUrl
process.env.DIRECT_URL = testUrl

// Deterministic test configuration: mock SMS, dev tooling enabled.
process.env.SMS_PROVIDER = 'mock'
process.env.DEV_TOOLS = 'true'