import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../../app.js'
import type { AuthRepository } from '../auth/auth.repo.js'
import type { AuthUser } from '../auth/auth.types.js'
import type { InventoryRepository } from './inventory.repo.js'
import type { PedalInventoryGroup } from './inventory.types.js'

const now = new Date('2026-08-12T12:00:00.000Z')
const customer: AuthUser = {
  id: '2',
  username: 'neo',
  role: 'customer',
  displayName: 'Neo',
}
const admin: AuthUser = {
  id: '1',
  username: 'ydp',
  role: 'admin',
  displayName: 'YDP',
}
const groups: PedalInventoryGroup[] = [
  {
    pedalId: '1',
    brand: 'EarthQuaker Devices',
    model: 'Dispatch Master',
    isActive: true,
    units: [
      {
        id: '11',
        assetTag: 'TB-P000001-U001',
        serialNumber: null,
        status: 'available',
        createdAt: '2026-08-08T09:09:00.000Z',
        updatedAt: '2026-08-08T09:09:00.000Z',
      },
    ],
  },
]

function createAuthRepository(user: AuthUser | null): AuthRepository {
  return {
    findLoginUser: vi.fn().mockResolvedValue(null),
    createSession: vi.fn().mockResolvedValue(undefined),
    findUserBySessionHash: vi.fn().mockResolvedValue(user),
    deleteSession: vi.fn().mockResolvedValue(undefined),
  }
}

function createInventoryRepository(): InventoryRepository {
  return {
    listPedalUnits: vi.fn().mockResolvedValue(groups),
  }
}

const sessionRequest = {
  headers: {
    Cookie: 'tonebox_session=test-token',
  },
}

describe('inventory routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('requires authentication before listing physical units', async () => {
    const inventoryRepository = createInventoryRepository()
    const app = createApp({
      authRepository: createAuthRepository(null),
      inventoryRepository,
      now: () => now,
    })

    const response = await app.request('/admin/pedal-units', sessionRequest)

    expect(response.status).toBe(401)
    expect(inventoryRepository.listPedalUnits).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
        details: {},
      },
    })
  })

  it('forbids customers from listing physical units', async () => {
    const inventoryRepository = createInventoryRepository()
    const app = createApp({
      authRepository: createAuthRepository(customer),
      inventoryRepository,
      now: () => now,
    })

    const response = await app.request('/admin/pedal-units', sessionRequest)

    expect(response.status).toBe(403)
    expect(inventoryRepository.listPedalUnits).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'FORBIDDEN',
        message: 'Insufficient permissions',
        details: {},
      },
    })
  })

  it('returns grouped physical units to admins', async () => {
    const inventoryRepository = createInventoryRepository()
    const app = createApp({
      authRepository: createAuthRepository(admin),
      inventoryRepository,
      now: () => now,
    })

    const response = await app.request('/admin/pedal-units', sessionRequest)

    expect(response.status).toBe(200)
    expect(inventoryRepository.listPedalUnits).toHaveBeenCalledOnce()
    await expect(response.json()).resolves.toEqual({ data: groups })
  })

  it('paginates whole model groups and reports the next offset', async () => {
    const inventoryRepository = createInventoryRepository()
    vi.mocked(inventoryRepository.listPedalUnits).mockResolvedValue([...groups, ...groups])
    const app = createApp({ authRepository: createAuthRepository(admin), inventoryRepository })
    const res = await app.request('/admin/pedal-units?limit=1&offset=2', sessionRequest)
    expect(inventoryRepository.listPedalUnits).toHaveBeenCalledWith({ limit: 1, offset: 2 })
    expect(await res.json()).toEqual({
      data: [groups[0]],
      pagination: { limit: 1, offset: 2, nextOffset: 3 },
    })
  })
})
