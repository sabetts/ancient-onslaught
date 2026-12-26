// Animated defence towers and build pads. Towers are few (max 8), so they are
// drawn directly with vector primitives each frame instead of cached sprites.
import type { TowerKey } from '../game/defs';
import { TOWERS } from '../game/defs';
import { OUTLINE } from './sprites';

function fs(ctx: CanvasRenderingContext2D, fill: string, lw = 2.2, stroke: string = OUTLINE): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function ell(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, lw = 2.2, stroke = OUTLINE): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  fs(ctx, fill, lw, stroke);
}

function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, fill: string, lw = 2.2, stroke = OUTLINE): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  fs(ctx, fill, lw, stroke);
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, lw: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

export function drawPadBase(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  unlocked: boolean, occupied: boolean, accent: string, time: number, selected: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  // shadow
  ctx.beginPath();
  ctx.ellipse(0, 8, 29, 11, 0, 0, 7);
  ctx.fillStyle = 'rgba(2, 4, 9, 0.4)';
  ctx.fill();

  const outer = unlocked ? '#3d4258' : '#242838';
  const inner = unlocked ? '#303448' : '#1e2230';
  ctx.beginPath();
  ctx.arc(0, 0, 25, 0, Math.PI * 2);
  ctx.fillStyle = outer;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // stone segments
  ctx.strokeStyle = 'rgba(10, 12, 22, 0.55)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 19, Math.sin(a) * 19);
    ctx.lineTo(Math.cos(a) * 24.5, Math.sin(a) * 24.5);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fillStyle = inner;
  ctx.fill();
  ctx.strokeStyle = 'rgba(8, 9, 18, 0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (unlocked) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2 + x * 0.05);
    ctx.save();
    ctx.globalAlpha = occupied ? 0.35 : 0.45 + pulse * 0.4;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = -time * 6;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, 7);
    ctx.stroke();
    ctx.restore();
    if (!occupied) {
      // bright "build here" plus sigil
      ctx.save();
      ctx.shadowColor = '#ffd05a';
      ctx.shadowBlur = 8 + pulse * 6;
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.5, 0); ctx.lineTo(5.5, 0);
      ctx.moveTo(0, -5.5); ctx.lineTo(0, 5.5);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.35 + pulse * 0.45;
      ctx.strokeStyle = '#ffd05a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 23 + pulse * 5, 0, 7);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    // padlock
    ctx.strokeStyle = 'rgba(154, 164, 190, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, -3, 5, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-7, -2, 14, 11, 2.5);
    ctx.fillStyle = 'rgba(110, 118, 145, 0.5)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(154, 164, 190, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 3.5, 1.5, 0, 7);
    ctx.fillStyle = 'rgba(200, 208, 230, 0.75)';
    ctx.fill();
  }

  if (selected) {
    ctx.save();
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#ffd05a';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, 7);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawLevelPips(ctx: CanvasRenderingContext2D, level: number, color: string): void {
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i - 2) * 0.27;
    const px = Math.cos(a) * 25.5;
    const py = Math.sin(a) * 25.5;
    ctx.beginPath();
    ctx.arc(px, py, 2.4, 0, 7);
    ctx.fillStyle = i < level ? color : 'rgba(10, 12, 22, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 9, 16, 0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawBase(ctx: CanvasRenderingContext2D, level: number, color: string, time: number): void {
  // shadow ring
  ctx.beginPath();
  ctx.ellipse(0, 11, 31, 12, 0, 0, 7);
  ctx.fillStyle = 'rgba(2, 4, 9, 0.45)';
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -24, 0, 24);
  grad.addColorStop(0, '#4a4f67');
  grad.addColorStop(1, '#303447');
  ctx.beginPath();
  ctx.arc(0, 0, 25, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.stroke();

  // crenel notches around the rim
  ctx.strokeStyle = 'rgba(10, 12, 22, 0.6)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.12;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 19.5, Math.sin(a) * 19.5);
    ctx.lineTo(Math.cos(a) * 24.5, Math.sin(a) * 24.5);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fillStyle = '#272b3d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(8, 9, 18, 0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // glowing rune ring
  const glow = 0.35 + 0.25 * Math.sin(time * 2.4);
  ctx.save();
  ctx.globalAlpha = glow;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, 7);
  ctx.stroke();
  ctx.restore();
  drawLevelPips(ctx, level, '#ffd05a');
}

