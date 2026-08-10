import Dexie, { Table } from 'dexie'
import type { Asset, FloorProject, DeviceSpec } from '@/types'

export interface DeviceImage {
  id: string
  name: string
  dataUrl: string  // base64 data URL
  createdAt: string
}

export class DCD3Database extends Dexie {
  projects!: Table<FloorProject, string>
  assets!: Table<Asset, string>
  deviceLibrary!: Table<DeviceSpec & { id: string }, string>
  deviceImages!: Table<DeviceImage, string>

  constructor() {
    super('DCD3DB')
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      assets: 'id, assetNumber, deviceId, status, department, owner',
      deviceLibrary: 'id, category, manufacturer, model',
    })
    this.version(2).stores({
      projects: 'id, name, updatedAt',
      assets: 'id, assetNumber, deviceId, status, department, owner',
      deviceLibrary: 'id, category, manufacturer, model',
      deviceImages: 'id, name, createdAt',
    })
  }
}

export const db = new DCD3Database()

// ── JSON export / import (평면도 + 라이브러리 + 자산 통합) ───
export async function exportToJson(projectId: string): Promise<string> {
  const project = await db.projects.get(projectId)
  const deviceLibrary = await db.deviceLibrary.toArray()
  return JSON.stringify({ version: 4, project, deviceLibrary }, null, 2)
}

export async function importFromJson(json: string): Promise<FloorProject | null> {
  const data = JSON.parse(json)
  let project: FloorProject | null = null
  if (data.version === 1) {
    project = {
      id: 'project-' + Date.now(),
      name: data.projectName || '가져온 전산실',
      floorCols: data.floorCols,
      floorRows: data.floorRows,
      walls: data.walls || [],
      doors: data.doors || [],
      columns: data.columns || [],
      pdus: data.pdus || [],
      racks: (data.racks || []).map((r: any) => ({ tileW: 1, tileD: 2, ...r })),
      devices: data.devices || [],
      equips: data.equips || [],
      assets: data.assets || [],
      connections: data.connections || [],
      updatedAt: new Date().toISOString(),
    }
  } else if (data.version === 2 && data.project) {
    project = { equips: [], assets: data.assets || [], connections: [], ...data.project } as FloorProject
  } else if ((data.version === 3 || data.version === 4) && data.project) {
    project = { equips: [], assets: [], connections: [], ...data.project } as FloorProject
  }
  if (project) project.connections = project.connections ?? []
  if (project) await db.projects.put(project)
  // 라이브러리 복원 (v4)
  if (data.deviceLibrary?.length) await db.deviceLibrary.bulkPut(data.deviceLibrary)
  return project
}

// ── CSV 자산목록 export ───────────────────────────────────────
const CSV_HEADERS = [
  'assetNumber','serial','manufacturer','model','serverName','hostname','ip',
  'category','uHeight','depth','weight','power','ports',
  'purchaseDate','warranty','status','department','owner','notes','deviceId'
]

export function exportAssetsToCSV(assets: import('@/types').Asset[]): string {
  const escape = (v: unknown) => {
    const s = String(v ?? '')
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = [
    CSV_HEADERS.join(','),
    ...assets.map(a => CSV_HEADERS.map(h => escape(a[h as keyof typeof a])).join(','))
  ]
  return rows.join('\r\n')
}

export function importAssetsFromCSV(csv: string): Omit<import('@/types').Asset, 'id'>[] {
  const lines = csv.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return []
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  return lines.slice(1).map(line => {
    const vals = line.match(/("(?:[^"]|"")*"|[^,]*)/g)?.map(v =>
      v.startsWith('"') ? v.slice(1, -1).replace(/""/g, '"') : v
    ) ?? []
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => { obj[h] = vals[i] ?? '' })
    return {
      assetNumber: obj.assetNumber || '',
      serial: obj.serial || '',
      manufacturer: obj.manufacturer || '',
      model: obj.model || '',
      serverName: obj.serverName || undefined,
      hostname: obj.hostname || undefined,
      ip: obj.ip || undefined,
      category: (obj.category as any) || undefined,
      uHeight: obj.uHeight ? Number(obj.uHeight) : undefined,
      depth: obj.depth ? Number(obj.depth) : undefined,
      weight: obj.weight ? Number(obj.weight) : undefined,
      power: obj.power ? Number(obj.power) : undefined,
      ports: obj.ports ? Number(obj.ports) : undefined,
      purchaseDate: obj.purchaseDate || '',
      warranty: obj.warranty || '',
      status: (obj.status as any) || '운영',
      department: obj.department || '',
      owner: obj.owner || '',
      notes: obj.notes || undefined,
      deviceId: obj.deviceId || null,
    }
  })
}

