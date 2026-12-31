import { constants } from 'fs'
import { access, stat } from 'fs/promises'
import { setTimeout as sleep } from 'timers/promises'
import { PrismaManager } from '../../adapters/prisma/prisma.manager'
import { cacheService } from '../../config/cache'
import { logger } from '../../config/logger'
import { RedisManager } from '../../config/redisManager'
import { UPLOAD_DIRECTORIES } from '../../config/storage'

const log = logger.child({ context: 'health' })

export const CHECK_TIMEOUT_MS = 1000

/** Each one resolves when its dependency works. An object, so tests can mock. */
export const checks = {
  async database(): Promise<void> {
    await PrismaManager.getInstance().getClient().$queryRaw`SELECT 1`
  },

  /** The Redis of the mail queue. */
  async queue(): Promise<void> {
    const connection = RedisManager.getInstance().getConnection()

    // While disconnected, ioredis would only queue the ping
    if (connection.status !== 'ready')
      throw new Error(`Redis is ${connection.status}`)

    await connection.ping()
  },

  async uploads(): Promise<void> {
    for (const directory of UPLOAD_DIRECTORIES) {
      if (!(await stat(directory)).isDirectory())
        throw new Error('The uploads path is not a directory')

      await access(directory, constants.W_OK)
    }
  },

  async cache(): Promise<void> {
    // A few tries: the client fails fast until its first connection is open
    for (let attempt = 1; ; attempt++) {
      try {
        return await cacheService.ping()
      } catch (error) {
        if (attempt === 5) throw error
        await sleep(100)
      }
    }
  }
}

export type CheckResult = 'ok' | 'fail' | 'disabled'

export interface Readiness {
  status: 'ok' | 'degraded' | 'unavailable'
  checks: Record<keyof typeof checks, CheckResult>
}

const withTimeout = async (check: Promise<void>): Promise<void> => {
  const timeout = new AbortController()

  try {
    await Promise.race([
      check,
      sleep(CHECK_TIMEOUT_MS, undefined, { signal: timeout.signal }).then(
        () => {
          throw new Error(`No answer within ${CHECK_TIMEOUT_MS} ms`)
        }
      )
    ])
  } finally {
    timeout.abort()
  }
}

/** The names of the failed checks last time: only a change is logged. */
let lastFailed = ''

const run = async (): Promise<Readiness> => {
  const failures: Record<string, string> = {}
  const runOne = async (name: keyof typeof checks): Promise<CheckResult> => {
    if (name === 'cache' && !cacheService.isEnabled) return 'disabled'

    try {
      await withTimeout(checks[name]())
      return 'ok'
    } catch (error) {
      failures[name] = error instanceof Error ? error.message : String(error)
      return 'fail'
    }
  }

  const [database, queue, uploads, cache] = await Promise.all(
    (['database', 'queue', 'uploads', 'cache'] as const).map(runOne)
  )

  const failed = Object.keys(failures).sort().join()

  if (failed !== lastFailed) {
    // The causes stay in the logs: the response only names the checks
    if (failed) log.warn({ failures }, `readiness checks failed: ${failed}`)
    else log.info('readiness checks pass again')
    lastFailed = failed
  }

  const required = [database, queue, uploads]

  return {
    status: required.includes('fail')
      ? 'unavailable'
      : cache === 'fail'
        ? 'degraded'
        : 'ok',
    checks: { database, queue, uploads, cache }
  }
}

let running: Promise<Readiness> | null = null

/** Probes that arrive together share one run: the route is public. */
export const checkReadiness = (): Promise<Readiness> =>
  (running ??= run().finally(() => {
    running = null
  }))
