import fs from 'node:fs/promises'
import path from 'node:path'

import { parseMigrationTarget, planMigrations } from './migration-plan.js'
import { pool } from './pool.js'

const migrationsDir = path.resolve(process.cwd(), 'src/db/migrations')

async function getMigrationFiles() {
  const entries = await fs.readdir(migrationsDir)

  return entries.filter((entry) => entry.endsWith('.sql')).sort()
}

async function ensureMigrationsTable() {
  await pool.query(`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `)
}

async function getAppliedVersions() {
  const result = await pool.query<{ version: string }>('select version from schema_migrations')

  return new Set(result.rows.map((row) => row.version))
}

export async function runMigrations(target?: string) {
  await ensureMigrationsTable()

  const appliedVersions = await getAppliedVersions()
  const files = await getMigrationFiles()
  const pendingMigrations = planMigrations(files, appliedVersions, target)

  for (const file of pendingMigrations) {
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8')
    const client = await pool.connect()

    try {
      await client.query('begin')
      await client.query(sql)
      await client.query('insert into schema_migrations (version) values ($1)', [file])
      await client.query('commit')
      console.log(`Applied migration ${file}`)
    } catch (error) {
      await client.query('rollback')
      throw error
    } finally {
      client.release()
    }
  }
}

const target = parseMigrationTarget(process.argv.slice(2))

runMigrations(target)
  .then(() => pool.end())
  .catch(async (error: unknown) => {
    console.error(error)
    await pool.end()
    process.exit(1)
  })
