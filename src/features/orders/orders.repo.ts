import type { Pool, PoolClient } from 'pg'

import { pool } from '../../db/pool.js'
import { calculateOrderAmounts, validateRentalPeriod } from './orders.calculations.js'
import { OrderDomainError } from './orders.errors.js'
import type {
  CreateOrderInput,
  OrderDetail,
  OrderEvent,
  OrderStatus,
  TransitionOrderStatus,
} from './orders.types.js'

export interface OrdersRepository {
  createOrder(userId: string, input: CreateOrderInput, today: string): Promise<OrderDetail>
  listCustomerOrders(userId: string): Promise<OrderDetail[]>
  listAdminOrders(status: OrderStatus): Promise<OrderDetail[]>
  getOrderById(orderId: string, customerUserId?: string): Promise<OrderDetail | null>
  transitionPendingOrder(
    orderId: string,
    status: TransitionOrderStatus,
    adminUserId: string
  ): Promise<OrderDetail | null>
}

type Queryable = Pick<PoolClient, 'query'>

type PedalSnapshotRow = {
  id: string
  brand: string
  model: string
  daily_rate: string
  deposit_amount: string
}

type OrderRow = {
  id: string
  user_id: string
  customer_display_name: string
  status: OrderStatus
  rental_start_date: string
  rental_end_date: string
  rental_days: string
  subtotal_amount: string
  deposit_amount: string
  total_due_amount: string
  shipping_name: string
  shipping_phone: string
  shipping_address: string
  created_at: Date | string
  updated_at: Date | string
  pedal_id: string
  pedal_brand: string
  pedal_model: string
  daily_rate: string
  item_deposit_amount: string
  quantity: string
  events: OrderEvent[]
}

type PendingOrderRow = {
  status: OrderStatus
  pedal_id: string
  rental_start_date: string
  rental_end_date: string
  quantity: string
}