// ── 케이블 시트 CSV export ──────────────────────────────────
const CABLE_HEADERS = [
  'fromAsset', 'fromPort', 'toAsset', 'toPort', 'cableType',
  'lengthM', 'wasteM', 'routed',
]

export function exportConnectionsToCSV(
  connections: import('@/types').Connection[],
  assets: import('@/types').Asset[],
): string {
  const escape = (v: unknown) => {
    const s = String(v ?? '')
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }
  const assetLabel = (id: string) => assets.find(a => a.id === id)?.assetNumber ?? id
  const rows = [
    CABLE_HEADERS.join(','),
    ...connections.map(c => [
      assetLabel(c.assetA), c.portA + 1, assetLabel(c.assetB), c.portB + 1, c.cableType,
      (c.stockMm / 1000).toFixed(1), (c.wasteMm / 1000).toFixed(1), c.routed ? '배선' : '미배선',
    ].map(escape).join(','))
  ]
  return rows.join('\r\n')
}

// ── 장비 라이브러리 CSV export / import ──────────────────────
const LIB_HEADERS = ['id','category','manufacturer','model','u','depth','weight','power','ports']

export function exportLibraryToCSV(specs: (import('@/types').DeviceSpec & { id: string })[]): string {
  const escape = (v: unknown) => {
    const s = String(v ?? '')
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [
    LIB_HEADERS.join(','),
    ...specs.map(s => LIB_HEADERS.map(h => escape(s[h as keyof typeof s])).join(','))
  ].join('\r\n')
}

export async function importLibraryFromCSV(csv: string): Promise<number> {
  const lines = csv.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return 0
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  const specs = lines.slice(1).map(line => {
    const vals = line.match(/("(?:[^"]|"")*"|[^,]*)/g)?.map(v =>
      v.startsWith('"') ? v.slice(1, -1).replace(/""/g, '"') : v
    ) ?? []
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => { obj[h] = vals[i] ?? '' })
    return {
      id: obj.id || 'spec-' + Date.now().toString(36) + Math.random().toString(36).slice(2,5),
      category: (obj.category as any) || 'Server',
      manufacturer: obj.manufacturer || '',
      model: obj.model || '',
      u: Number(obj.u) || 1,
      depth: Number(obj.depth) || 500,
      weight: Number(obj.weight) || 10,
      power: Number(obj.power) || 300,
      ports: Number(obj.ports) || 0,
      frontImageUrl: '',
    }
  }).filter(s => s.manufacturer && s.model)
  if (specs.length) await db.deviceLibrary.bulkPut(specs)
  return specs.length
}

