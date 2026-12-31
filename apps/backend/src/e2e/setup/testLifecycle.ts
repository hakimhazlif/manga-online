import { PrismaManager } from '../../adapters/prisma/prisma.manager'
import { cacheService, viewCounter } from '../../config/cache'
import { RedisManager } from '../../config/redisManager'
import { ensureUploadDirectories } from '../../config/storage'
import { mailWorker } from '../../queue/mail.worker'
import { flushCache } from '../helpers/cache.helpers'

// What `server.ts` does at startup: tests use `app` without it
beforeAll(() => ensureUploadDirectories())

// Helpers and cleanups write through repositories, which do not invalidate. With
// the cache on for the whole run, a test must not read an earlier test's entries
beforeEach(async () => {
  if (cacheService.isEnabled) await flushCache()
})

afterAll(async () => {
  await mailWorker.close()
  await cacheService.close()
  await viewCounter.close()
  await RedisManager.getInstance().close()
  await PrismaManager.getInstance().disconnect()
})
