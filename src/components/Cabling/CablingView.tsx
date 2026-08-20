import { useState, useMemo } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { exportConnectionsToCSV } from '@/db/db'
import { suggestCableType, portFamily, assetDisplayName, CABLE_TYPES, CABLE_TYPE_COLOR } from '@/lib/cabling'
import { CAT_COLOR } from '@/lib/utils'
import type { Asset, CableType, Port } from '@/types'

// 자산의 미사용 포트를 인덱스 순으로.
function freePorts(asset: Asset | undefined): Port[] {
  return (asset?.portList ?? []).filter(p => !p.used).sort((a, b) => a.index - b.index)
}

// 기존 커넥션의 포트를 다른 포트로 바꿀 때 고를 수 있는 목록 — 지금 물려있는 포트 자신 +
// 그 자산의 나머지 빈 포트. (이미 다른 커넥션이 쓰는 포트는 제외)
function editablePorts(asset: Asset | undefined, currentIndex: number): Port[] {
  return (asset?.portList ?? []).filter(p => !p.used || p.index === currentIndex).sort((a, b) => a.index - b.index)
}

// FC(SAN)와 LAN 포트를 색으로 구분 — 케이블링 화면에서 한눈에 갈리게
const FAMILY_COLOR: Record<'LAN' | 'FC' | 'Power', string> = { LAN: '#93c5fd', FC: '#c4b5fd', Power: '#fcd34d' }

type Pick = { assetId: string; portIndex: number } | null

const inp: React.CSSProperties = { padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }

