import { useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useProjectStore } from '@/store/projectStore'
import { db } from '@/db/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { portFamily, TILE_MM } from '@/lib/cabling'
import type { Rack, Device, Door, Wall, FloorProject, Connection, FloorEquip } from '@/types'

const CAT_HEX: Record<string, number> = {
  Server: 0x2e5980, Network: 0x1a5c4a, Storage: 0x5a4a6e,
  Backup: 0x6e4a2a, Power: 0x1a2030, PDU: 0x7a4a00,
}

// 케이블타입(UTP/Fiber/DAC...)이 아니라 포트 패밀리 기준 — Fiber-OM3/OM4는 LAN광과 FC에서
// 둘 다 쓰이므로 케이블타입만으로는 실제 배선(랜=파랑, FC=주황) 구분을 케이블타입만으로 할 수 없다.
const FAMILY_COLOR_3D: Record<'LAN' | 'FC' | 'Power', number> = {
  LAN: 0x2563eb,    // 파랑 — 랜(UTP/광랜) 케이블
  FC: 0xf97316,     // 주황 — FC(SAN) 케이블
  Power: 0x374151,
}
const UNROUTED_COLOR = 0xdc2626

// 실제 패치코드 굵기 근사치(반지름, world unit). 1 unit = TILE_MM(600mm).
// UTP Cat6 패치코드 지름 ≈ 6mm, 광케이블 ≈ 3mm, 전원 케이블 ≈ 8mm 기준으로 절반값(반지름)을 축척.
const FAMILY_RADIUS_3D: Record<'LAN' | 'FC' | 'Power', number> = {
  LAN: 6 / 2 / TILE_MM,
  FC: 3 / 2 / TILE_MM,
  Power: 8 / 2 / TILE_MM,
}

// 장비의 3D 월드 좌표(랙 중심 + U높이) — 회전/전면오프셋은 무시한 근사치(케이블은 스키매틱 표시용).
function deviceWorldPos(project: FloorProject, device: Device): THREE.Vector3 | null {
  const rack = project.racks.find(r => r.id === device.rackId)
  if (!rack) return null
  const cx = rack.x + (rack.tileW || 1) / 2, cz = rack.y + (rack.tileD || 2) / 2
  const y = (device.uStart + (device.uHeight - 1) / 2) * 0.05
  return new THREE.Vector3(cx, y, cz)
}

// 라우팅된 케이블이 지나갈 것으로 보이는 트레이 높이 — 중간점에 가장 가까운 트레이의
// cablePath를 실제로 조회한다(추측 대신 project.equips 데이터를 사용).
function nearestTrayHeight(project: FloorProject, posA: THREE.Vector3, posB: THREE.Vector3): number {
  const trays = project.equips.filter(e => e.kind === 'CABLE_TRAY')
  if (!trays.length) return 3.2
  const midX = (posA.x + posB.x) / 2, midZ = (posA.z + posB.z) / 2
  let best: FloorEquip | null = null, bestD = Infinity
  for (const t of trays) {
    const d = Math.hypot(midX - (t.x + t.w / 2), midZ - (t.y + t.h / 2))
    if (d < bestD) { bestD = d; best = t }
  }
  return best?.cablePath === 'underfloor' ? -0.727 : 3.2
}

// 실측 배선 규칙: 랙 뒤로 1m(케이블 여유 구간) 나온 뒤 오른쪽 모서리로 30cm 이동해서 그
// 지점에서 트레이 높이까지 오르내린다. 전면 포트 장비(네트워크류)는 앞으로 15cm만 나와
// 측면을 돌아 후면 모서리로 합류한다. tileW/tileD가 TILE_MM(=600mm)=1 world unit이므로
// mm를 그대로 나눠 world 단위로 바꾼다.
const BACK_UNITS = 1000 / TILE_MM
const FRONT_UNITS = 150 / TILE_MM
const SIDE_UNITS = 300 / TILE_MM

// 랙 중심 기준 로컬(x=옆, z=뒤) 오프셋을 랙 회전을 반영해 월드 좌표로 변환.
function rackLocalToWorld(rack: Rack, y: number, localX: number, localZ: number): THREE.Vector3 {
  const tW = rack.tileW || 1, tD = rack.tileD || 2
  const cx = rack.x + tW / 2, cz = rack.y + tD / 2
  const angle = -(rack.rotation || 0) * Math.PI / 180
  const wx = cx + localX * Math.cos(angle) - localZ * Math.sin(angle)
  const wz = cz + localX * Math.sin(angle) + localZ * Math.cos(angle)
  return new THREE.Vector3(wx, y, wz)
}

