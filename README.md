# DataCenter Designer 3D (DCD3)

전산실/데이터센터 레이아웃을 2D로 설계하고 3D로 미리보는 웹 기반 도구입니다. React + Three.js로 만들어졌고, Electron으로 데스크톱 앱(Windows/Linux)으로도 패키징할 수 있습니다.

## 주요 기능

- **2D 에디터** — 벽, 문, 기둥, 랙, 분전반(PDU), 설비(소화설비·책상·벽걸이TV·케이블트레이 등)를 배치하고 색상·치수를 지정
- **3D 뷰어** — 배치한 레이아웃을 실시간 3D로 확인 (React Three Fiber)
- **랙 실장 관리** — 랙 내부 장비(디바이스) 배치, U수 계산
- **자산 라이브러리** — 장비 이미지/자산 등록 및 재사용
- **로컬 저장** — Dexie(IndexedDB) 기반으로 브라우저에 프로젝트 자동 저장

## 기술 스택

- React 18 + TypeScript + Vite
- Three.js / @react-three/fiber / @react-three/drei
- Zustand (상태 관리) + Immer
- Dexie (IndexedDB 래퍼)
- Electron (데스크톱 패키징)

## 시작하기

```bash
npm install
npm run dev          # 개발 서버 (http://localhost:5173)
```

Linux에서는 `start.sh`로 개발 서버를 바로 실행할 수 있습니다 (5173/5174 포트 정리 후 `npm run dev` 실행):

```bash
./start.sh
```

## 빌드

```bash
npm run build          # 웹 빌드 (dist/)
npm run electron:dev   # Electron 개발 실행
npm run electron:build # Electron 포터블 앱 패키징 (Linux, out/linux-unpacked)
```

## 프로젝트 구조

```
src/
├── components/
│   ├── Editor2D/      # 2D 레이아웃 에디터
│   ├── Editor3D/       # 3D 뷰어 (Scene3D)
│   ├── Properties/     # 선택 요소 속성 패널
│   ├── AssetBoard/     # 자산 라이브러리
│   ├── RackModal/      # 랙 실장 상세 모달
│   └── Layout/
├── store/               # Zustand 스토어 (project, asset)
├── db/                  # Dexie(IndexedDB) 스키마
├── types/                # 공용 타입 정의
└── lib/
electron/                # Electron 메인 프로세스 및 패키징 스크립트
```
