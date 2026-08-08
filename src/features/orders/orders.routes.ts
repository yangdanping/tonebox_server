import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'

import { ApiResponse } from '../../http/api-response.js'
import { requireRole, requireUser } from '../../middleware/auth.js'
import type { AuthRepository } from '../auth/auth.repo.js'
import type { AuthEnv } from '../auth/auth.types.js'
import { getBusinessDate, validateRentalPeriod } from './orders.calculations.js'
import { OrderDomainError } from './orders.errors.js'
import type { OrdersRepository } from './orders.repo.js'
import {
  adminOrdersQuerySchema,
  createOrderSchema,
  orderIdParamSchema,
  transitionOrderSchema,
} from './orders.schemas.js'

type CreateOrdersRoutesOptions = {
  authRepository: AuthRepository
  ordersRepository: OrdersRepository
  now: () => Date
}

const validateCreateOrder = zValidator('json', createOrderSchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'body')

    return c.json(ApiResponse.error('INVALID_ORDER', issue?.message ?? 'Invalid order', { field }), 400)
  }
})

const validateOrderId = zValidator('param', orderIdParamSchema, (result, c) => {
  if (!result.success) {
    return c.json(ApiResponse.error('INVALID_PARAM', 'Invalid order id', { field: 'id' }), 400)
  }
})

const validateAdminOrdersQuery = zValidator(
  'query',
  adminOrdersQuerySchema,
  (result, c) => {
    if (!result.success) {
      return c.json(
        ApiResponse.error('INVALID_PARAM', 'Invalid order status', {
          field: 'status',
        }),
        400
      )
    }
  }
)

const validateTransitionOrder = zValidator(
  'json',
  transitionOrderSchema,
  (result, c) => {
    if (!result.success) {
      return c.json(
        ApiResponse.error(
          'INVALID_ORDER_TRANSITION',
          'Order status is not a supported transition target',
          { field: 'status' }
        ),
        400
      )
    }
  }
)

function orderErrorResponse(error: unknown) {
  if (!(error instanceof OrderDomainError)) {
    return null
  }

  const status = error.code === 'INVALID_ORDER' ? 400 : 409

  return { body: ApiResponse.error(error.code, error.message), status } as const
}

export function createOrdersRoutes({
  authRepository,
  ordersRepository,
  now,
}: CreateOrdersRoutesOptions) {
  const routes = new Hono<AuthEnv>()
  const authenticate = requireUser({ repository: authRepository, now })
  const requireCustomer = requireRole('customer')
  const requireAdmin = requireRole('admin')

  return routes
    .post('/orders', authenticate, requireCustomer, validateCreateOrder, async (c) => {
      const input = c.req.valid('json')
      const today = getBusinessDate(now())

      try {
        validateRentalPeriod(input.rentalStartDate, input.rentalEndDate, today)
      } catch (error) {
        return c.json(
          ApiResponse.error('INVALID_ORDER', (error as Error).message),
          400
        )
      }

      try {
        const order = await ordersRepository.createOrder(c.get('authUser').id, input, today)

        return c.json(ApiResponse.success(order), 201)
      } catch (error) {
        const response = orderErrorResponse(error)

        if (!response) {
          throw error
        }

        return c.json(response.body, response.status)
      }
    })
    .get('/orders', authenticate, requireCustomer, async (c) => {
      const orders = await ordersRepository.listCustomerOrders(c.get('authUser').id)

      return c.json(ApiResponse.success(orders), 200)
    })
    .get('/orders/:id', authenticate, validateOrderId, async (c) => {
      const user = c.get('authUser')
      const scope =
        user.role === 'customer'
          ? ({ kind: 'customer', userId: user.id } as const)
          : ({ kind: 'admin' } as const)
      const order = await ordersRepository.getOrderById(
        c.req.valid('param').id,
        scope
      )

      if (!order) {
        return c.json(ApiResponse.error('ORDER_NOT_FOUND', 'Order not found'), 404)
      }

      return c.json(ApiResponse.success(order), 200)
    })
    .get(
      '/admin/orders',
      authenticate,
      requireAdmin,
      validateAdminOrdersQuery,
      async (c) => {
        const orders = await ordersRepository.listAdminOrders(
          c.req.valid('query').status
        )

        return c.json(ApiResponse.success(orders), 200)
      }
    )
    .patch(
      '/admin/orders/:id/status',
      authenticate,
      requireAdmin,
      validateOrderId,
      validateTransitionOrder,
      async (c) => {
        try {
          const order = await ordersRepository.transitionOrderStatus(
            c.req.valid('param').id,
            c.req.valid('json').status,
            c.get('authUser').id
          )

          if (!order) {
            return c.json(
              ApiResponse.error('ORDER_NOT_FOUND', 'Order not found'),
              404
            )
          }

          return c.json(ApiResponse.success(order), 200)
        } catch (error) {
          const response = orderErrorResponse(error)

          if (!response) {
            throw error
          }

          return c.json(response.body, response.status)
        }
      }
    )
}
