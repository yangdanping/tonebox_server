import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { createAuthRoutes } from './features/auth/auth.routes.js'
import { createPostgresAuthRepository, type AuthRepository } from './features/auth/auth.repo.js'
import type { AuthEnv } from './features/auth/auth.types.js'
import { createPostgresInventoryRepository, type InventoryRepository } from './features/inventory/inventory.repo.js'
import { createInventoryRoutes } from './features/inventory/inventory.routes.js'
import { createPostgresOrdersRepository, type OrdersRepository } from './features/orders/orders.repo.js'
import { createOrdersRoutes } from './features/orders/orders.routes.js'
import { createPedalsRoutes } from './features/pedals/pedals.routes.js'
import { createPostgresPedalsRepository, type PedalsRepository } from './features/pedals/pedals.repo.js'
import { handleError, handleNotFound } from './middleware/error.js'

export type AppDependencies = {
  pedalsRepository?: PedalsRepository
  authRepository?: AuthRepository
  inventoryRepository?: InventoryRepository
  ordersRepository?: OrdersRepository
  corsOrigin?: string
  nodeEnv?: string
  now?: () => Date
}

function getCorsOrigin(configuredOrigin = process.env.CORS_ORIGIN) {
  return (configuredOrigin ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin && origin !== '*')
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = new Hono<AuthEnv>()
  const pedalsRepository = dependencies.pedalsRepository ?? createPostgresPedalsRepository()
  const authRepository = dependencies.authRepository ?? createPostgresAuthRepository()
  const inventoryRepository =
    dependencies.inventoryRepository ?? createPostgresInventoryRepository()
  const ordersRepository = dependencies.ordersRepository ?? createPostgresOrdersRepository()
  const corsOrigin = getCorsOrigin(dependencies.corsOrigin)
  const now = dependencies.now ?? (() => new Date())

  app.use('*', async (c, next) => {
    if (/^\/(auth|orders|admin)(\/|$)/.test(c.req.path)) {
      c.header('Cache-Control', 'no-store')
    }
    await next()

    if (
      c.req.header('Access-Control-Request-Private-Network') === 'true' &&
      c.res.headers.has('Access-Control-Allow-Origin')
    ) {
      c.header('Access-Control-Allow-Private-Network', 'true')
    }
  })

  app.use(
    '*',
    cors({
      origin: corsOrigin,
      allowMethods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      credentials: true,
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
    .route(
      '/',
      createAuthRoutes({
        repository: authRepository,
        now,
        nodeEnv: dependencies.nodeEnv,
      })
    )
    .route(
      '/',
      createInventoryRoutes({
        authRepository,
        inventoryRepository,
        now,
      })
    )
    .route(
      '/',
      createOrdersRoutes({
        authRepository,
        ordersRepository,
        now,
      })
    )
    .route(
      '/',
      createPedalsRoutes({
        repository: pedalsRepository,
        now,
        development: dependencies.nodeEnv === 'development',
      })
    )

  routes.notFound(handleNotFound)
  routes.onError(handleError)

  return routes
}

export const app = createApp({ nodeEnv: process.env.NODE_ENV })
export type AppType = typeof app
