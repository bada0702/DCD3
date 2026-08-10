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
  frontImageUrl?: string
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
  updatedAt: string
}

// ── UI state ──────────────────────────────────────────────────
export type AppMode   = '2d' | '3d' | 'asset'
export type EditTool  = 'wall' | 'door' | 'column' | 'rack' | 'pdu' | 'equip' | null
export type SelectType = 'rack' | 'wall' | 'door' | 'column' | 'pdu' | 'equip' | null
