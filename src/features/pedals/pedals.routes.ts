import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'

import { ApiResponse } from '../../http/api-response.js'
import { validateQuery } from '../../http/query.js'
import { getBusinessDate } from '../orders/orders.calculations.js'
import { rentalDates } from '../orders/orders.schemas.js'
import type { Pedal } from './pedals.types.js'
import type { PedalsRepository } from './pedals.repo.js'
import { pedalFiltersQuerySchema, pedalIdParamSchema } from './pedals.schemas.js'

type CreatePedalsRoutesOptions = {
  repository: PedalsRepository
  now: () => Date
  development: boolean
}

const validatePedalId = zValidator('param', pedalIdParamSchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'id')

    return c.json(ApiResponse.error('INVALID_PARAM', issue?.message ?? 'Invalid path parameter', { field }), 400)
  }
})

export function createPedalsRoutes({ repository, now, development }: CreatePedalsRoutesOptions) {
  function catalogItem(pedal: Pedal): Pedal {
    if (development || pedal.imageLicense !== 'Editorial Use — mock only') return pedal
    return {
      ...pedal,
      assetSource: 'pending',
      imageUrl: null,
      imageAlt: null,
      imageLicense: null,
      imageLicenseUrl: null,
      imageCredit: null,
      imageSourceUrl: null,
    }
  }

  const routes = new Hono()

  return routes
    .get('/pedals', validateQuery(pedalFiltersQuerySchema), async (c) => {
      const filters = c.req.valid('query')
      const pedals = await repository.listPedals(filters)

      return c.json(ApiResponse.success(pedals.map(catalogItem)), 200)
    })
    .get('/pedals/:id', validatePedalId, async (c) => {
      const { id } = c.req.valid('param')
      const pedal = await repository.getPedalById(id)

      if (!pedal) {
        return c.json(ApiResponse.error('PEDAL_NOT_FOUND', 'Pedal not found'), 404)
      }

      return c.json(ApiResponse.success(catalogItem(pedal)), 200)
    })
    .get('/pedals/:id/availability', validatePedalId, validateQuery(rentalDates), async (c) => {
      const { rentalStartDate: start, rentalEndDate: end } = c.req.valid('query')
      if (start < getBusinessDate(now()) || end < start) {
        return c.json(
          ApiResponse.error('INVALID_QUERY', 'Invalid rental period', {
            field: end < start ? 'rentalEndDate' : 'rentalStartDate',
          }),
          400
        )
      }
      const availableCount = await repository.getAvailableCount(c.req.valid('param').id, start, end)
      if (availableCount === null) {
        return c.json(ApiResponse.error('PEDAL_NOT_FOUND', 'Pedal not found'), 404)
      }
      c.header('Cache-Control', 'no-store')
      return c.json(ApiResponse.success({ availableCount }), 200)
    })
    .get('/tone-tags', async (c) => {
      const toneTags = await repository.listToneTags()

      return c.json(ApiResponse.success(toneTags), 200)
    })
    .get('/pedal-types', async (c) => {
      const pedalTypes = await repository.listPedalTypes()

      return c.json(ApiResponse.success(pedalTypes), 200)
    })
}
