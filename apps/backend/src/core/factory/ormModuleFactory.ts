import { OrmModule } from '../ports/OrmModule'
import { EnvironmentNames } from '../ports/environmentNames'
import { LayerComposer } from '../ports/LayerComposer'
import { PrismaClient } from '../../../prisma/generated/prisma/client'
import { PrismaModule } from '../../adapters/prisma/prisma.module'
import { PrismaComposer } from '../../adapters/prisma/prisma.composer'

export interface OrmEquivalentMap {
  Prisma: PrismaClient
}
export type OrmNames = keyof OrmEquivalentMap
export const ORM_NAMES = ['Prisma'] as const // ['TypeORM', 'Drizzle', 'Prisma', 'MongoDB']

export type OrmEquivalent<T extends keyof OrmEquivalentMap> =
  OrmEquivalentMap[T]

export class OrmModuleFactory {
  static getModule<T extends OrmNames>(
    ormName: T,
    environment: EnvironmentNames = 'production'
  ): { ormModule: OrmModule<OrmEquivalent<T>>; composer: LayerComposer } {
    switch (ormName) {
      case 'Prisma':
        const prismaOrmModule = PrismaModule.create(environment)
        const prismaComposer = new PrismaComposer()

        prismaComposer.initializeRepoRegistry([
          'Author',
          'Category',
          'CategoryManga',
          'Chapter',
          'Comictype',
          'Comment',
          // 'CommentImage',
          'Manga',
          'Status',
          'AuthorManga',
          'Page',
          'Permission',
          'PermissionRole',
          'Post',
          'Rating',
          'Reaction',
          'Role',
          'User',
          'MangaComment',
          'ChapterComment',
          'PostComment',
          'MangaCommentImage',
          'ChapterCommentImage',
          'PostCommentImage',
          'MangaReaction',
          'ChapterReaction',
          'PostReaction',
          'MangaBookmark',
          'ChapterBookmark',
          'MangaFavorite',
          'ChapterFavorite'
        ])

        return {
          ormModule: prismaOrmModule,
          composer: prismaComposer
        } as unknown as {
          ormModule: OrmModule<OrmEquivalent<T>>
          composer: LayerComposer
        }
      default:
        throw new Error(`the type must be one of these ${ORM_NAMES.join(', ')}`)
    }
  }
}
