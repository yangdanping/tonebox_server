import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { createPedalsRoutes } from './features/pedals/pedals.routes.js'
import { createPostgresPedalsRepository, type PedalsRepository } from './features/pedals/pedals.repo.js'
import { handleError, handleNotFound } from './middleware/error.js'

export type AppDependencies = {
  pedalsRepository?: PedalsRepository
  corsOrigin?: string
}

function getCorsOrigin(configuredOrigin = process.env.CORS_ORIGIN) {
  if (configuredOrigin === undefined) {
    return '*'
  }

  const origins = configuredOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return origins.length > 1 ? origins : (origins[0] ?? '')
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = new Hono()
  const pedalsRepository = dependencies.pedalsRepository ?? createPostgresPedalsRepository()
  const corsOrigin = getCorsOrigin(dependencies.corsOrigin)

  app.use('*', async (c, next) => {
    await next()

    if (c.req.header('Access-Control-Request-Private-Network') === 'true') {
      c.header('Access-Control-Allow-Private-Network', 'true')
    }
  })

  app.use(
    '*',
    cors({
      origin: corsOrigin,
      allowMethods: ['GET', 'OPTIONS'],
      maxAge: 600,
    })
  )

  const routes = app
    .get('/health', (c) =>
      c.json(
        {
          ok: true,
          service: 'tonebox_server',
        },
        200
      )
    )
    .route('/', createPedalsRoutes({ repository: pedalsRepository }))

  routes.notFound(handleNotFound)
  routes.onError(handleError)

  return routes
}

export const app = createApp()
export type AppType = typeof app
