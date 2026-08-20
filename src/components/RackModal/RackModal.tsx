import { useState, useRef } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { useAssetStore } from '@/store/assetStore'
import { db } from '@/db/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { SLOT_H, calcCap, clamp, CAT_COLOR, CAT_LIGHT } from '@/lib/utils'
import type { Asset } from '@/types'

export function RackModal() {
  const { project, rackModalId, closeRackModal, addDevice, removeDevice, updateDevice } = useProjectStore()
  const { assets, updateAsset } = useAssetStore()
  const specs = useLiveQuery(() => db.deviceLibrary.toArray(), []) ?? []
  const slotPanelRef = useRef<HTMLDivElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragDeviceId, setDragDeviceId] = useState<string | null>(null)
  const [assetSearch, setAssetSearch] = useState('')
  const [selCat, setSelCat] = useState<string>('all')

  if (!rackModalId || !project) return null
  const rack = project.racks.find(r => r.id === rackModalId)
  if (!rack) return null

  const inRack = project.devices.filter(d => d.rackId === rack.id)
  const cap = calcCap(rack, inRack)

  // 미설치 자산만 표시
  const allDeviceIds = new Set(project.devices.map(d => d.id))
  const uninstalledAssets = assets.filter(a =>
    (!a.deviceId || !allDeviceIds.has(a.deviceId)) &&
    (selCat === 'all' || a.category === selCat) &&
    (assetSearch === '' ||
      a.model.toLowerCase().includes(assetSearch.toLowerCase()) ||
      a.assetNumber.toLowerCase().includes(assetSearch.toLowerCase()) ||
      a.manufacturer.toLowerCase().includes(assetSearch.toLowerCase()))
  )
  const CATS = ['all', ...Array.from(new Set(assets.filter(a => (!a.deviceId || !allDeviceIds.has(a.deviceId)) && a.category).map(a => a.category!)))]

  function uFromY(clientY: number): number | null {
    const panel = slotPanelRef.current
    if (!panel) return null
    const rect = panel.getBoundingClientRect()
    const relY = clientY - rect.top + panel.scrollTop
    return clamp(rack!.u - Math.floor(relY / SLOT_H), 1, rack!.u)
  }

  function findFreeSlot(uH: number): number | null {
    for (let s = rack!.u - uH + 1; s >= 1; s--) {
      let ok = true
      for (const d of inRack) if (s <= d.uStart + d.uHeight - 1 && s + uH - 1 >= d.uStart) { ok = false; break }
      if (ok) return s
    }
    return null
  }

  function tryInstallAsset(asset: Asset, forced?: number) {
    const uH = Math.max(1, Number(asset.uHeight) || 1)
    const depth = Number(asset.depth) || 500
    const weight = Number(asset.weight) || 0
    const power = Number(asset.power) || 0
    if (depth > rack!.depth) { setError(`❌ 깊이 부족: Rack ${rack!.depth}mm / 장비 ${depth}mm`); return }
    let uStart = forced ?? null
    if (uStart != null) {
      let ok = uStart >= 1 && uStart + uH - 1 <= rack!.u
      if (ok) for (const d of inRack) if (uStart! <= d.uStart + d.uHeight - 1 && uStart! + uH - 1 >= d.uStart) { ok = false; break }
      if (!ok) uStart = null
    }
    if (uStart == null) uStart = findFreeSlot(uH)
    if (uStart == null) { setError(`❌ 연속 ${uH}U 공간 없음`); return }
    const ws = inRack.reduce((a, d) => a + d.weight, 0) + weight
    const ps = inRack.reduce((a, d) => a + d.power, 0) + power
    let warn: string | null = null
    if (ws > rack!.weightCap) warn = `⚠ 무게 초과: ${ws}/${rack!.weightCap}kg`
    else if (ps / 1000 > rack!.powerCap) warn = `⚠ 전력 초과: ${(ps / 1000).toFixed(1)}/${rack!.powerCap}kW`

    addDevice({
      rackId: rack!.id, uStart, uHeight: uH,
      name: asset.model,
      category: asset.category ?? 'Server',
      manufacturer: asset.manufacturer, model: asset.model,
      width: 482, depth, weight, power,
      ports: asset.ports ?? 0,
      frontImageUrl: asset.frontImageUrl,
      backImageUrl: asset.backImageUrl,
    })
    const did = useProjectStore.getState().project!.devices.at(-1)!.id
    updateAsset(asset.id, { deviceId: did })
    setError(warn)
  }

  function handleRemoveDevice(deviceId: string) {
    const linked = assets.find(a => a.deviceId === deviceId)
    const connCount = linked ? (project?.connections.filter(c => c.assetA === linked.id || c.assetB === linked.id).length ?? 0) : 0
    const msg = connCount > 0 ? `장비를 제거하시겠습니까? 연결된 케이블 ${connCount}개도 함께 삭제됩니다.` : '장비를 제거하시겠습니까?'
    if (!confirm(msg)) return
    // 자산 deviceId 초기화 + 커넥션 정리는 removeDevice가 캐스케이드로 처리한다.
    removeDevice(deviceId)
  }

  function moveDevice(deviceId: string, dropU: number, uH: number) {
    const uStart = clamp(dropU - (uH - 1), 1, rack!.u - uH + 1)
    for (const d of inRack) if (d.id !== deviceId && uStart <= d.uStart + d.uHeight - 1 && uStart + uH - 1 >= d.uStart) { setError(`❌ U${uStart} 위치에 이미 장비가 있습니다`); return }
    if (uStart + uH - 1 > rack!.u) { setError('❌ Rack 크기 초과'); return }
    updateDevice(deviceId, { uStart })
    setError(null)
    setDragDeviceId(null)
  }

  function onSlotDrop(e: React.DragEvent) {
    e.preventDefault(); setDragOver(false)
    const u = uFromY(e.clientY); if (u == null) return
    let data: any
    try { data = JSON.parse(e.dataTransfer.getData('text/plain')) } catch { return }
    if (!data) return
    if (data._move) moveDevice(data.deviceId, u, data.uHeight)
    else {
      const asset = assets.find(a => a.id === data.assetId)
      if (asset) tryInstallAsset(asset, u - ((asset.uHeight ?? 1) - 1))
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}
      onClick={closeRackModal}>
      <div style={{ background: '#fff', borderRadius: 10, width: 'min(900px, 96vw)', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>{rack.name}</h3>
          <span style={{ fontSize: 12, color: '#6b7280' }}>{rack.u}U · {inRack.length}장비</span>
          <button onClick={closeRackModal} style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button>
        </div>

        {/* Capacity bars */}
        <div style={{ padding: '8px 18px', display: 'flex', gap: 16, borderBottom: '1px solid #f3f4f6', flexShrink: 0 }}>
          {[
            { label: `U ${cap.uUsed}/${cap.uTotal}U`, pct: cap.uPct, color: cap.uColor },
            { label: `Weight ${cap.weightUsed}/${cap.weightCap}kg`, pct: cap.weightPct, color: cap.weightColor },
            { label: `Power ${cap.powerUsed}/${cap.powerCap}kW`, pct: cap.powerPct, color: cap.powerColor },
          ].map(b => (
            <div key={b.label} style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 2 }}>{b.label}</div>
              <div style={{ height: 5, background: '#f3f4f6', borderRadius: 3 }}>
                <div style={{ height: '100%', width: `${b.pct}%`, background: b.color, borderRadius: 3 }}/>
              </div>
            </div>
          ))}
        </div>

        {/* Error */}
        {error && (
          <div style={{ padding: '6px 18px', background: error.startsWith('❌') ? '#fee2e2' : '#fef3c7', color: error.startsWith('❌') ? '#991b1b' : '#92400e', fontSize: 12, display: 'flex', justifyContent: 'space-between' }}>
            {error}
            <button onClick={() => setError(null)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}>×</button>
          </div>
        )}

        {/* Body: slot panel + asset list */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>

          {/* Slot panel */}
          <div ref={slotPanelRef}
            style={{ width: 320, flex: 'none', overflowY: 'auto', borderRight: '1px solid #e5e7eb', position: 'relative', background: '#1a1a2e', outline: dragOver ? '2px solid #2563eb' : 'none' }}
            onDragOver={e => { e.preventDefault(); if (!dragOver) setDragOver(true) }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false) }}
            onDrop={onSlotDrop}>

            {Array.from({ length: rack.u }, (_, i) => {
              const u = rack.u - i
              return (
                <div key={u} style={{ height: SLOT_H, display: 'flex', alignItems: 'center', borderBottom: '1px solid #2a2a3e', paddingLeft: 4 }}>
                  <span style={{ fontSize: 9, color: '#4a4a6a', width: 24, flexShrink: 0 }}>U{u}</span>
                </div>
              )
            })}

            {inRack.map(d => {
              const topU = d.uStart + d.uHeight - 1
              const top = (rack.u - topU) * SLOT_H
              const h = d.uHeight * SLOT_H
              const color = CAT_COLOR[d.category] ?? '#2e5980'
              const isDragging = dragDeviceId === d.id
              // 연결된 자산 정보 + 라이브러리 fallback
              const linkedAsset = assets.find(a => a.deviceId === d.id)
              const specImage = specs.find(s => s.model === d.model && s.manufacturer === d.manufacturer)?.frontImageUrl
              const frontImg = specImage ?? linkedAsset?.frontImageUrl ?? d.frontImageUrl
              return (
                <div key={d.id} draggable
                  onDragStart={e => { setDragDeviceId(d.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', JSON.stringify({ _move: true, deviceId: d.id, uHeight: d.uHeight })) }}
                  onDragEnd={() => setDragDeviceId(null)}
                  style={{ position: 'absolute', left: 28, right: 2, top, height: h, background: color, opacity: isDragging ? 0.35 : 1, borderRadius: 2, display: 'flex', alignItems: 'center', paddingLeft: 6, cursor: 'grab', boxSizing: 'border-box', overflow: 'hidden' }}>
                  {frontImg ? (
                    <img src={frontImg} alt={d.model} style={{ height: '85%', objectFit: 'cover', marginRight: 6, borderRadius: 1 }}
                      onError={e => (e.currentTarget.style.display = 'none')}/>
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: '#fff', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>U{d.uStart} {d.model}</div>
                    <div style={{ fontSize: 9, color: 'rgba(255,255,255,.6)' }}>
                      {linkedAsset ? linkedAsset.assetNumber : ''}{d.power ? ` · ${d.power}W` : ''}
                      {linkedAsset?.portList?.length ? ` · 포트 ${linkedAsset.portList.filter(p => p.used).length}/${linkedAsset.portList.length}` : ''}
                    </div>
                  </div>
                  <button onClick={() => handleRemoveDevice(d.id)}
                    style={{ background: 'rgba(255,255,255,.15)', border: 'none', color: '#fff', borderRadius: 2, cursor: 'pointer', padding: '1px 5px', fontSize: 11, flexShrink: 0 }}>×</button>
                </div>
              )
            })}
          </div>

          {/* 미설치 자산 목록 */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div style={{ padding: '8px 12px', borderBottom: '1px solid #e5e7eb', flexShrink: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12, color: '#374151', marginBottom: 6 }}>미설치 자산 ({uninstalledAssets.length})</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input value={assetSearch} onChange={e => setAssetSearch(e.target.value)}
                  placeholder="자산번호·모델 검색…" style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, flex: 1, minWidth: 120 }}/>
                {CATS.map(c => (
                  <button key={c} onClick={() => setSelCat(c)}
                    style={{ padding: '3px 8px', fontSize: 11, borderRadius: 12, border: '1px solid', cursor: 'pointer',
                      background: selCat === c ? '#2563eb' : '#f3f4f6',
                      color: selCat === c ? '#fff' : '#374151',
                      borderColor: selCat === c ? '#2563eb' : '#d1d5db' }}>
                    {c === 'all' ? '전체' : c}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 10 }}>
              {uninstalledAssets.length === 0 && (
                <div style={{ color: '#9ca3af', fontSize: 12, textAlign: 'center', marginTop: 40 }}>
                  미설치 자산이 없습니다.<br/>
                  <span style={{ fontSize: 11 }}>왼쪽 라이브러리에서 장비를 선택해 자산을 등록하세요.</span>
                </div>
              )}
              {uninstalledAssets.map(asset => (
                <div key={asset.id} draggable
                  onDragStart={e => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', JSON.stringify({ assetId: asset.id })) }}
                  onClick={() => tryInstallAsset(asset)}
                  style={{ padding: '8px 10px', marginBottom: 6, border: '1px solid #e5e7eb', borderRadius: 6, cursor: 'pointer', background: '#fff', display: 'flex', gap: 10, alignItems: 'center' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#eff6ff'}
                  onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                  {asset.frontImageUrl && (
                    <img src={asset.frontImageUrl} alt={asset.model}
                      style={{ width: 60, height: 24, objectFit: 'cover', borderRadius: 2, border: '1px solid #e5e7eb' }}
                      onError={e => (e.currentTarget.style.display = 'none')}/>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{asset.assetNumber} · {asset.model}</div>
                    {(asset.serverName || asset.hostname) && (
                      <div style={{ fontSize: 11, color: '#2563eb', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {asset.serverName && <span>{asset.serverName}</span>}
                        {asset.serverName && asset.hostname && <span style={{ color: '#9ca3af' }}> / </span>}
                        {asset.hostname && <span>{asset.hostname}</span>}
                        {asset.ip && <span style={{ color: '#6b7280' }}> ({asset.ip})</span>}
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: '#6b7280' }}>
                      {asset.manufacturer} · {asset.uHeight ?? 1}U · {asset.power ?? 0}W
                      {asset.depth ? ` · ${asset.depth}mm` : ''}
                    </div>
                    <div style={{ fontSize: 10, color: '#9ca3af' }}>{asset.serial} · {asset.owner || '-'}</div>
                  </div>
                  <span style={{ padding: '2px 6px', fontSize: 10, borderRadius: 4, background: CAT_LIGHT[asset.category ?? 'Server'] ?? '#f3f4f6', color: '#374151', flexShrink: 0 }}>{asset.category ?? 'Server'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
