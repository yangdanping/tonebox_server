import { describe, expect, it } from 'vitest'

import {
  adminOrdersQuerySchema,
  createOrderSchema,
  transitionOrderSchema,
} from './orders.schemas.js'

describe('create order schema', () => {
  it('accepts and trims the bounded customer order input', () => {
    expect(
      createOrderSchema.parse({
        pedalId: '9223372036854775807',
        rentalStartDate: '2026-08-05',
        rentalEndDate: '2026-08-07',
        shippingName: ' Neo ',
        shippingPhone: ' 13800138000 ',
        shippingAddress: ' 上海市静安区测试路 1 号 ',
      })
    ).toEqual({
      pedalId: '9223372036854775807',
      rentalStartDate: '2026-08-05',
      rentalEndDate: '2026-08-07',
      shippingName: 'Neo',
      shippingPhone: '13800138000',
      shippingAddress: '上海市静安区测试路 1 号',
    })
  })

  it.each([
    { pedalId: '0' },
    { pedalId: '9223372036854775808' },
    { rentalStartDate: '2026-02-30' },
    { rentalEndDate: '2026-8-07' },
    { shippingName: ' ' },
    { shippingPhone: '12345' },
    { shippingAddress: '短' },
  ])('rejects invalid field input: %j', (override) => {
    const result = createOrderSchema.safeParse({
      pedalId: '1',
      rentalStartDate: '2026-08-05',
      rentalEndDate: '2026-08-07',
      shippingName: 'Neo',
      shippingPhone: '13800138000',
      shippingAddress: '上海市静安区测试路 1 号',
      ...override,
    })

    expect(result.success).toBe(false)
  })
})

describe('admin order schemas', () => {
  it('defaults the admin queue to pending orders', () => {
    expect(adminOrdersQuerySchema.parse({})).toEqual({ status: 'pending' })
  })

  it.each([
    ['confirmed', { status: 'confirmed' }],
    ['cancelled', { status: 'cancelled' }],
    ['packing', { status: 'packing' }],
    ['shipped', { status: 'shipped' }],
    ['delivered', { status: 'delivered' }],
    ['returned', { status: 'returned' }],
  ])('accepts the %s admin transition target', (_label, input) => {
    expect(transitionOrderSchema.parse(input)).toEqual(input)
  })

  it.each(['pending', 'unknown'])(
    'rejects unsupported direct transition: %s',
    (status) => {
      expect(transitionOrderSchema.safeParse({ status }).success).toBe(false)
    }
  )
})
