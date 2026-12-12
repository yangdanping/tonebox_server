import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'

import { ApiResponse } from './api-response.js'

export const postgresId = z
  .string()
  .refine((value) => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n, {
    message: 'id must be a positive PostgreSQL bigint',
  })

export const pageQuery = z
  .object({
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/)
      .transform(Number)
      .pipe(z.number().max(100))
      .optional(),
    offset: z
      .string()
      .regex(/^(0|[1-9]\d{0,9})$/)
      .transform(Number)
      .pipe(z.int32())
      .optional(),
  })
  .refine((query) => query.offset === undefined || query.limit !== undefined, {
    path: ['limit'],
    message: 'limit is required with offset',
  })

export function validateQuery<T extends z.ZodType>(schema: T, paramErrors: Record<string, string> = {}) {
  return zValidator('query', schema, (result, c) => {
    if (!result.success) {
      const issue = result.error.issues[0]
      const field = String(issue?.path[0] ?? 'query')
      if (Object.hasOwn(paramErrors, field)) {
        return c.json(ApiResponse.error('INVALID_PARAM', paramErrors[field], { field }), 400)
      }
      return c.json(
        ApiResponse.error('INVALID_QUERY', issue?.message ?? 'Invalid query', { field }),
        400
      )
    }
  })
}

export type Page = { limit: number; offset: number }

export function readPage({ limit, offset = 0 }: z.infer<typeof pageQuery>): Page | undefined {
  return limit === undefined ? undefined : { limit, offset }
}

// Ask for one extra record so we can report the next page without a count query.
export function pageBounds(page?: Page) {
  return page ? [page.limit + 1, page.offset] : [null, 0]
}

export function listResponse<T>(rows: T[], page?: Page) {
  if (!page) return ApiResponse.success(rows)
  const { limit, offset } = page
  return {
    data: rows.slice(0, limit),
    pagination: { limit, offset, nextOffset: rows.length > limit ? offset + limit : null },
  }
}
