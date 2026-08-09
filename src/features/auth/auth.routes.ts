import bcrypt from 'bcryptjs'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { ApiResponse } from '../../http/api-response.js'
import { requireUser } from '../../middleware/auth.js'
import type { AuthRepository } from './auth.repo.js'
import { devLoginSchema, loginSchema } from './auth.schemas.js'
import {
  createSessionToken,
  getSessionCookieOptions,
  getSessionExpiresAt,
  hashSessionToken,
  SESSION_COOKIE_NAME,
} from './auth.session.js'
import type { AuthEnv } from './auth.types.js'

type CreateAuthRoutesOptions = {
  repository: AuthRepository
  now: () => Date
  nodeEnv?: string
}

const validateLogin = zValidator('json', loginSchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'body')

    return c.json(ApiResponse.error('INVALID_LOGIN', issue?.message ?? 'Invalid login request', { field }), 400)
  }
})

const validateDevLogin = zValidator('json', devLoginSchema, (result, c) => {
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? 'body')

    return c.json(
      ApiResponse.error('INVALID_DEV_LOGIN', 'Invalid development login request', { field }),
      400
    )
  }
})

const DEV_LOGIN_USERNAME_BY_ROLE = {
  customer: 'neo',
  admin: 'ydp',
} as const

export function createAuthRoutes({ repository, now, nodeEnv }: CreateAuthRoutesOptions) {
  const routes = new Hono<AuthEnv>()
  const authenticate = requireUser({ repository, now })
  const cookieOptions = getSessionCookieOptions(nodeEnv)
  const runtimeNodeEnv = nodeEnv ?? process.env.NODE_ENV

  return routes
    .post('/auth/login', validateLogin, async (c) => {
      const credentials = c.req.valid('json')
      const loginUser = await repository.findLoginUser(credentials.username)
      const passwordMatches = loginUser
        ? await bcrypt.compare(credentials.password, loginUser.passwordHash)
        : false

      if (!loginUser || !passwordMatches) {
        return c.json(ApiResponse.error('INVALID_CREDENTIALS', 'Invalid username or password'), 401)
      }

      const token = createSessionToken()
      const issuedAt = now()
      await repository.createSession(loginUser.id, hashSessionToken(token), getSessionExpiresAt(issuedAt))
      setCookie(c, SESSION_COOKIE_NAME, token, cookieOptions)

      const { passwordHash: _passwordHash, ...safeUser } = loginUser

      return c.json(ApiResponse.success(safeUser), 200)
    })
    .post(
      '/auth/dev-login',
      async (c, next) => {
        if (runtimeNodeEnv !== 'development') {
          return c.notFound()
        }

        await next()
      },
      validateDevLogin,
      async (c) => {
        const { role } = c.req.valid('json')
        const loginUser = await repository.findLoginUser(DEV_LOGIN_USERNAME_BY_ROLE[role])

        if (!loginUser || loginUser.role !== role) {
          return c.json(
            ApiResponse.error(
              'DEV_ACCOUNT_UNAVAILABLE',
              'Development account is unavailable. Run pnpm db:seed.'
            ),
            503
          )
        }

        const token = createSessionToken()
        const issuedAt = now()
        await repository.createSession(
          loginUser.id,
          hashSessionToken(token),
          getSessionExpiresAt(issuedAt)
        )
        setCookie(c, SESSION_COOKIE_NAME, token, cookieOptions)

        const { passwordHash: _passwordHash, ...safeUser } = loginUser

        return c.json(ApiResponse.success(safeUser), 200)
      }
    )
    .get('/auth/me', authenticate, (c) => c.json(ApiResponse.success(c.get('authUser')), 200))
    .post('/auth/logout', async (c) => {
      const token = getCookie(c, SESSION_COOKIE_NAME)

      if (token) {
        await repository.deleteSession(hashSessionToken(token))
      }

      deleteCookie(c, SESSION_COOKIE_NAME, cookieOptions)

      return c.json(ApiResponse.success({ ok: true }), 200)
    })
}
