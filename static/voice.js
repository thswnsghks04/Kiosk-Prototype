// voice.js — 담당 4: 앱 자체 스크린리더 & 음성·안내
//
// 책임:
//   - Web Speech API(speechSynthesis) 기반 한국어 TTS 및 즉시 끊고 읽기(interrupt)
//   - NORMAL <-> READER 모드 상태 관리 및 모드 배지 UI 표시
//   - screens.js의 DOM 상태 변화(단계 전환, 포커스 이동, 결제 상태/오류)를 감지해 자동 낭독
//   - PEEK(다시 읽기), 품절 항목 선택 시 안내, STOP_SPEECH(음성 중지), 무입력 단계적 재안내(8초/16초)
// 하지 않는 일: 주문 상태(state) 수정, 메뉴 렌더링.

import { EVT, on, emit } from "./events.js";

const synth = typeof window !== "undefined" ? window.speechSynthesis : null;

let currentMode = "NORMAL"; // 기본 시작: 일반 모드 (두 손가락 더블 탭+홀드 또는 T 키로 스크린리더 모드 전환)
let idleSeconds = 0;
let preferredKoVoice = null;
let speechUnlocked = false;
const speechHistory = [];

// 모바일 브라우저는 첫 사용자 제스처 이전 speechSynthesis 호출을 막으므로 잠금 해제한다.
function unlockSpeechOnce() {
  if (speechUnlocked || !synth || typeof SpeechSynthesisUtterance === "undefined") return;
  speechUnlocked = true;
  try {
    const empty = new SpeechSynthesisUtterance("");
    empty.lang = "ko-KR";
    empty.volume = 0;
    synth.speak(empty);
  } catch (_) {
    // 일부 기기 예외 무시
  }
}

window.addEventListener("pointerdown", unlockSpeechOnce, { once: true, passive: true });
window.addEventListener("touchstart", unlockSpeechOnce, { once: true, passive: true });
window.addEventListener("keydown", unlockSpeechOnce, { once: true });

// ------------------------------------------------------------------
// 한국어 TTS 보이스 탐색 및 발화 제어
// ------------------------------------------------------------------

function refreshKoreanVoice() {
  if (!synth || typeof synth.getVoices !== "function") return;
  const voices = synth.getVoices();
  preferredKoVoice =
    voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ko")) || null;
}

if (synth) {
  refreshKoreanVoice();
  if ("onvoiceschanged" in synth) {
    synth.addEventListener("voiceschanged", refreshKoreanVoice);
  }
}

// 숨김 ARIA Live 영역 (향후 실제 안드로이드 TalkBack 호환성 확보)
function ensureLiveRegion() {
  let el = document.getElementById("sr-live-region");
  if (!el) {
    el = document.createElement("div");
    el.id = "sr-live-region";
    el.className = "sr-only";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.setAttribute("aria-atomic", "true");
    document.body.appendChild(el);
  }
  return el;
}

function stopSpeechNow() {
  if (synth) {
    try {
      synth.cancel();
    } catch (_) {
      // 일부 브라우저 예외 무시
    }
  }
}

function speakText(text, interrupt = true) {
  const cleaned = (text || "").trim();
  if (!cleaned) return;

  speechHistory.push({ text: cleaned, interrupt, time: Date.now() });
  if (speechHistory.length > 50) speechHistory.shift();

  const live = ensureLiveRegion();
  live.textContent = "";
  queueMicrotask(() => {
    live.textContent = cleaned;
  });

  if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
    console.info("[voice]", cleaned);
    return;
  }

  if (interrupt) {
    stopSpeechNow();
  }

  const utter = new SpeechSynthesisUtterance(cleaned);
  utter.lang = "ko-KR";
  utter.rate = 1.05;
  if (preferredKoVoice) {
    utter.voice = preferredKoVoice;
  }
  synth.speak(utter);
}

// ------------------------------------------------------------------
// 모드 표시 배지 (우상단 고정: 현재 모드 확인 + 클릭 전환 지원)
// ------------------------------------------------------------------

function ensureModeBadge() {
  let btn = document.getElementById("mode-badge");
  if (!btn) {
    const kiosk = document.getElementById("kiosk") || document.body;
    btn = document.createElement("button");
    btn.id = "mode-badge";
    btn.type = "button";
    btn.className = "mode-badge";
    btn.dataset.action = "toggle-mode";
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
    btn.addEventListener("pointerup", (e) => e.stopPropagation());
    btn.addEventListener("click", (e) => {
      if (e.detail > 1) return;
      emit(EVT.TOGGLE_MODE, {});
    });
    kiosk.appendChild(btn);
  }
  return btn;
}