function drawArcher(ctx: CanvasRenderingContext2D, level: number, time: number, angle: number, pulse: number, flash: number): void {
  const grow = 1 + (level - 1) * 0.035;
  // timber legs / frame
  ctx.save();
  ctx.scale(grow, grow);
  poly(ctx, [[-12, 2], [-8, -30], [8, -30], [12, 2]], '#6b4528', 2.4);
  line(ctx, -5, -8, 5, -8, '#3d2615', 1.6);
  line(ctx, -7, -20, 7, -20, '#3d2615', 1.6);
  line(ctx, -6, -27, 5, -8, '#8a5e36', 1.4);
  line(ctx, 6, -27, -5, -8, '#8a5e36', 1.4);
  // platform
  ell(ctx, 0, -31, 20 + (level >= 4 ? 3 : 0), 7.5, '#8a5e36', 2.4);
  ell(ctx, 0, -32.5, 17 + (level >= 4 ? 3 : 0), 5.8, '#a87544', 0);
  // little fence posts
  for (const fx of [-15, 15]) line(ctx, fx, -32, fx, -39, '#5b3a22', 2.6);
  // banner pole & pennant (waves)
  ctx.save();
  ctx.translate(-17, -28);
  line(ctx, 0, 0, 0, -39, '#3d2a1f', 2.5);
  const wave = Math.sin(time * 5 + 1.3) * 2.5;
  ctx.beginPath();
  ctx.moveTo(0.5, -38);
  ctx.quadraticCurveTo(8, -37 + wave, 16, -33 + wave);
  ctx.quadraticCurveTo(8, -31 + wave, 0.5, -27);
  ctx.closePath();
  fs(ctx, '#2f6bff', 1.6);
  ctx.restore();

  // rotating archer + bow at the platform top
  ctx.save();
  ctx.translate(0, -44);
  ctx.rotate(angle);
  // hooded archer body (seen from above/behind)
  ell(ctx, -4, 1, 8.5, 8, '#2f8f62', 2.2);
  ell(ctx, 3, 0, 5.5, 5.2, '#3ba974', 1.8);
  // pointed hood
  poly(ctx, [[4, -5], [11, 0], [4, 6]], '#2f8f62', 1.8);
  // bow
  const drawBack = pulse > 0 ? 4 : 0;
  ctx.beginPath();
  ctx.arc(4, 0, 15, -1.05, 1.05);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.strokeStyle = '#d8b06c';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  // bowstring
  const tipX = 4 + Math.cos(1.05) * 15;
  const tipY = Math.sin(1.05) * 15;
  ctx.beginPath();
  ctx.moveTo(tipX, -tipY);
  ctx.lineTo(4 - 6 - drawBack, 0);
  ctx.lineTo(tipX, tipY);
  ctx.strokeStyle = '#f5ead4';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // nocked arrow when just fired
  if (pulse > 0.15) {
    line(ctx, 4 - drawBack, 0, 29, 0, OUTLINE, 3.4);
    line(ctx, 4 - drawBack, 0, 29, 0, '#d9ffe9', 1.7);
  }
  ctx.restore();
  if (level >= 4) {
    // extra crossbow bolts stuck in the platform
    line(ctx, 8, -35, 14, -39, '#d9ffe9', 1.5);
    line(ctx, -9, -36, -4, -40, '#d9ffe9', 1.5);
  }
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = flash * 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#7dffb2';
    ctx.beginPath();
    ctx.arc(4, -44, 20, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawFlame(ctx: CanvasRenderingContext2D, level: number, time: number, pulse: number, flash: number): void {
  const grow = 1 + (level - 1) * 0.045;
  ctx.save();
  ctx.scale(grow, grow);
  // logs
  ctx.save();
  ctx.translate(0, -4);
  ctx.rotate(0.25);
  ctx.beginPath();
  ctx.roundRect(-24, -3.5, 48, 7, 3);
  fs(ctx, '#5b3a22', 2.2);
  ctx.rotate(-0.5);
  ctx.beginPath();
  ctx.roundRect(-21, -3, 42, 6, 3);
  fs(ctx, '#6f4829', 2.2);
  ctx.restore();
  // tripod legs
  for (const dir of [-1, 0, 1]) {
    line(ctx, dir * 7, -10, dir * 19 + (dir === 0 ? 0 : 0), 5, OUTLINE, 4.6);
    line(ctx, dir * 7, -10, dir * 19, 5, '#4a4250', 2.4);
  }
  // cauldron body
  ctx.beginPath();
  ctx.moveTo(-24, -25);
  ctx.quadraticCurveTo(-27, -6, -13, -4);
  ctx.lineTo(13, -4);
  ctx.quadraticCurveTo(27, -6, 24, -25);
  ctx.closePath();
  fs(ctx, '#342e3d', 2.8);
  // metal highlight
  ctx.beginPath();
  ctx.moveTo(-16, -21);
  ctx.quadraticCurveTo(-19, -11, -12, -7);
  ctx.strokeStyle = 'rgba(190, 180, 210, 0.3)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // rim
  ell(ctx, 0, -25, 25, 7, '#4b4356', 2.6);
  ell(ctx, 0, -25, 20, 5, '#2a1b16', 0, OUTLINE);
  // lava surface
  ctx.save();
  ctx.shadowColor = '#ff8a00';
  ctx.shadowBlur = 10 + flash * 20;
  ell(ctx, 0, -25, 18.5, 4.2, '#ff8b1f', 0, OUTLINE);
  ctx.restore();
  ell(ctx, -4, -25.6, 9, 2, '#ffd24a', 0);
  // rivets
  for (const rx of [-14, -5, 5, 14]) ell(ctx, rx, -9.5, 1.5, 1.5, '#8a8296', 1);

  // animated flames
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const baseY = -26;
  const flames = 5;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < flames; i++) {
      const fx = -15 + (i / (flames - 1)) * 30;
      const seed = i * 1.9 + 0.4;
      const flick = 0.72 + 0.28 * Math.sin(time * (8 + i) + seed * 3) + 0.12 * Math.sin(time * 17 + i);
      const h = (pass === 0 ? 26 : pass === 1 ? 19 : 11) * flick * (0.85 + level * 0.03);
      const w = (pass === 0 ? 8.5 : pass === 1 ? 6 : 3.8) * (0.9 + 0.1 * Math.sin(time * 11 + i));
      const sway = Math.sin(time * 6 + seed * 2) * 3;
      ctx.beginPath();
      ctx.moveTo(fx, baseY + 1);
      ctx.bezierCurveTo(fx - w, baseY - h * 0.3, fx - w * 0.5 + sway, baseY - h * 0.75, fx + sway, baseY - h);
      ctx.bezierCurveTo(fx + w * 0.5 + sway, baseY - h * 0.7, fx + w, baseY - h * 0.3, fx, baseY + 1);
      ctx.closePath();
      ctx.fillStyle = pass === 0 ? 'rgba(255, 92, 20, 0.78)' : pass === 1 ? 'rgba(255, 176, 40, 0.9)' : 'rgba(255, 246, 190, 0.95)';
      ctx.fill();
    }
  }
  // embers
  for (let i = 0; i < 4; i++) {
    const t = (time * (0.6 + i * 0.09) + i * 0.37) % 1;
    const ex = Math.sin(i * 2.1 + time * 2) * (8 + t * 10);
    const ey = baseY - 18 - t * 36;
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = '#ffd05a';
    ctx.beginPath();
    ctx.arc(ex, ey, 1.7, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  // warm glow
  ctx.save();
  ctx.globalAlpha = 0.3 + 0.12 * Math.sin(time * 7) + pulse * 0.2;
  const g = ctx.createRadialGradient(0, -34, 2, 0, -34, 46);
  g.addColorStop(0, 'rgba(255, 150, 40, 0.65)');
  g.addColorStop(1, 'rgba(255, 90, 20, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, -34, 46, 0, 7);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawBallista(ctx: CanvasRenderingContext2D, level: number, angle: number, pulse: number, flash: number): void {
  const grow = 1 + (level - 1) * 0.04;
  // wooden turntable
  ell(ctx, 0, -9, 20, 8, '#6b4528', 2.4);
  ell(ctx, 0, -11, 16, 6, '#8a5e36', 0);
  ctx.save();
  ctx.translate(0, -14);
  ctx.rotate(angle);
  ctx.scale(grow, grow);
  const recoil = pulse > 0 ? -pulse * 12 : 0;
  ctx.translate(recoil, 0);
  // stock
  ctx.beginPath();
  ctx.roundRect(-25, -4.5, 60, 9, 3);
  fs(ctx, '#7b5230', 2.4);
  // stock grain
  line(ctx, -20, -1.5, 28, -1.5, 'rgba(55, 32, 16, 0.55)', 1.2);
  // metal brackets
  for (const bx of [-17, 0, 18]) {
    ctx.beginPath();
    ctx.roundRect(bx - 2.5, -5.5, 5, 11, 1.5);
    fs(ctx, level >= 4 ? '#ffd05a' : '#8f98ad', 1.4);
  }
  // bow arms (two curved steel arms)
  const armSpan = 23 + level * 1.3;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(17, dir * 3);
    ctx.quadraticCurveTo(16, dir * (armSpan * 0.65), -4, dir * armSpan);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#a86b39';
    ctx.lineWidth = 4.2;
    ctx.stroke();
    // steel tip
    ell(ctx, -4, dir * armSpan, 3.2, 3.2, '#c3ccdd', 1.4);
  }
  // string (taut or drawn back when pulsing)
  const drawBack = pulse > 0 ? -10 * pulse : 0;
  ctx.beginPath();
  ctx.moveTo(-4, -armSpan);
  ctx.lineTo(-8 + drawBack, 0);
  ctx.lineTo(-4, armSpan);
  ctx.strokeStyle = '#f5ead4';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // loaded bolt
  line(ctx, -8 + drawBack, 0, 38, 0, OUTLINE, 5);
  line(ctx, -8 + drawBack, 0, 38, 0, '#e6d4b0', 2.8);
  poly(ctx, [[42, 0], [34, -4.2], [34, 4.2]], '#dfe6f2', 1.6);
  // fletching
  poly(ctx, [[-7 + drawBack, 0], [-13 + drawBack, -4], [-10 + drawBack, 0]], '#2f6bff', 1.2);
  // gear wheel at side for flavour
  ctx.beginPath();
  ctx.arc(-11, 0, 3.4, 0, 7);
  fs(ctx, '#aab3c6', 1.4);
  ctx.beginPath();
  ctx.arc(-11, 0, 1.1, 0, 7);
  ctx.fillStyle = '#3b3f50';
  ctx.fill();
  ctx.restore();
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = flash * 1.4;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ffd05a';
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * 30, -14 + Math.sin(angle) * 30, 16, 0, 7);
    ctx.fill();
    ctx.restore();
  }
}

