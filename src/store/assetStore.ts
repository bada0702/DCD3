import { create } from 'zustand'
import { db } from '@/db/db'
import type { Asset, AssetStatus } from '@/types'

interface AssetState {
  assets: Asset[]
  loading: boolean
  fetchAssets: () => Promise<void>
  addAsset: (asset: Omit<Asset, 'id'>) => Promise<Asset>
  updateAsset: (id: string, patch: Partial<Asset>) => Promise<void>
  deleteAsset: (id: string) => Promise<void>
  getByDeviceId: (deviceId: string) => Asset | undefined
}

export const useAssetStore = create<AssetState>((set, get) => ({
  assets: [],
  loading: false,

  async fetchAssets() {
    set({ loading: true })
    const assets = await db.assets.toArray()
    set({ assets, loading: false })
  },

  async addAsset(data) {
    const asset: Asset = { id: 'asset-' + Date.now().toString(36), ...data }
    await db.assets.put(asset)
    set(s => ({ assets: [...s.assets, asset] }))
    return asset
  },

  async updateAsset(id, patch) {
    await db.assets.update(id, patch)
    set(s => ({ assets: s.assets.map(a => a.id === id ? { ...a, ...patch } : a) }))
  },

  async deleteAsset(id) {
    await db.assets.delete(id)
    set(s => ({ assets: s.assets.filter(a => a.id !== id) }))
  },

  getByDeviceId(deviceId) {
    return get().assets.find(a => a.deviceId === deviceId)
  },
}))
