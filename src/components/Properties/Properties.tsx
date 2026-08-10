import { useState, useEffect } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { TILE_MM, calcCap, clamp } from '@/lib/utils'
import type { RackType, DoorType, Wall, FloorEquip } from '@/types'

// 90° 회전 시 이미 붙어있던 벽에서 떨어지지 않도록, 회전 전 맞닿아 있던 벽을 찾아
// 회전 후에도 같은 벽에 계속 붙어 있도록 x/y를 보정한다.
const WALL_SNAP = 0.6
function rotateEquipFlush(eq: FloorEquip, walls: Wall[]): Partial<FloorEquip> {
  const cx = eq.x + eq.w / 2, cy = eq.y + eq.h / 2
  const oldSwapped = (((eq.rotation % 180) + 180) % 180) === 90
  const oldW = oldSwapped ? eq.h : eq.w, oldH = oldSwapped ? eq.w : eq.h
  const oldBox = { x: cx - oldW / 2, y: cy - oldH / 2, w: oldW, h: oldH }

  let flush: { axis: 'x' | 'y'; edge: 'min' | 'max'; coord: number } | null = null
  for (const w of walls) {
    const hor = Math.abs(w.y2 - w.y1) < 0.05
    const ver = Math.abs(w.x2 - w.x1) < 0.05
    if (hor) {
      if (Math.abs(oldBox.y - w.y1) < WALL_SNAP) { flush = { axis: 'y', edge: 'min', coord: w.y1 }; break }
      if (Math.abs(oldBox.y + oldBox.h - w.y1) < WALL_SNAP) { flush = { axis: 'y', edge: 'max', coord: w.y1 }; break }
    }
    if (ver) {
      if (Math.abs(oldBox.x - w.x1) < WALL_SNAP) { flush = { axis: 'x', edge: 'min', coord: w.x1 }; break }
      if (Math.abs(oldBox.x + oldBox.w - w.x1) < WALL_SNAP) { flush = { axis: 'x', edge: 'max', coord: w.x1 }; break }
    }
  }

  const rotation = (eq.rotation + 90) % 360
  if (!flush) return { rotation }

  const newSwapped = (((rotation % 180) + 180) % 180) === 90
  const newW = newSwapped ? eq.h : eq.w, newH = newSwapped ? eq.w : eq.h

  if (flush.axis === 'y') {
    const newBoxY = flush.edge === 'min' ? flush.coord : flush.coord - newH
    return { rotation, y: Math.round((newBoxY + newH / 2 - eq.h / 2) * 2) / 2 }
  }
  const newBoxX = flush.edge === 'min' ? flush.coord : flush.coord - newW
  return { rotation, x: Math.round((newBoxX + newW / 2 - eq.w / 2) * 2) / 2 }
}

const DOOR_TYPES: DoorType[] = ['유리문', '철문', '나무문']

const EQUIP_LABEL: Record<string, string> = { CRAC:'항온항습기', UPS:'UPS', CABLE_TRAY:'통신배관', PDU:'분전반', FIRE_SUPPRESSION:'소화설비', DESK:'책상', WALL_TV:'벽걸이TV' }

const RACK_TYPES: RackType[] = ['서버랙', '네트워크랙', '통신랙', '오픈랙']
const RACK_U_OPTIONS = [12, 18, 24, 27, 30, 36, 40, 42, 44, 45, 46, 47, 48, 52]

