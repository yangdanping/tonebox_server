import bcrypt from 'bcryptjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../../app.js'
import { hashSessionToken } from './auth.session.js'
import type { AuthRepository } from './auth.repo.js'
import type { AuthUser } from './auth.types.js'

const now = new Date('2026-08-05T05:00:00.000Z')
const safeUser: AuthUser = {
  id: '2',
  username: 'neo',
  role: 'customer',
  displayName: 'Neo',
}
const safeAdmin: AuthUser = {
  id: '1',
  username: 'ydp',
  role: 'admin',
  displayName: 'YDP',
}

function jsonRequest(body: unknown) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function createRepository(overrides: Partial<AuthRepository> = {}): AuthRepository {
  return {
    findLoginUser: vi.fn().mockResolvedValue({
      ...safeUser,
      passwordHash: bcrypt.hashSync('correct-password', 4),
    }),
    createSession: vi.fn().mockResolvedValue(undefined),
    findUserBySessionHash: vi.fn().mockResolvedValue(safeUser),
    deleteSession: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe('auth routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('logs in with a safe user response and stores only the token hash', async () => {
    const repository = createRepository()
    const app = createApp({ authRepository: repository, now: () => now })

    const res = await app.request(
      '/auth/login',
      jsonRequest({ username: ' neo ', password: 'correct-password' })
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ data: safeUser })
    const setCookie = res.headers.get('set-cookie') ?? ''
    const rawToken = /tonebox_session=([^;]+)/.exec(setCookie)?.[1]

    expect(rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).not.toContain('Secure')
    expect(repository.findLoginUser).toHaveBeenCalledWith('neo')
    expect(repository.createSession).toHaveBeenCalledWith(
      safeUser.id,
      hashSessionToken(rawToken ?? ''),
      new Date('2026-08-12T05:00:00.000Z')
    )
    expect(repository.createSession).not.toHaveBeenCalledWith(
      safeUser.id,
      rawToken,
      expect.any(Date)
    )
  })

  it.each([
    ['unknown user', null, 'correct-password'],
    [
      'wrong password',
      {
        ...safeUser,
        passwordHash: bcrypt.hashSync('correct-password', 4),
      },
      'incorrect-password',
    ],
  ])('returns the same credential error for %s', async (_case, loginUser, password) => {
    const repository = createRepository({
      findLoginUser: vi.fn().mockResolvedValue(loginUser),
    })
    const app = createApp({ authRepository: repository, now: () => now })

    const res = await app.request(
      '/auth/login',
      jsonRequest({ username: 'neo', password })
    )

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password',
        details: {},
      },
    })
    expect(repository.createSession).not.toHaveBeenCalled()
  })

  it.each([
    ['customer', 'neo', safeUser],
    ['admin', 'ydp', safeAdmin],
  ] as const)(
    'creates a normal development session for the %s role',
    async (role, username, expectedUser) => {
      const repository = createRepository({
        findLoginUser: vi.fn().mockImplementation(async (requestedUsername) => ({
          ...(requestedUsername === 'ydp' ? safeAdmin : safeUser),
          passwordHash: 'not-used-for-development-login',
        })),
      })
      const app = createApp({
        authRepository: repository,
        nodeEnv: 'development',
        now: () => now,
      })

      const res = await app.request('/auth/dev-login', jsonRequest({ role }))

      expect(res.status).toBe(200)
      await expect(res.json()).resolves.toEqual({ data: expectedUser })
      const setCookie = res.headers.get('set-cookie') ?? ''
      const rawToken = /tonebox_session=([^;]+)/.exec(setCookie)?.[1]

      expect(repository.findLoginUser).toHaveBeenCalledWith(username)
      expect(repository.createSession).toHaveBeenCalledWith(
        expectedUser.id,
        hashSessionToken(rawToken ?? ''),
        new Date('2026-08-12T05:00:00.000Z')
      )
      expect(setCookie).toContain('HttpOnly')
      expect(setCookie).toContain('SameSite=Lax')
    }
  )

  it.each([undefined, 'test', 'production'])(
    'hides development login when NODE_ENV is %s',
    async (nodeEnv) => {
      const repository = createRepository()
      const app = createApp({ authRepository: repository, nodeEnv, now: () => now })

      const res = await app.request('/auth/dev-login', jsonRequest({ role: 'customer' }))

      expect(res.status).toBe(404)
      expect(repository.findLoginUser).not.toHaveBeenCalled()
      expect(repository.createSession).not.toHaveBeenCalled()
    }
  )

  it('validates the development role without querying an account', async () => {
    const repository = createRepository()
    const app = createApp({
      authRepository: repository,
      nodeEnv: 'development',
      now: () => now,
    })

    const res = await app.request('/auth/dev-login', jsonRequest({ role: 'owner' }))

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'INVALID_DEV_LOGIN',
        message: 'Invalid development login request',
        details: { field: 'role' },
      },
    })
    expect(repository.findLoginUser).not.toHaveBeenCalled()
  })

  it('reports a missing development seed account without creating it', async () => {
    const repository = createRepository({
      findLoginUser: vi.fn().mockResolvedValue(null),
    })
    const app = createApp({
      authRepository: repository,
      nodeEnv: 'development',
      now: () => now,
    })

    const res = await app.request('/auth/dev-login', jsonRequest({ role: 'customer' }))

    expect(res.status).toBe(503)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'DEV_ACCOUNT_UNAVAILABLE',
        message: 'Development account is unavailable. Run pnpm db:seed.',
        details: {},
      },
    })
    expect(repository.createSession).not.toHaveBeenCalled()
  })

  it('rejects a development seed account whose stored role has drifted', async () => {
    const repository = createRepository({
      findLoginUser: vi.fn().mockResolvedValue({
        ...safeAdmin,
        username: 'neo',
        passwordHash: 'not-used-for-development-login',
      }),
    })
    const app = createApp({
      authRepository: repository,
      nodeEnv: 'development',
      now: () => now,
    })

    const res = await app.request('/auth/dev-login', jsonRequest({ role: 'customer' }))

    expect(res.status).toBe(503)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'DEV_ACCOUNT_UNAVAILABLE',
        message: 'Development account is unavailable. Run pnpm db:seed.',
        details: {},
      },
    })
    expect(repository.createSession).not.toHaveBeenCalled()
  })

  it('returns the current user for a valid session cookie', async () => {
    const repository = createRepository()
    const app = createApp({ authRepository: repository, now: () => now })

    const res = await app.request('/auth/me', {
      headers: { Cookie: 'tonebox_session=current-token' },
    })

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ data: safeUser })
    expect(repository.findUserBySessionHash).toHaveBeenCalledWith(
      hashSessionToken('current-token'),
      now
    )
  })

  it.each([
    ['missing cookie', undefined],
    ['expired or unknown session', 'tonebox_session=expired-token'],
  ])('rejects %s without exposing session details', async (_case, cookie) => {
    const repository = createRepository({
      findUserBySessionHash: vi.fn().mockResolvedValue(null),
    })
    const app = createApp({ authRepository: repository, now: () => now })

    const res = await app.request('/auth/me', {
      headers: cookie ? { Cookie: cookie } : undefined,
    })

    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
        details: {},
      },
    })
  })

  it('logs out idempotently and clears the cookie', async () => {
    const repository = createRepository()
    const app = createApp({ authRepository: repository, now: () => now })

    const first = await app.request('/auth/logout', {
      method: 'POST',
      headers: { Cookie: 'tonebox_session=current-token' },
    })
    const second = await app.request('/auth/logout', { method: 'POST' })

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    await expect(first.json()).resolves.toEqual({ data: { ok: true } })
    await expect(second.json()).resolves.toEqual({ data: { ok: true } })
    expect(repository.deleteSession).toHaveBeenCalledOnce()
    expect(repository.deleteSession).toHaveBeenCalledWith(
      hashSessionToken('current-token')
    )
    expect(first.headers.get('set-cookie')).toContain('tonebox_session=;')
    expect(second.headers.get('set-cookie')).toContain('tonebox_session=;')
  })
})
