import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { pool } from '../../db/pool.js'
import { createPostgresPedalsRepository } from '../pedals/pedals.repo.js'
import { OrderDomainError } from './orders.errors.js'
import { createPostgresOrdersRepository } from './orders.repo.js'

const describeIntegration = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip
const testPhone = 'CODEX_UNIT_ORDER_ATOMIC_20260808'
const unavailableSlug = 'codex-unit-unavailable-20260808'
const availabilitySlug = 'codex-unit-availability-20260808'
const availabilityAssetTag = 'CODEX_UNIT_AVAILABLE_001_20260808'
const availabilitySerialNumber = 'CODEX-SERIAL-AVAILABLE-001-20260808'
const availabilityPhonePrefix = 'CODEX_UNIT_ORDER_20260808'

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
    await pool.query('delete from orders where starts_with(shipping_phone, $1)', [
      availabilityPhonePrefix,
    ])
    await pool.query('delete from pedals where slug = any($1::text[])', [
      [unavailableSlug, availabilitySlug],
    ])
    const unavailable = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, asset_source, audio_preset,
         visual_config, is_active
       ) values ($1, 'CODEX Unit', 'Unavailable 20260808', $2, '', 10, 100,
         'pending', '{}', '{}', true)
       returning id::text as id`,
      [type.rows[0].id, unavailableSlug]
    )
    unavailablePedalId = unavailable.rows[0]?.id ?? ''
    const availability = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, asset_source, audio_preset,
         visual_config, is_active
       ) values ($1, 'CODEX Unit', 'One Available 20260808', $2, '', 20, 200,
         'pending', '{}', '{}', true)
       returning id::text as id`,
      [type.rows[0].id, availabilitySlug]
    )
    availabilityPedalId = availability.rows[0]?.id ?? ''
    await pool.query(
      `insert into pedal_units (
         pedal_id, asset_tag, serial_number, status
       ) values ($1, $2, $3, 'available')`,
      [availabilityPedalId, availabilityAssetTag, availabilitySerialNumber]
    )
  })

  afterAll(async () => {
    await pool.query('delete from orders where shipping_phone = $1', [testPhone])
    await pool.query('delete from orders where starts_with(shipping_phone, $1)', [
      availabilityPhonePrefix,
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
    const created = await repository.createOrder(
      customerId,
      {
        pedalId,
        rentalStartDate: '2099-01-10',
        rentalEndDate: '2099-01-12',
        shippingName: 'Test',
        shippingAddress: 'Test address',
        shippingPhone: testPhone,
      },
      '2099-01-01'
    )
    const [summary] = await repository.listCustomerOrders(customerId, { limit: 1, offset: 0 })
    expect(summary).toEqual({
      id: created.id,
      status: 'pending',
      rentalDays: 3,
      totalDueAmount: '735.00',
      rentalStartDate: '2099-01-10',
      rentalEndDate: '2099-01-12',
      item: { pedalId, brand: 'EarthQuaker Devices', model: 'Dispatch Master' },
    })
    const [admin] = await repository.listAdminOrders('pending', { limit: 1, offset: 0 })
    expect(admin).toMatchObject({ id: created.id, shippingPhone: testPhone, allocatedUnit: null })
    expect(admin).not.toHaveProperty('events')
    expect(await repository.listCustomerOrders(customerId, { limit: 1, offset: 1 })).not.toContainEqual(
      summary
    )
    expect(await repository.listAdminOrders('pending', { limit: 1, offset: 1 })).not.toContainEqual(
      admin
    )
    expect(await repository.listCustomerOrders('999999999')).toEqual([])
    await expect(
      repository.getOrderById(created.id, {
        kind: 'customer',
        userId: customerId,
      })
    ).resolves.toMatchObject({ id: created.id })
    await expect(
      repository.getOrderById(created.id, {
        kind: 'customer',
        userId: '999999999',
      })
    ).resolves.toBeNull()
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

  it('records the selected physical unit and allocation actor on confirmation', async () => {
    const created = await repository.createOrder(
      customerId,
      {
        pedalId: availabilityPedalId,
        rentalStartDate: '2099-02-20',
        rentalEndDate: '2099-02-22',
        shippingName: 'CODEX Unit Allocation Actor',
        shippingPhone: `${availabilityPhonePrefix}-actor`,
        shippingAddress: 'CODEX Unit allocation actor address',
      },
      '2026-08-08'
    )
    const confirmed = await repository.transitionOrderStatus(
      created.id,
      'confirmed',
      adminId
    )

    expect(confirmed).toMatchObject({
      status: 'confirmed',
      allocatedUnit: {
        assetTag: availabilityAssetTag,
        serialNumber: availabilitySerialNumber,
      },
    })

    const allocation = await pool.query<{
      allocated_by_user_id: string
      asset_tag: string
    }>(
      `select
         oia.allocated_by_user_id::text,
         pu.asset_tag
       from order_item_allocations oia
       join order_items oi on oi.id = oia.order_item_id
       join pedal_units pu on pu.id = oia.pedal_unit_id
       where oi.order_id = $1`,
      [created.id]
    )

    expect(allocation.rows).toEqual([
      {
        allocated_by_user_id: adminId,
        asset_tag: availabilityAssetTag,
      },
    ])

    const customerDetail = await repository.getOrderById(created.id, {
      kind: 'customer',
      userId: customerId,
    })
    const adminDetail = await repository.getOrderById(created.id, {
      kind: 'admin',
    })

    expect(customerDetail).not.toHaveProperty('allocatedUnit')
    expect(adminDetail).toMatchObject({
      allocatedUnit: { assetTag: availabilityAssetTag },
    })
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

    const allocations = await pool.query<{
      asset_tag: string
      order_id: string
    }>(
      `select oi.order_id::text, pu.asset_tag
       from order_item_allocations oia
       join order_items oi on oi.id = oia.order_item_id
       join pedal_units pu on pu.id = oia.pedal_unit_id
       where oi.order_id = any($1::bigint[])`,
      [[first.id, second.id]]
    )
    expect(allocations.rows).toEqual([
      expect.objectContaining({ asset_tag: availabilityAssetTag }),
    ])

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

  it('reuses one physical unit for non-overlapping confirmed orders', async () => {
    const createNonOverlappingOrder = (
      suffix: string,
      rentalStartDate: string,
      rentalEndDate: string
    ) =>
      repository.createOrder(
        customerId,
        {
          pedalId: availabilityPedalId,
          rentalStartDate,
          rentalEndDate,
          shippingName: `CODEX Unit Reuse ${suffix}`,
          shippingPhone: `${availabilityPhonePrefix}-reuse-${suffix}`,
          shippingAddress: 'CODEX Unit reuse integration address',
        },
        '2026-08-08'
      )
    const first = await createNonOverlappingOrder(
      'one',
      '2099-07-10',
      '2099-07-12'
    )
    const second = await createNonOverlappingOrder(
      'two',
      '2099-07-13',
      '2099-07-15'
    )

    await repository.transitionOrderStatus(first.id, 'confirmed', adminId)
    await repository.transitionOrderStatus(second.id, 'confirmed', adminId)

    const allocations = await pool.query<{ pedal_unit_id: string }>(
      `select oia.pedal_unit_id::text
       from order_item_allocations oia
       join order_items oi on oi.id = oia.order_item_id
       where oi.order_id = any($1::bigint[])
       order by oi.order_id`,
      [[first.id, second.id]]
    )

    expect(allocations.rows).toHaveLength(2)
    expect(new Set(allocations.rows.map((row) => row.pedal_unit_id)).size).toBe(1)
  })

  it('treats touching endpoints as overlapping through every active state, then reuses after return', async () => {
    const createEndpointOrder = (
      suffix: string,
      rentalStartDate: string,
      rentalEndDate: string
    ) =>
      repository.createOrder(
        customerId,
        {
          pedalId: availabilityPedalId,
          rentalStartDate,
          rentalEndDate,
          shippingName: `CODEX Unit Endpoint ${suffix}`,
          shippingPhone: `${availabilityPhonePrefix}-endpoint-${suffix}`,
          shippingAddress: 'CODEX Unit endpoint integration address',
        },
        '2026-08-08'
      )
    const first = await createEndpointOrder('one', '2099-08-10', '2099-08-12')
    const second = await createEndpointOrder('two', '2099-08-12', '2099-08-14')

    const catalog = createPostgresPedalsRepository(pool)
    const count = () => catalog.getAvailableCount(availabilityPedalId, '2099-08-12', '2099-08-14')
    expect(await count()).toBe(1)
    await repository.transitionOrderStatus(first.id, 'confirmed', adminId)
    expect(await catalog.getAvailableCount(availabilityPedalId, '2099-08-13', '2099-08-14')).toBe(1)
    expect((await catalog.getPedalById(availabilityPedalId))?.stockCount).toBe(1)

    for (const target of ['packing', 'shipped', 'delivered'] as const) {
      expect(await count()).toBe(0)
      await expect(repository.transitionOrderStatus(second.id, 'confirmed', adminId)).rejects.toEqual(
        new OrderDomainError('INSUFFICIENT_AVAILABILITY', 'No inventory remains for this rental period')
      )
      await repository.transitionOrderStatus(first.id, target, adminId)
    }

    await expect(
      repository.transitionOrderStatus(second.id, 'confirmed', adminId)
    ).rejects.toEqual(
      new OrderDomainError(
        'INSUFFICIENT_AVAILABILITY',
        'No inventory remains for this rental period'
      )
    )
    expect(await count()).toBe(0)
    await repository.transitionOrderStatus(first.id, 'returned', adminId)
    expect(await count()).toBe(1)

    await expect(
      repository.transitionOrderStatus(second.id, 'confirmed', adminId)
    ).resolves.toMatchObject({ status: 'confirmed' })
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
      allocation_count: string
      event_count: string
      status: string
    }>(
      `select
         o.status,
         (select count(*) from order_events where order_id = o.id)::text as event_count,
         (
           select count(*)
           from order_item_allocations oia
           join order_items oi on oi.id = oia.order_item_id
           where oi.order_id = o.id
         )::text as allocation_count
       from orders o
       where o.id = $1`,
      [created.id]
    )
    expect(stored.rows[0]).toEqual({
      status: 'pending',
      event_count: '1',
      allocation_count: '0',
    })
  })

  it('rolls back confirmation when the only unit becomes unavailable', async () => {
    const created = await repository.createOrder(
      customerId,
      {
        pedalId: availabilityPedalId,
        rentalStartDate: '2099-06-10',
        rentalEndDate: '2099-06-12',
        shippingName: 'CODEX Unit Maintenance Conflict',
        shippingPhone: `${availabilityPhonePrefix}-maintenance`,
        shippingAddress: 'CODEX Unit maintenance conflict address',
      },
      '2026-08-08'
    )

    await pool.query(
      `update pedal_units
       set status = 'maintenance'
       where asset_tag = $1`,
      [availabilityAssetTag]
    )

    try {
      await expect(
        repository.transitionOrderStatus(created.id, 'confirmed', adminId)
      ).rejects.toEqual(
        new OrderDomainError(
          'INSUFFICIENT_AVAILABILITY',
          'No inventory remains for this rental period'
        )
      )

      const stored = await pool.query<{
        allocation_count: string
        event_count: string
        status: string
      }>(
        `select
           o.status,
           (select count(*) from order_events where order_id = o.id)::text as event_count,
           (
             select count(*)
             from order_item_allocations oia
             join order_items oi on oi.id = oia.order_item_id
             where oi.order_id = o.id
           )::text as allocation_count
         from orders o
         where o.id = $1`,
        [created.id]
      )

      expect(stored.rows[0]).toEqual({
        status: 'pending',
        event_count: '1',
        allocation_count: '0',
      })
    } finally {
      await pool.query(
        `update pedal_units
         set status = 'available'
         where asset_tag = $1`,
        [availabilityAssetTag]
      )
    }
  })
})
