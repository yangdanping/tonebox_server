import { Hono } from 'hono'

import { createPedalsRoutes } from './features/pedals/pedals.routes.js'
import { createPostgresPedalsRepository, type PedalsRepository } from './features/pedals/pedals.repo.js'
import { handleError, handleNotFound } from './middleware/error.js'

export type AppDependencies = {
  pedalsRepository?: PedalsRepository
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = new Hono()
  const pedalsRepository = dependencies.pedalsRepository ?? createPostgresPedalsRepository()

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      service: 'tonebox_server',
    })
  )

  app.route('/api', createPedalsRoutes({ repository: pedalsRepository }))

  app.notFound(handleNotFound)
  app.onError(handleError)

  return app
}

export const app = createApp()
