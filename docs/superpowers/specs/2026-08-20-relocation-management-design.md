# 이전 관리(Relocation Management) 설계

## 배경 / 목적

자산 상태 중 하나로 "이전대상"을 추가하고, 이전대상으로 표시된 자산의 목적지(새 전산실 또는
랙 위치)와 이전 예정일, 이전 우선순위(1차/2차…)를 기록·조회하는 전용 관리 페이지를 만든다.

현재 구조상 각 전산실은 별도 프로젝트(`FloorProject`) 파일이며, 자산 데이터는
`project.assets` 안에 들어 있다. 이번 기능은 프로젝트 간 자산을 실제로 옮기는 마이그레이션
엔진이 아니라, "이 자산은 어디로 언제 옮길 예정이다"라는 계획 정보만 남기는 순수 기록/조회
기능이다.

## 범위

- 자산 상태(`AssetStatus`)에 `'이전대상'` 값 추가.
- 자산에 이전 계획 메타데이터 3종 추가: 목적지(자유 텍스트), 이전 예정일, 우선순위(숫자).
- 케이블링 탭 옆에 "이전 관리" 탭을 신설하고, 이전대상 자산만 모아 보여주는 테이블 페이지를
  만든다. 정렬(우선순위/이전예정일 기준 오름차순·내림차순 토글) 기능을 포함한다.
- "이전완료" 처리는 수동으로 상태를 되돌리는 것뿐이며, 자동화(예: 날짜 경과 시 자동 완료)는
  이번 범위에 넣지 않는다.
- 실제 자산의 랙/프로젝트 이동(3D/2D 배치 변경)은 이번 범위에 포함하지 않는다 — 목적지는
  기록용 텍스트일 뿐이다.

## 데이터 모델 변경 (`src/types/index.ts`)

```ts
export type AssetStatus = '운영' | '점검' | '미사용' | '폐기' | '이전대상'

export interface Asset {
  // ...기존 필드 유지...
  /** 이전 목적지 — 새 전산실 이름 또는 랙 위치 등 자유 텍스트 */
  relocationTarget?: string
  /** 이전 예정일 (YYYY-MM-DD) */
  relocationDate?: string
  /** 이전 우선순위 — 1=1차, 2=2차… 작을수록 먼저. 미지정 시 정렬 시 맨 뒤로 */
  relocationPriority?: number
  /** 이전완료 처리 시각(YYYY-MM-DD) — 설정돼 있으면 완료 이력에 뜬다 */
  relocationCompletedAt?: string
}
```

네 필드 모두 optional이라 기존 저장된 프로젝트 파일과 하위 호환된다. 스키마 마이그레이션
불필요(Dexie 테이블 구조 변경 없음 — `Asset`은 `FloorProject.assets` 안에 직렬화되는
값이라 필드 추가만으로 충분).

## 상태값 노출 지점

기존에 상태를 편집/필터링하는 곳 두 곳에 `'이전대상'`을 추가한다. 새 UI를 만들지 않고
기존 드롭다운·필터 칩에 값만 추가하는 것으로 충분하다.

- `src/components/AssetBoard/AssetEditModal.tsx`: `STATUSES` 배열에 `'이전대상'` 추가
  → 상태 `<select>`에서 그대로 선택 가능.
- `src/components/AssetBoard/AssetBoard.tsx`: `STATUS_STYLE` 레코드와 상태 필터 칩
  배열(`['운영','점검','미사용','폐기']`)에 `'이전대상'` 추가.

## 진입점 (`src/App.tsx`)

- `AppMode`에 `'relocation'` 추가 (`src/types/index.ts`).
- 모드 탭 배열에 `'relocation'`을 `'cabling'` 다음 순서로 추가하고 레이블 `"이전 관리"`.
- `showRelocation = mode === 'relocation'` 파생 후, `panel-center` 안에
  `{showRelocation && <RelocationView />}` 렌더링 — 기존 `showCabling && <CablingView />`
  패턴과 동일.

## 신규 컴포넌트: `src/components/Relocation/RelocationView.tsx`

`AssetBoard.tsx`와 동일한 스토어 접근 패턴(`useAssetStore`, `useProjectStore`)을 쓰는
단일 파일 컴포넌트.

**데이터**
- `project.assets.filter(a => a.status === '이전대상')`.
- 각 행에 현재 위치를 붙인다: `asset.deviceId` → `project.devices`에서 device 조회 →
  `device.rackId` → `project.racks`에서 rack 조회. `AssetBoard`의 `rows` useMemo와 동일한
  조회 방식을 재사용한다.

**정렬 상태**
- 로컬 state `sortKey: 'priority' | 'date' | null`, `sortDir: 'asc' | 'desc'`.
- 기본값은 `sortKey: 'priority'`, `sortDir: 'asc'`.
- 우선순위 정렬: `relocationPriority`가 없는 항목은 항상 맨 뒤(오름차순/내림차순 무관하게
  끝에 고정) — `Number.MAX_SAFE_INTEGER`로 치환해 비교.
- 이전예정일 정렬: `relocationDate`가 없는 항목도 동일하게 맨 뒤 고정(문자열이 없으면
  `'9999-99-99'` 취급).
