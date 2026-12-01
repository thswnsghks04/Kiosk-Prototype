// touch.js — 담당 3: 터치·제스처 입력
//
// 책임: 멀티터치/포인터 제스처, TalkBack 접근성 클릭, 테스트 키 입력을 EVT 명령으로 변환.
// 하지 않는 일: 주문 상태 변경, 화면 그리기, speechSynthesis 직접 호출.

import { EVT, emit, on } from "./events.js";
import { GestureEngine } from "./gesture-engine.js";

let currentMode = "NORMAL"; // 기본 시작: 일반 모드 (voice.js의 MODE_CHANGED 이벤트로 동기화)
let lastPointerUpTime = 0;

on(EVT.MODE_CHANGED, ({ mode }) => {
  if (mode === "READER" || mode === "NORMAL") {
    currentMode = mode;
    engine.resetStates(true);
  }
});

const kiosk = document.getElementById("kiosk");

function getActiveStep() {
  const active = document.querySelector(".screen.is-active");
  return active ? active.dataset.step : "start";
}

function resolveItemId(target, isReader) {
  const itemEl = target && target.closest ? target.closest("[data-id]") : null;
  if (itemEl) return itemEl.dataset.id;

  const step = getActiveStep();
  if (step === "start" || step === "confirm") {
    return "__screen__";
  }
  return isReader ? "__focused__" : null;
}

function isControlButton(target) {
  return Boolean(
    target &&
      target.closest &&
      (target.closest("[data-action='toggle-mode']") || target.closest("[data-action='back']"))
  );
}

const engine = new GestureEngine({
  isReaderMode: () => currentMode === "READER",
  onToggleMode: () => emit(EVT.TOGGLE_MODE, {}),
  onNavigate: (dir) => emit(EVT.NAVIGATE, { dir }),
  onPeek: (itemId) => emit(EVT.PEEK, { itemId }),
  onSelect: (itemId) => emit(EVT.SELECT, { itemId }),
  onBack: () => emit(EVT.BACK, {}),
  onStopSpeech: () => emit(EVT.STOP_SPEECH, {}),
});

// 모바일 브라우저(크롬/삼성인터넷/사파리)가 스와이프 중 스크롤이나
// 당겨서 새로고침으로 pointercancel을 발생시키는 것을 방지한다.
kiosk.addEventListener(
  "touchmove",
  (e) => {
    if (currentMode === "READER" || e.touches.length >= 2) {
      e.preventDefault();
    }
  },
  { passive: false }
);

kiosk.addEventListener(
  "pointerdown",
  (e) => {
    if (isControlButton(e.target)) return;
    const itemId = resolveItemId(e.target, currentMode === "READER");
    engine.handlePointerDown(e.pointerId, e.clientX, e.clientY, itemId);
  },
  { passive: true }
);

kiosk.addEventListener(
  "pointermove",
  (e) => {
    engine.handlePointerMove(e.pointerId, e.clientX, e.clientY);
  },
  { passive: true }
);

kiosk.addEventListener(
  "pointerup",
  (e) => {
    lastPointerUpTime = Date.now();
    if (isControlButton(e.target)) return;
    const itemId = resolveItemId(e.target, currentMode === "READER");
    engine.handlePointerUp(e.pointerId, e.clientX, e.clientY, itemId);
  },
  { passive: true }
);

kiosk.addEventListener(
  "pointercancel",
  (e) => {
    engine.handlePointerCancel(e.pointerId);
  },
  { passive: true }
);

// 안드로이드 TalkBack 활성화 상태에서 사용자가 항목을 두 번 탭하면
// pointerup 없이 접근성 합성 click(e.detail === 0 등)만 들어올 수 있으므로 보조 처리한다.
kiosk.addEventListener("click", (e) => {
  if (isControlButton(e.target)) return;

  const isAssistiveClick =
    e.detail === 0 || Date.now() - lastPointerUpTime > 150;
  if (!isAssistiveClick) return;

  const itemEl = e.target && e.target.closest ? e.target.closest("[data-id]") : null;
  if (itemEl) {
    emit(EVT.SELECT, { itemId: itemEl.dataset.id });
    return;
  }

  const step = getActiveStep();
  if (step === "start" || step === "confirm") {
    emit(EVT.SELECT, { itemId: "__screen__" });
  }
});

// PC / 노트북 테스트용 키보드 단축키
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;

  const key = e.key;
  if (key === "t" || key === "T") {
    emit(EVT.TOGGLE_MODE, {});
    return;
  }

  if (key === "s" || key === "S") {
    emit(EVT.STOP_SPEECH, {});
    return;
  }

  if (key === "ArrowRight") {
    e.preventDefault();
    emit(EVT.NAVIGATE, { dir: "next" });
    return;
  }

  if (key === "ArrowLeft") {
    e.preventDefault();
    emit(EVT.NAVIGATE, { dir: "prev" });
    return;
  }

  if (key === " " || key === "Spacebar") {
    e.preventDefault();
    if (currentMode === "READER") {
      emit(EVT.PEEK, { itemId: "__focused__" });
    }
    return;
  }

  if (key === "Enter") {
    e.preventDefault();
    emit(EVT.SELECT, { itemId: null });
    return;
  }

  if (key === "Backspace" || key === "Escape") {
    e.preventDefault();
    emit(EVT.BACK, {});
  }
});

// 테스트용: 콘솔에서 바로 명령 및 엔진 상태를 확인할 수 있습니다.
window.__touchDebug = { emit, EVT, engine, getMode: () => currentMode };
