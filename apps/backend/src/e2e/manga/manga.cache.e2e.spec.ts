import request from 'supertest'
import { app } from '../../app'
import { cacheService } from '../../config/cache'
import {
  statusRepository,
  statusService
} from '../../features/status/status.module'
import {
  mangaRepository,
  mangaService
} from '../../features/manga/manga.module'
import {
  SEED_HOT_SPOTS,
  SEED_USERS,
  mangaSlug
} from '../../seed/e2e/seed.constants'
import { loginAsSeedAdmin } from '../helpers/auth.helpers'
import {
  CACHE_HIT,
  CACHE_MISS,
  useCache,
  withCacheStats
} from '../helpers/cache.helpers'
import {
  CATEGORY_BASE,
  categoryMangaRepository,
  seedCategory
} from '../helpers/category.helpers'
import { COMICTYPE_BASE, seedComictype } from '../helpers/comictype.helpers'
import {
  onCleanup,
  runCleanups,
  trackCreated,
  uniq
} from '../helpers/db.helpers'
import {
  MANGA_BASE,
  createOwnedManga,
  validMangaBody
} from '../helpers/manga.helpers'

describe('Public manga reads with the cache on', () => {
  let adminCookie: string

  beforeAll(async () => {
    adminCookie = (await loginAsSeedAdmin()).cookieHeader
  })

  afterEach(runCleanups)

  useCache()

  const get = (url: string) => withCacheStats(() => request(app).get(url))

  /** Reads twice, so that the second read proves the entry is stored. */
  const warm = async (url: string) => {
    await get(url)
    expect((await get(url)).cache).toEqual(CACHE_HIT)
  }

  const patch = (url: string, body: object) =>
    request(app).patch(url).set('Cookie', adminCookie).send(body)

  /** A manga of its own, bound to its own category. */
  const seedManga = async () => {
    const category = await seedCategory()
    const manga = await createOwnedManga(SEED_USERS.admin.id, { cover: true })
    await categoryMangaRepository.createOne({
      data: { categoryId: category.id, mangaId: manga.id }
    })
    onCleanup(() => categoryMangaRepository.delete({ mangaId: manga.id }))

    return {
      manga,
      category,
      // The list is filtered by slug, so it holds only this manga
      listUrl: `${MANGA_BASE}?slug=${manga.slug}`,
      slugUrl: `${MANGA_BASE}/slug/${manga.slug}`,
      idUrl: `${MANGA_BASE}/id/${manga.id}`,
      categoryUrl: `${CATEGORY_BASE}/${category.id}/manga`
    }
  }

  type Urls = Awaited<ReturnType<typeof seedManga>>

  const allUrls = ({ listUrl, slugUrl, idUrl, categoryUrl }: Urls) => [
    listUrl,
    slugUrl,
    idUrl,
    categoryUrl
  ]

  /** The manga of a response, whatever the shape of the endpoint. */
  const mangaOf = (res: request.Response) => {
    const { data } = res.body
    if (Array.isArray(data)) return data[0]

    return data.manga ? data.manga[0] : data
  }

  describe('hits', () => {
    it.each([
      ['list', `${MANGA_BASE}?limit=5`],
      ['slug', `${MANGA_BASE}/slug/${mangaSlug(1)}`],
      ['id', `${MANGA_BASE}/id/${SEED_HOT_SPOTS.mangaWithManyChapters}`],
      [
        'category',
        `${CATEGORY_BASE}/${SEED_HOT_SPOTS.categoryWithAllManga}/manga`
      ]
    ])(
      '%s: the response is byte-identical with the cache off, on a miss and on a hit',
      async (_name, url) => {
        cacheService.setEnabled(false)
        const off = await request(app).get(url)
        cacheService.setEnabled(true)
        const miss = await get(url)
        const hit = await get(url)

        expect(off.status).toBe(200)
        expect(miss.cache).toEqual(CACHE_MISS)
        expect(hit.cache).toEqual(CACHE_HIT)
        expect(miss.res.text).toBe(off.text)
        expect(hit.res.text).toBe(off.text)
      }
    )

    it('shares one entry between equal queries, whatever the parameter order', async () => {
      const first = await get(`${MANGA_BASE}?hot=false&caution=false&limit=5`)
      const same = await get(
        `${MANGA_BASE}?limit=5&caution=false&unknown=x&hot=false`
      )
      const other = await get(`${MANGA_BASE}?limit=5&caution=false&page=2`)

      expect(first.cache).toEqual(CACHE_MISS)
      expect(same.cache).toEqual(CACHE_HIT)
      expect(other.cache).toEqual(CACHE_MISS)
    })
  })

  describe('invalidation', () => {
    it('by PATCH /manga/:id', async () => {
      const urls = await seedManga()
      for (const url of allUrls(urls)) await warm(url)
      const name = `Renamed ${uniq()}`

      expect(
        (await patch(`${MANGA_BASE}/${urls.manga.id}`, { name })).status
      ).toBe(200)

      for (const url of allUrls(urls)) {
        const after = await get(url)
        expect(after.cache).toEqual(CACHE_MISS)
        expect(mangaOf(after.res).name).toBe(name)
      }
    })

    it('by removing the cover', async () => {
      const urls = await seedManga()
      await warm(urls.slugUrl)

      await patch(`${MANGA_BASE}/${urls.manga.id}`, { cover: false })
      const after = await get(urls.slugUrl)

      expect(after.cache).toEqual(CACHE_MISS)
      expect(after.res.body.data.cover).toBe(false)
    })

    it('by replacing the categories of a manga', async () => {
      const urls = await seedManga()
      const next = await seedCategory()
      await warm(urls.slugUrl)
      await warm(urls.categoryUrl)

      await patch(`${MANGA_BASE}/${urls.manga.id}`, { categoryIds: [next.id] })

      const bySlug = await get(urls.slugUrl)
      const byCategory = await get(urls.categoryUrl)
      expect(bySlug.res.body.data.categories).toEqual([
        expect.objectContaining({ id: next.id })
      ])
      expect(byCategory.res.body.data.manga).toEqual([])
    })

    it('by unbinding and binding a category', async () => {
      const urls = await seedManga()
      const link = `${CATEGORY_BASE}/${urls.category.id}/manga/${urls.manga.id}`
      await warm(urls.slugUrl)

      await request(app).delete(link).set('Cookie', adminCookie)
      const unbound = await get(urls.slugUrl)
      expect(unbound.res.body.data.categories).toEqual([])

      await request(app).post(link).set('Cookie', adminCookie)
      const bound = await get(urls.slugUrl)
      expect(bound.res.body.data.categories).toHaveLength(1)
    })

    it('by a category rename', async () => {
      const urls = await seedManga()
      await warm(urls.slugUrl)
      await warm(urls.idUrl)
      await warm(urls.categoryUrl)
      const name = `Renamed ${uniq()}`

      await patch(`${CATEGORY_BASE}/${urls.category.id}`, { name })

      for (const url of [urls.slugUrl, urls.idUrl]) {
        const after = await get(url)
        expect(after.res.body.data.categories[0].name).toBe(name)
      }
      expect((await get(urls.categoryUrl)).res.body.data.name).toBe(name)
    })

    it('by a status change of the manga', async () => {
      const status = await statusRepository.createOne({
        data: { label: `status-${uniq()}` }
      })
      onCleanup(() => statusRepository.delete({ id: status.id }))
      const urls = await seedManga()
      await warm(urls.slugUrl)

      await patch(`${MANGA_BASE}/${urls.manga.id}`, { statusId: status.id })
      const after = await get(urls.slugUrl)

      expect(after.cache).toEqual(CACHE_MISS)
      expect(after.res.body.data.status.label).toBe(status.label)
    })

    // A status has no write route: the service is the write path
    it('by a status rename', async () => {
      const status = await statusRepository.createOne({
        data: { label: `status-${uniq()}` }
      })
      onCleanup(() => statusRepository.delete({ id: status.id }))
      const manga = await createOwnedManga(SEED_USERS.admin.id, {
        statusId: status.id
      })
      const url = `${MANGA_BASE}/slug/${manga.slug}`
      await warm(url)
      const label = `renamed-${uniq()}`

      await statusService.update({
        where: { id: status.id },
        update: { label }
      })
      const after = await get(url)

      expect(after.cache).toEqual(CACHE_MISS)
      expect(after.res.body.data.status.label).toBe(label)
    })

    // No manga response holds the type's label: only the miss shows it
    it('by a comic type rename', async () => {
      const comictype = await seedComictype()
      const url = `${MANGA_BASE}/slug/${mangaSlug(1)}`
      await warm(url)

      await patch(`${COMICTYPE_BASE}/${comictype.id}`, {
        label: `Renamed ${uniq()}`
      })

      expect((await get(url)).cache).toEqual(CACHE_MISS)
    })

    it('by POST /manga', async () => {
      const body = validMangaBody()
      const url = `${MANGA_BASE}?slug=${body.slug}`
      await warm(url)

      const created = await request(app)
        .post(MANGA_BASE)
        .set('Cookie', adminCookie)
        .send(body)
      trackCreated(mangaRepository, created)
      const after = await get(url)

      expect(created.status).toBe(201)
      expect(after.cache).toEqual(CACHE_MISS)
      expect(after.res.body.data).toHaveLength(1)
    })

    it('by DELETE /manga/:id', async () => {
      const manga = await createOwnedManga(SEED_USERS.admin.id)
      const url = `${MANGA_BASE}/slug/${manga.slug}`
      await warm(url)

      await request(app)
        .delete(`${MANGA_BASE}/${manga.id}`)
        .set('Cookie', adminCookie)

      expect((await get(url)).res.status).toBe(404)
    })
  })

  it('keeps the entry when views are incremented: the count lags', async () => {
    const manga = await createOwnedManga(SEED_USERS.admin.id, { views: 7 })
    const url = `${MANGA_BASE}/slug/${manga.slug}`
    await warm(url)

    await mangaService.incrementBy({
      where: { id: manga.id },
      field: 'views',
      value: 1
    })
    const after = await get(url)

    expect(after.cache).toEqual(CACHE_HIT)
    expect(after.res.body.data.views).toBe(7)
  })
})
