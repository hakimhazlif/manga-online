import { OrmModuleFactory } from '../core/factory/ormModuleFactory'
import { Config } from './config'
import { EnvironmentNames } from '../core/ports/environmentNames'
import { logger } from './logger'

const environment = Config.getInstance().nodeEnv as EnvironmentNames

logger.info({ context: 'orm' }, `Current environment: ${environment}`)

export const { ormModule, composer } = OrmModuleFactory.getModule(
  'Prisma',
  environment
)