// 장비 → 랙 뒤 케이블관리 모서리까지의 경유점. 실제 배선 관행을 반영해 카테고리별로 갈린다:
// - 서버/스토리지 등: 후면 포트 → 그대로 뒤로 빠져 모서리로.
// - 네트워크(스위치/라우터): 전면 포트 → 옆면을 타고 돌아 후면 모서리로(전면 포트가 흔함).
// 두 경우 모두 마지막 점(모서리)은 같은 위치라 이후 트레이 하강 구간과 자연스럽게 이어진다.
function exitPath(rack: Rack, y: number, category: Device['category']): THREE.Vector3[] {
  if (category === 'Network') {
    const front = rackLocalToWorld(rack, y, 0, FRONT_UNITS)
    const frontCorner = rackLocalToWorld(rack, y, SIDE_UNITS, FRONT_UNITS)
    const backCorner = rackLocalToWorld(rack, y, SIDE_UNITS, -BACK_UNITS)
    return [front, frontCorner, backCorner]
  }
  const back = rackLocalToWorld(rack, y, 0, -BACK_UNITS)
  const backCorner = rackLocalToWorld(rack, y, SIDE_UNITS, -BACK_UNITS)
  return [back, backCorner]
}

function buildCableMesh(project: FloorProject, conn: Connection): THREE.Mesh | null {
  const assetA = project.assets.find(a => a.id === conn.assetA)
  const assetB = project.assets.find(a => a.id === conn.assetB)
  const devA = project.devices.find(d => d.id === assetA?.deviceId)
  const devB = project.devices.find(d => d.id === assetB?.deviceId)
  if (!devA || !devB) return null
  const posA = deviceWorldPos(project, devA)
  const posB = deviceWorldPos(project, devB)
  if (!posA || !posB) return null

  const portType = assetA?.portList?.[conn.portA]?.type
  const family = portType ? portFamily(portType) : 'LAN'
  const color = conn.routed ? FAMILY_COLOR_3D[family] : UNROUTED_COLOR

  let points: THREE.Vector3[]
  if (devA.rackId === devB.rackId) {
    // 같은 랙 안의 장비끼리는 랙 밖으로 나가지 않고 랙 내부에서 바로 잇는다.
    points = [posA, posB]
  } else {
    const rackA = project.racks.find(r => r.id === devA.rackId)
    const rackB = project.racks.find(r => r.id === devB.rackId)
    if (!rackA || !rackB) return null
    // 장비 → 카테고리별 경유점(후면 직행 또는 전면→측면→후면) → 트레이 높이로 오르내림 → 반대쪽도 대칭.
    const railA = exitPath(rackA, posA.y, devA.category)
    const railB = exitPath(rackB, posB.y, devB.category)
    const cornerA = railA[railA.length - 1]
    const cornerB = railB[railB.length - 1]
    points = conn.routed
      ? (() => {
          const trayY = nearestTrayHeight(project, posA, posB)
          return [posA, ...railA, new THREE.Vector3(cornerA.x, trayY, cornerA.z),
                   new THREE.Vector3(cornerB.x, trayY, cornerB.z), ...[...railB].reverse(), posB]
        })()
      : [posA, ...railA, ...[...railB].reverse(), posB]
  }
  const curve = new THREE.CurvePath<THREE.Vector3>()
  for (let i = 0; i < points.length - 1; i++) curve.add(new THREE.LineCurve3(points[i], points[i + 1]))
  const geo = new THREE.TubeGeometry(curve, 32, FAMILY_RADIUS_3D[family], 6, false)
  const mat = new THREE.MeshStandardMaterial({ color, transparent: !conn.routed, opacity: conn.routed ? 1 : 0.55 })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.userData = { kind: 'connection', connectionId: conn.id }
  return mesh
}

const textureCache = new Map<string, THREE.Texture>()
const loader = new THREE.TextureLoader()

function getFrontTexture(url: string): THREE.Texture | null {
  if (!url) return null
  // base64 dataUrl은 앞 100자를 캐시 키로 사용
  const cacheKey = url.length > 200 ? url.slice(0, 100) : url
  if (textureCache.has(cacheKey)) return textureCache.get(cacheKey)!
  const tex = loader.load(url, () => {})
  tex.flipY = false
  textureCache.set(cacheKey, tex)
  return tex
}

export interface Scene3DHandle {
  capture: (type: 'png' | 'jpg') => void
  exportGltf: () => void
}