function updateModeBadge() {
  const btn = ensureModeBadge();
  const isReader = currentMode === "READER";
  btn.classList.toggle("is-reader", isReader);
  btn.textContent = isReader ? "음성 안내 모드" : "일반 모드";
  btn.setAttribute(
    "aria-label",
    isReader
      ? "현재 음성 안내 모드입니다. 누르면 일반 모드로 전환합니다."
      : "현재 일반 모드입니다. 누르면 음성 안내 모드로 전환합니다."
  );
  document.body.dataset.kioskMode = currentMode;
}

// ------------------------------------------------------------------
// 현재 화면 / 포커스 DOM 읽기 헬퍼
// ------------------------------------------------------------------

function getActiveScreen() {
  return document.querySelector(".screen.is-active");
}

function getActiveStep() {
  const screen = getActiveScreen();
  return screen ? screen.dataset.step : "start";
}

function getFocusedItemEl() {
  const screen = getActiveScreen();
  if (!screen) return null;
  return screen.querySelector(".item-list li.is-focused");
}

function formatItemSpeech(el, step) {
  if (!el) return "";
  const name = (el.dataset.name || el.textContent || "").trim();
  const price = Number(el.dataset.price || 0);
  const soldOut = el.dataset.soldout === "true";

  const list = el.parentElement ? Array.from(el.parentElement.children) : [];
  const idx = list.indexOf(el);
  const posText = list.length > 0 && idx >= 0 ? `${list.length}개 중 ${idx + 1}번째` : "";

  const parts = [name];
  if (step === "menu" && price > 0) {
    parts.push(`${price.toLocaleString()}원`);
  } else if (step === "option" && price > 0) {
    parts.push(`${price.toLocaleString()}원 추가`);
  }
  if (soldOut) {
    parts.push("품절");
  }
  if (posText) {
    parts.push(posText);
  }
  return parts.filter(Boolean).join(", ");
}

function buildStepAnnouncement(step) {
  if (step === "start") {
    return "보이스 키오스크입니다. 주문을 시작하려면 화면을 두 번 터치하세요.";
  }

  if (step === "menu") {
    const focused = getFocusedItemEl();
    const itemText = focused ? formatItemSpeech(focused, "menu") : "메뉴를 불러오는 중입니다.";
    return `메뉴를 선택하세요. ${itemText}. 좌우로 밀어 이동하고, 두 번 터치해 선택하세요.`;
  }

  if (step === "option") {
    const focused = getFocusedItemEl();
    const itemText = focused ? formatItemSpeech(focused, "option") : "";
    return `옵션을 선택하세요. ${itemText}. 아래로 밀면 메뉴로 돌아갑니다.`;
  }

  if (step === "confirm") {
    const summaryItems = Array.from(document.querySelectorAll("#cart-summary li"))
      .map((li) => li.textContent.trim())
      .filter(Boolean);
    const total = (document.getElementById("total-price")?.textContent || "").trim();
    const summaryText = summaryItems.length > 0 ? summaryItems.join(", ") : "담은 메뉴가 없습니다";
    return `주문 확인 화면입니다. ${summaryText}. ${total}. 결제로 넘어가려면 두 번 터치하고, 메뉴를 더 담으려면 아래로 밀어주세요.`;
  }

  if (step === "pay") {
    const total = (document.getElementById("pay-total")?.textContent || "").trim();
    const focused = getFocusedItemEl();
    const methodText = focused ? formatItemSpeech(focused, "pay") : "";
    return `결제 수단을 선택하세요. ${total}. ${methodText}. 두 번 터치하면 결제를 진행합니다.`;
  }

  if (step === "done") {
    const orderNo = (document.getElementById("order-no")?.textContent || "").trim();
    const paidWith = (document.getElementById("paid-with")?.textContent || "").trim();
    return `주문이 완료되었습니다. ${orderNo}. ${paidWith} 잠시 후 초기 화면으로 돌아갑니다.`;
  }

  return "";
}

function buildCurrentFocusAnnouncement() {
  const step = getActiveStep();
  if (step === "menu" || step === "option" || step === "pay") {
    const focused = getFocusedItemEl();
    if (focused) return formatItemSpeech(focused, step);
  }
  return buildStepAnnouncement(step);
}

