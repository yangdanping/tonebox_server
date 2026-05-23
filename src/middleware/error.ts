import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'

type ErrorBody = {
  error: {
    code: string
    message: string
    details: Record<string, unknown>
  }
}

function createErrorBody(code: string, message: string): ErrorBody {
  return {
    error: {
      code,
      message,
      details: {},
    },
  }
}

export function handleNotFound(c: Context) {
  return c.json(createErrorBody('NOT_FOUND', 'Not found'), 404)
}

export function handleError(error: Error, c: Context) {
  if (error instanceof HTTPException) {
    return error.getResponse()
  }

  console.error(error)
  return c.json(createErrorBody('INTERNAL_ERROR', 'Internal server error'), 500)
}
