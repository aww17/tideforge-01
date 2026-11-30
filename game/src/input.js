// Input is collected here and handed to the loop one frame at a time. Look and the one-shot actions
// (craft, charm, restart, mute, advance) are consumed with take* methods; held keys and held mouse
// buttons are read as state. The module keeps no game state of its own, so the same code can be
// driven by the real keyboard or by a scripted frame.
//
// Breaking and placing are held, not tapped: a pit is dug by keeping the button down, which matters
// when the tide is a minute away.
//
// A is both strafe-left and the Anchor's forge key, so the two are told apart by length: holding A
// strafes, and a quick tap forges an Anchor (the recipe still has to be affordable, which the game
// checks). WASD walking is unchanged. C forges the Sunstone Pick and V forges Stepstone; the
// building round adds G for the Deepglass Pick, B for Tidewall and N for a Beacon Platform. All six
// are one-shot keys like Z and X.
//
// The hotbar is thirteen slots now. The number row selects the first ten (0 is the tenth), and the
// wheel walks all thirteen, so every forged block is reachable without a menu.

const MOVE_KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  raise: ['KeyF'],
  sprint: ['ShiftLeft', 'ShiftRight'],
};

// Thirteen block slots: the original six, then Tidewall and Stepstone, the three ores, Sunstone,
// the Beacon Platform and the Anchor. Keys 1-9 pick the first nine; 0 picks the tenth (Coldfire);
// the wheel walks all thirteen.
const SLOT_COUNT = 13;
/** A tap shorter than this forges an Anchor; a longer hold is a strafe. */
const ANCHOR_TAP_MS = 200;

export function createInput(canvas) {
  const held = new Set();
  const cleanups = [];
  let lookX = 0;
  let lookY = 0;
  let breakHeld = false;
  let placeHeld = false;
  let slotQueued = -1;
  let currentSlot = 0;
  let craftQueued = null;
  let charmQueued = false;
  let restartQueued = false;
  let muteQueued = false;
  // Space is jump during play: the loop only reads this while a stage-clear card is up.
  let advanceQueued = false;
  let locked = false;
  let aDownAt = 0;

  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  const isHeld = (codes) => codes.some((code) => held.has(code));

  function releaseMouse() {
    breakHeld = false;
    placeHeld = false;
  }

  on(window, 'keydown', (event) => {
    if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;
    if (event.code === 'KeyR') restartQueued = true;
    if (event.code === 'KeyM') muteQueued = true;
    if (event.code === 'Enter' || event.code === 'NumpadEnter') advanceQueued = true;
    if (event.code === 'KeyZ') craftQueued = 'sunstone';
    if (event.code === 'KeyX') craftQueued = 'charm';
    if (event.code === 'KeyC') craftQueued = 'pick';
    if (event.code === 'KeyV') craftQueued = 'stepstone';
    if (event.code === 'KeyG') craftQueued = 'deepglass';
    if (event.code === 'KeyB') craftQueued = 'tidewall';
    if (event.code === 'KeyN') craftQueued = 'platform';
    if (event.code === 'KeyA') aDownAt = performance.now();
    if (event.code === 'KeyT') charmQueued = true;
    // Both rows of digits select a hotbar slot: a laptop's number row and a desk keyboard's pad.
    // 0 is the tenth slot (the Anchor), so a full hotbar never needs the wheel.
    const digit = /^(?:Digit|Numpad)([1-9]|0)$/.exec(event.code);
    if (digit) {
      currentSlot = digit[1] === '0' ? SLOT_COUNT - 1 : Number(digit[1]) - 1;
      slotQueued = currentSlot;
    }
  });

  on(window, 'keyup', (event) => {
    held.delete(event.code);
    // A tap of A forges an Anchor; holding A was a strafe and is left alone.
    if (event.code === 'KeyA' && aDownAt > 0) {
      if (performance.now() - aDownAt <= ANCHOR_TAP_MS) craftQueued = 'anchor';
      aDownAt = 0;
    }
  });

  on(window, 'blur', () => {
    held.clear();
    advanceQueued = false;
    // A window that loses focus mid-press does not get to forge an Anchor on its way out.
    aDownAt = 0;
    releaseMouse();
  });

  on(canvas, 'mousedown', (event) => {
    if (!locked) return;
    if (event.button === 0) breakHeld = true;
    if (event.button === 2) placeHeld = true;
  });

  on(window, 'mouseup', releaseMouse);
  on(window, 'contextmenu', (event) => event.preventDefault());

  on(window, 'mousemove', (event) => {
    if (!locked) return;
    lookX += event.movementX || 0;
    lookY += event.movementY || 0;
  });

  on(window, 'wheel', (event) => {
    if (!locked) return;
    const direction = Math.sign(event.deltaY);
    if (direction !== 0) {
      currentSlot = (currentSlot + direction + SLOT_COUNT) % SLOT_COUNT;
      slotQueued = currentSlot;
    }
    event.preventDefault();
  }, { passive: false });

  on(document, 'pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) releaseMouse();
  });

  return {
    dispose() {
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
    },
    get locked() {
      return locked;
    },
    lock() {
      if (locked || !canvas.requestPointerLock) return;
      // Chrome returns a promise here and rejects it if the canvas is not ready yet; a rejected lock
      // is not a game error, so it is caught rather than left as an unhandled rejection.
      const request = canvas.requestPointerLock();
      if (request && typeof request.catch === 'function') request.catch(() => {});
    },
    unlock() {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    },
    move() {
      return {
        forward: (isHeld(MOVE_KEYS.forward) ? 1 : 0) - (isHeld(MOVE_KEYS.back) ? 1 : 0),
        strafe: (isHeld(MOVE_KEYS.right) ? 1 : 0) - (isHeld(MOVE_KEYS.left) ? 1 : 0),
      };
    },
    jump() {
      return isHeld(MOVE_KEYS.jump);
    },
    sprint() {
      return isHeld(MOVE_KEYS.sprint);
    },
    raise() {
      return isHeld(MOVE_KEYS.raise);
    },
    /** True while a bound mouse button is down; the game applies its own repeat rate. */
    get breaking() {
      return breakHeld;
    },
    get placing() {
      return placeHeld;
    },
    takeLook() {
      const look = { x: lookX, y: lookY };
      lookX = 0;
      lookY = 0;
      return look;
    },
    takeSlot() {
      const value = slotQueued;
      slotQueued = -1;
      return value;
    },
    takeCraft() {
      const value = craftQueued;
      craftQueued = null;
      return value;
    },
    takeCharm() {
      const value = charmQueued;
      charmQueued = false;
      return value;
    },
    takeRestart() {
      const value = restartQueued;
      restartQueued = false;
      return value;
    },
    takeAdvance() {
      const value = advanceQueued;
      advanceQueued = false;
      return value;
    },
    takeMute() {
      const value = muteQueued;
      muteQueued = false;
      return value;
    },
  };
}
