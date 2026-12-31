import { PrismaManager } from '../../adapters/prisma/prisma.manager'
import { cacheService, viewCounter } from '../../config/cache'
import { RedisManager } from '../../config/redisManager'
import { ensureUploadDirectories } from '../../config/storage'
import { startMailWorker } from '../../queue/startMailWorker'
import { flushCache } from '../helpers/cache.helpers'

// `app` starts no worker. The tests wait for completed mail jobs, so each file
// runs one in its own process, whatever EMBEDDED_WORKER says
const mailWorker = startMailWorker()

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
