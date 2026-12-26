import { WORLD_W, type Layout } from './layout';
import type { InputFrame } from './game/sim';

export interface PadHit {
  x: number;
  y: number;
  unlocked: boolean;
}

export interface StickView {
  baseX: number;
  baseY: number;
  curX: number;
  curY: number;
}

interface Stick extends StickView {
  id: number;
}

interface PendingPad {
  id: number;
  padIndex: number;
  startX: number;
  startY: number;
  isMouse: boolean;
}

const STICK_RADIUS = 44;
const PAD_TAP_RADIUS = 37;
const DRAG_START = 13;

export class InputManager {
  enabled = false;
  /** Called before a pad tap is accepted. Return false to reject without
   *  disturbing any active sticks or keys (e.g. a locked pad). */
  validatePadTap: (padIndex: number) => boolean = () => true;
  onPadTap: (padIndex: number) => void = () => {};
  usedMove = false;
  usedAim = false;
  usedBuild = false;
  usedKeyboard = false;
  pads: PadHit[] = [];

  private layout: Layout;
  private moveStick: Stick | null = null;
  private aimStick: Stick | null = null;
  private pendingPad: PendingPad | null = null;
  private keys = new Set<string>();
  private mouse = { x: 0, y: 0, active: false, down: false };
  private mouseAimActive = false;

  constructor(private canvas: HTMLCanvasElement, layout: Layout) {
    this.layout = layout;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
  }

  reset(): void {
    this.moveStick = null;
    this.aimStick = null;
    this.pendingPad = null;
    this.keys.clear();
    this.mouse.down = false;
    this.mouseAimActive = false;
  }

  resetHints(): void {
    this.usedMove = false;
    this.usedAim = false;
    this.usedBuild = false;
    this.usedKeyboard = false;
  }

  getSticks(): { move: StickView | null; aim: StickView | null } {
    const clone = (s: Stick | null): StickView | null =>
      s ? { baseX: s.baseX, baseY: s.baseY, curX: s.curX, curY: s.curY } : null;
    return { move: clone(this.moveStick), aim: clone(this.aimStick) };
  }

  hasTouchSticks(): boolean {
    return !!(this.moveStick || this.aimStick);
  }

