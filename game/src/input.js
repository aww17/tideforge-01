// Keyboard, mouse look with pointer lock, and the click edits. The loop asks for what happened since
// the last frame and the input keeps no game state, so a screenshot scene can drive the same code.

const KEY_CODES = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
};

export function createInput(canvas) {
  const held = new Set();
  let lookX = 0;
  let lookY = 0;
  let breakClicked = false;
  let placeClicked = false;
  let slot = -1;
  let restart = false;
  let mute = false;
  let locked = false;
  const listeners = [];

  const on = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };

  on(window, 'keydown', (event) => {
    if (event.code === 'Space') event.preventDefault();
    held.add(event.code);
    if (event.code === 'KeyR') restart = true;
    if (event.code === 'KeyM') mute = true;
    const digit = /^Digit([1-6])$/.exec(event.code);
    if (digit) slot = Number(digit[1]) - 1;
  });
  on(window, 'keyup', (event) => {
    held.delete(event.code);
  });
  on(window, 'blur', () => held.clear());

  on(canvas, 'mousedown', (event) => {
    if (!locked) return;
    if (event.button === 0) breakClicked = true;
    if (event.button === 2) placeClicked = true;
  });
  on(canvas, 'contextmenu', (event) => event.preventDefault());
  on(window, 'mousemove', (event) => {
    if (!locked) return;
    lookX += event.movementX || 0;
    lookY += event.movementY || 0;
  });
  on(window, 'wheel', (event) => {
    if (!locked) return;
    const dir = Math.sign(event.deltaY);
    if (dir !== 0) slot = ((slot < 0 ? 0 : slot) + dir + 6) % 6;
    event.preventDefault();
  }, { passive: false });

  const onLockChange = () => {
    locked = document.pointerLockElement === canvas;
  };
  on(document, 'pointerlockchange', onLockChange);

  return {
    dispose() {
      for (const remove of listeners) remove();
      listeners.length = 0;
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
      const forward = (KEY_CODES.forward.some((code) => held.has(code)) ? 1 : 0)
        - (KEY_CODES.back.some((code) => held.has(code)) ? 1 : 0);
      const strafe = (KEY_CODES.right.some((code) => held.has(code)) ? 1 : 0)
        - (KEY_CODES.left.some((code) => held.has(code)) ? 1 : 0);
      return { forward, strafe };
    },
    jump() {
      return KEY_CODES.jump.some((code) => held.has(code));
    },
    takeLook() {
      const look = { x: lookX, y: lookY };
      lookX = 0;
      lookY = 0;
      return look;
    },
    takeBreak() {
      const value = breakClicked;
      breakClicked = false;
      return value;
    },
    takePlace() {
      const value = placeClicked;
      placeClicked = false;
      return value;
    },
    takeSlot() {
      const value = slot;
      slot = -1;
      return value;
    },
    takeRestart() {
      const value = restart;
      restart = false;
      return value;
    },
    takeMute() {
      const value = mute;
      mute = false;
      return value;
    },
  };
}
