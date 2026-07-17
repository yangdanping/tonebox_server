import { describe, expect, it, vi } from 'vitest'

import { createApp } from '../../app.js'
import type { PedalsRepository } from './pedals.repo.js'

const pedal = {
  id: '1',
  slug: 'earthquaker-dispatch-master',
  brand: 'EarthQuaker Devices',
  model: 'Dispatch Master',
  description: 'Ambient delay and reverb for spacious trails.',
  dailyRate: '45.00',
  depositAmount: '600.00',
  stockCount: 2,
  imageUrl: null,
  imageAlt: 'EarthQuaker Devices Dispatch Master pedal',
  assetSource: 'generated',
  audioPreset: { family: 'delay', mix: 0.55 },
  visualConfig: { color: '#7c9cff' },
  isActive: true,
  type: {
    id: '2',
    slug: 'delay',
    name: 'Delay',
  },
  toneTags: [
    {
      id: '3',
      slug: 'wash',
      name: 'Wash',
      color: '#7c9cff',
    },
  ],
}

function createRepository(overrides: Partial<PedalsRepository> = {}): PedalsRepository {
  return {
    listPedals: vi.fn().mockResolvedValue([pedal]),
    getPedalById: vi.fn().mockResolvedValue(pedal),
    listToneTags: vi.fn().mockResolvedValue(pedal.toneTags),
    listPedalTypes: vi.fn().mockResolvedValue([pedal.type]),
    ...overrides,
  }
}

describe('pedals routes', () => {
  it('returns filtered pedals from the catalog repository', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals?type=delay&toneTag=wash&q=ambient&availableOnly=true')

    expect(res.status).toBe(200)
    expect(repository.listPedals).toHaveBeenCalledWith({
      type: 'delay',
      toneTag: 'wash',
      q: 'ambient',
      availableOnly: true,
    })
    await expect(res.json()).resolves.toEqual({ data: [pedal] })
  })

  it('passes false availableOnly values to the catalog repository', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals?availableOnly=false')

    expect(res.status).toBe(200)
    expect(repository.listPedals).toHaveBeenCalledWith({
      type: undefined,
      toneTag: undefined,
      q: undefined,
      availableOnly: false,
    })
  })

  it('rejects invalid availableOnly query values', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals?availableOnly=maybe')

    expect(res.status).toBe(400)
    expect(repository.listPedals).not.toHaveBeenCalled()
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'INVALID_QUERY',
        message: 'availableOnly must be true or false',
        details: {
          field: 'availableOnly',
        },
      },
    })
  })

  it('returns a pedal by id', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals/1')

    expect(res.status).toBe(200)
    expect(repository.getPedalById).toHaveBeenCalledWith('1')
    await expect(res.json()).resolves.toEqual({ data: pedal })
  })

  it('returns active pedal detail even when stock is zero', async () => {
    const outOfStockPedal = { ...pedal, stockCount: 0 }
    const repository = createRepository({
      getPedalById: vi.fn().mockResolvedValue(outOfStockPedal),
    })
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals/1')

    expect(res.status).toBe(200)
    expect(repository.getPedalById).toHaveBeenCalledWith('1')
    await expect(res.json()).resolves.toEqual({ data: outOfStockPedal })
  })

  it.each(['/pedals/not-a-number', '/pedals/0', '/pedals/9223372036854775808'])(
    'rejects invalid PostgreSQL bigint pedal ids: %s',
    async (path) => {
      const repository = createRepository()
      const app = createApp({ pedalsRepository: repository })

      const res = await app.request(path)

      expect(res.status).toBe(400)
      expect(repository.getPedalById).not.toHaveBeenCalled()
      await expect(res.json()).resolves.toEqual({
        error: {
          code: 'INVALID_PARAM',
          message: 'id must be a positive PostgreSQL bigint',
          details: {
            field: 'id',
          },
        },
      })
    }
  )

  it('rejects overlong catalog search queries', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })
    const q = 'a'.repeat(121)

    const res = await app.request('/pedals?q=' + q)

    expect(res.status).toBe(400)
    expect(repository.listPedals).not.toHaveBeenCalled()
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'INVALID_QUERY',
        message: 'q must be at most 120 characters',
        details: {
          field: 'q',
        },
      },
    })
  })

  it('returns not found when a pedal is missing', async () => {
    const repository = createRepository({
      getPedalById: vi.fn().mockResolvedValue(null),
    })
    const app = createApp({ pedalsRepository: repository })

    const res = await app.request('/pedals/999')

    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({
      error: {
        code: 'PEDAL_NOT_FOUND',
        message: 'Pedal not found',
        details: {},
      },
    })
  })

  it('returns tone tags and pedal types', async () => {
    const repository = createRepository()
    const app = createApp({ pedalsRepository: repository })

    const toneTagsRes = await app.request('/tone-tags')
    const pedalTypesRes = await app.request('/pedal-types')

    expect(toneTagsRes.status).toBe(200)
    expect(pedalTypesRes.status).toBe(200)
    await expect(toneTagsRes.json()).resolves.toEqual({ data: pedal.toneTags })
    await expect(pedalTypesRes.json()).resolves.toEqual({ data: [pedal.type] })
  })
})
