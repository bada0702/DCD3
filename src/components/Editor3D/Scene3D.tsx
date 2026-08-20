import { useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useProjectStore } from '@/store/projectStore'
import { db } from '@/db/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { portFamily, TILE_MM, findTrayRoute, CABLE_TYPE_COLOR } from '@/lib/cabling'
import type { Rack, Device, Door, Wall, FloorProject, Connection, FloorEquip, DeviceSpec } from '@/types'

const CAT_HEX: Record<string, number> = {
  Server: 0xa8a8ac, Network: 0xc4c4c8, Storage: 0x8c8c90,
  Backup: 0x6e4a2a, Power: 0x1a2030, PDU: 0x7a4a00,
}

// 케이블타입(UTP-Cat5/6, Fiber-OM2/3/4...)별 실색 — 케이블 시트 배지(CablingView)와 같은
// CABLE_TYPE_COLOR(#rrggbb 문자열)를 THREE hex 숫자로 변환해 공유한다.
const CABLE_TYPE_COLOR_3D: Record<string, number> = Object.fromEntries(
  Object.entries(CABLE_TYPE_COLOR).map(([type, hex]) => [type, parseInt(hex.slice(1), 16)])
)
const UNROUTED_COLOR = 0xdc2626

// 실제 패치코드 굵기 근사치(반지름, world unit). 1 unit = TILE_MM(600mm).
// UTP Cat6 패치코드 지름 ≈ 6mm, 광케이블 ≈ 3mm, 전원 케이블 ≈ 8mm 기준으로 절반값(반지름)을 축척.
// THIN_FACTOR: 실측 굵기 그대로면 3D 뷰에서 시각적으로 두꺼워 보여서 표시용으로 한 번 더 줄임.
const THIN_FACTOR = 0.5
const FAMILY_RADIUS_3D: Record<'LAN' | 'FC' | 'Power', number> = {
  LAN: (6 / 2 / TILE_MM) * THIN_FACTOR,
  FC: (3 / 2 / TILE_MM) * THIN_FACTOR,
  Power: (8 / 2 / TILE_MM) * THIN_FACTOR,
}

// 포트는 실제 배선처럼 장비 전면/후면 왼쪽부터 1,2,3... 순서로 나란히 꽂혀 있다고 근사한다
// (박스 폭 tW*0.82를 포트 개수만큼 균등 분할). "왼쪽"은 그 포트가 실제로 보이는 면 기준 —
// 전면 포트(Network)는 정면에서 본 왼쪽, 후면 포트(그 외 대부분)는 카메라 반대편(랙 뒤에서
// 보는 시점)이라 좌우가 뒤집혀서 부호를 반전한다. local +X = 정면에서 본 오른쪽 기준.
function portLocalX(rack: Rack, portIndex: number, portCount: number, mirrored: boolean): number {
  const count = Math.max(portCount, 1)
  if (count <= 1) return 0
  const faceWidth = (rack.tileW || 1) * 0.82
  const slot = faceWidth / count
  const raw = -faceWidth / 2 + slot * (portIndex + 0.5)
  return mirrored ? -raw : raw
}

