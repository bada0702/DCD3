import { useEffect, useState } from 'react'
import { db } from '@/db/db'
import type { FloorProject } from '@/types'

interface Props {
  onOpen: (id: string) => void
  onClose: () => void
}

export function ProjectModal({ onOpen, onClose }: Props) {
  const [list, setList] = useState<FloorProject[]>([])

  useEffect(() => {
    db.projects.orderBy('updatedAt').reverse().toArray().then(setList)
  }, [])

  async function del(id: string, e: React.MouseEvent) {
    e.stopPropagation()
    if (!confirm('이 프로젝트를 삭제하시겠습니까?')) return
    await db.projects.delete(id)
    setList(l => l.filter(p => p.id !== id))
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000 }}
      onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 10, width: 480, maxHeight: '70vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }}
        onClick={e => e.stopPropagation()}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>프로젝트 열기</h3>
          <button onClick={onClose} style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 20, cursor: 'pointer', color: '#6b7280' }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
          {list.length === 0 && (
            <p style={{ color: '#9ca3af', fontSize: 13, textAlign: 'center', padding: 24 }}>저장된 프로젝트가 없습니다.</p>
          )}
          {list.map(p => (
            <div key={p.id}
              onClick={() => onOpen(p.id)}
              style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', borderRadius: 6, cursor: 'pointer', marginBottom: 4, border: '1px solid #e5e7eb' }}
              onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
              onMouseLeave={e => (e.currentTarget.style.background = '')}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>
                  {p.floorCols * 600}mm × {p.floorRows * 600}mm &nbsp;·&nbsp;
                  Rack {p.racks.length}개 &nbsp;·&nbsp;
                  {new Date(p.updatedAt).toLocaleString('ko-KR')}
                </div>
              </div>
              <button
                onClick={e => del(p.id, e)}
                style={{ marginLeft: 8, padding: '3px 8px', fontSize: 11, border: '1px solid #fca5a5', color: '#dc2626', background: '#fff', borderRadius: 4, cursor: 'pointer', flexShrink: 0 }}>
                삭제
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
