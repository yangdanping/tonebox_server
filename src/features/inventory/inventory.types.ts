export type PedalUnitStatus = 'available' | 'maintenance' | 'retired'

export type PedalUnitInventoryItem = {
  id: string
  assetTag: string
  serialNumber: string | null
  status: PedalUnitStatus
  createdAt: string
  updatedAt: string
}

export type PedalInventoryGroup = {
  pedalId: string
  brand: string
  model: string
  isActive: boolean
  units: PedalUnitInventoryItem[]
}