- 테이블 헤더의 "우선순위" / "이전예정일" 열 클릭 시 해당 키로 정렬하며, 같은 키를 다시
  클릭하면 방향(asc/desc)을 토글한다.

**테이블 컬럼**
1. 번호 (표시용 순번, 정렬된 순서 기준)
2. 자산번호 / 모델·제조사
3. 현재 위치 (랙명 + U 범위, 랙 없으면 "-")
4. 우선순위 — `<input type="number" min="1">`, blur 시 저장. 정렬 헤더 겸용.
5. 목적지 — `<input type="text">` (새 전산실/랙 위치), blur 시 저장.
6. 이전예정일 — `<input type="date">`, change 시 저장. 정렬 헤더 겸용.
7. 액션 — "이전완료" 버튼.

**저장**
- 각 인라인 입력은 blur(텍스트/숫자) 또는 change(date) 시
  `updateAsset(asset.id, { relocationPriority | relocationTarget | relocationDate: value })`
  호출. `updateAsset`은 `isDirty`만 세우고 자동저장하지 않는 기존 패턴을 그대로 따른다
  (사용자가 Ctrl+S로 저장).
- "이전완료" 버튼: `updateAsset(asset.id, { status: '운영', relocationCompletedAt: <오늘 날짜 YYYY-MM-DD> })`.
  `relocationTarget` / `relocationDate` / `relocationPriority` 값은 지우지 않고 이력으로
  남긴다(자동화 없음, 수동 처리 원칙에 따름).

**빈 상태**
- 이전대상 자산이 없으면 "이전 대상으로 지정된 자산이 없습니다. 자산 보드에서 상태를
  '이전대상'으로 변경하세요." 같은 안내 문구만 표시.

## 이전 이력 조회 (탭)

`RelocationView` 상단에 탭 두 개: **"진행중"**(기본 선택) / **"완료 이력"**.

- 진행중 탭: 위에서 정의한 테이블 그대로 (`status === '이전대상'` 필터, 우선순위/이전예정일
  정렬 가능, 인라인 편집, 이전완료 버튼).
- 완료 이력 탭: `relocationCompletedAt`이 설정된 자산을 모두 모아 보여준다(현재 상태와
  무관 — 이전완료 이후 다시 다른 상태로 바뀌어도 이력에는 남는다). 컬럼: 번호 / 자산번호·
  모델 / 목적지 / 이전예정일 / 완료일. 읽기 전용(편집 입력 없음, 되돌리기 버튼 없음 —
  실수로 완료 처리했다면 자산 보드에서 상태를 직접 되돌리는 기존 흐름을 쓴다). 정렬은
  완료일 내림차순(최근 완료가 위) 고정 — 헤더 클릭 정렬 UI는 진행중 탭에만 둔다.
- 이력이 없으면 "완료된 이전 이력이 없습니다." 안내 문구만 표시.

## 3D/2D 뷰 이전대상 배지

도면만 보고도 이전 예정 장비를 알아볼 수 있도록 표시를 추가한다. 자산 판정 기준은 항상
`asset.status === '이전대상'`(진행중인 것만 — 완료된 이력은 배지를 띄우지 않는다).

- **3D 뷰(`Scene3D.tsx`)**: 장비 단위로 표시 가능하므로, 이전대상 자산이 꽂힌 장비 박스
  위에 작은 캔버스 텍스처 스프라이트("이전예정" 배지, 주황색 배경)를 얹는다. 기존 랙 이름
  라벨 스프라이트(`CanvasTexture` + `THREE.Sprite`)와 같은 패턴을 재사용하고, 랙의
  `frameGroup` 자식으로 붙여 랙 회전을 그대로 따라가게 한다.
- **2D 뷰(`Editor2D.tsx`)**: 개별 장비가 아니라 랙 사각형 단위로만 그려지므로, 랙 안에
  이전대상 장비가 하나라도 있으면 랙 사각형 우측 상단에 작은 원 배지(주황색, "이전")를
  얹는다. 기존 용량 초과 표시(`over`)와 같은 파생값 계산 패턴(`racksR` useMemo 안에서
  `assets`를 참조해 `hasRelocation` 불리언 추가)을 따른다.

## 에러 처리

- 숫자 입력(우선순위)에 음수/0 등 잘못된 값이 들어와도 크래시 없이 그대로 저장(다른
  숫자 필드들과 동일한 관대한 처리 — 이 앱 전반에 입력값 검증이 강하지 않은 기존 관례를
  따른다). 별도 유효성 검사 로직을 새로 추가하지 않는다.
- `updateAsset`이 `{ ok: false }`를 반환하는 경우는 포트 개수 변경 시나리오뿐이라 이 화면의
  patch들(`relocationTarget`/`relocationDate`/`relocationPriority`/`status`)에는 해당하지
  않는다 — 반환값 무시.

## 테스트

- 이 저장소는 `cabling.test.ts` 같은 순수 로직 단위 테스트만 있고 컴포넌트 테스트 인프라는
  없다. `RelocationView`는 UI 컴포넌트이므로 자동화 테스트는 추가하지 않고, 구현 후 수동으로
  `npm run build` + 브라우저 동작 확인(상태 변경 → 이전 관리 탭 노출 → 정렬 → 이전완료)으로
  검증한다.
