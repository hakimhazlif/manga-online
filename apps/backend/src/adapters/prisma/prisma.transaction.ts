import { PrismaClient } from '../../../prisma/generated/prisma/client'
import { LiteralObject } from '../../core/ports/args'
import { IBaseRepository } from '../../core/ports/BaseRepository'
import {
  TransactionContext,
  TransactionManager,
  TransactionRunOptions
} from '../../core/ports/transaction'
import { PrismaManager } from './prisma.manager'
import { PrismaRepositoryAdapter } from './prisma.repository.adapter'
import { PrismaSelectorsMap } from './prisma.selectors'
import {
  PrismaClientProvider,
  PrismaTransactionProvider
} from './prisma.transactionProvider'

export class PrismaTransactionManager implements TransactionManager {
  private readonly client: PrismaClient
  constructor(
    private readonly prismaManager: PrismaManager,
    private readonly selectors?: PrismaSelectorsMap
  ) {
    this.client = prismaManager.getClient()
  }

  async run<T>(
    work: (ctx: TransactionContext) => Promise<T>,
    options?: TransactionRunOptions
  ): Promise<T> {
    const { statementTimeout, ...transactionOptions } = options ?? {}

    return this.client.$transaction(async (tx) => {
      if (statementTimeout !== undefined) {
        // `true` scopes the setting to this transaction (SET LOCAL).
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(statementTimeout)}, true)`
      }

      const repoCache = new Map<string, IBaseRepository<LiteralObject>>()

      const ctx: TransactionContext = {
        getRepository: <TEntity>(
          entityName: string
        ): IBaseRepository<TEntity> => {
          if (!repoCache.has(entityName)) {
            const txProvider: PrismaClientProvider = { getClient: () => tx }
            repoCache.set(
              entityName,
              new PrismaTransactionProvider<LiteralObject>(
                entityName,
                this.prismaManager,
                this.selectors,
                txProvider
              )
            )
          }
          return repoCache.get(entityName) as IBaseRepository<TEntity>
        }
      }

      return work(ctx)
    }, transactionOptions)
  }
}
