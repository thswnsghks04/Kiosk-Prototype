// screens.js — 담당 2: 화면·상태 관리
//
// 책임: 5단계 화면 전환, 주문 상태(state) 관리, cmd 이벤트를 받아
//       상태를 바꾸고 화면을 다시 그립니다.
//
// 음성 안내는 이 파트 범위에서 제외했습니다. (speechSynthesis 호출,
// 안내 멘트, 무입력 재안내는 다루지 않습니다 — 4번 담당의 몫입니다.)
//
// 하지 않는 일: 음성 안내, 터치 이벤트 직접 등록(touch.js 담당)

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

const STEP_ORDER = ["start", "menu", "option", "confirm", "done"];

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
// 화면 전환 / 렌더링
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
  renderProgress();

  if (state.step === "menu") renderMenuList();
  if (state.step === "option") renderOptionList();
  if (state.step === "confirm") renderConfirm();
  if (state.step === "done") renderDone();
}

function renderProgress() {
  const currentIdx = STEP_ORDER.indexOf(state.step);
  document.querySelectorAll("#progress .progress-dot").forEach((dot) => {
    const dotIdx = STEP_ORDER.indexOf(dot.dataset.step);
    dot.classList.toggle("is-active", dotIdx === currentIdx);
    dot.classList.toggle("is-done", dotIdx < currentIdx);
  });
}

function renderMenuList() {
  const badge = document.getElementById("cart-badge");
  if (state.cart.length > 0) {
    badge.hidden = false;
    badge.textContent = `담은 메뉴 ${state.cart.length}개 · ${state.totalPrice.toLocaleString()}원`;
  } else {
    badge.hidden = true;
  }

  const ul = document.getElementById("menu-list");
  ul.innerHTML = "";
  state.menus.forEach((menu, idx) => {
    const li = document.createElement("li");
    li.dataset.id = menu.id;
    li.dataset.name = menu.name;
    li.dataset.price = menu.price;
    li.dataset.soldout = String(menu.soldOut);
    // 품절 표시는 CSS가 ::after 배지로 보여주므로 텍스트에 중복으로 넣지 않습니다.
    li.textContent = `${menu.name} - ${menu.price.toLocaleString()}원`;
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
    li.textContent = `${opt.name} (+${opt.price.toLocaleString()}원)`;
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
  setOrderError(""); // 확인 화면에 들어올 때마다 이전 에러 메시지는 지움
}

function renderDone() {
  document.getElementById("order-no").textContent = `주문번호: ${state.orderNo}`;
}

function setOrderError(text) {
  const el = document.getElementById("order-error");
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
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
});

// PEEK(한 번 터치)은 원래 "항목 낭독"용 신호였습니다. 음성 안내를 이 파트에서
// 빼면서 할 일이 없어졌지만, touch.js가 보내는 이벤트이므로 깨지지 않도록
// 핸들러 자리는 남겨둡니다.
on(EVT.PEEK, () => {});

on(EVT.SELECT, ({ itemId }) => {
  // start, confirm 단계는 선택 가능한 "항목 목록"이 없으므로 먼저 처리합니다.
  // (getCurrentList()가 이 두 단계에서 항상 []를 반환하기 때문에, 목록 기반
  //  로직보다 먼저 분기하지 않으면 두 번 터치가 아무 동작도 하지 않게 됩니다.)
  if (state.step === "start") {
    goToStep("menu");
    return;
  }

  if (state.step === "confirm") {
    submitOrder();
    return;
  }

  const item = findItemById(itemId) || getCurrentList()[state.focusIndex];
  if (!item || item.soldOut) return;

  if (state.step === "menu") {
    state.currentMenu = item;
    goToStep("option");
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
    goToStep("confirm");
    return;
  }
});

on(EVT.BACK, () => {
  if (state.step === "option") {
    state.currentMenu = null;
    goToStep("menu");
    return;
  }
  if (state.step === "confirm") {
    goToStep("menu");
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
      setOrderError(errorToText(data));
      return;
    }

    state.orderNo = data.orderNo;
    goToStep("done");
  } catch (err) {
    console.error("[screens] 주문 제출 실패", err);
    setOrderError("주문 처리 중 오류가 발생했습니다. 다시 시도해 주세요.");
  }
}

function errorToText(data) {
  if (data.error === "soldOut") return "품절된 항목이 있어 주문할 수 없습니다.";
  if (data.error === "totalMismatch") return "금액이 일치하지 않습니다. 다시 확인해 주세요.";
  return "주문 처리 중 오류가 발생했습니다.";
}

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