// ------------------------------------------------------------------
// DOM 변화 감지 (screens.js를 수정하지 않고 단계·포커스·결제상태 자동 낭독)
// ------------------------------------------------------------------

let lastSnapshot = {
  step: null,
  focusKey: null,
  payStatusVisible: false,
  payStatusText: "",
  errorVisible: false,
  errorText: "",
};
let observerScheduled = false;

function captureSnapshot() {
  const step = getActiveStep();
  const focused = getFocusedItemEl();
  const focusKey = focused
    ? `${step}:${focused.dataset.id || focused.textContent}`
    : `${step}:none`;

  const payStatusEl = document.getElementById("pay-status");
  const payStatusVisible = Boolean(payStatusEl && !payStatusEl.hidden);
  const payStatusText = payStatusVisible ? payStatusEl.textContent.trim() : "";

  const errorEl = document.getElementById("order-error");
  const errorVisible = Boolean(errorEl && !errorEl.hidden);
  const errorText = errorVisible ? errorEl.textContent.trim() : "";

  return { step, focusKey, payStatusVisible, payStatusText, errorVisible, errorText };
}

function syncDomAccessibility(step) {
  const screen = getActiveScreen();
  if (!screen) return;

  // 시작·주문확인·완료 화면도 안드로이드 TalkBack 초점이 걸리도록 tabindex/role 부여
  if (step === "start") {
    const body = screen.querySelector(".screen-body");
    if (body) {
      body.setAttribute("tabindex", "0");
      body.setAttribute("role", "button");
      body.setAttribute(
        "aria-label",
        currentMode === "READER"
          ? "화면을 두 번 탭하여 주문을 시작하세요"
          : "화면을 눌러 주문을 시작하세요"
      );
    }
  } else if (step === "confirm") {
    const total = screen.querySelector("#total-price");
    if (total) {
      total.setAttribute("tabindex", "0");
      total.setAttribute("role", "button");
    }
  } else if (step === "done") {
    const body = screen.querySelector(".screen-body");
    if (body) {
      body.setAttribute("tabindex", "0");
      body.setAttribute("aria-label", buildStepAnnouncement("done"));
    }
  }

  // 메뉴/옵션/결제 목록 항목마다 TalkBack이 탐색 가능한 tabindex·role·aria-label 부여
  screen.querySelectorAll(".item-list li[data-id]").forEach((li) => {
    li.setAttribute("tabindex", "0");
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", formatItemSpeech(li, step));
    li.setAttribute("aria-selected", li.classList.contains("is-focused") ? "true" : "false");
    if (li.dataset.soldout === "true") {
      li.setAttribute("aria-disabled", "true");
    } else {
      li.removeAttribute("aria-disabled");
    }
  });
}

function scrollFocusedIntoView() {
  const focused = getFocusedItemEl();
  if (focused && typeof focused.scrollIntoView === "function") {
    focused.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function handleDomChanges() {
  observerScheduled = false;
  const next = captureSnapshot();
  syncDomAccessibility(next.step);

  const prev = lastSnapshot;
  lastSnapshot = next;

  if (next.focusKey !== prev.focusKey) {
    scrollFocusedIntoView();
  }

  if (currentMode !== "READER") return;

  // 에러 문구가 새로 표시된 경우 최우선 낭독
  if (next.errorVisible && next.errorText && next.errorText !== prev.errorText) {
    speakText(next.errorText, true);
    resetIdleTimer();
    return;
  }

  // 결제 진행 중 상태 표시
  if (
    next.payStatusVisible &&
    next.payStatusText &&
    next.payStatusText !== prev.payStatusText
  ) {
    speakText(next.payStatusText, true);
    resetIdleTimer();
    return;
  }

  // 단계 전환
  if (next.step !== prev.step) {
    const msg = buildStepAnnouncement(next.step);
    if (msg) {
      speakText(msg, true);
      resetIdleTimer();
    }
    return;
  }

  // 같은 단계 내 포커스 항목 변경 (좌/우 스와이프 등)
  if (next.focusKey !== prev.focusKey) {
    const focused = getFocusedItemEl();
    if (focused) {
      speakText(formatItemSpeech(focused, next.step), true);
      resetIdleTimer();
    }
  }
}

function startDomObserver() {
  const kiosk = document.getElementById("kiosk");
  if (!kiosk || typeof MutationObserver === "undefined") return;

  const observer = new MutationObserver(() => {
    if (!observerScheduled) {
      observerScheduled = true;
      queueMicrotask(handleDomChanges);
    }
  });

  observer.observe(kiosk, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "hidden"],
  });
}

