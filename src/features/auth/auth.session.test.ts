import { describe, expect, it } from 'vitest'

import {
  createSessionToken,
  getSessionCookieOptions,
  hashSessionToken,
  SESSION_MAX_AGE_SECONDS,
} from './auth.session.js'

describe('auth session', () => {
  it('creates independent 32-byte base64url tokens', () => {
    const first = createSessionToken()
    const second = createSessionToken()

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(second).not.toBe(first)
  })

  it('hashes session tokens to deterministic SHA-256 hex', () => {
    expect(hashSessionToken('tonebox-token')).toBe(
      '4ffe998cc98f7dd44d37a3b4f02e962efdf6d9965bec43695abe608b54e8dcad'
    )
  })

  it('uses an HttpOnly same-site cookie for local development', () => {
    expect(getSessionCookieOptions('development')).toEqual({
      httpOnly: true,
      maxAge: SESSION_MAX_AGE_SECONDS,
      path: '/',
      sameSite: 'Lax',
      secure: false,
    })
  })

  it('marks the production cookie secure', () => {
    expect(getSessionCookieOptions('production')).toMatchObject({
      secure: true,
    })
  })
})
