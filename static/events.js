// 공통 이벤트 이름 상수. 모든 모듈은 이 상수만 사용하고,
// 문자열("cmd:select" 등)을 직접 타이핑하지 않습니다.
// 이름을 바꾸려면 docs/spec.md를 먼저 수정하세요.

export const EVT = {
  // touch.js -> screens.js / voice.js
  NAVIGATE: "cmd:navigate",       // { dir: "next" | "prev" }
  PEEK: "cmd:peek",               // { itemId }
  SELECT: "cmd:select",           // { itemId }
  BACK: "cmd:back",               // (payload 없음)
  TOGGLE_MODE: "cmd:toggle-mode", // (payload 없음) NORMAL <-> READER 모드 전환
  STOP_SPEECH: "cmd:stop-speech", // (payload 없음) 현재 음성 안내 즉시 중지

  // voice.js -> touch.js / UI
  MODE_CHANGED: "mode:changed",   // { mode: "READER" | "NORMAL" }

  // screens.js / voice.js -> voice.js
  SPEAK: "speak",                 // { text, interrupt }

  // voice.js -> screens.js / voice.js
  IDLE: "idle",                   // { seconds }
};

// --------------------------------------------------------------
// 아주 작은 이벤트 버스. 모듈 간 통신은 반드시 이걸 통해서만 합니다.
// (다른 모듈의 함수/변수를 직접 import해서 호출하지 않기)
// --------------------------------------------------------------

const listeners = {};

export function on(eventName, handler) {
  if (!listeners[eventName]) listeners[eventName] = [];
  listeners[eventName].push(handler);
}

export function emit(eventName, payload) {
  (listeners[eventName] || []).forEach((handler) => handler(payload));
}
