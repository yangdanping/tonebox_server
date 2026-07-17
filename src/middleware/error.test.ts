import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { describe, expect, it } from 'vitest'

import { handleError, handleNotFound } from './error.js'

describe('error middleware', () => {
  it('normalizes HTTPException as the shared JSON error shape', async () => {
    const app = new Hono()

    app.get('/protected', () => {
      throw new HTTPException(401, {
        message: 'Unauthorized',
        res: new Response(null, {
          headers: {
            'WWW-Authenticate': 'Bearer realm="tonebox"',
          },
        }),
      })
    })
    app.onError(handleError)

    const res = await app.request('/protected')

    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    expect(res.headers.get('WWW-Authenticate')).toBe('Bearer realm="tonebox"')
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'HTTP_ERROR',
        message: 'Unauthorized',
        details: {},
      },
    })
  })

  it('uses the shared JSON error shape for unknown routes', async () => {
    const app = new Hono()

    app.notFound(handleNotFound)

    const res = await app.request('/missing')

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Not found',
        details: {},
      },
    })
  })
})
