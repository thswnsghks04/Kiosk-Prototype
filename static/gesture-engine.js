// gesture-engine.js — 순수 제스처 판정 엔진 (DOM/프레임워크 독립)
//
// 지원 제스처:
//   - 두 손가락 더블 탭 + 0.65초 홀드: NORMAL <-> READER 모드 토글
//   - READER 모드:
//       * 오른쪽 스와이프: 다음 항목 (next)
//       * 왼쪽 스와이프: 이전 항목 (prev)
//       * 아래쪽 스와이프: 이전 단계 (back)
//       * 한 번 탭(싱글 탭): 현재 항목 다시 읽기 (peek)
//       * 두 번 탭(더블 탭): 현재 포커스 항목 선택/실행 (select)
//       * 두 손가락 한 번 탭: 현재 음성 안내 즉시 정지 (stopSpeech)
//   - NORMAL 모드:
//       * 항목 한 번 탭: 즉시 선택 (select)
//       * 아래쪽 스와이프: 이전 단계 (back)

export class GestureEngine {
  constructor({
    isReaderMode,
    onToggleMode,
    onNavigate,
    onPeek,
    onSelect,
    onBack,
    onStopSpeech = null,
    nowFn = () => performance.now(),
    setTimer = (cb, ms) => setTimeout(cb, ms),
    clearTimer = (id) => clearTimeout(id),
  }) {
    this.isReaderMode = isReaderMode;
    this.onToggleMode = onToggleMode;
    this.onNavigate = onNavigate;
    this.onPeek = onPeek;
    this.onSelect = onSelect;
    this.onBack = onBack;
    this.onStopSpeech = onStopSpeech;

    this._now = nowFn;
    this._setTimer = setTimer;
    this._clearTimer = clearTimer;

    // 튜닝용 임계값 (ms / px) — 모바일 실기기 터치 감도 최적화
    this.swipeMinDist = 35;
    this.swipeAxisRatio = 1.1;
    this.tapMaxDist = 32;
    this.tapMaxDurationMs = 400;
    this.doubleTapGapMs = 400;

    // 두 손가락 더블 탭 + 홀드 임계값
    this.pairDownGapMs = 140;
    this.firstTwoTapMaxMs = 380;
    this.twoTapIntervalMs = 520;
    this.secondHoldMs = 650;
    this.holdMoveTolPx = 32;

    // 단일/더블 탭 상태
    this.singleTouches = new Map(); // pointerId -> { x, y, time, itemId }
    this.lastTapTime = 0;
    this.pendingTapTimer = null;
    this.pendingPeekItemId = null;

    // 두 손가락 토글 상태 머신: IDLE -> FIRST_DOWN -> WAIT_SECOND -> SECOND_HOLD
    this.twoTouches = new Map(); // pointerId -> { x, y, time }
    this.toggleState = "IDLE";
    this.firstPairDownTime = 0;
    this.firstTwoUpTime = 0;
    this.holdTimer = null;
    this.waitSecondTimer = null;

    // 멀티터치 잔여 터치 오인식 및 NORMAL 모드 오클릭 방지
    this.multiTouchActive = false;
    this.swallowIds = new Set();
  }

  resetStates(preserveSwallow = true) {
    this._cancelHoldTimer();
    this._cancelWaitSecondTimer();
    this._cancelPendingTap();

    if (preserveSwallow) {
      for (const id of this.twoTouches.keys()) this.swallowIds.add(id);
      for (const id of this.singleTouches.keys()) this.swallowIds.add(id);
    } else {
      this.swallowIds.clear();
    }

    this.toggleState = "IDLE";
    this.firstPairDownTime = 0;
    this.firstTwoUpTime = 0;
    this.lastTapTime = 0;
    this.singleTouches.clear();
    this.twoTouches.clear();
    this.multiTouchActive = false;
  }

  _dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  _cancelHoldTimer() {
    if (this.holdTimer !== null) {
      this._clearTimer(this.holdTimer);
      this.holdTimer = null;
    }
  }

  _cancelWaitSecondTimer() {
    if (this.waitSecondTimer !== null) {
      this._clearTimer(this.waitSecondTimer);
      this.waitSecondTimer = null;
    }
  }

