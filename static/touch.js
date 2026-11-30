// touch.js — 담당 3: 터치 입력 (초안)
//
// 책임: 스와이프/터치를 cmd 이벤트로 변환.
// 하지 않는 일: 상태 변경, 화면 그리기, speechSynthesis 호출.
//
// 이 파일은 담당 2가 전체 흐름을 테스트할 수 있도록 만든 "동작하는 초안"입니다.
// 담당 3이 아래 TODO를 중심으로 다듬어 주세요.
//
// [2번 담당 메모] 프로토타입을 PC 웹(터치스크린 없는 모니터)에서도 실행해야 해서,
// touchstart/touchend 대신 Pointer Events(pointerdown/pointerup)로 바꿨습니다.
// Pointer Events는 마우스·터치·펜 입력을 같은 이벤트로 통일해서 받기 때문에,
// 아래 로직은 그대로 두고 이벤트 이름만 바꿔도 PC에서는 마우스 클릭이,
// 터치스크린에서는 손가락 터치가 똑같이 동작합니다. 판정 로직(두 번 클릭/탭,
// 스와이프 임계값 등)은 전혀 건드리지 않았으니, 다듬으실 때 이 부분은
// 신경 쓰지 않으셔도 됩니다.
//
// 규칙(초안):
//   - 같은 항목을 빠르게 두 번 클릭/터치 -> select
//   - 항목을 한 번 클릭/터치 -> peek (일정 시간 뒤, 두 번째 입력이 없으면)
//   - 가로 드래그/스와이프 -> navigate (왼쪽: next, 오른쪽: prev)
//   - 아래쪽 드래그/스와이프 -> back
//   - 시작 화면에서는 아무 곳이나 클릭/터치 -> select

import { EVT, emit } from "./events.js";

const DOUBLE_TAP_MS = 300; // TODO: 담당 3 - 실기기에서 적절한 값으로 조정
const SWIPE_THRESHOLD_PX = 50;

let lastTap = { itemId: null, time: 0 };
let pointerStart = null;

const kiosk = document.getElementById("kiosk");

kiosk.addEventListener("pointerdown", (e) => {
  pointerStart = { x: e.clientX, y: e.clientY, time: Date.now() };
}, { passive: true });

kiosk.addEventListener("pointerup", (e) => {
  if (!pointerStart) return;
  const dx = e.clientX - pointerStart.x;
  const dy = e.clientY - pointerStart.y;

  // 스와이프/드래그 판정 (이동 거리가 충분히 크면 탭/클릭이 아니라 스와이프로 처리)
  if (Math.abs(dx) > SWIPE_THRESHOLD_PX || Math.abs(dy) > SWIPE_THRESHOLD_PX) {
    if (Math.abs(dx) > Math.abs(dy)) {
      emit(EVT.NAVIGATE, { dir: dx < 0 ? "next" : "prev" });
    } else if (dy > 0) {
      emit(EVT.BACK, {});
    }
    pointerStart = null;
    return;
  }

  // 탭/클릭 판정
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

  pointerStart = null;
}, { passive: true });

// 테스트용: 콘솔에서 바로 명령을 쏴볼 수 있습니다.
// 예: window.__touchDebug.emit(EVT.SELECT, { itemId: "m1" })
window.__touchDebug = { emit, EVT };