function drawStorm(ctx: CanvasRenderingContext2D, level: number, time: number, pulse: number, flash: number): void {
  const grow = 1 + (level - 1) * 0.045;
  ctx.save();
  ctx.scale(grow, grow);
  // stepped plinth
  ell(ctx, 0, -4, 16, 6.5, '#3b4258', 2.2);
  ell(ctx, 0, -8, 12, 5, '#4b546e', 0);
  // tall obelisk
  const h = 26 + level * 3.5;
  poly(ctx, [[-11, -4], [-7, -h], [7, -h], [11, -4]], '#454d68', 2.6);
  poly(ctx, [[-4.5, -6], [-2.5, -h + 2], [2, -h + 2], [4, -6]], '#5e6888', 0);
  // glowing runes up the spine
  ctx.save();
  ctx.shadowColor = '#5fe6ff';
  ctx.shadowBlur = 7;
  ctx.strokeStyle = '#7deaff';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 3; i++) {
    const ry = -10 - i * 8.5 - (level > 3 ? 2 : 0);
    ctx.beginPath();
    ctx.moveTo(-3.5, ry + 3); ctx.lineTo(0, ry); ctx.lineTo(3.5, ry + 3);
    ctx.stroke();
  }
  ctx.restore();
  // cap
  poly(ctx, [[-9, -h], [0, -h - 6], [9, -h]], '#ffd05a', 2);
  // floating crystal
  const bob = Math.sin(time * 2.5 + 0.6) * 3;
  const cy = -h - 20 + bob;
  ctx.save();
  ctx.shadowColor = '#5fe6ff';
  ctx.shadowBlur = 16 + flash * 24;
  ctx.translate(0, cy);
  ctx.rotate(Math.sin(time * 1.6) * 0.18);
  poly(ctx, [[0, -12], [8, 0], [0, 12], [-8, 0]], '#4fd6ff', 2);
  poly(ctx, [[0, -12], [8, 0], [0, 0]], '#aef6ff', 0);
  poly(ctx, [[-4, -4], [0, -9], [0, 0]], '#e4fdff', 0);
  ctx.restore();
  // orbiting rings
  for (let i = 0; i < level; i++) {
    const ry = cy + 10 + i * 4.2;
    const rx = 17 + i * 2.6 + Math.sin(time * 2 + i) * 1.5;
    ctx.save();
    ctx.globalAlpha = 0.45 - i * 0.05;
    ctx.strokeStyle = '#7deaff';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.ellipse(0, ry, rx, 4.4, 0, 0, 7);
    ctx.stroke();
    ctx.restore();
  }
  // crackling arcs
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const arcs = 2 + Math.floor(level / 2);
  for (let a = 0; a < arcs; a++) {
    const ang = time * 1.9 + (a / arcs) * Math.PI * 2;
    const rad = 24 + 4 * Math.sin(time * 9 + a);
    const ex = Math.cos(ang) * rad;
    const ey = cy + Math.sin(ang) * rad * 0.55;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    const steps = 4;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const jx = (Math.sin(a * 7.3 + s * 3.1 + time * 23) * 4) * (1 - t);
      const jy = (Math.cos(a * 4.1 + s * 2.7 + time * 19) * 4) * (1 - t);
      ctx.lineTo(ex * t + jx, cy + (ey - cy) * t + jy);
    }
    ctx.strokeStyle = 'rgba(110, 230, 255, 0.35)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#d8fbff';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // ambient glow
  const g = ctx.createRadialGradient(0, cy, 2, 0, cy, 40);
  g.addColorStop(0, 'rgba(110, 230, 255, 0.32)');
  g.addColorStop(1, 'rgba(110, 230, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, cy, 40, 0, 7);
  ctx.fill();
  ctx.restore();
  // lightning bolts painted on base for higher levels
  if (level >= 4) {
    poly(ctx, [[-16, 3], [-11, -2], [-14, -1], [-9, -6], [-8, 0]], '#7deaff', 1.2);
  }
  ctx.restore();
}

