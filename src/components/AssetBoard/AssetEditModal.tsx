import { useState, useEffect } from 'react'
import { useAssetStore } from '@/store/assetStore'
import { db } from '@/db/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { CAT_LIGHT } from '@/lib/utils'
import { PORT_TYPES } from '@/lib/cabling'
import type { Asset, AssetStatus, DeviceSpec, DeviceCategory, PortType, Port } from '@/types'

const DEPTS = ['IT인프라팀','네트워크팀','서버운영팀','보안팀','개발팀']
const STATUSES: AssetStatus[] = ['운영','점검','미사용','폐기','이전대상']
const inp: React.CSSProperties = { padding:'5px 8px', border:'1px solid #d1d5db', borderRadius:4, fontSize:13, width:'100%', boxSizing:'border-box' }

export function AssetEditModal({ initial, presetSpec, onClose }: {
  initial?: Asset
  presetSpec?: DeviceSpec & { id: string }
  onClose: () => void
}) {
  const { addAsset, updateAsset, updatePortType } = useAssetStore()
  const specs = useLiveQuery(() => db.deviceLibrary.orderBy('manufacturer').toArray(), []) ?? []
  const [specSearch, setSpecSearch] = useState('')
  const [specPickerOpen, setSpecPickerOpen] = useState(false)
  const [selectedSpec, setSelectedSpec] = useState<(DeviceSpec & { id: string }) | null>(presetSpec ?? null)
  // initial.portList는 부모(AssetBoard)가 클릭 시점에 찍어둔 스냅샷이라 스토어를 바로 고쳐도
  // 리렌더되지 않는다 — 화면에 즉시 반영되도록 로컬로도 들고 있는다.
  const [ports, setPorts] = useState<Port[]>(initial?.portList ?? [])


  const [form, setForm] = useState<Partial<Asset>>(initial ?? {
    assetNumber: `IT-${new Date().getFullYear()}-${Math.floor(Math.random()*9000+1000)}`,
    serial: '',
    manufacturer: presetSpec?.manufacturer ?? '',
    model: presetSpec?.model ?? '',
    category: presetSpec?.category,
    uHeight: presetSpec?.u,
    depth: presetSpec?.depth,
    weight: presetSpec?.weight,
    power: presetSpec?.power,
    ports: presetSpec?.ports,
    frontImageUrl: presetSpec?.frontImageUrl,
    backImageUrl: presetSpec?.backImageUrl,
    purchaseDate: new Date().toISOString().slice(0,10),
    warranty: '3년', status: '운영', department: DEPTS[0], owner: '', notes: '',
    deviceId: null,
  })

  const set = (k: keyof Asset) => (e: React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  function syncSpecToForm(spec: DeviceSpec & { id: string }) {
    setForm(f => ({
      ...f,
      manufacturer: spec.manufacturer,
      model: spec.model,
      category: spec.category as DeviceCategory,
      uHeight: spec.u,
      depth: spec.depth,
      weight: spec.weight,
      power: spec.power,
      ports: spec.ports,
      frontImageUrl: spec.frontImageUrl ?? f.frontImageUrl ?? '',
      backImageUrl: spec.backImageUrl ?? f.backImageUrl ?? '',
    }))
  }

  function applySpec(spec: DeviceSpec & { id: string }) {
    setSelectedSpec(spec)
    syncSpecToForm(spec)
    setSpecPickerOpen(false)
    setSpecSearch('')
  }

  // specs 로드 후 수정 모드에서 기존 모델로 스펙 자동 매칭 + 폼 동기화
  useEffect(() => {
    if (!selectedSpec && specs.length) {
      const target = initial ?? (presetSpec ? null : null)
      if (!target) return
      const matched = specs.find(s => s.manufacturer === target.manufacturer && s.model === target.model)
      if (matched) { setSelectedSpec(matched); syncSpecToForm(matched) }
    }
  }, [specs])

  const save = async () => {
    if (!form.assetNumber || !form.model) return alert('자산번호와 모델명을 입력하세요.')
    const numericForm = {
      ...form,
      uHeight: form.uHeight != null && String(form.uHeight) !== '' ? Number(form.uHeight) || 1 : undefined,
      depth:   form.depth   != null && String(form.depth)   !== '' ? Number(form.depth)   || undefined : undefined,
      weight:  form.weight  != null && String(form.weight)  !== '' ? Number(form.weight)  || undefined : undefined,
      power:   form.power   != null && String(form.power)   !== '' ? Number(form.power)   || undefined : undefined,
      ports:   form.ports   != null && String(form.ports)   !== '' ? Number(form.ports)   || undefined : undefined,
    }
    if (initial) {
      const result = updateAsset(initial.id, numericForm as Partial<Asset>)
      if (!result.ok) return alert(result.reason ?? '포트 수를 줄일 수 없습니다.')
    } else {
      await addAsset({ ...numericForm, deviceId: numericForm.deviceId ?? null } as Omit<Asset,'id'>, selectedSpec?.portGroups)
    }
    onClose()
  }

  const filteredSpecs = specs.filter(s =>
    specSearch === '' ||
    s.model.toLowerCase().includes(specSearch.toLowerCase()) ||
    s.manufacturer.toLowerCase().includes(specSearch.toLowerCase())
  )

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
      <div style={{ background:'#fff', borderRadius:8, padding:24, width:560, maxHeight:'90vh', overflow:'auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
          <h3 style={{ margin:0, fontSize:16 }}>{initial ? '자산 수정' : '자산 추가'}</h3>
          <button onClick={onClose} style={{ border:'none', background:'none', fontSize:20, cursor:'pointer' }}>×</button>
        </div>

        {/* 라이브러리 스펙 선택 */}
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:11, color:'#6b7280', marginBottom:4 }}>장비 라이브러리에서 모델 선택</div>
          {selectedSpec ? (
            <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', background:'#eff6ff', border:'1px solid #bfdbfe', borderRadius:6 }}>
              <div style={{ flex:1, fontSize:12 }}>
                <b>{selectedSpec.model}</b>
                <span style={{ color:'#6b7280', marginLeft:6 }}>{selectedSpec.manufacturer} · {selectedSpec.u}U · {selectedSpec.category}</span>
              </div>
              <button onClick={() => setSpecPickerOpen(true)}
                style={{ padding:'3px 8px', fontSize:11, border:'1px solid #2563eb', borderRadius:4, cursor:'pointer', color:'#2563eb' }}>변경</button>
            </div>
          ) : (
            <button onClick={() => setSpecPickerOpen(true)}
              style={{ width:'100%', padding:'8px', border:'1px dashed #d1d5db', borderRadius:6, cursor:'pointer', color:'#6b7280', fontSize:12, background:'#f9fafb' }}>
              + 라이브러리에서 모델 선택 (선택하면 제조사·모델·카테고리·스펙 자동 입력)
            </button>
          )}
        </div>

        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
          {[
            { label:'자산번호 *', field:'assetNumber' as keyof Asset },
            { label:'시리얼번호', field:'serial' as keyof Asset },
            { label:'모델명 *', field:'model' as keyof Asset },
            { label:'제조사', field:'manufacturer' as keyof Asset },
            { label:'서버명', field:'serverName' as keyof Asset },
            { label:'호스트명', field:'hostname' as keyof Asset },
            { label:'IP 주소', field:'ip' as keyof Asset },
            { label:'구매일', field:'purchaseDate' as keyof Asset, type:'date' },
            { label:'보증기간', field:'warranty' as keyof Asset },
            { label:'담당자', field:'owner' as keyof Asset },
          ].map(({ label, field, type }) => (
            <div key={field} style={{ display:'flex', flexDirection:'column', gap:3 }}>
              <label style={{ fontSize:11, color:'#6b7280' }}>{label}</label>
              <input type={type ?? 'text'} value={String(form[field]??'')} onChange={set(field)} style={inp}/>
            </div>
          ))}
          <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
            <label style={{ fontSize:11, color:'#6b7280' }}>상태</label>
            <select value={String(form.status??'운영')} onChange={set('status')} style={inp}>
              {STATUSES.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
            <label style={{ fontSize:11, color:'#6b7280' }}>부서</label>
            <select value={String(form.department??'')} onChange={set('department')} style={inp}>
              {DEPTS.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        </div>
        {/* 스펙 정보 (라이브러리 연동) */}
        <div style={{ marginTop:12, padding:'10px 12px', background:'#f9fafb', borderRadius:6, border:'1px solid #e5e7eb' }}>
          <div style={{ fontSize:11, color:'#6b7280', marginBottom:8 }}>
            장비 스펙
            {selectedSpec
              ? <span style={{ color:'#2563eb', marginLeft:6 }}>· 라이브러리 연동됨</span>
              : <span style={{ color:'#9ca3af', marginLeft:6 }}>(라이브러리 선택 시 자동 입력)</span>}
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
              <label style={{ fontSize:10, color:'#9ca3af' }}>카테고리</label>
              <select value={String(form.category??'')} onChange={set('category')}
                style={{ ...inp, fontSize:12, padding:'4px 6px', background: selectedSpec ? '#f0f7ff' : '#fff' }}
                disabled={!!selectedSpec}>
                <option value="">-</option>
                {['Server','Network','Storage','Backup','Power','PDU'].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {[
              { label:'U 수', field:'uHeight' as keyof Asset },
              { label:'깊이(mm)', field:'depth' as keyof Asset },
              { label:'무게(kg)', field:'weight' as keyof Asset },
              { label:'전력(W)', field:'power' as keyof Asset },
              { label:'포트 수', field:'ports' as keyof Asset },
            ].map(({ label, field }) => (
              <div key={field} style={{ display:'flex', flexDirection:'column', gap:2 }}>
                <label style={{ fontSize:10, color:'#9ca3af' }}>
                  {label}
                  {field === 'ports' && initial?.portList && (
                    <span style={{ marginLeft: 4, color: '#2563eb' }}>
                      ({initial.portList.filter(p => p.used).length}/{initial.portList.length} 사용중)
                    </span>
                  )}
                </label>
                <input value={String(form[field]??'')} onChange={set(field)} readOnly={!!selectedSpec}
                  style={{ ...inp, fontSize:12, padding:'4px 6px', background: selectedSpec ? '#f0f7ff' : '#fff', cursor: selectedSpec ? 'default' : 'text' }}/>
              </div>
            ))}
          </div>
          {selectedSpec?.portGroups?.length ? (
            <div style={{ marginTop: 6, fontSize: 11, color: '#2563eb' }}>
              포트 구성: {selectedSpec.portGroups.map(g => `${g.type}×${g.count}`).join(', ')}
            </div>
          ) : null}
        </div>

        {/* 포트별 타입 — 라이브러리 스펙 없이 만든 자산은 전부 RJ45로 잡혀서(FC 장비인데도)
            케이블링 화면에서 잘못 인식될 수 있다. 개수(ports)는 안 건드리고 타입만 바로 고친다. */}
        {initial && ports.length ? (
          <div style={{ marginTop:12, padding:'10px 12px', background:'#f9fafb', borderRadius:6, border:'1px solid #e5e7eb' }}>
            <div style={{ fontSize:11, color:'#6b7280', marginBottom:8 }}>포트별 타입 — 실제 커넥터와 다르면 여기서 바로 고치세요</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:6, maxHeight:180, overflowY:'auto' }}>
              {ports.map(p => (
                <div key={p.index} style={{ display:'flex', alignItems:'center', gap:4 }}>
                  <span style={{ fontSize:11, color:'#9ca3af', width:22, flexShrink:0 }}>#{p.index+1}</span>
                  <select value={p.type} onChange={e => {
                    const type = e.target.value as PortType
                    updatePortType(initial.id, p.index, type)
                    setPorts(ps => ps.map(x => x.index === p.index ? { ...x, type } : x))
                  }} style={{ ...inp, fontSize:11, padding:'3px 4px' }}>
                    {PORT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                  {p.used && <span title="사용중" style={{ fontSize:9, color:'#dc2626', flexShrink:0 }}>●</span>}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div style={{ marginTop:12 }}>
          <label style={{ fontSize:11, color:'#6b7280' }}>메모</label>
          <textarea value={String(form.notes??'')} onChange={set('notes')}
            style={{ width:'100%', marginTop:3, padding:'5px 8px', border:'1px solid #d1d5db', borderRadius:4, fontSize:13, boxSizing:'border-box', height:60 }}/>
        </div>
        <div style={{ display:'flex', gap:8, justifyContent:'flex-end', marginTop:16 }}>
          <button onClick={onClose}
            style={{ padding:'7px 16px', border:'1px solid #d1d5db', borderRadius:4, cursor:'pointer' }}>취소</button>
          <button onClick={save}
            style={{ padding:'7px 16px', background:'#2563eb', color:'#fff', border:'none', borderRadius:4, cursor:'pointer' }}>저장</button>
        </div>
      </div>

      {/* 스펙 선택 팝업 */}
      {specPickerOpen && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:2000 }}
          onClick={() => setSpecPickerOpen(false)}>
          <div style={{ background:'#fff', borderRadius:10, width:500, maxHeight:'75vh', display:'flex', flexDirection:'column', padding:16 }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
              <span style={{ fontWeight:700, fontSize:14 }}>장비 라이브러리 선택</span>
              <button onClick={() => setSpecPickerOpen(false)} style={{ border:'none', background:'none', fontSize:20, cursor:'pointer' }}>×</button>
            </div>
            <input value={specSearch} onChange={e => setSpecSearch(e.target.value)}
              placeholder="모델명·제조사 검색…"
              style={{ padding:'6px 10px', border:'1px solid #d1d5db', borderRadius:4, fontSize:12, marginBottom:10 }}
              autoFocus/>
            <div style={{ flex:1, overflowY:'auto', display:'flex', flexDirection:'column', gap:6 }}>
              {filteredSpecs.length === 0 && (
                <div style={{ color:'#9ca3af', fontSize:12, textAlign:'center', padding:20 }}>검색 결과 없음</div>
              )}
              {filteredSpecs.map(spec => (
                <div key={spec.id} onClick={() => applySpec(spec)}
                  style={{ padding:'10px 12px', border:'1px solid #e5e7eb', borderRadius:6, cursor:'pointer', display:'flex', gap:10, alignItems:'center' }}
                  onMouseEnter={e => e.currentTarget.style.background='#eff6ff'}
                  onMouseLeave={e => e.currentTarget.style.background=''}>
                  {spec.frontImageUrl && (
                    <img src={spec.frontImageUrl} alt={spec.model} style={{ width:60, height:22, objectFit:'cover', borderRadius:2, border:'1px solid #e5e7eb' }}
                      onError={e => (e.currentTarget.style.display='none')}/>
                  )}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:600, fontSize:13 }}>{spec.model}</div>
                    <div style={{ fontSize:11, color:'#6b7280' }}>{spec.manufacturer} · {spec.u}U · {spec.power}W · {spec.depth}mm</div>
                  </div>
                  <span style={{ padding:'2px 6px', fontSize:10, borderRadius:4, background: CAT_LIGHT[spec.category]??'#f3f4f6', color:'#374151', flexShrink:0 }}>{spec.category}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