  _cancelPendingTap() {
    if (this.pendingTapTimer !== null) {
      this._clearTimer(this.pendingTapTimer);
      this.pendingTapTimer = null;
      this.pendingPeekItemId = null;
    }
  }

  _completeSecondHold() {
    this.holdTimer = null;
    if (this.toggleState === "SECOND_HOLD" && this.twoTouches.size === 2) {
      this.resetStates(true);
      this.onToggleMode();
    }
  }

  handlePointerDown(id, x, y, itemId = null) {
    const now = this._now();
    this.singleTouches.set(id, { x, y, time: now, itemId });
    this.twoTouches.set(id, { x, y, time: now });

    if (this.twoTouches.size >= 2) {
      this.multiTouchActive = true;
      this._cancelPendingTap();
      this.lastTapTime = 0;
    }

    // 3손가락 이상이면 토글 시퀀스 취소
    if (this.twoTouches.size > 2) {
      this._cancelHoldTimer();
      this._cancelWaitSecondTimer();
      this.toggleState = "IDLE";
      for (const pid of this.twoTouches.keys()) this.swallowIds.add(pid);
      return true;
    }

    // 두 손가락 동시 터치 시 토글 상태 머신 진행
    if (this.twoTouches.size === 2) {
      const entries = Array.from(this.twoTouches.values());
      if (Math.abs(entries[0].time - entries[1].time) <= this.pairDownGapMs) {
        this._cancelWaitSecondTimer();
        for (const pid of this.twoTouches.keys()) this.swallowIds.add(pid);

        if (this.toggleState === "IDLE") {
          this.toggleState = "FIRST_DOWN";
          this.firstPairDownTime = now;
        } else if (this.toggleState === "WAIT_SECOND") {
          if (now - this.firstTwoUpTime <= this.twoTapIntervalMs) {
            this.toggleState = "SECOND_HOLD";
            this._cancelHoldTimer();
            this.holdTimer = this._setTimer(
              () => this._completeSecondHold(),
              this.secondHoldMs
            );
          } else {
            this.toggleState = "FIRST_DOWN";
            this.firstPairDownTime = now;
          }
        }
        return true;
      }
    }

    return this.isReaderMode();
  }

  handlePointerMove(id, x, y) {
    if (
      this.twoTouches.has(id) &&
      (this.toggleState === "FIRST_DOWN" || this.toggleState === "SECOND_HOLD")
    ) {
      const start = this.twoTouches.get(id);
      if (this._dist(start.x, start.y, x, y) > this.holdMoveTolPx) {
        this._cancelHoldTimer();
        this.toggleState = "IDLE";
      }
    }

    return this.swallowIds.has(id) || this.isReaderMode();
  }

  handlePointerCancel(id) {
    this.twoTouches.delete(id);
    this.singleTouches.delete(id);
    this.swallowIds.delete(id);

    if (this.toggleState === "SECOND_HOLD" && this.twoTouches.size < 2) {
      this._cancelHoldTimer();
      this.toggleState = "IDLE";
    }
    if (this.toggleState === "FIRST_DOWN" && this.twoTouches.size === 0) {
      this.toggleState = "IDLE";
    }
    if (this.twoTouches.size === 0) {
      this.multiTouchActive = false;
    }
  }

