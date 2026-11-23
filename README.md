# VOICE KIOSK 프로토타입

시각장애인을 위한 음성 안내 키오스크 프로토타입 (창의 문제 해결 과제)

## 실행 방법

```bash
pip install -r requirements.txt
python app.py
```

브라우저에서 `http://localhost:5000` 접속.

같은 와이파이의 스마트폰에서 테스트하려면 PC의 IP 주소로 접속하세요
(예: `http://192.168.0.5:5000`). PC 방화벽에서 5000번 포트를 허용해야 할 수 있습니다.

## 폴더 구조

```
kiosk/
├─ app.py              # 서버 (담당 1: 서버·데이터)
├─ requirements.txt
├─ data/
│  └─ menu.json        # 메뉴·옵션·품절 데이터 (담당 1)
├─ static/
│  ├─ index.html        # 화면 뼈대 (담당 2: 화면·상태 관리)
│  ├─ ui.css             # 스타일 (담당 2, AI 생성 UI 반영)
│  ├─ events.js          # 공통 이벤트 이름 상수 (모두 사용)
│  ├─ screens.js         # 상태 관리 + 화면 전환 (담당 2)
│  ├─ touch.js           # 터치/스와이프 입력 (담당 3)
│  └─ voice.js           # 음성 안내 (담당 4)
├─ docs/
│  └─ spec.md            # 팀 공통 명세 (이벤트, API, 역할)
└─ README.md
```

## 담당별 작업 파일

| 담당 | 역할 | 주로 건드리는 파일 |
|---|---|---|
| 1 | 서버·데이터 | `app.py`, `data/menu.json` |
| 2 | 화면·상태 관리 | `static/index.html`, `static/screens.js`, `static/ui.css` |
| 3 | 터치 입력 | `static/touch.js` |
| 4 | 음성·안내 | `static/voice.js` |

자세한 이벤트/필드 규칙은 `docs/spec.md`를 참고하세요.

## Git 사용 규칙

- `main` 브랜치는 항상 실행 가능한 상태로 유지
- 각자 `feat/서버`, `feat/화면`, `feat/터치`, `feat/음성` 같은 브랜치에서 작업 후 PR로 병합
- `static/index.html`은 담당 2만 직접 수정 (다른 담당자는 요청)
- 이벤트 이름·JSON 필드를 바꾸고 싶으면 `docs/spec.md`를 먼저 수정하는 PR을 올리고, 관련 담당자 확인 후 병합
