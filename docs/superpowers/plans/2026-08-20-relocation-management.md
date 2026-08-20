# 이전 관리(Relocation Management) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 자산 상태에 "이전대상"을 추가하고, 이전대상 자산의 목적지·예정일·우선순위를
관리하는 전용 탭("이전 관리")을 만든다. 진행중/완료 이력을 나눠 보여주고, 3D/2D 도면에
이전 예정 표시를 얹는다.

**Architecture:** 기존 `FloorProject.assets`에 이전 계획 필드 4개를 옵션으로 추가하는
순수 데이터 확장이다. 새 상태값은 기존 상태 드롭다운/필터 배열에 값만 추가해 노출하고,
새 화면(`RelocationView`)은 `AssetBoard`와 같은 스토어 접근 패턴(`useAssetStore` +
`useProjectStore`)을 그대로 재사용한다. 정렬 로직만 별도 순수 함수로 분리해 단위 테스트를
붙인다. 3D/2D 배지는 기존 렌더링 루프(Scene3D의 장비 박스 루프, Editor2D의 랙 렌더링)
안에 조건부 요소를 추가하는 방식이라 새 렌더 경로를 만들지 않는다.

**Tech Stack:** React + TypeScript, Zustand(`projectStore`), Dexie(IndexedDB), Three.js
(3D), SVG(2D), Vitest.

**Spec:** `docs/superpowers/specs/2026-08-20-relocation-management-design.md`

## Global Constraints

- 실제 자산을 다른 프로젝트(전산실)로 옮기는 마이그레이션 엔진은 만들지 않는다 — 목적지는
  자유 텍스트 기록일 뿐이다.
- 이전완료 처리는 수동이며, 날짜 경과에 따른 자동 상태 변경은 만들지 않는다.
- 새 필드는 전부 optional — 스키마 마이그레이션(Dexie 버전업) 불필요.
- 컴포넌트 테스트 인프라가 없는 저장소이므로 UI 컴포넌트 자체는 자동 테스트를 추가하지
  않는다. 순수 로직(정렬 함수)만 vitest로 테스트한다.
- 스타일은 기존 `AssetBoard.tsx`의 인라인 style 객체 패턴(`thS`/`tdS` 등)을 그대로 따른다.

---

### Task 1: 타입 확장

**Files:**
- Modify: `src/types/index.ts:9` (`AssetStatus`)
- Modify: `src/types/index.ts:62-88` (`Asset` interface)
- Modify: `src/types/index.ts:158` (`AppMode`)

**Interfaces:**
- Produces: `AssetStatus`에 `'이전대상'` 추가, `Asset`에
  `relocationTarget?: string`, `relocationDate?: string`,
  `relocationPriority?: number`, `relocationCompletedAt?: string` 추가,
  `AppMode`에 `'relocation'` 추가. 이후 모든 태스크가 이 타입을 그대로 참조한다.

- [ ] **Step 1: `AssetStatus`에 `'이전대상'` 추가**

`src/types/index.ts:9`를 다음으로 교체:

```ts
export type AssetStatus = '운영' | '점검' | '미사용' | '폐기' | '이전대상'
```

- [ ] **Step 2: `Asset`에 이전 계획 필드 추가**

`src/types/index.ts`의 `Asset` interface 마지막 필드(`backImageUrl?: string`) 바로
뒤에 추가:

```ts
  // ── Relocation plan (이전 계획) ─────────────────────────────
  /** 이전 목적지 — 새 전산실 이름 또는 랙 위치 등 자유 텍스트 */
  relocationTarget?: string
  /** 이전 예정일 (YYYY-MM-DD) */
  relocationDate?: string
  /** 이전 우선순위 — 1=1차, 2=2차… 작을수록 먼저. 미지정 시 정렬 시 맨 뒤로 */
  relocationPriority?: number
  /** 이전완료 처리 시각(YYYY-MM-DD) — 설정돼 있으면 완료 이력에 뜬다 */
  relocationCompletedAt?: string
```