const RACK_DEFAULT_COLOR: Record<string, string> = { 서버랙: '#1e3a52', 네트워크랙: '#1a3d2a', 통신랙: '#3a2a52', 오픈랙: '#4a3a20' }
const DOOR_DEFAULT_COLOR: Record<string, string> = { 유리문: '#dbeafe', 철문: '#d1d5db', 나무문: '#d4a574' }
const EQUIP_DEFAULT_COLOR: Record<string, string> = {
  CRAC: '#bfdbfe', UPS: '#fef08a', CABLE_TRAY: '#d1fae5', PDU: '#fde8d0',
  FIRE_SUPPRESSION: '#fee2e2', DESK: '#fef9c3', WALL_TV: '#e0e7ff',
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

function ColorField({ value, defaultColor, onChange, onReset }: { value?: string; defaultColor: string; onChange: (c: string) => void; onReset: () => void }) {
  const current = value ?? defaultColor
  const rgb = hexToRgb(current) ?? { r: 0, g: 0, b: 0 }
  const [hexInput, setHexInput] = useState(current)
  useEffect(() => { setHexInput(current) }, [current])

  return (
    <div>
      <div style={lbl}>색상</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="color" value={current} onChange={e => onChange(e.target.value)}
          style={{ width: 32, height: 28, padding: 0, border: '1px solid #d1d5db', borderRadius: 4, cursor: 'pointer' }}/>
        <input value={hexInput} onChange={e => {
          const v = e.target.value
          setHexInput(v)
          const parsed = hexToRgb(v)
          if (parsed) onChange(rgbToHex(parsed.r, parsed.g, parsed.b))
        }} onBlur={() => { if (!hexToRgb(hexInput)) setHexInput(current) }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          placeholder="#rrggbb"
          style={{ flex: 1, minWidth: 0, padding: '5px 7px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12, boxSizing: 'border-box' }}/>
        {value && <button onClick={onReset} style={{ padding: '4px 8px', fontSize: 11, border: '1px solid #d1d5db', borderRadius: 4, cursor: 'pointer', background: '#f9fafb' }}>초기화</button>}
      </div>
      <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
        {(['r', 'g', 'b'] as const).map(ch => (
          <label key={ch} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3 }}>
            <span style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase' }}>{ch}</span>
            <input type="number" min={0} max={255} value={rgb[ch]}
              onChange={e => {
                const n = clamp(+e.target.value || 0, 0, 255)
                onChange(rgbToHex(ch === 'r' ? n : rgb.r, ch === 'g' ? n : rgb.g, ch === 'b' ? n : rgb.b))
              }}
              style={{ width: 0, flex: 1, padding: '4px 5px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 11, boxSizing: 'border-box' }}/>
          </label>
        ))}
      </div>
    </div>
  )
}

function Bar({ label, used, total, color }: { label: string; used: number; total: number; color: string }) {
  const pct = total ? clamp(Math.round(used / total * 100), 0, 100) : 0
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 2 }}>{label} {used}/{total}</div>
      <div style={{ height: 5, background: '#f3f4f6', borderRadius: 3 }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 3 }}/>
      </div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string | number }) {
  return <>
    <span style={{ fontSize: 11, color: '#9ca3af', paddingTop: 1 }}>{k}</span>
    <span style={{ fontSize: 12 }}>{v}</span>
  </>
}

