import { useState, useMemo } from 'react'
import { useAssetStore } from '@/store/assetStore'
import { useProjectStore } from '@/store/projectStore'
import { exportAssetsToCSV, importAssetsFromCSV } from '@/db/db'
import type { Asset, AssetStatus } from '@/types'
import { AssetEditModal } from './AssetEditModal'

const STATUS_STYLE: Record<AssetStatus, React.CSSProperties> = {
  '운영': { background:'#dbeafe', color:'#1e40af' },
  '점검': { background:'#fef3c7', color:'#92400e' },
  '미사용': { background:'#f3f4f6', color:'#374151' },
  '폐기': { background:'#fee2e2', color:'#991b1b' },
  '이전대상': { background:'#e9d5ff', color:'#6b21a8' },
}

const PAGE_SIZE = 20

export function AssetBoard() {
  const { assets, deleteAsset } = useAssetStore()
  const project = useProjectStore(s => s.project)
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<string[]>([])
  const [editTarget, setEditTarget] = useState<Asset | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)

  const rows = useMemo(() => {
    const q = search.toLowerCase()
    return assets.filter(a => {
      if (q && !a.assetNumber.toLowerCase().includes(q) &&
          !a.model.toLowerCase().includes(q) &&
          !a.serial.toLowerCase().includes(q) &&
          !(a.owner ?? '').toLowerCase().includes(q) &&
          !(a.serverName ?? '').toLowerCase().includes(q) &&
          !(a.hostname ?? '').toLowerCase().includes(q) &&
          !(a.ip ?? '').toLowerCase().includes(q)) return false
      if (filters.length) {
        const ok = filters.some(f => ['운영','점검','미사용','폐기','이전대상'].includes(f))
          ? filters.includes(a.status) : true
        if (!ok) return false
      }
      return true
    }).map((a, i) => {
      const dev = project?.devices.find(d => d.id === a.deviceId)
      const rack = dev ? project?.racks.find(r => r.id === dev.rackId) : null
      return { ...a, _no: i + 1, dev, rack }
    })
  }, [assets, search, filters, project])

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const toggleFilter = (f: string) => {
    setFilters(prev => prev.includes(f) ? prev.filter(x => x !== f) : [...prev, f])
    setPage(1)
  }

  const toggleCheck = (id: string) =>
    setChecked(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s })

  const toggleAll = () => {
    const pageIds = pageRows.map(r => r.id)
    const allChecked = pageIds.every(id => checked.has(id))
    setChecked(prev => {
      const s = new Set(prev)
      if (allChecked) pageIds.forEach(id => s.delete(id))
      else pageIds.forEach(id => s.add(id))
      return s
    })
  }

  const handleBulkDelete = async () => {
    if (!checked.size) return
    const connCount = (project?.connections ?? []).filter(c => checked.has(c.assetA) || checked.has(c.assetB)).length
    const msg = connCount > 0
      ? `선택한 ${checked.size}개 자산을 삭제하시겠습니까? 연결된 케이블 ${connCount}개도 함께 삭제됩니다.`
      : `선택한 ${checked.size}개 자산을 삭제하시겠습니까?`
    if (!confirm(msg)) return
    for (const id of checked) await deleteAsset(id)
    setChecked(new Set())
  }

  const allChecked = pageRows.length > 0 && pageRows.every(r => checked.has(r.id))

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100%' }}>
      {/* Toolbar */}
      <div style={{ padding:'8px 12px', borderBottom:'1px solid #e5e7eb', display:'flex', gap:8, alignItems:'center', flexWrap:'wrap', background:'#fff' }}>
        <input
          value={search} onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder="자산번호/모델/시리얼/서버명/호스트명/IP 검색"
          style={{ padding:'5px 10px', border:'1px solid #d1d5db', borderRadius:4, fontSize:12, width:220 }}
        />
        <div style={{ display:'flex', gap:4, flexWrap:'wrap' }}>
          {(['운영','점검','미사용','폐기','이전대상'] as AssetStatus[]).map(f => (
            <button key={f} onClick={() => toggleFilter(f)}
              style={{ padding:'3px 8px', fontSize:11, borderRadius:12, border:'1px solid',
                background: filters.includes(f) ? '#2563eb' : '#f3f4f6',
                color: filters.includes(f) ? '#fff' : '#374151',
                borderColor: filters.includes(f) ? '#2563eb' : '#d1d5db',
                cursor:'pointer' }}>
              {f}
            </button>
          ))}
        </div>
        {checked.size > 0 && (
          <button onClick={handleBulkDelete}
            style={{ padding:'5px 12px', background:'#dc2626', color:'#fff', border:'none', borderRadius:4, fontSize:12, cursor:'pointer' }}>
            선택 삭제 ({checked.size})
          </button>
        )}
        <span style={{ fontSize:11, opacity:.5, marginLeft:'auto' }}>{rows.length}건</span>
        <button onClick={() => {
          const project = useProjectStore.getState().project
          if (!project) return
          const csv = exportAssetsToCSV(project.assets ?? [])
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
          a.download = (project.name || 'assets') + '_자산목록.csv'
          a.click()
        }} style={{ padding:'5px 10px', border:'1px solid #d1d5db', borderRadius:4, fontSize:12, cursor:'pointer', background:'#fff' }}>
          CSV 내보내기
        </button>
        <button onClick={() => {
          const input = document.createElement('input')
          input.type = 'file'; input.accept = '.csv'
          input.onchange = async () => {
            const file = input.files?.[0]; if (!file) return
            const text = await file.text()
            const imported = importAssetsFromCSV(text)
            imported.forEach(a => useProjectStore.getState().addAsset(a))
            await useProjectStore.getState().saveProject()
          }
          input.click()
        }} style={{ padding:'5px 10px', border:'1px solid #d1d5db', borderRadius:4, fontSize:12, cursor:'pointer', background:'#fff' }}>
          CSV 가져오기
        </button>
        <button onClick={() => setAddOpen(true)}
          style={{ padding:'5px 14px', background:'#2563eb', color:'#fff', border:'none', borderRadius:4, fontSize:12, cursor:'pointer' }}>
          + 자산 추가
        </button>
      </div>

      {/* Table */}
      <div style={{ flex:1, overflow:'auto' }}>
        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
          <thead>
            <tr style={{ borderBottom:'2px solid #e5e7eb', background:'#f9fafb', position:'sticky', top:0, zIndex:1 }}>
              <th style={thS}>
                <input type="checkbox" checked={allChecked} onChange={toggleAll}/>
              </th>
              {['NO','자산번호','모델','제조사','카테고리','서버명','호스트명','IP','Rack','U위치','전력(W)','포트','상태','부서','담당자','구매일','보증'].map(h => (
                <th key={h} style={thS}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map(row => (
              <tr key={row.id} style={{ borderBottom:'1px solid #f3f4f6', cursor:'pointer' }}
                onMouseEnter={e => (e.currentTarget.style.background='#f8faff')}
                onMouseLeave={e => (e.currentTarget.style.background='')}>
                <td style={tdS} onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={checked.has(row.id)} onChange={() => toggleCheck(row.id)}/>
                </td>
                <td style={{ ...tdS, color:'#9ca3af', fontSize:11 }}>{row._no}</td>
                {/* 자산번호 클릭 → 수정 */}
                <td style={{ ...tdS, fontWeight:600, color:'#2563eb', cursor:'pointer' }}
                  onClick={() => setEditTarget(row as Asset)}>{row.assetNumber}</td>
                {/* 모델명 클릭 → 수정 */}
                <td style={{ ...tdS, cursor:'pointer' }}
                  onClick={() => setEditTarget(row as Asset)}>{row.model}</td>
                <td style={{ ...tdS, color:'#6b7280' }}>{row.manufacturer}</td>
                <td style={tdS}>
                  {(row.dev?.category || row.category) && (
                    <span style={{ padding:'2px 6px', borderRadius:4, fontSize:11, background:'#dbeafe', color:'#1e40af' }}>
                      {row.dev?.category ?? row.category}
                    </span>
                  )}
                </td>
                <td style={{ ...tdS, color:'#374151' }}>{row.serverName ?? '-'}</td>
                <td style={{ ...tdS, color:'#374151' }}>{row.hostname ?? '-'}</td>
                <td style={{ ...tdS, fontFamily:'monospace', fontSize:11 }}>{row.ip ?? '-'}</td>
                <td style={{ ...tdS, fontSize:11 }}>{row.rack?.name ?? '-'}</td>
                <td style={{ ...tdS, fontSize:11 }}>{row.dev ? `U${row.dev.uStart}~U${row.dev.uStart+row.dev.uHeight-1}` : '-'}</td>
                <td style={{ ...tdS, textAlign:'right' }}>{row.dev?.power ?? row.power ?? '-'}</td>
                <td style={{ ...tdS, textAlign:'right' }}>{row.dev?.ports ?? row.ports ?? '-'}</td>
                <td style={tdS}>
                  <span style={{ padding:'2px 6px', borderRadius:4, fontSize:11, ...STATUS_STYLE[row.status] }}>{row.status}</span>
                </td>
                <td style={{ ...tdS, color:'#6b7280' }}>{row.department}</td>
                <td style={{ ...tdS, color:'#6b7280' }}>{row.owner}</td>
                <td style={{ ...tdS, fontSize:11, color:'#9ca3af' }}>{row.purchaseDate}</td>
                <td style={{ ...tdS, fontSize:11, color:'#9ca3af' }}>{row.warranty}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div style={{ padding:40, textAlign:'center', color:'#9ca3af', fontSize:13 }}>
            자산이 없습니다. [+ 자산 추가]를 클릭하거나 Rack에 장비를 추가하세요.
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ padding:'8px 12px', borderTop:'1px solid #e5e7eb', display:'flex', gap:4, alignItems:'center', justifyContent:'center', background:'#fff' }}>
          <button onClick={() => setPage(1)} disabled={page===1} style={pgBtn}>«</button>
          <button onClick={() => setPage(p => Math.max(1, p-1))} disabled={page===1} style={pgBtn}>‹</button>
          {Array.from({ length: totalPages }, (_, i) => i+1)
            .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 2)
            .reduce<(number|string)[]>((acc, p, i, arr) => {
              if (i > 0 && (p as number) - (arr[i-1] as number) > 1) acc.push('…')
              acc.push(p); return acc
            }, [])
            .map((p, i) => typeof p === 'string'
              ? <span key={i} style={{ padding:'0 4px', fontSize:12 }}>…</span>
              : <button key={p} onClick={() => setPage(p as number)}
                  style={{ ...pgBtn, background: page === p ? '#2563eb' : '', color: page === p ? '#fff' : '' }}>{p}</button>
            )}
          <button onClick={() => setPage(p => Math.min(totalPages, p+1))} disabled={page===totalPages} style={pgBtn}>›</button>
          <button onClick={() => setPage(totalPages)} disabled={page===totalPages} style={pgBtn}>»</button>
          <span style={{ fontSize:11, color:'#9ca3af', marginLeft:8 }}>{page}/{totalPages} 페이지</span>
        </div>
      )}

      {(addOpen || editTarget) && (
        <AssetEditModal
          initial={editTarget ?? undefined}
          onClose={() => { setAddOpen(false); setEditTarget(null) }}
        />
      )}
    </div>
  )
}

const thS: React.CSSProperties = { padding:'8px 10px', textAlign:'left', fontSize:11, color:'#6b7280', whiteSpace:'nowrap' }
const tdS: React.CSSProperties = { padding:'7px 10px', whiteSpace:'nowrap' }
const pgBtn: React.CSSProperties = { padding:'3px 8px', fontSize:12, border:'1px solid #d1d5db', borderRadius:4, cursor:'pointer', background:'#fff', minWidth:30 }