- [ ] **Step 3: `AppMode`에 `'relocation'` 추가**

`src/types/index.ts:158`을 다음으로 교체:

```ts
export type AppMode   = '2d' | '3d' | 'asset' | 'cabling' | 'relocation'
```

- [ ] **Step 4: 타입 체크로 확인**

Run: `npx tsc --noEmit -p .`
Expected: 에러 없음 (이 시점엔 새 필드/상태를 아무도 안 쓰므로 기존 코드는 그대로 컴파일된다)

- [ ] **Step 5: Commit**

```bash
git add src/types/index.ts
git commit -m "feat(types): 이전대상 상태·이전 계획 필드·relocation 모드 추가

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: 정렬 유틸 (TDD)

**Files:**
- Create: `src/lib/relocation.ts`
- Test: `src/lib/relocation.test.ts`

**Interfaces:**
- Consumes: `Asset` (Task 1의 `relocationPriority`/`relocationDate` 필드)
- Produces: `sortRelocationAssets(assets: Asset[], key: RelocationSortKey, dir: RelocationSortDir): Asset[]`,
  타입 `RelocationSortKey = 'priority' | 'date'`, `RelocationSortDir = 'asc' | 'desc'`.
  Task 4(`RelocationView`)가 그대로 import해서 쓴다.

- [ ] **Step 1: 실패하는 테스트 작성**

Create `src/lib/relocation.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { sortRelocationAssets } from './relocation'
import type { Asset } from '@/types'

function makeAsset(overrides: Partial<Asset> & { id: string }): Asset {
  return {
    assetNumber: 'IT-1', deviceId: null, serial: '', manufacturer: '', model: '',
    purchaseDate: '', warranty: '', status: '이전대상', department: '', owner: '',
    ...overrides,
  }
}

describe('sortRelocationAssets', () => {
  it('우선순위 오름차순으로 정렬한다', () => {
    const assets = [makeAsset({ id: 'a', relocationPriority: 2 }), makeAsset({ id: 'b', relocationPriority: 1 })]
    expect(sortRelocationAssets(assets, 'priority', 'asc').map(a => a.id)).toEqual(['b', 'a'])
  })

  it('우선순위 내림차순으로 정렬한다', () => {
    const assets = [makeAsset({ id: 'a', relocationPriority: 1 }), makeAsset({ id: 'b', relocationPriority: 2 })]
    expect(sortRelocationAssets(assets, 'priority', 'desc').map(a => a.id)).toEqual(['b', 'a'])
  })

  it('우선순위 미지정 자산은 정렬 방향과 무관하게 항상 맨 뒤에 온다', () => {
    const assets = [
      makeAsset({ id: 'noprio' }),
      makeAsset({ id: 'p2', relocationPriority: 2 }),
      makeAsset({ id: 'p1', relocationPriority: 1 }),
    ]
    expect(sortRelocationAssets(assets, 'priority', 'asc').map(a => a.id)).toEqual(['p1', 'p2', 'noprio'])
    expect(sortRelocationAssets(assets, 'priority', 'desc').map(a => a.id)).toEqual(['p2', 'p1', 'noprio'])
  })

  it('이전예정일 오름차순으로 정렬하고 날짜 미지정은 맨 뒤로 보낸다', () => {
    const assets = [
      makeAsset({ id: 'nodate' }),
      makeAsset({ id: 'late', relocationDate: '2026-09-01' }),
      makeAsset({ id: 'early', relocationDate: '2026-08-25' }),
    ]
    expect(sortRelocationAssets(assets, 'date', 'asc').map(a => a.id)).toEqual(['early', 'late', 'nodate'])
  })
})
```

- [ ] **Step 2: 테스트 실행해서 실패 확인**

Run: `npx vitest run src/lib/relocation.test.ts`
Expected: FAIL — `Cannot find module './relocation'` (아직 구현 파일이 없음)

- [ ] **Step 3: 구현 작성**

Create `src/lib/relocation.ts`:

```ts
import type { Asset } from '@/types'

