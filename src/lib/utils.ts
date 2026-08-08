export const TILE = 40        // px per tile
export const TILE_MM = 600   // mm per tile
export const SLOT_H = 14     // px per U slot

export function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)) }
export function snapHalf(v: number) { return Math.round(v * 2) / 2 }
export function snap(v: number) { return Math.round(v) }

export type CapInfo = {
  uUsed: number; uTotal: number; uPct: number; uColor: string
  weightUsed: number; weightCap: number; weightPct: number; weightColor: string
  powerUsed: number; powerCap: number; powerPct: number; powerColor: string
}

import type { Rack, Device } from '@/types'

export function calcCap(rack: Rack, devices: Device[]): CapInfo {
  const uU = devices.reduce((a, d) => a + d.uHeight, 0)
  const wU = devices.reduce((a, d) => a + d.weight, 0)
  const pU = +(devices.reduce((a, d) => a + d.power, 0) / 1000).toFixed(2)
  const pct = (u: number, c: number) => c ? clamp(Math.round(u / c * 100), 0, 999) : 0
  const col = (p: number) => p >= 100 ? '#dc2626' : p >= 85 ? '#d97706' : '#2563eb'
  const uP = pct(uU, rack.u), wP = pct(wU, rack.weightCap), pP = pct(pU, rack.powerCap)
  return {
    uUsed: uU, uTotal: rack.u, uPct: Math.min(uP, 100), uColor: col(uP),
    weightUsed: wU, weightCap: rack.weightCap, weightPct: Math.min(wP, 100), weightColor: col(wP),
    powerUsed: pU, powerCap: rack.powerCap, powerPct: Math.min(pP, 100), powerColor: col(pP),
  }
}

export const CAT_COLOR: Record<string, string> = {
  Server: '#2e5980', Network: '#1a5c4a', Storage: '#5a4a6e',
  Backup: '#6e4a2a', Power: '#1a2030', PDU: '#7a4a00',
}
export const CAT_LIGHT: Record<string, string> = {
  Server: '#dbeafe', Network: '#d1fae5', Storage: '#ede9fe',
  Backup: '#fef3c7', Power: '#f3f4f6', PDU: '#fff3cd',
}
