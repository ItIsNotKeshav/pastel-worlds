/**
 * Unified input: keyboard + mouse (pointer lock, with drag fallback) on desktop,
 * a floating thumb joystick + drag-to-look on touch screens.
 */
export interface InputFrame {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  sprint: boolean;
  jump: boolean;
  interact: boolean;
  recenter: boolean;
  touchLook: boolean;
}

export class Input {
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private jumpQ = false;
  private interactQ = false;
  private recenterQ = false;
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private dragMouse = false;
  private lastTouchLook = false;
  enabled = false;
  mouseSens = 0.0022;
  touchSens = 0.0058;
  onMute?: () => void;
  onStyle?: () => void;
  onEscape?: () => void;

  constructor(
    private surface: HTMLElement,
    private joyBase: HTMLElement,
    private joyKnob: HTMLElement,
  ) {
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', this.mousemove);
    surface.addEventListener('pointerdown', this.pdown);
    window.addEventListener('pointermove', this.pmove, { passive: true });
    window.addEventListener('pointerup', this.pup);
    window.addEventListener('pointercancel', this.pup);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get locked() {
    return document.pointerLockElement === this.surface;
  }

  requestLock() {
    try {
      const p = (this.surface as any).requestPointerLock?.({ unadjustedMovement: true });
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          try {
            (this.surface as any).requestPointerLock?.();
          } catch {}
        });
      }
    } catch {
      try {
        (this.surface as any).requestPointerLock?.();
      } catch {}
    }
  }

  pressJump() {
    this.jumpQ = true;
  }
  pressInteract() {
    this.interactQ = true;
  }
  pressRecenter() {
    this.recenterQ = true;
  }

  private keydown = (e: KeyboardEvent) => {
    if (!this.enabled) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const c = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(c);
    if (c === 'Space') this.jumpQ = true;
    if (c === 'KeyE' || c === 'Enter' || c === 'KeyF') this.interactQ = true;
    if (c === 'KeyR') this.recenterQ = true;
    if (c === 'KeyM') this.onMute?.();
    if (c === 'KeyT') this.onStyle?.();
  };

  private keyup = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private mousemove = (e: MouseEvent) => {
    if (!this.enabled) return;
    if (this.locked) {
      // guard against the occasional huge jump some browsers report
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      this.lookX += e.movementX * this.mouseSens;
      this.lookY += e.movementY * this.mouseSens;
    }
  };

  private pdown = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (!this.locked) {
        this.dragMouse = true;
        this.lookLast = { x: e.clientX, y: e.clientY };
      }
      return;
    }
    e.preventDefault();
    const w = window.innerWidth;
    if (e.clientX < w * 0.45 && this.joyId === null) {
      this.joyId = e.pointerId;
      this.joyOrigin = { x: e.clientX, y: e.clientY };
      this.joy = { x: 0, y: 0 };
      this.showJoy(e.clientX, e.clientY);
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
    }
  };

  private pmove = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (this.dragMouse && !this.locked) {
        this.lookX += (e.clientX - this.lookLast.x) * this.mouseSens * 1.4;
        this.lookY += (e.clientY - this.lookLast.y) * this.mouseSens * 1.4;
        this.lookLast = { x: e.clientX, y: e.clientY };
      }
      return;
    }
    if (e.pointerId === this.joyId) {
      const R = 56;
      let dx = e.clientX - this.joyOrigin.x;
      let dy = e.clientY - this.joyOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > R) {
        // let the base follow the thumb so you never run out of stick
        const pull = len - R;
        this.joyOrigin.x += (dx / len) * pull;
        this.joyOrigin.y += (dy / len) * pull;
        dx = e.clientX - this.joyOrigin.x;
        dy = e.clientY - this.joyOrigin.y;
        this.joyBase.style.transform = `translate(${this.joyOrigin.x}px, ${this.joyOrigin.y}px)`;
      }
      this.joy = { x: dx / R, y: dy / R };
      this.joyKnob.style.transform = `translate(${this.joyOrigin.x + dx}px, ${this.joyOrigin.y + dy}px)`;
    } else if (e.pointerId === this.lookId) {
      this.lookX += (e.clientX - this.lookLast.x) * this.touchSens;
      this.lookY += (e.clientY - this.lookLast.y) * this.touchSens;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.lastTouchLook = true;
    }
  };

  private pup = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      this.dragMouse = false;
      return;
    }
    if (e.pointerId === this.joyId) {
      this.joyId = null;
      this.joy = { x: 0, y: 0 };
      this.hideJoy();
    }
    if (e.pointerId === this.lookId) this.lookId = null;
  };

  private showJoy(x: number, y: number) {
    this.joyBase.style.transform = `translate(${x}px, ${y}px)`;
    this.joyKnob.style.transform = `translate(${x}px, ${y}px)`;
    this.joyBase.classList.add('on');
    this.joyKnob.classList.add('on');
  }

  private hideJoy() {
    this.joyBase.classList.remove('on');
    this.joyKnob.classList.remove('on');
  }

  frame(): InputFrame {
    const k = this.keys;
    let mx = 0, my = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) my += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    let sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.joyId !== null) {
      const len = Math.hypot(this.joy.x, this.joy.y);
      const dead = 0.12;
      if (len > dead) {
        const s = Math.min(1, (len - dead) / (1 - dead)) / len;
        mx = this.joy.x * s;
        my = -this.joy.y * s;
        if (len > 0.95) sprint = true;
      }
    }
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const f: InputFrame = {
      moveX: mx,
      moveY: my,
      lookX: this.lookX,
      lookY: this.lookY,
      sprint,
      jump: this.jumpQ,
      interact: this.interactQ,
      recenter: this.recenterQ,
      touchLook: this.lastTouchLook,
    };
    this.lookX = this.lookY = 0;
    this.jumpQ = this.interactQ = this.recenterQ = false;
    return f;
  }

  release() {
    this.keys.clear();
    this.joyId = this.lookId = null;
    this.joy = { x: 0, y: 0 };
    this.hideJoy();
    this.dragMouse = false;
  }
}
