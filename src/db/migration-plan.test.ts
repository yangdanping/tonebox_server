import { describe, expect, it } from 'vitest'

import { parseMigrationTarget, planMigrations } from './migration-plan.js'

const files = [
  '001_initial.sql',
  '002_catalog.sql',
  '003_media.sql',
  '004_units.sql',
  '005_remove_stock.sql',
]

describe('migration plan', () => {
  it('limits pending migrations to an explicit target', () => {
    expect(
      planMigrations(files, new Set(['001_initial.sql']), '004_units.sql')
    ).toEqual(['002_catalog.sql', '003_media.sql', '004_units.sql'])
  })

  it('runs every pending migration when no target is provided', () => {
    expect(planMigrations(files, new Set(['001_initial.sql']))).toEqual([
      '002_catalog.sql',
      '003_media.sql',
      '004_units.sql',
      '005_remove_stock.sql',
    ])
  })

  it('rejects an unknown target instead of silently running all migrations', () => {
    expect(() => planMigrations(files, new Set(), '999_unknown.sql')).toThrow(
      'Unknown migration target: 999_unknown.sql'
    )
  })

  it('parses only the documented --to argument', () => {
    expect(parseMigrationTarget([])).toBeUndefined()
    expect(parseMigrationTarget(['--to', '004_units.sql'])).toBe(
      '004_units.sql'
    )
    expect(() => parseMigrationTarget(['--all'])).toThrow(
      'Usage: pnpm db:migrate [--to <migration-file>]'
    )
  })
})
