import { createHash, randomBytes } from 'node:crypto'

import type { CookieOptions } from 'hono/utils/cookie'

export const SESSION_COOKIE_NAME = 'tonebox_session'
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60

export function createSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function getSessionCookieOptions(nodeEnv = process.env.NODE_ENV): CookieOptions {
  return {
    httpOnly: true,
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: '/',
    sameSite: 'Lax',
    secure: nodeEnv === 'production',
  }
}

export function getSessionExpiresAt(now: Date) {
  return new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000)
}
