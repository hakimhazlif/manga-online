import type { PoolConfig } from 'pg'

/** Used when the matching environment variable is unset or empty. */
export const POOL_DEFAULTS = {
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 15000
} as const

function readPositiveInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number
): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback

  const value = Number(raw)

  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got "${raw}".`)
  }

  return value
}

/**
 * The `pg` pool options. The driver adapter ignores the Prisma query-engine
 * URL parameters (`connection_limit`, `pool_timeout`), so the pool is set
 * here. A full pool makes a caller wait `connectionTimeoutMillis` at most.
 */
export function buildPoolOptions(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env
): PoolConfig {
  return {
    connectionString,
    max: readPositiveInteger(env, 'DB_POOL_MAX', POOL_DEFAULTS.max),
    connectionTimeoutMillis: readPositiveInteger(
      env,
      'DB_CONNECT_TIMEOUT_MS',
      POOL_DEFAULTS.connectionTimeoutMillis
    ),
    idleTimeoutMillis: readPositiveInteger(
      env,
      'DB_IDLE_TIMEOUT_MS',
      POOL_DEFAULTS.idleTimeoutMillis
    ),
    statement_timeout: readPositiveInteger(
      env,
      'DB_STATEMENT_TIMEOUT_MS',
      POOL_DEFAULTS.statement_timeout
    )
  }
}
