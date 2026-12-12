import { afterAll, describe, expect, it } from 'vitest'

import { pool } from '../../db/pool.js'
import { createPostgresInventoryRepository } from './inventory.repo.js'

const describeIntegration =
  process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip

describeIntegration('PostgreSQL inventory repository', () => {
  const repository = createPostgresInventoryRepository()
  const slug = 'codex-admin-inventory-readonly-20260812'
  const assetTags = [
    'CODEX_ADMIN_INVENTORY_A_20260812',
    'CODEX_ADMIN_INVENTORY_B_20260812',
    'CODEX_ADMIN_INVENTORY_C_20260812',
  ] as const

  afterAll(async () => {
    await pool.end()
  })

  it('groups all physical units by model with stable admin fields and ordering', async () => {
    await pool.query('delete from pedals where slug = $1', [slug])
    const pedalType = await pool.query<{ id: string }>(
      'select id::text as id from pedal_types order by id limit 1'
    )
    const insertedPedal = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, asset_source, audio_preset, visual_config, is_active
       ) values (
         $1, 'CODEX Admin Inventory 20260812', 'Readonly Model 20260812',
         $2, '', 10, 100, 'pending', '{}', '{}', false
       )
       returning id::text as id`,
      [pedalType.rows[0]?.id, slug]
    )
    const pedalId = insertedPedal.rows[0]?.id

    if (!pedalId) {
      throw new Error('Expected admin inventory test pedal id')
    }

    try {
      const empty = (await repository.listPedalUnits()).find((group) => group.pedalId === pedalId)
      expect(empty).toMatchObject({ isActive: false, units: [] })

      const insertedUnits = await pool.query<{
        id: string
        asset_tag: string
        created_at: Date
        updated_at: Date
      }>(
        `insert into pedal_units (pedal_id, asset_tag, serial_number, status)
         values
           ($1, $2, null, 'retired'),
           ($1, $3, 'CODEX-SERIAL-ADMIN-INVENTORY-20260812', 'maintenance'),
           ($1, $4, null, 'available')
         returning
           id::text as id,
           asset_tag,
           created_at,
           updated_at`,
        [pedalId, assetTags[2], assetTags[0], assetTags[1]]
      )
      const unitByTag = new Map(
        insertedUnits.rows.map((unit) => [unit.asset_tag, unit])
      )

      const groups = await repository.listPedalUnits()
      const group = groups.find((item) => item.pedalId === pedalId)

      const offset = groups.findIndex((item) => item.pedalId === pedalId)
      const page = await repository.listPedalUnits({ limit: 1, offset })
      expect(page).toEqual(groups.slice(offset, offset + 2))

      expect(group).toEqual({
        pedalId,
        brand: 'CODEX Admin Inventory 20260812',
        model: 'Readonly Model 20260812',
        isActive: false,
        units: [
          {
            id: unitByTag.get(assetTags[0])?.id,
            assetTag: assetTags[0],
            serialNumber: 'CODEX-SERIAL-ADMIN-INVENTORY-20260812',
            status: 'maintenance',
            createdAt: unitByTag.get(assetTags[0])?.created_at.toISOString(),
            updatedAt: unitByTag.get(assetTags[0])?.updated_at.toISOString(),
          },
          {
            id: unitByTag.get(assetTags[1])?.id,
            assetTag: assetTags[1],
            serialNumber: null,
            status: 'available',
            createdAt: unitByTag.get(assetTags[1])?.created_at.toISOString(),
            updatedAt: unitByTag.get(assetTags[1])?.updated_at.toISOString(),
          },
          {
            id: unitByTag.get(assetTags[2])?.id,
            assetTag: assetTags[2],
            serialNumber: null,
            status: 'retired',
            createdAt: unitByTag.get(assetTags[2])?.created_at.toISOString(),
            updatedAt: unitByTag.get(assetTags[2])?.updated_at.toISOString(),
          },
        ],
      })
    } finally {
      await pool.query('delete from pedals where id = $1', [pedalId])
    }
  })

  it('orders model groups by case-insensitive brand, model, and id', async () => {
    const orderingSlugs = [
      'codex-admin-inventory-order-zeta-20260812',
      'codex-admin-inventory-order-beta-same-one-20260812',
      'codex-admin-inventory-order-alpha-20260812',
      'codex-admin-inventory-order-beta-alpha-20260812',
      'codex-admin-inventory-order-beta-same-two-20260812',
    ]
    await pool.query('delete from pedals where slug = any($1::text[])', [
      orderingSlugs,
    ])
    const pedalType = await pool.query<{ id: string }>(
      'select id::text as id from pedal_types order by id limit 1'
    )
    const insertedPedals = await pool.query<{
      id: string
      slug: string
    }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, asset_source, audio_preset, visual_config, is_active
       ) values
         ($1, 'CODEX Admin Inventory Zeta', 'Model 20260812', $2, '', 10, 100, 'pending', '{}', '{}', true),
         ($1, 'CODEX Admin Inventory Beta', 'Same 20260812', $3, '', 10, 100, 'pending', '{}', '{}', true),
         ($1, 'codex admin inventory alpha', 'Zed 20260812', $4, '', 10, 100, 'pending', '{}', '{}', true),
         ($1, 'codex admin inventory beta', 'alpha 20260812', $5, '', 10, 100, 'pending', '{}', '{}', true),
         ($1, 'CODEX ADMIN INVENTORY BETA', 'SAME 20260812', $6, '', 10, 100, 'pending', '{}', '{}', true)
       returning id::text as id, slug`,
      [pedalType.rows[0]?.id, ...orderingSlugs]
    )
    const idBySlug = new Map(
      insertedPedals.rows.map((pedal) => [pedal.slug, pedal.id])
    )
    const insertedIds = insertedPedals.rows.map((pedal) => pedal.id)

    try {
      await pool.query(
        `insert into pedal_units (pedal_id, asset_tag, status)
         select id, 'CODEX_ADMIN_INVENTORY_ORDER_' || id::text || '_20260812', 'available'
         from pedals
         where id = any($1::bigint[])`,
        [insertedIds]
      )

      const groups = await repository.listPedalUnits()
      const orderedFixtureIds = groups
        .map((group) => group.pedalId)
        .filter((pedalId) => insertedIds.includes(pedalId))
      const sameNameIds = [
        idBySlug.get(orderingSlugs[1]),
        idBySlug.get(orderingSlugs[4]),
      ].sort((left, right) => BigInt(left ?? '0') < BigInt(right ?? '0') ? -1 : 1)

      expect(orderedFixtureIds).toEqual([
        idBySlug.get(orderingSlugs[2]),
        idBySlug.get(orderingSlugs[3]),
        ...sameNameIds,
        idBySlug.get(orderingSlugs[0]),
      ])
    } finally {
      await pool.query('delete from pedals where id = any($1::bigint[])', [
        insertedIds,
      ])
    }
  })
})
