// 케이블링(포트/커넥션) 순수함수 모음.
// Scene3D/UI 어디에도 의존하지 않는다 — 길이계산·라우팅 버그가 3D 렌더링 뒤에
// 숨어 조용히 틀리는 걸 막기 위해 여기만 따로 뗀 것(cabling.test.ts 참고).
import type { Port, PortType, PortGroup, CableType, FloorProject, Rack, Device, Asset, FloorEquip } from '@/types'

// ── 상수 ────────────────────────────────────────────────────
export const U_MM = 44.45              // 1U 높이(mm), 표준 랙 유닛
export const SLACK_PCT = 0.15          // 실무 여유율 15%
export const MIN_CABLE_MM = 300        // 최소 패치케이블 길이(동일 위치 랙 등 거리≈0 방어)
export const STANDARD_LENGTHS_M = [1, 2, 3, 5, 10] as const
export const TRAY_ADJACENCY_TOL = 0.4  // 타일 단위 — 트레이끼리 '닿아있다' 판정 허용오차
export const MAX_TRAY_DROP_TILES = 3   // 랙에서 트레이까지 '가깝다' 판정 최대 거리(타일)

import { TILE_MM } from './utils'
export { TILE_MM }

// ── 포트 타입 카탈로그 ──────────────────────────────────────
export const PORT_TYPES: PortType[] = [
  'RJ45', 'SFP+', 'SFP', 'LC-Fiber', 'SC-Fiber',
  'FC-8G', 'FC-16G', 'FC-32G',
  'Power-C13', 'Power-C14', 'Power-C19', 'Power-C20',
]

// LAN(이더넷)용 포트인지 FC(Fibre Channel, SAN)용 포트인지 — 케이블링 리스트 필터/표시에 사용
export function portFamily(type: PortType): 'LAN' | 'FC' | 'Power' {
  if (type.startsWith('FC-')) return 'FC'
  if (type.startsWith('Power-')) return 'Power'
  return 'LAN'
}

// 케이블링 화면·시트에서 자산을 가리킬 때 쓰는 이름 — 자산번호보다 서버명/호스트명이
// 실무에서 더 유용하므로 우선한다. 둘 다 있으면 "서버명(호스트명)", 하나만 있으면 그것,
// 둘 다 비어있으면(구자산·네트워크장비 등) 자산번호로 대체한다.
export function assetDisplayName(asset: Pick<Asset, 'assetNumber' | 'serverName' | 'hostname'> | undefined): string {
  if (!asset) return ''
  if (asset.serverName && asset.hostname) return `${asset.serverName}(${asset.hostname})`
  return asset.serverName || asset.hostname || asset.assetNumber
}

export const CABLE_TYPES: CableType[] = ['UTP-Cat5', 'UTP-Cat6', 'UTP-Cat6a', 'Fiber-OM2', 'Fiber-OM3', 'Fiber-OM4', 'DAC', 'AOC', 'Power-Cord']

// 케이블타입별 표시 색상 — 케이블 시트 배지와 3D 뷰 양쪽에서 공유(각자 CSS문자열/THREE hex로 변환해서 씀).
// OM2/OM3/OM4는 실무 광케이블 자켓 색상 규격(OM2=주황, OM3=아쿠아, OM4=에리카바이올렛)을 그대로 따른다.
export const CABLE_TYPE_COLOR: Record<CableType, string> = {
  'UTP-Cat5': '#9ca3af',
  'UTP-Cat6': '#2563eb',
  'UTP-Cat6a': '#1d4ed8',
  'Fiber-OM2': '#f97316',
  'Fiber-OM3': '#06b6d4',
  'Fiber-OM4': '#8b5cf6',
  'DAC': '#111827',
  'AOC': '#14b8a6',
  'Power-Cord': '#374151',
}

