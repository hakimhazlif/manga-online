import { Redis } from 'ioredis'
import { Config } from './config'
import { logger } from './logger'

const log = logger.child({ context: 'redis' })

export class RedisManager {
  private static instance: RedisManager | undefined
  private readonly connection: Redis

  private constructor() {
    const config = Config.getInstance()
    this.connection = new Redis(config.redisUrl, {
      // Required by BullMQ specifically — it manages its own
      // retry/backoff and expects this disabled on the connection
      // it's given, or its internal retry logic conflicts with ioredis's.
      maxRetriesPerRequest: null
    })

    this.connection.on('error', (err) => {
      log.error({ err: err.message }, 'connection error')
    })

    this.connection.on('reconnecting', (delay: number) => {
      log.warn(`reconnecting in ${delay}ms...`)
    })

    this.connection.on('connect', () => {
      log.info('connected')
    })
  }

  static getInstance(): RedisManager {
    if (!RedisManager.instance) {
      RedisManager.instance = new RedisManager()
    }
    return RedisManager.instance
  }

  getConnection(): Redis {
    return this.connection
  }

  async close(): Promise<void> {
    await this.connection.quit()
  }
}
