import { cacheService } from '../../config/cache'

type FlushableCache = Pick<typeof cacheService, 'flush' | 'stats'>

/**
 * Empties the cache and fails if Redis cannot be reached. The store connects
 * lazily and has no offline queue, so the first commands can fail: retry them.
 */
export async function flushCache(
  cache: FlushableCache = cacheService
): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { errors } = cache.stats()

    await cache.flush()

    if (cache.stats().errors === errors) return

    await new Promise((resolve) => setTimeout(resolve, 20))
  }

  throw new Error('Cache Redis is unreachable. Check CACHE_REDIS_URL.')
}

/**
 * Turns the cache on for the current `describe` block, starts every test with
 * an empty cache and restores the previous switch afterwards.
 */
export function useCache(): void {
  let wasEnabled = false

  beforeAll(() => {
    wasEnabled = cacheService.isEnabled
    cacheService.setEnabled(true)
    // false without CACHE_REDIS_URL: every assertion would be meaningless
    expect(cacheService.isEnabled).toBe(true)
  })

  beforeEach(() => flushCache())

  afterAll(async () => {
    await flushCache()
    cacheService.setEnabled(wasEnabled)
  })
}

/**
 * Runs one request and reports what it did to the cache:
 * a miss is `{ hits: 0, misses: 1, errors: 0 }`, a hit is the opposite.
 */
export async function withCacheStats<T>(send: () => PromiseLike<T>) {
  const before = cacheService.stats()
  const res = await send()
  const after = cacheService.stats()

  return {
    res,
    cache: {
      hits: after.hits - before.hits,
      misses: after.misses - before.misses,
      errors: after.errors - before.errors
    }
  }
}

export const CACHE_HIT = { hits: 1, misses: 0, errors: 0 }
export const CACHE_MISS = { hits: 0, misses: 1, errors: 0 }
