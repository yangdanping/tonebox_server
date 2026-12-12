import { z } from 'zod'

import { postgresId } from '../../http/query.js'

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

export const pedalIdParamSchema = z.object({ id: postgresId })
