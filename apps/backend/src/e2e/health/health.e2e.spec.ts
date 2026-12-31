import request from 'supertest'
import { mkdir } from 'fs/promises'
import { app } from '../../app'
import { cacheService } from '../../config/cache'
import { RedisManager } from '../../config/redisManager'
import { MANGA_IMAGES_ROOT } from '../../features/chapter/utils/pages.file'
import { checks } from '../../features/health/health.checks'
import { setShuttingDown } from '../../features/health/health.state'

const ALL_OK = { database: 'ok', queue: 'ok', uploads: 'ok' }

describe('Health endpoints', () => {
  const cacheWasEnabled = cacheService.isEnabled

  beforeAll(async () => {
    await mkdir(MANGA_IMAGES_ROOT, { recursive: true })

    const redis = RedisManager.getInstance().getConnection()
    if (redis.status !== 'ready')
      await new Promise((resolve) => redis.once('ready', resolve))
  })

  afterEach(() => {
    jest.restoreAllMocks()
    setShuttingDown(false)
    cacheService.setEnabled(cacheWasEnabled)
  })

  it('GET /health answers without any check', async () => {
    const spies = (['database', 'queue', 'uploads', 'cache'] as const).map(
      (name) => jest.spyOn(checks, name)
    )
    const res = await request(app).get('/health')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    // Mounted before the request logger and the CORS rules
    expect(res.headers['x-request-id']).toBeUndefined()
  })

  it('GET /ready passes against the real services', async () => {
    cacheService.setEnabled(true)
    const res = await request(app).get('/ready')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      status: 'ok',
      checks: { ...ALL_OK, cache: 'ok' }
    })
  })

  it('reports a cache that is turned off', async () => {
    cacheService.setEnabled(false)
    const res = await request(app).get('/ready')

    expect(res.status).toBe(200)
    expect(res.body.checks.cache).toBe('disabled')
  })

  it.each(['database', 'queue', 'uploads'] as const)(
    'answers 503 without details when the %s check fails',
    async (name) => {
      cacheService.setEnabled(false)
      jest
        .spyOn(checks, name)
        .mockRejectedValue(new Error('secret internal detail'))

      const res = await request(app).get('/ready')

      expect(res.status).toBe(503)
      expect(res.body).toEqual({
        status: 'unavailable',
        checks: { ...ALL_OK, cache: 'disabled', [name]: 'fail' }
      })
    }
  )

  it('answers 503 when a check takes more than a second', async () => {
    jest
      .spyOn(checks, 'database')
      .mockImplementation(() => new Promise(() => undefined))
    const started = Date.now()

    const res = await request(app).get('/ready')

    expect(res.status).toBe(503)
    expect(res.body.checks.database).toBe('fail')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('stays ready, degraded, when only the cache fails', async () => {
    cacheService.setEnabled(true)
    jest.spyOn(checks, 'cache').mockRejectedValue(new Error('down'))

    const res = await request(app).get('/ready')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      status: 'degraded',
      checks: { ...ALL_OK, cache: 'fail' }
    })
  })

  it('answers 503 on /ready, and 200 on /health, while shutting down', async () => {
    setShuttingDown()

    const ready = await request(app).get('/ready')
    const health = await request(app).get('/health')

    expect(ready.status).toBe(503)
    expect(ready.body).toEqual({ status: 'shutting_down' })
    expect(health.status).toBe(200)
  })
})
