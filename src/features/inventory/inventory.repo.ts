import type { Pool } from 'pg'

import { pool } from '../../db/pool.js'
import type {
  PedalInventoryGroup,
  PedalUnitStatus,
} from './inventory.types.js'

export type InventoryRepository = {
  listPedalUnits(): Promise<PedalInventoryGroup[]>
}

type PedalUnitRow = {
  pedal_id: string
  brand: string
  model: string
  is_active: boolean
  unit_id: string
  asset_tag: string
  serial_number: string | null
  status: PedalUnitStatus
  created_at: Date | string
  updated_at: Date | string
}

function toIsoTimestamp(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

export function createPostgresInventoryRepository(
  database: Pool = pool
): InventoryRepository {
  return {
    async listPedalUnits() {
      const result = await database.query<PedalUnitRow>(
        `select
           p.id::text as pedal_id,
           p.brand,
           p.model,
           p.is_active,
           pu.id::text as unit_id,
           pu.asset_tag,
           pu.serial_number,
           pu.status,
           pu.created_at,
           pu.updated_at
         from pedal_units pu
         join pedals p on p.id = pu.pedal_id
         order by
           lower(p.brand),
           lower(p.model),
           p.id,
           lower(pu.asset_tag),
           pu.id`
      )
      const groups: PedalInventoryGroup[] = []
      const groupByPedalId = new Map<string, PedalInventoryGroup>()

      for (const row of result.rows) {
        let group = groupByPedalId.get(row.pedal_id)

        if (!group) {
          group = {
            pedalId: String(row.pedal_id),
            brand: row.brand,
            model: row.model,
            isActive: row.is_active,
            units: [],
          }
          groupByPedalId.set(row.pedal_id, group)
          groups.push(group)
        }

        group.units.push({
          id: String(row.unit_id),
          assetTag: row.asset_tag,
          serialNumber: row.serial_number,
          status: row.status,
          createdAt: toIsoTimestamp(row.created_at),
          updatedAt: toIsoTimestamp(row.updated_at),
        })
      }

      return groups
    },
  }
}
