import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../../app.js'
import type { AuthRepository } from '../auth/auth.repo.js'
import type { AuthUser } from '../auth/auth.types.js'
import { OrderDomainError } from './orders.errors.js'
import type { OrdersRepository } from './orders.repo.js'
import type { AdminOrderSummary, CustomerOrderSummary, OrderDetail } from './orders.types.js'

const now = new Date('2026-08-05T05:00:00.000Z')
const customer: AuthUser = {
  id: '2',
  username: 'neo',
  role: 'customer',
  displayName: 'Neo',
}
const admin: AuthUser = {
  id: '1',
  username: 'ydp',
  role: 'admin',
  displayName: 'YDP',
}
const orderInput = {
  pedalId: '1',
  rentalStartDate: '2026-08-06',
  rentalEndDate: '2026-08-08',
  shippingName: 'Neo',
  shippingPhone: '13800138000',
  shippingAddress: '上海市静安区测试路 1 号',
}
const order: OrderDetail = {
  id: '10',
  userId: customer.id,
  customerDisplayName: customer.displayName,
  status: 'pending',
  rentalStartDate: orderInput.rentalStartDate,
  rentalEndDate: orderInput.rentalEndDate,
  rentalDays: 3,
  subtotalAmount: '135.00',
  depositAmount: '600.00',
  totalDueAmount: '735.00',
  shippingName: orderInput.shippingName,
  shippingPhone: orderInput.shippingPhone,
  shippingAddress: orderInput.shippingAddress,
  createdAt: '2026-08-05T05:00:00.000Z',
  updatedAt: '2026-08-05T05:00:00.000Z',
  item: {
    pedalId: orderInput.pedalId,
    brand: 'EarthQuaker Devices',
    model: 'Dispatch Master',
    dailyRate: '45.00',
    depositAmount: '600.00',
    quantity: 1,
  },
  events: [
    {
      id: '1',
      type: 'order_created',
      title: 'Rental request submitted',
      description: '',
      createdAt: '2026-08-05T05:00:00.000Z',
    },
  ],
}
const summary: CustomerOrderSummary = {
  id: order.id,
  status: order.status,
  rentalStartDate: order.rentalStartDate,
  rentalEndDate: order.rentalEndDate,
  rentalDays: order.rentalDays,
  totalDueAmount: order.totalDueAmount,
  item: { pedalId: order.item.pedalId, brand: order.item.brand, model: order.item.model },
}
const adminSummary: AdminOrderSummary = {
  ...summary,
  customerDisplayName: order.customerDisplayName,
  shippingName: order.shippingName,
  shippingPhone: order.shippingPhone,
  shippingAddress: order.shippingAddress,
  allocatedUnit: null,
}
const confirmedOrder: OrderDetail = {
  ...order,
  status: 'confirmed',
  allocatedUnit: {
    assetTag: 'TB-P000001-U001',
    serialNumber: 'DM-2026-001',
  },
  events: [
    ...order.events,
    {
      id: '2',
      type: 'order_confirmed',
      title: 'Rental request confirmed',
      description: '',
      createdAt: '2026-08-05T05:10:00.000Z',
    },
  ],
}
const packingOrder: OrderDetail = {
  ...confirmedOrder,
  status: 'packing',
  events: [
    ...confirmedOrder.events,
    {
      id: '3',
      type: 'order_packing',
      title: 'Order is being packed',
      description: '',
      createdAt: '2026-08-05T05:20:00.000Z',
    },
  ],
}

function createAuthRepository(user: AuthUser | null): AuthRepository {
  return {
    findLoginUser: vi.fn().mockResolvedValue(null),
    createSession: vi.fn().mockResolvedValue(undefined),
    findUserBySessionHash: vi.fn().mockResolvedValue(user),
    deleteSession: vi.fn().mockResolvedValue(undefined),
  }
}

function createOrdersRepository(overrides: Partial<OrdersRepository> = {}): OrdersRepository {
  return {
    createOrder: vi.fn().mockResolvedValue(order),
    listCustomerOrders: vi.fn().mockResolvedValue([summary]),
    listAdminOrders: vi.fn().mockResolvedValue([adminSummary]),
    getOrderById: vi.fn().mockResolvedValue(order),
    transitionOrderStatus: vi.fn().mockResolvedValue(confirmedOrder),
    ...overrides,
  }
}

function jsonRequest(body: unknown, method = 'POST') {
  return {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: 'tonebox_session=test-token',
    },
    body: JSON.stringify(body),
  }
}

