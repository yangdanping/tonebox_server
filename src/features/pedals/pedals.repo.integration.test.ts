import { afterAll, describe, expect, it } from 'vitest'

import { pool } from '../../db/pool.js'
import { createPostgresPedalsRepository } from './pedals.repo.js'

const describeIntegration = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip

describeIntegration('PostgreSQL pedals repository', () => {
  const repository = createPostgresPedalsRepository(pool)

  afterAll(async () => {
    await pool.end()
  })

  it('lists seeded pedals with database values mapped to API types', async () => {
    const pedals = await repository.listPedals({})
    const bluesDriver = pedals.find((pedal) => pedal.slug === 'boss-bd-2-blues-driver')

    expect(pedals.length).toBeGreaterThan(0)
    expect(pedals.every((pedal) => typeof pedal.id === 'string')).toBe(true)
    expect(pedals.every((pedal) => typeof pedal.dailyRate === 'string')).toBe(true)
    expect(pedals.every((pedal) => typeof pedal.depositAmount === 'string')).toBe(true)
    expect(pedals.every((pedal) => Number.isSafeInteger(pedal.stockCount))).toBe(true)
    expect(pedals.every((pedal) => !('audioPreset' in pedal))).toBe(true)
    expect(
      pedals.every(
        (pedal) => !Array.isArray(pedal.visualConfig) && typeof pedal.visualConfig === 'object'
      )
    ).toBe(true)
    expect(bluesDriver).toMatchObject({
      assetSource: 'reference_photo',
      imageUrl: '/images/pedals/boss-bd-2-blues-driver.jpg',
      imageCredit: 'El Grafo',
      imageLicense: 'CC BY-SA 4.0',
      imageLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:BOSS_Blues_Driver_BD-2.jpg',
    })
  })

  it('includes the user-provided Voyager and TU-3 mock records', async () => {
    const pedals = await repository.listPedals({})
    const voyager = pedals.find((pedal) => pedal.slug === 'walrus-audio-voyager')
    const tuner = pedals.find((pedal) => pedal.slug === 'boss-tu-3-chromatic-tuner')
    const pedalTypes = await repository.listPedalTypes()

    expect(pedals.map((pedal) => pedal.slug)).toEqual(
      expect.arrayContaining([
        'earthquaker-dispatch-master',
        'boss-bd-2-blues-driver',
        'boss-rv-6',
        'electro-harmonix-big-muff-pi',
        'strymon-blue-sky',
        'mxr-carbon-copy',
        'walrus-julia',
        'walrus-audio-voyager',
        'boss-tu-3-chromatic-tuner',
      ])
    )
    expect(voyager).toMatchObject({
      brand: 'Walrus Audio',
      model: 'Voyager',
      assetSource: 'reference_photo',
      imageUrl: '/images/pedals/walrus-audio-voyager.png',
      imageCredit: 'FAVPNG contributor',
      imageLicense: 'Editorial Use — mock only',
      imageLicenseUrl: 'https://favpng.com/txt_terms',
      imageSourceUrl:
        'https://favpng.com/png_view/voyager-effects-processors-pedals-distortion-preamplifier-sound-delay-png/xC50Q9d1',
      type: expect.objectContaining({ slug: 'drive' }),
    })
    expect(tuner).toMatchObject({
      brand: 'Boss',
      model: 'TU-3 Chromatic Tuner',
      assetSource: 'reference_photo',
      imageUrl: '/images/pedals/boss-tu-3-chromatic-tuner.png',
      imageCredit: 'FAVPNG contributor',
      imageLicense: 'Editorial Use — mock only',
      imageLicenseUrl: 'https://favpng.com/txt_terms',
      imageSourceUrl:
        'https://favpng.com/png_view/guitar-electronic-tuner-effects-processors-pedals-boss-tu-3-chromatic-tuner-boss-corporation-pedalboard-png/fdkdNU3y',
      type: expect.objectContaining({ slug: 'tuner' }),
    })
    expect(pedalTypes).toEqual(
      expect.arrayContaining([expect.objectContaining({ slug: 'tuner', name: 'Tuner' })])
    )
  })

  it('applies type, tone-tag, search, and availability filters together', async () => {
    const pedals = await repository.listPedals({
      type: 'delay',
      toneTag: 'wash',
      q: 'ambient',
      availableOnly: true,
    })

    expect(pedals.map((pedal) => pedal.model)).toEqual(['Dispatch Master'])
  })

  it('loads pedal detail and reference data with string ids', async () => {
    const [firstPedal] = await repository.listPedals({})
    const pedal = await repository.getPedalById(firstPedal.id)
    const toneTags = await repository.listToneTags()
    const pedalTypes = await repository.listPedalTypes()

    expect(pedal?.id).toBe(firstPedal.id)
    expect(pedal?.toneTags.every((tag) => typeof tag.id === 'string')).toBe(true)
    expect(toneTags.length).toBeGreaterThan(0)
    expect(toneTags.every((tag) => typeof tag.id === 'string')).toBe(true)
    expect(pedalTypes.length).toBeGreaterThan(0)
    expect(pedalTypes.every((type) => typeof type.id === 'string')).toBe(true)
  })

  it('has applied the catalog index cleanup migration', async () => {
    const migration = await pool.query<{ version: string }>(
      'select version from schema_migrations where version = $1',
      ['002_drop_unused_catalog_search_index.sql']
    )
    const index = await pool.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public' and indexname = $1",
      ['pedals_catalog_search_idx']
    )

    expect(migration.rows).toEqual([{ version: '002_drop_unused_catalog_search_index.sql' }])
    expect(index.rows).toEqual([])
  })

  it('has applied media integrity constraints', async () => {
    const migration = await pool.query<{ version: string }>(
      'select version from schema_migrations where version = $1',
      ['003_authentic_product_media.sql']
    )
    const constraint = await pool.query<{ definition: string }>(
      `select pg_get_constraintdef(oid) as definition
       from pg_constraint
       where conrelid = 'pedals'::regclass
         and conname = 'pedals_media_integrity_check'`
    )

    expect(migration.rows).toEqual([{ version: '003_authentic_product_media.sql' }])
    expect(constraint.rows[0]?.definition).toContain('reference_photo')
    expect(constraint.rows[0]?.definition).toContain('image_license_url')

    const client = await pool.connect()

    try {
      await client.query('begin')
      await expect(
        client.query(
          `update pedals
           set asset_source = 'reference_photo',
               image_url = '/images/pedals/unlicensed.jpg'
           where slug = 'earthquaker-dispatch-master'`
        )
      ).rejects.toMatchObject({ constraint: 'pedals_media_integrity_check' })
    } finally {
      await client.query('rollback')
      client.release()
    }
  })

  it('has a physical pedal unit inventory relation', async () => {
    const result = await pool.query<{ relation: string | null }>(
      `select to_regclass('public.pedal_units')::text as relation`
    )

    expect(result.rows[0]?.relation).toBe('pedal_units')
  })

  it('derives catalog availability from physical unit status', async () => {
    const slug = 'codex-unit-catalog-model-20260808'
    const firstAssetTag = 'CODEX_UNIT_CATALOG_001_20260808'
    const secondAssetTag = 'CODEX_UNIT_CATALOG_002_20260808'

    await pool.query('delete from pedals where slug = $1', [slug])
    const type = await pool.query<{ id: string }>(
      'select id::text as id from pedal_types order by id limit 1'
    )
    const inserted = await pool.query<{ id: string }>(
      `insert into pedals (
         type_id, brand, model, slug, description, daily_rate,
         deposit_amount, asset_source, audio_preset, visual_config, is_active
       ) values (
         $1, 'CODEX Unit', 'Catalog Model 20260808', $2, '', 10, 100,
         'pending', '{}', '{}', true
       )
       returning id::text as id`,
      [type.rows[0]?.id, slug]
    )
    const pedalId = inserted.rows[0]?.id

    if (!pedalId) {
      throw new Error('Expected catalog test pedal id')
    }

    try {
      await pool.query(
        `insert into pedal_units (pedal_id, asset_tag, status)
         values ($1, $2, 'available'), ($1, $3, 'available')`,
        [pedalId, firstAssetTag, secondAssetTag]
      )

      await expect(repository.getPedalById(pedalId)).resolves.toMatchObject({
        stockCount: 2,
      })

      await pool.query(
        `update pedal_units
         set status = 'maintenance'
         where asset_tag = $1`,
        [secondAssetTag]
      )

      await expect(repository.getPedalById(pedalId)).resolves.toMatchObject({
        stockCount: 1,
      })

      await pool.query(
        `update pedal_units
         set status = 'retired'
         where asset_tag = $1`,
        [firstAssetTag]
      )
      const available = await repository.listPedals({
        q: 'Catalog Model 20260808',
        availableOnly: true,
      })

      expect(available).toEqual([])
      const count = () => repository.getAvailableCount(pedalId, '2099-01-01', '2099-01-02')
      expect(await count()).toBe(0)
      await pool.query('update pedals set is_active = false where id = $1', [pedalId])
      expect(await count()).toBeNull()
    } finally {
      await pool.query('delete from pedals where id = $1', [pedalId])
    }
  })

  it.each([
    ['延迟', 'Carbon Copy'],
    ['过载', 'BD-2 Blues Driver'],
    ['合唱', 'Julia'],
    ['明亮', 'blueSky'],
    ['氛围尾音', 'Dispatch Master'],
    ['tuner', 'TU-3 Chromatic Tuner'],
  ])('matches localized descriptions, types and tags for %s', async (q, model) => {
    const matches = await repository.listPedals({ q, availableOnly: true })
    expect(matches.map((pedal) => pedal.model)).toContain(model)
  })

  it('combines translated search with filters and treats wildcard characters as text', async () => {
    const matches = await repository.listPedals({ q: '延迟', toneTag: 'wash', type: 'delay' })
    expect(matches.map((pedal) => pedal.model)).toEqual(['Dispatch Master'])
    for (const q of ['Dis%Master', 'B_ss', '%_']) {
      expect(await repository.listPedals({ q })).toEqual([])
    }
  })
})