// ------------------------------------------------------------------
// 이벤트 버스 연동
// ------------------------------------------------------------------

on(EVT.SPEAK, ({ text, interrupt = true } = {}) => {
  if (!text) return;
  speakText(text, interrupt);
  resetIdleTimer();
});

on(EVT.STOP_SPEECH, () => {
  stopSpeechNow();
  resetIdleTimer();
});

on(EVT.TOGGLE_MODE, () => {
  currentMode = currentMode === "READER" ? "NORMAL" : "READER";
  updateModeBadge();
  emit(EVT.MODE_CHANGED, { mode: currentMode });
  resetIdleTimer();

  if (currentMode === "READER") {
    const focusMsg = buildCurrentFocusAnnouncement();
    speakText(`스크린리더를 켭니다. ${focusMsg}`, true);
  } else {
    speakText("스크린리더를 끕니다.", true);
  }
});

on(EVT.PEEK, ({ itemId } = {}) => {
  resetIdleTimer();
  if (currentMode !== "READER") return;

  const step = getActiveStep();
  if (itemId && itemId !== "__focused__" && itemId !== "__screen__") {
    const screen = getActiveScreen();
    const el = screen ? screen.querySelector(`[data-id="${CSS.escape(itemId)}"]`) : null;
    if (el) {
      speakText(formatItemSpeech(el, step), true);
      return;
    }
  }

  speakText(buildCurrentFocusAnnouncement(), true);
});

on(EVT.SELECT, ({ itemId } = {}) => {
  resetIdleTimer();
  if (currentMode !== "READER") return;

  // 품절 항목을 두 번 탭했을 때 screens.js가 조용히 막으므로 음성으로 안내
  const step = getActiveStep();
  if (step === "menu" || step === "option" || step === "pay") {
    const screen = getActiveScreen();
    const targetEl =
      itemId && screen
        ? screen.querySelector(`[data-id="${CSS.escape(itemId)}"]`)
        : getFocusedItemEl();
    if (targetEl && targetEl.dataset.soldout === "true") {
      const name = targetEl.dataset.name || "이 항목";
      speakText(`${name}, 품절되어 선택할 수 없습니다.`, true);
    }
  }
});

// ------------------------------------------------------------------
// 무입력 타이머: 단계적으로 더 자세해지는 재안내 (8초 / 16초)
// ------------------------------------------------------------------

function resetIdleTimer() {
  idleSeconds = 0;
}

[EVT.NAVIGATE, EVT.PEEK, EVT.SELECT, EVT.BACK, EVT.TOGGLE_MODE, EVT.STOP_SPEECH].forEach(
  (eventName) => {
    on(eventName, resetIdleTimer);
  }
);

function tick() {
  if (currentMode !== "READER") return;
  if (synth && synth.speaking) return;

  const step = getActiveStep();
  if (step === "start" || step === "done") return;

  idleSeconds += 1;
  emit(EVT.IDLE, { seconds: idleSeconds });

  if (idleSeconds === 8) {
    speakText(`현재 ${buildCurrentFocusAnnouncement()}`, false);
  } else if (idleSeconds === 16) {
    speakText(
      `조작 안내입니다. 좌우로 밀어 항목을 이동하고, 두 번 터치해 선택하세요. 이전 단계로 가려면 아래로 밀어주세요. ${buildCurrentFocusAnnouncement()}`,
      false
    );
  }
}

setInterval(tick, 1000);

// ------------------------------------------------------------------
// 초기화
// ------------------------------------------------------------------

function initVoice() {
  ensureLiveRegion();
  updateModeBadge();
  lastSnapshot = captureSnapshot();
  syncDomAccessibility(lastSnapshot.step);
  startDomObserver();

  // touch.js가 리스너를 등록한 직후 초기 모드를 동기화
  queueMicrotask(() => {
    emit(EVT.MODE_CHANGED, { mode: currentMode });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initVoice);
} else {
  initVoice();
}

// 테스트용: 콘솔에서 상태 및 발화 이력을 확인할 수 있습니다.
window.__voiceDebug = {
  emit,
  EVT,
  getMode: () => currentMode,
  history: speechHistory,
  stop: stopSpeechNow,
};
