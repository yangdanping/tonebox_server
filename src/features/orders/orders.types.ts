import type { z } from 'zod'

import type { createOrderSchema, orderStatus } from './orders.schemas.js'

export type CreateOrderInput = z.infer<typeof createOrderSchema>

export type OrderStatus = z.infer<typeof orderStatus>

export type AdminOrderTransition = Exclude<OrderStatus, 'pending'>

export type OrderEvent = {
  id: string
  type: string
  title: string
  description: string
  createdAt: string
}

export type AllocatedPedalUnit = {
  assetTag: string
  serialNumber: string | null
}

export type OrderAccessScope =
  | { kind: 'admin' }
  | { kind: 'customer'; userId: string }

type OrderDetailBase = {
  id: string
  userId: string
  customerDisplayName: string
  status: OrderStatus
  rentalStartDate: string
  rentalEndDate: string
  rentalDays: number
  subtotalAmount: string
  depositAmount: string
  totalDueAmount: string
  shippingName: string
  shippingPhone: string
  shippingAddress: string
  createdAt: string
  updatedAt: string
  item: {
    pedalId: string
    brand: string
    model: string
    dailyRate: string
    depositAmount: string
    quantity: number
  }
  events: OrderEvent[]
}

export type CustomerOrderDetail = OrderDetailBase

export type AdminOrderDetail = OrderDetailBase & {
  allocatedUnit: AllocatedPedalUnit | null
}

export type OrderDetail = CustomerOrderDetail | AdminOrderDetail

export type CustomerOrderSummary = Pick<
  OrderDetailBase,
  'id' | 'status' | 'rentalStartDate' | 'rentalEndDate' | 'rentalDays' | 'totalDueAmount'
> & { item: Pick<OrderDetailBase['item'], 'pedalId' | 'brand' | 'model'> }

export type AdminOrderSummary = CustomerOrderSummary &
  Pick<
    AdminOrderDetail,
    'customerDisplayName' | 'shippingName' | 'shippingPhone' | 'shippingAddress' | 'allocatedUnit'
  >
