import type { PoolClient } from 'pg'

import { pool } from './pool.js'
import { assertSeedEnvironment, getSeedUserPassword, seedUser } from './seed-users.js'

type SeedPedal = {
  slug: string
  typeSlug: string
  brand: string
  model: string
  description: string
  dailyRate: string
  depositAmount: string
  unitCount: number
  imageUrl?: string
  imageAlt: string
  assetSource?: 'pending' | 'reference_photo' | 'inventory_photo'
  imageCredit?: string
  imageLicense?: string
  imageLicenseUrl?: string
  imageSourceUrl?: string
  audioPreset: Record<string, unknown>
  visualConfig: Record<string, unknown>
  toneTagSlugs: string[]
}

const pedalTypes = [
  { slug: 'drive', name: 'Drive', sortOrder: 10 },
  { slug: 'delay', name: 'Delay', sortOrder: 20 },
  { slug: 'reverb', name: 'Reverb', sortOrder: 30 },
  { slug: 'modulation', name: 'Modulation', sortOrder: 40 },
  { slug: 'fuzz', name: 'Fuzz', sortOrder: 50 },
  { slug: 'tuner', name: 'Tuner', sortOrder: 60 },
]

const toneTags = [
  { slug: 'warm', name: 'Warm', color: '#f59e0b' },
  { slug: 'bright', name: 'Bright', color: '#facc15' },
  { slug: 'grainy', name: 'Grainy', color: '#a16207' },
  { slug: 'wide', name: 'Wide', color: '#38bdf8' },
  { slug: 'slapback', name: 'Slapback', color: '#22c55e' },
  { slug: 'sustain', name: 'Sustain', color: '#ef4444' },
  { slug: 'wash', name: 'Wash', color: '#818cf8' },
  { slug: 'punchy', name: 'Punchy', color: '#f97316' },
]

