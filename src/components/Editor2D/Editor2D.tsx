import { useRef, useState, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { TILE, TILE_MM, clamp, snap, snapHalf, calcCap, CAT_COLOR } from '@/lib/utils'
import type { EditTool, SelectType, Wall, Rack, Pdu, EquipKind } from '@/types'

const TOOL_LABELS: Record<string, string> = {
  wall: '벽', door: '문', column: '기둥', rack: 'Rack', pdu: '분전반', equip: '설비'
}

const EQUIP_COLOR: Record<EquipKind, string> = {
  CRAC: '#bfdbfe',
  UPS: '#fef08a',
  CABLE_TRAY: '#d1fae5',
  PDU: '#fde8d0',
  FIRE_SUPPRESSION: '#fee2e2',
  DESK: '#fef9c3',
  WALL_TV: '#e0e7ff',
}
const EQUIP_LABEL: Record<EquipKind, string> = {
  CRAC: '항온항습기', UPS: 'UPS', CABLE_TRAY: '통신배관', PDU: '분전반',
  FIRE_SUPPRESSION: '소화설비', DESK: '책상', WALL_TV: '벽걸이TV',
}

export const Editor2D = forwardRef<SVGSVGElement>(function Editor2D(_, ref) {
  const {
    project, editTool, selection,
    setTool, select,
    addWall, updateWall, removeWall,
    addDoor, updateDoor,
    addEquip, updateEquip, removeEquip,
    addColumn, updateColumn,
    addPdu, updatePdu,
    addRack, updateRack,
    openRackModal,
    setFloorSize,
  } = useProjectStore()

  const svgRef = useRef<SVGSVGElement>(null)
  useImperativeHandle(ref, () => svgRef.current!, [])

  // Drag state refs (not state to avoid re-renders)
  const rackDrag = useRef<{ id: string; moved: boolean; startX: number; startY: number; ox: number; oy: number } | null>(null)
  const wallEndDrag = useRef<{ wallId: string; end: '1' | '2' } | null>(null)
  const wallDraft = useRef<{ x: number; y: number } | null>(null)
  const doorResizeDrag = useRef<{ doorId: string; end: 'left' | 'right'; startX: number; startY: number; startX0: number; startY0: number; startW0: number; rotation: number } | null>(null)
  const doorDrag = useRef<{ id: string; moved: boolean; startX: number; startY: number; ox: number; oy: number } | null>(null)
  const colResizeDrag = useRef<{ colId: string; startX: number; startY: number; size0: number } | null>(null)
  const colDrag = useRef<{ id: string; startX: number; startY: number; ox: number; oy: number } | null>(null)
  const equipDrag = useRef<{ id: string; moved: boolean; startX: number; startY: number; ox: number; oy: number } | null>(null)
  const equipResizeDrag = useRef<{ id: string; axis: 'w' | 'h'; startX: number; startY: number; w0: number; h0: number } | null>(null)
  const [equipPickOpen, setEquipPickOpen] = useState(false)
  const pduDrag = useRef<{ id: string; moved: boolean; startX: number; startY: number; ox: number; oy: number } | null>(null)
  const pduResizeDrag = useRef<{ pduId: string; axis: 'w' | 'h'; startX: number; startY: number; w0: number; h0: number } | null>(null)
  const rackResizeDrag = useRef<{ rackId: string; axis: 'w' | 'd'; startX: number; startY: number; startW: number; startD: number } | null>(null)

  const [, forceUpdate] = useState(0)
  const redraw = () => forceUpdate(n => n + 1)

  if (!project) return <div style={{ padding: 40, opacity: .5 }}>프로젝트를 로드 중…</div>

  const { floorCols, floorRows, walls, doors, columns, pdus, racks, devices, equips } = project
  const svgW = floorCols * TILE, svgH = floorRows * TILE

  function svgPt(e: React.MouseEvent | MouseEvent) {
    const svg = svgRef.current!
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const svgP = pt.matrixTransform(svg.getScreenCTM()!.inverse())
    return { x: svgP.x / TILE, y: svgP.y / TILE }
  }

  function snapWall(x: number, y: number) {
    // Snap to nearest wall endpoint within 0.4 tiles
    for (const w of walls) {
      if (Math.hypot(w.x1 - x, w.y1 - y) < 0.4) return { x: w.x1, y: w.y1 }
      if (Math.hypot(w.x2 - x, w.y2 - y) < 0.4) return { x: w.x2, y: w.y2 }
    }
    return { x: snap(x), y: snap(y) }
  }

  function pduWallSnap(nx: number, ny: number, pw: number, ph: number) {
    const SNAP = 0.6
    let rx = nx, ry = ny
    for (const w of walls) {
      const hor = Math.abs(w.y2 - w.y1) < 0.05
      const ver = Math.abs(w.x2 - w.x1) < 0.05
      if (hor) {
        if (Math.abs(ry - w.y1) < SNAP) ry = w.y1
        else if (Math.abs(ry + ph - w.y1) < SNAP) ry = w.y1 - ph
      }
      if (ver) {
        if (Math.abs(rx - w.x1) < SNAP) rx = w.x1
        else if (Math.abs(rx + pw - w.x1) < SNAP) rx = w.x1 - pw
      }
    }
    return { x: rx, y: ry }
  }

  const selId = selection.id
  const selType = selection.type

  function onSvgMouseMove(e: React.MouseEvent) {
    const p = svgPt(e)

    if (wallEndDrag.current) {
      const { wallId, end } = wallEndDrag.current
      const { x: gx, y: gy } = snapWall(p.x, p.y)
      if (end === '1') updateWall(wallId, { x1: gx, y1: gy })
      else updateWall(wallId, { x2: gx, y2: gy })
      return
    }
    if (doorDrag.current) {
      const { id, startX, startY, ox, oy } = doorDrag.current
      doorDrag.current.moved = true
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      updateDoor(id, { x: Math.max(0, ox + dx), y: Math.max(0, oy + dy) })
      return
    }
    if (doorResizeDrag.current) {
      const { doorId, end, startX, startY, startX0, startY0, startW0, rotation } = doorResizeDrag.current
      const rad = (rotation * Math.PI) / 180
      const rawDx = (e.clientX - startX) / TILE
      const rawDy = (e.clientY - startY) / TILE
      // 문 방향으로 투영
      const delta = rawDx * Math.cos(rad) + rawDy * Math.sin(rad)
      if (end === 'left') {
        const nw = Math.max(0.5, startW0 - delta)
        const shiftX = (startW0 - nw) * Math.cos(rad)
        const shiftY = (startW0 - nw) * Math.sin(rad)
        updateDoor(doorId, { x: startX0 + shiftX, y: startY0 + shiftY, w: nw })
      } else {
        updateDoor(doorId, { w: Math.max(0.5, startW0 + delta) })
      }
      return
    }
    if (equipResizeDrag.current) {
      const { id, axis, startX, startY, w0, h0 } = equipResizeDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      if (axis === 'w') updateEquip(id, { w: Math.round(clamp(w0 + dx, 0.5, 12) * 2) / 2 })
      else              updateEquip(id, { h: Math.round(clamp(h0 + dy, 0.5, 12) * 2) / 2 })
      return
    }
    if (equipDrag.current) {
      const { id, startX, startY, ox, oy } = equipDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) equipDrag.current!.moved = true
      updateEquip(id, { x: Math.round(clamp(ox + dx, 0, floorCols - 0.5) * 2) / 2, y: Math.round(clamp(oy + dy, 0, floorRows - 0.5) * 2) / 2 })
      return
    }
    if (colDrag.current) {
      const { id, startX, startY, ox, oy } = colDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      updateColumn(id, { x: Math.round(clamp(ox + dx, 0, floorCols - 0.25) * 4) / 4, y: Math.round(clamp(oy + dy, 0, floorRows - 0.25) * 4) / 4 })
      return
    }
    if (colResizeDrag.current) {
      const { colId, startX, startY, size0 } = colResizeDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      const ns = Math.round(clamp(size0 + Math.max(dx, dy), 0.25, 3) * 4) / 4
      updateColumn(colId, { size: ns })
      return
    }
    if (pduResizeDrag.current) {
      const { pduId, axis, startX, startY, w0, h0 } = pduResizeDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      if (axis === 'w') updatePdu(pduId, { w: Math.round(clamp(w0 + dx, 0.5, 5) * 2) / 2 })
      else updatePdu(pduId, { h: Math.round(clamp(h0 + dy, 0.5, 5) * 2) / 2 })
      return
    }
    if (pduDrag.current) {
      const d = pduDrag.current
      const dx = (e.clientX - d.startX) / TILE, dy = (e.clientY - d.startY) / TILE
      if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) d.moved = true
      const pdu = pdus.find(x => x.id === d.id)!
      let nx = Math.round(clamp(d.ox + dx, 0, floorCols - 1) * 2) / 2
      let ny = Math.round(clamp(d.oy + dy, 0, floorRows - 1) * 2) / 2
      const snapped = pduWallSnap(nx, ny, pdu.w, pdu.h)
      updatePdu(d.id, { x: snapped.x, y: snapped.y })
      return
    }
    if (rackResizeDrag.current) {
      const { rackId, axis, startX, startY, startW, startD } = rackResizeDrag.current
      const dx = (e.clientX - startX) / TILE, dy = (e.clientY - startY) / TILE
      if (axis === 'w') {
        const tw = Math.round(clamp(startW + dx, 0.5, 6) * 2) / 2
        updateRack(rackId, { tileW: tw })
      } else {
        const td = Math.round(clamp(startD + dy, 0.5, 6) * 2) / 2
        updateRack(rackId, { tileD: td })
      }
      return
    }
    if (rackDrag.current) {
      const d = rackDrag.current
      const dx = (e.clientX - d.startX) / TILE, dy = (e.clientY - d.startY) / TILE
      if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) d.moved = true
      const nx = clamp(snap(d.ox + dx), 0, floorCols - 1)
      const ny = clamp(snap(d.oy + dy), 0, floorRows - 1)
      updateRack(d.id, { x: nx, y: ny })
    }
  }

  function onSvgMouseUp() {
    wallEndDrag.current = null
    doorDrag.current = null
    doorResizeDrag.current = null
    colResizeDrag.current = null
    colDrag.current = null
    equipResizeDrag.current = null
    if (equipDrag.current) {
      if (!equipDrag.current.moved) select('equip', equipDrag.current.id)
      equipDrag.current = null; return
    }
    pduResizeDrag.current = null
    if (pduDrag.current) {
      if (!pduDrag.current.moved) select('pdu', pduDrag.current.id)
      pduDrag.current = null; return
    }
    if (rackDrag.current) {
      if (!rackDrag.current.moved) select('rack', rackDrag.current.id)
      rackDrag.current = null
    }
  }

  function onSvgClick(e: React.MouseEvent) {
    if (rackDrag.current?.moved || pduDrag.current?.moved) return
    const tool = editTool
    if (!tool) { select(null, null); return }
    const p = svgPt(e)
    const gx = snap(p.x), gy = snap(p.y)

    if (tool === 'rack') {
      const n = racks.length + 1
      addRack({ name: `RACK-${String(n).padStart(3, '0')}`, x: clamp(gx, 0, floorCols - 1), y: clamp(gy, 0, floorRows - 1), rotation: 0, tileW: 1, tileD: 2, u: 42, width: 600, depth: 1070, weightCap: 800, powerCap: 10, coolingCap: 10 })
    } else if (tool === 'column') {
      addColumn({ x: gx - 0.25, y: gy - 0.25, size: 0.5 })
    } else if (tool === 'door') {
      addDoor({ x: gx - 0.75, y: gy - 0.08, w: 1.5, h: 0.15 })
    } else if (tool === 'pdu') {
      const n = pdus.length + 1
      addPdu({ x: clamp(gx - 0.3, 0, floorCols - 1), y: clamp(gy - 0.5, 0, floorRows - 1), w: 0.6, h: 1, rotation: 0, name: `분전반-${String(n).padStart(3, '0')}` })
    } else if (tool === 'equip') {
      setEquipPickOpen(true)
      ;(window as any)._pendingEquipPt = { x: clamp(gx - 1, 0, floorCols - 2), y: clamp(gy - 1, 0, floorRows - 2) }
    } else if (tool === 'wall') {
      const { x: sx, y: sy } = snapWall(p.x, p.y)
      if (!wallDraft.current) {
        wallDraft.current = { x: sx, y: sy }; redraw()
      } else {
        const st = wallDraft.current; wallDraft.current = null
        if (st.x !== sx || st.y !== sy) addWall({ x1: st.x, y1: st.y, x2: sx, y2: sy })
        else redraw()
      }
    }
  }

  // ── Rendered elements ──────────────────────────────────────
  const wallsR = walls.map(w => {
    const isSel = selType === 'wall' && selId === w.id
    return { ...w, stroke: isSel ? '#2563eb' : '#9ca3af' }
  })

  const wallHandles: { cx: number; cy: number; wallId: string; end: '1' | '2' }[] = []
  if (selType === 'wall') {
    const w = walls.find(x => x.id === selId)
    if (w) {
      wallHandles.push({ cx: w.x1 * TILE, cy: w.y1 * TILE, wallId: w.id, end: '1' })
      wallHandles.push({ cx: w.x2 * TILE, cy: w.y2 * TILE, wallId: w.id, end: '2' })
    }
  }

  const doorsR = doors.map(d => {
    const isSel = selType === 'door' && selId === d.id
    const handles = isSel ? [
      { cx: d.x * TILE, cy: (d.y + d.h / 2) * TILE, end: 'left' as const },
      { cx: (d.x + d.w) * TILE, cy: (d.y + d.h / 2) * TILE, end: 'right' as const },
    ] : []
    return { ...d, isSel, handles }
  })

  const colsR = columns.map(c => {
    const isSel = selType === 'column' && selId === c.id
    const handle = isSel ? { x: (c.x + c.size) * TILE - 5, y: (c.y + c.size) * TILE - 5 } : null
    return { ...c, isSel, handle }
  })

  const pdusR = pdus.map(p => {
    const isSel = selType === 'pdu' && selId === p.id
    const resizeHandles = isSel ? [
      { x: (p.x + p.w) * TILE - 6, y: (p.y + p.h / 2) * TILE - 6, w: 8, h: 12, cursor: 'ew-resize', axis: 'w' as const },
      { x: (p.x + p.w / 2) * TILE - 6, y: (p.y + p.h) * TILE - 5, w: 12, h: 8, cursor: 'ns-resize', axis: 'h' as const },
    ] : []
    return { ...p, isSel, resizeHandles }
  })

  const racksR = racks.map(r => {
    const ir = devices.filter(d => d.rackId === r.id)
    const cap = calcCap(r, ir)
    const tW = r.tileW || 1, tD = r.tileD || 2
    const px = r.x * TILE, py = r.y * TILE, pw = tW * TILE, ph = tD * TILE
    const isSel = selType === 'rack' && selId === r.id
    const over = cap.uPct >= 100 || cap.weightPct >= 100 || cap.powerPct >= 100
    const resizeHandles = isSel ? [
      { x: px + pw - 6, y: py + ph / 2 - 6, w: 8, h: 12, cursor: 'ew-resize', axis: 'w' as const },
      { x: px + pw / 2 - 6, y: py + ph - 6, w: 12, h: 8, cursor: 'ns-resize', axis: 'd' as const },
    ] : []
    return { r, px, py, pw, ph, tW, tD, isSel, over, cap, ir: ir.length, resizeHandles }
  })

  const toolHint = editTool
    ? `${TOOL_LABELS[editTool]} 배치 모드${editTool === 'wall' ? (wallDraft.current ? ' — 끝점 클릭' : ' — 시작점 클릭') : ''}`
    : '선택 모드'

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 4, padding: '6px 10px', borderBottom: '1px solid #e5e7eb', flexWrap: 'wrap', alignItems: 'center', background: '#fff' }}>
        {([null, 'wall', 'door', 'column', 'rack', 'equip'] as (EditTool | null)[]).map(t => (
          <button key={String(t)} onClick={() => { wallDraft.current = null; setTool(t) }}
            style={{ padding: '4px 12px', fontSize: 12, borderRadius: 5, border: '1px solid', cursor: 'pointer',
              background: editTool === t ? '#2563eb' : '#f9fafb',
              color: editTool === t ? '#fff' : '#374151',
              borderColor: editTool === t ? '#2563eb' : '#d1d5db' }}>
            {t === null ? '선택' : `+ ${TOOL_LABELS[t]}`}
          </button>
        ))}
        <div style={{ width: 1, height: 18, background: '#e5e7eb', margin: '0 2px' }}/>
        <span style={{ fontSize: 11, color: '#6b7280' }}>
          {floorCols}×{floorRows} ({(floorCols * TILE_MM / 1000).toFixed(1)}m × {(floorRows * TILE_MM / 1000).toFixed(1)}m)
        </span>
        {(['cols+','cols-','rows+','rows-'] as const).map(op => (
          <button key={op} onClick={() => {
            if (op === 'cols+') setFloorSize(floorCols + 1, floorRows)
            else if (op === 'cols-') setFloorSize(floorCols - 1, floorRows)
            else if (op === 'rows+') setFloorSize(floorCols, floorRows + 1)
            else setFloorSize(floorCols, floorRows - 1)
          }} style={{ padding: '3px 8px', fontSize: 11, borderRadius: 4, border: '1px solid #d1d5db', cursor: 'pointer', background: '#f9fafb' }}>
            {op === 'cols+' ? '＋열' : op === 'cols-' ? '－열' : op === 'rows+' ? '＋행' : '－행'}
          </button>
        ))}
        <span style={{ fontSize: 11, color: '#9ca3af', marginLeft: 8 }}>{toolHint}</span>
      </div>

      {/* SVG canvas */}
      <div style={{ flex: 1, overflow: 'auto', background: '#f8f9fa' }}>
        <svg ref={svgRef} width={svgW} height={svgH} style={{ display: 'block', background: '#fff' }}
          onMouseMove={onSvgMouseMove} onMouseUp={onSvgMouseUp} onMouseLeave={onSvgMouseUp}
          onClick={onSvgClick}>

          {/* Grid */}
          {Array.from({ length: floorCols + 1 }, (_, i) => (
            <line key={`v${i}`} x1={i * TILE} y1={0} x2={i * TILE} y2={svgH} stroke="#e5e7eb" strokeWidth={1}/>
          ))}
          {Array.from({ length: floorRows + 1 }, (_, i) => (
            <line key={`h${i}`} x1={0} y1={i * TILE} x2={svgW} y2={i * TILE} stroke="#e5e7eb" strokeWidth={1}/>
          ))}

          {/* PDUs */}
          {pdusR.map(p => (
            <g key={p.id}>
              <rect x={p.x * TILE} y={p.y * TILE} width={p.w * TILE} height={p.h * TILE}
                fill="#fff3cd" stroke={p.isSel ? '#2563eb' : '#e67e00'} strokeWidth={p.isSel ? 2 : 1.5}
                cursor="grab"
                onMouseDown={e => { e.stopPropagation(); if (!editTool) pduDrag.current = { id: p.id, moved: false, startX: e.clientX, startY: e.clientY, ox: p.x, oy: p.y } }}/>
              <text x={(p.x + p.w / 2) * TILE} y={(p.y + p.h / 2) * TILE + 3} fontSize={8} textAnchor="middle" fill="#7a4a00">⚡ {p.name}</text>
              {p.resizeHandles.map((h, i) => (
                <rect key={i} x={h.x} y={h.y} width={h.w} height={h.h}
                  fill="#f5a623" stroke="#fff" strokeWidth={1.5} style={{ cursor: h.cursor }}
                  onMouseDown={e => { e.stopPropagation(); const pdu = pdus.find(x => x.id === p.id)!; pduResizeDrag.current = { pduId: p.id, axis: h.axis, startX: e.clientX, startY: e.clientY, w0: pdu.w, h0: pdu.h } }}/>
              ))}
            </g>
          ))}

          {/* Columns */}
          {colsR.map(c => (
            <g key={c.id}>
              <rect x={c.x * TILE} y={c.y * TILE} width={c.size * TILE} height={c.size * TILE}
                fill="#9ca3af" stroke={c.isSel ? '#2563eb' : '#6b7280'} strokeWidth={c.isSel ? 2 : 1} cursor="grab"
                onClick={e => { e.stopPropagation(); select('column', c.id) }}
                onMouseDown={e => { e.stopPropagation(); if (!editTool) { const col = columns.find(x => x.id === c.id)!; colDrag.current = { id: c.id, startX: e.clientX, startY: e.clientY, ox: col.x, oy: col.y } } }}/>
              {c.handle && (
                <rect x={c.handle.x} y={c.handle.y} width={8} height={8}
                  fill="#2563eb" stroke="#fff" strokeWidth={1.5} style={{ cursor: 'nwse-resize' }}
                  onMouseDown={e => { e.stopPropagation(); colResizeDrag.current = { colId: c.id, startX: e.clientX, startY: e.clientY, size0: c.size } }}/>
              )}
            </g>
          ))}

          {/* Walls */}
          {wallsR.map(w => (
            <line key={w.id} x1={w.x1 * TILE} y1={w.y1 * TILE} x2={w.x2 * TILE} y2={w.y2 * TILE}
              stroke={w.stroke} strokeWidth={6} strokeLinecap="square" cursor="pointer"
              onClick={e => { e.stopPropagation(); select('wall', w.id) }}/>
          ))}

          {/* Wall endpoint handles */}
          {wallHandles.map((h, i) => (
            <circle key={i} cx={h.cx} cy={h.cy} r={8} fill="#2563eb" stroke="#fff" strokeWidth={2} style={{ cursor: 'crosshair' }}
              onMouseDown={e => { e.stopPropagation(); e.preventDefault(); wallEndDrag.current = { wallId: h.wallId, end: h.end } }}/>
          ))}

          {/* Doors */}
          {doorsR.map(d => {
            const rot = d.rotation ?? 0
            const cx = (d.x + d.w / 2) * TILE, cy = (d.y + d.h / 2) * TILE
            return (
              <g key={d.id} transform={`rotate(${rot},${cx},${cy})`}>
                <rect x={d.x * TILE} y={d.y * TILE} width={d.w * TILE} height={Math.max(d.h * TILE, 6)}
                  fill={d.doorType === '철문' ? '#d1d5db' : d.doorType === '나무문' ? '#d4a574' : '#dbeafe'}
                  stroke={d.isSel ? '#2563eb' : d.doorType === '철문' ? '#6b7280' : d.doorType === '나무문' ? '#92400e' : '#3b82f6'}
                  strokeWidth={d.isSel ? 2.5 : 1.5} cursor="grab"
                  onClick={e => { e.stopPropagation(); select('door', d.id) }}
                  onMouseDown={e => { e.stopPropagation(); if (!editTool) { const door = doors.find(x => x.id === d.id)!; doorDrag.current = { id: d.id, moved: false, startX: e.clientX, startY: e.clientY, ox: door.x, oy: door.y } } }}/>
                {/* 문 호 표시 */}
                <path d={`M ${d.x * TILE} ${(d.y + d.h / 2) * TILE} A ${d.w * TILE} ${d.w * TILE} 0 0 1 ${(d.x + d.w) * TILE} ${(d.y + d.h / 2) * TILE}`}
                  fill="none" stroke={d.isSel ? '#2563eb' : '#93c5fd'} strokeWidth={1} strokeDasharray="3 2"/>
                {d.handles.map((h, i) => (
                  <circle key={i} cx={h.cx} cy={h.cy} r={7} fill="#2563eb" stroke="#fff" strokeWidth={2} style={{ cursor: rot % 180 === 90 ? 'ns-resize' : 'ew-resize' }}
                    onMouseDown={e => { e.stopPropagation(); const door = doors.find(x => x.id === d.id)!; doorResizeDrag.current = { doorId: d.id, end: h.end, startX: e.clientX, startY: e.clientY, startX0: door.x, startY0: door.y, startW0: door.w, rotation: rot } }}/>
                ))}
              </g>
            )
          })}

          {/* Racks */}
          {racksR.map(({ r, px, py, pw, ph, isSel, over, ir, resizeHandles }) => {
            const rot = r.rotation ?? 0
            const cx = px + pw / 2, cy = py + ph / 2
            return (
              <g key={r.id}
                transform={rot ? `rotate(${rot},${cx},${cy})` : undefined}
                onMouseDown={e => { e.stopPropagation(); if (!editTool) rackDrag.current = { id: r.id, moved: false, startX: e.clientX, startY: e.clientY, ox: r.x, oy: r.y } }}
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => { e.stopPropagation(); openRackModal(r.id) }}
                style={{ cursor: 'grab' }}>
                <rect x={px} y={py} width={pw} height={ph}
                  fill={over ? 'rgba(220,38,38,.1)' : isSel ? 'rgba(37,99,235,.12)' : 'rgba(37,99,235,.06)'}
                  stroke={isSel ? '#2563eb' : over ? '#dc2626' : '#6b7280'}
                  strokeWidth={isSel ? 2 : 1}/>
                {/* 앞면 표시선 (전면 = 위쪽) */}
                <line x1={px + 2} y1={py + 3} x2={px + pw - 2} y2={py + 3} stroke={isSel ? '#2563eb' : '#6b7280'} strokeWidth={2.5} strokeLinecap="round"/>
                <text x={cx} y={cy + 5} fontSize={9} textAnchor="middle" fill="#1f2937" fontWeight="600" transform={`rotate(${-rot},${cx},${cy})`}>{r.name}</text>
                <text x={cx} y={cy + 16} fontSize={8} textAnchor="middle" fill="#6b7280" transform={`rotate(${-rot},${cx},${cy})`}>{r.u}U · {ir}장비</text>
                {resizeHandles.map((h, i) => (
                  <rect key={i} x={h.x} y={h.y} width={h.w} height={h.h}
                    fill="#2563eb" stroke="#fff" strokeWidth={1.5} style={{ cursor: h.cursor }}
                    onMouseDown={e => { e.stopPropagation(); rackResizeDrag.current = { rackId: r.id, axis: h.axis, startX: e.clientX, startY: e.clientY, startW: r.tileW || 1, startD: r.tileD || 2 } }}/>
                ))}
              </g>
            )
          })}

          {/* Equips: CRAC / UPS / CABLE_TRAY */}
          {equips.map(eq => {
            const isSel = selType === 'equip' && selId === eq.id
            const fill = EQUIP_COLOR[eq.kind] ?? '#f3f4f6'
            const ex = eq.x * TILE, ey = eq.y * TILE, ew = eq.w * TILE, eh = eq.h * TILE
            const cx = ex + ew / 2, cy = ey + eh / 2
            return (
              <g key={eq.id} transform={eq.rotation ? `rotate(${eq.rotation},${cx},${cy})` : undefined}>
                {/* 몸체 — 드래그로 이동 */}
                <rect x={ex} y={ey} width={ew} height={eh}
                  fill={fill} stroke={isSel ? '#2563eb' : '#6b7280'} strokeWidth={isSel ? 2 : 1}
                  strokeDasharray={eq.kind === 'CABLE_TRAY' ? '6 3' : undefined}
                  cursor="grab"
                  onClick={e => e.stopPropagation()}
                  onMouseDown={e => { e.stopPropagation(); if (!editTool) equipDrag.current = { id: eq.id, moved: false, startX: e.clientX, startY: e.clientY, ox: eq.x, oy: eq.y } }}/>
                <text x={cx} y={cy + 2} fontSize={9} textAnchor="middle" fill="#374151" style={{ pointerEvents:'none' }}>{EQUIP_LABEL[eq.kind]}</text>
                {eq.name !== EQUIP_LABEL[eq.kind] && (
                  <text x={cx} y={cy + 12} fontSize={8} textAnchor="middle" fill="#6b7280" style={{ pointerEvents:'none' }}>{eq.name}</text>
                )}
                {eq.kind === 'CABLE_TRAY' && (
                  <text x={cx} y={ey + 10} fontSize={7} textAnchor="middle" fill="#059669" style={{ pointerEvents:'none' }}>{eq.cablePath === 'underfloor' ? '▼ 바닥하부' : '▲ 상단'}</text>
                )}
                {/* 선택 시 크기 조절 핸들 */}
                {isSel && <>
                  {/* 오른쪽 핸들 (폭 조절) */}
                  <rect x={ex + ew - 5} y={cy - 6} width={9} height={12}
                    fill="#2563eb" stroke="#fff" strokeWidth={1.5} style={{ cursor:'ew-resize' }}
                    onMouseDown={e => { e.stopPropagation(); equipResizeDrag.current = { id: eq.id, axis: 'w', startX: e.clientX, startY: e.clientY, w0: eq.w, h0: eq.h } }}/>
                  {/* 아래 핸들 (깊이 조절) */}
                  <rect x={cx - 6} y={ey + eh - 5} width={12} height={9}
                    fill="#2563eb" stroke="#fff" strokeWidth={1.5} style={{ cursor:'ns-resize' }}
                    onMouseDown={e => { e.stopPropagation(); equipResizeDrag.current = { id: eq.id, axis: 'h', startX: e.clientX, startY: e.clientY, w0: eq.w, h0: eq.h } }}/>
                </>}
              </g>
            )
          })}

          {/* Wall draft point */}
          {wallDraft.current && editTool === 'wall' && (
            <circle cx={wallDraft.current.x * TILE} cy={wallDraft.current.y * TILE} r={6} fill="#2563eb" opacity={0.8}/>
          )}
        </svg>
      </div>
      {/* 설비 종류 선택 팝업 */}
      {equipPickOpen && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:2000 }}
          onClick={() => setEquipPickOpen(false)}>
          <div style={{ background:'#fff', borderRadius:8, padding:20, minWidth:260, boxShadow:'0 8px 32px rgba(0,0,0,.2)' }}
            onClick={e => e.stopPropagation()}>
            <h4 style={{ margin:'0 0 14px', fontSize:14 }}>설비 종류 선택</h4>
            {([
              { kind: 'CRAC',             label:'항온항습기 (CRAC)',   w:2,   h:1   },
              { kind: 'UPS',              label:'UPS 장치',            w:1.5, h:1.5 },
              { kind: 'PDU',              label:'분전반 (PDU)',        w:0.6, h:1   },
              { kind: 'CABLE_TRAY',       label:'통신배관 — 상단',     cablePath:'overhead',   w:1, h:4 },
              { kind: 'CABLE_TRAY',       label:'통신배관 — 바닥하부', cablePath:'underfloor', w:1, h:4 },
              { kind: 'FIRE_SUPPRESSION', label:'소화설비',    w:1,   h:1   },
              { kind: 'DESK',             label:'책상',        w:2,   h:1   },
              { kind: 'WALL_TV',          label:'벽걸이TV',    w:2,   h:0.2 },
            ] as Array<{kind:EquipKind; label:string; w:number; h:number; cablePath?:'overhead'|'underfloor'}>).map((opt, i) => (
              <button key={i} onClick={() => {
                const pt = (window as any)._pendingEquipPt ?? { x: 2, y: 2 }
                const n = equips.filter(e => e.kind === opt.kind).length + 1
                addEquip({ kind: opt.kind, name: `${EQUIP_LABEL[opt.kind]}-${n}`, x: pt.x, y: pt.y, w: opt.w, h: opt.h, rotation: 0, cablePath: opt.cablePath })
                setEquipPickOpen(false)
              }} style={{ display:'block', width:'100%', padding:'9px 12px', marginBottom:6, textAlign:'left', border:'1px solid #e5e7eb', borderRadius:6, cursor:'pointer', fontSize:13,
                background: EQUIP_COLOR[opt.kind] }}>
                {opt.label}
              </button>
            ))}
            <button onClick={() => setEquipPickOpen(false)} style={{ marginTop:4, width:'100%', padding:'7px', border:'1px solid #d1d5db', borderRadius:6, cursor:'pointer', fontSize:12, background:'#f9fafb' }}>취소</button>
          </div>
        </div>
      )}
    </div>
  )
})
