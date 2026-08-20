import { describe, it, expect } from 'vitest'
import {
  generatePorts, reconcilePortList, suggestCableType, roundToStockLength,
  calcCableLength, buildTrayGraph, findTrayRoute, MIN_CABLE_MM,
} from './cabling'
import type { FloorProject, Rack, Device, FloorEquip } from '@/types'

describe('generatePorts', () => {
  it('creates N free ports with the given type', () => {
    const ports = generatePorts(4, 'SFP+')
    expect(ports).toHaveLength(4)
    expect(ports.every(p => p.type === 'SFP+' && !p.used)).toBe(true)
    expect(ports.map(p => p.index)).toEqual([0, 1, 2, 3])
  })
  it('handles zero/negative count', () => {
    expect(generatePorts(0)).toEqual([])
    expect(generatePorts(-3)).toEqual([])
  })
})

describe('reconcilePortList', () => {
  it('grows by appending free ports, keeps existing ones untouched', () => {
    const existing = [{ index: 0, type: 'RJ45' as const, used: true }]
    const res = reconcilePortList(existing, 3)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.portList).toHaveLength(3)
      expect(res.portList[0]).toEqual(existing[0]) // 기존 사용중 포트 보존
      expect(res.portList[1].used).toBe(false)
    }
  })

  it('shrinks freely when no removed port is in use', () => {
    const existing = [
      { index: 0, type: 'RJ45' as const, used: true },
      { index: 1, type: 'RJ45' as const, used: false },
      { index: 2, type: 'RJ45' as const, used: false },
    ]
    const res = reconcilePortList(existing, 1)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.portList).toHaveLength(1)
  })

  it('blocks shrinking below a used port index', () => {
    const existing = [
      { index: 0, type: 'RJ45' as const, used: false },
      { index: 1, type: 'RJ45' as const, used: true },
      { index: 2, type: 'RJ45' as const, used: false },
    ]
    const res = reconcilePortList(existing, 1)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.minAllowed).toBe(2)
  })
})

describe('suggestCableType', () => {
  it('suggests DAC for SFP+ to SFP+', () => {
    expect(suggestCableType('SFP+', 'SFP+')).toBe('DAC')
  })
  it('suggests UTP-Cat6a for RJ45 to RJ45', () => {
    expect(suggestCableType('RJ45', 'RJ45')).toBe('UTP-Cat6a')
  })
  it('returns null for mismatched port types', () => {
    expect(suggestCableType('RJ45', 'SFP+')).toBeNull()
  })
})

describe('roundToStockLength', () => {
  it('rounds up to the nearest standard length', () => {
    expect(roundToStockLength(450)).toBe(1000)
    expect(roundToStockLength(1000)).toBe(1000)
    expect(roundToStockLength(1001)).toBe(2000)
    expect(roundToStockLength(4999)).toBe(5000)
  })
  it('rounds up to 5m increments beyond the 10m stock max', () => {
    expect(roundToStockLength(10001)).toBe(15000)
    expect(roundToStockLength(15000)).toBe(15000)
  })
})

// ── calcCableLength fixtures ─────────────────────────────────
function baseProject(overrides: Partial<FloorProject> = {}): FloorProject {
  return {
    id: 'p1', name: 'test', floorCols: 20, floorRows: 20,
    walls: [], doors: [], columns: [], pdus: [],
    racks: [], devices: [], equips: [], assets: [], connections: [],
    updatedAt: '2026-01-01',
    ...overrides,
  }
}
const rackA: Rack = { id: 'rackA', name: 'A', x: 0, y: 0, rotation: 0, tileW: 1, tileD: 2, u: 42, width: 600, depth: 1000, weightCap: 500, powerCap: 5, coolingCap: 5 }
const rackB: Rack = { id: 'rackB', name: 'B', x: 10, y: 0, rotation: 0, tileW: 1, tileD: 2, u: 42, width: 600, depth: 1000, weightCap: 500, powerCap: 5, coolingCap: 5 }
const devA: Device = { id: 'devA', rackId: 'rackA', uStart: 1, uHeight: 1, name: 'A', category: 'Server', manufacturer: '', model: '', width: 482, depth: 700, weight: 10, power: 100, ports: 1 }
const devB: Device = { id: 'devB', rackId: 'rackB', uStart: 1, uHeight: 1, name: 'B', category: 'Server', manufacturer: '', model: '', width: 482, depth: 700, weight: 10, power: 100, ports: 1 }

