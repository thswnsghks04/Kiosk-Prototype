// voice.js — 담당 4: 음성·안내 (초안)
//
// 책임: speak 이벤트를 받아 TTS로 읽기, 무입력 타이머 관리.
// 하지 않는 일: 상태 변경, 화면 그리기.
//
// 이 파일은 담당 2가 전체 흐름을 테스트할 수 있도록 만든 "동작하는 초안"입니다.
// 담당 4가 아래 TODO를 중심으로 다듬어 주세요 (멘트 다듬기, 큐 정책 등).

import { EVT, on, emit } from "./events.js";

const synth = window.speechSynthesis;

let idleTimer = null;
let idleSeconds = 0;

function speakNow(text) {
  if (!synth) {
    console.warn("[voice] 이 브라우저는 speechSynthesis를 지원하지 않습니다.");
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "ko-KR";
  synth.speak(utter);
}

on(EVT.SPEAK, ({ text, interrupt }) => {
  if (!text) return;
  if (interrupt && synth) synth.cancel(); // 겹쳐 읽기 방지: 항상 이 함수를 통해서만 호출
  speakNow(text);
  resetIdleTimer();
});

// ------------------------------------------------------------------
// 무입력 타이머: 사용자의 모든 cmd 이벤트가 오면 리셋
// 1초마다 idleSeconds를 올리고, idle 이벤트로 screens.js에 알림
// TODO: 담당 4 - "단계적으로 더 자세해지는 재안내" 정책을
//       screens.js와 상의해서 임계값(8초/15초 등)을 다듬어 주세요.
// ------------------------------------------------------------------

function resetIdleTimer() {
  idleSeconds = 0;
}

[EVT.NAVIGATE, EVT.PEEK, EVT.SELECT, EVT.BACK].forEach((eventName) => {
  on(eventName, resetIdleTimer);
});

function tick() {
  idleSeconds += 1;
  emit(EVT.IDLE, { seconds: idleSeconds });
}

idleTimer = setInterval(tick, 1000);

// 테스트용: 콘솔에서 바로 호출해볼 수 있습니다.
// 예: window.__voiceDebug.emit(EVT.SPEAK, { text: "테스트", interrupt: true })
window.__voiceDebug = { emit, EVT };
