export type PedalType = {
  id: number
  slug: string
  name: string
}

export type ToneTag = {
  id: number
  slug: string
  name: string
  color: string | null
}

export type Pedal = {
  id: number
  slug: string
  brand: string
  model: string
  description: string
  dailyRate: string
  depositAmount: string
  stockCount: number
  imageUrl: string | null
  imageAlt: string | null
  assetSource: string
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
