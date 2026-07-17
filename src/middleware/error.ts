import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'

import { ApiResponse } from '../http/api-response.js'

export function handleNotFound(c: Context) {
  return c.json(ApiResponse.error('NOT_FOUND', 'Not found'), 404)
}

export function handleError(error: Error, c: Context) {
  if (error instanceof HTTPException) {
    const representationHeaders = new Set(['content-encoding', 'content-length', 'content-type', 'transfer-encoding'])

    error.getResponse().headers.forEach((value, name) => {
      if (!representationHeaders.has(name.toLowerCase())) {
        c.header(name, value)
      }
    })

    return c.json(ApiResponse.error('HTTP_ERROR', error.message), error.status)
  }

  console.error(error)
  return c.json(ApiResponse.error('INTERNAL_ERROR', 'Internal server error'), 500)
}
