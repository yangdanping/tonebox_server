import { describe, expect, it } from 'vitest'

import {
  calculateOrderAmounts,
  calculateRentalDays,
  formatMoneyFromCents,
  getBusinessDate,
  parseMoneyToCents,
  validateRentalPeriod,
} from './orders.calculations.js'

describe('order calculations', () => {
  it.each([
    ['0.00', 0n],
    ['45.00', 4_500n],
    ['600.25', 60_025n],
  ])('parses exact database money %s', (money, cents) => {
    expect(parseMoneyToCents(money)).toBe(cents)
    expect(formatMoneyFromCents(cents)).toBe(money)
  })

  it.each(['45', '45.0', '45.000', '-1.00', '1e2', 'not-money'])(
    'rejects non-canonical money: %s',
    (money) => {
      expect(() => parseMoneyToCents(money)).toThrow('Invalid money value')
    }
  )

  it('calculates inclusive rental days without local-time drift', () => {
    expect(calculateRentalDays('2026-08-05', '2026-08-05')).toBe(1)
    expect(calculateRentalDays('2026-08-05', '2026-08-07')).toBe(3)
    expect(calculateRentalDays('2028-02-28', '2028-03-01')).toBe(3)
  })

  it.each([
    ['2026-02-30', '2026-03-01'],
    ['2026-8-05', '2026-08-06'],
    ['2026-08-06', '2026-08-05'],
  ])('rejects an invalid rental period %s to %s', (start, end) => {
    expect(() => calculateRentalDays(start, end)).toThrow('Invalid rental period')
  })

  it('uses Asia/Shanghai as the explicit business date', () => {
    expect(getBusinessDate(new Date('2026-08-04T15:59:59.000Z'))).toBe('2026-08-04')
    expect(getBusinessDate(new Date('2026-08-04T16:00:00.000Z'))).toBe('2026-08-05')
  })

  it('rejects rental starts before the injected business date', () => {
    expect(() =>
      validateRentalPeriod('2026-08-04', '2026-08-05', '2026-08-05')
    ).toThrow('Rental start date cannot be in the past')
  })

  it('rejects totals outside numeric(10,2) before inserting an order', () => {
    expect(calculateOrderAmounts('99999999.98', '0.01', 1).totalDueAmount).toBe('99999999.99')
    expect(() => calculateOrderAmounts('99999999.99', '0.01', 1)).toThrow(
      expect.objectContaining({ code: 'INVALID_ORDER' })
    )
  })

  it('calculates authoritative subtotal, deposit, and total', () => {
    expect(calculateOrderAmounts('45.00', '600.00', 3)).toEqual({
      subtotalAmount: '135.00',
      depositAmount: '600.00',
      totalDueAmount: '735.00',
    })
  })
})