describe('calcCableLength — straight-line fallback (no tray graph)', () => {
  it('falls back to straight-line distance and marks unrouted', () => {
    const project = baseProject({ racks: [rackA, rackB], devices: [devA, devB] })
    const result = calcCableLength(project, devA, devB)
    expect(result.routed).toBe(false)
    expect(result.stockMm).toBeGreaterThanOrEqual(result.computedMm)
    expect(result.computedMm).toBeGreaterThan(0)
  })

  it('clamps to the minimum patch cable length for co-located racks', () => {
    const sameRack: Rack = { ...rackB, id: 'rackB', x: 0, y: 0 }
    const project = baseProject({ racks: [rackA, sameRack], devices: [devA, { ...devB, rackId: 'rackB' }] })
    const result = calcCableLength(project, devA, { ...devB, rackId: 'rackB' })
    expect(result.computedMm).toBeGreaterThanOrEqual(MIN_CABLE_MM)
  })
})

describe('calcCableLength — tray-routed path', () => {
  it('routes through adjacent underfloor trays and marks routed', () => {
    const trayNearA: FloorEquip = { id: 't1', kind: 'CABLE_TRAY', name: 't1', x: 0, y: 1, w: 5, h: 1, rotation: 0, cablePath: 'underfloor' }
    const trayNearB: FloorEquip = { id: 't2', kind: 'CABLE_TRAY', name: 't2', x: 5, y: 1, w: 5, h: 1, rotation: 0, cablePath: 'underfloor' }
    const project = baseProject({ racks: [rackA, rackB], devices: [devA, devB], equips: [trayNearA, trayNearB] })
    const result = calcCableLength(project, devA, devB)
    expect(result.routed).toBe(true)
  })

  it('does not connect trays of different cablePath types', () => {
    const overheadTray: FloorEquip = { id: 't1', kind: 'CABLE_TRAY', name: 't1', x: 0, y: 1, w: 5, h: 1, rotation: 0, cablePath: 'overhead' }
    const underfloorTray: FloorEquip = { id: 't2', kind: 'CABLE_TRAY', name: 't2', x: 5, y: 1, w: 5, h: 1, rotation: 0, cablePath: 'underfloor' }
    const graph = buildTrayGraph([overheadTray, underfloorTray])
    expect(graph.get('t1')).toEqual([])
    expect(graph.get('t2')).toEqual([])
  })

  it('connects a 90°-rotated tray segment to its neighbor (corner turn)', () => {
    // t1: 미회전, 데이터상 x:[0,1] y:[0,4]. t2: 90° 회전 — 화면상으론 t1 오른쪽에 맞닿지만
    // 원본 w/h(1×4)로만 판정하면 t1과 3타일 가까이 떨어진 것처럼 잘못 계산된다.
    const t1: FloorEquip = { id: 't1', kind: 'CABLE_TRAY', name: 't1', x: 0, y: 0, w: 1, h: 4, rotation: 0, cablePath: 'underfloor' }
    const t2: FloorEquip = { id: 't2', kind: 'CABLE_TRAY', name: 't2', x: 2.5, y: 0, w: 1, h: 4, rotation: 90, cablePath: 'underfloor' }
    const graph = buildTrayGraph([t1, t2])
    expect(graph.get('t1')).toEqual(['t2'])
    expect(graph.get('t2')).toEqual(['t1'])
  })

  it('returns the tray-by-tray waypoints for a two-segment corner turn, not a single straight shot', () => {
    // t1: 세로 트레이(0,0)~(1,4). t2: 가로 트레이(1,3)~(6,4) — t1 아래쪽 옆에 맞닿아 코너를 돈다.
    const t1: FloorEquip = { id: 't1', kind: 'CABLE_TRAY', name: 't1', x: 0, y: 0, w: 1, h: 4, rotation: 0, cablePath: 'underfloor' }
    const t2: FloorEquip = { id: 't2', kind: 'CABLE_TRAY', name: 't2', x: 1, y: 3, w: 5, h: 1, rotation: 0, cablePath: 'underfloor' }
    const route = findTrayRoute([t1, t2], { x: 0.5, y: 2 }, { x: 6, y: 3.5 })
    expect(route?.trayIds).toEqual(['t1', 't2'])
    expect(route?.points).toEqual([{ x: 0.5, y: 2 }, { x: 3.5, y: 3.5 }])
  })

  it('falls back to straight-line when trays exist but are too far from the racks', () => {
    const farTray1: FloorEquip = { id: 't1', kind: 'CABLE_TRAY', name: 't1', x: 15, y: 15, w: 2, h: 1, rotation: 0, cablePath: 'underfloor' }
    const farTray2: FloorEquip = { id: 't2', kind: 'CABLE_TRAY', name: 't2', x: 17, y: 15, w: 2, h: 1, rotation: 0, cablePath: 'underfloor' }
    const project = baseProject({ racks: [rackA, rackB], devices: [devA, devB], equips: [farTray1, farTray2] })
    const result = calcCableLength(project, devA, devB)
    expect(result.routed).toBe(false)
  })
})
