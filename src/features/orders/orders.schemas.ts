import { z } from 'zod'

import { isIsoDate } from './orders.calculations.js'

const POSTGRES_BIGINT_MAX = 9_223_372_036_854_775_807n

const postgresBigintIdSchema = z.string().refine(
  (value) => {
    if (value.length > 19 || !/^[1-9]\d*$/.test(value)) {
      return false
    }

    return BigInt(value) <= POSTGRES_BIGINT_MAX
  },
  { message: 'must be a positive PostgreSQL bigint' }
)

const isoDateSchema = z.string().refine(isIsoDate, {
  message: 'must be a valid YYYY-MM-DD date',
})

export const createOrderSchema = z.object({
  pedalId: postgresBigintIdSchema,
  rentalStartDate: isoDateSchema,
  rentalEndDate: isoDateSchema,
  shippingName: z.string().trim().min(1).max(80),
  shippingPhone: z.string().trim().min(6).max(30),
  shippingAddress: z.string().trim().min(5).max(300),
})

export const orderIdParamSchema = z.object({
  id: postgresBigintIdSchema,
})

export const adminOrdersQuerySchema = z.object({
  status: z
    .enum([
      'pending',
      'confirmed',
      'packing',
      'shipped',
      'delivered',
      'returned',
      'cancelled',
    ])
    .default('pending'),
})

export const transitionOrderSchema = z.object({
  status: z.enum([
    'confirmed',
    'cancelled',
    'packing',
    'shipped',
    'delivered',
    'returned',
  ]),
})
