import { z } from 'zod'

import { pageQuery, postgresId } from '../../http/query.js'
import { isIsoDate } from './orders.calculations.js'

const isoDateSchema = z.string().refine(isIsoDate, {
  message: 'must be a valid YYYY-MM-DD date',
})

export const rentalDates = z.object({
  rentalStartDate: isoDateSchema,
  rentalEndDate: isoDateSchema,
})

export const createOrderSchema = rentalDates.extend({
  pedalId: postgresId,
  shippingName: z.string().trim().min(1).max(80),
  shippingPhone: z.string().trim().min(6).max(30),
  shippingAddress: z.string().trim().min(5).max(300),
})

export const orderIdParamSchema = z.object({
  id: postgresId,
})

export const orderStatus = z.enum([
  'pending',
  'confirmed',
  'packing',
  'shipped',
  'delivered',
  'returned',
  'cancelled',
])

export const adminOrdersQuerySchema = pageQuery.safeExtend({
  status: orderStatus.default('pending'),
})

export const transitionOrderSchema = z.object({
  status: orderStatus.exclude(['pending']),
})
