// screens.js — 담당 2: 화면·상태 관리
//
// 책임: 6단계 화면 전환(시작-메뉴-옵션-주문 확인-결제-완료), 주문 상태(state) 관리, cmd 이벤트를 받아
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
  step: "start", // "start" | "menu" | "option" | "confirm" | "pay" | "done"
  focusIndex: 0,
  menus: [],       // 서버에서 받아온 메뉴 목록
  currentMenu: null, // 옵션 단계에서 선택 중인 메뉴
  cart: [],        // [{ menuId, name, price, options: [{id,name,price}], qty }]
  totalPrice: 0,
  orderNo: null,
  paymentMethod: null, // 결제 단계에서 고른 결제 수단 { id, name }
  paying: false,       // 결제 처리 중이면 true (그동안 다른 입력은 무시)
};

const STEP_ORDER = ["start", "menu", "option", "confirm", "pay", "done"];

// 결제 수단 목록. 프로토타입이라 실제 결제는 하지 않고, 고르면 잠시 "결제 중"을
// 보여준 뒤 주문을 서버에 보냅니다. 실제 결제 연동은 범위 밖입니다.
const PAY_METHODS = [
  // withText: "~로/~으로" 조사를 붙인 문구 (안내 문장에 그대로 씁니다)
  { id: "card", name: "신용·체크카드", withText: "신용·체크카드로", soldOut: false },
  { id: "easypay", name: "간편결제 (QR)", withText: "간편결제로", soldOut: false },
  { id: "studentcard", name: "학생증 (교내 포인트)", withText: "학생증으로", soldOut: false },
];
const PAY_DELAY_MS = 1200; // "결제 중" 표시 시간 (실제 단말기 대기 시간을 흉내냄)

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

// 다음 손님을 위해 주문 관련 상태를 모두 비웁니다. (메뉴 목록은 그대로 둠)
function resetOrder() {
  state.cart = [];
  state.totalPrice = 0;
  state.currentMenu = null;
  state.orderNo = null;
  state.paymentMethod = null;
  state.paying = false;
}

// ------------------------------------------------------------------
// 주문 완료 후 자동으로 처음 화면으로 돌아가기
// ------------------------------------------------------------------

const DONE_RESET_MS = 5000;        // 완료 화면을 보여주는 시간
const DONE_SPEECH_WAIT_MAX_MS = 10000; // 음성 안내가 길면 끝날 때까지 추가로 기다리는 최대 시간
let doneResetTimer = null;

function scheduleDoneReset() {
  clearTimeout(doneResetTimer);
  const startedAt = Date.now();

  const tryReset = () => {
    if (state.step !== "done") return;
    // 음성 안내 모드에서 완료 안내를 읽는 중이면 중간에 끊지 않도록 끝날 때까지 기다립니다.
    // (읽기 상태만 확인하고, 음성 재생 자체는 voice.js가 담당합니다)
    const speaking = window.speechSynthesis && window.speechSynthesis.speaking;
    const waitedTooLong = Date.now() - startedAt > DONE_RESET_MS + DONE_SPEECH_WAIT_MAX_MS;
    if (speaking && !waitedTooLong) {
      doneResetTimer = setTimeout(tryReset, 300);
      return;
    }
    resetOrder();
    goToStep("start");
  };

  doneResetTimer = setTimeout(tryReset, DONE_RESET_MS);
}

function render() {
  document.querySelectorAll(".screen").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.step === state.step);
  });
  renderProgress();

  if (state.step === "menu") renderMenuList();
  if (state.step === "option") renderOptionList();
  if (state.step === "confirm") renderConfirm();
  if (state.step === "pay") renderPay();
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
    const totalQty = state.cart.reduce((sum, line) => sum + line.qty, 0);
    badge.hidden = false;
    badge.textContent = `담은 메뉴 ${totalQty}개 · ${state.totalPrice.toLocaleString()}원`;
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
    // "x1"은 음성으로 "엑스 일"처럼 읽히므로 "1개"로 표기합니다.
    li.textContent = `${item.name}${optText} ${item.qty}개`;
    ul.appendChild(li);
  });
  document.getElementById("total-price").textContent =
    `총액: ${state.totalPrice.toLocaleString()}원`;
}

function renderPay() {
  document.getElementById("pay-total").textContent =
    `결제 금액: ${state.totalPrice.toLocaleString()}원`;

  const ul = document.getElementById("pay-list");
  ul.innerHTML = "";
  PAY_METHODS.forEach((method, idx) => {
    const li = document.createElement("li");
    li.dataset.id = method.id;
    li.dataset.name = method.name;
    li.dataset.price = "0";
    li.dataset.soldout = "false";
    li.textContent = method.name;
    li.classList.toggle("is-focused", idx === state.focusIndex);
    ul.appendChild(li);
  });

  const status = document.getElementById("pay-status");
  if (state.paying) {
    status.hidden = false;
    status.textContent = `${state.paymentMethod.withText} 결제하는 중입니다…`;
  } else {
    status.hidden = true;
  }
}

