import { hc } from 'hono/client'
import { describe, expect, expectTypeOf, it } from 'vitest'

import { app, createApp, type AppType } from './app.js'

describe('app', () => {
  it('exports typed catalog routes for the Hono client', () => {
    const client = hc<AppType>('http://localhost')

    expectTypeOf(client.pedals.$get).toBeFunction()
    expectTypeOf(client.pedals[':id'].$get).toBeFunction()
  })

  it('returns health status', async () => {
    const res = await app.request('/health')

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      ok: true,
      service: 'tonebox_server',
    })
  })

  it('allows catalog requests from the configured frontend origin', async () => {
    const corsApp = createApp({ corsOrigin: 'http://localhost:5173' })

    const res = await corsApp.request('/health', {
      headers: {
        Origin: 'http://localhost:5173',
      },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
  })

  it('allows each frontend origin in a comma-separated allowlist', async () => {
    const corsApp = createApp({
      corsOrigin: 'http://localhost:5173, http://localhost:5174',
    })

    const res = await corsApp.request('/health', {
      headers: {
        Origin: 'http://localhost:5174',
      },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5174')
  })

  it('does not allow origins outside the configured allowlist', async () => {
    const corsApp = createApp({
      corsOrigin: 'http://localhost:5173, http://localhost:5174',
    })

    const res = await corsApp.request('/health', {
      headers: {
        Origin: 'https://untrusted.example',
      },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('does not use a wildcard when no browser origin is configured', async () => {
    const corsApp = createApp({ corsOrigin: '' })

    const res = await corsApp.request('/health', {
      headers: { Origin: 'http://localhost:5173' },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('handles private network preflight requests from the frontend origin', async () => {
    const corsApp = createApp({ corsOrigin: 'http://localhost:5173' })

    const res = await corsApp.request('/pedals', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Private-Network': 'true',
      },
    })

    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true')
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST')
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('PATCH')
    expect(res.headers.get('Access-Control-Allow-Private-Network')).toBe('true')
  })

  it.each(['http://localhost:5173', '*'])(
    'does not echo a mismatched origin for %s',
    async (corsOrigin) => {
      const response = await createApp({ corsOrigin }).request('/pedals', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://untrusted.example',
          'Access-Control-Request-Private-Network': 'true',
          'Access-Control-Request-Method': 'GET',
        },
      })
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
      expect(response.headers.get('Access-Control-Allow-Private-Network')).toBeNull()
    }
  )

  it.each(['/auth/me', '/orders', '/admin/pedal-units'])(
    'prevents caching private data from %s',
    async (path) => {
      const res = await createApp().request(path)
      expect(res.status).toBe(401)
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
  )
})
