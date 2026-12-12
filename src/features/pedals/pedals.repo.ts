import type { Pool } from 'pg'

import { pool } from '../../db/pool.js'
import { availableUnits } from '../inventory/availability.js'
import { searchAliases } from './catalog-search.js'
import type { Pedal, PedalAssetSource, PedalFilters, PedalType, ToneTag } from './pedals.types.js'

export type PedalsRepository = {
  listPedals(filters: PedalFilters): Promise<Pedal[]>
  getPedalById(id: string): Promise<Pedal | null>
  getAvailableCount(id: string, start: string, end: string): Promise<number | null>
  listToneTags(): Promise<ToneTag[]>
  listPedalTypes(): Promise<PedalType[]>
}

type PedalRow = {
  id: string
  slug: string
  brand: string
  model: string
  description: string
  daily_rate: string
  deposit_amount: string
  stock_count: string
  image_url: string | null
  image_alt: string | null
  asset_source: PedalAssetSource
  image_credit: string | null
  image_license: string | null
  image_license_url: string | null
  image_source_url: string | null
  visual_config: Record<string, unknown>
  is_active: boolean
  type_id: string
  type_slug: string
  type_name: string
  tone_tags: ToneTag[]
}

function toSafeNumber(value: string | number, field: string) {
  const number = typeof value === 'number' ? value : Number(value)

  if (!Number.isSafeInteger(number)) {
    throw new Error(field + ' is outside the JavaScript safe integer range')
  }

  return number
}

function mapPedal(row: PedalRow): Pedal {
  return {
    id: String(row.id),
    slug: row.slug,
    brand: row.brand,
    model: row.model,
    description: row.description,
    dailyRate: row.daily_rate,
    depositAmount: row.deposit_amount,
    stockCount: toSafeNumber(row.stock_count, 'stock_count'),
    imageUrl: row.image_url,
    imageAlt: row.image_alt,
    assetSource: row.asset_source,
    imageCredit: row.image_credit,
    imageLicense: row.image_license,
    imageLicenseUrl: row.image_license_url,
    imageSourceUrl: row.image_source_url,
    visualConfig: row.visual_config,
    isActive: row.is_active,
    type: {
      id: String(row.type_id),
      slug: row.type_slug,
      name: row.type_name,
    },
    toneTags: row.tone_tags,
  }
}

function createPedalSelect(whereClauses: string[], having: string[] = []) {
  return `
    select
      p.id,
      p.slug,
      p.brand,
      p.model,
      p.description,
      p.daily_rate,
      p.deposit_amount,
      stock.unit_count as stock_count,
      p.image_url,
      p.image_alt,
      p.asset_source,
      p.image_credit,
      p.image_license,
      p.image_license_url,
      p.image_source_url,
      p.visual_config,
      p.is_active,
      pt.id as type_id,
      pt.slug as type_slug,
      pt.name as type_name,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', tt.id::text,
            'slug', tt.slug,
            'name', tt.name,
            'color', tt.color
          )
          order by tt.name
        ) filter (where tt.id is not null),
        '[]'::jsonb
      ) as tone_tags
    from pedals p
    join pedal_types pt on pt.id = p.type_id
    cross join lateral (
      select count(*) as unit_count
      from pedal_units pu
      where pu.pedal_id = p.id and pu.status = 'available'
    ) stock
    left join pedal_tone_tags ptt on ptt.pedal_id = p.id
    left join tone_tags tt on tt.id = ptt.tone_tag_id
    where ${whereClauses.join(' and ')}
    group by p.id, pt.id, stock.unit_count
    ${having.length ? 'having ' + having.join(' and ') : ''}
  `
}

export function createPostgresPedalsRepository(db: Pool = pool): PedalsRepository {
  return {
    async listPedals(filters) {
      const values: unknown[] = []
      const param = (value: unknown) => '$' + values.push(value)
      const where = ['p.is_active']
      const having: string[] = []

      if (filters.type) where.push(`pt.slug = ${param(filters.type)}`)
      if (filters.availableOnly) where.push('stock.unit_count > 0')
      // Filter aggregated tags without dropping the other tags on a matching pedal.
      if (filters.toneTag) having.push(`bool_or(tt.slug = ${param(filters.toneTag)})`)
      if (filters.q) {
        const q = param(filters.q)
        const [types, tags, models] = searchAliases(filters.q)
        having.push(`(
          strpos(lower(concat_ws(' ', p.brand, p.model, p.description, pt.name, pt.slug)), lower(${q})) > 0
          or pt.slug = any(${param(types)}::text[])
          or p.slug = any(${param(models)}::text[])
          or bool_or(tt.slug = any(${param(tags)}::text[])
            or strpos(lower(concat_ws(' ', tt.name, tt.slug)), lower(${q})) > 0)
        )`)
      }

      const result = await db.query<PedalRow>(
        `${createPedalSelect(where, having)}
         order by pt.sort_order, p.brand, p.model, p.id`,
        values
      )
      return result.rows.map(mapPedal)
    },

    async getPedalById(id) {
      const result = await db.query<PedalRow>(
        `${createPedalSelect(['p.is_active = true', 'p.id = $1'])}
         limit 1`,
        [id]
      )

      return result.rows[0] ? mapPedal(result.rows[0]) : null
    },

    async getAvailableCount(id, start, end) {
      const result = await db.query<{ count: string }>(
        `select (select count(*) ${availableUnits}) as count
         from pedals where id = $1 and is_active`,
        [id, start, end]
      )
      return result.rows[0] ? toSafeNumber(result.rows[0].count, 'available_count') : null
    },

    async listToneTags() {
      const result = await db.query<{ id: string; slug: string; name: string; color: string | null }>(
        `select id, slug, name, color
         from tone_tags
         order by name`
      )

      return result.rows.map((row) => ({
        ...row,
        id: String(row.id),
      }))
    },

    async listPedalTypes() {
      const result = await db.query<{ id: string; slug: string; name: string }>(
        `select id, slug, name
         from pedal_types
         order by sort_order, name`
      )

      return result.rows.map((row) => ({
        ...row,
        id: String(row.id),
      }))
    },
  }
}
