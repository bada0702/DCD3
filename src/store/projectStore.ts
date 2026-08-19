import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { db } from '@/db/db'
import { generatePorts, generatePortsFromGroups, reconcilePortList, calcCableLength, isRackMounted } from '@/lib/cabling'
import type {
  FloorProject, Wall, Door, Column, Pdu, Rack, Device, FloorEquip, Asset,
  Connection, CableType, AppMode, EditTool, SelectType, PortGroup, PortType
} from '@/types'

const TILE_MM = 600

function uid(prefix: string) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}` }
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)) }

interface Selection { type: SelectType; id: string | null }

interface ProjectState {
  // Project
  project: FloorProject | null
  isDirty: boolean
  // UI
  mode: AppMode
  editTool: EditTool
  selection: Selection
  rackModalId: string | null
  // Actions
  loadProject: (id: string) => Promise<void>
  newProject: (name?: string) => Promise<FloorProject>
  saveProject: () => Promise<void>
  saveProjectAs: (name: string) => Promise<FloorProject>
  renameProject: (name: string) => void
  setMode: (mode: AppMode) => void
  setTool: (tool: EditTool) => void
  select: (type: SelectType, id: string | null) => void
  openRackModal: (rackId: string) => void
  closeRackModal: () => void
  // Floor mutations
  addWall: (wall: Omit<Wall,'id'>) => void
  updateWall: (id: string, patch: Partial<Wall>) => void
  removeWall: (id: string) => void
  addDoor: (door: Omit<Door,'id'>) => void
  updateDoor: (id: string, patch: Partial<Door>) => void
  removeDoor: (id: string) => void
  addColumn: (col: Omit<Column,'id'>) => void
  updateColumn: (id: string, patch: Partial<Column>) => void
  removeColumn: (id: string) => void
  addPdu: (pdu: Omit<Pdu,'id'>) => void
  updatePdu: (id: string, patch: Partial<Pdu>) => void
  removePdu: (id: string) => void
  addRack: (rack: Omit<Rack,'id'>) => void
  updateRack: (id: string, patch: Partial<Rack>) => void
  removeRack: (id: string) => void
  addDevice: (device: Omit<Device,'id'>) => void
  updateDevice: (id: string, patch: Partial<Device>) => void
  removeDevice: (id: string) => void
  addEquip: (equip: Omit<FloorEquip,'id'>) => void
  updateEquip: (id: string, patch: Partial<FloorEquip>) => void
  removeEquip: (id: string) => void
  setFloorSize: (cols: number, rows: number) => void
  // Asset CRUD (stored inside project)
  // portGroups를 넘기면 타입별로 섞인 portList를 생성하고, 없으면 ports개 전부 RJ45로 생성(구버전 호환)
  addAsset: (asset: Omit<Asset,'id'>, portGroups?: PortGroup[]) => Asset
  updateAsset: (id: string, patch: Partial<Asset>) => { ok: boolean; reason?: string }
  updatePortType: (assetId: string, portIndex: number, type: PortType) => void
  deleteAsset: (id: string) => void
  getByDeviceId: (deviceId: string) => Asset | undefined
  // Cabling
  addConnection: (assetAId: string, portA: number, assetBId: string, portB: number, cableType: CableType) => { ok: boolean; reason?: string; connection?: Connection }
  updateConnection: (id: string, patch: Partial<Pick<Connection, 'cableType' | 'portA' | 'portB'>>) => { ok: boolean; reason?: string }
  removeConnection: (id: string) => void
}

function blankProject(name = '새 전산실'): FloorProject {
  const id = uid('project')
  return {
    id, name,
    floorCols: 12, floorRows: 12,
    walls: [
      { id: 'w-n', x1: 0, y1: 0, x2: 12, y2: 0 },
      { id: 'w-s', x1: 0, y1: 12, x2: 12, y2: 12 },
      { id: 'w-w', x1: 0, y1: 0, x2: 0, y2: 12 },
      { id: 'w-e', x1: 12, y1: 0, x2: 12, y2: 12 },
    ],
    doors: [], columns: [], pdus: [], racks: [], devices: [], equips: [], assets: [], connections: [],
    updatedAt: new Date().toISOString(),
  }
}

// routed/길이는 addConnection 시점에 한 번만 계산돼 커넥션에 캐싱된다. 케이블트레이나 랙
// 위치가 나중에 바뀌어도 기존 커넥션은 갱신되지 않아 3D뷰가 계속 미배선(빨강)으로 남으므로,
// 라우팅에 영향을 주는 변경(트레이/랙 변경) 뒤에는 이 함수로 전체를 다시 계산해야 한다.
function recalcConnections(s: { project: FloorProject | null }) {
  if (!s.project) return
  const project = s.project
  for (const conn of project.connections) {
    const assetA = project.assets.find(a => a.id === conn.assetA)
    const assetB = project.assets.find(a => a.id === conn.assetB)
    const deviceA = project.devices.find(d => d.id === assetA?.deviceId)
    const deviceB = project.devices.find(d => d.id === assetB?.deviceId)
    if (!deviceA || !deviceB) continue
    Object.assign(conn, calcCableLength(project, deviceA, deviceB))
  }
}

// 자산이 사라지거나(deleteAsset) 랙에서 빠질 때(removeDevice/removeRack) 그 자산이 걸린
// 커넥션을 정리한다. 상대편 포트도 함께 비워줘야 "이미 사용중"으로 영구히 남지 않는다.
function cascadeRemoveAssetConnections(s: { project: FloorProject | null }, assetId: string) {
  if (!s.project) return
  const toRemove = s.project.connections.filter(c => c.assetA === assetId || c.assetB === assetId)
  if (!toRemove.length) return
  for (const c of toRemove) {
    const other = c.assetA === assetId ? { id: c.assetB, port: c.portB } : { id: c.assetA, port: c.portA }
    const otherAsset = s.project.assets.find(a => a.id === other.id)
    if (otherAsset?.portList?.[other.port]) otherAsset.portList[other.port].used = false
  }
  s.project.connections = s.project.connections.filter(c => c.assetA !== assetId && c.assetB !== assetId)
}

// 장비가 랙에서 빠질 때(제거/랙삭제) 연결된 자산을 미배치로 되돌리고 그 자산의 커넥션을 정리한다.
function unmountDeviceCascade(s: { project: FloorProject | null }, deviceId: string) {
  if (!s.project) return
  const asset = s.project.assets.find(a => a.deviceId === deviceId)
  if (!asset) return
  asset.deviceId = null
  cascadeRemoveAssetConnections(s, asset.id)
}

export const useProjectStore = create<ProjectState>()(
  immer((set, get) => ({
    project: null,
    isDirty: false,
    mode: '2d',
    editTool: null,
    selection: { type: null, id: null },
    rackModalId: null,

    async loadProject(id) {
      const p = await db.projects.get(id)
      if (!p) return
      // 기존 IndexedDB assets 마이그레이션 (최초 1회)
      let assets = p.assets ?? []
      if (assets.length === 0) {
        const oldAssets = await db.assets.toArray()
        if (oldAssets.length > 0) { assets = oldAssets }
      }
      // id 충돌 자산 복구 (과거 타임스탬프 전용 id 생성 시절 CSV 대량 가져오기로 중복 발생분)
      const seenIds = new Set<string>()
      let hadDup = false
      assets = assets.map(a => {
        if (seenIds.has(a.id)) { hadDup = true; a = { ...a, id: uid('asset') } }
        seenIds.add(a.id)
        return a
      })
      // portList 백필 (케이블링 기능 이전에 등록된 자산은 ports 개수만 있고 portList가 없음)
      assets = assets.map(a => {
        const count = a.ports ?? 0
        if (!a.portList && count > 0) return { ...a, portList: generatePorts(count) }
        return a
      })
      // 이 수정 이전에 만들어진 커넥션은 routed/length가 저장 당시 값으로 굳어 있으므로
      // (recalcConnections 참고) 불러올 때 한 번 다시 계산해 3D뷰 색상을 최신 상태로 맞춘다.
      set(s => {
        s.project = { ...p, equips: p.equips ?? [], connections: p.connections ?? [], assets }
        recalcConnections(s)
        s.isDirty = s.isDirty || hadDup
      })
    },

    async newProject(name = '새 전산실') {
      const p = blankProject(name)
      await db.projects.put(p)
      set(s => { s.project = p; s.isDirty = false; s.selection = { type: null, id: null } })
      return p
    },

    async saveProject() {
      const { project } = get()
      if (!project) return
      const p = { ...project, updatedAt: new Date().toISOString() }
      await db.projects.put(p)
      set(s => { s.isDirty = false; if (s.project) s.project.updatedAt = p.updatedAt })
    },

    async saveProjectAs(name: string) {
      const { project } = get()
      const base = project ?? blankProject()
      const newId = uid('project')
      const p: FloorProject = { ...base, id: newId, name, updatedAt: new Date().toISOString() }
      await db.projects.put(p)
      set(s => { s.project = p; s.isDirty = false })
      return p
    },

    renameProject: (name: string) => set(s => { if (s.project) { s.project.name = name; s.isDirty = true } }),

    setMode: (mode) => set(s => { s.mode = mode }),
    setTool: (tool) => set(s => { s.editTool = tool }),
    select: (type, id) => set(s => { s.selection = { type, id } }),
    openRackModal: (rackId) => set(s => { s.rackModalId = rackId }),
    closeRackModal: () => set(s => { s.rackModalId = null }),

    // ── Mutations ──────────────────────────────────────────────
    addWall: (w) => set(s => { s.project?.walls.push({ id: uid('wall'), ...w }); s.isDirty = true }),
    updateWall: (id, patch) => set(s => { const i = s.project?.walls.findIndex(x => x.id === id); if (i != null && i >= 0) Object.assign(s.project!.walls[i], patch); s.isDirty = true }),
    removeWall: (id) => set(s => { if (s.project) s.project.walls = s.project.walls.filter(x => x.id !== id); s.isDirty = true }),

    addDoor: (d) => set(s => { s.project?.doors.push({ id: uid('door'), ...d }); s.isDirty = true }),
    updateDoor: (id, patch) => set(s => { const i = s.project?.doors.findIndex(x => x.id === id); if (i != null && i >= 0) Object.assign(s.project!.doors[i], patch); s.isDirty = true }),
    removeDoor: (id) => set(s => { if (s.project) s.project.doors = s.project.doors.filter(x => x.id !== id); s.isDirty = true }),

    addColumn: (c) => set(s => { s.project?.columns.push({ id: uid('col'), ...c }); s.isDirty = true }),
    updateColumn: (id, patch) => set(s => { const i = s.project?.columns.findIndex(x => x.id === id); if (i != null && i >= 0) Object.assign(s.project!.columns[i], patch); s.isDirty = true }),
    removeColumn: (id) => set(s => { if (s.project) s.project.columns = s.project.columns.filter(x => x.id !== id); s.isDirty = true }),

    addPdu: (p) => set(s => { s.project?.pdus.push({ id: uid('pdu'), ...p }); s.isDirty = true }),
    updatePdu: (id, patch) => set(s => { const i = s.project?.pdus.findIndex(x => x.id === id); if (i != null && i >= 0) Object.assign(s.project!.pdus[i], patch); s.isDirty = true }),
    removePdu: (id) => set(s => { if (s.project) s.project.pdus = s.project.pdus.filter(x => x.id !== id); s.isDirty = true }),

    addRack: (r) => set(s => { s.project?.racks.push({ id: uid('rack'), ...r }); s.isDirty = true }),
    updateRack: (id, patch) => set(s => { const i = s.project?.racks.findIndex(x => x.id === id); if (i != null && i >= 0) { Object.assign(s.project!.racks[i], patch); recalcConnections(s) }; s.isDirty = true }),
    removeRack: (id) => set(s => {
      if (!s.project) return
      const removedDeviceIds = s.project.devices.filter(d => d.rackId === id).map(d => d.id)
      removedDeviceIds.forEach(did => unmountDeviceCascade(s, did))
      s.project.racks = s.project.racks.filter(x => x.id !== id)
      s.project.devices = s.project.devices.filter(d => d.rackId !== id)
      s.isDirty = true
    }),

    addDevice: (d) => set(s => { s.project?.devices.push({ id: uid('dev'), ...d }); s.isDirty = true }),
    updateDevice: (id, patch) => set(s => {
      const i = s.project?.devices.findIndex(x => x.id === id)
      if (i != null && i >= 0) {
        Object.assign(s.project!.devices[i], patch)
        if ('rackId' in patch || 'uStart' in patch) recalcConnections(s)
      }
      s.isDirty = true
    }),
    removeDevice: (id) => set(s => {
      if (!s.project) return
      unmountDeviceCascade(s, id)
      s.project.devices = s.project.devices.filter(x => x.id !== id)
      s.isDirty = true
    }),

    addEquip: (e) => set(s => { s.project?.equips.push({ id: uid('equip'), ...e }); recalcConnections(s); s.isDirty = true }),
    updateEquip: (id, patch) => set(s => { const i = s.project?.equips.findIndex(x => x.id === id); if (i != null && i >= 0) Object.assign(s.project!.equips[i], patch); recalcConnections(s); s.isDirty = true }),
    removeEquip: (id) => set(s => { if (s.project) s.project.equips = s.project.equips.filter(x => x.id !== id); recalcConnections(s); s.isDirty = true }),

    setFloorSize: (cols, rows) => set(s => {
      if (!s.project) return
      s.project.floorCols = clamp(cols, 6, 60)
      s.project.floorRows = clamp(rows, 6, 60)
      s.isDirty = true
    }),

    addAsset: (data, portGroups) => {
      const portList = portGroups?.length ? generatePortsFromGroups(portGroups) : generatePorts(data.ports ?? 0)
      const asset: Asset = { id: uid('asset'), ...data, portList }
      set(s => { s.project?.assets.push(asset); s.isDirty = true })
      return asset
    },
    updateAsset: (id, patch) => {
      const project = get().project
      const asset = project?.assets.find(a => a.id === id)
      if (!asset) return { ok: true }
      let finalPatch: Partial<Asset> = { ...patch }
      if (patch.ports != null) {
        const newCount = Number(patch.ports) || 0
        const result = reconcilePortList(asset.portList, newCount)
        if (!result.ok) return { ok: false, reason: result.reason }
        finalPatch.portList = result.portList
      }
      set(s => {
        const a = s.project?.assets.find(x => x.id === id)
        if (a) { Object.assign(a, finalPatch); s.isDirty = true }
      })
      return { ok: true }
    },
    // 포트 개수(ports)와 별개로 포트 하나의 타입만 고친다 — 라이브러리 스펙 없이 만들어진
    // 자산이 전부 RJ45로 잡혀서(FC 장비인데도) 케이블링에서 잘못 인식되는 걸 나중에라도 고칠 수 있게.
    updatePortType: (assetId, portIndex, type) => set(s => {
      const a = s.project?.assets.find(x => x.id === assetId)
      if (a?.portList?.[portIndex]) { a.portList[portIndex].type = type; s.isDirty = true }
    }),
    deleteAsset: (id) => set(s => {
      if (!s.project) return
      cascadeRemoveAssetConnections(s, id)
      s.project.assets = s.project.assets.filter(x => x.id !== id)
      s.isDirty = true
    }),
    getByDeviceId: (deviceId) => get().project?.assets.find(a => a.deviceId === deviceId),

    // ── Cabling ──────────────────────────────────────────────
    addConnection: (assetAId, portA, assetBId, portB, cableType) => {
      const project = get().project
      if (!project) return { ok: false, reason: '프로젝트가 없습니다' }
      const assetA = project.assets.find(a => a.id === assetAId)
      const assetB = project.assets.find(a => a.id === assetBId)
      if (!assetA || !assetB) return { ok: false, reason: '자산을 찾을 수 없습니다' }
      if (assetAId === assetBId && portA === portB) return { ok: false, reason: '같은 포트끼리는 연결할 수 없습니다' }
      if (!isRackMounted(assetA, project.devices) || !isRackMounted(assetB, project.devices)) {
        return { ok: false, reason: '랙에 배치된 자산만 케이블로 연결할 수 있습니다' }
      }
      const portObjA = assetA.portList?.[portA]
      const portObjB = assetB.portList?.[portB]
      if (!portObjA || !portObjB) return { ok: false, reason: '존재하지 않는 포트입니다' }
      if (portObjA.used || portObjB.used) return { ok: false, reason: '이미 사용 중인 포트입니다' }
      const deviceA = project.devices.find(d => d.id === assetA.deviceId)!
      const deviceB = project.devices.find(d => d.id === assetB.deviceId)!
      const length = calcCableLength(project, deviceA, deviceB)
      const connection: Connection = { id: uid('conn'), assetA: assetAId, portA, assetB: assetBId, portB, cableType, ...length }
      set(s => {
        s.project?.connections.push(connection)
        const a = s.project?.assets.find(x => x.id === assetAId); if (a?.portList?.[portA]) a.portList[portA].used = true
        const b = s.project?.assets.find(x => x.id === assetBId); if (b?.portList?.[portB]) b.portList[portB].used = true
        s.isDirty = true
      })
      return { ok: true, connection }
    },
    // 포트(A/B)를 바꿀 땐 이전 포트의 used를 풀고 새 포트를 used로 잠가야 정합성이 깨지지
    // 않는다 — 대상 포트가 없거나 이미 사용 중이면 거부.
    updateConnection: (id, patch) => {
      const project = get().project
      const conn = project?.connections.find(c => c.id === id)
      if (!project || !conn) return { ok: false, reason: '커넥션을 찾을 수 없습니다' }
      const { portA, portB, ...rest } = patch
      if (portA != null && portA !== conn.portA) {
        const target = project.assets.find(a => a.id === conn.assetA)?.portList?.[portA]
        if (!target) return { ok: false, reason: '존재하지 않는 포트입니다' }
        if (target.used) return { ok: false, reason: '이미 사용 중인 포트입니다' }
      }
      if (portB != null && portB !== conn.portB) {
        const target = project.assets.find(a => a.id === conn.assetB)?.portList?.[portB]
        if (!target) return { ok: false, reason: '존재하지 않는 포트입니다' }
        if (target.used) return { ok: false, reason: '이미 사용 중인 포트입니다' }
      }
      set(s => {
        const c = s.project?.connections.find(x => x.id === id)
        if (!c) return
        if (portA != null && portA !== c.portA) {
          const asset = s.project!.assets.find(a => a.id === c.assetA)
          if (asset?.portList?.[c.portA]) asset.portList[c.portA].used = false
          if (asset?.portList?.[portA]) asset.portList[portA].used = true
          c.portA = portA
        }
        if (portB != null && portB !== c.portB) {
          const asset = s.project!.assets.find(a => a.id === c.assetB)
          if (asset?.portList?.[c.portB]) asset.portList[c.portB].used = false
          if (asset?.portList?.[portB]) asset.portList[portB].used = true
          c.portB = portB
        }
        Object.assign(c, rest)
        s.isDirty = true
      })
      return { ok: true }
    },
    removeConnection: (id) => set(s => {
      if (!s.project) return
      const conn = s.project.connections.find(c => c.id === id)
      if (!conn) return
      const a = s.project.assets.find(x => x.id === conn.assetA); if (a?.portList?.[conn.portA]) a.portList[conn.portA].used = false
      const b = s.project.assets.find(x => x.id === conn.assetB); if (b?.portList?.[conn.portB]) b.portList[conn.portB].used = false
      s.project.connections = s.project.connections.filter(c => c.id !== id)
      s.isDirty = true
    }),
  }))
)

export { blankProject, uid, clamp, TILE_MM }
