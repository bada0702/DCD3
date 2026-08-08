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

// ── JSON export / import ──────────────────────────────────────
export async function exportToJson(projectId: string): Promise<string> {
  const project = await db.projects.get(projectId)
  const assets = await db.assets.toArray()
  return JSON.stringify({ version: 2, project, assets }, null, 2)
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
      updatedAt: new Date().toISOString(),
    }
    await db.projects.put(project)
    if (data.assets?.length) await db.assets.bulkPut(data.assets)
  } else if (data.version === 2 && data.project) {
    // ensure equips exists for older v2 files
    project = { equips: [], ...data.project } as FloorProject
    await db.projects.put(project!)
    if (data.assets?.length) await db.assets.bulkPut(data.assets)
  }
  return project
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