const pedals: SeedPedal[] = [
  {
    slug: 'earthquaker-dispatch-master',
    typeSlug: 'delay',
    brand: 'EarthQuaker Devices',
    model: 'Dispatch Master',
    description: 'A compact delay and reverb voice for ambient trails, soft repeats, and clean swells.',
    dailyRate: '45.00',
    depositAmount: '600.00',
    unitCount: 2,
    imageAlt: 'EarthQuaker Devices Dispatch Master pedal',
    audioPreset: { family: 'delay', mix: 0.58, feedback: 0.42, timeMs: 480, tone: 0.64 },
    visualConfig: { accentColor: '#7187ff' },
    toneTagSlugs: ['wash', 'wide', 'warm'],
  },
  {
    slug: 'boss-bd-2-blues-driver',
    typeSlug: 'drive',
    brand: 'Boss',
    model: 'BD-2 Blues Driver',
    description: 'Touch-sensitive grit that moves from clean boost to loose rhythm breakup.',
    dailyRate: '28.00',
    depositAmount: '320.00',
    unitCount: 4,
    imageAlt: 'Boss BD-2 Blues Driver pedal',
    imageUrl: '/images/pedals/boss-bd-2-blues-driver.jpg',
    assetSource: 'reference_photo',
    imageCredit: 'El Grafo',
    imageLicense: 'CC BY-SA 4.0',
    imageLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:BOSS_Blues_Driver_BD-2.jpg',
    audioPreset: { family: 'drive', drive: 0.38, tone: 0.58, output: 0.72 },
    visualConfig: { accentColor: '#2563eb', mediaFit: 'contain', mediaPosition: 'center' },
    toneTagSlugs: ['warm', 'punchy', 'bright'],
  },
  {
    slug: 'boss-rv-6',
    typeSlug: 'reverb',
    brand: 'Boss',
    model: 'RV-6',
    description: 'Compact reverb with room, hall, plate, shimmer, and dynamic spaces in the Boss enclosure.',
    dailyRate: '36.00',
    depositAmount: '520.00',
    unitCount: 2,
    imageAlt: 'Boss RV-6 compact reverb pedal',
    audioPreset: { family: 'reverb', mix: 0.5, decay: 0.68, preDelayMs: 34, shimmer: 0.28 },
    visualConfig: { accentColor: '#111827' },
    toneTagSlugs: ['wash', 'wide', 'bright'],
  },
  {
    slug: 'electro-harmonix-big-muff-pi',
    typeSlug: 'fuzz',
    brand: 'Electro-Harmonix',
    model: 'Big Muff Pi',
    description: 'Thick sustaining fuzz for garage riffs, shoegaze walls, and singing leads.',
    dailyRate: '32.00',
    depositAmount: '380.00',
    unitCount: 3,
    imageAlt: 'Electro-Harmonix Big Muff Pi pedal',
    imageUrl: '/images/pedals/electro-harmonix-big-muff-pi.jpg',
    assetSource: 'reference_photo',
    imageCredit: 'Skimel',
    imageLicense: 'CC BY-SA 4.0',
    imageLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:Electro_Harmonix_Big_Muff_(cropped).jpg',
    audioPreset: { family: 'drive', drive: 0.82, tone: 0.48, sustain: 0.9 },
    visualConfig: { accentColor: '#dc2626', mediaFit: 'cover', mediaPosition: 'center' },
    toneTagSlugs: ['grainy', 'sustain', 'wash'],
  },
  {
    slug: 'strymon-blue-sky',
    typeSlug: 'reverb',
    brand: 'Strymon',
    model: 'blueSky',
    description: 'Studio-grade room, plate, and shimmer-style reverb for polished spatial parts.',
    dailyRate: '58.00',
    depositAmount: '900.00',
    unitCount: 1,
    imageAlt: 'Strymon blueSky reverb pedal',
    audioPreset: { family: 'reverb', mix: 0.52, decay: 0.74, preDelayMs: 42, shimmer: 0.22 },
    visualConfig: { accentColor: '#93c5fd' },
    toneTagSlugs: ['wide', 'bright', 'wash'],
  },
  {
    slug: 'mxr-carbon-copy',
    typeSlug: 'delay',
    brand: 'MXR',
    model: 'Carbon Copy',
    description: 'Dark analog repeats that tuck behind rhythm parts and slapback lines.',
    dailyRate: '30.00',
    depositAmount: '360.00',
    unitCount: 2,
    imageAlt: 'MXR Carbon Copy analog delay pedal',
    audioPreset: { family: 'delay', mix: 0.36, feedback: 0.28, timeMs: 165, modulation: 0.18 },
    visualConfig: { accentColor: '#166534' },
    toneTagSlugs: ['slapback', 'warm', 'punchy'],
  },
  {
    slug: 'walrus-julia',
    typeSlug: 'modulation',
    brand: 'Walrus Audio',
    model: 'Julia',
    description: 'Chorus and vibrato texture for wide clean parts and woozy indie movement.',
    dailyRate: '38.00',
    depositAmount: '520.00',
    unitCount: 2,
    imageAlt: 'Walrus Audio Julia chorus vibrato pedal',
    imageUrl: '/images/pedals/walrus-audio-julia.jpg',
    assetSource: 'reference_photo',
    imageCredit: 'Guitar Chalk',
    imageLicense: 'CC BY 2.0',
    imageLicenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:Walrus_Audio_Julia_Analog_Chorus_and_Vibrato_Pedal.jpg',
    audioPreset: { family: 'modulation', rate: 0.34, depth: 0.62, lag: 0.48, mix: 0.5 },
    visualConfig: { accentColor: '#14b8a6', mediaFit: 'cover', mediaPosition: 'center' },
    toneTagSlugs: ['wide', 'warm', 'bright'],
  },
  {
    slug: 'walrus-audio-voyager',
    typeSlug: 'drive',
    brand: 'Walrus Audio',
    model: 'Voyager',
    description: 'A low-gain preamp and overdrive for touch-sensitive boost, edge-of-breakup rhythm, and warm lead focus.',
    dailyRate: '34.00',
    depositAmount: '420.00',
    unitCount: 2,
    imageAlt: 'Walrus Audio Voyager preamp and overdrive pedal',
    imageUrl: '/images/pedals/walrus-audio-voyager.png',
    assetSource: 'reference_photo',
    imageCredit: 'FAVPNG contributor',
    imageLicense: 'Editorial Use — mock only',
    imageLicenseUrl: 'https://favpng.com/txt_terms',
    imageSourceUrl:
      'https://favpng.com/png_view/voyager-effects-processors-pedals-distortion-preamplifier-sound-delay-png/xC50Q9d1',
    audioPreset: { family: 'drive', drive: 0.46, tone: 0.54, output: 0.72 },
    visualConfig: { accentColor: '#b8e6ba', mediaFit: 'contain', mediaPosition: 'center' },
    toneTagSlugs: ['warm', 'bright', 'punchy'],
  },
  {
    slug: 'boss-tu-3-chromatic-tuner',
    typeSlug: 'tuner',
    brand: 'Boss',
    model: 'TU-3 Chromatic Tuner',
    description: 'A buffered chromatic pedal tuner with a high-brightness meter and guitar or bass tuning modes.',
    dailyRate: '18.00',
    depositAmount: '220.00',
    unitCount: 3,
    imageAlt: 'Boss TU-3 Chromatic Tuner pedal',
    imageUrl: '/images/pedals/boss-tu-3-chromatic-tuner.png',
    assetSource: 'reference_photo',
    imageCredit: 'FAVPNG contributor',
    imageLicense: 'Editorial Use — mock only',
    imageLicenseUrl: 'https://favpng.com/txt_terms',
    imageSourceUrl:
      'https://favpng.com/png_view/guitar-electronic-tuner-effects-processors-pedals-boss-tu-3-chromatic-tuner-boss-corporation-pedalboard-png/fdkdNU3y',
    audioPreset: { family: 'utility', mode: 'chromatic', referencePitchHz: 440, bypass: 'buffered' },
    visualConfig: { accentColor: '#f04b32', mediaFit: 'contain', mediaPosition: 'center' },
    toneTagSlugs: [],
  },
]