/**
 * Draw a complete tower at (x, y) (the pad centre). `scope` scales the whole
 * thing for icon rendering; in the world it is 1.
 */
export function drawTowerGraphic(
  ctx: CanvasRenderingContext2D, kind: TowerKey, level: number,
  x: number, y: number, time: number, angle: number, pulse: number, flash: number,
  scope = 1,
): void {
  const def = TOWERS[kind];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scope, scope);
  drawBase(ctx, level, def.color, time);
  switch (kind) {
    case 'archer': drawArcher(ctx, level, time, angle, pulse, flash); break;
    case 'flame': drawFlame(ctx, level, time, pulse, flash); break;
    case 'ballista': drawBallista(ctx, level, angle, pulse, flash); break;
    case 'storm': drawStorm(ctx, level, time, pulse, flash); break;
  }
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.35, flash * 0.8);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#fff2c0';
    ctx.beginPath();
    ctx.ellipse(0, -22, 36, 40, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** Render a static tower illustration into a small UI canvas (for build buttons). */
export function renderTowerIcon(canvas: HTMLCanvasElement, kind: TowerKey, level = 3): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = 72;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const angles: Record<TowerKey, number> = {
    archer: -0.75, flame: 0, ballista: -0.65, storm: 0,
  };
  drawTowerGraphic(ctx, kind, level, 36, 60, 0.7, angles[kind], 0, 0, 0.7);
}
