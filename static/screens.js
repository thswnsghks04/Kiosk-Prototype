// screens.js — 담당 2: 화면·상태 관리
//
// 책임: 5단계 화면 전환, 주문 상태(state) 관리, cmd 이벤트를 받아
//       상태를 바꾸고 화면을 다시 그린 뒤 음성에 낭독을 요청합니다.
//
// 하지 않는 일: speechSynthesis 직접 호출(voice.js 담당),
//             터치 이벤트 직접 등록(touch.js 담당)

import { EVT, on, emit } from "./events.js";

// ------------------------------------------------------------------
// 상태 (이 파일만 수정합니다. 다른 모듈은 이 객체를 직접 건드리지 않습니다)
// ------------------------------------------------------------------

const state = {
  step: "start", // "start" | "menu" | "option" | "confirm" | "done"
  focusIndex: 0,
  menus: [],       // 서버에서 받아온 메뉴 목록
  currentMenu: null, // 옵션 단계에서 선택 중인 메뉴
  cart: [],        // [{ menuId, name, price, options: [{id,name,price}], qty }]
  totalPrice: 0,
  orderNo: null,
};

// ------------------------------------------------------------------
// 초기화: 메뉴 데이터 불러오기
// ------------------------------------------------------------------

async function loadMenu() {
  try {
    const res = await fetch("/api/menu");
    const data = await res.json();
    state.menus = data.menus;
  } catch (err) {
    // 서버가 아직 없거나 꺼져 있으면 로컬 JSON으로 대체 (개발 중 임시 수단)
    console.warn("[screens] /api/menu 호출 실패, data/menu.json 직접 로드 시도", err);
    const res = await fetch("/data/menu.json");
    const data = await res.json();
    state.menus = data.menus;
  }
}

// ------------------------------------------------------------------
// 화면 전환
// ------------------------------------------------------------------

function goToStep(step) {
  state.step = step;
  state.focusIndex = 0;
  render();
}

function render() {
  document.querySelectorAll(".screen").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.step === state.step);
  });

  if (state.step === "menu") renderMenuList();
  if (state.step === "option") renderOptionList();
  if (state.step === "confirm") renderConfirm();
  if (state.step === "done") renderDone();
}

function renderMenuList() {
  const ul = document.getElementById("menu-list");
  ul.innerHTML = "";
  state.menus.forEach((menu, idx) => {
    const li = document.createElement("li");
    li.dataset.id = menu.id;
    li.dataset.name = menu.name;
    li.dataset.price = menu.price;
    li.dataset.soldout = String(menu.soldOut);
    li.textContent = `${menu.name} - ${menu.price.toLocaleString()}원${menu.soldOut ? " (품절)" : ""}`;
    li.classList.toggle("is-focused", idx === state.focusIndex);
    ul.appendChild(li);
  });
}

function renderOptionList() {
  const ul = document.getElementById("option-list");
  ul.innerHTML = "";
  const options = state.currentMenu ? state.currentMenu.options : [];

  // "옵션 없이 담기" 항목을 항상 첫 번째로 추가
  const noneLi = document.createElement("li");
  noneLi.dataset.id = "none";
  noneLi.dataset.name = "옵션 없이 담기";
  noneLi.dataset.price = "0";
  noneLi.dataset.soldout = "false";
  noneLi.textContent = "옵션 없이 담기";
  noneLi.classList.toggle("is-focused", state.focusIndex === 0);
  ul.appendChild(noneLi);

  options.forEach((opt, idx) => {
    const li = document.createElement("li");
    li.dataset.id = opt.id;
    li.dataset.name = opt.name;
    li.dataset.price = opt.price;
    li.dataset.soldout = String(opt.soldOut);
    li.textContent = `${opt.name} (+${opt.price.toLocaleString()}원)${opt.soldOut ? " (품절)" : ""}`;
    li.classList.toggle("is-focused", idx + 1 === state.focusIndex);
    ul.appendChild(li);
  });
}

function renderConfirm() {
  const ul = document.getElementById("cart-summary");
  ul.innerHTML = "";
  state.cart.forEach((item) => {
    const li = document.createElement("li");
    const optText = item.options.length
      ? ` (${item.options.map((o) => o.name).join(", ")})`
      : "";
    li.textContent = `${item.name}${optText} x${item.qty}`;
    ul.appendChild(li);
  });
  document.getElementById("total-price").textContent =
    `총액: ${state.totalPrice.toLocaleString()}원`;
}

function renderDone() {
  document.getElementById("order-no").textContent = `주문번호: ${state.orderNo}`;
}

// ------------------------------------------------------------------
// 총액 계산
// ------------------------------------------------------------------

function recalcTotal() {
  state.totalPrice = state.cart.reduce((sum, item) => {
    const optSum = item.options.reduce((s, o) => s + o.price, 0);
    return sum + (item.price + optSum) * item.qty;
  }, 0);
}

// ------------------------------------------------------------------
// 안내 멘트 (간단 버전. 다듬은 멘트는 담당 4와 상의해 getPrompt()로 분리 가능)
// ------------------------------------------------------------------

function speak(text, interrupt = true) {
  emit(EVT.SPEAK, { text, interrupt });
}

