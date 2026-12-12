import { describe, expect, it } from 'vitest'

import { getEnvFileName, getServerConfig } from './env.js'

describe('server env config', () => {
  it('uses the development env file outside production', () => {
    expect(getEnvFileName('development')).toBe('.env.development')
    expect(getEnvFileName('test')).toBe('.env.development')
  })

  it('uses the production env file in production', () => {
    expect(getEnvFileName('production')).toBe('.env.production')
  })

  it('reads host and port from environment values', () => {
    expect(
      getServerConfig({
        HOST: '100.107.181.55',
        PORT: '3001',
      })
    ).toEqual({
      host: '100.107.181.55',
      port: 3001,
    })
  })

  it.each(['65536', '0', '-1', '3000.5'])('rejects invalid listening port %s', (PORT) => {
    expect(() => getServerConfig({ PORT })).toThrow(/PORT/)
  })
})
