import { z } from 'zod'

const POSTGRES_BIGINT_MAX = 9_223_372_036_854_775_807n
const INVALID_PEDAL_ID_MESSAGE = 'id must be a positive PostgreSQL bigint'

const optionalSlug = (field: string) =>
  z
    .string()
    .trim()
    .min(1, { message: field + ' must not be empty' })
    .max(60, { message: field + ' must be at most 60 characters' })
    .optional()

export const pedalFiltersQuerySchema = z.object({
  type: optionalSlug('type'),
  toneTag: optionalSlug('toneTag'),
  q: z.string().trim().min(1, { message: 'q must not be empty' }).max(120, { message: 'q must be at most 120 characters' }).optional(),
  availableOnly: z
    .enum(['true', 'false'], { error: 'availableOnly must be true or false' })
    .transform((value) => value === 'true')
    .optional(),
})

export const pedalIdParamSchema = z.object({
  id: z.string().refine(
    (value) => {
      if (value.length > 19 || !/^[1-9]\d*$/.test(value)) {
        return false
      }

      return BigInt(value) <= POSTGRES_BIGINT_MAX
    },
    { message: INVALID_PEDAL_ID_MESSAGE }
  ),
})
