import { StatusService } from '../../features/status/status.service'
import { ComictypeService } from '../../features/comictype/comictype.service'
import { CategoryService } from '../../features/category/category.service'
import { CachePolicy, REFERENCE_DATA_POLICY } from './cachePolicy'

describe('cache policy of the reference data services', () => {
  // `cachePolicy` is a class field: no repository is used to read it
  const unused = null as never
  const policyOf = (service: object) =>
    (service as { cachePolicy: CachePolicy }).cachePolicy

  it.each([
    ['StatusService', new StatusService(unused, unused), ['manga']],
    ['ComictypeService', new ComictypeService(unused, unused), []],
    ['CategoryService', new CategoryService(unused, unused, unused), []]
  ])('%s caches for one hour', (_name, service, dependsOn) => {
    expect(policyOf(service)).toEqual({ ...REFERENCE_DATA_POLICY, dependsOn })
    expect(policyOf(service)).toMatchObject({
      enabled: true,
      listTtl: 3600,
      oneTtl: 3600
    })
  })
})
