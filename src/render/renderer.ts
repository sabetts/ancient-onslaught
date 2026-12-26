// Canvas 2D renderer: battlefield, units, projectiles, particles, readouts,
// touch hints and banners. Reads the simulation; never mutates it.

import {
  ENEMIES, PAD_DEFS, TOWERS,
} from '../game/defs';
import { ROAD } from '../game/path';
import {
  currentBoss, towerAtPad, towerStats, type Enemy, type GameState, type SimEvent,
} from '../game/sim';
import type { Layout } from '../layout';
import { WORLD_H, WORLD_W } from '../layout';
import type { StickView } from '../input';
import { BRAZIERS, buildBackground } from './background';
import { getSprites, OUTLINE, type Sprite } from './sprites';
import { drawPadBase, drawTowerGraphic, renderTowerIcon } from './towerArt';
import type { TowerKey } from '../game/defs';

export { renderTowerIcon };

const DISPLAY = '"Lilita One", "Arial Black", Impact, sans-serif';
const BODY = '"Nunito", "Trebuchet MS", sans-serif';
const RS = 2; // cached sprite fonts etc. are drawn using browser scaling

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; size: number; color: string;
  gravity: number; drag: number; kind: 'dot' | 'spark' | 'shard' | 'glow';
  add: boolean; rot: number; vr: number;
}

interface RingFx {
  x: number; y: number; r0: number; r1: number; life: number; maxLife: number;
  color: string; width: number; add: boolean;
}

interface BeamFx {
  pts: Array<{ x: number; y: number }>;
  life: number; maxLife: number; color: string; width: number; add: boolean;
  jagged: boolean;
}

interface FloatText {
  text: string; x: number; y: number; vy: number;
  life: number; maxLife: number; color: string; size: number;
  stroke: string; pop: boolean; screen: boolean;
}

interface CoinFx {
  sx: number; sy: number; tx: number; ty: number;
  delay: number; age: number; dur: number; spin: number; size: number;
}

interface CenterText {
  kind: 'combo' | 'boss' | 'wrath' | 'clear' | 'info';
  text: string; sub: string; life: number; maxLife: number; color: string;
}

interface Banner {
  text: string; sub: string; timer: number; maxTimer: number; boss: boolean;
}

interface Firefly {
  x: number; y: number; phase: number; speed: number; amp: number; r: number;
}

export interface HintsState {
  move: boolean;
  aim: boolean;
  build: boolean;
  touch: boolean;
}

export interface RenderUI {
  hero: 'king' | 'queen';
  selectedPad: number | null;
  sticks: { move: StickView | null; aim: StickView | null };
  hints: HintsState | null;
  reducedShake: boolean;
  /** Tower type whose level-1 range ring is previewed on an empty pad. */
  previewTower: TowerKey | null;
}

