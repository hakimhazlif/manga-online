# Database Indexes

PostgreSQL does not index foreign keys automatically. This document lists the indexes added by the `20261227020000_add_query_indexes` migration, the query that needs each one, and the measured effect.

## Table of Contents

- [Indexes](#indexes)
- [Before and after](#before-and-after)
- [How it was measured](#how-it-was-measured)
- [Limits](#limits)
- [Not added](#not-added)
- [Adding an index](#adding-an-index)

## Indexes

Services are in `src/features/`. The nested rows of a list (relations and counts) are loaded through the selectors in `src/adapters/prisma/selectors/`.

| Index                                                                 | Query that needs it                                                 | File                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `idx_manga_views`                                                     | Manga list sorted by views                                          | `manga/manga.service.ts` (`sortMangaParams.dto.ts`)            |
| `idx_manga_created_at`                                                | Default manga list, dashboard counts and growth                     | `manga/manga.service.ts`, `dashboard/dashboard.service.ts`     |
| `idx_manga_updated_at`                                                | Manga list sorted by last update                                    | `manga/manga.service.ts`                                       |
| `idx_manga_type_id`                                                   | Filter by type                                                      | `manga/manga.service.ts`                                       |
| `idx_manga_status_id`                                                 | Filter by status                                                    | `manga/manga.service.ts`                                       |
| `idx_manga_user_id`                                                   | Filter by user, dashboard scoping                                   | `manga/manga.service.ts`                                       |
| `idx_manga_hot` (partial, `hot = true`)                               | `?hot=true`                                                         | `manga/manga.service.ts`                                       |
| `idx_manga_name_trgm`                                                 | `ILIKE` search on the name                                          | `manga/manga.service.ts`                                       |
| `idx_manga_other_names_trgm`, `idx_manga_slug_trgm`                   | Dashboard search over name, other names and slug                    | `manga/manga.service.ts`                                       |
| `idx_chapter_created_at`                                              | `/chapters`, `/chapters/recent`, dashboard counts                   | `chapter/chapter.service.ts`, `dashboard/dashboard.service.ts` |
| `idx_chapter_user_id`                                                 | `/chapters/mine` scoped to a user                                   | `chapter/chapter.service.ts`                                   |
| `idx_manga_comment_listing`, `idx_chapter_comment_listing`            | Root comments and replies                                           | `comment/comment.service.ts`                                   |
| `idx_manga_reaction_comment_id`, `idx_chapter_reaction_comment_id`    | Reactions of the listed comments                                    | `adapters/prisma/selectors/comment.selector.ts`                |
| `idx_manga_comment_image_comment_id`                                  | Images of the listed comments                                       | `adapters/prisma/selectors/comment.selector.ts`                |
| `idx_ratings_manga_id`                                                | Aggregated manga data, rating average                               | `manga/manga.service.ts`, `rating/rating.service.ts`           |
| `idx_ratings_user_id`                                                 | A user's own ratings, rating merge at login                         | `rating/rating.service.ts`                                     |
| `idx_manga_bookmarks_manga_id`, `idx_manga_favorite_manga_id`         | Aggregated manga data, counts per manga                             | `manga/manga.service.ts`, `bookmark/`, `favorite/`             |
| `idx_chapter_bookmarks_chapter_id`, `idx_chapter_favorite_chapter_id` | Counts per chapter                                                  | `bookmark/`, `favorite/`                                       |
| `idx_manga_favorite_user_id`, `idx_chapter_favorite_user_id`          | A user's favorites (these tables have no unique index on `user_id`) | `favorite/`                                                    |
| `idx_category_manga_category_id`                                      | Manga of a category                                                 | `category/category.service.ts`                                 |
| `idx_author_manga_author_id`                                          | Manga of an author                                                  | `author/author.service.ts`                                     |

## Before and after

Times are the median `Execution Time` of five `EXPLAIN (ANALYZE, BUFFERS)` runs after one warm-up run. Buffers are shared blocks (hit and read). Each row is **one SQL statement** of a request, not the whole request.

| Request and statement                      | Before (ms) | After (ms) | Buffers before → after |
| ------------------------------------------ | ----------: | ---------: | ---------------------- |
| Manga list by views                        |       8.943 |      0.014 | 1667 → 22              |
| Manga list, default sort                   |       8.245 |      0.014 | 1667 → 22              |
| Manga list by last update                  |       8.654 |      0.013 | 1667 → 22              |
| Manga of one type                          |       2.490 |      0.104 | 1667 → 4               |
| Manga of one status                        |       2.327 |      0.200 | 1667 → 5               |
| Manga of one user                          |       2.128 |      0.086 | 1667 → 100             |
| Hot manga                                  |       3.032 |      0.317 | 1667 → 358             |
| Public search, selective term (rows)       |       7.937 |      0.359 | not comparable         |
| Dashboard search (name, other names, slug) |      24.369 |      0.938 | 1667 → 174             |
| Chapter list, default sort                 |      65.856 |      0.012 | 9829 → 23              |
| Recent chapters                            |      71.803 |      0.007 | 9829 → 8               |
| Chapters of one user                       |      20.049 |      0.189 | 9757 → 5               |
| Chapters of one popular manga              |       2.544 |      0.405 | 255 → 1270             |
| Chapter count for dashboard growth         |      20.744 |      0.703 | 9757 → 20              |
| Manga root comments                        |       1.508 |      1.064 | 1289 → 945             |
| Manga comment reactions                    |      11.399 |      0.078 | 3059 → 93              |
| Manga comment images                       |       1.469 |      0.030 | 328 → 63               |
| Chapter root comments                      |       1.543 |      1.107 | 1568 → 1068            |
| Chapter comment reactions                  |      24.159 |      0.047 | 8196 → 94              |
| Bookmarks per manga (`IN` list)            |      12.860 |      0.156 | 4145 → 213             |
| Ratings per manga (`IN` list)              |      13.834 |      0.137 | 5290 → 196             |
| Favorites per manga (`IN` list)            |      11.352 |      0.105 | 2885 → 164             |
| Favorite count of a chapter                |       8.511 |      0.641 | 3847 → 1014            |
| Bookmark count of a chapter                |      13.261 |      1.156 | 6120 → 1462            |
| A user's manga favorites                   |       6.288 |      0.013 | 2885 → 9               |
| A user's chapter favorites                 |      10.007 |      0.008 | 3847 → 4               |
| A user's ratings                           |      11.188 |      0.066 | 5288 → 24              |
| Manga of a category                        |       3.840 |      1.330 | 2929 → 2651            |
| Manga of an author                         |       0.882 |      0.013 | 267 → 4                |

## How it was measured

- PostgreSQL 16.16 on a 2-CPU sandbox, after `VACUUM ANALYZE`. Compare the ratios, not the absolute times.
- The SQL is what Prisma sent: the endpoints were called against the benchmark database with statement logging on. Reply queries were run through the service, see [Limits](#limits).
- The data is **synthetic**, because the legacy SQL files used by `npm run seed:dev` are not in the repository. Popularity is skewed, so a few manga and chapters hold many rows.

| Data                                   |    Rows generated |
| -------------------------------------- | ----------------: |
| Users, manga                           |       20,000 each |
| Chapters                               |           400,000 |
| Ratings                                |           200,000 |
| Manga bookmarks / favorites            | 200,000 / 150,000 |
| Chapter bookmarks / favorites          | 300,000 / 200,000 |
| Manga / chapter comments (30% replies) | 100,000 / 300,000 |
| Manga / chapter reactions              | 150,000 / 400,000 |

Bookmark and reaction rows are slightly fewer where a duplicate `(user, target)` pair was skipped.

The new indexes take 97 MB at this size. Creating them took about 2.2 seconds.

## Limits

- **Root comment listing.** `parent_id IS NULL` does not let PostgreSQL read `(reference_id, parent_id, created_at DESC)` in `created_at` order, so every root comment of the target is read and sorted. In a test on the busiest chapter (not part of the migration), a partial index `(chapter_id, created_at DESC) WHERE parent_id IS NULL` took the page query from about 1.6 ms and 1068 buffers to 0.05 ms and 25 buffers.
- **Search terms.** A trigram index needs at least three characters. For a term that matches many rows, the planner may still choose another index or a sequential scan.
- **Replies.** The reply endpoints currently fail before reaching the database.
- **Production rollout.** Prisma creates the indexes without `CONCURRENTLY`, so writes to each table wait while the migration runs.

## Not added

| Candidate                                                                     | Reason                                                                                                                     |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `post_comment (post_id, parent_id, created_at)`, `post_reaction (comment_id)` | No route runs these queries: the post comment routes are not mounted yet (`post/post.route.ts`). Add them with the routes. |
| `post_comment_image (comment_id)`                                             | Only the dashboard's recent comments reads it, and post comments cannot be created through the API yet.                    |
| `created_at` on the comment tables                                            | The dashboard's recent comments sorts each whole table. It is an admin-only query.                                         |

## Adding an index

Declare it in `prisma/schema/` with an explicit `map` name, and add it only when a real query needs it. Partial indexes need the `partialIndexes` preview feature, set in `prisma/schema/base.prisma`.