function renderDone() {
  document.getElementById("order-no").textContent = `주문번호: ${state.orderNo}`;
  document.getElementById("paid-with").textContent = state.paymentMethod
    ? `${state.paymentMethod.withText} ${state.totalPrice.toLocaleString()}원 결제했습니다.`
    : "";
  scheduleDoneReset();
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
  if (state.step === "pay") return PAY_METHODS;
  return [];
}

function findItemById(itemId) {
  return getCurrentList().find((item) => item.id === itemId);
}

// ------------------------------------------------------------------
// cmd 이벤트 처리 (touch.js가 보내는 명령)
// ------------------------------------------------------------------

on(EVT.NAVIGATE, ({ dir }) => {
  if (state.paying) return;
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
  // 결제 처리 중에는 어떤 선택도 받지 않습니다 (중복 결제 방지)
  if (state.paying) return;

  // start, confirm 단계는 선택 가능한 "항목 목록"이 없으므로 먼저 처리합니다.
  // (getCurrentList()가 이 두 단계에서 항상 []를 반환하기 때문에, 목록 기반
  //  로직보다 먼저 분기하지 않으면 두 번 터치가 아무 동작도 하지 않게 됩니다.)
  if (state.step === "start") {
    goToStep("menu");
    return;
  }

  if (state.step === "confirm") {
    goToStep("pay");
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

    // 같은 메뉴 + 같은 옵션을 또 담으면 새 줄을 만들지 않고 수량만 늘립니다.
    const optionKey = chosenOption.map((o) => o.id).sort().join(",");
    const sameLine = state.cart.find(
      (line) =>
        line.menuId === state.currentMenu.id &&
        line.options.map((o) => o.id).sort().join(",") === optionKey
    );

    if (sameLine) {
      sameLine.qty += 1;
    } else {
      state.cart.push({
        menuId: state.currentMenu.id,
        name: state.currentMenu.name,
        price: state.currentMenu.price,
        options: chosenOption,
        qty: 1,
      });
    }
    recalcTotal();
    goToStep("confirm");
    return;
  }

  if (state.step === "pay") {
    state.paymentMethod = { id: item.id, name: item.name, withText: item.withText };
    submitOrder();
    return;
  }
});

on(EVT.BACK, () => {
  if (state.paying) return;
  if (state.step === "pay") {
    setOrderError("");
    goToStep("confirm");
    return;
  }
  if (state.step === "menu") {
    // 처음 화면으로 돌아가면 다음 손님 기준으로 새로 시작하므로 담은 메뉴를 비웁니다.
    resetOrder();
    goToStep("start");
    return;
  }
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
// 이전 버튼 (화면 왼쪽 위)
// ------------------------------------------------------------------
// 버튼을 누르면 아래로 스와이프한 것과 같은 BACK 명령을 보냅니다.
// pointerdown/pointerup 전파를 막는 이유: touch.js는 #kiosk 전체의 클릭을
// 지켜보다가 "두 번 클릭"을 select로 처리합니다. 막지 않으면 주문 확인
// 화면에서 이전 버튼을 빠르게 두 번 누를 때 주문이 제출될 수 있습니다.

document.querySelectorAll("[data-action='back']").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  btn.addEventListener("pointerup", (e) => e.stopPropagation());
  btn.addEventListener("click", (e) => {
    // 이 키오스크는 "두 번 클릭 = 선택"이라 버튼도 습관적으로 두 번 누르기 쉽습니다.
    // 두 번째 클릭(e.detail > 1)은 무시해서 한 번에 두 단계씩 넘어가지 않게 합니다.
    if (e.detail > 1) return;
    emit(EVT.BACK, {});
  });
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
    paymentMethod: state.paymentMethod ? state.paymentMethod.id : null,
  };

  state.paying = true;
  setOrderError("");
  render();

  try {
    // 실제 결제 단말기 대신 잠시 기다리는 것으로 결제 과정을 흉내냅니다.
    await new Promise((resolve) => setTimeout(resolve, PAY_DELAY_MS));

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
    state.paying = false;
    goToStep("done");
  } catch (err) {
    console.error("[screens] 주문 제출 실패", err);
    setOrderError("주문 처리 중 오류가 발생했습니다. 다시 시도해 주세요.");
  } finally {
    // 실패했을 때는 결제 화면에 남아 다른 결제 수단을 고르거나 다시 시도할 수 있게 합니다.
    if (state.paying) {
      state.paying = false;
      render();
    }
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