describe('customer order routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('creates a pending order for the authenticated customer', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/orders', jsonRequest(orderInput))

    expect(res.status).toBe(201)
    await expect(res.json()).resolves.toEqual({ data: order })
    expect(repository.createOrder).toHaveBeenCalledWith(customer.id, orderInput, '2026-08-05')
  })

  it('requires a customer session before creating an order', async () => {
    const repository = createOrdersRepository()
    const unauthenticated = createApp({
      authRepository: createAuthRepository(null),
      ordersRepository: repository,
      now: () => now,
    })
    const adminApp = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const unauthenticatedRes = await unauthenticated.request('/orders',
      jsonRequest(orderInput)
    )
    const adminRes = await adminApp.request('/orders', jsonRequest(orderInput))

    expect(unauthenticatedRes.status).toBe(401)
    expect(adminRes.status).toBe(403)
    expect(repository.createOrder).not.toHaveBeenCalled()
  })

  it('rejects invalid fields and past rental dates before the repository', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const invalidField = await app.request('/orders',
      jsonRequest({ ...orderInput, shippingPhone: '123' })
    )
    const pastDate = await app.request('/orders',
      jsonRequest({
        ...orderInput,
        rentalStartDate: '2026-08-04',
        rentalEndDate: '2026-08-05',
      })
    )

    expect(invalidField.status).toBe(400)
    expect(pastDate.status).toBe(400)
    await expect(pastDate.json()).resolves.toMatchObject({
      error: { code: 'INVALID_ORDER' },
    })
    expect(repository.createOrder).not.toHaveBeenCalled()
  })

  it('maps unavailable pedals to a stable conflict response', async () => {
    const repository = createOrdersRepository({
      createOrder: vi
        .fn()
        .mockRejectedValue(new OrderDomainError('PEDAL_UNAVAILABLE', 'Pedal is not available')),
    })
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/orders', jsonRequest(orderInput))

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'PEDAL_UNAVAILABLE',
        message: 'Pedal is not available',
        details: {},
      },
    })
  })

  it('does not disguise unexpected repository failures as customer input errors', async () => {
    const repository = createOrdersRepository({
      createOrder: vi.fn().mockRejectedValue(new Error('database offline')),
    })
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await app.request('/orders', jsonRequest(orderInput))

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'INTERNAL_ERROR' },
    })
    consoleError.mockRestore()
  })

  it.each(['limit=0', 'limit=101', 'limit=1.5', 'offset=5', 'limit=1&offset=-1', 'limit=2&limit=3'])(
    'rejects invalid list bounds %s before querying',
    async (query) => {
      const repository = createOrdersRepository()
      const app = createApp({
        authRepository: createAuthRepository(customer),
        ordersRepository: repository,
      })
      const res = await app.request('/orders?' + query, {
        headers: { Cookie: 'tonebox_session=test-token' },
      })
      expect(res.status).toBe(400)
      expect(repository.listCustomerOrders).not.toHaveBeenCalled()
    }
  )

  it('reports the end of the requested page and preserves the customer scope', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
    })
    const res = await app.request('/orders?limit=5&offset=1', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })
    expect(repository.listCustomerOrders).toHaveBeenCalledWith(customer.id, { limit: 5, offset: 1 })
    expect(await res.json()).toMatchObject({ pagination: { limit: 5, offset: 1, nextOffset: null } })
  })

  it('lists only the authenticated customer orders', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/orders', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })

    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body).toEqual({ data: [summary] })
    expect(JSON.stringify(body)).not.toMatch(
      /allocatedUnit|assetTag|serialNumber|pedalUnitId|shipping|events/
    )
    expect(repository.listCustomerOrders).toHaveBeenCalledWith(customer.id, undefined)
  })

  it.each([
    [customer, { kind: 'customer', userId: customer.id }],
    [admin, { kind: 'admin' }],
  ] as const)('loads an order with the correct ownership scope for $role', async (user, scope) => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(user),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/orders/10', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })

    expect(res.status).toBe(200)
    expect(repository.getOrderById).toHaveBeenCalledWith('10', scope)
  })

  it('hides missing and out-of-scope orders behind not found', async () => {
    const repository = createOrdersRepository({
      getOrderById: vi.fn().mockResolvedValue(null),
    })
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/orders/999', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'ORDER_NOT_FOUND' },
    })
  })
})

