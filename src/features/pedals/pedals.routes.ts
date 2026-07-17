import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'

import { ApiResponse } from '../../http/api-response.js'
import type { PedalsRepository } from './pedals.repo.js'
import { pedalFiltersQuerySchema, pedalIdParamSchema } from './pedals.schemas.js'

type CreatePedalsRoutesOptions = {
  repository: PedalsRepository
}

const validatePedalFilters = zValidator('query', pedalFiltersQuerySchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'query')

    return c.json(ApiResponse.error('INVALID_QUERY', issue?.message ?? 'Invalid query', { field }), 400)
  }
})

const validatePedalId = zValidator('param', pedalIdParamSchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'id')

    return c.json(ApiResponse.error('INVALID_PARAM', issue?.message ?? 'Invalid path parameter', { field }), 400)
  }
})

export function createPedalsRoutes({ repository }: CreatePedalsRoutesOptions) {
  const routes = new Hono()

  return routes
    .get('/pedals', validatePedalFilters, async (c) => {
      const filters = c.req.valid('query')
      const pedals = await repository.listPedals(filters)

      return c.json(ApiResponse.success(pedals), 200)
    })
    .get('/pedals/:id', validatePedalId, async (c) => {
      const { id } = c.req.valid('param')
      const pedal = await repository.getPedalById(id)

      if (!pedal) {
        return c.json(ApiResponse.error('PEDAL_NOT_FOUND', 'Pedal not found'), 404)
      }

      return c.json(ApiResponse.success(pedal), 200)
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