export function CablingView() {
  const project = useProjectStore(s => s.project)
  const addConnection = useProjectStore(s => s.addConnection)
  const updateConnection = useProjectStore(s => s.updateConnection)
  const removeConnection = useProjectStore(s => s.removeConnection)

  const [pickA, setPickA] = useState<Pick>(null)
  const [pickB, setPickB] = useState<Pick>(null)
  const [cableType, setCableType] = useState<CableType>('UTP-Cat6a')
  const [openRackId, setOpenRackId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // 일괄 연결(장비 A/B의 빈 포트를 인덱스 순서대로 한번에 잇기) — 패치패널↔스위치처럼
  // 포트가 여러 개 나란히 대응될 때 하나씩 연결하는 수고를 줄인다.
  const [bulkA, setBulkA] = useState('')
  const [bulkB, setBulkB] = useState('')
  const [bulkCableType, setBulkCableType] = useState<CableType>('UTP-Cat6a')
  const [bulkCount, setBulkCount] = useState(1)
  const [bulkMsg, setBulkMsg] = useState<string | null>(null)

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

  const findAsset = (id: string) => project.assets.find(a => a.id === id)
  const assetLabel = (id: string) => assetDisplayName(findAsset(id)) || id
  const assetU = (id: string) => {
    const dev = project.devices.find(d => d.id === findAsset(id)?.deviceId)
    return dev ? `U${dev.uStart}` : '-'
  }

  // 포트를 바로 클릭해서 A→B 순서로 지정한다(예전의 "A 포트 선택" 모드 버튼을 먼저
  // 눌러야 하는 단계를 없앰). 이미 고른 포트를 다시 클릭하면 그 슬롯만 취소되고,
  // A·B가 이미 다 찬 상태에서 또 클릭하면 그 포트를 새 A로 삼아 다시 시작한다.
  function handlePortClick(assetId: string, portIndex: number, port: Port) {
    if (port.used) return
    if (pickA?.assetId === assetId && pickA.portIndex === portIndex) { setPickA(null); return }
    if (pickB?.assetId === assetId && pickB.portIndex === portIndex) { setPickB(null); return }
    if (!pickA) { setPickA({ assetId, portIndex }); setError(null); return }
    if (!pickB) { setPickB({ assetId, portIndex }); setError(null); return }
    setPickA({ assetId, portIndex }); setPickB(null); setError(null)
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

  // 일괄 연결: 장비 A/B의 빈 포트를 인덱스 순서대로 최대 bulkCount개까지 한번에 연결.
  const bulkFreeA = freePorts(findAsset(bulkA))
  const bulkFreeB = freePorts(findAsset(bulkB))
  const bulkMax = Math.min(bulkFreeA.length, bulkFreeB.length)
  const bulkSuggested = bulkMax > 0 ? suggestCableType(bulkFreeA[0].type, bulkFreeB[0].type) : null
  const bulkCountClamped = Math.min(Math.max(1, bulkCount), Math.max(1, bulkMax))

  function runBulkConnect() {
    if (!bulkA || !bulkB || bulkMax === 0) return
    const n = bulkCountClamped
    let ok = 0
    for (let i = 0; i < n; i++) {
      const r = addConnection(bulkA, bulkFreeA[i].index, bulkB, bulkFreeB[i].index, bulkCableType)
      if (r.ok) ok++
    }
    setBulkMsg(ok === n ? `${ok}개 연결 완료` : `${ok}/${n}개 연결 완료(일부 실패)`)
  }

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
                  {project.devices.filter(d => d.rackId === rack.id).sort((a, b) => b.uStart - a.uStart).map(d => {
                    const asset = project.assets.find(a => a.deviceId === d.id)
                    if (!asset) return null
                    return (
                      <div key={d.id} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 11, color: '#374151', marginBottom: 3 }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: CAT_COLOR[d.category] ?? '#888', marginRight: 5 }}/>
                          U{d.uStart} {assetDisplayName(asset)}
                        </div>
                        {!asset.portList?.length ? (
                          <div style={{ fontSize: 10, color: '#9ca3af', paddingLeft: 13 }}>포트 없음</div>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, paddingLeft: 13 }}>
                            {asset.portList.map(p => {
                              const isSelA = pickA?.assetId === asset.id && pickA.portIndex === p.index
                              const isSelB = pickB?.assetId === asset.id && pickB.portIndex === p.index
                              return (
                                <div key={p.index}
                                  title={`포트 ${p.index + 1} (${p.label ? p.label + ' · ' : ''}${p.type})${p.used ? ' · 사용중' : ''}`}
                                  onClick={() => handlePortClick(asset.id, p.index, p)}
                                  style={{
                                    width: 20, height: 16, fontSize: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    borderRadius: 2, cursor: p.used && !isSelA && !isSelB ? 'not-allowed' : 'pointer',
                                    background: isSelA ? '#2563eb' : isSelB ? '#16a34a' : p.used ? '#d1d5db' : FAMILY_COLOR[portFamily(p.type)],
                                    color: (isSelA || isSelB) ? '#fff' : '#374151',
                                    border: '1px solid ' + (p.used ? '#9ca3af' : FAMILY_COLOR[portFamily(p.type)]),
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
        {/* 연결 만들기 — 왼쪽 포트 목록에서 빈 포트를 바로 두 번 클릭하면 A→B로 채워진다 */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>새 케이블 연결 <span style={{ fontWeight: 400, color: '#9ca3af' }}>— 왼쪽에서 포트 두 개를 클릭하세요</span></div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ ...inp, background: pickA ? '#eff6ff' : '#fff', color: pickA ? '#2563eb' : '#9ca3af', cursor: pickA ? 'pointer' : 'default' }}
              onClick={() => pickA && setPickA(null)}>
              {pickA ? `A: ${assetLabel(pickA.assetId)} #${pickA.portIndex + 1} (클릭시 취소)` : 'A 포트 클릭 대기'}
            </span>
            <span style={{ color: '#9ca3af' }}>—</span>
            <span style={{ ...inp, background: pickB ? '#f0fdf4' : '#fff', color: pickB ? '#16a34a' : '#9ca3af', cursor: pickB ? 'pointer' : 'default' }}
              onClick={() => pickB && setPickB(null)}>
              {pickB ? `B: ${assetLabel(pickB.assetId)} #${pickB.portIndex + 1} (클릭시 취소)` : 'B 포트 클릭 대기'}
            </span>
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

        {/* 일괄 연결 — 패치패널↔스위치처럼 여러 포트가 나란히 대응될 때 한번에 잇기 */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>일괄 연결 <span style={{ fontWeight: 400, color: '#9ca3af' }}>— 두 장비의 빈 포트를 순서대로 한번에 연결</span></div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={bulkA} onChange={e => { setBulkA(e.target.value); setBulkMsg(null) }} style={{ ...inp, maxWidth: 180 }}>
              <option value="">장비 A</option>
              {mountedAssets.map(a => <option key={a.id} value={a.id}>{a.rackName} U{a.uStart} {assetDisplayName(a)}</option>)}
            </select>
            <span style={{ color: '#9ca3af' }}>—</span>
            <select value={bulkB} onChange={e => { setBulkB(e.target.value); setBulkMsg(null) }} style={{ ...inp, maxWidth: 180 }}>
              <option value="">장비 B</option>
              {mountedAssets.map(a => <option key={a.id} value={a.id}>{a.rackName} U{a.uStart} {assetDisplayName(a)}</option>)}
            </select>
            <input type="number" min={1} max={Math.max(1, bulkMax)} value={bulkCountClamped}
              onChange={e => setBulkCount(Number(e.target.value) || 1)} style={{ ...inp, width: 56 }} />
            <span style={{ fontSize: 12, color: '#9ca3af' }}>개 (최대 {bulkMax})</span>
            <select value={bulkCableType} onChange={e => setBulkCableType(e.target.value as CableType)} style={inp}>
              {CABLE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            {bulkSuggested && bulkSuggested !== bulkCableType && (
              <button onClick={() => setBulkCableType(bulkSuggested)} style={{ ...inp, cursor: 'pointer', color: '#2563eb', borderColor: '#93c5fd' }}>
                추천: {bulkSuggested} 적용
              </button>
            )}
            <button onClick={runBulkConnect} disabled={bulkMax === 0}
              style={{ ...inp, background: bulkMax === 0 ? '#e5e7eb' : '#2563eb', color: bulkMax === 0 ? '#9ca3af' : '#fff', border: 'none', cursor: bulkMax === 0 ? 'not-allowed' : 'pointer', fontWeight: 600 }}>
              일괄 연결
            </button>
          </div>
          {bulkMsg && <div style={{ marginTop: 8, fontSize: 12, color: '#16a34a' }}>{bulkMsg}</div>}
        </div>

        {/* 목록 */}
        <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>케이블 시트 ({project.connections.length})</div>
          <button
            onClick={() => {
              const csv = exportConnectionsToCSV(project.connections, project.assets, project.devices)
              const a = document.createElement('a')
              a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
              a.download = (project.name || 'dc') + '_cabling.csv'
              a.click()
            }}
            style={{ ...inp, cursor: 'pointer' }}>
            CSV로 내보내기
          </button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '0 16px 16px' }}>
          {project.connections.length === 0 ? (
            <div style={{ padding: 30, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>등록된 커넥션이 없습니다.</div>
          ) : (
            <table style={{ width: '100%', minWidth: 920, borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ padding: '6px 4px' }}>A(서버명/호스트명)</th>
                  <th style={{ padding: '6px 4px' }}>A U위치</th>
                  <th style={{ padding: '6px 4px' }}>A포트</th>
                  <th style={{ padding: '6px 4px' }}>A포트타입</th>
                  <th style={{ padding: '6px 4px' }}>B(서버명/호스트명)</th>
                  <th style={{ padding: '6px 4px' }}>B U위치</th>
                  <th style={{ padding: '6px 4px' }}>B포트</th>
                  <th style={{ padding: '6px 4px' }}>B포트타입</th>
                  <th style={{ padding: '6px 4px' }}>케이블타입</th>
                  <th style={{ padding: '6px 4px' }}>길이</th>
                  <th style={{ padding: '6px 4px' }}>낭비</th>
                  <th style={{ padding: '6px 4px' }}>배선</th>
                  <th style={{ padding: '6px 4px' }}>작업</th>
                </tr>
              </thead>
              <tbody>
                {project.connections.map(c => {
                  const assetAObj = findAsset(c.assetA)
                  const assetBObj = findAsset(c.assetB)
                  const portTypeA = assetAObj?.portList?.[c.portA]?.type
                  const portTypeB = assetBObj?.portList?.[c.portB]?.type
                  const portTypeBadge = (portType: typeof portTypeA) => portType && (
                    <span style={{ padding: '1px 6px', borderRadius: 3, fontSize: 10, background: FAMILY_COLOR[portFamily(portType)], color: '#111' }}>
                      {portType}
                    </span>
                  )
                  const changePort = (side: 'portA' | 'portB', index: number) => {
                    const r = updateConnection(c.id, side === 'portA' ? { portA: index } : { portB: index })
                    if (!r.ok) alert(r.reason ?? '포트를 바꿀 수 없습니다.')
                  }
                  return (
                  <tr key={c.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 4px' }}>{assetLabel(c.assetA)}</td>
                    <td style={{ padding: '6px 4px' }}>{assetU(c.assetA)}</td>
                    <td style={{ padding: '6px 4px' }}>
                      <select value={c.portA} onChange={e => changePort('portA', Number(e.target.value))}
                        style={{ ...inp, padding: '2px 4px', fontSize: 12 }}>
                        {editablePorts(assetAObj, c.portA).map(p => <option key={p.index} value={p.index}>#{p.index + 1}</option>)}
                      </select>
                    </td>
                    <td style={{ padding: '6px 4px' }}>{portTypeBadge(portTypeA)}</td>
                    <td style={{ padding: '6px 4px' }}>{assetLabel(c.assetB)}</td>
                    <td style={{ padding: '6px 4px' }}>{assetU(c.assetB)}</td>
                    <td style={{ padding: '6px 4px' }}>
                      <select value={c.portB} onChange={e => changePort('portB', Number(e.target.value))}
                        style={{ ...inp, padding: '2px 4px', fontSize: 12 }}>
                        {editablePorts(assetBObj, c.portB).map(p => <option key={p.index} value={p.index}>#{p.index + 1}</option>)}
                      </select>
                    </td>
                    <td style={{ padding: '6px 4px' }}>{portTypeBadge(portTypeB)}</td>
                    <td style={{ padding: '6px 4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span title={c.cableType} style={{ width: 9, height: 9, borderRadius: '50%', background: CABLE_TYPE_COLOR[c.cableType], flexShrink: 0 }} />
                        <select value={c.cableType} onChange={e => updateConnection(c.id, { cableType: e.target.value as CableType })}
                          style={{ ...inp, padding: '2px 4px', fontSize: 12 }}>
                          {CABLE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                    </td>
                    <td style={{ padding: '6px 4px' }}>{(c.stockMm / 1000).toFixed(1)}m</td>
                    <td style={{ padding: '6px 4px' }}>{(c.wasteMm / 1000).toFixed(1)}m</td>
                    <td style={{ padding: '6px 4px' }}>
                      {c.routed ? <span style={{ color: '#16a34a' }}>배선</span> : <span style={{ color: '#dc2626' }}>미배선</span>}
                    </td>
                    <td style={{ padding: '6px 4px' }}>
                      <button
                        onClick={() => { if (confirm(`${assetLabel(c.assetA)} #${c.portA + 1} — ${assetLabel(c.assetB)} #${c.portB + 1} 연결을 삭제할까요?`)) removeConnection(c.id) }}
                        style={{ border: '1px solid #fecaca', background: '#fff', color: '#dc2626', borderRadius: 4, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}>
                        삭제
                      </button>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
