# TODOS

## QA

### Escape 키로 모달이 안 닫힘

**What:** 자산 수정 모달 등에서 `Escape` 키 입력이 무시됨(X 버튼 클릭은 정상).

**Why:** 다른 웹 모달 관례(Escape로 닫기)와 어긋나 사소하지만 반복적인 마찰이 있음.

**Context:** `/qa` 실행(2026-08-19, `.gstack/qa-reports/qa-report-localhost-2026-08-19.md` ISSUE-002)에서 발견. Standard 티어라 이번엔 수정하지 않고 defer.

**Effort:** S
**Priority:** P3
**Depends on:** 없음

## Cabling

### 패치패널 중간 홉 모델링

**What:** Connection이 장치-대-장치 직접 연결뿐 아니라 패치패널을 중간 홉으로 거치는 경로도 표현할 수 있게 확장.

**Why:** 실제 데이터센터 배선은 대부분 패치패널을 거칩니다(서버→패치패널→코어스위치). 장치-대-장치 직접 연결만 지원하면 케이블 시트가 실제 설치 현장과 어긋나 시공 문서로 쓰기 어렵습니다.

**Context:** `/plan-ceo-review`(케이블링 기능 계획, 2026-08-10)에서 나온 아이디어. Connection 모델에 `hop` 개념을 추가하는 구조 변경이 필요 — portA→portB 단일 링크가 아니라 portA→(패치패널 포트)→portB의 다중 세그먼트로 확장. 케이블 시트 export도 세그먼트별로 나눠 찍어야 함. 1차 케이블링 기능(장치-대-장치, `connections: Connection[]`, Port/CableType 모델)이 먼저 안정화된 뒤 착수.

**Effort:** L (human: ~3-4일 / CC: ~2시간)
**Priority:** P2
**Depends on:** 1차 케이블링 기능(포트 모델, Connection 레지스트리) 완료

### 랙별 케이블 요약 인쇄용 출력

**What:** CSV 케이블 시트와 별개로, 랙 단위로 묶은 케이블 요약을 인쇄/PDF용 레이아웃으로 출력.

**Why:** 설치업체에 CSV를 그대로 넘기기보다, 랙 앞에서 바로 확인할 수 있는 인쇄물이 현장에서 더 실용적입니다.

**Context:** `/plan-ceo-review`(케이블링 기능 계획, 2026-08-10)에서 나온 아이디어. 핵심 CSV 케이블 시트가 먼저 검증된 뒤, 같은 데이터를 랙별로 그룹핑해 인쇄용 레이아웃(HTML→PDF 등)으로 뽑는 기능. 기존 `make-pdf` 스킬 패턴을 참고할 수 있음.

**Effort:** M (human: ~1-2일 / CC: ~30분)
**Priority:** P2
**Depends on:** 케이블 시트 CSV export 완료

### PDU 포트 기반 전원 회로 추적

**What:** PDU 포트를 통한 전원 케이블 연결을 추적해 회로별 부하를 계산하는 서브시스템.

**Why:** 데이터 케이블링과 전원 케이블링은 케이블 타입도, 용량 개념(회로 정격 A/W)도 완전히 다릅니다. 지금 만드는 Connection/Port 모델을 그대로 재사용할 수 있는 부분(PDU도 이미 `ports` 필드가 있음)과, 별도로 설계해야 할 부분(회로 용량, 이중화 전원 계통)이 섞여 있어 규모가 더 큽니다.

**Context:** `/plan-ceo-review`(케이블링 기능 계획, 2026-08-10)에서 나온 아이디어. 1차 케이블링 기능이 정착된 뒤 별도 계획(`/plan-ceo-review` 재실행 권장)으로 다루는 게 맞음 — 이번 범위에 억지로 끼워 넣으면 두 도메인이 뒤섞여 데이터 모델이 지저분해짐.

**Effort:** XL (human: ~1주 / CC: ~4시간)
**Priority:** P3
**Depends on:** 없음 (독립 서브시스템, 1차 케이블링 완료 후 재검토)
