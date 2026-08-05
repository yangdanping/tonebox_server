import { describe, expect, it } from 'vitest'

import { createOrderSchema } from './orders.schemas.js'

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
