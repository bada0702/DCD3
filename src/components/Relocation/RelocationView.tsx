import { useMemo, useState } from 'react'
import { useAssetStore } from '@/store/assetStore'
import { useProjectStore } from '@/store/projectStore'
import { sortRelocationAssets } from '@/lib/relocation'
import type { RelocationSortKey } from '@/lib/relocation'

type Tab = 'active' | 'history'

export function RelocationView() {
  const { assets, updateAsset } = useAssetStore()
  const project = useProjectStore(s => s.project)
  const [tab, setTab] = useState<Tab>('active')
  const [sortKey, setSortKey] = useState<RelocationSortKey>('priority')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const activeRows = useMemo(() => {
    const targets = assets.filter(a => a.status === '이전대상')
    const sorted = sortRelocationAssets(targets, sortKey, sortDir)
    return sorted.map((a, i) => {
      const dev = project?.devices.find(d => d.id === a.deviceId)
      const rack = dev ? project?.racks.find(r => r.id === dev.rackId) : null
      return { ...a, _no: i + 1, dev, rack }
    })
  }, [assets, project, sortKey, sortDir])

  const historyRows = useMemo(() => {
    const done = assets.filter(a => a.relocationCompletedAt)
    const sorted = [...done].sort((a, b) => (b.relocationCompletedAt ?? '').localeCompare(a.relocationCompletedAt ?? ''))
    return sorted.map((a, i) => ({ ...a, _no: i + 1 }))
  }, [assets])

  const toggleSort = (key: RelocationSortKey) => {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }
  const sortArrow = (key: RelocationSortKey) => (sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '')

  const completeRelocation = (id: string) =>
    updateAsset(id, { status: '운영', relocationCompletedAt: new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\. /g, '-').replace('.', '') })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '8px 12px', borderBottom: '1px solid #e5e7eb', background: '#fff', display: 'flex', gap: 4 }}>
        {(['active', 'history'] as Tab[]).map(t => (
          <button key={t} onClick={() => setTab(t)}
            style={{ padding: '5px 12px', fontSize: 12, borderRadius: 5, border: '1px solid',
              background: tab === t ? '#2563eb' : '#f9fafb',
              color: tab === t ? '#fff' : '#374151',
              borderColor: tab === t ? '#2563eb' : '#d1d5db', cursor: 'pointer' }}>
            {t === 'active' ? `진행중 (${activeRows.length})` : `완료 이력 (${historyRows.length})`}
          </button>
        ))}
      </div>

      {tab === 'active' ? (
        <div style={{ flex: 1, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #e5e7eb', background: '#f9fafb', position: 'sticky', top: 0, zIndex: 1 }}>
                <th style={thS}>NO</th>
                <th style={thS}>자산번호</th>
                <th style={thS}>모델</th>
                <th style={thS}>제조사</th>
                <th style={thS}>현재 위치</th>
                <th style={{ ...thS, cursor: 'pointer' }} onClick={() => toggleSort('priority')}>우선순위{sortArrow('priority')}</th>
                <th style={thS}>목적지</th>
                <th style={{ ...thS, cursor: 'pointer' }} onClick={() => toggleSort('date')}>이전예정일{sortArrow('date')}</th>
                <th style={thS}></th>
              </tr>
            </thead>
            <tbody>
              {activeRows.map(row => (
                <tr key={row.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td style={{ ...tdS, color: '#9ca3af', fontSize: 11 }}>{row._no}</td>
                  <td style={{ ...tdS, fontWeight: 600 }}>{row.assetNumber}</td>
                  <td style={tdS}>{row.model}</td>
                  <td style={{ ...tdS, color: '#6b7280' }}>{row.manufacturer}</td>
                  <td style={{ ...tdS, fontSize: 11 }}>
                    {row.rack ? `${row.rack.name}${row.dev ? ` U${row.dev.uStart}~U${row.dev.uStart + row.dev.uHeight - 1}` : ''}` : '-'}
                  </td>
                  <td style={tdS}>
                    <input type="number" min={1} defaultValue={row.relocationPriority ?? ''} placeholder="-" style={numInp}
                      onBlur={e => { const v = e.target.value; updateAsset(row.id, { relocationPriority: v === '' ? undefined : Number(v) }) }} />
                  </td>
                  <td style={tdS}>
                    <input type="text" defaultValue={row.relocationTarget ?? ''} placeholder="새 전산실/랙 위치" style={txtInp}
                      onBlur={e => updateAsset(row.id, { relocationTarget: e.target.value })} />
                  </td>
                  <td style={tdS}>
                    <input type="date" defaultValue={row.relocationDate ?? ''} style={txtInp}
                      onChange={e => updateAsset(row.id, { relocationDate: e.target.value })} />
                  </td>
                  <td style={tdS}>
                    <button onClick={() => completeRelocation(row.id)}
                      style={{ padding: '4px 10px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}>
                      이전완료
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {activeRows.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
              이전 대상으로 지정된 자산이 없습니다. 자산 보드에서 상태를 '이전대상'으로 변경하세요.
            </div>
          )}
        </div>
      ) : (
        <div style={{ flex: 1, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #e5e7eb', background: '#f9fafb', position: 'sticky', top: 0, zIndex: 1 }}>
                <th style={thS}>NO</th>
                <th style={thS}>자산번호</th>
                <th style={thS}>모델</th>
                <th style={thS}>목적지</th>
                <th style={thS}>이전예정일</th>
                <th style={thS}>완료일</th>
              </tr>
            </thead>
            <tbody>
              {historyRows.map(row => (
                <tr key={row.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td style={{ ...tdS, color: '#9ca3af', fontSize: 11 }}>{row._no}</td>
                  <td style={{ ...tdS, fontWeight: 600 }}>{row.assetNumber}</td>
                  <td style={tdS}>{row.model}</td>
                  <td style={tdS}>{row.relocationTarget ?? '-'}</td>
                  <td style={{ ...tdS, fontSize: 11 }}>{row.relocationDate ?? '-'}</td>
                  <td style={{ ...tdS, fontSize: 11 }}>{row.relocationCompletedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {historyRows.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
              완료된 이전 이력이 없습니다.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const thS: React.CSSProperties = { padding: '8px 10px', textAlign: 'left', fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap' }
const tdS: React.CSSProperties = { padding: '7px 10px', whiteSpace: 'nowrap' }
const numInp: React.CSSProperties = { width: 56, padding: '4px 6px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12 }
const txtInp: React.CSSProperties = { width: 140, padding: '4px 6px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12 }
