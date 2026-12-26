// Static illustrated battlefield, cached into an offscreen canvas per resize.
import { PAD_DEFS } from '../game/defs';
import { PATH_HALF_WIDTH, ROAD } from '../game/path';
import { RNG } from '../game/rng';
import type { Layout } from '../layout';
import { WORLD_H, WORLD_W } from '../layout';
import { OUTLINE } from './sprites';

export interface BrazierDef {
  x: number;
  y: number;
}

/** Braziers on the palace forecourt, animated by the renderer. */
export const BRAZIERS: BrazierDef[] = [
  { x: 178, y: 868 },
  { x: 362, y: 868 },
  { x: 486, y: 300 },
  { x: 62, y: 622 },
];

const TREE_ZONES = [
  { x: 26, y: 330, r: 16 },
  { x: 512, y: 356, r: 17 },
  { x: 528, y: 556, r: 15 },
  { x: 34, y: 756, r: 16 },
  { x: 512, y: 758, r: 18 },
  { x: 44, y: 116, r: 18 },
  { x: 498, y: 118, r: 16 },
  { x: 240, y: 94, r: 13 },
  { x: 460, y: 876, r: 13 },
  { x: 68, y: 882, r: 14 },
];

function roadTrace(ctx: CanvasRenderingContext2D): void {
  const pts = ROAD.sampleEvery(8);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

function strokeRoad(ctx: CanvasRenderingContext2D, width: number, color: string, dy = 0): void {
  ctx.save();
  ctx.translate(0, dy);
  roadTrace(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

function drawField(ctx: CanvasRenderingContext2D): void {
  const rng = new RNG(90210);

  // Moonlit grass base.
  const grass = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  grass.addColorStop(0, '#142d28');
  grass.addColorStop(0.45, '#18362b');
  grass.addColorStop(1, '#10231f');
  ctx.fillStyle = grass;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  const glow = ctx.createRadialGradient(290, 430, 30, 290, 430, 520);
  glow.addColorStop(0, 'rgba(155, 220, 160, 0.10)');
  glow.addColorStop(0.6, 'rgba(90, 160, 130, 0.03)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Mottled grass patches.
  for (let i = 0; i < 90; i++) {
    const x = rng.range(0, WORLD_W);
    const y = rng.range(0, WORLD_H);
    const rx = rng.range(20, 80);
    const ry = rng.range(10, 32);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng.range(0, 3), 0, Math.PI * 2);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(158, 214, 150, 0.035)' : i % 3 === 1 ? 'rgba(3, 12, 12, 0.10)' : 'rgba(32, 82, 64, 0.12)';
    ctx.fill();
  }

  // Road: shadow, rim, soil, worn centre.
  strokeRoad(ctx, PATH_HALF_WIDTH * 2 + 28, 'rgba(3, 5, 10, 0.55)', 5);
  strokeRoad(ctx, PATH_HALF_WIDTH * 2 + 16, '#211710');
  strokeRoad(ctx, PATH_HALF_WIDTH * 2 + 6, '#4d3928');
  strokeRoad(ctx, PATH_HALF_WIDTH * 2 - 4, '#6a5239');
  strokeRoad(ctx, PATH_HALF_WIDTH * 2 - 24, 'rgba(128, 102, 72, 0.55)');
  // Soft wheel ruts following the road.
  ctx.save();
  roadTrace(ctx);
  ctx.lineJoin = 'round';
  ctx.setLineDash([16, 22]);
  ctx.strokeStyle = 'rgba(40, 26, 16, 0.24)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  // Roadside stones + interior pebbles.
  const samples = ROAD.sampleEvery(21);
  samples.forEach((s, i) => {
    const t = ROAD.tangentAt(s.dist);
    const nx = -t.y, ny = t.x;
    for (const side of [-1, 1]) {
      if (rng.chance(0.22)) continue;
      const off = side * (PATH_HALF_WIDTH + rng.range(-2, 5));
      const sx = s.x + nx * off + rng.range(-4, 4);
      const sy = s.y + ny * off + rng.range(-4, 4);
      const r = rng.range(3.2, 6.5);
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1.5, r * 1.15, r * 0.8, rng.range(0, 3), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(5, 5, 10, 0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, r * 0.72, rng.range(0, 3), 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? '#9a8365' : i % 3 === 1 ? '#7f6a52' : '#897358';
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 19, 14, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    for (let k = 0; k < 2; k++) {
      const off = rng.range(-PATH_HALF_WIDTH + 9, PATH_HALF_WIDTH - 9);
      const px = s.x + nx * off + rng.range(-8, 8);
      const py = s.y + ny * off + rng.range(-6, 6);
      const pr = rng.range(1.3, 3.2);
      ctx.beginPath();
      ctx.ellipse(px, py, pr * 1.2, pr * 0.7, rng.range(0, 3), 0, 7);
      ctx.fillStyle = k === 0 ? 'rgba(160, 132, 98, 0.30)' : 'rgba(36, 25, 17, 0.28)';
      ctx.fill();
    }
  });

  // Faint runic chevrons pointing toward the palace.
  for (let d = 330; d < ROAD.length - 140; d += 310) {
    const p = ROAD.pointAt(d);
    const t = ROAD.tangentAt(d);
    if (p.y < 20 || p.y > 820) continue;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(t.y, t.x));
    ctx.strokeStyle = 'rgba(255, 214, 138, 0.16)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(k * 13 - 9, -12);
      ctx.lineTo(k * 13 + 4, 0);
      ctx.lineTo(k * 13 - 9, 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Grass tufts, flowers and pebbles off the road.
  const padClear = (x: number, y: number, r: number) =>
    PAD_DEFS.every((p) => Math.hypot(p.x - x, p.y - y) > r + 34);
  let placed = 0;
  for (let i = 0; i < 900 && placed < 150; i++) {
    const x = rng.range(8, WORLD_W - 8);
    const y = rng.range(100, 880);
    if (ROAD.distanceTo(x, y) < PATH_HALF_WIDTH + 12 || !padClear(x, y, 4)) continue;
    // keep the palace forecourt tidy
    if (y > 842 && x > 120 && x < 420) continue;
    placed++;
    if (placed % 5 === 0) {
      // tiny pale flower
      ctx.fillStyle = 'rgba(255, 240, 190, 0.55)';
      ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255, 205, 120, 0.5)';
      ctx.beginPath(); ctx.arc(x + 2.6, y + 1.2, 1.1, 0, 7); ctx.fill();
    } else {
      const h = rng.range(4, 9);
      ctx.strokeStyle = placed % 3 === 0 ? 'rgba(120, 190, 130, 0.36)' : 'rgba(74, 140, 100, 0.5)';
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      for (const a of [-0.5, 0, 0.5]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + a * 4, y - h * 0.6, x + a * 7, y - h);
        ctx.stroke();
      }
    }
  }

  // Rocks.
  for (let i = 0; i < 240; i++) {
    const x = rng.range(14, WORLD_W - 14);
    const y = rng.range(110, 875);
    if (ROAD.distanceTo(x, y) < PATH_HALF_WIDTH + 16 || !padClear(x, y, 16)) continue;
    if (y > 835 && x > 110 && x < 430) continue;
    const r = rng.range(3.5, 8);
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.35, r * 1.2, r * 0.55, 0, 0, 7);
    ctx.fillStyle = 'rgba(3, 6, 10, 0.35)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.72, rng.range(-0.4, 0.4), 0, 7);
    ctx.fillStyle = '#3d4a51';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 14, 20, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x - r * 0.25, y - r * 0.22, r * 0.42, r * 0.25, -0.3, 0, 7);
    ctx.fillStyle = 'rgba(170, 190, 200, 0.22)';
    ctx.fill();
  }

  // Trees around the edges.
  for (const tree of TREE_ZONES) drawTree(ctx, tree.x, tree.y, tree.r);

  // Distant fog entering from the dark forest at the top.
  const fog = ctx.createLinearGradient(0, 0, 0, 180);
  fog.addColorStop(0, 'rgba(5, 8, 16, 0.88)');
  fog.addColorStop(0.55, 'rgba(8, 14, 22, 0.32)');
  fog.addColorStop(1, 'rgba(8, 14, 22, 0)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, 0, WORLD_W, 180);

  // Palace gatehouse.
  drawPalace(ctx);

  // Fiery glow pools for braziers.
  for (const b of BRAZIERS) {
    const g = ctx.createRadialGradient(b.x, b.y - 8, 2, b.x, b.y - 8, 46);
    g.addColorStop(0, 'rgba(255, 160, 60, 0.34)');
    g.addColorStop(0.45, 'rgba(255, 110, 40, 0.12)');
    g.addColorStop(1, 'rgba(255, 110, 40, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y - 8, 46, 0, 7);
    ctx.fill();
  }
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  // shadow
  ctx.beginPath();
  ctx.ellipse(x + 6, y + r * 0.42, r * 1.2, r * 0.5, 0, 0, 7);
  ctx.fillStyle = 'rgba(2, 5, 9, 0.45)';
  ctx.fill();
  // trunk
  ctx.beginPath();
  ctx.moveTo(x - 3.5, y + r * 0.35);
  ctx.lineTo(x - 2.5, y - r * 0.2);
  ctx.lineTo(x + 2.5, y - r * 0.2);
  ctx.lineTo(x + 3.8, y + r * 0.35);
  ctx.closePath();
  ctx.fillStyle = '#3a2a20';
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // canopy blobs
  const blobs: Array<[number, number, number, string]> = [
    [x - r * 0.45, y - r * 0.35, r * 0.72, '#123a31'],
    [x + r * 0.42, y - r * 0.3, r * 0.68, '#123a31'],
    [x, y - r * 0.78, r * 0.82, '#17473a'],
    [x, y - r * 0.32, r * 0.76, '#1c5241'],
  ];
  for (const [bx, by, br, col] of blobs) {
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, 7);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(6, 14, 16, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx - br * 0.25, by - br * 0.32, br * 0.45, 0, 7);
    ctx.fillStyle = 'rgba(126, 200, 150, 0.16)';
    ctx.fill();
  }
  // scattered leaves
  ctx.fillStyle = 'rgba(80, 150, 110, 0.5)';
  for (const [lx, ly, lr] of [[x - r * 0.6, y - r * 1.15, 2], [x + r * 0.55, y - r * 0.95, 1.6], [x + r * 0.1, y - r * 1.42, 1.7]]) {
    ctx.beginPath(); ctx.arc(lx, ly, lr, 0, 7); ctx.fill();
  }
}

function brick(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, r = 2): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(8, 9, 18, 0.62)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

function drawPalace(ctx: CanvasRenderingContext2D): void {
  // Ground shadow under the wall.
  ctx.beginPath();
  ctx.ellipse(270, 900, 180, 68, 0, 0, 7);
  ctx.fillStyle = 'rgba(2, 4, 9, 0.5)';
  ctx.fill();

  // Battlements behind the main wall.
  for (let x = 194; x < 350; x += 22) {
    brick(ctx, x, 846, 14, 18, '#4a4e63', 2);
  }
  // Main wall.
  ctx.beginPath();
  ctx.roundRect(190, 862, 162, 110, 4);
  ctx.fillStyle = '#3b3e55';
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.stroke();
  // Stone brick courses.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 7; col++) {
      const bx = 197 + col * 22 + (row % 2 ? 11 : 0);
      if (bx > 342) continue;
      brick(ctx, bx, 872 + row * 19, 19, 15, row % 2 ? '#43475f' : '#3f4259', 2);
    }
  }

  // Flanking towers.
  for (const [tx, flip] of [[146, 1], [334, -1]] as Array<[number, number]>) {
    // tower body
    ctx.beginPath();
    ctx.roundRect(tx, 838, 62, 132, 4);
    ctx.fillStyle = '#444960';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.stroke();
    // crenellations
    for (let i = 0; i < 3; i++) {
      brick(ctx, tx - 2 + i * 23, 828, 15, 20, '#50556e', 2);
    }
    // tower bricks
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        brick(ctx, tx + 5 + col * 19 + (row % 2 ? 7 : 0), 850 + row * 21, 16, 16, row % 2 ? '#4d526b' : '#484d65', 2);
      }
    }
    // warm window slit
    const wx = tx + 31;
    ctx.beginPath();
    ctx.roundRect(wx - 5, 862, 10, 22, 5);
    ctx.fillStyle = '#1c1622';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 8, 16, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(wx - 2.5, 868, 5, 12, 2.5);
    ctx.fillStyle = '#ffc25c';
    ctx.fill();
    // banner hanging down the tower
    ctx.beginPath();
    ctx.moveTo(tx + 14, 892);
    ctx.lineTo(tx + 40, 892);
    ctx.lineTo(tx + 40, 944);
    ctx.lineTo(tx + 27, 934);
    ctx.lineTo(tx + 14, 944);
    ctx.closePath();
    ctx.fillStyle = '#2748b8';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = '#ffd05a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx + 17, 896);
    ctx.lineTo(tx + 37, 896);
    ctx.stroke();
    // crown emblem
    ctx.save();
    ctx.translate(tx + 27, 918);
    ctx.fillStyle = '#ffd05a';
    ctx.beginPath();
    ctx.moveTo(-8, 5); ctx.lineTo(-8, -2); ctx.lineTo(-3.5, 1.5); ctx.lineTo(0, -6);
    ctx.lineTo(3.5, 1.5); ctx.lineTo(8, -2); ctx.lineTo(8, 5); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
    // flagpole + pennant on outer edge
    const px = tx + (flip === 1 ? 6 : 56);
    ctx.beginPath();
    ctx.moveTo(px, 828);
    ctx.lineTo(px, 802);
    ctx.strokeStyle = '#2a2333';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px, 802);
    ctx.lineTo(px + flip * 23, 808);
    ctx.lineTo(px, 816);
    ctx.closePath();
    ctx.fillStyle = '#e0485e';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // Archway around the gate.
  ctx.beginPath();
  ctx.moveTo(228, 976);
  ctx.lineTo(228, 902);
  ctx.quadraticCurveTo(232, 866, 270, 864);
  ctx.quadraticCurveTo(308, 866, 312, 902);
  ctx.lineTo(312, 976);
  ctx.closePath();
  ctx.fillStyle = '#23253a';
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 4;
  ctx.stroke();
  // Arch stones
  const archStones = [[232, 896], [238, 880], [252, 870], [270, 866], [288, 870], [302, 880], [306, 896], [228, 916], [306, 916]];
  for (const [sx, sy] of archStones) brick(ctx, sx - 5, sy - 8, 13, 15, '#5c607a', 3);

  // Double wooden doors.
  const doorGrad = ctx.createLinearGradient(0, 886, 0, 960);
  doorGrad.addColorStop(0, '#6b4323');
  doorGrad.addColorStop(1, '#422614');
  ctx.beginPath();
  ctx.moveTo(236, 970);
  ctx.lineTo(236, 904);
  ctx.quadraticCurveTo(240, 878, 270, 878);
  ctx.quadraticCurveTo(300, 878, 304, 904);
  ctx.lineTo(304, 970);
  ctx.closePath();
  ctx.fillStyle = doorGrad;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.stroke();
  // Door planks.
  for (const x of [246, 258, 270, 282, 294]) {
    ctx.beginPath();
    ctx.moveTo(x, 884 + Math.abs(270 - x) * 0.55);
    ctx.lineTo(x, 968);
    ctx.strokeStyle = 'rgba(25, 12, 8, 0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  // Iron bands.
  for (const y of [902, 928, 952]) {
    ctx.beginPath();
    ctx.moveTo(236, y);
    ctx.lineTo(304, y);
    ctx.strokeStyle = '#23202e';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Door studs + ring handles.
  ctx.fillStyle = '#d9b45c';
  for (const x of [242, 252, 262, 278, 288, 298]) {
    for (const y of [902, 928, 952]) {
      ctx.beginPath(); ctx.arc(x, y - 0.5, 1.5, 0, 7); ctx.fill();
    }
  }
  for (const hx of [260, 280]) {
    ctx.beginPath();
    ctx.arc(hx, 918, 5, 0, 7);
    ctx.strokeStyle = '#ffd05a';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  // Crown keystone above the arch.
  ctx.save();
  ctx.translate(270, 862);
  ctx.beginPath();
  ctx.moveTo(-12, 6); ctx.lineTo(-12, -3); ctx.lineTo(-5, 2); ctx.lineTo(0, -8);
  ctx.lineTo(5, 2); ctx.lineTo(12, -3); ctx.lineTo(12, 6); ctx.closePath();
  ctx.fillStyle = '#ffd05a';
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Glowing molten runes on the gate (a hint that it is worth defending).
  ctx.save();
  ctx.shadowColor = '#ffb347';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(255, 190, 90, 0.8)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(252, 940); ctx.lineTo(258, 946); ctx.lineTo(252, 952);
  ctx.moveTo(288, 940); ctx.lineTo(282, 946); ctx.lineTo(288, 952);
  ctx.stroke();
  ctx.restore();

  // Palace forecourt steps at the very bottom.
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2f3148' : '#282a3f';
    ctx.fillRect(126 + i * 7, 952 + i * 7, 288 - i * 14, 8);
  }
}

function drawBrazierBase(ctx: CanvasRenderingContext2D, b: BrazierDef): void {
  // Iron tripod bowl (flames are animated by the renderer).
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3.2;
  for (const dx of [-8, 0, 8]) {
    ctx.beginPath();
    ctx.moveTo(dx * 0.5, 2);
    ctx.lineTo(dx, 17);
    ctx.stroke();
  }
  ctx.strokeStyle = '#4a4152';
  ctx.lineWidth = 1.8;
  for (const dx of [-8, 0, 8]) {
    ctx.beginPath();
    ctx.moveTo(dx * 0.5, 2);
    ctx.lineTo(dx, 16);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-11, -5);
  ctx.quadraticCurveTo(0, 8, 11, -5);
  ctx.closePath();
  ctx.fillStyle = '#3a3342';
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // embers
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.ellipse(0, -4, 7, 2.5, 0, 0, 7); ctx.fill();
  ctx.restore();
}

export function buildBackground(layout: Layout): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const rs = layout.renderScale;
  c.width = Math.ceil(WORLD_W * rs);
  c.height = Math.ceil(layout.logicalH * rs);
  const ctx = c.getContext('2d')!;
  ctx.scale(rs, rs);

  // Base outside the field.
  const bg = ctx.createLinearGradient(0, 0, 0, layout.logicalH);
  bg.addColorStop(0, '#060a12');
  bg.addColorStop(0.5, '#0b1520');
  bg.addColorStop(1, '#05080f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WORLD_W, layout.logicalH);

  ctx.save();
  ctx.translate(0, layout.worldOffsetY);
  drawField(ctx);
  for (const b of BRAZIERS) drawBrazierBase(ctx, b);
  ctx.restore();

  // Extra top strip: distant fog and a few stars peeking through.
  const stripTop = layout.worldOffsetY;
  if (stripTop > 0) {
    const fogTop = ctx.createLinearGradient(0, 0, 0, stripTop + 20);
    fogTop.addColorStop(0, '#050912');
    fogTop.addColorStop(0.7, '#0a1420');
    fogTop.addColorStop(1, 'rgba(12, 22, 30, 0)');
    ctx.fillStyle = fogTop;
    ctx.fillRect(0, 0, WORLD_W, stripTop + 20);
    const rng = new RNG(4411);
    for (let i = 0; i < 34; i++) {
      const x = rng.range(0, WORLD_W);
      const y = rng.range(0, stripTop * 0.75);
      const r = rng.range(0.6, 1.5);
      ctx.fillStyle = `rgba(200, 225, 255, ${rng.range(0.2, 0.65)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
  }
  // Extra bottom strip: dark palace steps fading into shadow.
  const fieldBottom = layout.worldOffsetY + WORLD_H;
  if (fieldBottom < layout.logicalH) {
    const h = layout.logicalH - fieldBottom;
    const g = ctx.createLinearGradient(0, fieldBottom, 0, layout.logicalH);
    g.addColorStop(0, '#06090f');
    g.addColorStop(1, '#020408');
    ctx.fillStyle = g;
    ctx.fillRect(0, fieldBottom - 1, WORLD_W, h + 2);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(35, 38, 58, 0.55)' : 'rgba(23, 26, 42, 0.55)';
      ctx.fillRect(96 - i * 10, fieldBottom + 8 + i * 11, 348 + i * 20, 9);
    }
  }

  // Overall edge vignette inside the full canvas.
  const vg = ctx.createRadialGradient(WORLD_W / 2, layout.logicalH * 0.48, 200, WORLD_W / 2, layout.logicalH * 0.48, Math.max(620, layout.logicalH * 0.72));
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, WORLD_W, layout.logicalH);
  return c;
}
