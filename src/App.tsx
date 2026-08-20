import { useEffect, useRef, useState } from 'react'
import { useProjectStore } from '@/store/projectStore'
import { useAssetStore } from '@/store/assetStore'
import { db, removeSampleDeviceLibrary, migrateLibraryPortGroups, exportToJson, importFromJson } from '@/db/db'
import { Scene3D } from '@/components/Editor3D/Scene3D'
import { Editor2D } from '@/components/Editor2D/Editor2D'
import { AssetBoard } from '@/components/AssetBoard/AssetBoard'
import { CablingView } from '@/components/Cabling/CablingView'
import { RelocationView } from '@/components/Relocation/RelocationView'
import { RackModal } from '@/components/RackModal/RackModal'
import { Properties } from '@/components/Properties/Properties'
import { LibraryPanel } from '@/components/Layout/LibraryPanel'
import { ProjectModal } from '@/components/Layout/ProjectModal'
import type { AppMode } from '@/types'
import './App.css'

export default function App() {
  const {
    project, isDirty, mode,
    setMode, newProject, saveProject, saveProjectAs, loadProject, renameProject,
    rackModalId
  } = useProjectStore()
  const { assets } = useAssetStore()
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const [saveMenuOpen, setSaveMenuOpen] = useState(false)
  const [openModal, setOpenModal] = useState(false)
  const [renamingName, setRenamingName] = useState<string | null>(null)
  const [doorsClosed, setDoorsClosed] = useState(false)
  const scene3DRef = useRef<{ capture: (t: 'png' | 'jpg') => void; exportGltf: () => void } | null>(null)
  const svg2DRef = useRef<SVGSVGElement | null>(null)

  const capture2D = (type: 'png' | 'jpg') => {
    const svg = svg2DRef.current
    if (!svg) return
    const xml = new XMLSerializer().serializeToString(svg)
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = svg.clientWidth || svg.viewBox.baseVal.width
      canvas.height = svg.clientHeight || svg.viewBox.baseVal.height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
      URL.revokeObjectURL(url)
      const mime = type === 'jpg' ? 'image/jpeg' : 'image/png'
      const a = document.createElement('a')
      a.download = `floorplan.${type}`
      a.href = canvas.toDataURL(mime, 0.92)
      a.click()
    }
    img.src = url
  }
  const fileHandleRef = useRef<FileSystemFileHandle | null>(null)

  useEffect(() => {
    removeSampleDeviceLibrary().then(() => migrateLibraryPortGroups())
    db.projects.orderBy('updatedAt').reverse().limit(1).toArray().then(async ps => {
      if (ps.length) await loadProject(ps[0].id)
      else await newProject()
    })
  }, [])

  // 저장 안 한 변경사항이 있는 채로 새로고침/닫기 하면 랙·자산·케이블링이 통째로
  // 날아간다 — 브라우저 확인창으로 한 번 더 막는다.
  useEffect(() => {
    if (!isDirty) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  // ── JSON 내보내기 (평면도+라이브러리+자산 통합) ──────────────
  const handleExportJson = async () => {
    if (!project) return
    await saveProject()
    const json = await exportToJson(project.id)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    a.download = (project.name || 'dc') + '_full.json'
    a.click()
  }

  // ── JSON 가져오기 ────────────────────────────────────────────
  const handleImport = () => {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = '.json'
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return
      const text = await file.text()
      const imported = await importFromJson(text)
      if (imported?.id) await loadProject(imported.id)
    }
    input.click()
  }

  // ── Save to file (File System Access API or fallback download) ─
  const handleSaveFile = async () => {
    if (!project) return
    await saveProject()
    const json = await exportToJson(project.id)
    const blob = new Blob([json], { type: 'application/json' })

    // File System Access API 지원 시 같은 파일에 덮어쓰기
    if ('showSaveFilePicker' in window) {
      try {
        if (!fileHandleRef.current) {
          fileHandleRef.current = await (window as any).showSaveFilePicker({
            suggestedName: (project.name || 'dc') + '.json',
            types: [{ description: 'DCD3 프로젝트', accept: { 'application/json': ['.json'] } }],
          })
        }
        const writable = await fileHandleRef.current!.createWritable()
        await writable.write(blob)
        await writable.close()
        return
      } catch {
        fileHandleRef.current = null // 취소 시 초기화
        return
      }
    }
    // 폴백: 다운로드
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (project.name || 'dc') + '.json'
    a.click()
  }

  // ── Save As ──────────────────────────────────────────────────
  const handleSaveAs = async () => {
    const name = prompt('다른 이름으로 저장', project?.name ?? '새 전산실')
    if (!name) return
    await saveProjectAs(name)
    fileHandleRef.current = null // 새 파일로 저장
    await handleSaveFile()
  }

  // ── Rename ───────────────────────────────────────────────────
  const commitRename = async () => {
    if (renamingName !== null && renamingName.trim()) {
      const today = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\. /g, '-').replace('.', '')
      const nameWithDate = `${renamingName.trim()} ${today}`
      renameProject(nameWithDate)
      await saveProject()
    }
    setRenamingName(null)
  }

  // ── Keyboard shortcuts ───────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        if (e.shiftKey) handleSaveAs()
        else handleSaveFile()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [project])

  const show2D = mode === '2d'
  const show3D = mode === '3d'
  const showAsset = mode === 'asset'
  const showCabling = mode === 'cabling'
  const showRelocation = mode === 'relocation'

  return (
    <div className="app">
      {/* ── Menubar ─── */}
      <div className="menubar">
        <span className="brand">DataCenter Designer 3D <span className="brand-tag">DCD3</span></span>

        {/* File menu */}
        <div style={{ position: 'relative' }}>
          <button className="menu-btn" onClick={() => setFileMenuOpen(f => !f)}>
            파일{isDirty ? ' ●' : ''}
          </button>
          {fileMenuOpen && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 999 }} onClick={() => setFileMenuOpen(false)} />
              <div className="dropdown" style={{ zIndex: 1000 }}>
                <div className="dd-item" onClick={async () => { await newProject(); setFileMenuOpen(false) }}>
                  새 전산실 <span className="dd-key">Ctrl+N</span>
                </div>
                <hr className="dd-sep" />
                <div className="dd-item" onClick={() => { handleImport(); setFileMenuOpen(false) }}>
                  프로젝트 열기… <span className="dd-key">Ctrl+O</span>
                </div>
                <div className="dd-item" onClick={() => { setOpenModal(true); setFileMenuOpen(false) }}>
                  최근 프로젝트…
                </div>
                <hr className="dd-sep" />
                <div className="dd-item" onClick={async () => { await handleSaveFile(); setFileMenuOpen(false) }}>
                  저장 <span className="dd-key">Ctrl+S</span>
                </div>
                <div className="dd-item" onClick={async () => { await handleSaveAs(); setFileMenuOpen(false) }}>
                  다른 이름으로 저장… <span className="dd-key">Ctrl+Shift+S</span>
                </div>
                <hr className="dd-sep" />
                <div className="dd-item" onClick={() => { handleExportJson(); setFileMenuOpen(false) }}>
                  JSON 내보내기 (전체 백업)
                </div>
                <div className="dd-item" onClick={() => { handleImport(); setFileMenuOpen(false) }}>
                  JSON 가져오기…
                </div>
              </div>
            </>
          )}
        </div>

        {/* 2D Save menu */}
        {show2D && (
          <div style={{ position: 'relative' }}>
            <button className="menu-btn" onClick={() => setSaveMenuOpen(s => !s)}>2D 저장</button>
            {saveMenuOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 999 }} onClick={() => setSaveMenuOpen(false)} />
                <div className="dropdown" style={{ zIndex: 1000 }}>
                  <div className="dd-item" onClick={() => { capture2D('png'); setSaveMenuOpen(false) }}>PNG로 저장</div>
                  <div className="dd-item" onClick={() => { capture2D('jpg'); setSaveMenuOpen(false) }}>JPG로 저장</div>
                </div>
              </>
            )}
          </div>
        )}

        {/* 3D 랙 도어 열기/닫기 토글 */}
        {show3D && (
          <button
            className="menu-btn"
            onClick={() => setDoorsClosed(v => !v)}
            style={doorsClosed ? { background: '#2563eb', color: '#fff' } : undefined}
          >
            {doorsClosed ? '랙 도어 열기' : '랙 도어 닫기'}
          </button>
        )}

        {/* 3D Save menu */}
        {show3D && (
          <div style={{ position: 'relative' }}>
            <button className="menu-btn" onClick={() => setSaveMenuOpen(s => !s)}>3D 저장</button>
            {saveMenuOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 999 }} onClick={() => setSaveMenuOpen(false)} />
                <div className="dropdown" style={{ zIndex: 1000 }}>
                  <div className="dd-item" onClick={() => { scene3DRef.current?.capture('png'); setSaveMenuOpen(false) }}>PNG로 저장</div>
                  <div className="dd-item" onClick={() => { scene3DRef.current?.capture('jpg'); setSaveMenuOpen(false) }}>JPG로 저장</div>
                  <hr className="dd-sep" />
                  <div className="dd-item" onClick={() => { scene3DRef.current?.exportGltf(); setSaveMenuOpen(false) }}>GLTF로 내보내기</div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Project name (click to rename) */}
        <div style={{ marginLeft: 'auto' }}>
          {renamingName !== null ? (
            <input
              autoFocus
              value={renamingName}
              onChange={e => setRenamingName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenamingName(null) }}
              style={{ fontSize: 12, border: '1px solid #2563eb', borderRadius: 4, padding: '2px 6px', width: 180 }}
            />
          ) : (
            <span
              title="클릭하여 이름 변경"
              onClick={() => setRenamingName(project?.name ?? '')}
              style={{ fontSize: 12, opacity: 0.7, cursor: 'pointer', padding: '2px 6px', borderRadius: 4, border: '1px solid transparent' }}
              onMouseEnter={e => (e.currentTarget.style.borderColor = '#d1d5db')}
              onMouseLeave={e => (e.currentTarget.style.borderColor = 'transparent')}
            >
              {project?.name ?? ''}{isDirty ? ' *' : ''}
            </span>
          )}
        </div>
      </div>

      {/* ── Body ─── */}
      <div className="body">
        {/* Mode tabs */}
        <div className="mode-bar">
          {(['2d', '3d', 'asset', 'cabling', 'relocation'] as AppMode[]).map(m => (
            <button key={m} className={`mode-btn${mode === m ? ' active' : ''}`} onClick={() => setMode(m)}>
              {m === '2d' ? '2D 설계' : m === '3d' ? '3D 뷰' : m === 'asset' ? '자산 보드' : m === 'cabling' ? '케이블링' : '이전 관리'}
            </button>
          ))}
        </div>

        {/* Content area */}
        <div className="content">
          {/* Left panel: Library (Asset view only) */}
          {showAsset && (
            <div className="panel-left">
              <LibraryPanel />
            </div>
          )}

          {/* Center: main view */}
          <div className="panel-center">
            {show2D && project && <Editor2D ref={svg2DRef} />}
            {show3D && project && (
              <Scene3D
                ref={scene3DRef}
                doorsClosed={doorsClosed}
                onRackDblClick={id => useProjectStore.getState().openRackModal(id)}
              />
            )}
            {showAsset && <AssetBoard />}
            {showCabling && <CablingView />}
            {showRelocation && <RelocationView />}
          </div>

          {/* Right panel: Properties (2D/3D only) */}
          {(show2D || show3D) && (
            <div className="panel-right">
              <Properties />
            </div>
          )}
        </div>
      </div>

      {/* ── Status bar ─── */}
      <div className="statusbar">
        <span>Rack <strong>{project?.racks.length ?? 0}</strong></span>
        <span>Device <strong>{project?.devices.length ?? 0}</strong></span>
        <span>Asset <strong>{assets.length}</strong></span>
        {project && (
          <span style={{ marginLeft: 'auto', opacity: 0.5 }}>
            {project.floorCols * 600}mm × {project.floorRows * 600}mm
          </span>
        )}
      </div>

      {/* ── Modals ─── */}
      {rackModalId && <RackModal />}
      {openModal && (
        <ProjectModal
          onOpen={async (id) => { await loadProject(id); setOpenModal(false) }}
          onClose={() => setOpenModal(false)}
        />
      )}
    </div>
  )
}
