import type { PoolClient } from 'pg'
import { describe, expect, it, vi } from 'vitest'

import { assertSeedEnvironment, getSeedUserPassword, seedUser } from './seed-users.js'

describe('seed user policy', () => {
  it.each([undefined, 'test', 'staging', 'preview', 'production'])('rejects non-development seeding: %s', (nodeEnv) => {
    expect(() => assertSeedEnvironment({ NODE_ENV: nodeEnv })).toThrow('Seed is only allowed in development')
  })

  it('allows development seeding', () => {
    expect(() => assertSeedEnvironment({ NODE_ENV: 'development' })).not.toThrow()
  })

  it('requires a development seed password', () => {
    expect(() => getSeedUserPassword({})).toThrow('SEED_USER_PASSWORD is required')
    expect(() => getSeedUserPassword({ SEED_USER_PASSWORD: 'too-short' })).toThrow(
      'SEED_USER_PASSWORD must be at least 12 characters'
    )
  })

  it('returns a valid development seed password', () => {
    expect(getSeedUserPassword({ SEED_USER_PASSWORD: 'local-password-123' })).toBe('local-password-123')
  })

  it('does not overwrite the password hash of an existing seed user', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: '1' }] })
      .mockResolvedValue({ rows: [] })
    const client = { query } as unknown as PoolClient

    await seedUser(client, 'ydp', 'admin', 'YDP', 'local-password-123')

    expect(query).toHaveBeenCalledTimes(3)
    expect(query.mock.calls[1][0]).toBe('update users set role = $1 where id = $2')
    expect(query.mock.calls[1][0]).not.toContain('password_hash')
    expect(query.mock.calls[1][1]).toEqual(['admin', '1'])
  })
})