export type RelocationSortKey = 'priority' | 'date'
export type RelocationSortDir = 'asc' | 'desc'

// 정렬 키 값이 없는(undefined) 자산을 방향과 무관하게 맨 뒤로 보내기 위한 sentinel.
const NO_PRIORITY = Number.MAX_SAFE_INTEGER
const NO_DATE = '9999-99-99'

/** 이전대상 자산 목록을 우선순위 또는 이전예정일 기준으로 정렬한다.
 *  값이 없는 자산은 정렬 방향과 무관하게 항상 맨 뒤에 온다. */
export function sortRelocationAssets(assets: Asset[], key: RelocationSortKey, dir: RelocationSortDir): Asset[] {
  const withRank = assets.map(a => ({
    asset: a,
    rank: key === 'priority' ? (a.relocationPriority ?? NO_PRIORITY) : (a.relocationDate ?? NO_DATE),
    isEmpty: key === 'priority' ? a.relocationPriority == null : a.relocationDate == null,
  }))
  withRank.sort((x, y) => {
    if (x.isEmpty && !y.isEmpty) return 1
    if (!x.isEmpty && y.isEmpty) return -1
    if (x.isEmpty && y.isEmpty) return 0
    const cmp = x.rank < y.rank ? -1 : x.rank > y.rank ? 1 : 0
    return dir === 'asc' ? cmp : -cmp
  })
  return withRank.map(w => w.asset)
}
```

- [ ] **Step 4: 테스트 실행해서 통과 확인**

Run: `npx vitest run src/lib/relocation.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/relocation.ts src/lib/relocation.test.ts
git commit -m "feat(relocation): 우선순위/이전예정일 정렬 유틸 추가

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 3: 상태값 노출 (자산 보드)

**Files:**
- Modify: `src/components/AssetBoard/AssetEditModal.tsx:10`
- Modify: `src/components/AssetBoard/AssetBoard.tsx:8-13` (`STATUS_STYLE`)
- Modify: `src/components/AssetBoard/AssetBoard.tsx:95` (필터 칩 배열)

**Interfaces:**
- Consumes: `AssetStatus`(Task 1)
- Produces: 없음(기존 UI에 값만 추가) — 이후 태스크와 무관.

- [ ] **Step 1: `AssetEditModal`의 상태 드롭다운에 추가**

`src/components/AssetBoard/AssetEditModal.tsx:10`을 다음으로 교체:

```ts
const STATUSES: AssetStatus[] = ['운영','점검','미사용','폐기','이전대상']
```

- [ ] **Step 2: `AssetBoard`의 상태 배지 스타일에 추가**

`src/components/AssetBoard/AssetBoard.tsx:8-13`을 다음으로 교체:

```ts
const STATUS_STYLE: Record<AssetStatus, React.CSSProperties> = {
  '운영': { background:'#dbeafe', color:'#1e40af' },
  '점검': { background:'#fef3c7', color:'#92400e' },
  '미사용': { background:'#f3f4f6', color:'#374151' },
  '폐기': { background:'#fee2e2', color:'#991b1b' },
  '이전대상': { background:'#ffedd5', color:'#9a3412' },
}
```

- [ ] **Step 3: `AssetBoard`의 상태 필터 칩에 추가**

`src/components/AssetBoard/AssetBoard.tsx:95`의
`(['운영','점검','미사용','폐기'] as AssetStatus[])`를
`(['운영','점검','미사용','폐기','이전대상'] as AssetStatus[])`로 교체.

같은 파일의 `filters` 매칭 로직(약 39번째 줄 부근,
`['운영','점검','미사용','폐기'].includes(f)`)도 동일하게
`['운영','점검','미사용','폐기','이전대상'].includes(f)`로 교체 — 필터 칩과 매칭 배열이
어긋나면 새 칩을 눌러도 필터링이 안 된다.

- [ ] **Step 4: 타입 체크 + 빌드로 확인**

Run: `npx tsc --noEmit -p . && npx vite build`
Expected: 에러 없음, 빌드 성공