export const Scene3D = forwardRef<Scene3DHandle, { onRackDblClick?: (rackId: string) => void }>(
function Scene3D({ onRackDblClick }, ref) {
  const mountRef = useRef<HTMLDivElement>(null)
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    dg: THREE.Group
    raf: number
    hitMeshes: THREE.Mesh[]
    cableGroup: THREE.Group
    cableMeshMap: Map<string, THREE.Object3D>
    cableHitMeshes: THREE.Mesh[]
  } | null>(null)

  const project = useProjectStore(s => s.project)
  const selection = useProjectStore(s => s.selection)
  const select = useProjectStore(s => s.select)
  const openRackModal = useProjectStore(s => s.openRackModal)
  const specs = useLiveQuery(() => db.deviceLibrary.toArray(), []) ?? []

  // ── Init ────────────────────────────────────────────────────
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const w = mount.clientWidth || 800
    const h = mount.clientHeight || 600
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xe8eaf0)

    const camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 2000)
    const FC = project?.floorCols ?? 12
    const FR = project?.floorRows ?? 12
    camera.position.set(FC / 2 + FC * 0.7, FC * 0.65, FR / 2 + FR * 0.9)

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h)
    renderer.shadowMap.enabled = true
    mount.appendChild(renderer.domElement)

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.5))
    const dir = new THREE.DirectionalLight(0xffffff, 0.8)
    dir.position.set(30, 50, 30)
    dir.castShadow = true
    dir.shadow.mapSize.width = 2048
    dir.shadow.mapSize.height = 2048
    dir.shadow.camera.near = 0.5
    dir.shadow.camera.far = 300
    dir.shadow.camera.left = -60
    dir.shadow.camera.right = 60
    dir.shadow.camera.top = 60
    dir.shadow.camera.bottom = -60
    scene.add(dir)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(FC / 2, 0, FR / 2)
    controls.update()

    const dg = new THREE.Group()
    scene.add(dg)

    let raf = 0
    const animate = () => {
      raf = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    // Resize — also handles initial size when mount was 0×0 at creation time
    const ro = new ResizeObserver(() => {
      const ww = mount.clientWidth, hh = mount.clientHeight
      if (!ww || !hh) return
      camera.aspect = ww / hh
      camera.updateProjectionMatrix()
      renderer.setSize(ww, hh)
    })
    ro.observe(mount)
    // trigger immediately in case layout already settled
    {
      const ww = mount.clientWidth, hh = mount.clientHeight
      if (ww && hh) { camera.aspect = ww / hh; camera.updateProjectionMatrix(); renderer.setSize(ww, hh) }
    }

    // Click / dblclick picking
    const raycaster = new THREE.Raycaster()
    const mouse = new THREE.Vector2()
    const pick = (e: MouseEvent) => {
      const el = renderer.domElement
      mouse.x = (e.offsetX / el.clientWidth) * 2 - 1
      mouse.y = -(e.offsetY / el.clientHeight) * 2 + 1
      raycaster.setFromCamera(mouse, camera)
      // 랙 hitMesh + 케이블 메시 대상으로 raycasting (정확도 보장)
      const hm = threeRef.current?.hitMeshes ?? []
      const chm = threeRef.current?.cableHitMeshes ?? []
      const targets = [...hm, ...chm]
      const hits = targets.length
        ? raycaster.intersectObjects(targets)
        : raycaster.intersectObjects(dg.children, true)
      if (!hits.length) return null
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object
        while (obj) {
          if ((obj.userData as any).kind) return obj
          obj = obj.parent
        }
      }
      return null
    }

    renderer.domElement.addEventListener('click', e => {
      const obj = pick(e)
      if (!obj) { select(null, null); return }
      const ud = obj.userData as any
      if (ud.kind === 'rack') select('rack', ud.rackId)
      else if (ud.kind === 'connection') select('connection', ud.connectionId)
    })
    renderer.domElement.addEventListener('dblclick', e => {
      const obj = pick(e)
      if (!obj) return
      const ud = obj.userData as any
      const rackId = ud.kind === 'rack' ? ud.rackId : ud.kind === 'device' ? ud.rackId : null
      if (rackId) {
        // store에서 직접 호출해 stale closure 문제 회피
        useProjectStore.getState().openRackModal(rackId)
        if (onRackDblClick) onRackDblClick(rackId)
      }
    })

    const cableGroup = new THREE.Group()
    scene.add(cableGroup)

    threeRef.current = { renderer, scene, camera, controls, dg, raf, hitMeshes: [], cableGroup, cableMeshMap: new Map(), cableHitMeshes: [] }

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      cableGroup.traverse(o => {
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        const mat = m.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(mm => mm.dispose())
      })
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      threeRef.current = null
    }
  }, []) // init once

  // ── Sync scene whenever project/selection changes ───────────
  useEffect(() => {
    const t = threeRef.current
    if (!t || !project) return

    const { dg } = t
    t.hitMeshes = []
    // dispose old
    dg.children.slice().forEach(c => {
      c.traverse(o => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose()
        const mat = (o as THREE.Mesh).material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(m => m.dispose())
      })
      dg.remove(c)
    })

    const { floorCols: FC, floorRows: FR, walls, doors, columns, pdus, racks, devices, equips } = project
    const selId = selection.id
    const selType = selection.type

    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(FC, FR),
      new THREE.MeshStandardMaterial({ color: 0xdcdcdc })
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.set(FC / 2, 0, FR / 2)
    floor.receiveShadow = true
    dg.add(floor)

    const grid = new THREE.GridHelper(Math.max(FC, FR) * 2, Math.max(FC, FR) * 2, 0x9898a0, 0xd0d0d4)
    grid.position.set(FC / 2, 0.01, FR / 2)
    dg.add(grid)

    // Walls — 문 위치는 개구부로 분할
    const wallMatFor = (w: Wall) => new THREE.MeshStandardMaterial({ color: w.color ?? 0xb0b0b0, roughness: 0.85 })
    const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7 })
    const getDoorMat = (doorType?: string, color?: string) => {
      if (color) return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.2 })
      if (doorType === '철문') return new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.4, metalness: 0.8 })
      if (doorType === '나무문') return new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9, metalness: 0.0 })
      return new THREE.MeshStandardMaterial({ color: 0x8ab4c8, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.2 })
    }
    const WALL_H = 3.2, DOOR_H = 2.4, WALL_T = 0.12

    walls.forEach(w => {
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
      if (len < 0.01) return
      const wallMat = wallMatFor(w)
      const angle = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1)
      const cx = (w.x1 + w.x2) / 2, cz = (w.y1 + w.y2) / 2

      // 이 벽에 겹치는 문 목록 (간단히: 문 중심이 벽 선분 위에 있는지)
      const wallDoors = doors.filter((d: Door) => {
        const dmx = d.x + d.w / 2, dmz = d.y + d.h / 2
        // 문 중심과 벽 직선 거리가 0.3 타일 이내
        const dx = w.x2 - w.x1, dz = w.y2 - w.y1
        const t = ((dmx - w.x1) * dx + (dmz - w.y1) * dz) / (dx * dx + dz * dz)
        if (t < 0 || t > 1) return false
        const nx = w.x1 + t * dx - dmx, nz = w.y1 + t * dz - dmz
        return Math.hypot(nx, nz) < 0.8
      })

      if (wallDoors.length === 0) {
        // 문 없는 벽 — 통째로
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, WALL_H, WALL_T), wallMat)
        mesh.position.set(cx, WALL_H / 2, cz)
        mesh.rotation.y = angle
        mesh.castShadow = true
        dg.add(mesh)
      } else {
        // 문 있는 벽 — 문 위치 기준으로 세그먼트 분할
        // 벽 방향 단위벡터
        const dx = w.x2 - w.x1, dz = w.y2 - w.y1
        const invLen = 1 / len

        // 절단점 목록 (벽 시작=0, 끝=len 기준 t값)
        const cuts: { t0: number; t1: number; isDoor: boolean }[] = []
        const doorSegs = wallDoors.map((d: Door) => {
          const t = ((d.x + d.w / 2 - w.x1) * dx + (d.y + d.h / 2 - w.y1) * dz) * invLen * invLen
          const halfW = d.w / 2
          return { t0: Math.max(0, t - halfW * invLen), t1: Math.min(1, t + halfW * invLen) }
        }).sort((a: {t0:number;t1:number}, b: {t0:number;t1:number}) => a.t0 - b.t0)

        let prev = 0
        doorSegs.forEach((ds: {t0:number;t1:number}) => {
          if (ds.t0 > prev) cuts.push({ t0: prev, t1: ds.t0, isDoor: false })
          cuts.push({ t0: ds.t0, t1: ds.t1, isDoor: true })
          prev = ds.t1
        })
        if (prev < 1) cuts.push({ t0: prev, t1: 1, isDoor: false })

        cuts.forEach(seg => {
          const segLen = (seg.t1 - seg.t0) * len
          if (segLen < 0.01) return
          const midT = (seg.t0 + seg.t1) / 2
          const mx = w.x1 + midT * dx, mz = w.y1 + midT * dz

          if (!seg.isDoor) {
            // 일반 벽 세그먼트
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(segLen, WALL_H, WALL_T), wallMat)
            mesh.position.set(mx, WALL_H / 2, mz)
            mesh.rotation.y = angle
            mesh.castShadow = true
            dg.add(mesh)
          } else {
            // 문 개구부 — 상단 인방(lintel) + 문짝 패널
            const lintelH = WALL_H - DOOR_H
            const lintel = new THREE.Mesh(new THREE.BoxGeometry(segLen, lintelH, WALL_T), doorFrameMat)
            lintel.position.set(mx, DOOR_H + lintelH / 2, mz)
            lintel.rotation.y = angle
            dg.add(lintel)

            // 이 위치에 해당하는 문 찾아서 종류 결정
            const matchedDoor = wallDoors.find((d: Door) => {
              const dt = ((d.x + d.w / 2 - w.x1) * (w.x2 - w.x1) + (d.y + d.h / 2 - w.y1) * (w.y2 - w.y1)) / (len * len)
              const nmx = w.x1 + dt * (w.x2 - w.x1), nmz = w.y1 + dt * (w.y2 - w.y1)
              return Math.hypot(nmx - mx, nmz - mz) < segLen / 2 + 0.1
            })
            const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(segLen - 0.05, DOOR_H - 0.05, 0.04), getDoorMat(matchedDoor?.doorType, matchedDoor?.color))
            doorPanel.position.set(mx, DOOR_H / 2, mz)
            doorPanel.rotation.y = angle
            dg.add(doorPanel)
          }
        })
      }
    })

    // 벽에 매칭되지 않은 문 — 독립 렌더링
    const matchedDoorIds = new Set<string>()
    walls.forEach(w => {
      const dx = w.x2 - w.x1, dz = w.y2 - w.y1
      const len2 = dx * dx + dz * dz
      doors.forEach((d: Door) => {
        const dmx = d.x + d.w / 2, dmz = d.y + d.h / 2
        const t = ((dmx - w.x1) * dx + (dmz - w.y1) * dz) / len2
        if (t < 0 || t > 1) return
        const nx = w.x1 + t * dx - dmx, nz = w.y1 + t * dz - dmz
        if (Math.hypot(nx, nz) < 0.8) matchedDoorIds.add(d.id)
      })
    })
    const doorFrameMat2 = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7 })
    doors.forEach((d: Door) => {
      if (matchedDoorIds.has(d.id)) return  // 벽 분할로 이미 처리됨
      const dmx = d.x + d.w / 2, dmz = d.y + d.h / 2
      const rot2 = d.rotation ? -d.rotation * Math.PI / 180 : 0
      const panel = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.05, DOOR_H - 0.05, 0.04), getDoorMat(d.doorType, d.color))
      panel.position.set(dmx, DOOR_H / 2, dmz)
      panel.rotation.y = rot2
      dg.add(panel)
      // 상단 인방
      const lintelH2 = WALL_H - DOOR_H
      const lintel2 = new THREE.Mesh(new THREE.BoxGeometry(d.w, lintelH2, WALL_T), doorFrameMat2)
      lintel2.position.set(dmx, DOOR_H + lintelH2 / 2, dmz)
      lintel2.rotation.y = rot2
      dg.add(lintel2)
    })

    // Columns
    columns.forEach(c => {
      const colMat = new THREE.MeshStandardMaterial({ color: c.color ?? 0xa0a0a4 })
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(c.size, 3.2, c.size), colMat)
      mesh.position.set(c.x + c.size / 2, 1.6, c.y + c.size / 2)
      mesh.castShadow = true
      dg.add(mesh)
    })

    // PDUs (floor-standing cabinets)
    pdus.forEach(p => {
      const isSel = selType === 'pdu' && selId === p.id
      const geo = new THREE.BoxGeometry(p.w * 0.9, 2.2, p.h * 0.9)
      const mat = new THREE.MeshStandardMaterial({
        color: isSel ? 0xf5e6c8 : 0xe8d5b0,
        emissive: isSel ? 0x6b5a3a : 0,
        emissiveIntensity: isSel ? 0.2 : 0,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(p.x + p.w / 2, 1.1, p.y + p.h / 2)
      mesh.userData = { kind: 'pdu', pduId: p.id }
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x8a7a60 })))
      mesh.castShadow = true
      dg.add(mesh)
    })

    // Special Equips (CRAC, UPS, Cable Tray)
    const EQUIP_3D: Record<string, { color: number; h: number; yOffset?: number; depth?: number }> = {
      CRAC:             { color: 0x60a5fa, h: 2.0 },
      UPS:              { color: 0xfde047, h: 1.8 },
      CABLE_TRAY:       { color: 0x6ee7b7, h: 0.12 },
      PDU:              { color: 0xe8d5b0, h: 1.2, yOffset: 1.2 },
      FIRE_SUPPRESSION: { color: 0xfca5a5, h: 2.2, yOffset: 0 },
      DESK:             { color: 0xfef08a, h: 0.75, yOffset: 0 },
      WALL_TV:          { color: 0x1e1e2e, h: 0.9, depth: 0.15, yOffset: 1.2 },
    }
    ;(equips ?? []).forEach(eq => {
      const cfg = EQUIP_3D[eq.kind] ?? { color: 0x888888, h: 1.0, yOffset: 0 }
      const isCable = eq.kind === 'CABLE_TRAY'
      const isWallTV = eq.kind === 'WALL_TV'
      const isDesk = eq.kind === 'DESK'
      const yOffset = cfg.yOffset ?? 0
      const yBase = isCable ? (eq.cablePath === 'underfloor' ? -0.727 : 3.2) : yOffset

      if (isDesk) {
        // 상판 + 다리 4개로 구성된 실제 책상 형태
        const topW = eq.w * 0.9, topD = eq.h * 0.9
        const topThick = 0.04
        const legSize = 0.05
        const legH = cfg.h - topThick
        const mat = new THREE.MeshStandardMaterial({ color: eq.color ?? cfg.color })
        const edgeMat = new THREE.LineBasicMaterial({ color: 0x9c8a52 })
        const group = new THREE.Group()

        const topGeo = new THREE.BoxGeometry(topW, topThick, topD)
        const top = new THREE.Mesh(topGeo, mat)
        top.position.y = legH + topThick / 2
        top.castShadow = true
        top.add(new THREE.LineSegments(new THREE.EdgesGeometry(topGeo), edgeMat))
        group.add(top)

        const legGeo = new THREE.BoxGeometry(legSize, legH, legSize)
        const lx = topW / 2 - legSize / 2 - 0.02
        const lz = topD / 2 - legSize / 2 - 0.02
        ;([[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]] as const).forEach(([dx, dz]) => {
          const leg = new THREE.Mesh(legGeo, mat)
          leg.position.set(dx, legH / 2, dz)
          leg.castShadow = true
          leg.add(new THREE.LineSegments(new THREE.EdgesGeometry(legGeo), edgeMat))
          group.add(leg)
        })

        group.position.set(eq.x + eq.w / 2, yBase, eq.y + eq.h / 2)
        if (eq.rotation) group.rotation.y = -eq.rotation * Math.PI / 180
        dg.add(group)
        return
      }

      // WALL_TV: 가로(eq.w) × 세로높이(16:9비율) × 얇은깊이(cfg.depth)
      const geoW = eq.w * 0.9
      const geoH = isWallTV ? eq.w * 0.9 * (9 / 16) : cfg.h
      const tvDepth = cfg.depth ?? 0.15
      const geoD = isWallTV ? tvDepth : eq.h * 0.9
      const geo = new THREE.BoxGeometry(geoW, geoH, geoD)
      const mat = new THREE.MeshStandardMaterial({ color: eq.color ?? cfg.color, transparent: isCable, opacity: isCable ? 0.6 : 1 })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(eq.x + eq.w / 2, yBase + geoH / 2, eq.y + eq.h / 2)
      if (eq.rotation) mesh.rotation.y = -eq.rotation * Math.PI / 180
      mesh.castShadow = !isCable
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x374151 })))
      dg.add(mesh)
    })

    // Racks + Devices
    racks.forEach(rack => {
      const ir = devices.filter(d => d.rackId === rack.id)
      const isSel = selType === 'rack' && selId === rack.id
      const tW = rack.tileW || 1, tD = rack.tileD || 2
      const rH = rack.u * 0.05
      const cx = rack.x + tW / 2, cz = rack.y + tD / 2
      // 랙 타입별 색상
      const RACK_COLORS: Record<string, { panel: number; edge: number; emissive: number }> = {
        '서버랙':   { panel: 0x1e3a52, edge: 0x5599cc, emissive: 0x040c14 },
        '네트워크랙': { panel: 0x1a3d2a, edge: 0x44bb66, emissive: 0x041208 },
        '통신랙':   { panel: 0x3a2a52, edge: 0x9966dd, emissive: 0x0d0814 },
        '오픈랙':   { panel: 0x4a3a20, edge: 0xccaa44, emissive: 0x120e04 },
      }
      const rc = RACK_COLORS[rack.rackType ?? '서버랙'] ?? RACK_COLORS['서버랙']
      const custom = rack.color ? new THREE.Color(rack.color) : null
      const panelColor = isSel ? 0x4a7ab5 : custom ? custom.getHex() : rc.panel
      const edgeColor = isSel ? 0x88bbff : custom ? custom.clone().offsetHSL(0, 0, 0.2).getHex() : rc.edge
      const emissiveColor = isSel ? 0x4070a0 : custom ? custom.clone().multiplyScalar(0.15).getHex() : rc.emissive

      const panelMat = new THREE.MeshStandardMaterial({ color: panelColor, emissive: emissiveColor, emissiveIntensity: 0.15 })

      // Rack frame: left side panel, right side panel, top, bottom (앞뒤 없음)
      const sideT = 0.04  // panel thickness
      const frameGroup = new THREE.Group()
      frameGroup.position.set(cx, rH / 2, cz)
      frameGroup.userData = { kind: 'rack', rackId: rack.id }

      const addPanel = (w: number, h: number, d: number, px: number, py: number, pz: number) => {
        const geo = new THREE.BoxGeometry(w, h, d)
        const m = new THREE.Mesh(geo, panelMat)
        m.position.set(px, py, pz)
        m.userData = { kind: 'rack', rackId: rack.id }
        m.castShadow = true
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: edgeColor })))
        frameGroup.add(m)
      }

      const hw = tW * 0.9 / 2, hd = tD * 0.9 / 2
      // Left side
      addPanel(sideT, rH, tD * 0.9, -hw + sideT / 2, 0, 0)
      // Right side
      addPanel(sideT, rH, tD * 0.9, hw - sideT / 2, 0, 0)
      // Top
      addPanel(tW * 0.9, sideT, tD * 0.9, 0, rH / 2 - sideT / 2, 0)
      // Bottom
      addPanel(tW * 0.9, sideT, tD * 0.9, 0, -rH / 2 + sideT / 2, 0)
      // 뒷면은 패널을 달지 않음 — 랙 뒤에서 내부 장비/배선이 보이도록 뚫어둔다.

      // 투명 히트박스 — 전체 랙 볼륨을 덮어 클릭 정확도 보장
      const hitGeo = new THREE.BoxGeometry(tW * 0.85, rH, tD * 0.85)
      const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
      hitMesh.userData = { kind: 'rack', rackId: rack.id }
      frameGroup.add(hitMesh)
      t.hitMeshes.push(hitMesh)

      // 랙 이름 스프라이트 (항상 카메라를 향함)
      const labelCanvas = document.createElement('canvas')
      labelCanvas.width = 256; labelCanvas.height = 64
      const ctx2 = labelCanvas.getContext('2d')!
      ctx2.fillStyle = 'rgba(0,0,0,0)'
      ctx2.clearRect(0, 0, 256, 64)
      ctx2.fillStyle = 'rgba(20,20,40,0.75)'
      ctx2.roundRect(4, 4, 248, 56, 8)
      ctx2.fill()
      ctx2.fillStyle = '#ffffff'
      ctx2.font = 'bold 22px sans-serif'
      ctx2.textAlign = 'center'
      ctx2.textBaseline = 'middle'
      ctx2.fillText(rack.name, 128, 28)
      ctx2.fillStyle = '#a0c4ff'
      ctx2.font = '16px sans-serif'
      ctx2.fillText(`${rack.u}U`, 128, 50)
      const labelTex = new THREE.CanvasTexture(labelCanvas)
      const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false })
      const sprite = new THREE.Sprite(labelMat)
      sprite.scale.set(0.9, 0.22, 1)
      sprite.position.set(cx, rH + 0.2, cz)
      sprite.renderOrder = 999
      dg.add(sprite)

      if (rack.rotation) frameGroup.rotation.y = -rack.rotation * Math.PI / 180
      dg.add(frameGroup)
      const rMesh = frameGroup  // alias for userData reference below

      // 장비 블록 — frameGroup 로컬 좌표로 추가 (랙 회전 연동)
      ir.forEach(d => {
        const bH = d.uHeight * 0.05 * 0.9
        // 장비 깊이: d.depth(mm) → 타일 단위(600mm=1tile), 랙 내부 깊이 초과 방지
        const spec = specs.find(s => s.model === d.model && s.manufacturer === d.manufacturer)
        const specDepth = spec?.depth
        // spec이 있으면 라이브러리 최신값 우선, 없으면 장비 자체 값 사용
        const depthMm = specDepth || d.depth || 600
        const maxDepth = tD * 0.9 - 0.08
        const bD = Math.min(depthMm / 600, maxDepth)
        const bGeo = new THREE.BoxGeometry(tW * 0.82, bH, bD)

        const color = CAT_HEX[d.category] ?? 0x5980a6
        const sideMat = new THREE.MeshStandardMaterial({ color })
        const specImage = spec?.frontImageUrl
        const frontImageUrl = d.frontImageUrl || specImage
        const frontTex = frontImageUrl ? getFrontTexture(frontImageUrl) : null
        const frontMat = frontTex
          ? new THREE.MeshStandardMaterial({ map: frontTex })
          : new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2 })

        // BoxGeometry face: +X, -X, +Y, -Y, +Z(앞면→카메라), -Z(뒷면)
        const bMesh = new THREE.Mesh(bGeo, [sideMat, sideMat, sideMat, sideMat, frontMat, sideMat])

        // frameGroup 로컬: Y는 rH/2 기준으로 offset, Z는 앞면(+hd)에 붙임
        const localY = (d.uStart + (d.uHeight - 1) / 2) * 0.05 - rH / 2
        bMesh.position.set(0, localY, hd - bD / 2)
        bMesh.userData = { kind: 'device', deviceId: d.id, rackId: rack.id }
        frameGroup.add(bMesh)
      })
    })
  }, [project, selection, specs])

  // ── Cable meshes: dg 재생성 루프 밖의 별도 그룹 + 연결id별 캐싱 ──────
  // selection이 바뀔 때마다(랙 클릭 등) 위 useEffect가 dg 전체를 다시 그리지만,
  // 이 effect는 project.connections 자체가 바뀔 때만 돌아 케이블 지오메트리를
  // 다시 만들지 않는다(수백 개로 늘어나도 무관한 클릭에서 프레임이 안 끊기게).
  useEffect(() => {
    const t = threeRef.current
    if (!t || !project) return
    const { cableGroup, cableMeshMap } = t

    const liveIds = new Set(project.connections.map(c => c.id))
    for (const [id, obj] of cableMeshMap) {
      if (liveIds.has(id)) continue
      obj.traverse(o => {
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        const mat = m.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(mm => mm.dispose())
      })
      cableGroup.remove(obj)
      cableMeshMap.delete(id)
    }
    for (const conn of project.connections) {
      if (cableMeshMap.has(conn.id)) continue
      const mesh = buildCableMesh(project, conn)
      if (!mesh) continue
      cableMeshMap.set(conn.id, mesh)
      cableGroup.add(mesh)
    }
    t.cableHitMeshes = Array.from(cableMeshMap.values()) as THREE.Mesh[]
  }, [project?.connections, project?.racks, project?.devices, project?.assets])

  // 선택된 케이블 하이라이트 — 지오메트리는 안 건드리고 재질만 갱신
  useEffect(() => {
    const t = threeRef.current
    if (!t) return
    for (const [id, obj] of t.cableMeshMap) {
      const mesh = obj as THREE.Mesh
      const mat = mesh.material as THREE.MeshStandardMaterial
      const isSel = selection.type === 'connection' && selection.id === id
      mat.emissive = new THREE.Color(isSel ? 0xffffff : 0x000000)
      mat.emissiveIntensity = isSel ? 0.6 : 0
    }
  }, [selection])

  // ── Capture screenshot ─────────────────────────────────────
  const capture = useCallback((type: 'png' | 'jpg') => {
    const t = threeRef.current
    if (!t) return
    t.renderer.render(t.scene, t.camera)
    const url = t.renderer.domElement.toDataURL(type === 'jpg' ? 'image/jpeg' : 'image/png', 0.95)
    const a = document.createElement('a')
    a.href = url
    a.download = `datacenter.${type}`
    a.click()
  }, [])

  const flyTo = useCallback((rack: Rack) => {
    const t = threeRef.current
    if (!t) return
    const { camera, controls } = t
    const tgt = new THREE.Vector3(rack.x + 0.5, 0, rack.y + 0.9)
    const cam = new THREE.Vector3(rack.x + 0.5 + 4, 3.2, rack.y + 0.9 + 4)
    const sc = camera.position.clone(), st = controls.target.clone()
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 650)
      const e = 1 - Math.pow(1 - p, 3)
      camera.position.lerpVectors(sc, cam, e)
      controls.target.lerpVectors(st, tgt, e)
      controls.update()
      if (p < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [])

  const exportGltf = useCallback(async () => {
    const t = threeRef.current
    if (!t) return
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
    new GLTFExporter().parse(t.scene, (gltf) => {
      const blob = new Blob([JSON.stringify(gltf)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'datacenter.gltf'
      a.click()
    }, (err) => console.error('GLTF export error:', err), { binary: false })
  }, [])

  useImperativeHandle(ref, () => ({ capture, exportGltf }), [capture, exportGltf])

  return <div ref={mountRef} style={{ width: '100%', height: '100%', flex: 1, minHeight: 0, display: 'block' }} />
})