export function Properties() {
  const { project, selection, updateRack, updateWall, updateColumn, updateDoor, updatePdu, removeRack, removeWall, removeDoor, removeColumn, removePdu, updateEquip, removeEquip, openRackModal, removeConnection } = useProjectStore()
  if (!project) return null

  const { type, id } = selection

  if (!type || !id) {
    return (
      <div style={{ padding: 14 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em', marginBottom: 12 }}>PROPERTIES</h6>
        <p style={{ fontSize: 12, color: '#9ca3af', lineHeight: 1.7 }}>선택된 객체가 없습니다.<br/>2D에서 클릭하거나 3D에서 선택하세요.</p>
      </div>
    )
  }

  if (type === 'rack') {
    const rack = project.racks.find(r => r.id === id)
    if (!rack) return null
    const devices = project.devices.filter(d => d.rackId === id)
    const cap = calcCap(rack, devices)
    const tW = rack.tileW || 1, tD = rack.tileD || 2
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>RACK</h6>

        {/* 이름 */}
        <div>
          <label style={lbl}>이름</label>
          <input value={rack.name} onChange={e => updateRack(id, { name: e.target.value })}
            style={{ width: '100%', padding: '5px 8px', border: '1px solid #2563eb', borderRadius: 4, fontSize: 13, boxSizing: 'border-box' }}/>
        </div>

        {/* 랙 타입 */}
        <div>
          <label style={lbl}>랙 종류</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {RACK_TYPES.map(t => (
              <button key={t} onClick={() => updateRack(id, { rackType: t })}
                style={{ padding: '3px 8px', fontSize: 11, borderRadius: 10, border: '1px solid', cursor: 'pointer',
                  background: (rack.rackType ?? '서버랙') === t ? '#2563eb' : '#f3f4f6',
                  color: (rack.rackType ?? '서버랙') === t ? '#fff' : '#374151',
                  borderColor: (rack.rackType ?? '서버랙') === t ? '#2563eb' : '#d1d5db' }}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* U 수 */}
        <div>
          <label style={lbl}>U 수</label>
          <select value={rack.u} onChange={e => updateRack(id, { u: +e.target.value })}
            style={{ width: '100%', padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }}>
            {RACK_U_OPTIONS.map(u => <option key={u} value={u}>{u}U ({u * 44.45}mm)</option>)}
          </select>
        </div>

        {/* 폭 */}
        <div>
          <div style={lbl}>폭</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updateRack(id, { tileW: Math.round(clamp(tW - 0.5, 0.5, 5) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{tW * TILE_MM}mm</span>
            <button onClick={() => updateRack(id, { tileW: Math.round(clamp(tW + 0.5, 0.5, 5) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>

        {/* 깊이 */}
        <div>
          <div style={lbl}>깊이</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updateRack(id, { tileD: Math.round(clamp(tD - 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{tD * TILE_MM}mm</span>
            <button onClick={() => updateRack(id, { tileD: Math.round(clamp(tD + 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>

        {/* 무게/전력 용량 */}
        <div>
          <label style={lbl}>무게 한도 (kg)</label>
          <input type="number" value={rack.weightCap} onChange={e => updateRack(id, { weightCap: +e.target.value })}
            style={{ width: '100%', padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12, boxSizing: 'border-box' }}/>
        </div>
        <div>
          <label style={lbl}>전력 한도 (kW)</label>
          <input type="number" value={rack.powerCap} onChange={e => updateRack(id, { powerCap: +e.target.value })}
            style={{ width: '100%', padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12, boxSizing: 'border-box' }}/>
        </div>

        <ColorField value={rack.color} defaultColor={RACK_DEFAULT_COLOR[rack.rackType ?? '서버랙']}
          onChange={c => updateRack(id, { color: c })} onReset={() => updateRack(id, { color: undefined })}/>

        {/* 정보 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="위치" v={`(${rack.x}, ${rack.y})`}/>
          <Row k="장비" v={`${devices.length}대`}/>
        </div>

        {/* 용량 바 */}
        <Bar label="U" used={cap.uUsed} total={cap.uTotal} color={cap.uColor}/>
        <Bar label="무게 (kg)" used={cap.weightUsed} total={cap.weightCap} color={cap.weightColor}/>
        <Bar label="전력 (kW)" used={cap.powerUsed} total={cap.powerCap} color={cap.powerColor}/>

        <button onClick={() => openRackModal(id)} style={btnPrimary}>장비 관리 열기</button>
        <button onClick={() => updateRack(id, { rotation: ((rack.rotation ?? 0) + 90) % 360 })} style={btnSec}>90° 회전</button>
        <button onClick={() => {
          const deviceIds = new Set(devices.map(d => d.id))
          const linkedAssetIds = new Set(project.assets.filter(a => a.deviceId && deviceIds.has(a.deviceId)).map(a => a.id))
          const connCount = project.connections.filter(c => linkedAssetIds.has(c.assetA) || linkedAssetIds.has(c.assetB)).length
          const msg = connCount > 0 ? `Rack을 삭제하시겠습니까? 연결된 케이블 ${connCount}개도 함께 삭제됩니다.` : 'Rack을 삭제하시겠습니까?'
          if (confirm(msg)) removeRack(id)
        }} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'wall') {
    const wall = project.walls.find(w => w.id === id)
    if (!wall) return null
    const len = Math.round(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * TILE_MM)
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>벽</h6>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="길이" v={`${len}mm`}/>
          <Row k="힌트" v="끝점 드래그로 조절"/>
        </div>
        <ColorField value={wall.color} defaultColor="#9ca3af"
          onChange={c => updateWall(id, { color: c })} onReset={() => updateWall(id, { color: undefined })}/>
        <button onClick={() => { if (confirm('벽을 삭제하시겠습니까?')) removeWall(id) }} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'door') {
    const door = project.doors.find(d => d.id === id)
    if (!door) return null
    const rot = door.rotation ?? 0
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>문</h6>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="폭" v={`${Math.round(door.w * TILE_MM)}mm`}/>
          <Row k="방향" v={`${rot}°`}/>
          <Row k="힌트" v="끝점 드래그로 크기 조절"/>
        </div>
        <div>
          <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>문 종류</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {DOOR_TYPES.map(t => (
              <button key={t} onClick={() => updateDoor(id, { doorType: t })}
                style={{ flex: 1, padding: '5px 4px', fontSize: 11, border: '1px solid',
                  borderColor: (door.doorType ?? '유리문') === t ? '#2563eb' : '#d1d5db',
                  background: (door.doorType ?? '유리문') === t ? '#eff6ff' : '#fff',
                  color: (door.doorType ?? '유리문') === t ? '#2563eb' : '#374151',
                  borderRadius: 4, cursor: 'pointer' }}>{t}</button>
            ))}
          </div>
        </div>
        <ColorField value={door.color} defaultColor={DOOR_DEFAULT_COLOR[door.doorType ?? '유리문']}
          onChange={c => updateDoor(id, { color: c })} onReset={() => updateDoor(id, { color: undefined })}/>
        <button onClick={() => updateDoor(id, { rotation: (rot + 90) % 360 })} style={btnSec}>90° 회전</button>
        <button onClick={() => removeDoor(id)} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'column') {
    const col = project.columns.find(c => c.id === id)
    if (!col) return null
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>기둥</h6>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="크기" v={`${Math.round(col.size * TILE_MM)}mm`}/>
          <Row k="힌트" v="모서리 드래그로 조절"/>
        </div>
        <ColorField value={col.color} defaultColor="#9ca3af"
          onChange={c => updateColumn(id, { color: c })} onReset={() => updateColumn(id, { color: undefined })}/>
        <button onClick={() => removeColumn(id)} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'pdu') {
    const pdu = project.pdus.find(p => p.id === id)
    if (!pdu) return null
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>분전반</h6>
        <div>
          <label style={lbl}>이름</label>
          <input value={pdu.name} onChange={e => updatePdu(id, { name: e.target.value })}
            style={{ width: '100%', padding: '5px 8px', border: '1px solid #2563eb', borderRadius: 4, fontSize: 13, boxSizing: 'border-box' }}/>
        </div>
        <div>
          <div style={lbl}>폭</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updatePdu(id, { w: Math.round(clamp(pdu.w - 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{Math.round(pdu.w * TILE_MM)}mm</span>
            <button onClick={() => updatePdu(id, { w: Math.round(clamp(pdu.w + 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>
        <div>
          <div style={lbl}>깊이</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updatePdu(id, { h: Math.round(clamp(pdu.h - 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{Math.round(pdu.h * TILE_MM)}mm</span>
            <button onClick={() => updatePdu(id, { h: Math.round(clamp(pdu.h + 0.5, 0.5, 6) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="방향" v={`${pdu.rotation ?? 0}°`}/>
          <Row k="위치" v={`(${pdu.x}, ${pdu.y})`}/>
        </div>
        <button onClick={() => updatePdu(id, { w: pdu.h, h: pdu.w, rotation: (pdu.rotation + 90) % 360 })} style={btnSec}>90° 회전</button>
        <button onClick={() => { if (confirm('분전반을 삭제하시겠습니까?')) removePdu(id) }} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'equip') {
    const eq = project.equips?.find(e => e.id === id)
    if (!eq) return null
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>{EQUIP_LABEL[eq.kind] ?? eq.kind}</h6>
        <div>
          <label style={lbl}>이름</label>
          <input value={eq.name} onChange={e => updateEquip(id, { name: e.target.value })}
            style={{ width: '100%', padding: '5px 8px', border: '1px solid #2563eb', borderRadius: 4, fontSize: 13, boxSizing: 'border-box' }}/>
        </div>
        {eq.kind === 'CABLE_TRAY' && (
          <div>
            <label style={lbl}>배관 경로</label>
            <select value={eq.cablePath ?? 'overhead'} onChange={e => updateEquip(id, { cablePath: e.target.value as any })}
              style={{ width: '100%', padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12 }}>
              <option value="overhead">상단 (Overhead)</option>
              <option value="underfloor">바닥하부 (Underfloor)</option>
            </select>
          </div>
        )}
        <div>
          <div style={lbl}>폭</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updateEquip(id, { w: Math.round(clamp(eq.w - 0.5, 0.5, 8) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{Math.round(eq.w * TILE_MM)}mm</span>
            <button onClick={() => updateEquip(id, { w: Math.round(clamp(eq.w + 0.5, 0.5, 8) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>
        <div>
          <div style={lbl}>{eq.kind === 'WALL_TV' ? '높이' : '깊이'}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button onClick={() => updateEquip(id, { h: Math.round(clamp(eq.h - 0.5, 0.5, 8) * 2) / 2 })} style={stepBtn}>－</button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{Math.round(eq.h * TILE_MM)}mm</span>
            <button onClick={() => updateEquip(id, { h: Math.round(clamp(eq.h + 0.5, 0.5, 8) * 2) / 2 })} style={stepBtn}>＋</button>
          </div>
        </div>
        <ColorField value={eq.color} defaultColor={EQUIP_DEFAULT_COLOR[eq.kind] ?? '#f3f4f6'}
          onChange={c => updateEquip(id, { color: c })} onReset={() => updateEquip(id, { color: undefined })}/>
        <button onClick={() => updateEquip(id, rotateEquipFlush(eq, project.walls))} style={btnSec}>90° 회전</button>
        <button onClick={() => { if (confirm(`${EQUIP_LABEL[eq.kind] ?? eq.kind}을 삭제하시겠습니까?`)) removeEquip(id) }} style={btnDanger}>삭제</button>
      </div>
    )
  }

  if (type === 'connection') {
    const conn = project.connections.find(c => c.id === id)
    if (!conn) return null
    const assetLabel = (aid: string) => project.assets.find(a => a.id === aid)?.assetNumber ?? aid
    return (
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h6 style={{ fontSize: 11, color: '#6b7280', letterSpacing: '.06em' }}>케이블 연결</h6>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px' }}>
          <Row k="A" v={`${assetLabel(conn.assetA)} #${conn.portA + 1}`}/>
          <Row k="B" v={`${assetLabel(conn.assetB)} #${conn.portB + 1}`}/>
          <Row k="타입" v={conn.cableType}/>
          <Row k="길이" v={`${(conn.stockMm / 1000).toFixed(1)}m`}/>
          <Row k="낭비" v={`${(conn.wasteMm / 1000).toFixed(1)}m`}/>
          <Row k="배선" v={conn.routed ? '트레이 라우팅됨' : '⚠ 미배선(직선 폴백)'}/>
        </div>
        <button onClick={() => removeConnection(id)} style={btnDanger}>연결 삭제</button>
      </div>
    )
  }

  return null
}

const lbl: React.CSSProperties = { fontSize: 11, color: '#6b7280', display: 'block', marginBottom: 3 }
const stepBtn: React.CSSProperties = { width: 28, height: 28, border: '1px solid #d1d5db', background: '#f9fafb', cursor: 'pointer', borderRadius: 4, fontSize: 16 }
const btnPrimary: React.CSSProperties = { padding: '7px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontSize: 13 }
const btnSec: React.CSSProperties = { padding: '7px 0', background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 5, cursor: 'pointer', fontSize: 13 }
const btnDanger: React.CSSProperties = { padding: '7px 0', background: '#fff', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 5, cursor: 'pointer', fontSize: 13 }
