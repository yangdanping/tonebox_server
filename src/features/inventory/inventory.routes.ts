import { Hono } from 'hono'

import { listResponse, pageQuery, readPage, validateQuery } from '../../http/query.js'
import { requireRole, requireUser } from '../../middleware/auth.js'
import type { AuthRepository } from '../auth/auth.repo.js'
import type { AuthEnv } from '../auth/auth.types.js'
import type { InventoryRepository } from './inventory.repo.js'

type CreateInventoryRoutesOptions = {
  authRepository: AuthRepository
  inventoryRepository: InventoryRepository
  now: () => Date
}

export function createInventoryRoutes({
  authRepository,
  inventoryRepository,
  now,
}: CreateInventoryRoutesOptions) {
  const routes = new Hono<AuthEnv>()

  return routes.get(
    '/admin/pedal-units',
    requireUser({ repository: authRepository, now }),
    requireRole('admin'),
    validateQuery(pageQuery),
    async (c) => {
      const page = readPage(c.req.valid('query'))
      const groups = await inventoryRepository.listPedalUnits(page)

      return c.json(listResponse(groups, page), 200)
    }
  )
}
