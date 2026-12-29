import request from 'supertest'
import { app } from '../../app'
import { composer } from '../../config/ormModule'
import { IStatus } from '../../features/status/status.interface'
import { SEED_USERS, seedId } from '../../seed/e2e/seed.constants'
import { loginAsSeedAdmin } from '../helpers/auth.helpers'
import { useCache, withCacheStats } from '../helpers/cache.helpers'
import { onCleanup, runCleanups, uniq } from '../helpers/db.helpers'
import { createOwnedManga } from '../helpers/manga.helpers'

const STATUSES_URL = '/api/v4/manga/statuses'

type StatusRow = { id: string; mangaCount: number }

// Two cached reads per request: the permission lookup (the seeded role is
// `Admin`, which `restrictTo` does not let through) and the status list
const BOTH_MISS = { hits: 0, misses: 2, errors: 0 }
const BOTH_HIT = { hits: 2, misses: 0, errors: 0 }
/** The permission is still cached, the list is stale. */
const LIST_MISS = { hits: 1, misses: 1, errors: 0 }

/**
 * The status list is behind a permission and has no write route of its own.
 * Its manga counts change through the manga routes.
 */
describe('GET /manga/statuses with the cache on', () => {
  let adminCookie: string

  beforeAll(async () => {
    adminCookie = (await loginAsSeedAdmin()).cookieHeader
  })

  afterEach(runCleanups)

  useCache()

  const list = () =>
    withCacheStats(() =>
      request(app).get(STATUSES_URL).set('Cookie', adminCookie)
    )

  const countOf = (res: request.Response, id: string) =>
    res.body.data.find((status: StatusRow) => status.id === id)?.mangaCount

  /** A status of its own, removed after the manga that uses it. */
  const seedStatus = async () => {
    const repository = composer.getRepository<IStatus>('Status')
    const status = await repository.createOne({
      data: { label: `status-${uniq()}` }
    })
    onCleanup(() => repository.delete({ id: status.id }))

    return status
  }

  it('misses on the first read and hits on the second', async () => {
    const first = await list()
    const second = await list()

    expect(first.res.status).toBe(200)
    // Other files may leave statuses behind: look for a seeded one
    expect(countOf(first.res, seedId('status', 1))).toBeGreaterThan(0)
    expect(first.cache).toEqual(BOTH_MISS)
    expect(second.cache).toEqual(BOTH_HIT)
    expect(second.res.body).toEqual(first.res.body)
  })

  it('still checks the permission when the list is cached', async () => {
    await list()

    const anonymous = await withCacheStats(() => request(app).get(STATUSES_URL))

    expect(anonymous.res.status).toBe(401)
    expect(anonymous.cache).toEqual({ hits: 0, misses: 0, errors: 0 })
  })

  it('shows the new manga counts after a PATCH moves a manga', async () => {
    const from = await seedStatus()
    const to = await seedStatus()
    const manga = await createOwnedManga(SEED_USERS.admin.id, {
      statusId: from.id
    })
    expect(countOf((await list()).res, from.id)).toBe(1)
    expect((await list()).cache).toEqual(BOTH_HIT)

    const patched = await request(app)
      .patch(`/api/v4/manga/${manga.id}`)
      .set('Cookie', adminCookie)
      .send({ statusId: to.id })
    const after = await list()

    expect(patched.status).toBe(200)
    expect(after.cache).toEqual(LIST_MISS)
    expect(countOf(after.res, from.id)).toBe(0)
    expect(countOf(after.res, to.id)).toBe(1)
  })

  it('shows the new manga count after a DELETE of a manga', async () => {
    const status = await seedStatus()
    const manga = await createOwnedManga(SEED_USERS.admin.id, {
      statusId: status.id
    })
    expect(countOf((await list()).res, status.id)).toBe(1)

    const deleted = await request(app)
      .delete(`/api/v4/manga/${manga.id}`)
      .set('Cookie', adminCookie)
    const after = await list()

    expect(deleted.status).toBe(204)
    expect(after.cache).toEqual(LIST_MISS)
    expect(countOf(after.res, status.id)).toBe(0)
  })
})
