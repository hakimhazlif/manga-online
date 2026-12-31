/**
 * Checks of `process.env`. Pure functions: `bootstrap.ts` runs them once at
 * startup, before anything connects.
 */
import type { Logger } from 'pino'
import { LOG_LEVELS, logger } from './logger'

export type Env = Record<string, string | undefined>

const NODE_ENVS = ['production', 'development', 'e2e', 'test']
/** In these, problems are only reported. Anything else refuses to start. */
const LENIENT_ENVS = ['development', 'e2e', 'test']

const JWT_SECRETS = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'JWT_VERIFICATION_SECRET'
]
const JWT_SECRET_MIN_LENGTH = 32

/** Optional (they have a default), but a typo must not become `NaN`. */
const EXPIRATIONS = [
  'JWT_ACCESS_EXPIRATION',
  'JWT_REFRESH_EXPIRATION',
  'JWT_VERIFICATION_EXPIRATION',
  'JWT_RESET_PASSWORD_EXPIRATION'
]

const REQUIRED = [
  'DATABASE_URL',
  'REDIS_URL',
  'CLIENT_URL',
  ...JWT_SECRETS,
  // Sender and the SMTP provider of production (Brevo), see utils/mail/Mail.ts
  'EMAIL_FROM',
  'BREVO_HOST',
  'BREVO_PORT',
  'BREVO_USERNAME',
  'BREVO_PASSWORD'
]

/** `CLIENT_URL` may list several addresses, separated by commas. */
export const parseClientUrls = (value?: string): string[] =>
  (value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean)

const originOf = (url: string): string | null => {
  try {
    const { protocol, origin } = new URL(url)

    return protocol === 'http:' || protocol === 'https:' ? origin : null
  } catch {
    return null
  }
}

/** The CORS allow-list: the origin of each address of `CLIENT_URL`. */
export const parseAllowedOrigins = (value?: string): string[] =>
  parseClientUrls(value)
    .map(originOf)
    .filter((origin): origin is string => origin !== null)

/** Every problem at once. Messages never contain a value: it may be a secret. */
export function validateEnv(env: Env): string[] {
  const problems: string[] = []
  const has = (name: string) => Boolean(env[name]?.trim())

  if (!has('NODE_ENV')) problems.push('NODE_ENV is missing')
  else if (!NODE_ENVS.includes(env.NODE_ENV as string))
    problems.push(`NODE_ENV must be one of: ${NODE_ENVS.join(', ')}`)

  for (const name of REQUIRED)
    if (!has(name)) problems.push(`${name} is missing`)

  if (parseClientUrls(env.CLIENT_URL).some((url) => originOf(url) === null))
    problems.push('CLIENT_URL must only contain http(s) URLs')

  const secrets = JWT_SECRETS.filter(has)

  for (const name of secrets)
    if ((env[name] as string).length < JWT_SECRET_MIN_LENGTH)
      problems.push(
        `${name} must be at least ${JWT_SECRET_MIN_LENGTH} characters`
      )

  secrets.forEach((name, index) => {
    const same = secrets
      .slice(0, index)
      .find((other) => env[other] === env[name])
    if (same) problems.push(`${name} must differ from ${same}`)
  })

  for (const name of EXPIRATIONS)
    if (has(name) && !/^[1-9]\d*$/.test(env[name] as string))
      problems.push(`${name} must be a positive whole number`)

  if (
    has('SHUTDOWN_DRAIN_SECONDS') &&
    !/^\d+$/.test(env.SHUTDOWN_DRAIN_SECONDS as string)
  )
    problems.push('SHUTDOWN_DRAIN_SECONDS must be a whole number, 0 or more')

  if (has('BREVO_PORT') && !/^[1-9]\d*$/.test(env.BREVO_PORT as string))
    problems.push('BREVO_PORT must be a port number')

  if (has('LOG_LEVEL') && !LOG_LEVELS.includes(env.LOG_LEVEL as string))
    problems.push(`LOG_LEVEL must be one of: ${LOG_LEVELS.join(', ')}`)

  if (has('SERVE_STATIC') && !['true', 'false'].includes(env.SERVE_STATIC!))
    problems.push('SERVE_STATIC must be true or false')

  // A typo would silently leave the worker off and the mail unsent
  if (
    has('EMBEDDED_WORKER') &&
    !['true', 'false'].includes(env.EMBEDDED_WORKER as string)
  )
    problems.push('EMBEDDED_WORKER must be true or false')

  // Without the URL the cache would be silently off
  if (env.CACHE_ENABLED === 'true' && !has('CACHE_REDIS_URL'))
    problems.push('CACHE_REDIS_URL is missing (CACHE_ENABLED is true)')

  return problems
}

/**
 * Reports the problems. In production, and when `NODE_ENV` is missing or
 * unknown, it then exits with code 1.
 */
export function checkEnv(
  env: Env,
  // Its own level: LOG_LEVEL=silent must not hide why the server stopped
  log: Pick<Logger, 'warn' | 'error'> = logger.child(
    { context: 'env' },
    { level: 'warn' }
  ),
  exit: (code: number) => void = process.exit
): void {
  const problems = validateEnv(env)

  if (problems.length === 0) return

  const list = problems.map((problem) => `  - ${problem}`).join('\n')

  if (LENIENT_ENVS.includes(env.NODE_ENV ?? '')) {
    log.warn(`[env] configuration problems (ignored here):\n${list}`)
    return
  }

  log.error(`[env] refusing to start, fix the configuration:\n${list}`)
  exit(1)
}
