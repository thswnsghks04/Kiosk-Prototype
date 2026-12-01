# VOICE KIOSK 프로토타입 — 팀 공통 명세

> 이 문서는 모든 팀원이 함께 지켜야 하는 "약속"입니다.
> 이벤트 이름이나 JSON 필드를 바꾸고 싶으면, 이 문서부터 PR로 수정하고
> 영향받는 담당자 확인 후 병합하세요.

## 1. 역할 (방식 A)

| 번호 | 역할 | 책임 | 주요 파일 |
|---|---|---|---|
| 1 | 서버·데이터 | Flask API, 메뉴/옵션/품절 JSON, 주문 기록, 검증 | `app.py`, `data/menu.json` |
| 2 | 화면·상태 관리 | 5단계 화면, 상태(장바구니/총액/현재단계) 관리, AI UI 통합 | `static/index.html`, `static/screens.js`, `static/ui.css` |
| 3 | 터치 입력 | 스와이프/터치 판별, 명령(cmd) 이벤트 발행 | `static/touch.js` |
| 4 | 음성·안내 | TTS 재생, 낭독 큐, 무입력 타이머, 재안내 | `static/voice.js` |

## 2. 데이터 흐름 (한 방향)

```
touch.js --cmd:*--> screens.js --speak--> voice.js --idle--> screens.js
                        ↕ fetch
                      app.py
```

- 상태(state)는 **screens.js만 수정**합니다. 다른 모듈은 상태를 직접 건드리지 않고
  이벤트로만 요청합니다.
- `touch.js`는 상태를 모르고, "무엇을 했는지"만 명령으로 알립니다.
- `voice.js`는 화면을 모르고, "무엇을 말할지"만 받아서 읽습니다.

## 3. 이벤트 이름 (이름 규칙: 영어 소문자, `대상:동작`)

이벤트 이름 상수는 `static/events.js` 한 곳에 모아 두고, 모든 모듈이 반드시
`EVT.XXX` 상수로만 사용합니다. 문자열을 직접 타이핑하지 않습니다.

### 3-1. touch.js → screens.js / voice.js

| 이벤트 | 필드 | 타입 | 의미 |
|---|---|---|---|
| `cmd:navigate` | `dir` | `"next"` \| `"prev"` | 스와이프로 항목 이동 (오른쪽: `next`, 왼쪽: `prev`) |
| `cmd:peek` | `itemId` | string \| null | 한 번 터치 (낭독만, 선택 아님 — `DOUBLE_TAP_MS` 대기 후 발행) |
| `cmd:select` | `itemId` | string \| null | 선택 확정 (`READER`: 두 번 터치 시 현재 포커스 선택 / `NORMAL`: 한 번 터치) |
| `cmd:back` | (없음) | - | 이전 단계로 복귀 (아래로 스와이프) |
| `cmd:toggle-mode` | (없음) | - | `NORMAL` ↔ `READER` 모드 전환 (두 손가락 더블 탭 + 0.65초 홀드) |
| `cmd:stop-speech` | (없음) | - | 현재 재생 중인 음성 안내 즉시 중지 (두 손가락 한 번 탭) |

### 3-2. screens.js / voice.js → voice.js

| 이벤트 | 필드 | 타입 | 의미 |
|---|---|---|---|
| `speak` | `text` | string | 읽을 문장 |
| `speak` | `interrupt` | boolean | true면 현재 낭독을 끊고 바로 읽기 |

### 3-3. voice.js → screens.js / touch.js

| 이벤트 | 필드 | 타입 | 의미 |
|---|---|---|---|
| `idle` | `seconds` | number | 무입력 경과 시간(초) — 8초/16초 단계적 재안내 트리거 |
| `mode:changed` | `mode` | `"READER"` \| `"NORMAL"` | 현재 접근성 모드 변경 알림 (기본 시작 모드: `"NORMAL"`) |

## 4. 상태(state) 구조 — screens.js가 소유

```js
const state = {
  step: "start",       // "start" | "menu" | "option" | "confirm" | "done"
  focusIndex: 0,        // 현재 단계에서 포커스된 항목 인덱스
  cart: [],             // [{ menuId, name, price, options: [{id,name,price}], qty }]
  totalPrice: 0,
  orderNo: null,
};
```

## 5. 서버 API

### `GET /api/menu`
응답: `data/menu.json`의 `menus` 배열 그대로.

```json
{
  "menus": [
    {
      "id": "m1",
      "name": "돈까스",
      "price": 6500,
      "soldOut": false,
      "options": [
        { "id": "o1", "type": "set", "name": "세트 변경", "price": 1500, "soldOut": false }
      ]
    }
  ]
}
```

### `POST /api/order`
요청:

```json
{
  "cart": [
    { "menuId": "m1", "options": ["o1"], "qty": 1 }
  ],
  "totalPrice": 8000
}
```

성공 응답:

```json
{ "orderNo": 17 }
```

에러 응답 (품절이거나 금액 불일치 시):

```json
{ "error": "soldOut", "itemId": "m1" }
```

| error 코드 | 의미 |
|---|---|
| `soldOut` | 품절 메뉴/옵션이 주문에 포함됨 |
| `totalMismatch` | 프론트 계산 총액과 서버 계산 총액이 다름 |
| `invalidRequest` | 필드 누락 등 형식 오류 |

## 6. 이름 규칙 요약

- 이벤트 이름: 영어 소문자, `대상:동작` (예: `cmd:select`)
- JSON 필드: `camelCase`, 한글/공백 금지 (예: `soldOut`, `totalPrice`)
- 금액: 정수(원), 문자열 금지 (`6500`, `"6,500원"` 아님)
- ID: 항상 문자열 (`"m1"`)
- 시간/단위가 있는 필드는 이름에 단위 표기 (`idleSeconds`, `delayMs`)

## 7. 범위 (프로토타입에서 제외)

- 결제 연동
- 이어폰 출력 감지 (상용화 확장 아이디어로만 PPT에 기재)
- 다중 사용자/동시 주문

## 8. 통합 확인 일정

- 2~3일에 한 번, 모든 브랜치를 `main`에 합쳐서
  "시작 → 메뉴 → 옵션 → 확인 → 완료" 전체 흐름이 한 번이라도 동작하는지 확인
- 최소 동작본(MVP)을 먼저 완성한 뒤, 품절 처리·자동 재안내 등을 추가