// 포트 타입 조합 → 추천 케이블 타입. 짝이 안 맞으면(예: RJ45↔SFP+) null — 강제 추천하지 않는다.
export function suggestCableType(a: PortType, b: PortType): CableType | null {
  const pair = [a, b].sort().join('|')
  const TABLE: Record<string, CableType> = {
    'RJ45|RJ45': 'UTP-Cat6a',
    'SFP+|SFP+': 'DAC',
    'SFP|SFP': 'DAC',
    'LC-Fiber|LC-Fiber': 'Fiber-OM4',
    'SC-Fiber|SC-Fiber': 'Fiber-OM3',
    'LC-Fiber|SC-Fiber': 'Fiber-OM3',
    'FC-8G|FC-8G': 'Fiber-OM3',
    'FC-16G|FC-16G': 'Fiber-OM3',
    'FC-32G|FC-32G': 'Fiber-OM4',
    'Power-C13|Power-C14': 'Power-Cord',
    'Power-C19|Power-C20': 'Power-Cord',
  }
  return TABLE[pair] ?? null
}

// ── 포트 배열 생성/재조정 ───────────────────────────────────
export function generatePorts(count: number, type: PortType = 'RJ45'): Port[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => ({ index: i, type, used: false }))
}

// 라이브러리 스펙의 portGroups(타입별 개수)로부터 실제 포트 배열을 만든다.
// 예: [{type:'RJ45',count:48},{type:'SFP+',count:4}] → RJ45 48개 + SFP+ 4개가 순서대로 이어진 52개 배열.
export function generatePortsFromGroups(groups: PortGroup[]): Port[] {
  const ports: Port[] = []
  for (const g of groups) {
    for (let i = 0; i < Math.max(0, g.count); i++) ports.push({ index: ports.length, type: g.type, used: false })
  }
  return ports
}

export type ReconcileResult =
  | { ok: true; portList: Port[] }
  | { ok: false; reason: string; minAllowed: number }

// ports(개수) 변경 시 portList를 맞춘다. 늘리면 빈 포트를 채워 추가하고,
// 줄이면 사용 중인 포트가 잘려나가지 않는 선까지만 허용한다(그 이하는 차단).
export function reconcilePortList(existing: Port[] | undefined, newCount: number, defaultType: PortType = 'RJ45'): ReconcileResult {
  const cur = existing ?? []
  if (newCount >= cur.length) {
    const grown = cur.slice()
    for (let i = cur.length; i < newCount; i++) grown.push({ index: i, type: defaultType, used: false })
    return { ok: true, portList: grown }
  }
  // 축소: newCount 이상 인덱스 중 사용중인 포트가 있으면 차단
  const highestUsed = cur.reduce((max, p) => (p.used ? Math.max(max, p.index) : max), -1)
  if (highestUsed >= newCount) {
    return { ok: false, reason: `포트 ${highestUsed + 1}번이 이미 연결되어 있어 ${newCount}개로 줄일 수 없습니다.`, minAllowed: highestUsed + 1 }
  }
  return { ok: true, portList: cur.slice(0, newCount) }
}

// ── 위치 해석 ───────────────────────────────────────────────
export interface Point3 { x: number; y: number; z: number } // mm 단위, z=수직(U 높이)

export function devicePosition(project: FloorProject, device: Device): Point3 | null {
  const rack = project.racks.find(r => r.id === device.rackId)
  if (!rack) return null
  return { x: rack.x * TILE_MM, y: rack.y * TILE_MM, z: device.uStart * U_MM }
}

