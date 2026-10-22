import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/**
 * Static contract between client call sites and the route handlers they target.
 *
 * The failure this exists to prevent is a 405 that no type checker can see. Routes are
 * exported as plain constants (`export const GET`), and clients call through a string
 * path, so `apiFetch('/api/me/slots')` compiles perfectly happily against a route file
 * that only exports `POST`. Nothing in the build graph connects the two, the unit tests
 * never touch the HTTP layer, and the bug surfaces as a blank screen in the dashboard
 * because one of three parallel requests rejects. It happened once; this makes it
 * impossible to reintroduce silently.
 *
 * Sources are parsed with the TypeScript parser rather than regexed, so the method is
 * read the same way the compiler reads it — including `export { GET }` and
 * `export async function GET`, which a hand-rolled pattern would miss.
 */

const HTTP_METHODS = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'])
const SRC = join(process.cwd(), 'src')
const API_DIR = join(SRC, 'app', 'api')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.tsx?$/.test(entry)) out.push(full)
  }
  return out
}

/** Route groups are a filesystem convenience and never appear in the URL. */
function toRoutePattern(dir: string): string {
  const segments = relative(API_DIR, dir)
    .split(sep)
    .filter((s) => s && !/^\(.*\)$/.test(s))
  return `/api/${segments.join('/')}`
}

/**
 * `[id]` matches any single segment. Escaped so literal dots in a segment cannot
 * widen the match.
 */
function toMatcher(pattern: string): RegExp {
  const source = pattern
    .split('/')
    .map((segment) =>
      /^\[.*\]$/.test(segment) ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/')
  return new RegExp(`^${source}/?$`)
}

interface RouteDefinition {
  pattern: string
  file: string
  methods: Set<string>
}

function isExported(node: ts.Node): boolean {
  if (!('modifiers' in node)) return false
  const { modifiers } = node as ts.HasModifiers
  return Boolean(
    modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  )
}

function collectRoutes(): RouteDefinition[] {
  const routes: RouteDefinition[] = []

  for (const file of walk(API_DIR)) {
    if (!file.endsWith(sep + 'route.ts')) continue

    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    )
    const methods = new Set<string>()

    for (const statement of source.statements) {
      if (!isExported(statement)) continue

      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name) && HTTP_METHODS.has(declaration.name.text)) {
            methods.add(declaration.name.text)
          }
        }
      } else if (ts.isFunctionDeclaration(statement) && statement.name) {
        if (HTTP_METHODS.has(statement.name.text)) methods.add(statement.name.text)
      } else if (ts.isExportDeclaration(statement) && statement.exportClause) {
        const clause = statement.exportClause
        const names = ts.isNamedExports(clause) ? clause.elements : [clause]
        for (const element of names) {
          if (ts.isExportSpecifier(element) && HTTP_METHODS.has(element.name.text)) {
            methods.add(element.name.text)
          }
        }
      }
    }

    routes.push({
      pattern: toRoutePattern(file.slice(0, -(sep + 'route.ts').length)),
      file: relative(process.cwd(), file),
      methods,
    })
  }

  return routes
}

interface ApiCall {
  file: string
  line: number
  path: string
  method: string
}

/**
 * Resolves the HTTP method of an `apiFetch` call.
 *
 * `apiFetch(path)` with no options is a GET, which is the most common call shape in
 * this codebase — including the dashboard's `/api/me/slots` read. Returning "unknown"
 * for that case would silently exempt every one of them from the check, which is the
 * precise gap that let a missing `GET` export ship.
 *
 * A method that is computed, or supplied by a spread whose contents cannot be read
 * statically, returns null so the call is skipped rather than guessed at.
 */
function readMethod(options: ts.Expression | undefined): string | null {
  if (options === undefined) return 'GET'
  if (!ts.isObjectLiteralExpression(options)) return null

  let sawSpread = false
  for (const property of options.properties) {
    if (ts.isSpreadAssignment(property)) {
      sawSpread = true
      continue
    }
    if (
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === 'method' &&
      (ts.isStringLiteral(property.initializer) ||
        ts.isNoSubstitutionTemplateLiteral(property.initializer))
    ) {
      return property.initializer.text.toUpperCase()
    }
  }

  // `{ ...base }` could carry a method, and `{ method: x }` with a computed value is
  // not statically readable.
  return sawSpread ? null : 'GET'
}

function collectApiCalls(): ApiCall[] {
  const calls: ApiCall[] = []

  for (const file of walk(SRC)) {
    // Generated Prisma internals contain no call sites and are not ours to police.
    if (file.includes(`${sep}generated${sep}`)) continue

    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'apiFetch') {
        const [first, second] = node.arguments
        const isLiteral =
          first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))

        if (isLiteral) {
          const raw = first.text
          if (raw.startsWith('/api/')) {
            // Query strings and fragments are not part of the route path.
            const path = raw.split(/[?#]/)[0]!
            const method = readMethod(second)
            if (method) {
              calls.push({
                file: relative(process.cwd(), file),
                line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                path,
                method,
              })
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }

    ts.forEachChild(source, visit)
  }

  return calls
}

describe('api route contract', () => {
  const routes = collectRoutes()
  const calls = collectApiCalls()

  it('finds the route handlers', () => {
    expect(routes.length).toBeGreaterThan(0)
  })

  it('finds the client call sites', () => {
    expect(calls.length).toBeGreaterThan(0)
  })

  it.each(calls.map((call) => [`${call.method} ${call.path}`, call] as const))(
    '%s targets a route that exports that method',
    (_label, call) => {
      const route = routes.find((candidate) => toMatcher(candidate.pattern).test(call.path))

      // A call to a path with no route file is a 404, which is just as broken as a
      // 405 and just as invisible to the type checker.
      expect(
        route,
        `${call.file}:${call.line} calls ${call.path}, but no route.ts serves it`,
      ).toBeDefined()

      expect(
        route!.methods.has(call.method),
        `${call.file}:${call.line} calls ${call.method} ${call.path}, but ${route!.file} ` +
          `only exports ${[...route!.methods].sort().join(', ') || '(none)'}`,
      ).toBe(true)
    },
  )

  it('covers the slots read the dashboard depends on', () => {
    // Guards the specific regression: the dashboard fetches three endpoints in
    // parallel, so a 405 on any one of them presents as a total load failure.
    const slots = routes.find((route) => route.pattern === '/api/me/slots')
    expect(slots?.methods.has('GET')).toBe(true)
    expect(slots?.methods.has('POST')).toBe(true)
  })
})
