import type { Pool, PoolClient } from 'pg'

import { pool } from '../../db/pool.js'
import { calculateOrderAmounts, validateRentalPeriod } from './orders.calculations.js'
import { OrderDomainError } from './orders.errors.js'
import type {
  AdminOrderTransition,
  AdminOrderDetail,
  CreateOrderInput,
  CustomerOrderDetail,
  OrderAccessScope,
  OrderDetail,
  OrderEvent,
  OrderStatus,
} from './orders.types.js'
import { getOrderTransition } from './orders.workflow.js'

export interface OrdersRepository {
  createOrder(
    userId: string,
    input: CreateOrderInput,
    today: string
  ): Promise<CustomerOrderDetail>
  listCustomerOrders(userId: string): Promise<CustomerOrderDetail[]>
  listAdminOrders(status: OrderStatus): Promise<AdminOrderDetail[]>
  getOrderById(
    orderId: string,
    scope: OrderAccessScope
  ): Promise<OrderDetail | null>
  transitionOrderStatus(
    orderId: string,
    status: AdminOrderTransition,
    adminUserId: string
  ): Promise<AdminOrderDetail | null>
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
  allocated_asset_tag: string | null
  allocated_serial_number: string | null
  events: OrderEvent[]
}

type TransitionOrderRow = {
  status: OrderStatus
  order_item_id: string
  pedal_id: string
  rental_start_date: string
  rental_end_date: string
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

function mapOrder(row: OrderRow, includeAllocatedUnit: boolean): OrderDetail {
  const order: CustomerOrderDetail = {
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

  if (!includeAllocatedUnit) {
    return order
  }

  return {
    ...order,
    allocatedUnit: row.allocated_asset_tag
      ? {
          assetTag: row.allocated_asset_tag,
          serialNumber: row.allocated_serial_number,
        }
      : null,
  }
}

function orderSelect(whereClause: string, includeAllocatedUnit: boolean) {
  const allocationSelect = includeAllocatedUnit
    ? `pu.asset_tag as allocated_asset_tag,
       pu.serial_number as allocated_serial_number`
    : `null::text as allocated_asset_tag,
       null::text as allocated_serial_number`
  const allocationJoins = includeAllocatedUnit
    ? `left join order_item_allocations oia on oia.order_item_id = oi.id
       left join pedal_units pu on pu.id = oia.pedal_unit_id`
    : ''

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
      ${allocationSelect},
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
    ${allocationJoins}
    where ${whereClause}
  `
}

function queryOrders(
  database: Queryable,
  whereClause: string,
  values: unknown[],
  includeAllocatedUnit: true
): Promise<AdminOrderDetail[]>
function queryOrders(
  database: Queryable,
  whereClause: string,
  values: unknown[],
  includeAllocatedUnit: false
): Promise<CustomerOrderDetail[]>
function queryOrders(
  database: Queryable,
  whereClause: string,
  values: unknown[],
  includeAllocatedUnit: boolean
): Promise<OrderDetail[]>
async function queryOrders(
  database: Queryable,
  whereClause: string,
  values: unknown[],
  includeAllocatedUnit: boolean
) {
  const result = await database.query<OrderRow>(
    `${orderSelect(whereClause, includeAllocatedUnit)}
     order by o.created_at desc, o.id desc`,
    values
  )

  return result.rows.map((row) => mapOrder(row, includeAllocatedUnit))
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
             and exists (
               select 1
               from pedal_units
               where pedal_id = pedals.id
                 and status = 'available'
             )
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
        const created = await queryOrders(client, 'o.id = $1', [orderId], false)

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
      return queryOrders(database, 'o.user_id = $1', [userId], false)
    },

    listAdminOrders(status) {
      return queryOrders(database, 'o.status = $1', [status], true)
    },

    async getOrderById(orderId, scope) {
      const values: unknown[] = [orderId]
      let whereClause = 'o.id = $1'

      if (scope.kind === 'customer') {
        values.push(scope.userId)
        whereClause += ' and o.user_id = $2'
      }

      const orders = await queryOrders(
        database,
        whereClause,
        values,
        scope.kind === 'admin'
      )

      return orders[0] ?? null
    },

    async transitionOrderStatus(orderId, status, adminUserId) {
      const client = await database.connect()

      try {
        await client.query('begin')
        const orderResult = await client.query<TransitionOrderRow>(
          `select
             o.status,
             oi.id::text as order_item_id,
             oi.pedal_id::text as pedal_id,
             to_char(o.rental_start_date, 'YYYY-MM-DD') as rental_start_date,
             to_char(o.rental_end_date, 'YYYY-MM-DD') as rental_end_date
           from orders o
           join order_items oi on oi.order_id = o.id
           where o.id = $1
           for update of o`,
          [orderId]
        )
        const order = orderResult.rows[0]

        if (!order) {
          await client.query('rollback')
          return null
        }

        const transition = getOrderTransition(order.status, status)

        if (order.status === 'pending' && status === 'confirmed') {
          const pedalResult = await client.query<{
            is_active: boolean
          }>(
            `select is_active
             from pedals
             where id = $1
             for update`,
            [order.pedal_id]
          )
          const pedal = pedalResult.rows[0]

          if (!pedal?.is_active) {
            throw new OrderDomainError(
              'INSUFFICIENT_AVAILABILITY',
              'No inventory remains for this rental period'
            )
          }

          const unitResult = await client.query<{ id: string }>(
            `select pu.id::text as id
             from pedal_units pu
             where pu.pedal_id = $1
               and pu.status = 'available'
               and not exists (
                 select 1
                 from order_item_allocations existing_allocation
                 join order_items allocated_item
                   on allocated_item.id = existing_allocation.order_item_id
                 join orders allocated_order
                   on allocated_order.id = allocated_item.order_id
                 where existing_allocation.pedal_unit_id = pu.id
                   and allocated_order.status = any($2::text[])
                   and daterange(
                     allocated_order.rental_start_date,
                     allocated_order.rental_end_date,
                     '[]'
                   ) && daterange($3::date, $4::date, '[]')
               )
             order by pu.id
             limit 1
             for update of pu`,
            [
              order.pedal_id,
              ['confirmed', 'packing', 'shipped', 'delivered'],
              order.rental_start_date,
              order.rental_end_date,
            ]
          )
          const unit = unitResult.rows[0]

          if (!unit) {
            throw new OrderDomainError(
              'INSUFFICIENT_AVAILABILITY',
              'No inventory remains for this rental period'
            )
          }

          await client.query(
            `insert into order_item_allocations (
               order_item_id, pedal_unit_id, allocated_by_user_id
             ) values ($1, $2, $3)`,
            [order.order_item_id, unit.id, adminUserId]
          )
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
          [
            orderId,
            transition.eventType,
            transition.eventTitle,
            adminUserId,
          ]
        )
        const transitioned = await queryOrders(client, 'o.id = $1', [orderId], true)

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
