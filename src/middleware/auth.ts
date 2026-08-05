import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'

import type { AuthRepository } from '../features/auth/auth.repo.js'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../features/auth/auth.session.js'
import type { AuthEnv, AuthRole } from '../features/auth/auth.types.js'
import { ApiResponse } from '../http/api-response.js'

type AuthMiddlewareOptions = {
  repository: AuthRepository
  now: () => Date
}

export function requireUser({ repository, now }: AuthMiddlewareOptions) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE_NAME)

    if (!token) {
      return c.json(ApiResponse.error('UNAUTHENTICATED', 'Authentication required'), 401)
    }

    const user = await repository.findUserBySessionHash(hashSessionToken(token), now())

    if (!user) {
      return c.json(ApiResponse.error('UNAUTHENTICATED', 'Authentication required'), 401)
    }

    c.set('authUser', user)
    await next()
  })
}

export function requireRole(role: AuthRole) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    if (c.get('authUser').role !== role) {
      return c.json(ApiResponse.error('FORBIDDEN', 'Insufficient permissions'), 403)
    }

    await next()
  })
}