const MAX_PARTICLES = 680;
const MAX_FLOATS = 76;
const MAX_COINS = 80;
const MAX_RINGS = 60;
const MAX_BEAMS = 40;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function displayNum(n: number): string {
  const r = Math.max(1, Math.round(n));
  return r >= 10000 ? r.toLocaleString('en-US') : String(r);
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private layout: Layout = { logicalH: 960, worldOffsetY: 0, scale: 1, renderScale: 1 };
  private rs = 1;
  private background: HTMLCanvasElement | null = null;
  private sprites = getSprites();
  private time = 0;

  private particles: Particle[] = [];
  private rings: RingFx[] = [];
  private beams: BeamFx[] = [];
  private floats: FloatText[] = [];
  private coins: CoinFx[] = [];
  private centers: CenterText[] = [];
  private banner: Banner | null = null;
  private flashAlpha = 0;
  private flashColor = '#fff6d8';
  private hurtFlash = 0;
  private shake = 0;
  private fireflies: Firefly[] = [];
  private fireflyTimer = 0;
  /** Last rendered rider position (world coords), used for HUD-less event FX. */
  private playerXHint = 270;
  private playerYHint = 600;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser.');
    this.ctx = ctx;
    for (let i = 0; i < 24; i++) {
      this.fireflies.push({
        x: rand(20, WORLD_W - 20), y: rand(110, 850), phase: rand(0, 7),
        speed: rand(0.3, 0.9), amp: rand(6, 20), r: rand(1, 2.2),
      });
    }
  }

  resize(layout: Layout): void {
    this.layout = layout;
    this.rs = layout.renderScale;
    this.canvas.width = Math.ceil(WORLD_W * this.rs);
    this.canvas.height = Math.ceil(layout.logicalH * this.rs);
    this.canvas.style.width = `${WORLD_W}px`;
    this.canvas.style.height = `${layout.logicalH}px`;
    this.background = buildBackground(layout);
  }

  resetFx(): void {
    this.particles = [];
    this.rings = [];
    this.beams = [];
    this.floats = [];
    this.coins = [];
    this.centers = [];
    this.banner = null;
    this.flashAlpha = 0;
    this.hurtFlash = 0;
    this.shake = 0;
    this.time = 0;
  }

  // -----------------------------------------------------------------------
  // Spawn helpers
  // -----------------------------------------------------------------------

  private addShake(amount: number): void {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  private addParticle(p: Partial<Particle> & { x: number; y: number }): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      vx: 0, vy: 0, life: 0.5, maxLife: 0.5, size: 3, color: '#fff',
      gravity: 0, drag: 2, kind: 'dot', add: false, rot: 0, vr: 0, ...p,
    });
  }

  private burst(
    x: number, y: number, count: number, colors: string[],
    opts: {
      speed?: [number, number]; size?: [number, number]; life?: [number, number];
      gravity?: number; drag?: number; kind?: Particle['kind']; add?: boolean;
      angle?: number; arc?: number;
    } = {},
  ): void {
    const speed = opts.speed ?? [40, 200];
    const size = opts.size ?? [2, 5];
    const life = opts.life ?? [0.3, 0.7];
    for (let i = 0; i < count; i++) {
      const ang = opts.angle != null
        ? opts.angle + rand(-(opts.arc ?? 0.6), opts.arc ?? 0.6)
        : rand(0, Math.PI * 2);
      const sp = rand(speed[0], speed[1]);
      const lf = rand(life[0], life[1]);
      this.addParticle({
        x: x + rand(-3, 3), y: y + rand(-3, 3),
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        life: lf, maxLife: lf, size: rand(size[0], size[1]),
        color: pick(colors), gravity: opts.gravity ?? 0, drag: opts.drag ?? 2.2,
        kind: opts.kind ?? 'dot', add: opts.add ?? false,
        rot: rand(0, 7), vr: rand(-8, 8),
      });
    }
  }

  private addRing(x: number, y: number, r0: number, r1: number, life: number, color: string, width = 3, add = true): void {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, r0, r1, life, maxLife: life, color, width, add });
  }

  private addBeam(pts: Array<{ x: number; y: number }>, life: number, color: string, width: number, add = true, jagged = false): void {
    if (this.beams.length >= MAX_BEAMS) this.beams.shift();
    this.beams.push({ pts, life, maxLife: life, color, width, add, jagged });
  }

  private addFloat(text: string, x: number, y: number, color: string, size: number, opts: { stroke?: string; pop?: boolean; life?: number; vy?: number; screen?: boolean } = {}): void {
    if (this.floats.length >= MAX_FLOATS) this.floats.shift();
    const life = opts.life ?? 0.72;
    this.floats.push({
      text, x, y, vy: opts.vy ?? -46, life, maxLife: life, color, size,
      stroke: opts.stroke ?? '#1a1126', pop: opts.pop ?? false, screen: opts.screen ?? false,
    });
  }

  private addCoins(x: number, y: number, count: number): void {
    // x,y are world coordinates; convert to logical shell coordinates.
    const sx0 = x;
    const sy0 = y + this.layout.worldOffsetY;
    for (let i = 0; i < count; i++) {
      if (this.coins.length >= MAX_COINS) this.coins.shift();
      this.coins.push({
        sx: sx0 + rand(-12, 12), sy: sy0 + rand(-10, 10),
        tx: 452 + rand(-14, 14), ty: 25 + rand(-5, 5),
        delay: rand(0, 0.14), age: 0, dur: rand(0.42, 0.65),
        spin: rand(0, 6), size: rand(4.4, 6.4),
      });
    }
  }

  private setCenter(kind: CenterText['kind'], text: string, sub: string, color: string, life: number): void {
    this.centers = this.centers.filter((c) => c.kind !== kind);
    this.centers.push({ kind, text, sub, life, maxLife: life, color });
  }

  // -----------------------------------------------------------------------
  // Events → juice
  // -----------------------------------------------------------------------

  handleEvents(events: SimEvent[]): void {
    for (const e of events) this.handleEvent(e);
  }

  private handleEvent(e: SimEvent): void {
    switch (e.type) {
      case 'playerShoot': {
        const mx = e.x + Math.cos(e.angle) * 26;
        const my = e.y - 8 + Math.sin(e.angle) * 26;
        this.burst(mx, my, 2, ['#ffe680', '#fff6d0'], {
          speed: [30, 110], size: [1.4, 3], life: [0.08, 0.18], kind: 'glow', add: true, angle: e.angle, arc: 0.7,
        });
        this.addRing(mx, my, 2, 10, 0.12, '#ffe27a', 2);
        break;
      }
      case 'enemyHit': {
        if (e.source === 'wrath' && !e.boss) break;
        const colors = e.source === 'player' ? ['#ffe680', '#fff3c4']
          : e.source === 'splash' ? ['#ffb347', '#ff7a2a']
          : e.source === 'wrath' ? ['#ffd700', '#fff3b0']
          : ['#ffffff', '#cfd8ea'];
        if (e.source !== 'wrath') {
          this.burst(e.x, e.y, e.source === 'player' ? 3 : 1, colors, {
            speed: [30, 130], size: [1.2, 2.8], life: [0.12, 0.3], kind: 'spark', add: true, angle: -Math.PI / 2, arc: 2,
          });
        }
        const show = e.boss || (e.elite && Math.random() < 0.75) || e.source === 'player' || e.source === 'splash' || e.source === 'wrath'
          ? true : Math.random() < 0.36;
        if (show) {
          const col = e.source === 'player' ? '#ffe680' : e.source === 'splash' ? '#ffb04a'
            : e.source === 'wrath' ? '#ffd94a' : e.elite ? '#ffffff' : '#e8eefc';
          this.addFloat(
            displayNum(e.amount), e.x + rand(-7, 7), e.y - rand(0, 6), col,
            e.boss ? 26 : e.elite ? 20 : e.source === 'player' ? 18 : 15,
            { pop: e.source === 'player' || e.boss || e.source === 'wrath' },
          );
        }
        break;
      }
      case 'enemyKilled': {
        const def = ENEMIES[e.kind];
        const scale = e.boss ? 3.4 : e.elite ? 1.7 : 1;
        this.burst(e.x, e.y, Math.round(8 * scale), [def.gore, def.gore2, '#2a1a33'], {
          speed: [50 * scale, 230 * scale], size: [2 * Math.sqrt(scale), 5.5 * Math.sqrt(scale)],
          life: [0.3, 0.7], gravity: 240, drag: 1.8, kind: 'shard',
        });
        this.burst(e.x, e.y, Math.round(3 * scale), ['#fff2c8', def.gore2], {
          speed: [20, 120], size: [4, 9], life: [0.18, 0.36], kind: 'glow', add: true,
        });
        this.addRing(e.x, e.y, 5, e.boss ? 115 : e.elite ? 46 : 24, e.boss ? 0.55 : 0.26, def.gore2, e.boss ? 6 : 2.4);
        const coinCount = clamp(Math.round(e.coins >= 6 ? 5 : e.coins >= 2 ? 3 : 1), 1, 6);
        this.addCoins(e.x, e.y - 6, e.boss ? 12 : e.elite ? 5 : coinCount);
        if (e.elite) this.addShake(0.08);
        if (e.source === 'wrath' && !e.boss) {
          this.burst(e.x, e.y, 4, ['#ffd94a', '#fff2b0'], {
            speed: [40, 190], size: [1.6, 3.8], life: [0.25, 0.5], kind: 'spark', add: true,
          });
        }
        break;
      }
      case 'boltBounce': {
        this.addBeam([{ x: e.fromX, y: e.fromY }, { x: e.toX, y: e.toY }], 0.13, '#ffe27a', 2.2, true);
        this.addRing(e.fromX, e.fromY, 2, 13, 0.16, '#fff0b0', 2);
        break;
      }
      case 'playerHit': {
        this.hurtFlash = 1;
        this.addShake(0.55);
        this.flashColor = '#ff3b4e';
        this.flashAlpha = Math.max(this.flashAlpha, 0.13);
        this.burst(e.x, e.y - 8, 10, ['#ff5d6c', '#ffd0d6', '#8a1e33'], {
          speed: [60, 220], size: [2, 4.5], life: [0.25, 0.55], kind: 'spark', add: false,
        });
        this.addFloat(`-${e.damage} CROWN`, e.x, e.y - 36, '#ff7a86', 20, { pop: true, life: 0.95, vy: -32 });
        break;
      }
      case 'heal': {
        this.addFloat(`+${e.amount} CROWN`, e.x, e.y, '#8effb2', 21, { pop: true, life: 1.0, vy: -36 });
        this.addRing(e.x, e.y + 10, 8, 42, 0.45, '#8effb2', 3);
        this.burst(e.x, e.y + 8, 8, ['#8effb2', '#e6ffef'], { speed: [20, 90], size: [1.5, 3.4], life: [0.3, 0.7], add: true, angle: -Math.PI / 2, arc: 1.4 });
        break;
      }
      case 'hexCast': {
        const col = e.kind === 'hex' ? '#ff65ee' : '#7deaff';
        this.addRing(e.x, e.y, 3, 20, 0.22, col, 2);
        break;
      }
      case 'hexHit': {
        this.burst(e.x, e.y, 6, ['#ff65ee', '#ffb3f6', '#7d2bff'], {
          speed: [30, 140], size: [1.5, 3.4], life: [0.2, 0.45], add: true,
        });
        this.addRing(e.x, e.y, 2, 15, 0.18, '#ff8ff2', 2);
        break;
      }
      case 'arrowFired':
        break;
      case 'ballistaFire': {
        const ex = e.x + Math.cos(e.angle) * e.length;
        const ey = e.y + Math.sin(e.angle) * e.length;
        this.addBeam([{ x: e.x, y: e.y }, { x: ex, y: ey }], 0.24, '#fff0a8', 4.6, true);
        this.addBeam([{ x: e.x, y: e.y }, { x: ex, y: ey }], 0.34, 'rgba(255, 196, 80, 0.5)', 10, true);
        this.addRing(e.x, e.y, 4, 26, 0.2, '#ffd76a', 3);
        this.burst(e.x, e.y, 5, ['#fff3c4', '#ffd76a'], { speed: [30, 130], size: [1.4, 3], life: [0.15, 0.32], kind: 'spark', add: true, angle: e.angle, arc: 0.5 });
        this.addShake(0.09);
        break;
      }
      case 'chainLightning': {
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < e.points.length; i++) {
          if (i === 0) { pts.push(e.points[i]); continue; }
          const a = e.points[i - 1];
          const b = e.points[i];
          const segs = 5;
          for (let s = 1; s <= segs; s++) {
            const t = s / segs;
            const nx = -(b.y - a.y), ny = b.x - a.x;
            const nl = Math.hypot(nx, ny) || 1;
            const j = s === segs ? 0 : rand(-11, 11);
            pts.push({ x: a.x + (b.x - a.x) * t + (nx / nl) * j, y: a.y + (b.y - a.y) * t + (ny / nl) * j });
          }
          this.addRing(b.x, b.y, 3, 24, 0.22, '#8fefff', 2.6);
          this.burst(b.x, b.y, 4, ['#9ff4ff', '#e9ffff', '#5fd5ff'], { speed: [30, 150], size: [1.2, 3], life: [0.15, 0.35], kind: 'spark', add: true });
        }
        this.addBeam(pts, 0.2, '#9ff4ff', 5.4, true, true);
        this.addBeam(pts, 0.28, 'rgba(110, 220, 255, 0.5)', 11, true, true);
        break;
      }
      case 'flamePulse': {
        this.addRing(e.x, e.y, e.radius * 0.4, e.radius, 0.34, '#ff9a3d', 3);
        for (let i = 0; i < 2; i++) {
          const a = rand(0, Math.PI * 2);
          const rr = rand(e.radius * 0.25, e.radius * 0.75);
          this.burst(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr, 2, ['#ffb347', '#ff6a1f', '#ffe08a'], {
            speed: [10, 55], size: [1.6, 3.6], life: [0.3, 0.55], add: true, gravity: -70, angle: -Math.PI / 2, arc: 0.6,
          });
        }
        break;
      }
      case 'towerBuilt': {
        const pad = PAD_DEFS[e.padIndex];
        this.addRing(pad.x, pad.y, 8, 48, 0.4, TOWERS[e.kind].glow, 4);
        this.burst(pad.x, pad.y, 12, ['#ffe08a', '#fff6d8', TOWERS[e.kind].color], {
          speed: [40, 150], size: [1.8, 4], life: [0.3, 0.65], add: true, gravity: 80,
        });
        this.addShake(0.1);
        break;
      }
      case 'towerUpgraded': {
        const pad = PAD_DEFS[e.padIndex];
        this.addRing(pad.x, pad.y, 10, 56, 0.5, '#ffd05a', 4);
        this.addRing(pad.x, pad.y, 4, 34, 0.38, TOWERS[e.kind].glow, 3);
        this.burst(pad.x, pad.y, 16, ['#ffe08a', '#fff6d8', '#ffb347'], {
          speed: [40, 180], size: [1.8, 4.4], life: [0.35, 0.7], add: true, gravity: 60, angle: -Math.PI / 2, arc: 1.5,
        });
        this.addFloat(`LV ${e.level}`, pad.x, pad.y - 48, '#ffe08a', 22, { pop: true, life: 0.9 });
        break;
      }
      case 'warChestBought': {
        const px = this.playerXHint;
        this.addRing(px, this.playerYHint, 12, 70, 0.55, '#ffe08a', 4);
        this.addRing(px, this.playerYHint, 6, 44, 0.45, '#ffb347', 3);
        this.burst(px, this.playerYHint, 22, ['#ffe08a', '#fff6d0', '#ffb347'], {
          speed: [40, 200], size: [2, 4.6], life: [0.4, 0.85], add: true, gravity: 30, angle: -Math.PI / 2, arc: 1.7,
        });
        this.addFloat(`WAR CHEST LV ${e.level}`, px, this.playerYHint - 44, '#ffe08a', 24, { pop: true, life: 1.15, vy: -34 });
        this.addShake(0.14);
        break;
      }
      case 'towerSold': {
        const pad = PAD_DEFS[e.padIndex];
        this.burst(pad.x, pad.y, 10, ['#9aa4be', '#5e6178', '#c7cfe2'], { speed: [30, 130], size: [2, 4.5], life: [0.3, 0.6], kind: 'shard', gravity: 180 });
        this.addRing(pad.x, pad.y, 6, 34, 0.3, '#c7cfe2', 2, false);
        break;
      }
      case 'bossSpawn': {
        this.addShake(0.6);
        this.flashColor = '#ff3b3b';
        this.flashAlpha = Math.max(this.flashAlpha, 0.16);
        // Bosses enter 320px down the road, so the spawn burst belongs there.
        const p = ROAD.pointAt(320);
        this.addRing(p.x, p.y, 20, 140, 0.7, '#ff5d4a', 6);
        this.burst(p.x, p.y, 26, ['#ff5d4a', '#ffb347', '#2a1a33'], { speed: [40, 230], size: [2, 6], life: [0.4, 0.9], gravity: 100 });
        break;
      }
      case 'bossKilled': {
        this.addShake(1.0);
        this.flashColor = '#fff4cf';
        this.flashAlpha = Math.max(this.flashAlpha, 0.36);
        this.addRing(e.x, e.y, 12, 170, 0.7, '#ffe08a', 7);
        this.addRing(e.x, e.y, 6, 110, 0.55, '#ffffff', 4);
        this.burst(e.x, e.y, 36, ['#ffe08a', '#fff6d0', '#ffb347', ENEMIES[e.kind].gore2], {
          speed: [60, 340], size: [2, 6.5], life: [0.4, 1.0], gravity: 170, add: true, kind: 'spark',
        });
        this.addCoins(e.x, e.y - 10, 12);
        this.setCenter('boss', 'BOSS SLAIN', e.name.toUpperCase(), '#ffe08a', 1.9);
        break;
      }
      case 'bossSummon': {
        this.addRing(e.x, e.y, 10, 70, 0.4, e.kind === 'spider' ? '#ff5cae' : '#ffb347', 3);
        this.burst(e.x, e.y, 10, e.kind === 'spider' ? ['#ff5cae', '#ffb3d9', '#7a2190'] : ['#ffb347', '#ff7043', '#2a1a33'], {
          speed: [30, 140], size: [2, 5], life: [0.35, 0.65], add: true,
        });
        break;
      }
      case 'bossTeleport': {
        this.addRing(e.x, e.y, 6, 60, 0.4, '#7deaff', 3);
        this.burst(e.x, e.y, 14, ['#7deaff', '#c9fbff', '#2a3d68'], { speed: [30, 160], size: [2, 5], life: [0.3, 0.6], add: true });
        break;
      }
      case 'bossShockwave': {
        this.addShake(0.25);
        break;
      }
      case 'bossEnrage': {
        this.addRing(e.x, e.y, 10, 90, 0.45, '#ff4a4a', 4);
        this.burst(e.x, e.y, 16, ['#ff4a4a', '#ff9a3d', '#ffe08a'], { speed: [50, 170], size: [2, 5], life: [0.3, 0.6], add: true });
        break;
      }
      case 'enemyLeak': {
        this.hurtFlash = Math.max(this.hurtFlash, 0.8);
        this.addShake(e.boss ? 1.0 : 0.42);
        this.flashColor = '#ff3b4e';
        this.flashAlpha = Math.max(this.flashAlpha, e.boss ? 0.3 : 0.1);
        this.addFloat(`-${e.damage} CROWN`, 270 + rand(-30, 30), 834, '#ff7a86', 24, { pop: true, life: 1.0, vy: -28 });
        this.burst(270, 880, 10, ['#ff5d6c', '#ffd0d6', '#ffb347'], { speed: [40, 170], size: [2, 4.5], life: [0.3, 0.6], add: true });
        break;
      }
      case 'waveStart': {
        const subs = [
          'THE HORDE DESCENDS', 'HOLD THE LINE', 'STEEL YOUR NERVES', 'THEY KEEP COMING',
          'NO RESPITE', 'FEED THE CROWN', 'MAKE THE ROAD A GRAVEYARD',
        ];
        this.banner = {
          text: e.boss ? `BOSS WAVE ${e.wave}` : `WAVE ${e.wave}`,
          sub: e.boss ? `${(e.bossName ?? 'A CHAMPION').toUpperCase()} APPROACHES` : subs[(e.wave - 1) % subs.length],
          timer: e.boss ? 2.1 : 1.55, maxTimer: e.boss ? 2.1 : 1.55, boss: e.boss,
        };
        if (e.boss) {
          this.addShake(0.35);
          this.flashColor = '#ff3b3b';
          this.flashAlpha = Math.max(this.flashAlpha, 0.1);
        }
        break;
      }
      case 'waveCleared': {
        this.setCenter(
          'clear', 'WAVE CLEARED',
          `+${e.bonus} BONUS${e.perfect ? ' · FLAWLESS' : ''}`,
          e.perfect ? '#ffe08a' : '#f4f7ff', 1.15,
        );
        this.addCoins(270, 560, 5);
        break;
      }
      case 'comboMilestone': {
        // Don't fight with the big Crownfire / boss banners for centre stage.
        if (!this.centers.some((c) => c.kind === 'wrath' || c.kind === 'boss')) {
          this.setCenter('combo', e.label, `${e.combo} KILL STREAK`, '#ffb347', 1.1);
        }
        this.addShake(0.12);
        break;
      }
      case 'wrathTrigger': {
        this.flashColor = '#fff0a8';
        this.flashAlpha = Math.max(this.flashAlpha, 0.5);
        this.addShake(0.55);
        this.addRing(270, 520, 40, 420, 0.7, '#ffe08a', 8);
        this.setCenter('wrath', 'CROWN FIRE', 'THE CROWN JUDGES ALL', '#ffe08a', 1.15);
        break;
      }
      case 'wrathStrike': {
        const col = '#fff0a8';
        // Golden pillar from the heavens.
        this.addBeam(
          [{ x: e.x + rand(-4, 4), y: -60 }, { x: e.x, y: e.y }],
          0.34, col, e.boss ? 26 : 14, true,
        );
        this.addBeam(
          [{ x: e.x - 6, y: -60 }, { x: e.x, y: e.y }],
          0.22, 'rgba(255, 190, 70, 0.55)', e.boss ? 48 : 28, true,
        );
        this.addRing(e.x, e.y, 10, e.boss ? 150 : e.elite ? 88 : 55, 0.38, col, e.boss ? 7 : 4);
        this.addRing(e.x, e.y, 4, e.boss ? 90 : 36, 0.28, '#ffffff', 3);
        this.burst(e.x, e.y, e.boss ? 26 : 10, ['#ffe08a', '#fff6d0', '#ffb347', '#ffffff'], {
          speed: [60, e.boss ? 330 : 220], size: [2, e.boss ? 6 : 4.4], life: [0.3, 0.75],
          gravity: 80, add: true, kind: 'spark',
        });
        this.burst(e.x, e.y, e.boss ? 22 : 8, ['#ffb347', '#ffe08a'], {
          speed: [15, 110], size: [6, e.boss ? 20 : 12], life: [0.25, 0.45], kind: 'glow', add: true,
        });
        this.addShake(e.boss ? 0.5 : 0.22);
        if (e.boss) {
          this.flashColor = '#ffe08a';
          this.flashAlpha = Math.max(this.flashAlpha, 0.25);
        }
        break;
      }
      case 'padUnlocked': {
        const pad = PAD_DEFS[e.padIndex];
        this.addRing(pad.x, pad.y, 8, 52, 0.6, '#ffe08a', 3);
        this.burst(pad.x, pad.y, 12, ['#ffe08a', '#fff6d0'], { speed: [30, 120], size: [1.6, 3.8], life: [0.35, 0.75], add: true, angle: -Math.PI / 2, arc: 1.6, gravity: -30 });
        break;
      }
      default:
        break;
    }
  }

  // -----------------------------------------------------------------------
  // FX update
  // -----------------------------------------------------------------------

  private updateFx(dt: number): void {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.gravity * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const b of this.beams) b.life -= dt;
    this.beams = this.beams.filter((b) => b.life > 0);
    for (const f of this.floats) {
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= Math.exp(-1.2 * dt);
    }
    this.floats = this.floats.filter((f) => f.life > 0);
    for (const c of this.centers) c.life -= dt;
    this.centers = this.centers.filter((c) => c.life > 0);
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    for (const c of this.coins) {
      c.age += dt;
    }
    this.coins = this.coins.filter((c) => c.age < c.delay + c.dur);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.9);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.15);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    // Ambient fireflies meander across the world.
    this.fireflyTimer += dt;
    for (const f of this.fireflies) {
      f.phase += f.speed * dt;
    }
  }

  // -----------------------------------------------------------------------
  // Main render
  // -----------------------------------------------------------------------

  render(state: GameState, dtRaw: number, ui: RenderUI): void {
    const ctx = this.ctx;
    const layout = this.layout;
    const H = layout.logicalH;
    const oy = layout.worldOffsetY;
    const dt = clamp(dtRaw, 0, 0.05);
    this.playerXHint = state.player.x;
    this.playerYHint = state.player.y - 6;
    this.time += dt;
    this.updateFx(dt);
    const time = this.time;

    this.beginFrame();

    // Camera shake applies to the whole world picture (not DOM HUD).
    const shakeAmt = ui.reducedShake ? 0 : this.shake * this.shake * 9;
    const sx = shakeAmt ? Math.sin(time * 84.3) * shakeAmt : 0;
    const sy = shakeAmt ? Math.cos(time * 71.7) * shakeAmt * 0.75 : 0;

    ctx.save();
    ctx.translate(sx, sy);
    if (this.background) ctx.drawImage(this.background, 0, 0, WORLD_W, H);
    ctx.translate(0, oy);

    this.drawAmbient(ctx, time);
    this.drawTorches(ctx, time, this.shake > 0.3);
    this.drawPads(ctx, state, ui, time);
    this.drawShockwaves(ctx, state);
    this.drawTowers(ctx, state, time);
    this.drawEnemies(ctx, state, time);
    this.drawPlayer(ctx, state, ui, time);
    this.drawProjectiles(ctx, state, time);
    this.drawBeams(ctx);
    this.drawRings(ctx);
    this.drawParticles(ctx);
    this.drawFloats(ctx, false);
    ctx.restore();

    // --- Logical-shell overlays (not shaken) ------------------------------
    this.drawEdgeEffects(ctx, state, H, time);
    this.drawBanner(ctx, oy + 250);
    this.drawCenters(ctx, oy, ui);
    this.drawFloats(ctx, true);
    this.drawHints(ctx, state, ui, H);
    this.drawSticks(ctx, ui, H);
    this.drawFlyingCoins(ctx);
    this.drawTopFade(ctx, H);
  }

  private beginFrame(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.rs, 0, 0, this.rs, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, WORLD_W, this.layout.logicalH);
    ctx.fillStyle = '#050810';
    ctx.fillRect(0, 0, WORLD_W, this.layout.logicalH);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  private drawAmbient(ctx: CanvasRenderingContext2D, time: number): void {
    // A few floating motes over the long grass.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const px = (i * 137.5 + Math.sin(time * 0.2 + i) * 40) % WORLD_W;
      const py = 130 + ((i * 83.3 + Math.sin(time * 0.16 + i * 2) * 30) % 700);
      const a = 0.12 + 0.1 * Math.sin(time * 1.3 + i);
      ctx.fillStyle = `rgba(190, 235, 160, ${Math.max(0, a)})`;
      ctx.beginPath();
      ctx.arc(px, py, 1.4, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawTorches(ctx: CanvasRenderingContext2D, time: number, active: boolean): void {
    for (let i = 0; i < BRAZIERS.length; i++) {
      const b = BRAZIERS[i];
      const flick = 0.75 + 0.25 * Math.sin(time * (9 + i) + i * 2.1) + 0.1 * Math.sin(time * 21 + i);
      ctx.save();
      ctx.translate(b.x, b.y - 4);
      ctx.globalCompositeOperation = 'lighter';
      // glow
      const g = ctx.createRadialGradient(0, -8, 2, 0, -8, 34);
      g.addColorStop(0, 'rgba(255, 190, 80, 0.55)');
      g.addColorStop(0.5, 'rgba(255, 120, 40, 0.18)');
      g.addColorStop(1, 'rgba(255, 100, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, -8, 34, 0, 7); ctx.fill();
      // flame tongues
      for (let k = 0; k < 3; k++) {
        const h = (k === 0 ? 19 : k === 1 ? 13 : 8) * flick;
        const w = k === 0 ? 6.5 : k === 1 ? 4.5 : 2.8;
        const sw = Math.sin(time * 8 + i + k) * 2.2;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.bezierCurveTo(-w, -h * 0.3, -w * 0.4 + sw, -h * 0.8, sw, -h);
        ctx.bezierCurveTo(w * 0.4 + sw, -h * 0.7, w, -h * 0.3, 0, 1);
        ctx.closePath();
        ctx.fillStyle = k === 0 ? 'rgba(255, 90, 20, 0.75)' : k === 1 ? 'rgba(255, 180, 50, 0.9)' : 'rgba(255, 248, 200, 0.95)';
        ctx.fill();
      }
      if (active) {
        // occasional embers when the camera is shaking hard
        ctx.fillStyle = 'rgba(255, 200, 90, 0.7)';
        ctx.beginPath(); ctx.arc(Math.sin(time * 30 + i) * 6, -22 - ((time * 60 + i * 20) % 16), 1.5, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPads(ctx: CanvasRenderingContext2D, state: GameState, ui: RenderUI, time: number): void {
    for (const pad of state.pads) {
      const unlocked = state.wave.number >= pad.unlockWave;
      const tower = towerAtPad(state, pad.index);
      const selected = ui.selectedPad === pad.index;
      if (unlocked && selected) {
        const range = tower ? towerStats(state, tower).range : TOWERS[ui.previewTower ?? 'archer'].stats(1).range;
        ctx.save();
        ctx.beginPath();
        ctx.arc(pad.x, pad.y, range, 0, 7);
        ctx.fillStyle = 'rgba(255, 213, 110, 0.07)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 220, 130, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([9, 7]);
        ctx.lineDashOffset = -time * 18;
        ctx.stroke();
        ctx.restore();
      }
      drawPadBase(ctx, pad.x, pad.y, unlocked, !!tower, tower ? TOWERS[tower.kind].glow : '#ffd05a', time, selected);
      // Hotkey number badge (press 1–8 to open a pad from the keyboard).
      const bx = pad.x + 19, by = pad.y - 19;
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, 8.5, 0, 7);
      ctx.fillStyle = 'rgba(10, 10, 22, 0.9)';
      ctx.fill();
      ctx.strokeStyle = unlocked ? 'rgba(255, 208, 90, 0.7)' : 'rgba(160, 170, 200, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = unlocked ? '#ffe4a6' : 'rgba(205, 212, 235, 0.65)';
      ctx.font = `800 10.5px ${BODY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pad.index + 1), bx, by + 0.5);
      ctx.restore();
      if (!unlocked) {
        ctx.save();
        ctx.font = `800 11px ${BODY}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(214, 220, 240, 0.68)';
        ctx.strokeStyle = 'rgba(6, 8, 16, 0.9)';
        ctx.lineWidth = 3;
        const label = `WAVE ${pad.unlockWave}`;
        ctx.strokeText(label, pad.x, pad.y + 39);
        ctx.fillText(label, pad.x, pad.y + 39);
        ctx.restore();
      }
    }
  }

  private drawShockwaves(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const sw of state.shockwaves) {
      const alpha = clamp(1 - sw.r / sw.maxR, 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255, 130, 60, ${0.25 + alpha * 0.45})`;
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(sw.x, sw.y, sw.r, 0, 7); ctx.stroke();
      ctx.strokeStyle = `rgba(255, 235, 190, ${0.55 + alpha * 0.35})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(sw.x, sw.y, sw.r, 0, 7); ctx.stroke();
      ctx.restore();
    }
  }

  private drawTowers(ctx: CanvasRenderingContext2D, state: GameState, time: number): void {
    for (const tower of state.towers) {
      const pad = state.pads[tower.padIndex];
      if (!pad) continue;
      drawTowerGraphic(
        ctx, tower.kind, tower.level, pad.x, pad.y, time, tower.angle,
        tower.pulse > 0 ? easeOutCubic(clamp(tower.pulse * 2.4, 0, 1)) : 0,
        tower.flash, 1,
      );
    }
  }

  private enemySprite(kind: Enemy['kind']): Sprite {
    return this.sprites[kind];
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, time: number, flip: number): void {
    if (e.dead) return;
    const sp = this.enemySprite(e.kind);
    const isBoss = e.boss;
    const intro = clamp(e.spawnFade / 0.22, 0, 1);
    const pop = 1 - intro * 0.45;
    const scale = (isBoss ? 1.0 : e.elite ? 1.14 : 1.0) * pop;
    const bob = Math.sin(e.anim + e.id * 0.7) * (isBoss ? 2.2 : 1.25) * (1 - intro);
    const cy = e.y - (isBoss ? e.radius * 0.55 : e.radius * 0.3) + bob;

    // ground shadow
    const shW = (isBoss ? 148 : e.radius * 3.3) * (e.elite ? 1.16 : 1) * pop;
    const shH = shW * 0.36;
    ctx.drawImage(this.sprites.shadow.canvas, e.x - shW / 2, e.y + e.radius * 0.55 - shH / 2, shW, shH);

    // elite / enraged auras
    if (e.elite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255, 208, 90, ${0.35 + 0.2 * Math.sin(time * 5 + e.id)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + e.radius * 0.56, e.radius * 1.55, e.radius * 0.6, 0, 0, 7);
      ctx.stroke();
      ctx.restore();
    }
    if (e.enraged) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 60, 50, ${0.12 + 0.08 * Math.sin(time * 9)})`;
      ctx.beginPath(); ctx.ellipse(e.x, cy, sp.w * 0.52, sp.h * 0.48, 0, 0, 7); ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(e.x, cy + (isBoss ? 0 : 1));
    ctx.scale(flip * scale, scale);
    ctx.globalAlpha = 1 - intro * 0.55;
    ctx.drawImage(sp.canvas, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    if (e.hitFlash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(e.hitFlash * 6, 0, 0.85);
      ctx.drawImage(sp.canvas, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    }
    ctx.restore();

    // Casting glow for hexers
    if (e.kind === 'hexer' && e.stopTimer > 0) {
      const gx = e.x + flip * 13;
      const gy = e.y - 15;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(gx, gy, 1, gx, gy, 20);
      g.addColorStop(0, 'rgba(255, 140, 245, 0.85)');
      g.addColorStop(1, 'rgba(255, 90, 240, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(gx, gy, 20, 0, 7); ctx.fill();
      ctx.restore();
    }

    // Elite health bar
    if (e.elite && !isBoss) {
      const w = 44;
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      const bx = e.x - w / 2;
      const by = cy - sp.h * 0.52 - 8;
      ctx.fillStyle = 'rgba(8, 8, 16, 0.82)';
      rounded(ctx, bx - 1.5, by - 1.5, w + 3, 7.5, 3); ctx.fill();
      ctx.fillStyle = '#ffd05a';
      rounded(ctx, bx, by, w * pct, 4.5, 2); ctx.fill();
      // tiny crown chevron
      ctx.fillStyle = '#ffd05a';
      ctx.strokeStyle = '#1a1226';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(e.x - 6, cy - sp.h * 0.5 - 12);
      ctx.lineTo(e.x - 6, cy - sp.h * 0.5 - 17);
      ctx.lineTo(e.x - 2.5, cy - sp.h * 0.5 - 14);
      ctx.lineTo(e.x, cy - sp.h * 0.5 - 19);
      ctx.lineTo(e.x + 2.5, cy - sp.h * 0.5 - 14);
      ctx.lineTo(e.x + 6, cy - sp.h * 0.5 - 17);
      ctx.lineTo(e.x + 6, cy - sp.h * 0.5 - 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, state: GameState, time: number): void {
    // Regular monsters first, then bosses so champions always sit on top.
    for (let pass = 0; pass < 2; pass++) {
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (pass === 0 && e.boss) continue;
        if (pass === 1 && !e.boss) continue;
        const tan = ROAD.tangentAt(e.dist);
        const flip = tan.x < -0.18 ? -1 : 1;
        this.drawEnemy(ctx, e, time, flip);
      }
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, state: GameState, ui: RenderUI, time: number): void {
    const p = state.player;
    const frames = this.sprites.rider[ui.hero];
    const frame = p.moving ? Math.floor(p.animTime * 11) % 2 : 0;
    const sp = frames[frame];
    const blink = p.invuln > 0 && Math.floor(time * 22) % 2 === 0;
    const bob = p.moving ? Math.sin(p.animTime * 22) * 1.2 : Math.sin(time * 2.2) * 0.8;

    // Shadow
    const shW = 72;
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.sprites.shadow.canvas, p.x - shW / 2, p.y + 12 - 13, shW, 27);
    ctx.globalAlpha = 1;

    // Low-health pulse ring under the rider
    if (state.crownHp / state.crownMaxHp <= 0.25) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 70, 80, ${0.35 + 0.25 * Math.sin(time * 7)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 16, 36, 14, 0, 0, 7); ctx.stroke();
      ctx.restore();
    }

    const drawY = p.y - 8 + bob;
    ctx.save();
    ctx.translate(p.x, drawY);
    ctx.scale(p.flipX * 1.06, 1.06);
    ctx.globalAlpha = blink ? 0.45 : 1;
    ctx.drawImage(sp.canvas, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    if (p.hitFlash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(p.hitFlash * 2.2, 0, 0.8);
      ctx.drawImage(sp.canvas, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    }
    ctx.restore();

    // Muzzle flash where the royal scepter points.
    if (p.muzzle > 0) {
      const a = p.aimAngle;
      const mx = p.x + Math.cos(a) * 42;
      const my = p.y - 8 + Math.sin(a) * 42;
      const k = clamp(p.muzzle / 0.08, 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(mx, my, 1, mx, my, 26 * k + 6);
      g.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
      g.addColorStop(0.35, 'rgba(255, 210, 90, 0.7)');
      g.addColorStop(1, 'rgba(255, 160, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, 26 * k + 6, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 245, 200, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(mx - Math.cos(a) * (8 + 12 * k), my - Math.sin(a) * (8 + 12 * k));
      ctx.lineTo(mx + Math.cos(a) * (6 + 8 * k), my + Math.sin(a) * (6 + 8 * k));
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, state: GameState, time: number): void {
    const enemyById = new Map<number, Enemy>();
    for (const e of state.enemies) enemyById.set(e.id, e);

    // Tower arrows
    for (const a of state.arrows) {
      const target = enemyById.get(a.targetId);
      const ang = target ? Math.atan2(target.y - a.y, target.x - a.x) : 0;
      const len = 17;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(130, 255, 190, 0.35)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(a.x - Math.cos(ang) * len, a.y - Math.sin(ang) * len);
      ctx.lineTo(a.x + Math.cos(ang) * 4, a.y + Math.sin(ang) * 4);
      ctx.stroke();
      ctx.strokeStyle = '#eafff2';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Player bolts: glowing golden lances
    for (const b of state.bolts) {
      const len = 22 + Math.min(12, Math.abs(b.vx) * 0.01);
      const tx = b.x - Math.cos(b.angle) * len;
      const ty = b.y - Math.sin(b.angle) * len;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 170, 40, 0.28)';
      ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 211, 80, 0.85)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = '#fffbe8';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx + Math.cos(b.angle) * 6, ty + Math.sin(b.angle) * 6); ctx.lineTo(b.x, b.y); ctx.stroke();
      const g = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, 12);
      g.addColorStop(0, 'rgba(255, 252, 230, 0.95)');
      g.addColorStop(0.4, 'rgba(255, 205, 80, 0.6)');
      g.addColorStop(1, 'rgba(255, 170, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, 12, 0, 7); ctx.fill();
      ctx.restore();
    }

    // Enemy projectiles
    for (const s of state.enemyShots) {
      const col = s.kind === 'hex' ? '#ff6bee' : '#7fe9ff';
      const col2 = s.kind === 'hex' ? '#ffd0fa' : '#ddfbff';
      const pulse = 1 + 0.15 * Math.sin(time * 17 + s.id);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, 22 * pulse);
      g.addColorStop(0, col2);
      g.addColorStop(0.35, col);
      g.addColorStop(1, 'rgba(100, 20, 200, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, 22 * pulse, 0, 7); ctx.fill();
      // trailing teardrop
      const a = Math.atan2(s.vy, s.vx);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - Math.cos(a) * 20, s.y - Math.sin(a) * 20);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = col2;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius * 0.8, 0, 7); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  private drawBeams(ctx: CanvasRenderingContext2D): void {
    for (const b of this.beams) {
      const k = clamp(b.life / b.maxLife, 0, 1);
      ctx.save();
      if (b.add) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * (0.5 + k * 0.7);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      b.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRings(ctx: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      const radius = r.r0 + (r.r1 - r.r0) * easeOutCubic(k);
      ctx.save();
      if (r.add) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, 1 - k) * 0.95;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.8, r.width * (1 - k * 0.7));
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    // Normal particles first, additive second.
    for (let pass = 0; pass < 2; pass++) {
      const additive = pass === 1;
      ctx.save();
      if (additive) ctx.globalCompositeOperation = 'lighter';
      for (const p of this.particles) {
        if (p.add !== additive) continue;
        const k = clamp(p.life / p.maxLife, 0, 1);
        ctx.globalAlpha = additive ? k : Math.min(1, k * 2);
        if (p.kind === 'dot') {
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + k * 0.5), 0, 7); ctx.fill();
        } else if (p.kind === 'spark') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.2, p.size * 0.8);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
        } else if (p.kind === 'shard') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
          ctx.restore();
        } else if (p.kind === 'glow') {
          const g = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, p.size);
          g.addColorStop(0, p.color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  private drawFloats(ctx: CanvasRenderingContext2D, screenSpace: boolean): void {
    for (const f of this.floats) {
      if (f.screen !== screenSpace) continue;
      const k = clamp(f.life / f.maxLife, 0, 1);
      const age = f.maxLife - f.life;
      let scale = 1;
      if (f.pop) scale = age < 0.1 ? 0.55 + (age / 0.1) * 0.65 : age < 0.2 ? 1.2 - ((age - 0.1) / 0.1) * 0.2 : 1;
      const alpha = k < 0.3 ? k / 0.3 : 1;
      const y = screenSpace ? f.y + this.layout.worldOffsetY : f.y;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(f.x, y);
      ctx.scale(scale, scale);
      ctx.font = `${f.size}px ${DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = f.stroke;
      ctx.lineWidth = Math.max(3, f.size * 0.22);
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  private drawEdgeEffects(ctx: CanvasRenderingContext2D, state: GameState, H: number, time: number): void {
    // Low health warning vignette.
    if (state.crownHp / state.crownMaxHp <= 0.25 && state.mode === 'playing') {
      const a = 0.16 + 0.1 * Math.sin(time * 6.5);
      const g = ctx.createRadialGradient(WORLD_W / 2, H / 2, H * 0.3, WORLD_W / 2, H / 2, H * 0.72);
      g.addColorStop(0, 'rgba(160, 10, 25, 0)');
      g.addColorStop(1, `rgba(190, 20, 40, ${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, WORLD_W, H);
    }
    // Wrath cinematic golden wash.
    if (state.wrath.active > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255, 190, 80, 0.08)';
      ctx.fillRect(0, 0, WORLD_W, H);
      ctx.restore();
    }
    if (this.hurtFlash > 0.01) {
      const a = clamp(this.hurtFlash, 0, 1);
      const g = ctx.createRadialGradient(WORLD_W / 2, H / 2, H * 0.25, WORLD_W / 2, H / 2, H * 0.72);
      g.addColorStop(0, 'rgba(255, 30, 50, 0)');
      g.addColorStop(0.7, `rgba(255, 30, 50, ${a * 0.22})`);
      g.addColorStop(1, `rgba(255, 30, 50, ${a * 0.55})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, WORLD_W, H);
    }
    if (this.flashAlpha > 0.005) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(this.flashAlpha, 0, 1);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, WORLD_W, H);
      ctx.restore();
    }
  }

  private drawBanner(ctx: CanvasRenderingContext2D, cy: number): void {
    const b = this.banner;
    if (!b) return;
    const t = 1 - b.timer / b.maxTimer;
    const alphaIn = clamp(t / 0.16, 0, 1);
    const alphaOut = clamp(b.timer / 0.32, 0, 1);
    const alpha = Math.min(alphaIn, alphaOut);
    const slide = (1 - easeOutCubic(alphaIn)) * 34;
    const scale = 0.86 + 0.14 * easeOutCubic(clamp(t / 0.22, 0, 1));
    const main = b.boss ? '#ff8272' : '#ffe08a';
    const subCol = b.boss ? '#ffe0a8' : '#e8f1ff';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(WORLD_W / 2, cy - slide);
    // soft dark ribbon behind text for readability
    const grad = ctx.createLinearGradient(-280, 0, 280, 0);
    grad.addColorStop(0, 'rgba(6, 8, 16, 0)');
    grad.addColorStop(0.2, 'rgba(6, 8, 16, 0.72)');
    grad.addColorStop(0.8, 'rgba(6, 8, 16, 0.72)');
    grad.addColorStop(1, 'rgba(6, 8, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-270, -52, 540, 104);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `58px ${DISPLAY}`;
    ctx.strokeStyle = '#1a1020';
    ctx.lineWidth = 11;
    ctx.strokeText(b.text, 0, -28);
    const fillGrad = ctx.createLinearGradient(0, -50, 0, -6);
    fillGrad.addColorStop(0, '#fff6d8');
    fillGrad.addColorStop(0.55, main);
    fillGrad.addColorStop(1, b.boss ? '#ff4a3a' : '#e29a35');
    ctx.fillStyle = fillGrad;
    ctx.fillText(b.text, 0, -28);
    // ornamental rules
    ctx.strokeStyle = b.boss ? '#ff8272' : '#ffd05a';
    ctx.lineWidth = 2.4;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 95, 6);
      ctx.lineTo(dir * 185, 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(dir * 62, 6, 3.2, 0, 7);
      ctx.fillStyle = b.boss ? '#ff8272' : '#ffd05a';
      ctx.fill();
    }
    ctx.font = `800 17px ${BODY}`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(10, 10, 20, 0.9)';
    ctx.strokeText(b.sub, 0, 20);
    ctx.fillStyle = subCol;
    ctx.fillText(b.sub, 0, 20);
    ctx.restore();
  }

  private drawCenters(ctx: CanvasRenderingContext2D, oy: number, ui: RenderUI): void {
    for (const c of this.centers) {
      const t = 1 - c.life / c.maxLife;
      const inK = clamp(t / 0.12, 0, 1);
      const outK = clamp(c.life / 0.28, 0, 1);
      const alpha = Math.min(inK, outK);
      const scale = c.kind === 'combo'
        ? 0.5 + easeOutCubic(inK) * 0.65 + Math.sin(t * 22) * 0.018 * (1 - t)
        : 0.8 + easeOutCubic(inK) * 0.2;
      const y = oy + (c.kind === 'combo' ? 500 : c.kind === 'clear' ? 300 : 420) - t * 28;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(WORLD_W / 2, y);
      ctx.rotate(c.kind === 'combo' ? -0.045 : 0);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const size = c.kind === 'combo' ? 62 : c.kind === 'clear' ? 34 : 54;
      ctx.font = `${size}px ${DISPLAY}`;
      ctx.strokeStyle = c.kind === 'combo' ? '#3a0c08' : '#1a1020';
      ctx.lineWidth = size * 0.2;
      ctx.strokeText(c.text, 0, 0);
      const grad = ctx.createLinearGradient(0, -size * 0.6, 0, size * 0.6);
      if (c.kind === 'combo') {
        grad.addColorStop(0, '#fff3b0'); grad.addColorStop(0.5, '#ffb347'); grad.addColorStop(1, '#ff5e3a');
      } else if (c.kind === 'wrath') {
        grad.addColorStop(0, '#fffbe8'); grad.addColorStop(0.5, '#ffe08a'); grad.addColorStop(1, '#ffb347');
      } else if (c.kind === 'boss') {
        grad.addColorStop(0, '#fff6d8'); grad.addColorStop(0.55, '#ffe08a'); grad.addColorStop(1, '#ffb347');
      } else {
        grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, c.color);
      }
      ctx.fillStyle = grad;
      ctx.fillText(c.text, 0, 0);
      if (c.sub) {
        ctx.font = `800 ${c.kind === 'combo' ? 20 : 17}px ${BODY}`;
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(14, 10, 24, 0.92)';
        ctx.strokeText(c.sub, 0, size * 0.62 + 6);
        ctx.fillStyle = c.kind === 'clear' ? c.color : '#fff3d6';
        ctx.fillText(c.sub, 0, size * 0.62 + 6);
      }
      ctx.restore();
    }
  }

  private drawSticks(ctx: CanvasRenderingContext2D, ui: RenderUI, H: number): void {
    const drawStick = (s: StickView, color: string, label: string) => {
      ctx.save();
      ctx.globalAlpha = 0.85;
      // base ring
      ctx.beginPath(); ctx.arc(s.baseX, s.baseY, 44, 0, 7);
      ctx.fillStyle = 'rgba(10, 14, 28, 0.28)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.beginPath(); ctx.arc(s.baseX, s.baseY, 34, 0, 7);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.6; ctx.stroke();
      // knob
      const dx = s.curX - s.baseX, dy = s.curY - s.baseY;
      const knobX = s.baseX + clamp(dx, -44, 44);
      const knobY = s.baseY + clamp(dy, -44, 44);
      ctx.beginPath(); ctx.arc(knobX, knobY, 20, 0, 7);
      ctx.fillStyle = color; ctx.globalAlpha = 0.86; ctx.fill();
      ctx.strokeStyle = 'rgba(16, 12, 26, 0.9)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.arc(knobX - 5, knobY - 6, 6, 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.font = `800 11px ${BODY}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(label, s.baseX, s.baseY + 62);
      ctx.restore();
    };
    if (ui.sticks.move) drawStick(ui.sticks.move, '#4f8cff', 'MOVE');
    if (ui.sticks.aim) drawStick(ui.sticks.aim, '#ffc84a', 'AIM');
  }

  private drawHints(ctx: CanvasRenderingContext2D, state: GameState, ui: RenderUI, H: number): void {
    const hints = ui.hints;
    if (!hints) return;
    const pulse = ui.reducedShake ? 0.94 : 0.78 + 0.22 * Math.sin(this.time * 3.6);
    const pill = (text: string, cx: number, cy: number, iconKind: 'move' | 'aim' | 'tap') => {
      ctx.save();
      ctx.font = `800 14px ${BODY}`;
      const tw = ctx.measureText(text).width;
      const w = tw + 48;
      const h = 34;
      ctx.globalAlpha = pulse;
      rounded(ctx, cx - w / 2, cy - h / 2, w, h, 17);
      ctx.fillStyle = 'rgba(12, 10, 24, 0.82)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 208, 90, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // icon
      ctx.strokeStyle = '#ffe08a';
      ctx.fillStyle = '#ffe08a';
      ctx.lineWidth = 2;
      const ix = cx - w / 2 + 20;
      if (iconKind === 'tap') {
        ctx.beginPath();
        ctx.arc(ix, cy, 7, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.arc(ix, cy, 2.2, 0, 7); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(ix, cy, 8, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.arc(ix + (iconKind === 'aim' ? 3.5 : 0), cy - (iconKind === 'move' ? 3.5 : 0), 2.6, 0, 7); ctx.fill();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff6de';
      ctx.fillText(text, cx - w / 2 + 34, cy + 0.5);
      ctx.restore();
    };
    if (hints.move) pill(hints.touch ? 'DRAG TO RIDE' : 'WASD TO RIDE', 112, H - 76, 'move');
    if (hints.aim) pill(hints.touch ? 'DRAG TO AIM' : 'CLICK TO AIM', 318, H - 76, 'aim');
    if (hints.build) {
      const pad = state.pads[1];
      if (pad) {
        const sx = pad.x;
        const sy = pad.y + this.layout.worldOffsetY;
        ctx.save();
        ctx.globalAlpha = pulse;
        // arrow
        ctx.strokeStyle = '#ffe08a';
        ctx.fillStyle = '#ffe08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 68);
        ctx.lineTo(sx, sy - 44);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sx, sy - 36);
        ctx.lineTo(sx - 9, sy - 50);
        ctx.lineTo(sx + 9, sy - 50);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        pill(hints.touch ? 'TAP TO BUILD' : 'CLICK TO BUILD', sx - 18, sy - 86, 'tap');
      }
    }
  }

  private drawFlyingCoins(ctx: CanvasRenderingContext2D): void {
    for (const c of this.coins) {
      const age = c.age - c.delay;
      if (age <= 0) continue;
      const t = clamp(age / c.dur, 0, 1);
      const e = t * t;
      // quadratic bezier arc: start → control → HUD coin
      const cx = (c.sx + c.tx) / 2 + (c.sx - c.tx) * 0.15;
      const cy = Math.min(c.sy, c.ty) - 70;
      const mt = 1 - e;
      const x = mt * mt * c.sx + 2 * mt * e * cx + e * e * c.tx;
      const y = mt * mt * c.sy + 2 * mt * e * cy + e * e * c.ty;
      const sc = 1 - t * 0.35;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.spin + t * 9);
      ctx.scale(sc, sc * Math.max(0.35, Math.abs(Math.cos(c.spin + t * 9))));
      // coin body
      ctx.beginPath(); ctx.arc(0, 0, c.size, 0, 7);
      ctx.fillStyle = '#ffd35a'; ctx.fill();
      ctx.strokeStyle = '#6b3d08'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, c.size * 0.55, 0, 7);
      ctx.fillStyle = '#fff0a8'; ctx.fill();
      ctx.restore();
    }
  }

  private drawTopFade(ctx: CanvasRenderingContext2D, H: number): void {
    // Soft top gradient to keep HUD legible over the action.
    const g = ctx.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, 'rgba(5, 7, 15, 0.7)');
    g.addColorStop(0.6, 'rgba(5, 7, 15, 0.22)');
    g.addColorStop(1, 'rgba(5, 7, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, Math.min(96, H * 0.2));
  }

  // -----------------------------------------------------------------------
  // Title / attract mode background
  // -----------------------------------------------------------------------

  renderAttract(dtRaw: number, hero: 'king' | 'queen'): void {
    const ctx = this.ctx;
    const H = this.layout.logicalH;
    const oy = this.layout.worldOffsetY;
    const dt = clamp(dtRaw, 0, 0.05);
    const time = (this.time += dt);
    this.beginFrame();
    if (this.background) ctx.drawImage(this.background, 0, 0, WORLD_W, H);
    ctx.save();
    ctx.translate(0, oy);
    this.drawTorches(ctx, time, true);
    // Static pads near the palace
    for (const pad of PAD_DEFS) {
      if (pad.unlockWave > 1) continue;
      drawPadBase(ctx, pad.x, pad.y, true, !!pad.starter, '#ffd05a', time, false);
    }
    drawTowerGraphic(ctx, 'archer', 3, PAD_DEFS[0].x, PAD_DEFS[0].y, time, -Math.PI / 2 + 0.12, 0, 0, 1);
    // Idle monarch on horseback, mid-field.
    const px = 270, py = 742;
    const frames = this.sprites.rider[hero];
    const frame = Math.floor(time * 2.2) % 2;
    const bob = Math.sin(time * 2.2) * 1.2;
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.sprites.shadow.canvas, px - 40, py + 6, 80, 30);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(px, py + bob);
    ctx.scale(1.2, 1.2);
    ctx.drawImage(frames[frame].canvas, -frames[frame].w / 2, -frames[frame].h / 2, frames[frame].w, frames[frame].h);
    ctx.restore();
    // Glowing golden motes floating up around the hero.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const t = (time * (0.12 + (i % 5) * 0.03) + i * 0.173) % 1;
      const x = 60 + ((i * 97.3) % 420) + Math.sin(t * 6 + i) * 16;
      const y = 840 - t * 520;
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.55;
      ctx.fillStyle = i % 3 === 0 ? '#ffd05a' : i % 3 === 1 ? '#ff9a3d' : '#8ff0d0';
      ctx.beginPath(); ctx.arc(x, y, 1.6 + (i % 3), 0, 7); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }
}