- [ ] **Step 5: Commit**

```bash
git add src/components/AssetBoard/AssetEditModal.tsx src/components/AssetBoard/AssetBoard.tsx
git commit -m "feat(asset-board): 상태값에 이전대상 노출

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 4: `RelocationView` 컴포넌트 (진행중/완료 이력)

**Files:**
- Create: `src/components/Relocation/RelocationView.tsx`

**Interfaces:**
- Consumes: `useAssetStore()` (`assets`, `updateAsset`) — `src/store/assetStore.ts`.
  `useProjectStore(s => s.project)` — `project.devices`, `project.racks`.
  `sortRelocationAssets`, `RelocationSortKey` — `src/lib/relocation.ts`(Task 2).
- Produces: `export function RelocationView()` — Task 6(`App.tsx`)이 그대로 렌더링한다.

- [ ] **Step 1: 컴포넌트 작성**

Create `src/components/Relocation/RelocationView.tsx`:

```tsx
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
    updateAsset(id, { status: '운영', relocationCompletedAt: new Date().toISOString().slice(0, 10) })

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
```

- [ ] **Step 2: 타입 체크로 확인**

Run: `npx tsc --noEmit -p .`
Expected: 에러 없음(아직 어디서도 import하지 않으므로 이 파일 자체의 타입 오류만 없으면 됨)

- [ ] **Step 3: Commit**

```bash
git add src/components/Relocation/RelocationView.tsx
git commit -m "feat(relocation): 이전 관리 화면(진행중/완료 이력) 추가

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 5: `App.tsx` 통합 (모드 탭 + 라우팅)

**Files:**
- Modify: `src/App.tsx:5-12` (import)
- Modify: `src/App.tsx:163-166` (`show*` 파생 변수)
- Modify: `src/App.tsx:286-290` (모드 탭 버튼)
- Modify: `src/App.tsx:293-301`(현재 코드 기준 — Task 3~4 커밋 이후 라인 번호는 달라질 수
  있으니 `panel-center` 안의 `{showCabling && <CablingView />}` 줄을 찾아 바로 뒤에 추가)

**Interfaces:**
- Consumes: `RelocationView` — `src/components/Relocation/RelocationView.tsx`(Task 4)

- [ ] **Step 1: import 추가**

`src/App.tsx`의 `import { CablingView } from '@/components/Cabling/CablingView'` 바로
아래 줄에 추가:

```ts
import { RelocationView } from '@/components/Relocation/RelocationView'
```

- [ ] **Step 2: `showRelocation` 파생 변수 추가**

`src/App.tsx`의 `const showCabling = mode === 'cabling'` 바로 아래 줄에 추가:

```ts
  const showRelocation = mode === 'relocation'
```

- [ ] **Step 3: 모드 탭 배열에 추가**

기존:

```tsx
          {(['2d', '3d', 'asset', 'cabling'] as AppMode[]).map(m => (
            <button key={m} className={`mode-btn${mode === m ? ' active' : ''}`} onClick={() => setMode(m)}>
              {m === '2d' ? '2D 설계' : m === '3d' ? '3D 뷰' : m === 'asset' ? '자산 보드' : '케이블링'}
            </button>
          ))}
```

다음으로 교체:

```tsx
          {(['2d', '3d', 'asset', 'cabling', 'relocation'] as AppMode[]).map(m => (
            <button key={m} className={`mode-btn${mode === m ? ' active' : ''}`} onClick={() => setMode(m)}>
              {m === '2d' ? '2D 설계' : m === '3d' ? '3D 뷰' : m === 'asset' ? '자산 보드' : m === 'cabling' ? '케이블링' : '이전 관리'}
            </button>
          ))}
```

- [ ] **Step 4: 렌더링 추가**

`{showCabling && <CablingView />}` 줄 바로 아래에 추가:

```tsx
            {showRelocation && <RelocationView />}
```

- [ ] **Step 5: 타입 체크 + 빌드로 확인**

