import { Hono } from 'hono'

import type { AuthRepository } from '../auth/auth.repo.js'
import type { AuthEnv } from '../auth/auth.types.js'
import { ApiResponse } from '../../http/api-response.js'
import { requireRole, requireUser } from '../../middleware/auth.js'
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
    async (c) => {
      const groups = await inventoryRepository.listPedalUnits()

      return c.json(ApiResponse.success(groups), 200)
    }
  )
}
