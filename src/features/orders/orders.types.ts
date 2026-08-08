import type { z } from 'zod'

import type { createOrderSchema } from './orders.schemas.js'

export type CreateOrderInput = z.infer<typeof createOrderSchema>

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'packing'
  | 'shipped'
  | 'delivered'
  | 'returned'
  | 'cancelled'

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