async function seedPedalTypes(client: PoolClient) {
  for (const type of pedalTypes) {
    await client.query(
      `insert into pedal_types (slug, name, sort_order)
       values ($1, $2, $3)
       on conflict (slug) do update set
         name = excluded.name,
         sort_order = excluded.sort_order`,
      [type.slug, type.name, type.sortOrder]
    )
  }
}

async function seedToneTags(client: PoolClient) {
  for (const tag of toneTags) {
    await client.query(
      `insert into tone_tags (slug, name, color)
       values ($1, $2, $3)
       on conflict (slug) do update set
         name = excluded.name,
         color = excluded.color`,
      [tag.slug, tag.name, tag.color]
    )
  }
}

async function seedPedals(client: PoolClient) {
  for (const pedal of pedals) {
    const typeResult = await client.query<{ id: string }>('select id from pedal_types where slug = $1', [pedal.typeSlug])
    const typeId = typeResult.rows[0]?.id

    if (!typeId) {
      throw new Error(`Missing pedal type ${pedal.typeSlug}`)
    }

    const pedalResult = await client.query<{ id: string }>(
      `insert into pedals (
         type_id,
         brand,
         model,
         slug,
         description,
         daily_rate,
         deposit_amount,
         image_url,
         image_alt,
         asset_source,
         image_credit,
         image_license,
         image_license_url,
         image_source_url,
         audio_preset,
         visual_config
       )
       values (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15::jsonb, $16::jsonb
       )
       on conflict (slug) do update set
         type_id = excluded.type_id,
         brand = excluded.brand,
         model = excluded.model,
         description = excluded.description,
         daily_rate = excluded.daily_rate,
         deposit_amount = excluded.deposit_amount,
         image_url = excluded.image_url,
         image_alt = excluded.image_alt,
         asset_source = excluded.asset_source,
         image_credit = excluded.image_credit,
         image_license = excluded.image_license,
         image_license_url = excluded.image_license_url,
         image_source_url = excluded.image_source_url,
         audio_preset = excluded.audio_preset,
         visual_config = excluded.visual_config,
         is_active = true
       returning id`,
      [
        typeId,
        pedal.brand,
        pedal.model,
        pedal.slug,
        pedal.description,
        pedal.dailyRate,
        pedal.depositAmount,
        pedal.imageUrl ?? null,
        pedal.imageAlt,
        pedal.assetSource ?? 'pending',
        pedal.imageCredit ?? null,
        pedal.imageLicense ?? null,
        pedal.imageLicenseUrl ?? null,
        pedal.imageSourceUrl ?? null,
        JSON.stringify(pedal.audioPreset),
        JSON.stringify(pedal.visualConfig),
      ]
    )

    const pedalId = pedalResult.rows[0].id

    for (let unitNumber = 1; unitNumber <= pedal.unitCount; unitNumber += 1) {
      const assetTag = `TB-P${String(pedalId).padStart(6, '0')}-U${String(unitNumber).padStart(3, '0')}`

      await client.query(
        `insert into pedal_units (pedal_id, asset_tag, status)
         values ($1, $2, 'available')
         on conflict do nothing`,
        [pedalId, assetTag]
      )
    }

    await client.query('delete from pedal_tone_tags where pedal_id = $1', [pedalId])

    for (const toneTagSlug of pedal.toneTagSlugs) {
      const toneTagResult = await client.query<{ id: string }>('select id from tone_tags where slug = $1', [toneTagSlug])
      const toneTagId = toneTagResult.rows[0]?.id

      if (!toneTagId) {
        throw new Error(`Missing tone tag ${toneTagSlug}`)
      }

      await client.query(
        `insert into pedal_tone_tags (pedal_id, tone_tag_id)
         values ($1, $2)
         on conflict do nothing`,
        [pedalId, toneTagId]
      )
    }
  }
}

export async function runSeed() {
  assertSeedEnvironment()
  const seedUserPassword = getSeedUserPassword()
  const client = await pool.connect()

  try {
    await client.query('begin')
    await seedUser(client, 'ydp', 'admin', 'YDP', seedUserPassword)
    await seedUser(client, 'neo', 'customer', 'Neo', seedUserPassword)
    await seedPedalTypes(client)
    await seedToneTags(client)
    await seedPedals(client)
    await client.query('commit')
    console.log('Seeded ToneBox catalog data')
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

runSeed()
  .then(() => pool.end())
  .catch(async (error: unknown) => {
    console.error(error)
    await pool.end()
    process.exit(1)
  })
