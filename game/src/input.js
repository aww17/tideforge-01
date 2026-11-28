// Input is collected here and handed to the loop one frame at a time. Look and click are consumed
// with take* methods, held keys are read as state; the module keeps no game state of its own, so
// the same code can be driven by the real keyboard or by a scripted frame.

const MOVE_KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
};

const SLOT_COUNT = 6;

export function createInput(canvas) {
  const held = new Set();
  const cleanups = [];
  let lookX = 0;
  let lookY = 0;
  let breakQueued = false;
  let placeQueued = false;
  let slotQueued = -1;
  let restartQueued = false;
  let muteQueued = false;
  let locked = false;

  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  const isHeld = (codes) => codes.some((code) => held.has(code));

  on(window, 'keydown', (event) => {
    if (event.code === 'Space') event.preventDefault();
    held.add(event.code);
    if (event.code === 'KeyR') restartQueued = true;
    if (event.code === 'KeyM') muteQueued = true;
    const digit = /^Digit([1-6])$/.exec(event.code);
    if (digit) slotQueued = Number(digit[1]) - 1;
  });

  on(window, 'keyup', (event) => {
    held.delete(event.code);
  });

  on(window, 'blur', () => held.clear());

  on(canvas, 'mousedown', (event) => {
    if (!locked) return;
    if (event.button === 0) breakQueued = true;
    if (event.button === 2) placeQueued = true;
  });

  on(canvas, 'contextmenu', (event) => event.preventDefault());

  on(window, 'mousemove', (event) => {
    if (!locked) return;
    lookX += event.movementX || 0;
    lookY += event.movementY || 0;
  });

  on(window, 'wheel', (event) => {
    if (!locked) return;
    const direction = Math.sign(event.deltaY);
    if (direction !== 0) {
      const base = slotQueued < 0 ? 0 : slotQueued;
      slotQueued = (base + direction + SLOT_COUNT) % SLOT_COUNT;
    }
    event.preventDefault();
  }, { passive: false });

  on(document, 'pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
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
      if (!locked && canvas.requestPointerLock) canvas.requestPointerLock();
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
    takeLook() {
      const look = { x: lookX, y: lookY };
      lookX = 0;
      lookY = 0;
      return look;
    },
    takeBreak() {
      const value = breakQueued;
      breakQueued = false;
      return value;
    },
    takePlace() {
      const value = placeQueued;
      placeQueued = false;
      return value;
    },
    takeSlot() {
      const value = slotQueued;
      slotQueued = -1;
      return value;
    },
    takeRestart() {
      const value = restartQueued;
      restartQueued = false;
      return value;
    },
    takeMute() {
      const value = muteQueued;
      muteQueued = false;
      return value;
    },
  };
}