// 장비의 3D 월드 좌표(랙 중심이 아니라 실제 포트 위치 — 케이블이 장비 박스를 뚫고 지나가지
// 않도록 exitPath와 같은 카테고리 분기를 써서 후면/전면 중 실제 나가는 쪽으로 잡는다.
// 깊이는 실제 박스를 그리는 코드(아래 ir.forEach)와 똑같이 라이브러리 spec을 우선한다 —
// spec 깊이가 device.depth보다 깊은데 여기서만 device.depth로 계산하면, 실제로는 그 안에
// 들어가 있는데 밖으로 잡혀서 케이블이 박스를 뚫고 나오는 것처럼 보인다.
function deviceWorldPos(project: FloorProject, device: Device, portIndex: number, portCount: number, specs: (DeviceSpec & { id: string })[]): THREE.Vector3 | null {
  const rack = project.racks.find(r => r.id === device.rackId)
  if (!rack) return null
  const y = (device.uStart + (device.uHeight - 1) / 2) * 0.05
  const tD = rack.tileD || 2
  const hd = tD * 0.9 / 2
  const spec = specs.find(s => s.model === device.model && s.manufacturer === device.manufacturer)
  const depthMm = spec?.depth || device.depth || 600
  const bD = Math.min(depthMm / 600, tD * 0.9 - 0.08)
  const exitZ = device.category === 'Network' ? hd : hd - bD
  const portX = portLocalX(rack, portIndex, portCount, device.category !== 'Network')
  return rackLocalToWorld(rack, y, portX, exitZ)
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

// 실측 배선 규칙: 랙 뒤로 1m(케이블 여유 구간) 나온 지점이 꺾이는 지점. tileW/tileD가
// TILE_MM(=600mm)=1 world unit이므로 mm를 그대로 나눠 world 단위로 바꾼다.
const BACK_UNITS = 1000 / TILE_MM
// 네트워크 장비 포트에서 위로 꺾이기 전에 앞으로 살짝 빠지는 거리(실제 패치코드가 포트에서
// 바로 위로 꺾이지 않고 살짝 여유를 두고 나온 뒤 위로 꺾이는 모양을 흉내낸다).
const FRONT_BUMP = 100 / TILE_MM
// U당 world 높이 — 장비 박스 배치(localY 등)에서 쓰는 값과 동일(1U = 0.05 unit).
const U_HEIGHT_3D = 0.05

// 여러 케이블이 같은 경유점(트레이 구간, 한 장비의 여러 포트가 모이는 모서리)을 지날 때
// 좌표가 완전히 같아져 한 줄처럼 겹쳐 보이는 문제 — N개를 중심 기준 대칭으로 살짝 벌린다.
// 포트/케이블 수가 많아도 전체 퍼짐이 CABLE_LANE_MAX_SPREAD를 넘지 않도록 간격을 줄인다.
const CABLE_LANE_GAP = 20 / TILE_MM
const CABLE_LANE_MAX_SPREAD = 200 / TILE_MM
function laneOffset(index: number, count: number): number {
  if (count <= 1) return 0
  const gap = Math.min(CABLE_LANE_GAP, CABLE_LANE_MAX_SPREAD / (count - 1))
  return (index - (count - 1) / 2) * gap
}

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
// - 서버/스토리지 등: 후면 포트 → 그대로 뒤로 빠진 지점이 꺾이는 지점. 옆으로 미리 옮기지
//   않는다 — 이 지점에서 바로 수직으로 오르내려야 한다(수직 하강은 buildCableMesh에서 처리).
//   빠지는 거리는 "장비 뒷면에서 1000mm"가 아니라 "랙 전면(hd)에서 1000mm" — 즉 장비 깊이가
//   깊을수록 뒷면에서 나오는 여유 구간은 짧아지고(예: 깊이 500→뒷면에서 500mm 추가 인출),
//   얕을수록 길어진다(깊이 300→뒷면에서 700mm 추가 인출). 실제 배선 여유(패치코드가 랙 뒤
//   케이블관리 지점까지 도달하는 절대 위치)는 장비 크기와 무관하게 항상 랙 전면 기준 동일해야
//   하기 때문.
// - 네트워크(스위치/라우터): 전면 포트라 뒤로 바로 못 뺀다. 예전엔 옆으로 돌아나가게 했는데
//   스위치는 보통 랙 폭 거의 대부분을 차지해서(포트 X range와 옆으로 피할 여유(hw-margin)가
//   거의 안 겹치는 정도로 붙어있음) 옆으로 도는 구간 자체가 장비 박스를 스치거나 관통했다.
//   실제 배선 관행대로 포트에서 앞으로 살짝(FRONT_BUMP) 빠진 뒤 그 지점에서 장비 바로 위
//   1U(수평 케이블 관리 공간)까지 올라가고, 그 높이에서 뒤로 넘어가게 한다 — U10 장비(1U)면
//   U11까지, U1~U3(3U) 장비면 U4까지. 앞으로 먼저 안 빠지고 장비 앞면(hd)에서 바로 위로
//   꺾으면 포트→위 구간은 맞아도, 다음 "위→뒤" 구간이 장비 앞면 바로 위를 스치듯 지나가며
//   시각적으로 사선처럼 보인다 — 앞으로 한 단계 빼서 완전히 장비 앞 공간에서 꺾이게 한다.
function exitPath(rack: Rack, device: Device, category: Device['category'], portIndex: number, portCount: number): THREE.Vector3[] {
  const portX = portLocalX(rack, portIndex, portCount, category !== 'Network')
  const hd = (rack.tileD || 2) * 0.9 / 2
  const backZ = hd - BACK_UNITS
  const y = (device.uStart + (device.uHeight - 1) / 2) * U_HEIGHT_3D
  if (category === 'Network') {
    const frontZ = hd + FRONT_BUMP
    const riseY = (device.uStart + device.uHeight) * U_HEIGHT_3D
    const front = rackLocalToWorld(rack, y, portX, frontZ)
    const up = rackLocalToWorld(rack, riseY, portX, frontZ)
    const back = rackLocalToWorld(rack, riseY, portX, backZ)
    return [front, up, back]
  }
  const back = rackLocalToWorld(rack, y, portX, backZ)
  return [back]
}

function buildCableMesh(project: FloorProject, conn: Connection, specs: (DeviceSpec & { id: string })[], laneIndex = 0, laneCount = 1): THREE.Mesh | null {
  const assetA = project.assets.find(a => a.id === conn.assetA)
  const assetB = project.assets.find(a => a.id === conn.assetB)
  const devA = project.devices.find(d => d.id === assetA?.deviceId)
  const devB = project.devices.find(d => d.id === assetB?.deviceId)
  if (!devA || !devB) return null
  // 포트 개수 — 이 값으로 장비 전/후면 폭을 균등 분할해 왼쪽부터 순서대로 포트 위치를 잡는다.
  const portCountA = assetA?.portList?.length || assetA?.ports || devA.ports || 1
  const portCountB = assetB?.portList?.length || assetB?.ports || devB.ports || 1
  const posA = deviceWorldPos(project, devA, conn.portA, portCountA, specs)
  const posB = deviceWorldPos(project, devB, conn.portB, portCountB, specs)
  if (!posA || !posB) return null

  const portType = assetA?.portList?.[conn.portA]?.type
  const family = portType ? portFamily(portType) : 'LAN'
  const color = conn.routed ? (CABLE_TYPE_COLOR_3D[conn.cableType] ?? CABLE_TYPE_COLOR_3D['UTP-Cat6']) : UNROUTED_COLOR

  let points: THREE.Vector3[]
  if (devA.rackId === devB.rackId) {
    // 같은 랙 안의 장비끼리도 posA→posB 직선으로 바로 이으면 두 장비의 U높이/깊이가 다를 때
    // 대각선이 되어 그 사이 실장된 다른 장비 박스를 뚫고 지나간다. exitPath로 일단 랙 뒤
    // 케이블관리 공간까지 빼낸 뒤(둘 다 같은 Z), 그 공간 안에서만 수직→수평으로 두 번
    // 직각으로 꺾어 반대쪽 인출점으로 이어서 장비 박스 바깥에서만 방향이 바뀌게 한다.
    const rack = project.racks.find(r => r.id === devA.rackId)
    if (!rack) return null
    const railA = exitPath(rack, devA, devA.category, conn.portA, portCountA)
    const railB = exitPath(rack, devB, devB.category, conn.portB, portCountB)
    const cornerA = railA[railA.length - 1]
    const cornerB = railB[railB.length - 1]
    const mid = new THREE.Vector3(cornerA.x, cornerB.y, cornerA.z)
    points = [posA, ...railA, mid, ...[...railB].reverse(), posB]
  } else {
    const rackA = project.racks.find(r => r.id === devA.rackId)
    const rackB = project.racks.find(r => r.id === devB.rackId)
    if (!rackA || !rackB) return null
    // 장비 → 카테고리별 경유점(후면 직행 또는 전면→측면→후면) → 트레이 높이로 오르내림 → 반대쪽도 대칭.
    // 포트별로 시작 X가 달라 같은 랙에서 나가는 케이블도 자기 포트 위치에서 출발해 모서리로
    // 모인다 — 실제 배선처럼 포트마다 갈라져 보이면서도 각 구간은 축 하나만 바뀌어 직각을 유지.
    const railA = exitPath(rackA, devA, devA.category, conn.portA, portCountA)
    const railB = exitPath(rackB, devB, devB.category, conn.portB, portCountB)
    const cornerA = railA[railA.length - 1]
    const cornerB = railB[railB.length - 1]
    points = conn.routed
      ? (() => {
          // calcCableLength(routed 여부를 결정한 바로 그 계산)와 같은 입력(랙 좌표)으로 같은
          // 함수를 다시 불러 실제 트레이 경로를 얻는다 — 계산은 라우팅됐다는데 그림은 랙-랙을
          // 직선(대각선)으로 잇는 어긋남을 없애고, 트레이가 꺾이는 지점마다 같이 꺾이게 한다.
          const route = findTrayRoute(project.equips, { x: rackA.x, y: rackA.y }, { x: rackB.x, y: rackB.y })
          // 같은 랙 쌍(rackA↔rackB)을 지나는 트레이 구간(dropA/spineMid/dropB)은 route가
          // 랙 좌표에서만 계산돼 그 랙 쌍의 모든 케이블이 완전히 같은 좌표를 지나 한 줄로
          // 겹쳐 보였다 — laneOffset으로 케이블마다 트레이 높이를 살짝 벌린다(가로 스팬은
          // 그대로 두고 층만 나눠 쌓는 방식이라 트레이 경로의 직각 꺾임은 그대로 유지된다).
          const trayY = (route ? (route.pathType === 'underfloor' ? -0.727 : 3.2) : nearestTrayHeight(project, posA, posB)) + laneOffset(laneIndex, laneCount)
          // cornerA/B는 아직 장비 높이(y) 그대로다 — 같은 x/z로 트레이 높이까지 수직으로만
          // 오르내리는 지점을 하나 끼워 넣어야 "90도로 꺾여 바닥으로" 요구대로 된다. 이 지점
          // 없이 곧장 트레이 중심점으로 이으면 높이와 좌우가 동시에 바뀌어 대각선이 생긴다.
          const dropA = new THREE.Vector3(cornerA.x, trayY, cornerA.z)
          const dropB = new THREE.Vector3(cornerB.x, trayY, cornerB.z)
          const spineMid = route && route.points.length
            ? route.points.map(p => new THREE.Vector3(p.x, trayY, p.y))
            : [] // 방어적 폴백(이론상 routed=true면 항상 찾아져야 함) — dropA→dropB 직선.
          return [posA, ...railA, dropA, ...spineMid, dropB, ...[...railB].reverse(), posB]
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

// 랙 쌍(rackA↔rackB)별로 그 사이를 지나는 커넥션들을 묶어 lane 인덱스를 매긴다 — 같은
// 랙 쌍의 트레이 구간이 완전히 겹치는 문제를 buildCableMesh의 laneOffset으로 풀기 위한
// 전처리(순서는 커넥션 id로 고정해 리렌더마다 흔들리지 않게 한다).
function computeCableLanes(project: FloorProject): Map<string, { laneIndex: number; laneCount: number }> {
  const groups = new Map<string, string[]>()
  for (const conn of project.connections) {
    const assetA = project.assets.find(a => a.id === conn.assetA)
    const assetB = project.assets.find(a => a.id === conn.assetB)
    const devA = project.devices.find(d => d.id === assetA?.deviceId)
    const devB = project.devices.find(d => d.id === assetB?.deviceId)
    if (!devA || !devB || devA.rackId === devB.rackId) continue
    const key = [devA.rackId, devB.rackId].sort().join('|')
    const arr = groups.get(key) ?? []
    arr.push(conn.id)
    groups.set(key, arr)
  }
  const lanes = new Map<string, { laneIndex: number; laneCount: number }>()
  for (const ids of groups.values()) {
    ids.sort()
    ids.forEach((id, i) => lanes.set(id, { laneIndex: i, laneCount: ids.length }))
  }
  return lanes
}

const textureCache = new Map<string, THREE.Texture>()
const loader = new THREE.TextureLoader()

// 랙 도어(닫힘) 알파맵 — 망사(퍼포레이션) 패턴. 흰 배경(불투명) 위에 검은 원(구멍, 알파 0)을
// 격자로 찍어 alphaMap으로 쓰면 원 부분만 뒤가 비쳐 보인다. 랙 크기와 무관하게 재사용하는
// 단일 텍스처라 repeat은 고정값(적당한 구멍 밀도)으로 한 번만 설정한다.
let meshDoorAlphaTex: THREE.Texture | null = null
function getMeshDoorAlphaTexture(): THREE.Texture {
  if (meshDoorAlphaTex) return meshDoorAlphaTex
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#000000'
  const step = 16, holeR = 5
  for (let y = step / 2; y < size; y += step) {
    for (let x = step / 2; x < size; x += step) {
      ctx.beginPath()
      ctx.arc(x, y, holeR, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(6, 14)
  meshDoorAlphaTex = tex
  return tex
}

function getFrontTexture(url: string): THREE.Texture | null {
  if (!url) return null
  // base64 dataUrl은 앞 100자를 캐시 키로 사용
  const cacheKey = url.length > 200 ? url.slice(0, 100) : url
  if (textureCache.has(cacheKey)) return textureCache.get(cacheKey)!
  const tex = loader.load(url, () => {})
  textureCache.set(cacheKey, tex)
  return tex
}

export interface Scene3DHandle {
  capture: (type: 'png' | 'jpg') => void
  exportGltf: () => void
}

export const Scene3D = forwardRef<Scene3DHandle, { onRackDblClick?: (rackId: string) => void; doorsClosed?: boolean }>(
function Scene3D({ onRackDblClick, doorsClosed }, ref) {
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
  // specs가 바뀔 때(비동기 로딩 완료·라이브러리 깊이 수정 등) 케이블 캐시를 무효화하기 위한 참조.
  const prevCableSpecsRef = useRef<unknown>(null)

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

      // 랙 도어(닫힘 상태) — 전면에 망사 타입 퍼포레이션 도어를 부착. 완전 차단이 아니라
      // alphaMap 구멍 사이로 내부 장비가 비쳐 보이도록 transparent 재질을 쓴다.
      if (doorsClosed) {
        const doorGeo = new THREE.BoxGeometry(tW * 0.9, rH, sideT)
        const doorMat = new THREE.MeshStandardMaterial({
          color: panelColor,
          alphaMap: getMeshDoorAlphaTexture(),
          transparent: true,
          side: THREE.DoubleSide,
          metalness: 0.5,
          roughness: 0.6,
        })
        const doorMesh = new THREE.Mesh(doorGeo, doorMat)
        doorMesh.position.set(0, 0, hd + sideT / 2)
        doorMesh.userData = { kind: 'rack', rackId: rack.id }
        doorMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(doorGeo), new THREE.LineBasicMaterial({ color: edgeColor })))
        frameGroup.add(doorMesh)
      }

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
        // Server/Network/Storage는 은색 금속 박스로 표현 — 나머지 카테고리는 기존 무광 재질 유지
        const isMetal = d.category === 'Server' || d.category === 'Network' || d.category === 'Storage'
        const metalProps = isMetal ? { metalness: 0.85, roughness: 0.35 } : {}
        const sideMat = new THREE.MeshStandardMaterial({ color, ...metalProps })
        const frontImageUrl = d.frontImageUrl || spec?.frontImageUrl
        const frontTex = frontImageUrl ? getFrontTexture(frontImageUrl) : null
        const frontMat = frontTex
          ? new THREE.MeshStandardMaterial({ map: frontTex })
          : new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: isMetal ? 0.05 : 0.2, ...metalProps })

        const backImageUrl = d.backImageUrl || spec?.backImageUrl
        const backTex = backImageUrl ? getFrontTexture(backImageUrl) : null
        const backMat = backTex
          ? new THREE.MeshStandardMaterial({ map: backTex })
          : sideMat

        // BoxGeometry face: +X, -X, +Y, -Y, +Z(앞면→카메라), -Z(뒷면)
        const bMesh = new THREE.Mesh(bGeo, [sideMat, sideMat, sideMat, sideMat, frontMat, backMat])

        // frameGroup 로컬: Y는 rH/2 기준으로 offset, Z는 앞면(+hd)에 붙임
        const localY = (d.uStart + (d.uHeight - 1) / 2) * 0.05 - rH / 2
        bMesh.position.set(0, localY, hd - bD / 2)
        bMesh.userData = { kind: 'device', deviceId: d.id, rackId: rack.id }
        frameGroup.add(bMesh)

        // 이전대상 배지 — 이 장비에 꽂힌 자산이 '이전대상'이면 박스 위에 라벨 스프라이트 표시
        const deviceAsset = project.assets.find(a => a.deviceId === d.id)
        if (deviceAsset?.status === '이전대상') {
          const badgeCanvas = document.createElement('canvas')
          badgeCanvas.width = 160; badgeCanvas.height = 40
          const bctx = badgeCanvas.getContext('2d')!
          bctx.fillStyle = 'rgba(245,158,11,0.95)'
          bctx.roundRect(2, 2, 156, 36, 8)
          bctx.fill()
          bctx.fillStyle = '#1f2937'
          bctx.font = 'bold 20px sans-serif'
          bctx.textAlign = 'center'
          bctx.textBaseline = 'middle'
          bctx.fillText('이전예정', 80, 21)
          const badgeTex = new THREE.CanvasTexture(badgeCanvas)
          const badgeMat = new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false })
          const badgeSprite = new THREE.Sprite(badgeMat)
          badgeSprite.scale.set(0.5, 0.125, 1)
          badgeSprite.position.set(0, localY + bH / 2 + 0.08, hd - bD / 2)
          badgeSprite.renderOrder = 999
          frameGroup.add(badgeSprite)
        }
      })
    })
  }, [project, selection, specs, doorsClosed])

  // ── Cable meshes: dg 재생성 루프 밖의 별도 그룹 + 연결id별 캐싱 ──────
  // selection이 바뀔 때마다(랙 클릭 등) 위 useEffect가 dg 전체를 다시 그리지만,
  // 이 effect는 project.connections 자체가 바뀔 때만 돌아 케이블 지오메트리를
  // 다시 만들지 않는다(수백 개로 늘어나도 무관한 클릭에서 프레임이 안 끊기게).
  useEffect(() => {
    const t = threeRef.current
    if (!t || !project) return
    const { cableGroup, cableMeshMap } = t

    // specs는 useLiveQuery로 비동기 로딩된다 — 처음엔 빈 배열로 케이블이 먼저 그려지고
    // 나중에 실제 라이브러리 깊이가 도착하는 경우가 흔한데, id별 캐시가 있으면 그 이후로는
    // 안 바뀌어서 장비를 뚫고 지나가는 잘못된 좌표가 영구히 남는다. specs 참조가 바뀌면
    // (로딩 완료·깊이 수정 등) 살아있는 커넥션도 캐시를 버리고 전부 다시 그린다.
    const specsChanged = prevCableSpecsRef.current !== specs
    prevCableSpecsRef.current = specs

    const liveIds = new Set(project.connections.map(c => c.id))
    for (const [id, obj] of cableMeshMap) {
      if (!specsChanged && liveIds.has(id)) continue
      obj.traverse(o => {
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        const mat = m.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(mm => mm.dispose())
      })
      cableGroup.remove(obj)
      cableMeshMap.delete(id)
    }
    const lanes = computeCableLanes(project)
    for (const conn of project.connections) {
      if (cableMeshMap.has(conn.id)) continue
      const lane = lanes.get(conn.id)
      const mesh = buildCableMesh(project, conn, specs, lane?.laneIndex ?? 0, lane?.laneCount ?? 1)
      if (!mesh) continue
      cableMeshMap.set(conn.id, mesh)
      cableGroup.add(mesh)
    }
    t.cableHitMeshes = Array.from(cableMeshMap.values()) as THREE.Mesh[]
  }, [project?.connections, project?.racks, project?.devices, project?.assets, specs])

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
