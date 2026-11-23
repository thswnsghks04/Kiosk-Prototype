// touch.js — 담당 3: 터치 입력 (초안)
//
// 책임: 스와이프/터치를 cmd 이벤트로 변환.
// 하지 않는 일: 상태 변경, 화면 그리기, speechSynthesis 호출.
//
// 이 파일은 담당 2가 전체 흐름을 테스트할 수 있도록 만든 "동작하는 초안"입니다.
// 담당 3이 아래 TODO를 중심으로 다듬어 주세요.
//
// 규칙(초안):
//   - 같은 항목을 빠르게 두 번 터치 -> select
//   - 항목을 한 번 터치 -> peek (일정 시간 뒤, 두 번째 터치가 없으면)
//   - 가로 스와이프 -> navigate (왼쪽: next, 오른쪽: prev)
//   - 아래쪽 스와이프 -> back
//   - 시작 화면에서는 아무 곳이나 터치 -> select

import { EVT, emit } from "./events.js";

const DOUBLE_TAP_MS = 300; // TODO: 담당 3 - 실기기에서 적절한 값으로 조정
const SWIPE_THRESHOLD_PX = 50;

let lastTap = { itemId: null, time: 0 };
let touchStart = null;

const kiosk = document.getElementById("kiosk");

kiosk.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  touchStart = { x: t.clientX, y: t.clientY, time: Date.now() };
}, { passive: true });

kiosk.addEventListener("touchend", (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  const elapsed = Date.now() - touchStart.time;

  // 스와이프 판정 (이동 거리가 충분히 크면 탭이 아니라 스와이프로 처리)
  if (Math.abs(dx) > SWIPE_THRESHOLD_PX || Math.abs(dy) > SWIPE_THRESHOLD_PX) {
    if (Math.abs(dx) > Math.abs(dy)) {
      emit(EVT.NAVIGATE, { dir: dx < 0 ? "next" : "prev" });
    } else if (dy > 0) {
      emit(EVT.BACK, {});
    }
    touchStart = null;
    return;
  }

  // 탭 판정
  const target = e.target.closest("[data-id]");
  const itemId = target ? target.dataset.id : "__start__";

  const isDoubleTap =
    lastTap.itemId === itemId && Date.now() - lastTap.time < DOUBLE_TAP_MS;

  if (isDoubleTap) {
    emit(EVT.SELECT, { itemId });
    lastTap = { itemId: null, time: 0 };
  } else {
    // TODO: 담당 3 - 여기서 바로 peek를 emit하면 두 번째 탭과 낭독이 겹칠 수 있습니다.
    //       setTimeout으로 DOUBLE_TAP_MS만큼 기다렸다가, 그 사이 두 번째 탭이
    //       없었을 때만 peek를 보내는 방식으로 다듬어 주세요 (screens.js의
    //       announceItem이 중복 호출되지 않도록).
    emit(EVT.PEEK, { itemId });
    lastTap = { itemId, time: Date.now() };
  }

  touchStart = null;
}, { passive: true });

// 테스트용: 콘솔에서 바로 명령을 쏴볼 수 있습니다.
// 예: window.__touchDebug.emit(EVT.SELECT, { itemId: "m1" })
window.__touchDebug = { emit, EVT };