describe('admin order routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists the pending queue for an authenticated admin', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request('/admin/orders', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ data: [adminSummary] })
    expect(repository.listAdminOrders).toHaveBeenCalledWith('pending', undefined)
  })

  it('keeps the invalid status error separate from invalid pagination', async () => {
    const repository = createOrdersRepository()
    const app = createApp({ authRepository: createAuthRepository(admin), ordersRepository: repository })
    const request = { headers: { Cookie: 'tonebox_session=test-token' } }
    const status = await app.request('/admin/orders?status=bogus', request)
    const limit = await app.request('/admin/orders?status=confirmed&limit=0', request)
    expect(status.status).toBe(400)
    expect(await status.json()).toEqual({
      error: { code: 'INVALID_PARAM', message: 'Invalid order status', details: { field: 'status' } },
    })
    expect(limit.status).toBe(400)
    expect(await limit.json()).toMatchObject({
      error: { code: 'INVALID_QUERY', details: { field: 'limit' } },
    })
    expect(repository.listAdminOrders).not.toHaveBeenCalled()
  })

  it('returns physical unit details to an authenticated admin', async () => {
    const repository = createOrdersRepository({
      listAdminOrders: vi
        .fn()
        .mockResolvedValue([
          { ...adminSummary, status: 'confirmed', allocatedUnit: confirmedOrder.allocatedUnit },
        ]),
      getOrderById: vi.fn().mockResolvedValue(confirmedOrder),
    })
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const listRes = await app.request('/admin/orders?status=confirmed', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })
    const detailRes = await app.request('/orders/10', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })

    expect(listRes.status).toBe(200)
    await expect(listRes.json()).resolves.toMatchObject({
      data: [
        {
          allocatedUnit: {
            assetTag: 'TB-P000001-U001',
            serialNumber: 'DM-2026-001',
          },
        },
      ],
    })
    expect(detailRes.status).toBe(200)
    await expect(detailRes.json()).resolves.toMatchObject({
      data: {
        allocatedUnit: {
          assetTag: 'TB-P000001-U001',
          serialNumber: 'DM-2026-001',
        },
      },
    })
    expect(repository.getOrderById).toHaveBeenCalledWith('10', {
      kind: 'admin',
    })
  })

  it('prevents customers from reading or changing the admin queue', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      ordersRepository: repository,
      now: () => now,
    })

    const listRes = await app.request('/admin/orders', {
      headers: { Cookie: 'tonebox_session=test-token' },
    })
    const transitionRes = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'confirmed' }, 'PATCH')
    )

    expect(listRes.status).toBe(403)
    expect(transitionRes.status).toBe(403)
    expect(repository.listAdminOrders).not.toHaveBeenCalled()
    expect(repository.transitionOrderStatus).not.toHaveBeenCalled()
  })

  it('confirms a pending order through the repository transaction', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'confirmed' }, 'PATCH')
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ data: confirmedOrder })
    expect(repository.transitionOrderStatus).toHaveBeenCalledWith(
      '10',
      'confirmed',
      admin.id
    )
  })

  it('advances a fulfillment target through the repository transaction', async () => {
    const repository = createOrdersRepository({
      transitionOrderStatus: vi.fn().mockResolvedValue(packingOrder),
    })
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'packing' }, 'PATCH')
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ data: packingOrder })
    expect(repository.transitionOrderStatus).toHaveBeenCalledWith(
      '10',
      'packing',
      admin.id
    )
  })

  it('rejects pending as a transition target before the repository', async () => {
    const repository = createOrdersRepository()
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'pending' }, 'PATCH')
    )

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'INVALID_ORDER_TRANSITION' },
    })
    expect(repository.transitionOrderStatus).not.toHaveBeenCalled()
  })

  it.each([
    ['INSUFFICIENT_AVAILABILITY', 'No inventory remains for this period'],
    ['INVALID_ORDER_TRANSITION', 'Only pending orders can be decided'],
  ] as const)('maps %s decisions to a stable conflict response', async (code, message) => {
    const repository = createOrdersRepository({
      transitionOrderStatus: vi
        .fn()
        .mockRejectedValue(new OrderDomainError(code, message)),
    })
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'confirmed' }, 'PATCH')
    )

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ error: { code, message } })
  })

  it('does not disguise unexpected transition failures as domain conflicts', async () => {
    const repository = createOrdersRepository({
      transitionOrderStatus: vi
        .fn()
        .mockRejectedValue(new Error('database offline')),
    })
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)

    const res = await app.request(
      '/admin/orders/10/status',
      jsonRequest({ status: 'packing' }, 'PATCH')
    )

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'INTERNAL_ERROR' },
    })
    consoleError.mockRestore()
  })

  it('returns not found when the order does not exist', async () => {
    const repository = createOrdersRepository({
      transitionOrderStatus: vi.fn().mockResolvedValue(null),
    })
    const app = createApp({
      authRepository: createAuthRepository(admin),
      ordersRepository: repository,
      now: () => now,
    })

    const res = await app.request(
      '/admin/orders/999/status',
      jsonRequest({ status: 'cancelled' }, 'PATCH')
    )

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'ORDER_NOT_FOUND' },
    })
  })
})
