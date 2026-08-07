import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { pool } from '../../db/pool.js'
import { OrderDomainError } from './orders.errors.js'
import { createPostgresOrdersRepository } from './orders.repo.js'

const describeIntegration = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip
const testPhone = 'integration-20260805'
const unavailableSlug = 'integration-unavailable-20260805'
const availabilitySlug = 'integration-availability-20260805'
const availabilityPhonePrefix = 'integration-availability-20260805'

describeIntegration('PostgreSQL customer orders repository', () => {
  const repository = createPostgresOrdersRepository(pool)
  let adminId: string
  let customerId: string
  let availabilityPedalId: string
  let pedalId: string
  let unavailablePedalId: string

  beforeAll(async () => {
    const customer = await pool.query<{ id: string }>(
      "select id::text as id from users where username = 'neo'"
    )
    const admin = await pool.query<{ id: string }>(
      "select id::text as id from users where username = 'ydp'"
    )
    const pedal = await pool.query<{ id: string }>(
      "select id::text as id from pedals where slug = 'earthquaker-dispatch-master'"
    )
    const type = await pool.query<{ id: string }>('select id::text as id from pedal_types order by id limit 1')

    customerId = customer.rows[0]?.id ?? ''
    adminId = admin.rows[0]?.id ?? ''
    pedalId = pedal.rows[0]?.id ?? ''

    if (!adminId || !customerId || !pedalId || !type.rows[0]?.id) {
      throw new Error('Expected seeded admin, customer, pedal, and pedal type')
    }

    await pool.query('delete from orders where shipping_phone = $1', [testPhone])
    await pool.query('delete from orders where shipping_phone like $1', [
      `${availabilityPhonePrefix}%`,
    ])
    await pool.query('delete from pedals where slug = any($1::text[])', [
      [unavailableSlug, availabilitySlug],
    ])
    const unavailable = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, stock_count, asset_source, audio_preset,
         visual_config, is_active
       ) values ($1, 'Integration', 'Unavailable', $2, '', 10, 100, 0,
         'pending', '{}', '{}', true)
       returning id::text as id`,
      [type.rows[0].id, unavailableSlug]
    )
    unavailablePedalId = unavailable.rows[0]?.id ?? ''
    const availability = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, stock_count, asset_source, audio_preset,
         visual_config, is_active
       ) values ($1, 'Integration', 'One Available', $2, '', 20, 200, 1,
         'pending', '{}', '{}', true)
       returning id::text as id`,
      [type.rows[0].id, availabilitySlug]
    )
    availabilityPedalId = availability.rows[0]?.id ?? ''
  })

  afterAll(async () => {
    await pool.query('delete from orders where shipping_phone = $1', [testPhone])
    await pool.query('delete from orders where shipping_phone like $1', [
      `${availabilityPhonePrefix}%`,
    ])
    await pool.query('delete from pedals where slug = any($1::text[])', [
      [unavailableSlug, availabilitySlug],
    ])
    await pool.end()
  })

  it('creates an order, item, and event atomically with price snapshots', async () => {
    const order = await repository.createOrder(
      customerId,
      {
        pedalId,
        rentalStartDate: '2099-01-10',
        rentalEndDate: '2099-01-12',
        shippingName: 'Integration Neo',
        shippingPhone: testPhone,
        shippingAddress: 'Shanghai integration test address',
      },
      '2026-08-05'
    )

    expect(order).toMatchObject({
      userId: customerId,
      status: 'pending',
      rentalDays: 3,
      subtotalAmount: '135.00',
      depositAmount: '600.00',
      totalDueAmount: '735.00',
      item: {
        pedalId,
        brand: 'EarthQuaker Devices',
        model: 'Dispatch Master',
        dailyRate: '45.00',
        quantity: 1,
      },
      events: [expect.objectContaining({ type: 'order_created' })],
    })

    const counts = await pool.query<{
      item_count: string
      event_count: string
    }>(
      `select
         (select count(*) from order_items where order_id = $1)::text as item_count,
         (select count(*) from order_events where order_id = $1)::text as event_count`,
      [order.id]
    )
    expect(counts.rows[0]).toEqual({ item_count: '1', event_count: '1' })
  })

  it('lists and scopes order detail to the owning customer', async () => {
    const orders = await repository.listCustomerOrders(customerId)
    const created = orders.find((order) => order.shippingPhone === testPhone)

    expect(created).toBeDefined()
    await expect(repository.getOrderById(created?.id ?? '', customerId)).resolves.toMatchObject({
      id: created?.id,
    })
    await expect(repository.getOrderById(created?.id ?? '', '999999999')).resolves.toBeNull()
  })

  it('rejects an inactive or zero-stock pedal without partial order rows', async () => {
    const before = await pool.query<{ count: string }>(
      'select count(*)::text as count from orders where shipping_phone = $1',
      [testPhone + '-unavailable']
    )

    await expect(
      repository.createOrder(
        customerId,
        {
          pedalId: unavailablePedalId,
          rentalStartDate: '2099-02-10',
          rentalEndDate: '2099-02-12',
          shippingName: 'Integration Neo',
          shippingPhone: testPhone + '-unavailable',
          shippingAddress: 'Shanghai integration test address',
        },
        '2026-08-05'
      )
    ).rejects.toEqual(
      new OrderDomainError('PEDAL_UNAVAILABLE', 'Pedal is not available')
    )

    const after = await pool.query<{ count: string }>(
      'select count(*)::text as count from orders where shipping_phone = $1',
      [testPhone + '-unavailable']
    )
    expect(after.rows[0]).toEqual(before.rows[0])
  })

  it('serializes overlapping confirmations so stock one cannot be double-booked', async () => {
    const createAvailabilityOrder = (suffix: string) =>
      repository.createOrder(
        customerId,
        {
          pedalId: availabilityPedalId,
          rentalStartDate: '2099-03-10',
          rentalEndDate: '2099-03-12',
          shippingName: `Availability ${suffix}`,
          shippingPhone: `${availabilityPhonePrefix}-${suffix}`,
          shippingAddress: 'Shanghai availability integration test address',
        },
        '2026-08-05'
      )
    const [first, second] = await Promise.all([
      createAvailabilityOrder('one'),
      createAvailabilityOrder('two'),
    ])

    const decisions = await Promise.allSettled([
      repository.transitionOrderStatus(first.id, 'confirmed', adminId),
      repository.transitionOrderStatus(second.id, 'confirmed', adminId),
    ])

    expect(decisions.filter((decision) => decision.status === 'fulfilled')).toHaveLength(1)
    const rejected = decisions.find((decision) => decision.status === 'rejected')
    expect(rejected).toMatchObject({
      reason: new OrderDomainError(
        'INSUFFICIENT_AVAILABILITY',
        'No inventory remains for this rental period'
      ),
    })

    const stored = await pool.query<{ id: string; status: string }>(
      `select id::text as id, status
       from orders
       where id = any($1::bigint[])
       order by id`,
      [[first.id, second.id]]
    )
    expect(stored.rows.filter((row) => row.status === 'confirmed')).toHaveLength(1)
    expect(stored.rows.filter((row) => row.status === 'pending')).toHaveLength(1)

    const confirmationEvents = await pool.query<{ count: string }>(
      `select count(*)::text as count
       from order_events
       where order_id = any($1::bigint[])
         and event_type = 'order_confirmed'`,
      [[first.id, second.id]]
    )
    expect(confirmationEvents.rows[0]?.count).toBe('1')

    const pendingQueue = await repository.listAdminOrders('pending')
    const pending = pendingQueue.find(
      (order) => order.id === first.id || order.id === second.id
    )
    expect(pending).toBeDefined()

    const cancelled = await repository.transitionOrderStatus(
      pending?.id ?? '',
      'cancelled',
      adminId
    )
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      events: expect.arrayContaining([
        expect.objectContaining({ type: 'order_cancelled' }),
      ]),
    })
  })

  it('advances a real order through the complete fulfillment lifecycle', async () => {
    const created = await repository.createOrder(
      customerId,
      {
        pedalId: availabilityPedalId,
        rentalStartDate: '2099-04-10',
        rentalEndDate: '2099-04-12',
        shippingName: 'Lifecycle Customer',
        shippingPhone: `${availabilityPhonePrefix}-lifecycle`,
        shippingAddress: 'Shanghai lifecycle integration address',
      },
      '2026-08-07'
    )
    const targets = [
      'confirmed',
      'packing',
      'shipped',
      'delivered',
      'returned',
    ] as const
    let current = created

    for (const target of targets) {
      const transitioned = await repository.transitionOrderStatus(
        current.id,
        target,
        adminId
      )

      expect(transitioned).not.toBeNull()
      current = transitioned ?? current
      expect(current.status).toBe(target)
    }

    expect(current.events.map((event) => event.type)).toEqual([
      'order_created',
      'order_confirmed',
      'order_packing',
      'order_shipped',
      'order_delivered',
      'order_returned',
    ])

    const eventActors = await pool.query<{
      created_by_user_id: string
      event_type: string
    }>(
      `select created_by_user_id::text, event_type
       from order_events
       where order_id = $1
         and event_type <> 'order_created'
       order by id`,
      [created.id]
    )
    expect(eventActors.rows).toHaveLength(5)
    expect(
      eventActors.rows.every((event) => event.created_by_user_id === adminId)
    ).toBe(true)
  })

  it('rolls back a skipped transition without adding an event', async () => {
    const created = await repository.createOrder(
      customerId,
      {
        pedalId: availabilityPedalId,
        rentalStartDate: '2099-05-10',
        rentalEndDate: '2099-05-12',
        shippingName: 'Invalid Lifecycle Customer',
        shippingPhone: `${availabilityPhonePrefix}-invalid-lifecycle`,
        shippingAddress: 'Shanghai invalid lifecycle integration address',
      },
      '2026-08-07'
    )

    await expect(
      repository.transitionOrderStatus(created.id, 'shipped', adminId)
    ).rejects.toEqual(
      new OrderDomainError(
        'INVALID_ORDER_TRANSITION',
        'Cannot transition order from pending to shipped'
      )
    )

    const stored = await pool.query<{
      event_count: string
      status: string
    }>(
      `select
         o.status,
         (select count(*) from order_events where order_id = o.id)::text as event_count
       from orders o
       where o.id = $1`,
      [created.id]
    )
    expect(stored.rows[0]).toEqual({ status: 'pending', event_count: '1' })
  })
})
