import { useProjectStore } from '@/store/projectStore'
import { TILE_MM, calcCap, clamp } from '@/lib/utils'
import type { RackType, DoorType } from '@/types'

const DOOR_TYPES: DoorType[] = ['유리문', '철문', '나무문']

const EQUIP_LABEL: Record<string, string> = { CRAC:'항온항습기', UPS:'UPS', CABLE_TRAY:'통신배관', PDU:'분전반', FIRE_SUPPRESSION:'소화설비', DESK:'책상', WALL_TV:'벽걸이TV' }

const RACK_TYPES: RackType[] = ['서버랙', '네트워크랙', '통신랙', '오픈랙']
const RACK_U_OPTIONS = [12, 18, 24, 27, 30, 36, 40, 42, 44, 45, 46, 47, 48, 52]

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
  const { project, selection, updateRack, updateColumn, updateDoor, updatePdu, removeRack, removeWall, removeDoor, removeColumn, removePdu, updateEquip, removeEquip, openRackModal } = useProjectStore()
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
        <button onClick={() => { if (confirm('Rack을 삭제하시겠습니까?')) removeRack(id) }} style={btnDanger}>삭제</button>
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
        <button onClick={() => updateEquip(id, { w: eq.h, h: eq.w, rotation: (eq.rotation + 90) % 360 })} style={btnSec}>90° 회전</button>
        <button onClick={() => { if (confirm(`${EQUIP_LABEL[eq.kind] ?? eq.kind}을 삭제하시겠습니까?`)) removeEquip(id) }} style={btnDanger}>삭제</button>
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
