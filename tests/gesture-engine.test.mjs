import test from "node:test";
import assert from "node:assert/strict";
import { GestureEngine } from "../static/gesture-engine.js";

class FakeClock {
  constructor(start = 1000) {
    this.now = start;
    this.nextId = 1;
    this.timers = new Map();
  }

  nowFn = () => this.now;

  setTimer = (cb, ms) => {
    const id = this.nextId++;
    this.timers.set(id, { fireAt: this.now + ms, cb });
    return id;
  };

  clearTimer = (id) => {
    this.timers.delete(id);
  };

  advance(ms) {
    const target = this.now + ms;
    while (true) {
      let nextEntry = null;
      for (const [id, t] of this.timers.entries()) {
        if (t.fireAt <= target + 1e-6) {
          if (!nextEntry || t.fireAt < nextEntry.fireAt) {
            nextEntry = { id, ...t };
          }
        }
      }
      if (!nextEntry) break;
      this.timers.delete(nextEntry.id);
      this.now = nextEntry.fireAt;
      nextEntry.cb();
    }
    this.now = target;
  }
}

function setup(initialMode = "READER") {
  const clock = new FakeClock();
  let mode = initialMode;
  const log = [];

  const engine = new GestureEngine({
    isReaderMode: () => mode === "READER",
    onToggleMode: () => {
      mode = mode === "READER" ? "NORMAL" : "READER";
      log.push(["toggle", mode]);
    },
    onNavigate: (dir) => log.push(["navigate", dir]),
    onPeek: (itemId) => log.push(["peek", itemId]),
    onSelect: (itemId) => log.push(["select", itemId]),
    onBack: () => log.push(["back"]),
    onStopSpeech: () => log.push(["stopSpeech"]),
    nowFn: clock.nowFn,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  return { clock, engine, log, getMode: () => mode };
}

function performTwoFingerToggle(clock, engine, baseId = 1) {
  engine.handlePointerDown(baseId, 100, 100, "m1");
  clock.advance(30);
  const d2 = engine.handlePointerDown(baseId + 1, 200, 100, "m2");
  clock.advance(100);
  const u1 = engine.handlePointerUp(baseId, 100, 100, "m1");
  clock.advance(20);
  const u2 = engine.handlePointerUp(baseId + 1, 200, 100, "m2");

  clock.advance(150);
  engine.handlePointerDown(baseId + 2, 100, 100, "m1");
  clock.advance(30);
  const hd2 = engine.handlePointerDown(baseId + 3, 200, 100, "m2");
  clock.advance(700);

  const after1 = engine.handlePointerUp(baseId + 2, 100, 100, "m1");
  const after2 = engine.handlePointerUp(baseId + 3, 200, 100, "m2");
  return [d2, u1, u2, hd2, after1, after2];
}

test("두 손가락 더블 탭 + 0.65초 홀드로 READER <-> NORMAL 양방향 전환", () => {
  const { clock, engine, log, getMode } = setup("READER");

  const r1 = performTwoFingerToggle(clock, engine, 1);
  assert.ok(r1.every(Boolean));
  assert.equal(getMode(), "NORMAL");
  assert.deepEqual(log.filter((e) => e[0] === "toggle"), [["toggle", "NORMAL"]]);
  // 토글 완료 후 손가락을 떼어도 select 오발동 없음
  assert.deepEqual(log.filter((e) => e[0] === "select"), []);

  const r2 = performTwoFingerToggle(clock, engine, 10);
  assert.ok(r2.every(Boolean));
  assert.equal(getMode(), "READER");
  assert.deepEqual(log.filter((e) => e[0] === "toggle"), [
    ["toggle", "NORMAL"],
    ["toggle", "READER"],
  ]);
  assert.deepEqual(log.filter((e) => e[0] === "select"), []);
});

test("SECOND_HOLD 중 한 손가락만 먼저 떼면 즉시 취소 및 잔여 터치 무시", () => {
  const { clock, engine, log, getMode } = setup("READER");

  // 1차 두 손가락 탭
  engine.handlePointerDown(1, 100, 100);
  clock.advance(20);
  engine.handlePointerDown(2, 200, 100);
  clock.advance(80);
  engine.handlePointerUp(1, 100, 100);
  engine.handlePointerUp(2, 200, 100);
  assert.equal(engine.toggleState, "WAIT_SECOND");

  // 2차 홀드 중 300ms 후 한 손가락만 먼저 뗌
  clock.advance(150);
  engine.handlePointerDown(3, 100, 100);
  clock.advance(20);
  engine.handlePointerDown(4, 200, 100);
  assert.equal(engine.toggleState, "SECOND_HOLD");

  clock.advance(300);
  engine.handlePointerUp(3, 100, 100);
  assert.equal(engine.toggleState, "IDLE");
  assert.equal(engine.holdTimer, null);

  clock.advance(600);
  assert.equal(getMode(), "READER");

  // 남은 손가락을 떼어도 peek/select/navigate 오발동 없음
  engine.handlePointerUp(4, 200, 100);
  clock.advance(500);
  assert.deepEqual(log.filter((e) => e[0] !== "stopSpeech"), []);
});

test("홀드 중 이동 허용치 초과 및 3손가락 터치 시 토글 취소", () => {
  const { clock, engine, getMode } = setup("READER");

  engine.handlePointerDown(1, 100, 100);
  engine.handlePointerDown(2, 200, 100);
  clock.advance(50);
  engine.handlePointerUp(1, 100, 100);
  engine.handlePointerUp(2, 200, 100);

  clock.advance(100);
  engine.handlePointerDown(3, 100, 100);
  engine.handlePointerDown(4, 200, 100);
  clock.advance(200);
  engine.handlePointerMove(3, 145, 100);
  assert.equal(engine.toggleState, "IDLE");
  clock.advance(700);
  assert.equal(getMode(), "READER");
  engine.handlePointerUp(3, 145, 100);
  engine.handlePointerUp(4, 200, 100);

  // 3손가락 취소
  engine.handlePointerDown(5, 100, 100);
  engine.handlePointerDown(6, 200, 100);
  assert.equal(engine.toggleState, "FIRST_DOWN");
  engine.handlePointerDown(7, 300, 100);
  assert.equal(engine.toggleState, "IDLE");
});

test("READER 모드 스와이프(오른쪽 next / 왼쪽 prev / 아래 back)", () => {
  const { clock, engine, log } = setup("READER");

  // 오른쪽 스와이프 -> next
  engine.handlePointerDown(1, 100, 100);
  clock.advance(80);
  engine.handlePointerUp(1, 200, 105);

  // 왼쪽 스와이프 -> prev
  engine.handlePointerDown(2, 200, 100);
  clock.advance(80);
  engine.handlePointerUp(2, 100, 100);

  // 아래쪽 스와이프 -> back
  engine.handlePointerDown(3, 150, 100);
  clock.advance(80);
  engine.handlePointerUp(3, 155, 220);

  assert.deepEqual(log, [
    ["navigate", "next"],
    ["navigate", "prev"],
    ["back"],
  ]);
});

test("READER 모드 싱글 탭(peek 지연 발행)과 더블 탭(select)이 겹치지 않음", () => {
  const { clock, engine, log } = setup("READER");

  // 싱글 탭 -> 350ms 후 peek 1회
  engine.handlePointerDown(1, 150, 150, "m1");
  clock.advance(50);
  engine.handlePointerUp(1, 150, 150, "m1");
  assert.deepEqual(log, []);
  clock.advance(450);
  assert.deepEqual(log, [["peek", "m1"]]);

  // 더블 탭 -> peek 없이 select만 1회 (itemId=null -> 현재 포커스 선택)
  log.length = 0;
  engine.handlePointerDown(2, 150, 150, "m2");
  clock.advance(40);
  engine.handlePointerUp(2, 150, 150, "m2");
  clock.advance(150);
  engine.handlePointerDown(3, 152, 150, "m2");
  clock.advance(40);
  engine.handlePointerUp(3, 152, 150, "m2");
  clock.advance(450);
  assert.deepEqual(log, [["select", null]]);
});

test("NORMAL 모드에서는 항목 한 번 탭으로 즉시 선택", () => {
  const { clock, engine, log } = setup("NORMAL");

  engine.handlePointerDown(1, 150, 150, "m4");
  clock.advance(50);
  engine.handlePointerUp(1, 150, 150, "m4");
  assert.deepEqual(log, [["select", "m4"]]);

  // 빈 영역(itemId=null) 탭은 무시
  engine.handlePointerDown(2, 10, 10, null);
  clock.advance(50);
  engine.handlePointerUp(2, 10, 10, null);
  assert.equal(log.length, 1);
});
