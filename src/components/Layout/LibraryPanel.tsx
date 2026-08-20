import { useState, useRef } from 'react'
import { db } from '@/db/db'
import type { DeviceImage } from '@/db/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { CAT_LIGHT } from '@/lib/utils'
import { PORT_TYPES } from '@/lib/cabling'
import { AssetEditModal } from '@/components/AssetBoard/AssetEditModal'
import type { DeviceSpec, PortGroup } from '@/types'

const CATS = ['Server','Network','Storage','Backup','Power','PDU']

function uid() { return 'spec-' + Date.now().toString(36) }

const inp: React.CSSProperties = { width: '100%', padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12, boxSizing: 'border-box' }
const lbl: React.CSSProperties = { fontSize: 11, color: '#6b7280', display: 'block', marginBottom: 2 }

export function LibraryPanel() {
  const [tab, setTab] = useState<'list' | 'add'>('list')
  const [search, setSearch] = useState('')
  const [selCat, setSelCat] = useState('all')
  const [selVendor, setSelVendor] = useState('all')
  const [form, setForm] = useState<Partial<DeviceSpec & { id: string }>>({ category: 'Server', u: 1, depth: 500, weight: 10, power: 300, ports: 4 })
  const [editId, setEditId] = useState<string | null>(null)
  const [imgPickerTarget, setImgPickerTarget] = useState<'frontImageUrl' | 'backImageUrl' | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const uploadTargetRef = useRef<'frontImageUrl' | 'backImageUrl'>('frontImageUrl')
  // 자산 등록 모달
  const [assetSpec, setAssetSpec] = useState<(DeviceSpec & { id: string }) | null>(null)

  const deviceImages = useLiveQuery(() => db.deviceImages.orderBy('createdAt').reverse().toArray(), []) ?? []
  const specs = useLiveQuery(() => db.deviceLibrary.orderBy('category').toArray(), []) ?? []
  const vendors = ['all', ...Array.from(new Set(specs.map(s => s.manufacturer))).sort()]
  const filtered = specs.filter(s =>
    (selCat === 'all' || s.category === selCat) &&
    (selVendor === 'all' || s.manufacturer === selVendor) &&
    (search === '' || s.model.toLowerCase().includes(search.toLowerCase()) || s.manufacturer.toLowerCase().includes(search.toLowerCase()))
  )

  const setF = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: ['u','depth','weight','power','ports'].includes(k) ? +e.target.value : e.target.value }))

  // 포트 구성(타입별 개수) — 있으면 '포트 수'는 그룹 합계로 자동 계산된다
  const recalcPorts = (groups: PortGroup[]) => groups.reduce((sum, g) => sum + (Number(g.count) || 0), 0)
  const addPortGroup = () => setForm(f => {
    const groups = [...(f.portGroups ?? []), { type: 'RJ45' as const, count: 1 }]
    return { ...f, portGroups: groups, ports: recalcPorts(groups) }
  })
  const updatePortGroup = (i: number, patch: Partial<PortGroup>) => setForm(f => {
    const groups = (f.portGroups ?? []).map((g, idx) => idx === i ? { ...g, ...patch } : g)
    return { ...f, portGroups: groups, ports: recalcPorts(groups) }
  })
  const removePortGroup = (i: number) => setForm(f => {
    const groups = (f.portGroups ?? []).filter((_, idx) => idx !== i)
    return { ...f, portGroups: groups.length ? groups : undefined, ports: recalcPorts(groups) }
  })

  async function save() {
    if (!form.model || !form.manufacturer) return alert('모델명과 제조사를 입력하세요')
    const spec = { id: editId ?? uid(), ...form } as DeviceSpec & { id: string }
    await db.deviceLibrary.put(spec)
    setForm({ category: 'Server', u: 1, depth: 500, weight: 10, power: 300, ports: 4 })
    setEditId(null); setTab('list')
  }

  async function del(id: string) {
    if (!confirm('장비를 라이브러리에서 삭제하시겠습니까?')) return
    await db.deviceLibrary.delete(id)
  }

  function startEdit(spec: DeviceSpec & { id: string }) {
    setForm({ ...spec }); setEditId(spec.id); setTab('add')
  }

  async function uploadImage(file: File, target: 'frontImageUrl' | 'backImageUrl') {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
    const img: DeviceImage = { id: 'img-' + Date.now().toString(36), name: file.name, dataUrl, createdAt: new Date().toISOString() }
    await db.deviceImages.put(img)
    setForm(f => ({ ...f, [target]: dataUrl }))
    setImgPickerTarget(null)
  }

  async function deleteImage(id: string) {
    await db.deviceImages.delete(id)
    // 사용 중인 이미지면 폼에서도 제거
    const img = deviceImages.find(i => i.id === id)
    if (!img) return
    setForm(f => ({
      ...f,
      frontImageUrl: f.frontImageUrl === img.dataUrl ? '' : f.frontImageUrl,
      backImageUrl: f.backImageUrl === img.dataUrl ? '' : f.backImageUrl,
    }))
  }


  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', flexShrink: 0 }}>
        {(['list','add'] as const).map(t => (
          <button key={t} onClick={() => { setTab(t); if (t === 'list') { setEditId(null); setForm({ category: 'Server', u: 1, depth: 500, weight: 10, power: 300, ports: 4 }) } }}
            style={{ flex: 1, padding: '8px 0', fontSize: 12, border: 'none', cursor: 'pointer',
              background: tab === t ? '#fff' : '#f9fafb',
              borderBottom: tab === t ? '2px solid #2563eb' : '2px solid transparent',
              color: tab === t ? '#2563eb' : '#6b7280' }}>
            {t === 'list' ? '장비 라이브러리' : editId ? '장비 수정' : '장비 추가'}
          </button>
        ))}
      </div>

      {tab === 'list' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: '8px 10px', display: 'flex', gap: 4, flexWrap: 'wrap', borderBottom: '1px solid #f3f4f6' }}>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="검색…"
              style={{ width: '100%', padding: '4px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, marginBottom: 4 }}/>
            <div style={{ width: '100%', display: 'flex', gap: 3, flexWrap: 'wrap', marginBottom: 3 }}>
              {['all',...CATS].map(c => (
                <button key={c} onClick={() => setSelCat(c)}
                  style={{ padding: '2px 7px', fontSize: 10, borderRadius: 10, border: '1px solid', cursor: 'pointer',
                    background: selCat === c ? '#2563eb' : '#f3f4f6',
                    color: selCat === c ? '#fff' : '#374151',
                    borderColor: selCat === c ? '#2563eb' : '#d1d5db' }}>
                  {c === 'all' ? '전체' : c}
                </button>
              ))}
            </div>
            <div style={{ width: '100%', display: 'flex', gap: 3, flexWrap: 'wrap' }}>
              {vendors.map(v => (
                <button key={v} onClick={() => setSelVendor(v)}
                  style={{ padding: '2px 7px', fontSize: 10, borderRadius: 10, border: '1px solid', cursor: 'pointer',
                    background: selVendor === v ? '#7c3aed' : '#f3f4f6',
                    color: selVendor === v ? '#fff' : '#374151',
                    borderColor: selVendor === v ? '#7c3aed' : '#d1d5db' }}>
                  {v === 'all' ? '전체 벤더' : v}
                </button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
            {filtered.map(spec => (
              <div key={spec.id}
                style={{ padding: '7px 8px', marginBottom: 5, border: '1px solid #e5e7eb', borderRadius: 6, background: '#fff', fontSize: 11 }}>
                {spec.frontImageUrl && (
                  <img src={spec.frontImageUrl} alt={spec.model} style={{ width: '100%', height: 26, objectFit: 'cover', borderRadius: 3, marginBottom: 4, border: '1px solid #e5e7eb' }}
                    onError={e => (e.currentTarget.style.display = 'none')}/>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>{spec.model}</div>
                    <div style={{ color: '#6b7280', marginTop: 1 }}>{spec.manufacturer} · {spec.u}U · {spec.power}W · {spec.depth}mm</div>
                    <div style={{ color: '#9ca3af', marginTop: 1 }}>
                      포트 {spec.ports}개{spec.portGroups?.length ? ` (${spec.portGroups.map(g => `${g.type}×${g.count}`).join(', ')})` : ''}
                    </div>
                  </div>
                  <span style={{ padding: '2px 5px', borderRadius: 3, fontSize: 10, background: CAT_LIGHT[spec.category] ?? '#f3f4f6', color: '#374151', flexShrink: 0, marginLeft: 4 }}>{spec.category}</span>
                </div>
                <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                  <button onClick={() => setAssetSpec(spec)}
                    style={{ flex: 2, padding: '3px 0', fontSize: 10, border: '1px solid #2563eb', borderRadius: 3, cursor: 'pointer', color: '#2563eb', background: '#eff6ff', fontWeight: 600 }}>
                    자산 등록
                  </button>
                  <button onClick={() => startEdit(spec)} style={{ flex: 1, padding: '2px 0', fontSize: 10, border: '1px solid #d1d5db', borderRadius: 3, cursor: 'pointer' }}>수정</button>
                  <button onClick={() => del(spec.id)} style={{ flex: 1, padding: '2px 0', fontSize: 10, border: '1px solid #fca5a5', borderRadius: 3, cursor: 'pointer', color: '#dc2626' }}>삭제</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'add' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            { label: '카테고리', field: 'category', type: 'select', opts: CATS },
            { label: '제조사', field: 'manufacturer', type: 'text' },
            { label: '모델명', field: 'model', type: 'text' },
            { label: 'U 수', field: 'u', type: 'number' },
            { label: '깊이 (mm)', field: 'depth', type: 'number' },
            { label: '무게 (kg)', field: 'weight', type: 'number' },
            { label: '전력 (W)', field: 'power', type: 'number' },
            { label: '포트 수', field: 'ports', type: 'number' },
          ].map(({ label, field, type, opts }) => (
            <div key={field}>
              <label style={lbl}>
                {label}
                {field === 'ports' && form.portGroups?.length ? <span style={{ color: '#2563eb', marginLeft: 4 }}>(아래 구성 합계로 자동 계산)</span> : null}
              </label>
              {opts ? (
                <select value={String(form[field as keyof typeof form] ?? '')} onChange={setF(field as any)} style={inp}>
                  {opts.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input type={type} value={String(form[field as keyof typeof form] ?? '')} onChange={setF(field as any)}
                  readOnly={field === 'ports' && !!form.portGroups?.length}
                  style={{ ...inp, background: field === 'ports' && form.portGroups?.length ? '#f0f7ff' : '#fff' }}/>
              )}
            </div>
          ))}

          {/* 포트 구성(타입별) — FC/LAN처럼 서로 다른 타입이 섞인 장비를 표현 */}
          <div>
            <label style={lbl}>포트 구성 (타입별, 선택)</label>
            {(form.portGroups ?? []).map((g, i) => (
              <div key={i} style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
                <select value={g.type} onChange={e => updatePortGroup(i, { type: e.target.value as PortGroup['type'] })}
                  style={{ ...inp, flex: 2 }}>
                  {PORT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <input type="number" min={0} value={g.count} onChange={e => updatePortGroup(i, { count: +e.target.value })}
                  style={{ ...inp, flex: 1 }}/>
                <button onClick={() => removePortGroup(i)}
                  style={{ padding: '0 8px', border: '1px solid #fca5a5', borderRadius: 4, color: '#dc2626', cursor: 'pointer', background: '#fff' }}>✕</button>
              </div>
            ))}
            <button onClick={addPortGroup}
              style={{ width: '100%', padding: '5px 0', fontSize: 11, border: '1px dashed #d1d5db', borderRadius: 4, cursor: 'pointer', color: '#6b7280', background: '#f9fafb' }}>
              + 포트 그룹 추가 (예: RJ45 48개 + SFP+ 4개)
            </button>
          </div>
          {/* 앞면/뒷면 이미지 선택/업로드 — 파일 입력(input)과 업로드 대상은 uploadTargetRef로 공유 */}
          {([['frontImageUrl', '앞면 이미지'], ['backImageUrl', '뒷면 이미지']] as const).map(([target, label]) => (
            <div key={target}>
              <label style={lbl}>{label}</label>
              {form[target] ? (
                <div style={{ position: 'relative', marginBottom: 4 }}>
                  <img src={form[target]} alt="preview" style={{ width: '100%', height: 48, objectFit: 'cover', borderRadius: 4, border: '1px solid #e5e7eb' }}/>
                  <button onClick={() => setForm(f => ({ ...f, [target]: '' }))}
                    style={{ position: 'absolute', top: 2, right: 2, background: 'rgba(0,0,0,.5)', color: '#fff', border: 'none', borderRadius: 3, cursor: 'pointer', fontSize: 11, padding: '1px 5px' }}>✕ 제거</button>
                </div>
              ) : (
                <div style={{ color: '#9ca3af', fontSize: 11, marginBottom: 4 }}>선택된 이미지 없음</div>
              )}
              <div style={{ display: 'flex', gap: 4 }}>
                <button onClick={() => setImgPickerTarget(target)}
                  style={{ flex: 1, padding: '5px 0', fontSize: 11, border: '1px solid #d1d5db', borderRadius: 4, cursor: 'pointer' }}>
                  저장된 이미지 선택
                </button>
                <button onClick={() => { uploadTargetRef.current = target; fileInputRef.current?.click() }}
                  style={{ flex: 1, padding: '5px 0', fontSize: 11, border: '1px solid #2563eb', borderRadius: 4, cursor: 'pointer', color: '#2563eb' }}>
                  이미지 업로드
                </button>
              </div>
            </div>
          ))}
          <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) uploadImage(f, uploadTargetRef.current); e.target.value = '' }}/>
          <button onClick={save} style={{ padding: '8px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontSize: 13, marginTop: 4 }}>
            {editId ? '수정 저장' : '라이브러리에 추가'}
          </button>
        </div>
      )}

      {/* 이미지 선택 팝업 */}
      {imgPickerTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000 }}
          onClick={() => setImgPickerTarget(null)}>
          <div style={{ background: '#fff', borderRadius: 10, width: 420, maxHeight: '80vh', display: 'flex', flexDirection: 'column', padding: 16 }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>이미지 선택</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button onClick={() => { uploadTargetRef.current = imgPickerTarget; fileInputRef.current?.click() }}
                  style={{ padding: '4px 10px', fontSize: 11, border: '1px solid #2563eb', borderRadius: 4, cursor: 'pointer', color: '#2563eb' }}>
                  새 이미지 업로드
                </button>
                <button onClick={() => setImgPickerTarget(null)} style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer' }}>×</button>
              </div>
            </div>
            {deviceImages.length === 0 ? (
              <div style={{ color: '#9ca3af', fontSize: 12, textAlign: 'center', padding: 30 }}>업로드된 이미지가 없습니다.</div>
            ) : (
              <div style={{ overflowY: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {deviceImages.map(img => (
                  <div key={img.id} style={{ border: '1px solid #e5e7eb', borderRadius: 6, overflow: 'hidden', cursor: 'pointer', position: 'relative' }}
                    onClick={() => { setForm(f => ({ ...f, [imgPickerTarget]: img.dataUrl })); setImgPickerTarget(null) }}>
                    <img src={img.dataUrl} alt={img.name} style={{ width: '100%', height: 60, objectFit: 'cover', display: 'block' }}/>
                    <div style={{ padding: '4px 6px', fontSize: 10, color: '#374151', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{img.name}</div>
                    <button onClick={e => { e.stopPropagation(); deleteImage(img.id) }}
                      style={{ position: 'absolute', top: 2, right: 2, background: 'rgba(0,0,0,.55)', color: '#fff', border: 'none', borderRadius: 3, cursor: 'pointer', fontSize: 10, padding: '1px 4px' }}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 자산 등록 — AssetEditModal 재사용 */}
      {assetSpec && (
        <AssetEditModal presetSpec={assetSpec} onClose={() => setAssetSpec(null)}/>
      )}
    </div>
  )
}
