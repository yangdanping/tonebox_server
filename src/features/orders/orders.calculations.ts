import { OrderDomainError } from './orders.errors.js'

// Monetary columns are numeric(10, 2).
const MAX_AMOUNT_CENTS = 9_999_999_999n
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000
const CANONICAL_MONEY = /^\d+\.\d{2}$/

function readUtcDay(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null
  }

  const parsed = new Date(`${date}T00:00:00.000Z`)

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return null
  }

  return parsed.getTime()
}

export function isIsoDate(date: string) {
  return readUtcDay(date) !== null
}

export function parseMoneyToCents(money: string) {
  if (!CANONICAL_MONEY.test(money)) {
    throw new Error(`Invalid money value: ${money}`)
  }

  const [whole, fraction] = money.split('.') as [string, string]

  return BigInt(whole) * 100n + BigInt(fraction)
}

export function formatMoneyFromCents(cents: bigint) {
  if (cents < 0n) {
    throw new Error(`Invalid money cents: ${cents}`)
  }

  const whole = cents / 100n
  const fraction = String(cents % 100n).padStart(2, '0')

  return `${whole}.${fraction}`
}

export function calculateRentalDays(startDate: string, endDate: string) {
  const start = readUtcDay(startDate)
  const end = readUtcDay(endDate)

  if (start === null || end === null || end < start) {
    throw new Error('Invalid rental period')
  }

  return Math.floor((end - start) / MILLISECONDS_PER_DAY) + 1
}

export function validateRentalPeriod(startDate: string, endDate: string, today: string) {
  const rentalDays = calculateRentalDays(startDate, endDate)

  if (!isIsoDate(today)) {
    throw new Error('Invalid business date')
  }

  if (startDate < today) {
    throw new Error('Rental start date cannot be in the past')
  }

  return rentalDays
}

export function getBusinessDate(now: Date, timeZone = 'Asia/Shanghai') {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).formatToParts(now)
  const values = new Map(parts.map((part) => [part.type, part.value]))

  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`
}

export function calculateOrderAmounts(dailyRate: string, depositAmount: string, rentalDays: number) {
  if (!Number.isSafeInteger(rentalDays) || rentalDays <= 0) {
    throw new Error('Invalid rental days')
  }

  const depositCents = parseMoneyToCents(depositAmount)
  const subtotalCents = parseMoneyToCents(dailyRate) * BigInt(rentalDays)
  const totalCents = subtotalCents + depositCents
  if (totalCents > MAX_AMOUNT_CENTS) {
    throw new OrderDomainError('INVALID_ORDER', 'Order total exceeds the supported amount')
  }

  return {
    subtotalAmount: formatMoneyFromCents(subtotalCents),
    depositAmount: formatMoneyFromCents(depositCents),
    totalDueAmount: formatMoneyFromCents(totalCents),
  }
}