function toSafeInteger(value: string, field: string) {
  const parsed = Number(value)

  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${field} is outside the JavaScript safe integer range`)
  }

  return parsed
}

function toIsoTimestamp(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function mapOrder(row: OrderRow): OrderDetail {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    customerDisplayName: row.customer_display_name,
    status: row.status,
    rentalStartDate: row.rental_start_date,
    rentalEndDate: row.rental_end_date,
    rentalDays: toSafeInteger(row.rental_days, 'rental_days'),
    subtotalAmount: row.subtotal_amount,
    depositAmount: row.deposit_amount,
    totalDueAmount: row.total_due_amount,
    shippingName: row.shipping_name,
    shippingPhone: row.shipping_phone,
    shippingAddress: row.shipping_address,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at),
    item: {
      pedalId: String(row.pedal_id),
      brand: row.pedal_brand,
      model: row.pedal_model,
      dailyRate: row.daily_rate,
      depositAmount: row.item_deposit_amount,
      quantity: toSafeInteger(row.quantity, 'quantity'),
    },
    events: row.events.map((event) => ({
      ...event,
      id: String(event.id),
      createdAt: toIsoTimestamp(event.createdAt),
    })),
  }
}

function orderSelect(whereClause: string) {
  return `
    select
      o.id::text as id,
      o.user_id::text as user_id,
      coalesce(up.display_name, u.username) as customer_display_name,
      o.status,
      to_char(o.rental_start_date, 'YYYY-MM-DD') as rental_start_date,
      to_char(o.rental_end_date, 'YYYY-MM-DD') as rental_end_date,
      o.rental_days::text as rental_days,
      o.subtotal_amount::text as subtotal_amount,
      o.deposit_amount::text as deposit_amount,
      o.total_due_amount::text as total_due_amount,
      o.shipping_name,
      o.shipping_phone,
      o.shipping_address,
      o.created_at,
      o.updated_at,
      oi.pedal_id::text as pedal_id,
      oi.pedal_brand_snapshot as pedal_brand,
      oi.pedal_model_snapshot as pedal_model,
      oi.daily_rate_snapshot::text as daily_rate,
      oi.deposit_snapshot::text as item_deposit_amount,
      oi.quantity::text as quantity,
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'id', oe.id::text,
              'type', oe.event_type,
              'title', oe.title,
              'description', oe.description,
              'createdAt', oe.created_at
            ) order by oe.created_at, oe.id
          )
          from order_events oe
          where oe.order_id = o.id
        ),
        '[]'::jsonb
      ) as events
    from orders o
    join users u on u.id = o.user_id
    left join user_profiles up on up.user_id = u.id
    join order_items oi on oi.order_id = o.id
    where ${whereClause}
  `
}

async function queryOrders(database: Queryable, whereClause: string, values: unknown[]) {
  const result = await database.query<OrderRow>(
    `${orderSelect(whereClause)}
     order by o.created_at desc, o.id desc`,
    values
  )

  return result.rows.map(mapOrder)
}

export function createPostgresOrdersRepository(database: Pool = pool): OrdersRepository {
  return {
    async createOrder(userId, input, today) {
      const rentalDays = validateRentalPeriod(
        input.rentalStartDate,
        input.rentalEndDate,
        today
      )
      const client = await database.connect()

      try {
        await client.query('begin')
        const pedalResult = await client.query<PedalSnapshotRow>(
          `select
             id::text as id,
             brand,
             model,
             daily_rate::text as daily_rate,
             deposit_amount::text as deposit_amount
           from pedals
           where id = $1
             and is_active = true
             and stock_count > 0
           limit 1`,
          [input.pedalId]
        )
        const pedal = pedalResult.rows[0]

        if (!pedal) {
          throw new OrderDomainError('PEDAL_UNAVAILABLE', 'Pedal is not available')
        }

        const amounts = calculateOrderAmounts(pedal.daily_rate, pedal.deposit_amount, rentalDays)
        const insertedOrder = await client.query<{ id: string }>(
          `insert into orders (
             user_id, status, rental_start_date, rental_end_date, rental_days,
             subtotal_amount, deposit_amount, total_due_amount,
             shipping_name, shipping_phone, shipping_address
           ) values ($1, 'pending', $2, $3, $4, $5, $6, $7, $8, $9, $10)
           returning id::text as id`,
          [
            userId,
            input.rentalStartDate,
            input.rentalEndDate,
            rentalDays,
            amounts.subtotalAmount,
            amounts.depositAmount,
            amounts.totalDueAmount,
            input.shippingName,
            input.shippingPhone,
            input.shippingAddress,
          ]
        )
        const orderId = insertedOrder.rows[0]?.id

        if (!orderId) {
          throw new Error('Order insert did not return an id')
        }

        await client.query(
          `insert into order_items (
             order_id, pedal_id, pedal_brand_snapshot, pedal_model_snapshot,
             daily_rate_snapshot, deposit_snapshot, quantity,
             line_subtotal_amount, line_deposit_amount
           ) values ($1, $2, $3, $4, $5, $6, 1, $7, $8)`,
          [
            orderId,
            pedal.id,
            pedal.brand,
            pedal.model,
            pedal.daily_rate,
            pedal.deposit_amount,
            amounts.subtotalAmount,
            amounts.depositAmount,
          ]
        )
        await client.query(
          `insert into order_events (
             order_id, event_type, title, description, created_by_user_id
           ) values ($1, 'order_created', 'Rental request submitted', '', $2)`,
          [orderId, userId]
        )
        const created = await queryOrders(client, 'o.id = $1', [orderId])

        if (!created[0]) {
          throw new Error('Created order could not be loaded')
        }

        await client.query('commit')
        return created[0]
      } catch (error) {
        await client.query('rollback')
        throw error
      } finally {
        client.release()
      }
    },

    listCustomerOrders(userId) {
      return queryOrders(database, 'o.user_id = $1', [userId])
    },

    listAdminOrders(status) {
      return queryOrders(database, 'o.status = $1', [status])
    },

    async getOrderById(orderId, customerUserId) {
      const values: unknown[] = [orderId]
      let whereClause = 'o.id = $1'

      if (customerUserId !== undefined) {
        values.push(customerUserId)
        whereClause += ' and o.user_id = $2'
      }

      const orders = await queryOrders(database, whereClause, values)

      return orders[0] ?? null
    },

    async transitionPendingOrder(orderId, status, adminUserId) {
      const client = await database.connect()

      try {
        await client.query('begin')
        const pendingResult = await client.query<PendingOrderRow>(
          `select
             o.status,
             oi.pedal_id::text as pedal_id,
             to_char(o.rental_start_date, 'YYYY-MM-DD') as rental_start_date,
             to_char(o.rental_end_date, 'YYYY-MM-DD') as rental_end_date,
             oi.quantity::text as quantity
           from orders o
           join order_items oi on oi.order_id = o.id
           where o.id = $1
           for update of o`,
          [orderId]
        )
        const pendingOrder = pendingResult.rows[0]

        if (!pendingOrder) {
          await client.query('rollback')
          return null
        }

        if (pendingOrder.status !== 'pending') {
          throw new OrderDomainError(
            'INVALID_ORDER_TRANSITION',
            'Only pending orders can be confirmed or cancelled'
          )
        }

        if (status === 'confirmed') {
          const pedalResult = await client.query<{
            is_active: boolean
            stock_count: string
          }>(
            `select is_active, stock_count::text as stock_count
             from pedals
             where id = $1
             for update`,
            [pendingOrder.pedal_id]
          )
          const pedal = pedalResult.rows[0]

          if (!pedal?.is_active) {
            throw new OrderDomainError(
              'INSUFFICIENT_AVAILABILITY',
              'No inventory remains for this rental period'
            )
          }

          const reservedResult = await client.query<{ reserved_quantity: string }>(
            `select coalesce(sum(oi.quantity), 0)::text as reserved_quantity
             from orders reserved_order
             join order_items oi on oi.order_id = reserved_order.id
             where oi.pedal_id = $1
               and reserved_order.id <> $2
               and reserved_order.status = any($3::text[])
               and daterange(
                 reserved_order.rental_start_date,
                 reserved_order.rental_end_date,
                 '[]'
               ) && daterange($4::date, $5::date, '[]')`,
            [
              pendingOrder.pedal_id,
              orderId,
              ['confirmed', 'packing', 'shipped', 'delivered'],
              pendingOrder.rental_start_date,
              pendingOrder.rental_end_date,
            ]
          )
          const reservedQuantity = BigInt(
            reservedResult.rows[0]?.reserved_quantity ?? '0'
          )
          const requestedQuantity = BigInt(pendingOrder.quantity)

          if (reservedQuantity + requestedQuantity > BigInt(pedal.stock_count)) {
            throw new OrderDomainError(
              'INSUFFICIENT_AVAILABILITY',
              'No inventory remains for this rental period'
            )
          }
        }

        const event =
          status === 'confirmed'
            ? {
                type: 'order_confirmed',
                title: 'Rental request confirmed',
              }
            : {
                type: 'order_cancelled',
                title: 'Rental request cancelled',
              }

        await client.query(
          `update orders
           set status = $2, updated_at = now()
           where id = $1`,
          [orderId, status]
        )
        await client.query(
          `insert into order_events (
             order_id, event_type, title, description, created_by_user_id
           ) values ($1, $2, $3, '', $4)`,
          [orderId, event.type, event.title, adminUserId]
        )
        const transitioned = await queryOrders(client, 'o.id = $1', [orderId])

        if (!transitioned[0]) {
          throw new Error('Transitioned order could not be loaded')
        }

        await client.query('commit')
        return transitioned[0]
      } catch (error) {
        await client.query('rollback')
        throw error
      } finally {
        client.release()
      }
    },
  }
}
