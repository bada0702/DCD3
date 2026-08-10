import { useState, useMemo } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { exportConnectionsToCSV } from '@/db/db'
import { suggestCableType } from '@/lib/cabling'
import { CAT_COLOR } from '@/lib/utils'
import type { Asset, CableType, Port } from '@/types'

const CABLE_TYPES: CableType[] = ['UTP-Cat6', 'UTP-Cat6a', 'Fiber-OM3', 'Fiber-OM4', 'DAC', 'AOC', 'Power-Cord']

type Pick = { assetId: string; portIndex: number } | null

const inp: React.CSSProperties = { padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }

export function CablingView() {
  const project = useProjectStore(s => s.project)
  const addConnection = useProjectStore(s => s.addConnection)
  const removeConnection = useProjectStore(s => s.removeConnection)

  const [picking, setPicking] = useState<'A' | 'B' | null>(null)
  const [pickA, setPickA] = useState<Pick>(null)
  const [pickB, setPickB] = useState<Pick>(null)
  const [cableType, setCableType] = useState<CableType>('UTP-Cat6a')
  const [openRackId, setOpenRackId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const mountedAssets = useMemo(() => {
    if (!project) return [] as (Asset & { rackName: string; uStart: number })[]
    const deviceById = new Map(project.devices.map(d => [d.id, d]))
    const rackById = new Map(project.racks.map(r => [r.id, r]))
    return project.assets
      .filter(a => a.deviceId && deviceById.has(a.deviceId))
      .map(a => {
        const dev = deviceById.get(a.deviceId!)!
        const rack = rackById.get(dev.rackId)
        return { ...a, rackName: rack?.name ?? '?', uStart: dev.uStart }
      })
  }, [project])

  if (!project) return null

  const assetLabel = (id: string) => project.assets.find(a => a.id === id)?.assetNumber ?? id
  const findAsset = (id: string) => project.assets.find(a => a.id === id)

  function handlePortClick(assetId: string, portIndex: number, port: Port) {
    if (!picking) return
    if (port.used) return
    if (picking === 'A') { setPickA({ assetId, portIndex }); setPicking(null) }
    else { setPickB({ assetId, portIndex }); setPicking(null) }
    setError(null)
  }

  function tryConnect() {
    if (!pickA || !pickB) return
    const result = addConnection(pickA.assetId, pickA.portIndex, pickB.assetId, pickB.portIndex, cableType)
    if (!result.ok) { setError(result.reason ?? '연결할 수 없습니다.'); return }
    setPickA(null); setPickB(null); setError(null)
  }

  const suggested = pickA && pickB
    ? suggestCableType(findAsset(pickA.assetId)?.portList?.[pickA.portIndex]?.type ?? 'RJ45', findAsset(pickB.assetId)?.portList?.[pickB.portIndex]?.type ?? 'RJ45')
    : null

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      {/* 좌: 랙 선택 + 포트 피커 */}
      <div style={{ width: 340, flex: 'none', borderRight: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ padding: '10px 12px', borderBottom: '1px solid #e5e7eb', fontWeight: 600, fontSize: 13 }}>랙 선택</div>
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {project.racks.map(rack => (
            <div key={rack.id}>
              <div onClick={() => setOpenRackId(id => id === rack.id ? null : rack.id)}
                style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: openRackId === rack.id ? '#eff6ff' : '#fff', borderBottom: '1px solid #f3f4f6' }}>
                {rack.name}
              </div>
              {openRackId === rack.id && (
                <div style={{ padding: '4px 12px 10px' }}>
                  {project.devices.filter(d => d.rackId === rack.id).map(d => {
                    const asset = project.assets.find(a => a.deviceId === d.id)
                    if (!asset) return null
                    return (
                      <div key={d.id} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 11, color: '#374151', marginBottom: 3 }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: CAT_COLOR[d.category] ?? '#888', marginRight: 5 }}/>
                          U{d.uStart} {asset.assetNumber}
                        </div>
                        {!asset.portList?.length ? (
                          <div style={{ fontSize: 10, color: '#9ca3af', paddingLeft: 13 }}>포트 없음</div>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, paddingLeft: 13 }}>
                            {asset.portList.map(p => {
                              const isSelA = pickA?.assetId === asset.id && pickA.portIndex === p.index
                              const isSelB = pickB?.assetId === asset.id && pickB.portIndex === p.index
                              const disabled = p.used || !picking
                              return (
                                <div key={p.index}
                                  title={`포트 ${p.index + 1} (${p.type})${p.used ? ' · 사용중' : ''}`}
                                  onClick={() => handlePortClick(asset.id, p.index, p)}
                                  style={{
                                    width: 20, height: 16, fontSize: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    borderRadius: 2, cursor: disabled && !isSelA && !isSelB ? 'not-allowed' : 'pointer',
                                    background: isSelA ? '#2563eb' : isSelB ? '#16a34a' : p.used ? '#d1d5db' : picking ? '#bfdbfe' : '#e5e7eb',
                                    color: (isSelA || isSelB) ? '#fff' : '#374151',
                                    border: '1px solid ' + (p.used ? '#9ca3af' : '#93c5fd'),
                                  }}>
                                  {p.index + 1}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ))}
          {project.racks.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>등록된 랙이 없습니다.</div>}
        </div>
      </div>

      {/* 우: 연결 만들기 + 목록 */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {/* 연결 만들기 */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>새 케이블 연결</div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => setPicking('A')}
              style={{ ...inp, background: picking === 'A' ? '#2563eb' : pickA ? '#eff6ff' : '#fff', color: picking === 'A' ? '#fff' : '#111', cursor: 'pointer' }}>
              {pickA ? `A: ${assetLabel(pickA.assetId)} #${pickA.portIndex + 1}` : picking === 'A' ? '포트 클릭…' : 'A 포트 선택'}
            </button>
            <span style={{ color: '#9ca3af' }}>—</span>
            <button onClick={() => setPicking('B')}
              style={{ ...inp, background: picking === 'B' ? '#16a34a' : pickB ? '#f0fdf4' : '#fff', color: picking === 'B' ? '#fff' : '#111', cursor: 'pointer' }}>
              {pickB ? `B: ${assetLabel(pickB.assetId)} #${pickB.portIndex + 1}` : picking === 'B' ? '포트 클릭…' : 'B 포트 선택'}
            </button>
            <select value={cableType} onChange={e => setCableType(e.target.value as CableType)} style={inp}>
              {CABLE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            {suggested && suggested !== cableType && (
              <button onClick={() => setCableType(suggested)} style={{ ...inp, cursor: 'pointer', color: '#2563eb', borderColor: '#93c5fd' }}>
                추천: {suggested} 적용
              </button>
            )}
            <button onClick={tryConnect} disabled={!pickA || !pickB}
              style={{ ...inp, background: (!pickA || !pickB) ? '#e5e7eb' : '#2563eb', color: (!pickA || !pickB) ? '#9ca3af' : '#fff', border: 'none', cursor: (!pickA || !pickB) ? 'not-allowed' : 'pointer', fontWeight: 600 }}>
              연결
            </button>
          </div>
          {error && <div style={{ marginTop: 8, fontSize: 12, color: '#dc2626' }}>{error}</div>}
        </div>

        {/* 목록 */}
        <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>케이블 시트 ({project.connections.length})</div>
          <button
            onClick={() => {
              const csv = exportConnectionsToCSV(project.connections, project.assets)
              const a = document.createElement('a')
              a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
              a.download = (project.name || 'dc') + '_cabling.csv'
              a.click()
            }}
            style={{ ...inp, cursor: 'pointer' }}>
            CSV로 내보내기
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 16px 16px' }}>
          {project.connections.length === 0 ? (
            <div style={{ padding: 30, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>등록된 커넥션이 없습니다.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ padding: '6px 4px' }}>A</th>
                  <th style={{ padding: '6px 4px' }}>B</th>
                  <th style={{ padding: '6px 4px' }}>타입</th>
                  <th style={{ padding: '6px 4px' }}>길이</th>
                  <th style={{ padding: '6px 4px' }}>낭비</th>
                  <th style={{ padding: '6px 4px' }}>배선</th>
                  <th style={{ padding: '6px 4px' }}></th>
                </tr>
              </thead>
              <tbody>
                {project.connections.map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 4px' }}>{assetLabel(c.assetA)} #{c.portA + 1}</td>
                    <td style={{ padding: '6px 4px' }}>{assetLabel(c.assetB)} #{c.portB + 1}</td>
                    <td style={{ padding: '6px 4px' }}>{c.cableType}</td>
                    <td style={{ padding: '6px 4px' }}>{(c.stockMm / 1000).toFixed(1)}m</td>
                    <td style={{ padding: '6px 4px' }}>{(c.wasteMm / 1000).toFixed(1)}m</td>
                    <td style={{ padding: '6px 4px' }}>
                      {c.routed ? <span style={{ color: '#16a34a' }}>배선</span> : <span style={{ color: '#dc2626' }}>미배선</span>}
                    </td>
                    <td style={{ padding: '6px 4px' }}>
                      <button onClick={() => removeConnection(c.id)} style={{ border: 'none', background: 'none', color: '#dc2626', cursor: 'pointer' }}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