Run: `npx tsc --noEmit -p . && npx vite build`
Expected: 에러 없음, 빌드 성공

- [ ] **Step 6: Commit**

```bash
git add src/App.tsx
git commit -m "feat(app): 케이블링 옆에 이전 관리 탭 추가

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 6: 3D 뷰 이전대상 배지

**Files:**
- Modify: `src/components/Editor3D/Scene3D.tsx` — 장비 박스를 그리는 `ir.forEach(d => {...})`
  루프 안(현재 749-785번째 줄 부근, `frameGroup.add(bMesh)` 직후)

**Interfaces:**
- Consumes: `project.assets`(이미 `Scene3D` 안에서 `project` 전체를 참조 가능), `d`
  (순회 중인 `Device`), `frameGroup`, `localY`, `bH`, `bD`, `hd` — 모두 기존 루프 안에서
  이미 계산돼 있는 값을 그대로 재사용.

- [ ] **Step 1: 장비 박스 렌더 직후에 배지 추가**

`src/components/Editor3D/Scene3D.tsx`에서 `frameGroup.add(bMesh)` 줄(장비 박스를
`ir.forEach` 루프 안에서 추가하는 곳) 바로 뒤에 추가:

```ts
        // 이전대상 배지 — 이 장비에 꽂힌 자산이 '이전대상'이면 박스 위에 라벨 스프라이트 표시
        const deviceAsset = project.assets.find(a => a.deviceId === d.id)
        if (deviceAsset?.status === '이전대상') {
          const badgeCanvas = document.createElement('canvas')
          badgeCanvas.width = 160; badgeCanvas.height = 40
          const bctx = badgeCanvas.getContext('2d')!
          bctx.fillStyle = 'rgba(245,158,11,0.95)'
          bctx.roundRect(2, 2, 156, 36, 8)
          bctx.fill()
          bctx.fillStyle = '#1f2937'
          bctx.font = 'bold 20px sans-serif'
          bctx.textAlign = 'center'
          bctx.textBaseline = 'middle'
          bctx.fillText('이전예정', 80, 21)
          const badgeTex = new THREE.CanvasTexture(badgeCanvas)
          const badgeMat = new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false })
          const badgeSprite = new THREE.Sprite(badgeMat)
          badgeSprite.scale.set(0.5, 0.125, 1)
          badgeSprite.position.set(0, localY + bH / 2 + 0.08, hd - bD / 2)
          badgeSprite.renderOrder = 999
          frameGroup.add(badgeSprite)
        }
```

주의: 이 블록은 `ir.forEach(d => {...})` 콜백 안, `bMesh`/`localY`/`bH`/`bD`/`hd`가 모두
같은 스코프에 있는 지점에 넣어야 한다(랙별 `racks.forEach` 루프 안, 장비별 `ir.forEach`
루프 안).

- [ ] **Step 2: 타입 체크로 확인**

Run: `npx tsc --noEmit -p .`
Expected: 에러 없음

- [ ] **Step 3: Commit**

```bash
git add src/components/Editor3D/Scene3D.tsx
git commit -m "feat(3d): 이전대상 장비에 배지 스프라이트 표시

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 7: 2D 뷰 이전대상 배지

**Files:**
- Modify: `src/components/Editor2D/Editor2D.tsx:74` (`assets` 추가 destructure)
- Modify: `src/components/Editor2D/Editor2D.tsx:310-322` (`racksR` 계산)
- Modify: `src/components/Editor2D/Editor2D.tsx:485-510` (랙 렌더링 JSX)

**Interfaces:**
- Consumes: `project.assets`, `racksR[].hasRelocation`(이 태스크에서 새로 만듦)

- [ ] **Step 1: `assets` destructure 추가**

`src/components/Editor2D/Editor2D.tsx:74`:

```ts
  const { floorCols, floorRows, walls, doors, columns, pdus, racks, devices, equips } = project
```

다음으로 교체:

```ts
  const { floorCols, floorRows, walls, doors, columns, pdus, racks, devices, equips, assets } = project
```