function speakStepIntro(step) {
  const intros = {
    start: "화면을 아무 곳이나 터치하면 시작합니다.",
    menu: "메뉴를 선택하세요. 스와이프로 이동하고, 두 번 터치하면 선택합니다.",
    option: "옵션을 선택하세요.",
    confirm: "주문 내역을 확인하세요. 두 번 터치하면 주문이 완료됩니다.",
    done: "주문이 완료되었습니다.",
  };
  speak(intros[step] || "");
}

// ------------------------------------------------------------------
// 현재 단계의 목록(포커스 이동 대상) 가져오기
// ------------------------------------------------------------------

function getCurrentList() {
  if (state.step === "menu") return state.menus;
  if (state.step === "option") {
    const options = state.currentMenu ? state.currentMenu.options : [];
    return [{ id: "none", name: "옵션 없이 담기", price: 0, soldOut: false }, ...options];
  }
  return [];
}

function findItemById(itemId) {
  return getCurrentList().find((item) => item.id === itemId);
}

// ------------------------------------------------------------------
// cmd 이벤트 처리 (touch.js가 보내는 명령)
// ------------------------------------------------------------------

on(EVT.NAVIGATE, ({ dir }) => {
  const list = getCurrentList();
  if (list.length === 0) return;

  if (dir === "next") state.focusIndex = (state.focusIndex + 1) % list.length;
  if (dir === "prev") state.focusIndex = (state.focusIndex - 1 + list.length) % list.length;

  render();
  const item = list[state.focusIndex];
  announceItem(item);
});

on(EVT.PEEK, ({ itemId }) => {
  const item = findItemById(itemId) || getCurrentList()[state.focusIndex];
  if (item) announceItem(item);
});

function announceItem(item) {
  if (!item) return;
  if (item.soldOut) {
    speak(`${item.name}, 품절입니다.`);
    return;
  }
  speak(item.price ? `${item.name}, ${item.price.toLocaleString()}원` : item.name);
}

on(EVT.SELECT, ({ itemId }) => {
  const item = findItemById(itemId) || getCurrentList()[state.focusIndex];
  if (!item) return;

  if (item.soldOut) {
    speak(`${item.name}, 품절이라 선택할 수 없습니다.`);
    return;
  }

  if (state.step === "start") {
    goToStep("menu");
    speakStepIntro("menu");
    return;
  }

  if (state.step === "menu") {
    state.currentMenu = item;
    goToStep("option");
    speakStepIntro("option");
    return;
  }

  if (state.step === "option") {
    const chosenOption = item.id === "none" ? [] : [item];
    state.cart.push({
      menuId: state.currentMenu.id,
      name: state.currentMenu.name,
      price: state.currentMenu.price,
      options: chosenOption,
      qty: 1,
    });
    recalcTotal();
    speak(`${state.currentMenu.name} 담았습니다.`);
    goToStep("confirm");
    speakStepIntro("confirm");
    return;
  }

  if (state.step === "confirm") {
    submitOrder();
    return;
  }
});

on(EVT.BACK, () => {
  if (state.step === "option") {
    state.currentMenu = null;
    goToStep("menu");
    speakStepIntro("menu");
    return;
  }
  if (state.step === "confirm") {
    goToStep("menu");
    speakStepIntro("menu");
    return;
  }
  // start, done 단계에서는 뒤로가기 동작 없음
});

// ------------------------------------------------------------------
// 주문 제출
// ------------------------------------------------------------------

async function submitOrder() {
  const payload = {
    cart: state.cart.map((item) => ({
      menuId: item.menuId,
      options: item.options.map((o) => o.id),
      qty: item.qty,
    })),
    totalPrice: state.totalPrice,
  };

  try {
    const res = await fetch("/api/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (data.error) {
      speak(errorToText(data));
      return;
    }

    state.orderNo = data.orderNo;
    goToStep("done");
    speakStepIntro("done");
  } catch (err) {
    console.error("[screens] 주문 제출 실패", err);
    speak("주문 처리 중 오류가 발생했습니다. 다시 시도해 주세요.");
  }
}

function errorToText(data) {
  if (data.error === "soldOut") return "품절된 항목이 있어 주문할 수 없습니다.";
  if (data.error === "totalMismatch") return "금액이 일치하지 않습니다. 다시 확인해 주세요.";
  return "주문 처리 중 오류가 발생했습니다.";
}

// ------------------------------------------------------------------
// 무입력 재안내 (voice.js가 idle 이벤트로 알려줌)
// ------------------------------------------------------------------

on(EVT.IDLE, ({ seconds }) => {
  // 대기가 길어질수록 더 자세히 재안내 (voice.js와 협의해 다듬을 부분)
  if (seconds >= 15) {
    speakStepIntro(state.step);
  } else if (seconds >= 8) {
    speak("화면 안내가 필요하면 조금 더 기다려 주세요.", false);
  }
});

// ------------------------------------------------------------------
// 시작
// ------------------------------------------------------------------

async function init() {
  await loadMenu();
  render();
}

init();

// 개발 중 콘솔에서 단독 테스트할 때 쓰는 헬퍼
// 예: window.__kioskDebug.emit(EVT.SELECT, { itemId: "m1" })
window.__kioskDebug = { state, EVT, emit };
