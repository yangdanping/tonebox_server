import { Hono } from 'hono'

import type { PedalsRepository } from './pedals.repo.js'

type CreatePedalsRoutesOptions = {
  repository: PedalsRepository
}

function parseAvailableOnly(value: string | undefined) {
  if (value === undefined) return undefined
  return value === 'true'
}

export function createPedalsRoutes({ repository }: CreatePedalsRoutesOptions) {
  const routes = new Hono()

  routes.get('/pedals', async (c) => {
    const pedals = await repository.listPedals({
      type: c.req.query('type'),
      toneTag: c.req.query('toneTag'),
      q: c.req.query('q'),
      availableOnly: parseAvailableOnly(c.req.query('availableOnly')),
    })

    return c.json({ data: pedals })
  })

  routes.get('/pedals/:id{[0-9]+}', async (c) => {
    const pedal = await repository.getPedalById(Number(c.req.param('id')))

    if (!pedal) {
      return c.json(
        {
          error: {
            code: 'PEDAL_NOT_FOUND',
            message: 'Pedal not found',
            details: {},
          },
        },
        404
      )
    }

    return c.json({ data: pedal })
  })

  routes.get('/tone-tags', async (c) => {
    const toneTags = await repository.listToneTags()

    return c.json({ data: toneTags })
  })

  routes.get('/pedal-types', async (c) => {
    const pedalTypes = await repository.listPedalTypes()

    return c.json({ data: pedalTypes })
  })

  return routes
}