- [ ] **Step 2: `racksR`에 `hasRelocation` 추가**

`src/components/Editor2D/Editor2D.tsx:310-322`의 기존 코드:

```ts
  const racksR = racks.map(r => {
    const ir = devices.filter(d => d.rackId === r.id)
    const cap = calcCap(r, ir)
    const tW = r.tileW || 1, tD = r.tileD || 2
    const px = r.x * Z, py = r.y * Z, pw = tW * Z, ph = tD * Z
    const isSel = selType === 'rack' && selId === r.id
    const over = cap.uPct >= 100 || cap.weightPct >= 100 || cap.powerPct >= 100
    const resizeHandles = isSel ? [
      { x: px + pw - 6, y: py + ph / 2 - 6, w: 8, h: 12, cursor: 'ew-resize', axis: 'w' as const },
      { x: px + pw / 2 - 6, y: py + ph - 6, w: 12, h: 8, cursor: 'ns-resize', axis: 'd' as const },
    ] : []
    return { r, px, py, pw, ph, tW, tD, isSel, over, cap, ir: ir.length, resizeHandles }
  })
```

다음으로 교체:

```ts
  const racksR = racks.map(r => {
    const ir = devices.filter(d => d.rackId === r.id)
    const cap = calcCap(r, ir)
    const tW = r.tileW || 1, tD = r.tileD || 2
    const px = r.x * Z, py = r.y * Z, pw = tW * Z, ph = tD * Z
    const isSel = selType === 'rack' && selId === r.id
    const over = cap.uPct >= 100 || cap.weightPct >= 100 || cap.powerPct >= 100
    const hasRelocation = ir.some(d => assets.find(a => a.deviceId === d.id)?.status === '이전대상')
    const resizeHandles = isSel ? [
      { x: px + pw - 6, y: py + ph / 2 - 6, w: 8, h: 12, cursor: 'ew-resize', axis: 'w' as const },
      { x: px + pw / 2 - 6, y: py + ph - 6, w: 12, h: 8, cursor: 'ns-resize', axis: 'd' as const },
    ] : []
    return { r, px, py, pw, ph, tW, tD, isSel, over, cap, ir: ir.length, hasRelocation, resizeHandles }
  })
```

- [ ] **Step 3: 랙 렌더링에 배지 추가**

`src/components/Editor2D/Editor2D.tsx:485-510`의 기존 코드:

```tsx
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
                  fill={over ? 'rgba(220,38,38,.1)' : isSel ? 'rgba(37,99,235,.12)' : r.color ? `${r.color}1a` : 'rgba(37,99,235,.06)'}
                  stroke={isSel ? '#2563eb' : over ? '#dc2626' : (r.color ?? '#6b7280')}
                  strokeWidth={isSel ? 2 : 1}/>
                {/* 앞면 표시선 (전면 = 위쪽) */}
                <line x1={px + 2} y1={py + 3} x2={px + pw - 2} y2={py + 3} stroke={isSel ? '#2563eb' : (r.color ?? '#6b7280')} strokeWidth={2.5} strokeLinecap="round"/>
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
```

다음으로 교체(`hasRelocation` 구조분해 추가 + 배지 `<g>` 추가):

