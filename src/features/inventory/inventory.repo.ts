import type { Pool } from 'pg'

import { pool } from '../../db/pool.js'
import { pageBounds, type Page } from '../../http/query.js'
import type { PedalInventoryGroup, PedalUnitStatus } from './inventory.types.js'

export type InventoryRepository = {
  listPedalUnits(page?: Page): Promise<PedalInventoryGroup[]>
}

type UnitRow = {
  unit_id: string
  asset_tag: string
  serial_number: string | null
  status: PedalUnitStatus
  created_at: Date
  updated_at: Date
}

type InventoryRow = Omit<PedalInventoryGroup, 'units'> & (UnitRow | { unit_id: null })

export function createPostgresInventoryRepository(database: Pool = pool): InventoryRepository {
  return {
    async listPedalUnits(page) {
      // Page models first so all of a model's units stay on the same page.
      const result = await database.query<InventoryRow>(
        `select p.id::text as "pedalId", p.brand, p.model, p.is_active as "isActive",
           pu.id::text as unit_id, pu.asset_tag, pu.serial_number, pu.status, pu.created_at, pu.updated_at
         from (
           select id, brand, model, is_active
           from pedals
           order by lower(brand), lower(model), id
           limit $1 offset $2
         ) p
         left join pedal_units pu on pu.pedal_id = p.id
         order by lower(p.brand), lower(p.model), p.id, lower(pu.asset_tag), pu.id`,
        pageBounds(page)
      )
      const groups: PedalInventoryGroup[] = []
      for (const row of result.rows) {
        let group = groups.at(-1)
        if (group?.pedalId !== row.pedalId) {
          const { pedalId, brand, model, isActive } = row
          group = { pedalId, brand, model, isActive, units: [] }
          groups.push(group)
        }
        if (row.unit_id !== null) {
          group.units.push({
            id: row.unit_id,
            assetTag: row.asset_tag,
            serialNumber: row.serial_number,
            status: row.status,
            createdAt: row.created_at.toISOString(),
            updatedAt: row.updated_at.toISOString(),
          })
        }
      }
      return groups
    },
  }
}
