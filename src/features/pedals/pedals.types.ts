export type PedalType = {
  id: string
  slug: string
  name: string
}

export type ToneTag = {
  id: string
  slug: string
  name: string
  color: string | null
}

export type PedalAssetSource = 'pending' | 'reference_photo' | 'inventory_photo'

export type Pedal = {
  id: string
  slug: string
  brand: string
  model: string
  description: string
  dailyRate: string
  depositAmount: string
  stockCount: number
  imageUrl: string | null
  imageAlt: string | null
  assetSource: PedalAssetSource
  imageCredit: string | null
  imageLicense: string | null
  imageLicenseUrl: string | null
  imageSourceUrl: string | null
  audioPreset: Record<string, unknown>
  visualConfig: Record<string, unknown>
  isActive: boolean
  type: PedalType
  toneTags: ToneTag[]
}

export type PedalFilters = {
  type?: string
  toneTag?: string
  q?: string
  availableOnly?: boolean
}
