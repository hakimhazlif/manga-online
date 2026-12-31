# Caching

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [How a Read Works](#how-a-read-works)
- [Keys, Versions and Invalidation](#keys-versions-and-invalidation)
- [Opting a Service In](#opting-a-service-in)
  - [Manga Reads](#manga-reads)
  - [Chapter Reads](#chapter-reads)
  - [Permission Lookup](#permission-lookup)
  - [What to Cache](#what-to-cache)
  - [Declaring Dependencies](#declaring-dependencies)
- [Using the Cache in a Route](#using-the-cache-in-a-route)
- [What `BaseService` Does](#what-baseservice-does)
- [Custom Methods and Outside Writes](#custom-methods-and-outside-writes)
- [The Views Counter](#the-views-counter)
- [Extending `BaseCacheService`](#extending-basecacheservice)
- [Behavior Details](#behavior-details)
- [Configuration](#configuration)
  - [Environment Variables](#environment-variables)
  - [The Cache Redis](#the-cache-redis)
- [Memory](#memory)
- [Operations](#operations)
- [Testing](#testing)
- [Known Limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Summary](#summary)

## Overview

Read-heavy public data (manga, chapters, pages, authors, categories, ...) is served from **Redis** instead of the database when possible. The cache lives in the **service layer**, because that is where the application knows the table, the exact options of a query, and every write.

Principles:

- **Opt-in, twice.** A service is cached only if it declares a `cachePolicy`, and only the routes that add the `applyCache` middleware read through the cache.
- **Never wrong for long.** Every write replaces the **version** of its table, so older entries are no longer reachable at once. A TTL bounds anything that slips through.
- **Never a point of failure.** If Redis is down or slow, the request is served from the database (the cache _fails open_).
- **ORM-agnostic.** The core depends on a `CacheStore` port; Redis is an adapter, as the ORMs are.

## Architecture

```mermaid
graph LR
    A[Controller] --> B[BaseService]
    B -->|cached read| C[CacheService]
    B -->|miss| D[Repository]
    C -->|port| E[CacheStore]
    E --> F[RedisCacheStore]
    F --> G[(Redis for the cache)]
    D --> H[(PostgreSQL)]
```

| Part               | File                                    | Responsibility                                                                                                                                               |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CacheStore`       | `src/core/cache/cacheStore.ts`          | The port: `get`, `mget`, `set`, `setIfAbsent`, `deleteByPrefix`, `close`                                                                                     |
| `RedisCacheStore`  | `src/adapters/redis/redisCacheStore.ts` | The Redis adapter (ioredis). It **fails fast**: 250 ms command timeout, no offline queue                                                                     |
| `BaseCacheService` | `src/core/cache/base.cache.service.ts`  | Shared base: options, lazy store, `isEnabled` / `setEnabled`, `stats`, `flush`, `close`, fail-open error logging, JSON writes with size limit and TTL jitter |
| `CacheService`     | `src/core/cache/cache.service.ts`       | Extends the base: keys, versions, single-flight, `remember` / `invalidate`                                                                                   |
| `cacheKey`         | `src/core/cache/cacheKey.ts`            | Stable stringify and hash of the query parameters                                                                                                            |
| `CachePolicy`      | `src/core/cache/cachePolicy.ts`         | `cachePolicy(...)`, `REFERENCE_DATA_POLICY`, `CACHE_DISABLED`                                                                                                |
| `cacheService`     | `src/config/cache.ts`                   | The application's instance, built from the environment                                                                                                       |
| `ViewCounter`      | `src/core/cache/viewCounter.ts`         | Extends `BaseCacheService`: one view per viewer and hour (`setIfAbsent`); exported as `viewCounter` from `src/config/cache.ts`                               |
| `BaseService`      | `src/core/services/base.service.ts`     | Caches the read methods and invalidates on every write                                                                                                       |
| `applyCache`       | `src/middlewares/applyCache.ts`         | Route middleware that sets `req.cache = true`; the handlers then call the `read*` methods                                                                    |

### The `CacheStore` Port

```ts
export interface CacheStore {
  get(key: string): Promise<string | null>

  /** Reads several keys at once; a missing key is `null`. */
  mget(keys: string[]): Promise<(string | null)[]>

  /** Writes a value. Without `ttlSeconds` (or with 0) the key never expires. */
  set(key: string, value: string, ttlSeconds?: number): Promise<'OK' | null>

  /** Writes a value only when the key does not exist yet. */
  setIfAbsent(
    key: string,
    value: string,
    ttlSeconds?: number
  ): Promise<'OK' | null>

  /** Deletes every key that starts with `prefix`; returns how many were deleted. */
  deleteByPrefix(prefix: string): Promise<number>

  close(): Promise<void>
}
```

`set` and `setIfAbsent` resolve `'OK'` when the value was written and `null` when it was not (for `setIfAbsent`: the key already existed). The Redis adapter maps them to `SET key value [EX ttl] [NX]`.

### `CacheServiceOptions`

`CacheService` and `ViewCounter` take the same options (`BaseCacheService`):

| Option          | Default   | Meaning                                                                       |
| --------------- | --------- | ----------------------------------------------------------------------------- |
| `enabled`       | `true`    | Turns the cache off without removing the code; `isEnabled` also needs a store |
| `prefix`        | `cache`   | Start of every key; `flush()` deletes only the keys of this prefix            |
| `maxEntryBytes` | `1000000` | Entries larger than this are not cached                                       |
| `ttlJitter`     | `0.1`     | `0.1` = the TTL varies by +-10 %, so entries do not all expire together       |
| `logger`        | pino      | Receives the failures (one line per 10 seconds)                               |

`isEnabled` is a property (`cacheService.isEnabled`), not a method. The store factory is called once, the first time the cache is really used.

## How a Read Works

```mermaid
sequenceDiagram
    participant S as BaseService
    participant C as CacheService
    participant R as Redis
    participant D as Database

    S->>C: remember(table, kind, params, ttl, loader)
    C->>R: MGET version keys of the table and its dependencies
    C->>R: GET the entry key
    alt hit
        R-->>C: JSON
        C-->>S: the entity (dates revived)
    else miss
        C->>D: loader() (once for concurrent misses)
        D-->>C: result
        C->>R: SET entry with TTL
        C-->>S: result
    end
    Note over C,R: any Redis error: log, run the loader, answer from the database
```

## Keys, Versions and Invalidation

An entry key looks like this:

```
cache:{table}:{kind}:{versions}:{hash}

cache:manga:one:m3k9x2a1b2c3d4e5.m3k9x0f6a7b8c9d0:8f14e45fceea167a5a36dedd
```

| Part       | Meaning                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| `table`    | The table of the service that owns the entry (`this.table`)                                                           |
| `kind`     | `one` for a single entity, `list` for `findAll` and `findManyBy`                                                      |
| `versions` | The current version token of the table and of every table in `dependsOn`, joined by `.`                               |
| `hash`     | A hash of the query: `where`, `include`, `select`, `orderBy`, `skip`, `take`. The order of properties does not matter |

**Versions** are stored under `cache:ver:{table}`:

- **A write replaces the token** of its table with a new unique value. Every key built afterwards contains the new token, so the old entries are never read again and simply expire by TTL. There is no `SCAN` and no `DEL` on the hot path.
- **A missing version is replaced by a new unique token**, never by `0`. If Redis evicts a version key under memory pressure, entries written under an older token can therefore not come back to life.
- **A table's version is read in the same `MGET`** as the versions of its dependencies, so a read costs two Redis round trips (versions, then the entry).

**TTL** (seconds, spread by ±10 % so entries do not expire together):

| Kind                           | Default |
| ------------------------------ | ------- |
| list (`findAll`, `findManyBy`) | 60      |
| single entity                  | 300     |
| reference data                 | 3600    |

## Opting a Service In

A feature service declares a `cachePolicy`:

```ts
import {
  cachePolicy,
  REFERENCE_DATA_POLICY
} from '../../core/cache/cachePolicy'

export class MangaService extends BaseService<IManga> {
  protected readonly cachePolicy = cachePolicy({
    dependsOn: ['category', 'status', 'comictype'] // tables included in its reads
  })

  constructor(protected readonly mangaRepository: IBaseRepository<IManga>) {
    super(mangaRepository, { ...commonSelector, ...mangaSelector }, 'manga')
  }
}

export class ComictypeService extends BaseService<IComictype> {
  protected readonly cachePolicy = REFERENCE_DATA_POLICY // rarely changes: one hour

  // ...
}
```

| `CachePolicy` field | Default (`cachePolicy()`) | Meaning                                                                              |
| ------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| `enabled`           | `true`                    | `false` in `CACHE_DISABLED`, which is what `BaseService` uses unless you override it |
| `listTtl`           | `60`                      | Seconds a list stays cached                                                          |
| `oneTtl`            | `300`                     | Seconds a single entity stays cached                                                 |
| `dependsOn`         | `[]`                      | Tables whose changes must invalidate this service's reads                            |

The reference data services use `REFERENCE_DATA_POLICY` (one hour):

| Service            | Cached read                            | Route                              |
| ------------------ | -------------------------------------- | ---------------------------------- |
| `StatusService`    | `findStatuses` (calls `cached` itself) | `GET /manga/statuses` (permission) |
| `ComictypeService` | `readAll`                              | `GET /comictypes`                  |
| `CategoryService`  | `readAll`                              | `GET /categories`                  |

The status list is the same for every user who may read it, and the permission is checked before the service is called. It has no `applyCache` because its custom read is always cached. The reads with manga counts for the dashboard (`/categories/manage`, `/comictypes/manage`), `GET /comictypes/:id` and `GET /categories/:id/manage` are not cached.

### Manga Reads

`MangaService` is cached: lists for 60 s, single manga for 5 min.

| Route                                | Cached call              | TTL   | Data from                 |
| ------------------------------------ | ------------------------ | ----- | ------------------------- |
| `GET /manga`                         | `readAll`                | 60 s  | manga                     |
| `GET /manga/slug/:slug`              | `readOneBySlug`          | 5 min | manga, categories, status |
| `GET /manga/id/:id`                  | `readOneById`            | 5 min | manga, categories, status |
| `GET /categories/:id/manga`          | `findMangaByCategoryId`  | 60 s  | category, manga           |
| `GET /manga/slug/:slug/chapters` ... | `readOneBySlug` (the id) | 5 min | manga                     |

- **Not cached:** `/manga/search`, `/manga/id/:id/stats`, `/manga/slug/:slug/similar` and the dashboard routes (`/manga/mine...`), which use `MangaService.findAll` with stats and categories.
- **Invalidation:** `createWithRelations`, `updateWithRelations` (fields, categories, cover) and `deleteById` bump `manga`, also when a cover file step fails after the commit. Category edits, binding and unbinding bump `category`.
- **`comictype`** data is in none of these responses (only `typeId`, a column of the manga). It is a dependency so that a type edit also refreshes manga reads.
- **`status`** has no write route; `StatusService.update` bumps it. A status changed directly in the database needs a flush.
- **Views lag.** `views` is a column of the manga row. `incrementBy` does not invalidate, so a cached manga can show a count up to its TTL old (60 s in lists, 5 min by slug or id, +-10 %). This is accepted. Today only chapter views are counted by a route.

### Chapter Reads

`ChapterService` is cached: lists for 60 s, single chapters for 5 min.

| Route                                             | Cached call                 | TTL   |
| ------------------------------------------------- | --------------------------- | ----- |
| `GET /manga/slug/:slug/chapters/:chapterSlug`     | `findBySlug` (reader)       | 5 min |
| `GET /chapters/:id`                               | `readOneBy`                 | 5 min |
| `GET /manga/slug/:slug/chapters`, `GET /chapters` | `readAll`                   | 60 s  |
| `GET /manga/slug/:slug/all-chapters`              | `findAllChapters`           | 60 s  |
| `GET /chapters/recent`                            | `findRecent` (`readManyBy`) | 60 s  |

The two manga routes first resolve the manga with `readOneBySlug`, which is cached too.

- **One reader entry** holds the chapter, its pages, `prevSlug` and `nextSlug`. On a hit, a viewer who already counted costs no database query; a new viewer costs the `views` update only.
- **`dependsOn: ['page', 'manga']`.** Reads include pages and the manga, and deleting a manga removes its chapters by cascade.
- **Any chapter write makes every chapter entry stale**, not only the one written: `prevSlug` and `nextSlug` depend on the neighbours. Manga and page writes do the same.
- **Views are counted outside the cached read**, once per viewer and hour (see [The Views Counter](#the-views-counter)). The reader route and `GET /chapters/:id` share that window. The response adds `1` only when the request was counted, so `views` can lag by up to 5 min.
- **Not cached:** the dashboard routes (`/chapters/mine`, `/manga/mine/:id/chapters`, `/chapters/:id/pages`) and `/chapters/:id/download`.

### Permission Lookup

`restrictTo` calls `PermissionsService.isRoleHasPermissions` on every protected request of a user who is not an Admin. The result is cached per role and set of permission names (sorted, so their order does not matter), for 5 min. A hit saves two queries. The user lookup of `authProtect` is **not** cached: bans, password changes and a change of the user's role apply at once.

- **A refusal is cached too**, so a grant must invalidate as much as a revoke.
- **Grant and revoke apply on the next request.** The bind routes write through `PermissionRoleService` (`createOne`, `deleteBy`), which bumps `permission_role`. `dependsOn: ['permission_role', 'roles']` also covers a role removed through `RolesService`, whose links go by cascade.
- **Same cache for** `grantedPermissions`, `GET /permissions` and `GET /permissions/role/:role`.
- **Changes made outside the services do not invalidate:** the migration scripts (`migratePermissions.ts`, `migratePermissionRoles.ts`), a Prisma migration that inserts or removes rows, or manual SQL. Flush the cache afterwards (see [Operations](#operations)); until then the old answer can last 5 min.
- **A failed invalidation** (Redis unreachable during the bind or unbind, then back) can keep a revoked permission for up to 5 min. This is why the TTL is shorter than `REFERENCE_DATA_POLICY`.

### What to Cache

| Cache                                                                                     | Do not cache                                                                                                                                |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Public, read-heavy data: manga, chapters, pages, authors, categories, comic types, status | Anything that depends on the user: bookmarks, favorites, ratings of a user, the user feature (`UserService`, `AuthService`, `OAuthService`) |
| Data where a few seconds of staleness is fine                                             | Reads that must be exact, for example right before an update                                                                                |

### Declaring Dependencies

`dependsOn` lists the tables whose data appears in a service's cached reads, normally through `include`. The **reader** declares it; a writer needs to know nothing: every write bumps the version of its own table, and a reader's keys contain the versions of its dependencies.

| Reader (cached)      | `dependsOn`                       | Because its reads include                                       |
| -------------------- | --------------------------------- | --------------------------------------------------------------- |
| `MangaService`       | `category`, `status`, `comictype` | the categories and the status (see [Manga Reads](#manga-reads)) |
| `ChapterService`     | `page`, `manga`                   | the pages and the manga (see [Chapter Reads](#chapter-reads))   |
| `PermissionsService` | `permission_role`, `roles`        | the links between roles and permissions                         |
| `StatusService`      | `manga`                           | the number of manga of each status                              |

A table that is missing from `dependsOn` is the usual cause of stale data. The writing service does **not** need a cache policy: it bumps its version anyway.

## Using the Cache in a Route

The cache needs **two opt-ins**: the service declares a `cachePolicy`, and the route adds the `applyCache` middleware. `applyCache` (a standalone middleware, imported from `middlewares/applyCache`) sets `req.cache = true` (`HttpRequest` declares `cache?: boolean`); the `BaseController` handlers then call the cached methods instead of the plain ones:

| Handler         | Without `applyCache` | With `applyCache` |
| --------------- | -------------------- | ----------------- |
| `findAll`       | `findAll`            | `readAll`         |
| `findOneById`   | `findOneById`        | `readOneById`     |
| `findOneBySlug` | `findOneBySlug`      | `readOneBySlug`   |

```ts
router.get(
  '/:id',
  validRequiredParams(),
  mangaController.includeRelations({ categories: true, status: true }),
  applyCache,
  mangaController.findOneById
)
```

- Add `applyCache` only to **public** GET routes. Never on a route behind authentication whose response depends on the user.
- A route **without** `applyCache` always reads the database, even if its service has a policy.
- A custom handler chooses for itself: call a `read*` method for a cached read, a `find*` method for a fresh one.

## What `BaseService` Does

Every read exists in two forms:

| Always the database | Cached read     | Notes                                                                  |
| ------------------- | --------------- | ---------------------------------------------------------------------- |
| `findAll`           | `readAll`       | A **list**; key from `where`, `select`, `orderBy`, `skip`, `take`      |
| `findOneById`       | `readOneById`   | A **single entity**; a missing entity throws a 404 and is never cached |
| `findOneBySlug`     | `readOneBySlug` | A single entity                                                        |
| `findOneBy`         | `readOneBy`     | A single entity                                                        |
| `findManyBy`        | `readManyBy`    | A **list**                                                             |

Use a `find*` method when the latest data is required (for example before an update). A `read*` method behaves like its `find*` twin when the service has no `cachePolicy`.

| Write                        | Cache behavior                                             |
| ---------------------------- | ---------------------------------------------------------- |
| `createOne`, `createMany`    | Bump the version of the table                              |
| `update`, `findOneAndUpdate` | Bump the version of the table (after the update succeeded) |
| `deleteById`, `deleteBy`     | Bump the version of the table                              |

The default model selection is part of the options, so it is part of the key.

## Custom Methods and Outside Writes

- **A custom read** in a feature service can use the same helper:

  ```ts
  getTrending() {
    return this.cached('list', { trending: true }, () => this.repository.find(/* ... */))
  }
  ```

- **A custom write** that talks to the repository directly must call `await this.invalidateCache()` afterwards. Writes that go through `BaseService` do it already.
- **A transaction** writes through transaction repositories, which bypass the service: call `await this.invalidateCache()` **after the transaction commits**, never before (see [Transactions](./transaction.md)).
- **Writes outside the services** (a repository used directly, SQL, `npm run migrate:uuid`, a manual change in the database) do **not** invalidate anything. Flush the cache afterwards (see [Operations](#operations)).

## The Views Counter

A feature that counts views does it in its own service method, with `incrementBy` (an atomic increment through `IBaseRepository.increment`). The chapter is the reference:

```ts
// ChapterController.findOneById (getBySlug does the same after findBySlug)
const result = await this.service.readOneBy({ where: { id } /* ... */ })

// Reached only when the chapter exists: readOneBy throws a 404 otherwise
const counted = await this.service.countView(id, viewerKey(req))

new OkResponse(
  res,
  counted ? { ...result, views: (result.views ?? 0) + 1 } : result
).send()
```

```ts
// ChapterService (viewCounter comes from injectIntoService: [viewCounter])
async countView(id: string, viewer: string): Promise<boolean> {
  if (!(await this.viewCounter.shouldCount(`chapter:${id}`, viewer)))
    return false

  try {
    await this.incrementBy({ where: { id }, field: 'views', value: 1 })
    return true
  } catch (error) {
    log.error({ err: error, chapterId: id }, 'could not increment the chapter views')
    return false
  }
}
```

**Deduplication with `ViewCounter`.** A public `GET` that writes is easy to inflate (refresh loops, crawlers, prefetch). `ViewCounter` (`src/core/cache/viewCounter.ts`) lets one viewer count once per resource and hour. Like `CacheService`, it extends `BaseCacheService`, so it gets the same lazy store, `enabled` switch, `isEnabled`, `setEnabled`, `close` and `flush`. It uses `CacheStore.setIfAbsent(key, '1', ttlSeconds)`, which resolves `'OK'` when the key was stored (count the view) and `null` when it already existed (do not count it).

It is built next to the `CacheService`, from the **same store factory and the same environment switch**, in `src/config/cache.ts`. The `prefix` keeps its keys apart from the entries of `CacheService`, so `viewCounter.flush()` only removes view keys:

```ts
export const cacheService = new CacheService(cacheStore, {
  enabled: process.env.CACHE_ENABLED === 'true'
})

export const viewCounter = new ViewCounter(cacheStore, {
  enabled: process.env.CACHE_ENABLED === 'true',
  prefix: 'cache:views'
})
```

| Aspect         | Detail                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Constructor    | `new ViewCounter(storeFactory \| null, options?, ttlSeconds = 3600)`; the options are the `CacheServiceOptions` of the base class                                                                      |
| Key            | `<prefix>:<resource>:<viewer>`. The default prefix is `cache`, so always pass `prefix: 'cache:views'`; it still starts with `cache:`, so `cacheService.flush()` (and `resetDatabase()`) removes it too |
| Viewer         | `viewerKey(req)`: the signed-in user's id, otherwise a hash of IP and user agent (behind a proxy, configure `trust proxy`)                                                                             |
| TTL            | One hour                                                                                                                                                                                               |
| Redis down     | Fails open: the view is counted                                                                                                                                                                        |
| Disabled       | Every view is counted: `isEnabled` is `false` when `enabled` is `false` (`CACHE_ENABLED` is not `true`) or when there is no store (no `CACHE_REDIS_URL`)                                               |
| Connection     | Its own store, created lazily on the first use (the factory is called once). Close it with `viewCounter.close()`                                                                                       |
| Where it lives | The cache Redis (`allkeys-lru`), never the mail queue Redis (`noeviction`)                                                                                                                             |
| Injection      | `composer.createModule('Chapter', ChapterService, ChapterController, { injectIntoService: [viewCounter] })`                                                                                            |

It is a brake, not a security control: someone with many IPs can still inflate a counter.

**Behavior to know**

- The `views` returned by a cached read can be as old as the TTL; the handler adds `1` to the value it read when the view was counted.
- Increments do not invalidate the cache (otherwise every view would erase the entry).
- A view of a chapter that does not exist is never counted.
- `views` is `Int @default(0)` (not nullable).
- The counter has its **own** switch, independent of `cacheService.setEnabled(...)`. In e2e (the cache is off) every view is counted; a test of the deduplication calls `viewCounter.setEnabled(true)`.

## Extending `BaseCacheService`

`BaseCacheService` (`src/core/cache/base.cache.service.ts`) holds everything a Redis-backed component needs and nothing about what is stored. `CacheService` (read-through entries) and `ViewCounter` (one count per viewer) are two subclasses; any other component with its own rules (a rate counter, a one-time token, ...) is another one. Each instance has its own prefix, options and connection, so several of them can live side by side.

### What the Base Class Provides

| Member                                                                   | Kind      | Purpose                                                                                                         |
| ------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------- |
| `constructor(storeFactory \| null, options)`                             | public    | Takes the store factory (called once, lazily) and the [`CacheServiceOptions`](#cacheserviceoptions)             |
| `isEnabled`                                                              | getter    | `true` when `enabled` is on **and** a store factory exists                                                      |
| `setEnabled(enabled)`                                                    | public    | Switches this instance on or off (tests use it)                                                                 |
| `stats()`                                                                | public    | `{ hits, misses, errors }` of this instance                                                                     |
| `flush()`                                                                | public    | Deletes every key that starts with `<prefix>:`                                                                  |
| `close()`                                                                | public    | Closes the store connection                                                                                     |
| `getStore()`                                                             | protected | The store, created on the first call. Always use it; never keep your own reference                              |
| `write(key, value, ttl)`                                                 | protected | Stores a JSON value: skips `null` and `undefined`, applies `maxEntryBytes` and the TTL jitter, reports failures |
| `withJitter(ttl)`                                                        | protected | The TTL varied by `ttlJitter`                                                                                   |
| `recordError(action, error)`                                             | protected | Counts the error and logs it (one line per 10 seconds)                                                          |
| `prefix`, `maxEntryBytes`, `ttlJitter`, `logger`, `counters`, `inflight` | protected | The resolved options and the shared state                                                                       |

### Writing a Subclass

```ts
import { CacheStore } from './cacheStore'
import { BaseCacheService, CacheServiceOptions } from './base.cache.service'

/** Answers true the first time a key is seen within the TTL. */
export class OnceCache extends BaseCacheService {
  constructor(
    storeFactory: (() => CacheStore) | null,
    options: CacheServiceOptions = {},
    private readonly ttlSeconds: number = 60
  ) {
    super(storeFactory, options)
  }

  async first(key: string): Promise<boolean> {
    if (!this.isEnabled) return true

    try {
      const stored = await this.getStore().setIfAbsent(
        `${this.prefix}:${key}`,
        '1',
        this.ttlSeconds
      )

      return stored === 'OK'
    } catch (error) {
      this.recordError('first', error)
      return true
    }
  }
}
```

Rules every subclass follows:

1. **Constructor.** Take the store factory and the options first and pass both to `super`; your own parameters come after them.
2. **Guard.** Start every public method with `if (!this.isEnabled)` and return the outcome that does not need the cache.
3. **Store.** Get it with `this.getStore()` only.
4. **Fail open.** Wrap the store calls in `try/catch`, report the failure with `this.recordError('<action>', error)` and return the outcome that does not need the cache. The cache must never be the reason a request fails.
5. **Keys.** Build them from `this.prefix`. Give each instance its own prefix, so `flush()` removes only its keys and instances never collide. A prefix that starts with `cache:` is also removed by `cacheService.flush()`, which is what `resetDatabase()` calls.
6. **Writes.** Use `this.write(...)` for JSON values. Call `getStore().set(...)` or `setIfAbsent(...)` directly when the TTL must be exact (windows, version tokens).

### Creating Instances

Instances share the store factory and differ in options. All of them are created in `src/config/cache.ts`:

```ts
const cacheStore = url ? () => new RedisCacheStore(url) : null
const enabled = process.env.CACHE_ENABLED === 'true'

export const cacheService = new CacheService(cacheStore, { enabled })

export const viewCounter = new ViewCounter(cacheStore, {
  enabled,
  prefix: 'cache:views'
})

// Another instance of an existing class, with its own options
export const searchCache = new CacheService(cacheStore, {
  enabled,
  prefix: 'cache:search',
  ttlJitter: 0.2,
  maxEntryBytes: 200_000
})
```

A feature service reads through a different instance by overriding the `cache` field of `BaseService`:

```ts
export class ChapterService extends BaseService<IChapter> {
  protected readonly cache = searchCache
}
```

For every new instance:

- Close it in `testLifecycle.ts` (`await searchCache.close()`): each instance owns its connection.
- A test that covers it turns it on with `setEnabled(true)`.
- Unit-test it with an in-memory `CacheStore` that you pass as the factory, like `cache.service.spec.ts` does.

## Behavior Details

| Behavior             | Detail                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Fails open           | Any Redis error (down, timeout, bad data) is logged (one line per 10 seconds) and the request is served from the database        |
| Single-flight        | Concurrent misses for the same key run the database query once in that process                                                   |
| `null` / `undefined` | Never cached                                                                                                                     |
| Large entries        | Not cached above 1 MB                                                                                                            |
| Dates                | JSON turns dates into strings; strings in the exact `Date.toJSON` format are turned back into `Date`, so a hit looks like a miss |
| User fields          | `applyUserSelection` runs before the key is built, so a cached entity never contains more user data than a normal response       |
| Lazy connection      | Redis is not contacted until the cache is enabled and used for the first time                                                    |

## Configuration

### Environment Variables

| Variable               | Required             | Description                                                         |
| ---------------------- | -------------------- | ------------------------------------------------------------------- |
| `CACHE_ENABLED`        | No (default `false`) | `true` turns the cache on. Anything else (or unset) leaves it off   |
| `CACHE_REDIS_URL`      | When enabled         | Connection URL of the cache Redis (host port `6382` in development) |
| `CACHE_REDIS_PASSWORD` | Docker only          | Password of the `redis-cache` container                             |

In the e2e tests the cache is off by default: `.env.e2e` sets `CACHE_ENABLED=false` and points `CACHE_REDIS_URL` at database 1 of the e2e Redis.

### The Cache Redis

Use a Redis **dedicated to the cache**, not the one of the mail queue:

| Need            | Mail queue (`redis`)                     | Cache (`redis-cache`)                                  |
| --------------- | ---------------------------------------- | ------------------------------------------------------ |
| Eviction        | `noeviction`: jobs must never be dropped | `allkeys-lru` with `maxmemory` (128 MB in development) |
| Persistence     | Needed                                   | Not needed (`--save "" --appendonly no`)               |
| Command timeout | BullMQ waits for Redis                   | Fails fast (250 ms)                                    |

Sharing one instance forces a bad compromise: either the queue keys can be evicted, or the cache fills the memory and starts failing. In production use a separate instance with the same settings.

```bash
docker compose up -d redis-cache
```

## Memory

Keys have a fixed size (about 110 bytes): the query is hashed, so a long filter value cannot make a long key. Two equal queries share one key whatever the parameter order, and parameters the DTO does not declare are dropped.

Measured with Redis `MEMORY USAGE` (Redis 7), Arabic text (2 bytes per letter):

| Entry                  | Seed data | 1 000-letter summaries | 5 000-letter summaries |
| ---------------------- | --------- | ---------------------- | ---------------------- |
| one manga (slug or id) | 1 KB      | 3 KB                   | 12 KB                  |
| list of 20             | 10 KB     | 56 KB                  | 224 KB                 |
| list of 100            | 28 KB     | 256 KB                 | not cached (over 1 MB) |

An empty list takes about 200 bytes. With 1 000-letter summaries, 128 MB holds roughly 2 000 lists of 20, 500 lists of 100 or 40 000 single manga. For example, 2 000 manga read by slug and by id (12 MB), 300 different lists of 20 per minute (17 MB) and 100 category pages of 20 per minute (6 MB) use about 35 MB. These are assumed traffic figures: check them against production.

Old entries stay until their TTL after a write, so heavy editing raises the total for a few minutes. The instance also holds the other cache entries and the view keys. There is no cap on the number of different queries: a client that varies a filter (for example `createdBefore`) on each request can fill the memory, and `allkeys-lru` then evicts other entries. Requests still succeed, but the hit rate drops.

### Chapter entries

Size of the stored value (without Redis overhead):

| Entry                                                | Size         |
| ---------------------------------------------------- | ------------ |
| largest reader entry of the seed data                | 1 KB         |
| reader, 500 pages, `uuid.webp` image names           | 128 KB       |
| reader, 500 pages, 250-letter Arabic image names     | 358 KB       |
| list of 100 chapters                                 | 32 KB        |
| all chapters of a manga, 1 000 / 3 000 (short names) | 320 / 959 KB |

`all-chapters` is not paginated: above about 3 100 chapters with short names (fewer with long names) it passes 1 MB and is read from the database every time.

## Operations

| Task                                  | How                                                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Turn the cache off                    | `CACHE_ENABLED=false` and restart the application                                                                                                         |
| See the hit rate                      | `cacheService.stats()` returns `{ hits, misses, errors }` for the process                                                                                 |
| Flush everything                      | `await cacheService.flush()` (deletes only keys that start with `cache:`) or `docker compose exec redis-cache redis-cli -a $CACHE_REDIS_PASSWORD FLUSHDB` |
| After a data migration                | Flush the cache: the migration writes through Prisma and bypasses the services                                                                            |
| After a manual change in the database | Flush the cache, or wait for the TTL                                                                                                                      |

## Testing

**Unit tests.** `cache.service.spec.ts` tests the `CacheService` with an in-memory `CacheStore`, so it needs no Redis. It covers hits and misses, invalidation, `dependsOn`, single-flight, failing stores (fail-open), date revival, `null` results, entry size, TTL jitter, evicted version keys, a disabled cache and `flush`. To test a service, pass it a `cache` built on the same fake store, or leave the policy off. `ViewCounter` is tested the same way: pass it a factory that returns the fake store.

**E2E tests.** The cache is off by default. `src/e2e/helpers/cache.helpers.ts` is the pattern for a test that proves caching:

| Helper                    | Purpose                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `useCache()`              | Call it inside a `describe`: cache on for the block, emptied before each test, previous switch restored       |
| `withCacheStats(send)`    | Runs one request and returns `{ res, cache: { hits, misses, errors } }`, the change in `cacheService.stats()` |
| `CACHE_HIT`, `CACHE_MISS` | The expected `cache` values; both require `errors: 0`, so an unreachable Redis cannot pass as a miss          |
| `flushCache()`            | Flushes and retries while the lazy connection is not ready; throws if Redis stays unreachable                 |

```ts
describe('GET /categories with the cache on', () => {
  useCache()

  it('misses, then hits', async () => {
    const list = () => withCacheStats(() => request(app).get(CATEGORY_BASE))

    expect((await list()).cache).toEqual(CACHE_MISS)
    expect((await list()).cache).toEqual(CACHE_HIT)
  })
})
```

To prove an invalidation: read twice (the second is a hit), write **through the API**, then expect a miss and the new data. A write through a repository does not invalidate, so use it only to arrange data before the first read. A public route must have `applyCache`.

**The whole suite with the cache on:** `CACHE_ENABLED=true npm run test:e2e` (a value from the shell wins over `.env.e2e`). `testLifecycle.ts` then flushes before every test, because helpers and cleanups write through repositories. A test that relies on a switch being off (for example, every view is counted) turns it off itself. `testLifecycle.ts` also closes `cacheService` and `viewCounter`.

A test of the views deduplication calls `viewCounter.setEnabled(true)`: the counter has its own switch and its own store connection.

## Known Limitations

- **A failed invalidation leaves stale entries** until their TTL expires (Redis was down during the write). The TTL bounds the damage.
- **Writes outside the services are invisible to the cache** (see above).
- **The `views` of a cached read can be stale** by up to the TTL (the handler adds `1` when it counts a view; see [The Views Counter](#the-views-counter)).
- **`dependsOn` is manual.** Forgetting a table gives stale data when that table changes.
- **Single-flight is per process.** With several instances, each one may run the same query once.
- **An entry bigger than 1 MB is never cached.**

## Troubleshooting

| Symptom                                             | Likely cause and fix                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Data is stale after a change                        | The table is missing from the reader's `dependsOn`, the write bypassed the services, or a custom write forgot `invalidateCache()`          |
| Nothing is cached                                   | `CACHE_ENABLED` is not `true`, `CACHE_REDIS_URL` is missing, the service has no `cachePolicy`, or the route has no `applyCache` middleware |
| `[cache] read failed, falling back to the database` | Redis is down, the password or URL is wrong, or a command took longer than 250 ms                                                          |
| Hit rate is low                                     | The TTL is very short, the keys are too specific (many different filters), or `maxmemory` is too small and entries are evicted             |
| Memory keeps growing                                | The `redis-cache` instance has no `maxmemory` / `allkeys-lru`                                                                              |
| E2E test sees data from an earlier test             | The test writes through a repository and the cache is on: call `resetDatabase()` or `cacheService.flush()`                                 |

## Summary

- Caching lives in `BaseService`, behind a `CacheStore` port with a Redis adapter, and a service must opt in with `cachePolicy`.
- Keys contain per-table version tokens; a write replaces the token, so stale entries are never read again.
- Readers declare `dependsOn` for the tables included in their data.
- The cache fails open, coalesces concurrent misses, and runs on its own Redis with `allkeys-lru`.
- Writes outside the services need a manual flush.
- New cache components extend `BaseCacheService`, which provides the lazy store, the `enabled` switch, fail-open error reporting, `flush` and `close`.
