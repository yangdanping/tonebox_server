import { describe, expect, it } from 'vitest'

import { OrderDomainError } from './orders.errors.js'
import { getOrderTransition } from './orders.workflow.js'

describe('order fulfillment workflow', () => {
  it.each([
    ['pending', 'confirmed', 'order_confirmed'],
    ['pending', 'cancelled', 'order_cancelled'],
    ['confirmed', 'packing', 'order_packing'],
    ['packing', 'shipped', 'order_shipped'],
    ['shipped', 'delivered', 'order_delivered'],
    ['delivered', 'returned', 'order_returned'],
  ] as const)('allows %s -> %s', (current, target, eventType) => {
    expect(getOrderTransition(current, target)).toMatchObject({ eventType })
  })

  it.each([
    ['pending', 'shipped'],
    ['confirmed', 'confirmed'],
    ['packing', 'confirmed'],
    ['returned', 'packing'],
    ['cancelled', 'confirmed'],
  ] as const)('rejects %s -> %s', (current, target) => {
    expect(() => getOrderTransition(current, target)).toThrow(
      new OrderDomainError(
        'INVALID_ORDER_TRANSITION',
        `Cannot transition order from ${current} to ${target}`
      )
    )
  })
})