  private toLogical(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / Math.max(1, r.width)) * WORLD_W,
      y: ((e.clientY - r.top) / Math.max(1, r.height)) * this.layout.logicalH,
    };
  }

  private padAt(pt: { x: number; y: number }): number {
    const wx = pt.x;
    const wy = pt.y - this.layout.worldOffsetY;
    let best = -1;
    let bestD = PAD_TAP_RADIUS * PAD_TAP_RADIUS;
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      const dx = p.x - wx;
      const dy = p.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD) { bestD = d2; best = i; }
    }
    return best;
  }

  private beginStick(id: number, pt: { x: number; y: number }): void {
    const side = pt.x < WORLD_W / 2 ? 'move' : 'aim';
    if (side === 'move') {
      if (this.moveStick) return;
      this.moveStick = { id, baseX: pt.x, baseY: pt.y, curX: pt.x, curY: pt.y };
      this.usedMove = true;
    } else {
      if (this.aimStick) return;
      this.aimStick = { id, baseX: pt.x, baseY: pt.y, curX: pt.x, curY: pt.y };
      this.usedAim = true;
    }
  }

  private updateStick(stick: Stick, pt: { x: number; y: number }): void {
    let dx = pt.x - stick.baseX;
    let dy = pt.y - stick.baseY;
    const d = Math.hypot(dx, dy);
    if (d > STICK_RADIUS) {
      dx = (dx / d) * STICK_RADIUS;
      dy = (dy / d) * STICK_RADIUS;
    }
    stick.curX = stick.baseX + dx;
    stick.curY = stick.baseY + dy;
  }

  private clearPointer(id: number): void {
    if (this.moveStick?.id === id) this.moveStick = null;
    if (this.aimStick?.id === id) this.aimStick = null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const pt = this.toLogical(e);
    if (e.pointerType === 'mouse') {
      this.mouse.x = pt.x;
      this.mouse.y = pt.y;
      this.mouse.active = true;
    }
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }

    const padIndex = this.padAt(pt);
    if (padIndex >= 0) {
      this.pendingPad = {
        id: e.pointerId, padIndex, startX: pt.x, startY: pt.y, isMouse: e.pointerType === 'mouse',
      };
      return;
    }
    if (e.pointerType === 'mouse') {
      this.mouse.down = true;
      this.usedAim = true;
      return;
    }
    this.beginStick(e.pointerId, pt);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const pt = this.toLogical(e);
    if (e.pointerType === 'mouse') {
      this.mouse.x = pt.x;
      this.mouse.y = pt.y;
      this.mouse.active = true;
    }
    if (!this.enabled) return;

    if (this.pendingPad && this.pendingPad.id === e.pointerId) {
      const dx = pt.x - this.pendingPad.startX;
      const dy = pt.y - this.pendingPad.startY;
      if (Math.hypot(dx, dy) > DRAG_START) {
        const start = { x: this.pendingPad.startX, y: this.pendingPad.startY };
        const isMouse = this.pendingPad.isMouse;
        this.pendingPad = null;
        if (isMouse) {
          this.mouse.down = true;
          this.usedAim = true;
        } else {
          // The finger started on a pad but is clearly dragging: convert it
          // into a floating stick anchored at the original touch point.
          this.beginStick(e.pointerId, start);
          const stick = this.moveStick?.id === e.pointerId ? this.moveStick
            : this.aimStick?.id === e.pointerId ? this.aimStick : null;
          if (stick) this.updateStick(stick, pt);
        }
      }
      return;
    }
    if (this.moveStick?.id === e.pointerId) { this.updateStick(this.moveStick, pt); return; }
    if (this.aimStick?.id === e.pointerId) { this.updateStick(this.aimStick, pt); return; }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const wasPending = this.pendingPad && this.pendingPad.id === e.pointerId ? this.pendingPad : null;
    if (this.enabled) {
      if (wasPending) {
        this.pendingPad = null;
        this.inputPadTap(wasPending.padIndex);
      } else {
        this.clearPointer(e.pointerId);
      }
      if (e.pointerType === 'mouse') this.mouse.down = false;
    }
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.pendingPad?.id === e.pointerId) this.pendingPad = null;
    this.clearPointer(e.pointerId);
    if (e.pointerType === 'mouse') this.mouse.down = false;
  };

  private onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.mouse.active = false;
      this.mouseAimActive = false;
    }
  };

  private inputPadTap(padIndex: number): void {
    const pad = this.pads[padIndex];
    if (!pad) return;
    // Reject locked pads before resetting, so a rejected tap never cancels a
    // held movement stick or keyboard input.
    if (!this.validatePadTap(padIndex)) return;
    this.usedBuild = true;
    this.reset();
    this.onPadTap(padIndex);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const code = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      this.keys.add(code);
      this.usedKeyboard = true;
      this.usedMove = true;
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouse.down = false;
    this.mouse.active = false;
    this.pendingPad = null;
    this.moveStick = null;
    this.aimStick = null;
  };

  getFrame(playerX: number, playerY: number): InputFrame {
    let kx = 0, ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;
    const kl = Math.hypot(kx, ky);
    if (kl > 1) { kx /= kl; ky /= kl; }

    let mx = kx, my = ky;
    if (this.moveStick) {
      let dx = (this.moveStick.curX - this.moveStick.baseX) / STICK_RADIUS;
      let dy = (this.moveStick.curY - this.moveStick.baseY) / STICK_RADIUS;
      const mag = Math.hypot(dx, dy);
      if (mag > 0.14) {
        const scaled = Math.min(1, mag) / mag;
        mx = dx * scaled;
        my = dy * scaled;
      }
    }

    let aimActive = false;
    let aimX = 1, aimY = 0;
    if (this.aimStick) {
      const dx = (this.aimStick.curX - this.aimStick.baseX) / STICK_RADIUS;
      const dy = (this.aimStick.curY - this.aimStick.baseY) / STICK_RADIUS;
      const mag = Math.hypot(dx, dy);
      if (mag > 0.22) {
        aimActive = true;
        aimX = dx / mag;
        aimY = dy / mag;
      }
    } else if (this.mouse.active && this.mouse.down) {
      const wx = this.mouse.x;
      const wy = this.mouse.y - this.layout.worldOffsetY;
      const dx = wx - playerX;
      const dy = wy - playerY;
      const mag = Math.hypot(dx, dy);
      if (mag > 8) {
        aimActive = true;
        aimX = dx / mag;
        aimY = dy / mag;
        this.mouseAimActive = true;
      }
    }
    return { moveX: mx, moveY: my, aimX, aimY, aimActive };
  }
}