// ── Seed default device library ───────────────────────────────
export async function seedDeviceLibrary(): Promise<void> {
  const count = await db.deviceLibrary.count()
  if (count > 0) return

  const specs: (DeviceSpec & { id: string })[] = [
    // Servers
    { id: 'spec-1', category: 'Server', manufacturer: 'Dell', model: 'PowerEdge R750 (2U)', u: 2, depth: 780, weight: 28, power: 750, ports: 4, frontImageUrl: '' },
    { id: 'spec-2', category: 'Server', manufacturer: 'Dell', model: 'PowerEdge R760 (2U)', u: 2, depth: 800, weight: 30, power: 850, ports: 4, frontImageUrl: '' },
    { id: 'spec-3', category: 'Server', manufacturer: 'HPE', model: 'ProLiant DL360 (1U)', u: 1, depth: 730, weight: 16, power: 500, ports: 4, frontImageUrl: '' },
    { id: 'spec-4', category: 'Server', manufacturer: 'HPE', model: 'ProLiant DL380 (2U)', u: 2, depth: 787, weight: 32, power: 800, ports: 4, frontImageUrl: '' },
    { id: 'spec-5', category: 'Server', manufacturer: 'Supermicro', model: 'GPU Server (4U)', u: 4, depth: 900, weight: 55, power: 2200, ports: 2, frontImageUrl: '' },
    { id: 'spec-6', category: 'Server', manufacturer: 'Lenovo', model: 'ThinkSystem SR650 (2U)', u: 2, depth: 762, weight: 30, power: 750, ports: 4, frontImageUrl: '' },
    // Network
    { id: 'spec-7', category: 'Network', manufacturer: 'Cisco', model: 'Catalyst 9300 48P (1U)', u: 1, depth: 460, weight: 9, power: 300, ports: 48, frontImageUrl: '' },
    { id: 'spec-8', category: 'Network', manufacturer: 'Arista', model: '7050X Switch (1U)', u: 1, depth: 500, weight: 8, power: 250, ports: 32, frontImageUrl: '' },
    { id: 'spec-9', category: 'Network', manufacturer: 'Cisco', model: 'Nexus 9000 (2U)', u: 2, depth: 600, weight: 22, power: 650, ports: 64, frontImageUrl: '' },
    { id: 'spec-10', category: 'Network', manufacturer: 'Juniper', model: 'QFX5120 (1U)', u: 1, depth: 520, weight: 9, power: 300, ports: 48, frontImageUrl: '' },
    // Storage
    { id: 'spec-11', category: 'Storage', manufacturer: 'Dell', model: 'PowerVault ME5 (2U)', u: 2, depth: 600, weight: 24, power: 400, ports: 4, frontImageUrl: '' },
    { id: 'spec-12', category: 'Storage', manufacturer: 'NetApp', model: 'FAS2820 (2U)', u: 2, depth: 700, weight: 38, power: 700, ports: 4, frontImageUrl: '' },
    { id: 'spec-13', category: 'Storage', manufacturer: 'NetApp', model: 'AFF A400 (4U)', u: 4, depth: 700, weight: 45, power: 900, ports: 8, frontImageUrl: '' },
    { id: 'spec-14', category: 'Storage', manufacturer: 'Pure Storage', model: 'FlashArray //X50 (3U)', u: 3, depth: 700, weight: 40, power: 800, ports: 4, frontImageUrl: '' },
    // Backup
    { id: 'spec-15', category: 'Backup', manufacturer: 'Dell', model: 'PowerProtect DD3300 (2U)', u: 2, depth: 600, weight: 22, power: 500, ports: 4, frontImageUrl: '' },
    { id: 'spec-16', category: 'Backup', manufacturer: 'Veeam', model: 'Backup Appliance (1U)', u: 1, depth: 500, weight: 15, power: 300, ports: 4, frontImageUrl: '' },
    { id: 'spec-17', category: 'Backup', manufacturer: 'Veritas', model: 'NetBackup 5250 (2U)', u: 2, depth: 700, weight: 28, power: 600, ports: 4, frontImageUrl: '' },
    // Power
    { id: 'spec-18', category: 'Power', manufacturer: 'APC', model: 'Smart-UPS RT 10kVA (4U)', u: 4, depth: 700, weight: 80, power: 0, ports: 0, frontImageUrl: '' },
    { id: 'spec-19', category: 'Power', manufacturer: 'Eaton', model: '9PX 11000i (6U)', u: 6, depth: 720, weight: 105, power: 0, ports: 0, frontImageUrl: '' },
    // PDU (Rack)
    { id: 'spec-20', category: 'PDU', manufacturer: 'APC', model: 'Rack PDU 2G 32A (1U)', u: 1, depth: 100, weight: 5, power: 0, ports: 24, frontImageUrl: '' },
    { id: 'spec-21', category: 'PDU', manufacturer: 'Raritan', model: 'PX3 Smart PDU (1U)', u: 1, depth: 180, weight: 9, power: 0, ports: 24, frontImageUrl: '' },
  ]

  await db.deviceLibrary.bulkPut(specs)
}
