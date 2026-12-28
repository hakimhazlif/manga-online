import { PrismaComposer } from '../../adapters/prisma/prisma.composer'
import { PrismaModule } from '../../adapters/prisma/prisma.module'
import { mockOrmModule } from '../../test/mock/ormModule.mock'
import { OrmModuleFactory } from './ormModuleFactory'

// Factory mocks: automocking would load the real modules, which open Redis
// connections and keep Jest from exiting.
jest.mock('../../adapters/prisma/prisma.module', () => ({
  PrismaModule: { create: jest.fn() }
}))
jest.mock('../../adapters/prisma/prisma.composer', () => ({
  PrismaComposer: jest.fn()
}))

describe('OrmModuleFactory', () => {
  const mockComposer = {
    initializeRepoRegistry: jest.fn(),
    createModule: jest.fn(),
    createService: jest.fn(),
    createUserComposer: jest.fn()
  }

  beforeEach(() => {
    jest.clearAllMocks()
    ;(PrismaModule.create as jest.Mock).mockReturnValue(mockOrmModule)
    ;(PrismaComposer as jest.Mock).mockImplementation(() => mockComposer)
  })

  describe('getModule', () => {
    describe('Prisma', () => {
      it('should call PrismaModule.create with given environment', () => {
        OrmModuleFactory.getModule('Prisma', 'development')

        expect(PrismaModule.create).toHaveBeenCalledWith('development')
      })

      it('should call PrismaModule.create with production as default environment', () => {
        OrmModuleFactory.getModule('Prisma')

        expect(PrismaModule.create).toHaveBeenCalledWith('production')
      })

      it('should return both ormModule and composer', () => {
        const { ormModule, composer } = OrmModuleFactory.getModule('Prisma')

        expect(ormModule).toBe(mockOrmModule)
        expect(composer).toBe(mockComposer)
      })

      it('should initialize the repository registry once', () => {
        OrmModuleFactory.getModule('Prisma')

        expect(mockComposer.initializeRepoRegistry).toHaveBeenCalledTimes(1)
        expect(mockComposer.initializeRepoRegistry).toHaveBeenCalledWith(
          expect.arrayContaining(['Manga', 'Chapter', 'User'])
        )
      })
    })

    describe('invalid ORM name', () => {
      it('should throw error for unsupported ORM name', () => {
        expect(() => OrmModuleFactory.getModule('MongoDB' as any)).toThrow(
          'the type must be one of these Prisma'
        )
      })

      it('should throw error for undefined ORM name', () => {
        expect(() => OrmModuleFactory.getModule(undefined as any)).toThrow()
      })
    })
  })
})
