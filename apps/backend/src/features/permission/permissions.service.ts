import { commonSelector } from '../../adapters/prisma/selectors/common.selector'
import { permissionSelector } from '../../adapters/prisma/selectors/permission.selector'
import { cachePolicy } from '../../core/cache/cachePolicy'
import { Op } from '../../core/constants/Operators'
import { IBaseRepository } from '../../core/ports/BaseRepository'
import { SelectConfig } from '../../core/ports/RepositoryOptions'
import { BaseService } from '../../core/services/base.service'
import { IPermission } from './permission.interface'
import { IPermissionRole } from './permissionRole/permissionRole.interface'

export class PermissionsService extends BaseService<IPermission> {
  // Every bind and unbind bumps `permission_role`, so a change applies on the
  // next request. The TTL only bounds a failed invalidation: keep it short, a
  // revoked permission must not survive for long
  protected readonly cachePolicy = cachePolicy({
    listTtl: 300,
    oneTtl: 300,
    dependsOn: ['permission_role', 'roles']
  })

  constructor(
    protected readonly permissionRepository: IBaseRepository<IPermission>,
    protected readonly permissionRoleRepository: IBaseRepository<IPermissionRole>
  ) {
    const selectPermission: SelectConfig<IPermission> = {
      ...permissionSelector,
      ...commonSelector
    }
    super(permissionRepository, selectPermission, 'permissions')
  }

  /**
   * The subset of `names` the role holds; ADMIN holds all of them.
   * Use it when a middleware needs a permission its route's `restrictTo`
   * did not ask for (`req.permissions` holds only what `restrictTo` asked).
   */
  async grantedPermissions(
    role: { id: string; name?: string },
    names: string[]
  ): Promise<Set<string>> {
    if (role.name === 'ADMIN') return new Set(names)

    const rows = (await this.isRoleHasPermissions(role.id, names)) ?? []

    return new Set(rows.map((permission) => permission.name))
  }

  /** Cached per role and set of names: it runs on every protected request. */
  async isRoleHasPermissions(
    roleId: string,
    names: string[]
  ): Promise<IPermission[] | null> {
    const sorted = [...names].sort()

    return await this.cached('list', { roleId, names: sorted }, () =>
      this.loadRolePermissions(roleId, sorted)
    )
  }

  private async loadRolePermissions(
    roleId: string,
    names: string[]
  ): Promise<IPermission[]> {
    const candidates = await this.permissionRepository.find({
      where: { name: Op.in(names) },
      select: {
        id: true,
        name: true,
        displayName: true,
        createdAt: true,
        updatedAt: true
      }
    })

    if (candidates.length === 0) return []

    const links = await this.permissionRoleRepository.find({
      where: { roleId, permissionId: Op.in(candidates.map((p) => p.id)) },
      select: { permissionId: true }
    })

    const granted = new Set(links.map((link) => link.permissionId))

    return candidates.filter((permission) => granted.has(permission.id))
  }
}
