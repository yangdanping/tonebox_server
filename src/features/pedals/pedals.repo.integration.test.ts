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
    expect(pedals.every((pedal) => !Array.isArray(pedal.audioPreset) && typeof pedal.audioPreset === 'object')).toBe(true)
    expect(pedals.every((pedal) => !Array.isArray(pedal.visualConfig) && typeof pedal.visualConfig === 'object')).toBe(true)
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

    expect(pedals).toHaveLength(9)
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
})