function dist3(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

// 90°/270° 회전된 설비는 중심은 그대로지만 화면상 폭/높이가 뒤바뀐다(Properties.tsx의
// rotateEquipFlush와 동일한 판정). 인접성 판정에 미회전 w/h를 그대로 쓰면 코너를 돌기 위해
// 회전시켜 맞닿아 있는 트레이도 안 이어진 것으로 오판해 라우팅이 통째로 실패한다.
function rotatedBox(e: FloorEquip): { x: number; y: number; w: number; h: number } {
  const swapped = (((e.rotation % 180) + 180) % 180) === 90
  const w = swapped ? e.h : e.w, h = swapped ? e.w : e.h
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

// ── 트레이 인접 그래프 (기하학적 자동 추론) ───────────────────
// Scene3D의 문-벽 인접 판정(중심점-직선 거리 임계값)과 같은 방식으로,
// 두 트레이 사각형이 TRAY_ADJACENCY_TOL 타일 이내로 겹치거나 맞닿으면 '연결됨'으로 본다.
function rectsAdjacent(a: FloorEquip, b: FloorEquip, tol: number): boolean {
  const ra = rotatedBox(a), rb = rotatedBox(b)
  const ax2 = ra.x + ra.w, ay2 = ra.y + ra.h
  const bx2 = rb.x + rb.w, by2 = rb.y + rb.h
  const gapX = Math.max(ra.x - bx2, rb.x - ax2, 0)
  const gapY = Math.max(ra.y - by2, rb.y - ay2, 0)
  return gapX <= tol && gapY <= tol
}

export function buildTrayGraph(equips: FloorEquip[]): Map<string, string[]> {
  const trays = equips.filter(e => e.kind === 'CABLE_TRAY')
  const adj = new Map<string, string[]>()
  trays.forEach(t => adj.set(t.id, []))
  for (let i = 0; i < trays.length; i++) {
    for (let j = i + 1; j < trays.length; j++) {
      const a = trays[i], b = trays[j]
      if (a.cablePath !== b.cablePath) continue // overhead/underfloor는 서로 안 이어짐
      if (rectsAdjacent(a, b, TRAY_ADJACENCY_TOL)) {
        adj.get(a.id)!.push(b.id)
        adj.get(b.id)!.push(a.id)
      }
    }
  }
  return adj
}

function nearestTray(trays: FloorEquip[], point: { x: number; y: number }, pathType: 'overhead' | 'underfloor'): { tray: FloorEquip; distTiles: number } | null {
  let best: { tray: FloorEquip; distTiles: number } | null = null
  for (const t of trays) {
    if (t.cablePath !== pathType) continue
    const cx = t.x + t.w / 2, cy = t.y + t.h / 2
    const d = Math.hypot(point.x - cx, point.y - cy)
    if (!best || d < best.distTiles) best = { tray: t, distTiles: d }
  }
  return best
}

function bfsPath(adj: Map<string, string[]>, start: string, end: string): string[] | null {
  if (start === end) return [start]
  const visited = new Set([start])
  const queue: string[][] = [[start]]
  while (queue.length) {
    const path = queue.shift()!
    const last = path[path.length - 1]
    for (const next of adj.get(last) ?? []) {
      if (visited.has(next)) continue
      if (next === end) return [...path, next]
      visited.add(next)
      queue.push([...path, next])
    }
  }
  return null
}

function trayPathLengthMm(trays: FloorEquip[], ids: string[]): number {
  let mm = 0
  for (let i = 0; i < ids.length - 1; i++) {
    const a = trays.find(t => t.id === ids[i])!, b = trays.find(t => t.id === ids[i + 1])!
    mm += Math.hypot((a.x - b.x), (a.y - b.y)) * TILE_MM
  }
  return mm
}

const TRAY_HEIGHT_MM: Record<'overhead' | 'underfloor', number> = {
  underfloor: -727,  // Scene3D.tsx의 y=-0.727 (미터→mm)
  overhead: 3200,    // Scene3D.tsx의 y=3.2
}

export interface TrayRoute {
  pathType: 'overhead' | 'underfloor'
  trayIds: string[]
  points: { x: number; y: number }[]  // 타일 단위 트레이 중심점, 진입 → 진출 순서
  entryDistTiles: number
  exitDistTiles: number
}

// A→B를 실제로 이어주는 트레이 경로(overhead 우선, 안 되면 underfloor)를 찾는다. 길이 계산과
// 3D 렌더러(Scene3D)가 이 결과를 그대로 공유해야 "계산은 라우팅됐다는데 그림은 트레이를
// 안 따라가고 랙-랙 직선"처럼 서로 어긋나지 않는다.
export function findTrayRoute(equips: FloorEquip[], tileA: { x: number; y: number }, tileB: { x: number; y: number }): TrayRoute | null {
  const trays = equips.filter(e => e.kind === 'CABLE_TRAY')
  const adj = buildTrayGraph(equips)
  for (const pathType of ['overhead', 'underfloor'] as const) {
    const entry = nearestTray(trays, tileA, pathType)
    const exit = nearestTray(trays, tileB, pathType)
    if (!entry || !exit) continue
    if (entry.distTiles > MAX_TRAY_DROP_TILES || exit.distTiles > MAX_TRAY_DROP_TILES) continue
    const trayIds = bfsPath(adj, entry.tray.id, exit.tray.id)
    if (!trayIds) continue
    const points = trayIds.map(id => {
      const t = trays.find(x => x.id === id)!
      return { x: t.x + t.w / 2, y: t.y + t.h / 2 }
    })
    return { pathType, trayIds, points, entryDistTiles: entry.distTiles, exitDistTiles: exit.distTiles }
  }
  return null
}

// ── 길이 계산 파이프라인 ────────────────────────────────────
export interface LengthResult {
  computedMm: number
  stockMm: number
  wasteMm: number
  routed: boolean
}

export function calcCableLength(project: FloorProject, deviceA: Device, deviceB: Device): LengthResult {
  const posA = devicePosition(project, deviceA)
  const posB = devicePosition(project, deviceB)
  if (!posA || !posB) {
    // 랙 없는 장비 — 호출부(store)에서 이미 막았어야 하는 상태. 방어적으로 최소값 반환.
    return finalize(MIN_CABLE_MM, false)
  }

  // 트레이 좌표는 타일 단위이므로 posA/posB(mm)도 타일 단위로 변환해 비교한다.
  const tileA = { x: posA.x / TILE_MM, y: posA.y / TILE_MM }
  const tileB = { x: posB.x / TILE_MM, y: posB.y / TILE_MM }
  const route = findTrayRoute(project.equips, tileA, tileB)
  if (route) {
    const trayH = TRAY_HEIGHT_MM[route.pathType]
    const dropA = Math.hypot(route.entryDistTiles * TILE_MM, trayH - posA.z)
    const dropB = Math.hypot(route.exitDistTiles * TILE_MM, trayH - posB.z)
    const trays = project.equips.filter(e => e.kind === 'CABLE_TRAY')
    const spine = trayPathLengthMm(trays, route.trayIds)
    return finalize(dropA + spine + dropB, true)
  }

  // 라우팅 실패 — 직선 폴백 + 미배선 표시
  return finalize(dist3(posA, posB), false)
}

function finalize(rawMm: number, routed: boolean): LengthResult {
  const withSlack = Math.max(rawMm * (1 + SLACK_PCT), MIN_CABLE_MM)
  const stockMm = roundToStockLength(withSlack)
  return { computedMm: Math.round(withSlack), stockMm, wasteMm: stockMm - Math.round(withSlack), routed }
}

// 표준 재고 길이(1/2/3/5/10m)로 올림. 10m 초과 시 5m 단위로 올림.
export function roundToStockLength(mm: number): number {
  for (const m of STANDARD_LENGTHS_M) {
    if (mm <= m * 1000) return m * 1000
  }
  return Math.ceil(mm / 5000) * 5000
}

// ── 랙 배치 여부 검증 ───────────────────────────────────────
export function isRackMounted(asset: Asset, devices: Device[]): boolean {
  return !!asset.deviceId && devices.some(d => d.id === asset.deviceId)
}
