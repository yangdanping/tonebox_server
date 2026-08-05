import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { pool } from '../../db/pool.js'
import { OrderDomainError } from './orders.errors.js'
import { createPostgresOrdersRepository } from './orders.repo.js'

const describeIntegration = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip
const testPhone = 'integration-20260805'
const unavailableSlug = 'integration-unavailable-20260805'

describeIntegration('PostgreSQL customer orders repository', () => {
  const repository = createPostgresOrdersRepository(pool)
  let customerId: string
  let pedalId: string
  let unavailablePedalId: string

  beforeAll(async () => {
    const customer = await pool.query<{ id: string }>(
      "select id::text as id from users where username = 'neo'"
    )
    const pedal = await pool.query<{ id: string }>(
      "select id::text as id from pedals where slug = 'earthquaker-dispatch-master'"
    )
    const type = await pool.query<{ id: string }>('select id::text as id from pedal_types order by id limit 1')

    customerId = customer.rows[0]?.id ?? ''
    pedalId = pedal.rows[0]?.id ?? ''

    if (!customerId || !pedalId || !type.rows[0]?.id) {
      throw new Error('Expected seeded customer, pedal, and pedal type')
    }

    await pool.query('delete from orders where shipping_phone = $1', [testPhone])
    await pool.query('delete from pedals where slug = $1', [unavailableSlug])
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
  })

  afterAll(async () => {
    await pool.query('delete from orders where shipping_phone = $1', [testPhone])
    await pool.query('delete from pedals where slug = $1', [unavailableSlug])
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
})
