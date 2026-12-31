import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../../../prisma/generated/prisma/client'
import { buildPoolOptions } from './prisma.pool'
import { logger } from '../../config/logger'

const log = logger.child({ context: 'prisma' })

/**
 * PrismaManager
 * --------------
 * Its job is purely lifecycle/connection management for the underlying
 * ORM client — nothing query-related lives here. `PrismaRepositoryAdapter`
 * calls `getClient()` and pulls the relevant model delegate off it
 * (e.g. `manager.getClient().chapter.findMany(...)`).
 *
 * Singleton by design: PrismaClient manages its own internal connection
 * pool, and Prisma's own docs recommend instantiating it once per
 * process rather than per-repository — creating multiple clients risks
 * exhausting database connections, especially in serverless/hot-reload
 * environments.
 *
 * Uses the driver-adapter pattern (`@prisma/adapter-pg`) rather than the
 * classic `datasourceUrl` constructor option, per the project's Prisma
 * setup — this requires `driverAdapters` in the schema's generator
 * `previewFeatures` and the `pg` package installed alongside
 * `@prisma/adapter-pg`.
 */
export class PrismaManager {
  private static instance: PrismaManager | undefined
  private readonly client: PrismaClient
  private connected = false

  private constructor(options?: PrismaManagerOptions) {
    const connectionString =
      options?.connectionString ?? process.env.DATABASE_URL

    if (!connectionString) {
      throw new Error(
        'PrismaManager: no connection string provided and DATABASE_URL is not set.'
      )
    }

    // Without these listeners the adapter reports dropped connections only to
    // its debug log. A broken connection leaves the pool; the process goes on.
    const adapter = new PrismaPg(buildPoolOptions(connectionString), {
      onPoolError: (error) =>
        logger.error({ err: error }, '[PrismaManager] idle connection error'),
      onConnectionError: (error) =>
        logger.error({ err: error }, '[PrismaManager] connection error')
    })

    const levels = options?.log ?? ['error', 'warn']
    this.client = new PrismaClient({
      adapter,
      // As events: Prisma would otherwise print plain text itself
      log: levels.map((level) => ({ emit: 'event' as const, level }))
    })

    const on = this.client.$on.bind(this.client) as (
      level: string,
      listener: (event: { message?: string; query?: string }) => void
    ) => void

    for (const level of levels)
      on(level, ({ message, query }) =>
        log[level === 'query' ? 'debug' : level](message ?? query ?? '')
      )
  }

  /**
   * Returns the shared PrismaManager instance, creating it on first call.
   * `options` are only applied the first time the instance is created —
   * subsequent calls reuse the existing instance regardless of args passed.
   */
  static getInstance(options?: PrismaManagerOptions): PrismaManager {
    if (!PrismaManager.instance) {
      PrismaManager.instance = new PrismaManager(options)
    }
    return PrismaManager.instance
  }

  /**
   * Returns the underlying PrismaClient, used by repository adapters to
   * access model delegates (e.g. `getClient().manga`, `getClient().chapter`).
   */
  getClient(): PrismaClient {
    return this.client
  }

  /**
   * Checks that the database answers, for a fail-fast startup: it runs a
   * query, because `$connect()` opens no connection with a driver adapter.
   * Throws if the database is unreachable.
   */
  async connect(): Promise<void> {
    if (this.connected) return
    await this.client.$queryRaw`SELECT 1`
    this.connected = true
  }

  /**
   * Gracefully closes the connection pool. Should be called on process
   * shutdown (SIGTERM/SIGINT handlers) to avoid leaving open connections.
   */
  async disconnect(): Promise<void> {
    if (!this.connected) return
    await this.client.$disconnect()
    this.connected = false
  }

  /**
   * Test-only escape hatch: clears the singleton so a fresh instance
   * (e.g. pointed at a test database) can be created. Not intended for
   * use in application runtime code.
   */
  static resetInstance(): void {
    PrismaManager.instance = undefined
  }
}

export interface PrismaManagerOptions {
  /** Overrides `DATABASE_URL` env var — useful for tests / multi-tenant setups. */
  connectionString?: string
  /** Prisma log levels to enable. Defaults to ['error', 'warn']. */
  log?: ('query' | 'info' | 'warn' | 'error')[]
}
