// ── Geometry ────────────────────────────────────────────────
export interface Wall   { id: string; x1: number; y1: number; x2: number; y2: number; color?: string }
export type DoorType = '유리문' | '철문' | '나무문'
export interface Door   { id: string; x: number; y: number; w: number; h: number; rotation?: number; doorType?: DoorType; color?: string }
export interface Column { id: string; x: number; y: number; size: number; color?: string }
export interface Pdu    { id: string; x: number; y: number; w: number; h: number; rotation: number; name: string }

// ── Rack ─────────────────────────────────────────────────────
export type RackType = '서버랙' | '네트워크랙' | '통신랙' | '오픈랙'

export interface Rack {
  id: string
  name: string
  x: number; y: number
  rotation: number
  tileW: number; tileD: number
  u: number
  rackType?: RackType
  width: number; depth: number
  weightCap: number; powerCap: number; coolingCap: number
  color?: string
}

// ── Device (installed in rack) ────────────────────────────────
export type DeviceCategory = 'Server' | 'Network' | 'Storage' | 'Backup' | 'Power' | 'PDU'

export interface Device {
  id: string
  rackId: string
  uStart: number
  uHeight: number
  name: string
  category: DeviceCategory
  manufacturer: string
  model: string
  width: number; depth: number
  weight: number; power: number; ports: number
  /** Front panel image URL (fetched from vendor/community sources) */
  frontImageUrl?: string
}

// ── Device library spec ───────────────────────────────────────
export interface DeviceSpec {
  category: DeviceCategory
  manufacturer: string
  model: string
  u: number
  depth: number
  weight: number
  power: number
  ports: number
  frontImageUrl?: string
}

// ── Asset (IT asset register) ─────────────────────────────────
export type AssetStatus = '운영' | '점검' | '미사용' | '폐기'

export interface Asset {
  id: string
  assetNumber: string
  deviceId: string | null
  serial: string
  manufacturer: string
  model: string
  purchaseDate: string
  warranty: string
  status: AssetStatus
  department: string
  owner: string
  notes?: string
  serverName?: string
  hostname?: string
  ip?: string
  // 랙 장착에 필요한 스펙 (DeviceSpec에서 복사)
  category?: DeviceCategory
  uHeight?: number
  depth?: number
  weight?: number
  power?: number
  ports?: number
  portList?: Port[]  // ports(개수)로부터 생성되는 개별 포트 배열 — 케이블 연결의 실제 대상
  frontImageUrl?: string
}

// ── Cabling ─────────────────────────────────────────────────
export type PortType = 'RJ45' | 'SFP+' | 'SFP' | 'LC-Fiber' | 'SC-Fiber' | 'Power-C13' | 'Power-C14' | 'Power-C19' | 'Power-C20'

export interface Port {
  index: number   // 0-based, Asset.portList 내 위치
  type: PortType
  used: boolean
}

export type CableType = 'UTP-Cat6' | 'UTP-Cat6a' | 'Fiber-OM3' | 'Fiber-OM4' | 'DAC' | 'AOC' | 'Power-Cord'

export interface Connection {
  id: string
  assetA: string; portA: number
  assetB: string; portB: number
  cableType: CableType
  computedMm: number  // 라우팅 결과 원시 계산 길이(슬랙 포함, 반올림 전)
  stockMm: number     // 표준 재고 길이로 반올림한 구매 기준 길이
  wasteMm: number      // stockMm - computedMm
  routed: boolean       // true = 트레이 경로로 라우팅됨, false = 직선 폴백(미배선)
}

// ── Special equipment (floor-standing) ───────────────────────
export type EquipKind = 'CRAC' | 'UPS' | 'CABLE_TRAY' | 'PDU' | 'FIRE_SUPPRESSION' | 'DESK' | 'WALL_TV'

export interface FloorEquip {
  id: string
  kind: EquipKind
  name: string
  x: number; y: number
  w: number; h: number
  rotation: number
  /** CABLE_TRAY 전용: 'overhead' | 'underfloor' */
  cablePath?: 'overhead' | 'underfloor'
  color?: string
}

// ── Floor project ─────────────────────────────────────────────
export interface FloorProject {
  id: string
  name: string
  floorCols: number
  floorRows: number
  walls: Wall[]
  doors: Door[]
  columns: Column[]
  pdus: Pdu[]
  racks: Rack[]
  devices: Device[]
  equips: FloorEquip[]
  assets: Asset[]
  connections: Connection[]
  updatedAt: string
}

// ── UI state ──────────────────────────────────────────────────
export type AppMode   = '2d' | '3d' | 'asset' | 'cabling'
export type EditTool  = 'wall' | 'door' | 'column' | 'rack' | 'pdu' | 'equip' | null
export type SelectType = 'rack' | 'wall' | 'door' | 'column' | 'pdu' | 'equip' | 'connection' | null