  handlePointerUp(id, x, y, upItemId = null) {
    const now = this._now();
    const twoInfo = this.twoTouches.get(id) || null;
    const singleInfo = this.singleTouches.get(id) || null;
    this.twoTouches.delete(id);
    this.singleTouches.delete(id);

    const wasSwallowed = this.swallowIds.has(id);
    this.swallowIds.delete(id);

    // 1. 두 손가락 토글 시퀀스 처리
    if (this.toggleState === "FIRST_DOWN") {
      if (this.twoTouches.size === 0) {
        this.multiTouchActive = false;
        const elapsed = now - this.firstPairDownTime;
        const movedOk =
          twoInfo !== null &&
          this._dist(twoInfo.x, twoInfo.y, x, y) <= this.holdMoveTolPx;

        if (elapsed <= this.firstTwoTapMaxMs && movedOk) {
          this.toggleState = "WAIT_SECOND";
          this.firstTwoUpTime = now;
          this._cancelWaitSecondTimer();
          this.waitSecondTimer = this._setTimer(() => {
            this.waitSecondTimer = null;
            if (this.toggleState === "WAIT_SECOND") {
              this.toggleState = "IDLE";
              this.firstTwoUpTime = 0;
            }
          }, this.twoTapIntervalMs);

          // READER 모드에서 두 손가락 1회 탭 시 현재 음성 즉시 정지
          if (this.isReaderMode() && this.onStopSpeech) {
            this.onStopSpeech();
          }
        } else {
          this.toggleState = "IDLE";
        }
      }
      return true;
    }

    if (this.toggleState === "SECOND_HOLD") {
      // 두 손가락 중 한 손가락이라도 먼저 떼면 즉시 홀드 취소
      if (this.twoTouches.size < 2) {
        this._cancelHoldTimer();
        this.toggleState = "IDLE";
      }
      if (this.twoTouches.size === 0) {
        this.multiTouchActive = false;
      }
      return true;
    }

    // 멀티터치 시퀀스 잔여 터치 차단
    if (this.multiTouchActive) {
      if (this.twoTouches.size === 0) {
        this.multiTouchActive = false;
      }
      return wasSwallowed || this.isReaderMode();
    }

    // 토글 완료 직후 떼는 잔여 손가락 차단
    if (wasSwallowed) {
      return true;
    }

    if (!singleInfo || this.twoTouches.size > 0) {
      return this.isReaderMode();
    }

    const dx = x - singleInfo.x;
    const dy = y - singleInfo.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    const dist = this._dist(singleInfo.x, singleInfo.y, x, y);
    const duration = now - singleInfo.time;
    const resolvedItemId = upItemId ?? singleInfo.itemId;

    // 2. READER 모드 제스처 처리
    if (this.isReaderMode()) {
      // 스와이프 판정
      if (absDx >= this.swipeMinDist && absDx > absDy * this.swipeAxisRatio) {
        this._cancelPendingTap();
        this.lastTapTime = 0;
        // TalkBack 표준: 오른쪽 스와이프 -> 다음(next), 왼쪽 스와이프 -> 이전(prev)
        this.onNavigate(dx > 0 ? "next" : "prev");
        return true;
      }

      if (dy >= this.swipeMinDist && absDy > absDx * this.swipeAxisRatio) {
        this._cancelPendingTap();
        this.lastTapTime = 0;
        this.onBack();
        return true;
      }

      // 탭 판정 -> 싱글 탭(다시 읽기: peek) / 더블 탭(선택: select)
      if (dist < this.tapMaxDist && duration <= this.tapMaxDurationMs) {
        if (this.lastTapTime > 0 && now - this.lastTapTime <= this.doubleTapGapMs) {
          this._cancelPendingTap();
          this.lastTapTime = 0;
          // READER 모드 더블 탭은 현재 포커스된 항목을 선택(null 전달 시 screens.js가 focusIndex 사용)
          this.onSelect(null);
        } else {
          this.lastTapTime = now;
          this._cancelPendingTap();
          this.pendingPeekItemId = resolvedItemId;
          this.pendingTapTimer = this._setTimer(() => {
            const peekId = this.pendingPeekItemId;
            this.pendingTapTimer = null;
            this.pendingPeekItemId = null;
            this.lastTapTime = 0;
            if (this.isReaderMode()) {
              this.onPeek(peekId);
            }
          }, this.doubleTapGapMs);
        }
        return true;
      }

      return true;
    }

    // 3. NORMAL 모드 처리 (일반 키오스크: 한 번 터치로 즉시 선택, 아래 스와이프로 뒤로)
    if (dy >= this.swipeMinDist && absDy > absDx * this.swipeAxisRatio) {
      this.onBack();
      return true;
    }

    if (dist < this.tapMaxDist && duration <= this.tapMaxDurationMs) {
      if (resolvedItemId !== null) {
        this.onSelect(resolvedItemId);
        return true;
      }
    }

    return false;
  }
}
