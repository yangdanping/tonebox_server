import fs from 'node:fs/promises'
import path from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'
import type { PoolClient } from 'pg'

import { pool } from './pool.js'

const describeIntegration =
  process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip
const concurrencySchema = 'codex_unit_migration_concurrency_20260808'
const invariantSchema = 'codex_unit_migration_invariant_20260808'
const migrationsDirectory = path.resolve(process.cwd(), 'src/db/migrations')

async function readMigration(file: string) {
  return fs.readFile(path.join(migrationsDirectory, file), 'utf8')
}

async function applyLegacySchema(client: PoolClient, schema: string) {
  if (!/^codex_unit_migration_[a-z]+_20260808$/.test(schema)) {
    throw new Error('Unexpected migration test schema')
  }

  await client.query(`drop schema if exists ${schema} cascade`)
  await client.query(`create schema ${schema}`)
  await client.query(`set search_path to ${schema}`)

  for (const file of [
    '001_initial.sql',
    '002_drop_unused_catalog_search_index.sql',
    '003_authentic_product_media.sql',
  ]) {
    await client.query(await readMigration(file))
  }
}

async function createPendingLegacyOrder(client: PoolClient) {
  const customer = await client.query<{ id: string }>(
    `insert into users (username, password_hash, role)
     values ('codex_migration_customer_20260808', 'migration-only', 'customer')
     returning id::text`
  )
  const admin = await client.query<{ id: string }>(
    `insert into users (username, password_hash, role)
     values ('codex_migration_admin_20260808', 'migration-only', 'admin')
     returning id::text`
  )
  const type = await client.query<{ id: string }>(
    `insert into pedal_types (slug, name)
     values ('codex-migration-type-20260808', 'Codex Migration Type')
     returning id::text`
  )
  const pedal = await client.query<{ id: string }>(
    `insert into pedals (
       type_id, brand, model, slug, daily_rate, deposit_amount,
       stock_count, asset_source
     ) values ($1, 'CODEX', 'Migration Pedal',
       'codex-migration-pedal-20260808', 10, 100, 1, 'pending')
     returning id::text`,
    [type.rows[0]?.id]
  )
  const order = await client.query<{ id: string }>(
    `insert into orders (
       user_id, status, rental_start_date, rental_end_date, rental_days,
       subtotal_amount, deposit_amount, total_due_amount,
       shipping_name, shipping_phone, shipping_address
     ) values ($1, 'pending', '2099-01-10', '2099-01-12', 3,
       30, 100, 130, 'CODEX Migration Customer',
       'CODEX_MIGRATION_20260808', 'CODEX migration address')
     returning id::text`,
    [customer.rows[0]?.id]
  )
  await client.query(
    `insert into order_items (
       order_id, pedal_id, pedal_brand_snapshot, pedal_model_snapshot,
       daily_rate_snapshot, deposit_snapshot, quantity,
       line_subtotal_amount, line_deposit_amount
     ) values ($1, $2, 'CODEX', 'Migration Pedal', 10, 100, 1, 30, 100)`,
    [order.rows[0]?.id, pedal.rows[0]?.id]
  )

  return {
    adminId: admin.rows[0]?.id ?? '',
    orderId: order.rows[0]?.id ?? '',
  }
}

describeIntegration('unit inventory migrations', () => {
  afterAll(async () => {
    await pool.query(`drop schema if exists ${concurrencySchema} cascade`)
    await pool.query(`drop schema if exists ${invariantSchema} cascade`)
    await pool.end()
  })

  it('waits for an in-flight legacy confirmation and then rejects the migration', async () => {
    const legacyClient = await pool.connect()
    const migrationClient = await pool.connect()

    try {
      await applyLegacySchema(legacyClient, concurrencySchema)
      const { orderId } = await createPendingLegacyOrder(legacyClient)
      await migrationClient.query(`set search_path to ${concurrencySchema}`)

      await legacyClient.query('begin')
      await legacyClient.query('select id from orders where id = $1 for update', [
        orderId,
      ])
      await migrationClient.query('begin')
      const migrationAttempt = migrationClient.query(
        await readMigration('004_unit_inventory_and_allocations.sql')
      )

      await new Promise((resolve) => setTimeout(resolve, 50))
      await legacyClient.query(
        "update orders set status = 'confirmed' where id = $1",
        [orderId]
      )
      await legacyClient.query('commit')

      await expect(migrationAttempt).rejects.toMatchObject({ code: 'P0001' })
      await migrationClient.query('rollback')

      const relations = await legacyClient.query<{ count: string }>(
        `select count(*)::text
         from pg_class
         where relnamespace = $1::regnamespace
           and relname = 'pedal_units'`,
        [concurrencySchema]
      )
      expect(relations.rows[0]?.count).toBe('0')
    } finally {
      await legacyClient.query('rollback').catch(() => undefined)
      await migrationClient.query('rollback').catch(() => undefined)
      legacyClient.release()
      migrationClient.release()
    }
  })

  it('blocks legacy active transitions until an allocation exists and keeps the invariant after 005', async () => {
    const client = await pool.connect()

    try {
      await applyLegacySchema(client, invariantSchema)
      const { adminId, orderId } = await createPendingLegacyOrder(client)
      await client.query(await readMigration('004_unit_inventory_and_allocations.sql'))

      await expect(
        client.query("update orders set status = 'confirmed' where id = $1", [
          orderId,
        ])
      ).rejects.toMatchObject({ code: '23514' })

      await client.query(
        `insert into order_item_allocations (
           order_item_id, pedal_unit_id, allocated_by_user_id
         )
         select oi.id, pu.id, $2
         from order_items oi
         join pedal_units pu on pu.pedal_id = oi.pedal_id
         where oi.order_id = $1
         order by pu.id
         limit 1`,
        [orderId, adminId]
      )
      await expect(
        client.query("update orders set status = 'confirmed' where id = $1", [
          orderId,
        ])
      ).resolves.toMatchObject({ rowCount: 1 })

      await client.query(await readMigration('005_remove_legacy_stock_count.sql'))

      const state = await client.query<{
        allocation_trigger_count: string
        stock_column_count: string
      }>(
        `select
           (
             select count(*)
             from pg_trigger
             where tgrelid = 'orders'::regclass
               and tgname = 'orders_require_active_unit_allocation'
               and not tgisinternal
           )::text as allocation_trigger_count,
           (
             select count(*)
             from information_schema.columns
             where table_schema = $1
               and table_name = 'pedals'
               and column_name = 'stock_count'
           )::text as stock_column_count`,
        [invariantSchema]
      )
      expect(state.rows[0]).toEqual({
        allocation_trigger_count: '1',
        stock_column_count: '0',
      })
    } finally {
      client.release()
    }
  })
})