```tsx
          {racksR.map(({ r, px, py, pw, ph, isSel, over, ir, hasRelocation, resizeHandles }) => {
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
                  fill={over ? 'rgba(220,38,38,.1)' : isSel ? 'rgba(37,99,235,.12)' : r.color ? `${r.color}1a` : 'rgba(37,99,235,.06)'}
                  stroke={isSel ? '#2563eb' : over ? '#dc2626' : (r.color ?? '#6b7280')}
                  strokeWidth={isSel ? 2 : 1}/>
                {/* 앞면 표시선 (전면 = 위쪽) */}
                <line x1={px + 2} y1={py + 3} x2={px + pw - 2} y2={py + 3} stroke={isSel ? '#2563eb' : (r.color ?? '#6b7280')} strokeWidth={2.5} strokeLinecap="round"/>
                <text x={cx} y={cy + 5} fontSize={9} textAnchor="middle" fill="#1f2937" fontWeight="600" transform={`rotate(${-rot},${cx},${cy})`}>{r.name}</text>
                <text x={cx} y={cy + 16} fontSize={8} textAnchor="middle" fill="#6b7280" transform={`rotate(${-rot},${cx},${cy})`}>{r.u}U · {ir}장비</text>
                {hasRelocation && (
                  <g transform={`rotate(${-rot},${cx},${cy})`} style={{ pointerEvents: 'none' }}>
                    <circle cx={px + pw - 8} cy={py + 8} r={7} fill="#f59e0b" stroke="#fff" strokeWidth={1}/>
                    <text x={px + pw - 8} y={py + 11} fontSize={7} textAnchor="middle" fill="#fff" fontWeight="700">이전</text>
                  </g>
                )}
                {resizeHandles.map((h, i) => (
                  <rect key={i} x={h.x} y={h.y} width={h.w} height={h.h}
                    fill="#2563eb" stroke="#fff" strokeWidth={1.5} style={{ cursor: h.cursor }}
                    onMouseDown={e => { e.stopPropagation(); rackResizeDrag.current = { rackId: r.id, axis: h.axis, startX: e.clientX, startY: e.clientY, startW: r.tileW || 1, startD: r.tileD || 2 } }}/>
                ))}
              </g>
            )
          })}
```

- [ ] **Step 4: 타입 체크 + 빌드로 확인**

Run: `npx tsc --noEmit -p . && npx vite build`
Expected: 에러 없음, 빌드 성공

- [ ] **Step 5: Commit**

```bash
git add src/components/Editor2D/Editor2D.tsx
git commit -m "feat(2d): 이전대상 장비가 있는 랙에 배지 표시

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 8: 최종 통합 검증

**Files:** 없음(검증 전용 태스크)

- [ ] **Step 1: 전체 단위 테스트 실행**

Run: `npx vitest run`
Expected: 모든 테스트(PASS) — 기존 `cabling.test.ts`, `db.test.ts`,
Task 2의 `relocation.test.ts` 포함해 실패 없음

- [ ] **Step 2: 타입 체크**

Run: `npx tsc --noEmit -p .`
Expected: 에러 없음

- [ ] **Step 3: 프로덕션 빌드**

Run: `npx vite build`
Expected: 빌드 성공(경고는 기존에도 있던 청크 크기 경고 정도는 무방)

- [ ] **Step 4: 수동 동작 확인 체크리스트 (개발 서버로)**

Run: `npm run dev` 후 브라우저에서:
1. 자산 보드에서 임의 자산 상태를 "이전대상"으로 변경 → 상태 배지가 주황색으로 뜨는지 확인
2. 상단 탭에 "케이블링" 옆 "이전 관리" 탭 클릭 → 방금 지정한 자산이 "진행중" 탭에 뜨는지 확인
3. 우선순위/목적지/이전예정일 입력 후 다른 셀 클릭(blur) → 값이 유지되는지, "우선순위"/
   "이전예정일" 헤더 클릭 시 정렬 순서가 바뀌는지 확인
4. "이전완료" 클릭 → "진행중" 목록에서 사라지고 "완료 이력" 탭에 나타나는지, 자산 보드에서
   해당 자산 상태가 "운영"으로 바뀌었는지 확인
5. 3D 뷰에서 이전대상으로 표시한 장비 위에 "이전예정" 배지가 뜨는지 확인(완료 처리한
   장비는 배지가 사라져야 함)
6. 2D 뷰에서 그 장비가 속한 랙 우측 상단에 주황 "이전" 배지가 뜨는지 확인

- [ ] **Step 5: 최종 커밋(필요 시)**

검증 중 사소한 수정이 있었다면:

```bash
git add -A
git commit -m "fix(relocation): 통합 검증 중 발견한 사소한 수정

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```
