// Procedurally illustrated sprites, pre-rendered into offscreen canvases at 2x.
// Rendering hundreds of monsters then costs one drawImage each instead of
// re-stroking vector paths every frame.

export interface Sprite {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const SS = 2;
export const OUTLINE = '#1b1326';

function makeSprite(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Sprite {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * SS);
  c.height = Math.ceil(h * SS);
  const ctx = c.getContext('2d')!;
  ctx.scale(SS, SS);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  draw(ctx);
  return { canvas: c, w, h };
}

function fs(ctx: CanvasRenderingContext2D, fill: string, lw = 2.2, stroke: string = OUTLINE): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function ell(
  ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number,
  fill: string, lw = 2.2, stroke: string = OUTLINE, rot = 0,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  fs(ctx, fill, lw, stroke);
}

function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, fill: string, lw = 2.2, stroke: string = OUTLINE): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  fs(ctx, fill, lw, stroke);
}

function line(
  ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function eye(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string,
  pupil = '#170f20', pr = r * 0.45, px = 0.5, py = 0.3,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  fs(ctx, color, 1.2);
  ctx.beginPath();
  ctx.arc(x + px, y + py, pr, 0, Math.PI * 2);
  ctx.fillStyle = pupil;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.35, Math.max(0.6, r * 0.22), 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
}

function crownShape(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  const hw = w / 2;
  ctx.beginPath();
  ctx.moveTo(x - hw, y);
  ctx.lineTo(x - hw, y - h * 0.55);
  ctx.lineTo(x - hw * 0.55, y - h * 0.2);
  ctx.lineTo(x, y - h);
  ctx.lineTo(x + hw * 0.55, y - h * 0.2);
  ctx.lineTo(x + hw, y - h * 0.55);
  ctx.lineTo(x + hw, y);
  ctx.closePath();
  fs(ctx, fill, 1.5);
  // Gems
  for (const gx of [-hw * 0.55, 0, hw * 0.55]) {
    ctx.beginPath();
    ctx.arc(x + gx, y - h * 0.28, Math.max(0.8, w * 0.07), 0, Math.PI * 2);
    ctx.fillStyle = '#ff4d6d';
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

function drawGhoul(ctx: CanvasRenderingContext2D): void {
  // feet
  ell(ctx, 10, 32, 5, 3, '#5fa637');
  ell(ctx, 24, 32, 5, 3, '#5fa637');
  // little arms
  ell(ctx, 5, 24, 4, 5, '#6fc043', 2, OUTLINE, -0.5);
  ell(ctx, 29, 24, 4, 5, '#6fc043', 2, OUTLINE, 0.5);
  // pointy ears
  poly(ctx, [[9, 12], [1, 7], [5, 16]], '#73c746');
  poly(ctx, [[25, 12], [33, 7], [29, 16]], '#73c746');
  // body
  ell(ctx, 17, 24, 10, 9, '#7dd04a');
  ell(ctx, 15.5, 26.5, 5.2, 4.4, '#a5e86a', 0);
  // head
  ell(ctx, 17, 15, 10.2, 9.8, '#8ade54');
  ell(ctx, 14, 10.5, 4.6, 2.6, '#b9f27a', 0, OUTLINE, -0.25);
  // eyes
  eye(ctx, 12.6, 15, 3.2, '#ffe052', '#1a1122', 1.6, 0.7, 0.3);
  eye(ctx, 21.4, 15, 3.2, '#ffe052', '#1a1122', 1.6, 0.7, 0.3);
  // brows
  line(ctx, 9.5, 11.2, 14.5, 12.2, OUTLINE, 1.5);
  line(ctx, 24.5, 11.2, 19.5, 12.2, OUTLINE, 1.5);
  // jagged mouth
  ctx.beginPath();
  ctx.moveTo(11.5, 21.2);
  ctx.quadraticCurveTo(17, 25.6, 22.5, 21.2);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  poly(ctx, [[13.5, 22.2], [15, 25], [16.4, 22.7]], '#fff3d6', 0.8);
  poly(ctx, [[18.2, 22.7], [19.6, 25], [21, 22.1]], '#fff3d6', 0.8);
}

function drawOrc(ctx: CanvasRenderingContext2D): void {
  // legs/feet
  ell(ctx, 13, 42, 6.5, 3.4, '#7c3c22');
  ell(ctx, 30, 42, 6.5, 3.4, '#7c3c22');
  // axe behind right shoulder
  line(ctx, 38, 22, 42, 43, '#6b4226', 3);
  ctx.beginPath();
  ctx.moveTo(36.5, 12);
  ctx.quadraticCurveTo(45, 12, 45.5, 24);
  ctx.quadraticCurveTo(40, 26, 35, 22);
  ctx.closePath();
  fs(ctx, '#aeb8c9', 1.8);
  // body
  ell(ctx, 22, 31, 13.5, 12, '#dd5c38');
  // belt
  ctx.beginPath();
  ctx.moveTo(11, 34);
  ctx.quadraticCurveTo(22, 39, 33, 34);
  ctx.strokeStyle = '#3a241b';
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(22, 36.5, 2.8, 0, Math.PI * 2);
  fs(ctx, '#ffd05a', 1.4);
  // shoulder plates
  ell(ctx, 8.5, 23.5, 6.5, 5.5, '#667085', 2, OUTLINE, -0.4);
  ell(ctx, 35.5, 23.5, 6.5, 5.5, '#667085', 2, OUTLINE, 0.4);
  ell(ctx, 7.5, 22, 2.2, 1.7, '#95a2b8', 0);
  ell(ctx, 36.5, 22, 2.2, 1.7, '#95a2b8', 0);
  // ears
  poly(ctx, [[12.5, 15], [4.5, 10.5], [9.5, 19]], '#c24d2e');
  poly(ctx, [[31.5, 15], [39.5, 10.5], [34.5, 19]], '#c24d2e');
  // head
  ell(ctx, 22, 17, 11, 10.5, '#e86b41');
  // jaw
  ell(ctx, 22, 23.5, 7.5, 4.5, '#c24d2e', 1.6);
  // tusks
  poly(ctx, [[16.5, 23], [15.2, 15.8], [19, 21.2]], '#fff1d0', 1.2);
  poly(ctx, [[27.5, 23], [28.8, 15.8], [25, 21.2]], '#fff1d0', 1.2);
  // iron cap
  ctx.beginPath();
  ctx.arc(22, 16, 11.2, Math.PI * 1.06, Math.PI * 1.94);
  ctx.closePath();
  fs(ctx, '#596478', 2);
  line(ctx, 22, 5.5, 22, 12, '#3d4656', 1.4);
  // horns
  poly(ctx, [[12.5, 9.5], [6, 3], [16.5, 6.5]], '#e9dcc4', 1.6);
  poly(ctx, [[31.5, 9.5], [38, 3], [27.5, 6.5]], '#e9dcc4', 1.6);
  // eyes and brows
  eye(ctx, 17.5, 17, 2.5, '#ffe052', '#1a1122', 1.3, 0.5, 0.3);
  eye(ctx, 26.5, 17, 2.5, '#ffe052', '#1a1122', 1.3, 0.5, 0.3);
  line(ctx, 14, 13.7, 20, 15, OUTLINE, 1.7);
  line(ctx, 30, 13.7, 24, 15, OUTLINE, 1.7);
  // scar
  line(ctx, 31, 24, 34, 28, '#7c2c1c', 1.3);
}

function drawOgre(ctx: CanvasRenderingContext2D): void {
  // feet
  ell(ctx, 19, 57, 9, 4.5, '#7d5a2a');
  ell(ctx, 45, 57, 9, 4.5, '#7d5a2a');
  // club arm behind
  line(ctx, 55, 44, 61, 17, '#6b4226', 5.5);
  ell(ctx, 61, 14, 7, 9, '#8a5a32', 2.4, OUTLINE, 0.35);
  for (const [sx, sy] of [[57, 10], [64, 9], [66, 15]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#d9c7a3';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // body
  ell(ctx, 32, 38, 22, 20, '#b9873f');
  ell(ctx, 32, 42, 13.5, 12.5, '#d9ac5c', 0);
  line(ctx, 22, 48, 42, 48, '#a87935', 1.4);
  // loincloth
  poly(ctx, [[22, 49], [42, 49], [45, 58], [38, 55], [32, 59], [26, 55], [19, 58]], '#4a2e5a', 2);
  ctx.beginPath();
  ctx.arc(32, 53, 2.6, 0, Math.PI * 2);
  fs(ctx, '#ffd05a', 1.2);
  // fists
  ell(ctx, 9, 40, 8.5, 8.5, '#c08f45');
  ell(ctx, 55, 42, 8, 8, '#c08f45');
  line(ctx, 6, 38, 11, 40, OUTLINE, 1.4);
  line(ctx, 7, 42, 12, 43, OUTLINE, 1.4);
  // ears
  poly(ctx, [[20, 18], [11, 12], [17, 24]], '#a17235');
  poly(ctx, [[44, 18], [53, 12], [47, 24]], '#a17235');
  // head
  ell(ctx, 32, 20, 14, 12, '#c49448');
  // underbite jaw
  ell(ctx, 32, 27, 9.5, 5.6, '#a67835', 1.8);
  poly(ctx, [[24.5, 26], [23, 17.5], [27.5, 23.5]], '#fff1d0', 1.3);
  poly(ctx, [[39.5, 26], [41, 17.5], [36.5, 23.5]], '#fff1d0', 1.3);
  // brow
  line(ctx, 21, 15.5, 30, 17.5, OUTLINE, 2.4);
  line(ctx, 43, 15.5, 34, 17.5, OUTLINE, 2.4);
  eye(ctx, 26, 19.2, 2.4, '#ffe052', '#1a1122', 1.3, 0.45, 0.25);
  eye(ctx, 38, 19.2, 2.4, '#ffe052', '#1a1122', 1.3, 0.45, 0.25);
  // topknot / horn nubs
  poly(ctx, [[27, 9], [30, 3], [33, 4.5], [36, 9]], '#6d4c22', 1.8);
  // scar
  line(ctx, 20, 34, 26, 40, '#8a5e29', 1.5);
  line(ctx, 38, 34, 44, 40, '#8a5e29', 1.5);
  // body pimples
  ctx.beginPath(); ctx.arc(44, 29, 1.6, 0, 7); fs(ctx, '#96702f', 1, OUTLINE);
  ctx.beginPath(); ctx.arc(19, 31, 1.4, 0, 7); fs(ctx, '#96702f', 1, OUTLINE);
}

function drawHexer(ctx: CanvasRenderingContext2D): void {
  // staff
  line(ctx, 30, 39, 32, 9, '#5a3c26', 2.8);
  ctx.save();
  ctx.shadowColor = '#ff65ee';
  ctx.shadowBlur = 8;
  ell(ctx, 32, 7.5, 4.6, 4.6, '#ff7bd9', 1.8, OUTLINE);
  ctx.restore();
  ell(ctx, 31, 6.2, 1.5, 1.4, '#ffe4fb', 0);
  // robe
  ctx.beginPath();
  ctx.moveTo(18, 9);
  ctx.bezierCurveTo(9, 12, 8, 26, 4.5, 39);
  ctx.lineTo(10, 36.5);
  ctx.lineTo(14, 40);
  ctx.lineTo(19.5, 36.5);
  ctx.lineTo(25, 40);
  ctx.lineTo(29.5, 37);
  ctx.lineTo(31, 39);
  ctx.bezierCurveTo(28, 25, 27, 12, 18, 9);
  ctx.closePath();
  fs(ctx, '#6936b8', 2.3);
  // robe folds
  line(ctx, 15, 24, 11, 36, '#4b2390', 1.6);
  line(ctx, 21, 25, 23, 36, '#834ee0', 1.6);
  // hood
  ell(ctx, 18, 17, 9.5, 10.5, '#7945cc');
  ell(ctx, 18, 18.2, 6.3, 6.8, '#1d102f', 1.6, OUTLINE);
  // glowing eyes
  ctx.save();
  ctx.shadowColor = '#ff65ee';
  ctx.shadowBlur = 6;
  ell(ctx, 15.4, 17.6, 1.7, 2.2, '#ff7cf0', 0, OUTLINE, -0.2);
  ell(ctx, 20.6, 17.6, 1.7, 2.2, '#ff7cf0', 0, OUTLINE, 0.2);
  ctx.restore();
  // gold collar
  ctx.beginPath();
  ctx.moveTo(11, 26.5);
  ctx.quadraticCurveTo(18, 31, 25, 26.5);
  ctx.strokeStyle = '#ffd05a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(18, 29.5, 2, 0, 7);
  fs(ctx, '#ffd05a', 1.2);
  // hand
  ell(ctx, 28, 25, 3, 2.6, '#cfa4ff', 1.4);
}

function drawSpider(ctx: CanvasRenderingContext2D): void {
  const leg = '#5a195f';
  for (const [x1, y1, x2, y2, x3, y3] of [
    [12, 14, 7, 8, 2, 9], [15, 16, 11, 22, 5, 24], [18, 17, 17, 23, 14, 25],
    [20, 14, 22, 8, 26, 7],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 3.6; ctx.stroke();
    ctx.strokeStyle = leg; ctx.lineWidth = 2; ctx.stroke();
  }
  // mirrored legs
  for (const [x1, y1, x2, y2, x3, y3] of [
    [11, 14, 8, 20, 3, 19], [16, 13, 14, 7, 9, 6],
  ]) {
    ctx.beginPath();
    ctx.moveTo(30 - x1, y1); ctx.lineTo(30 - x2, y2); ctx.lineTo(30 - x3, y3);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 3.6; ctx.stroke();
    ctx.strokeStyle = leg; ctx.lineWidth = 2; ctx.stroke();
  }
  // abdomen
  ell(ctx, 11, 14.5, 7.5, 6.2, '#8f2f96');
  ell(ctx, 9.5, 13, 3.2, 2.2, '#c45ac9', 0, OUTLINE, -0.4);
  line(ctx, 11, 10, 11, 19, '#5f1f66', 1.2);
  // head
  ell(ctx, 21, 15, 5.6, 4.8, '#b23da7');
  // eyes
  for (const [ex, ey] of [[21, 13], [24, 13.4], [22.6, 15.6], [19.4, 15.2]]) {
    ctx.beginPath(); ctx.arc(ex, ey, 1.05, 0, 7); ctx.fillStyle = '#ffea4d'; ctx.fill();
  }
  // fangs
  poly(ctx, [[24.6, 17.5], [27.2, 21.5], [25.4, 18.4]], '#fff1d0', 0.9);
  poly(ctx, [[22.2, 18.2], [23.2, 22], [23.4, 18.2]], '#fff1d0', 0.9);
}

// ---------------------------------------------------------------------------
// Bosses
// ---------------------------------------------------------------------------

function drawOgreKing(ctx: CanvasRenderingContext2D): void {
  // massive cleaver on right (behind body)
  line(ctx, 86, 82, 101, 26, '#5e3b23', 6);
  ctx.beginPath();
  ctx.moveTo(90, 38);
  ctx.quadraticCurveTo(115, 28, 118, 56);
  ctx.quadraticCurveTo(113, 72, 99, 64);
  ctx.lineTo(94, 48);
  ctx.closePath();
  fs(ctx, '#b7c2d6', 3);
  line(ctx, 104, 38, 108, 60, '#7c8aa3', 2.2);
  // legs
  ell(ctx, 38, 102, 15, 8, '#5f2a1e', 3);
  ell(ctx, 78, 102, 15, 8, '#5f2a1e', 3);
  // armored skirt
  poly(ctx, [[36, 82], [82, 82], [90, 102], [74, 96], [60, 104], [46, 96], [30, 102]], '#3d2a4d', 3);
  for (const [sx, sy] of [[44, 94], [60, 98], [76, 94]]) {
    ell(ctx, sx, sy, 3.2, 3.8, '#e9dcc4', 1.6);
  }
  // body
  ell(ctx, 59, 66, 35, 31, '#bf4a32', 3.2);
  ell(ctx, 59, 72, 22, 19, '#e08748', 0);
  // abs
  line(ctx, 50, 66, 50, 78, '#a33b28', 2);
  line(ctx, 68, 66, 68, 78, '#a33b28', 2);
  line(ctx, 50, 76, 68, 76, '#a33b28', 2);
  // belt skull
  ell(ctx, 59, 86, 7.5, 6.2, '#f0e3c8', 2.2);
  ctx.beginPath(); ctx.arc(56, 85.5, 1.7, 0, 7); ctx.fillStyle = OUTLINE; ctx.fill();
  ctx.beginPath(); ctx.arc(62, 85.5, 1.7, 0, 7); ctx.fillStyle = OUTLINE; ctx.fill();
  // spiked pauldrons
  ell(ctx, 20, 48, 15, 12, '#4d5568', 3, OUTLINE, -0.35);
  ell(ctx, 98, 48, 15, 12, '#4d5568', 3, OUTLINE, 0.35);
  for (const [bx, by, tx, ty] of [[10, 38, 3, 28], [24, 35, 22, 23], [108, 38, 116, 27], [95, 35, 98, 22]]) {
    poly(ctx, [[bx - 4, by + 4], [tx, ty], [bx + 4, by + 4]], '#d9cfc0', 2);
  }
  // fists
  ell(ctx, 21, 75, 14, 14, '#cf5839', 3);
  ell(ctx, 97, 78, 14, 14, '#cf5839', 3);
  line(ctx, 15, 71, 25, 74, OUTLINE, 2.2);
  line(ctx, 94, 74, 104, 72, OUTLINE, 2.2);
  // ears
  poly(ctx, [[39, 30], [24, 21], [33, 39]], '#a33b28', 2.6);
  poly(ctx, [[79, 30], [94, 21], [85, 39]], '#a33b28', 2.6);
  // head
  ell(ctx, 59, 33, 22, 19, '#d05a38', 3);
  // heavy jaw
  ell(ctx, 59, 43, 15, 9, '#a33b28', 2.4);
  poly(ctx, [[47, 41], [43.5, 26], [51, 36]], '#fff1d0', 2.2);
  poly(ctx, [[71, 41], [74.5, 26], [67, 36]], '#fff1d0', 2.2);
  // brows + eyes
  line(ctx, 41, 26, 55, 30, OUTLINE, 4);
  line(ctx, 77, 26, 63, 30, OUTLINE, 4);
  ctx.save();
  ctx.shadowColor = '#ffe052';
  ctx.shadowBlur = 5;
  ell(ctx, 49, 32.5, 4, 3.4, '#ffe052', 1.4);
  ell(ctx, 69, 32.5, 4, 3.4, '#ffe052', 1.4);
  ctx.restore();
  ell(ctx, 50, 33, 1.5, 1.8, '#2a1010', 0);
  ell(ctx, 70, 33, 1.5, 1.8, '#2a1010', 0);
  // big iron crown
  ell(ctx, 59, 12, 18, 8, '#8a6b2c', 2.4);
  crownShape(ctx, 59, 11, 33, 20, '#ffd05a');
  // face scars
  line(ctx, 40, 44, 48, 52, '#7d2a1c', 2.2);
}

function drawBroodmother(ctx: CanvasRenderingContext2D): void {
  const dark = '#4a1355';
  const legColor = '#3b1145';
  // long legs, four per side, fanned out
  const legs: Array<[number, number, number, number, number, number]> = [
    [57, 52, 38, 36, 12, 44],
    [60, 58, 34, 63, 6, 84],
    [64, 64, 44, 80, 20, 94],
    [70, 68, 60, 86, 44, 98],
  ];
  for (const [x1, y1, x2, y2, x3, y3] of legs) {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = legColor; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2); ctx.lineTo(x3, y3);
    ctx.strokeStyle = '#8b2a95'; ctx.lineWidth = 2.2; ctx.stroke();
    // spike at joint
    poly(ctx, [[x2 - 5, y2], [x2 - 2, y2 - 11], [x2 + 3, y2 - 2]], '#e9dcc4', 1.6);
  }
  // underside legs mirrored (top side)
  for (const [x1, y1, x2, y2, x3, y3] of legs) {
    const my = 96 - y1, my2 = 96 - y2, my3 = 96 - y3;
    ctx.beginPath();
    ctx.moveTo(118 - x1, my - 0); ctx.lineTo(118 - x2, my2); ctx.lineTo(118 - x3, my3);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = legColor; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(118 - x2, my2); ctx.lineTo(118 - x3, my3);
    ctx.strokeStyle = '#8b2a95'; ctx.lineWidth = 2.2; ctx.stroke();
    poly(ctx, [[118 - x2 + 5, my2], [118 - x2 + 2, my2 - 11], [118 - x2 - 3, my2 - 2]], '#e9dcc4', 1.6);
  }
  // abdomen (big, left/back, facing right)
  ctx.save();
  ctx.shadowColor = '#c03bff';
  ctx.shadowBlur = 14;
  ell(ctx, 36, 50, 27, 23, '#7a2190', 4);
  ctx.restore();
  ell(ctx, 34, 45, 17, 12, '#a23bb8', 0, OUTLINE, -0.25);
  // egg sacs / glowing pustules
  for (const [ex, ey, er] of [[26, 46, 6], [40, 40, 5], [44, 54, 6.5], [28, 58, 5], [14, 52, 4.2]]) {
    ctx.save();
    ctx.shadowColor = '#ff77d9';
    ctx.shadowBlur = 8;
    ell(ctx, ex, ey, er, er * 0.9, '#ff8ee2', 1.8);
    ctx.restore();
    ell(ctx, ex - er * 0.25, ey - er * 0.3, er * 0.3, er * 0.24, '#ffe0f7', 0);
  }
  // thorax
  ell(ctx, 68, 55, 19, 16, '#4d175f', 3.6);
  ell(ctx, 68, 51, 12, 8, '#7a2d91', 0);
  // head cluster
  ell(ctx, 86, 59, 14, 12, '#5e1c72', 3.4);
  // extra eyes cluster
  for (const [ex, ey, er] of [[78, 54, 2.5], [83, 51, 2], [75, 60, 2], [86, 59, 3.2], [91, 55, 2.3], [92, 63, 2.7]]) {
    ctx.save();
    ctx.shadowColor = '#ff3b5c';
    ctx.shadowBlur = 5;
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, 7); ctx.fillStyle = '#ff4d5f'; ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.arc(ex + 0.4, ey + 0.4, er * 0.4, 0, 7); ctx.fillStyle = '#2a0812'; ctx.fill();
  }
  // mandibles
  poly(ctx, [[95, 66], [108, 76], [99, 70]], '#fff1d0', 2.2);
  poly(ctx, [[91, 70], [100, 82], [93, 73]], '#fff1d0', 2.2);
  // crown-like horn crest
  for (const [sx, sy, tx, ty] of [[66, 41, 62, 26], [74, 40, 77, 25], [82, 46, 91, 34]]) {
    poly(ctx, [[sx - 4, sy], [tx, ty], [sx + 4, sy]], '#e9dcc4', 2.2);
  }
  line(ctx, 84, 58, 89, 62, '#ffcf5a', 1.8);
  line(ctx, 96, 64, 101, 60, '#ffcf5a', 1.8);
}

function drawLichKing(ctx: CanvasRenderingContext2D): void {
  // rising ghostly aura
  ctx.save();
  ctx.globalAlpha = 0.35;
  const grad = ctx.createRadialGradient(48, 56, 6, 48, 58, 48);
  grad.addColorStop(0, '#6ff2ff');
  grad.addColorStop(1, 'rgba(40,180,220,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(48, 58, 44, 46, 0, 0, 7);
  ctx.fill();
  ctx.restore();
  // tattered robe
  ctx.beginPath();
  ctx.moveTo(48, 14);
  ctx.bezierCurveTo(28, 18, 24, 42, 14, 86);
  ctx.lineTo(24, 78);
  ctx.lineTo(29, 94);
  ctx.lineTo(38, 82);
  ctx.lineTo(46, 98);
  ctx.lineTo(54, 82);
  ctx.lineTo(64, 95);
  ctx.lineTo(69, 78);
  ctx.lineTo(81, 86);
  ctx.bezierCurveTo(72, 42, 68, 18, 48, 14);
  ctx.closePath();
  fs(ctx, '#173a52', 3.2);
  // inner robe panel
  ctx.beginPath();
  ctx.moveTo(48, 34);
  ctx.lineTo(35, 84);
  ctx.lineTo(44, 76);
  ctx.lineTo(48, 90);
  ctx.lineTo(53, 76);
  ctx.lineTo(61, 84);
  ctx.closePath();
  fs(ctx, '#0f2639', 2);
  // glowing runes
  ctx.save();
  ctx.shadowColor = '#5ff3ff';
  ctx.shadowBlur = 7;
  for (const [rx, ry] of [[44, 48], [52, 56], [42, 66], [55, 70]]) {
    line(ctx, rx, ry, rx + 3, ry + 5, '#6ff5ff', 2);
    line(ctx, rx + 3, ry, rx, ry + 5, '#6ff5ff', 2);
  }
  ctx.restore();
  // bone pauldrons
  ell(ctx, 21, 38, 13, 9, '#d9d3c2', 2.6, OUTLINE, -0.45);
  ell(ctx, 75, 38, 13, 9, '#d9d3c2', 2.6, OUTLINE, 0.45);
  for (const [sx, sy, tx, ty] of [[11, 32, 4, 22], [21, 28, 20, 16], [85, 32, 92, 22], [75, 28, 76, 16]]) {
    poly(ctx, [[sx - 3, sy + 2], [tx, ty], [sx + 3, sy + 2]], '#e9e2d2', 1.8);
  }
  // skeletal hands
  ell(ctx, 18, 62, 5, 5, '#e6dfce', 2);
  line(ctx, 15, 60, 13, 57, OUTLINE, 1.4);
  line(ctx, 14, 63, 11, 62, OUTLINE, 1.4);
  ell(ctx, 79, 60, 6, 6, '#e6dfce', 2);
  // skull
  ell(ctx, 48, 34, 16, 16, '#eee7d7', 2.8);
  ell(ctx, 48, 43, 10, 8, '#d9d0bc', 2.2);
  // eye sockets
  ctx.save();
  ctx.shadowColor = '#5ff5ff';
  ctx.shadowBlur = 9;
  ell(ctx, 41.5, 35, 4.2, 4.6, '#5ff5ff', 1.6, OUTLINE);
  ell(ctx, 54.5, 35, 4.2, 4.6, '#5ff5ff', 1.6, OUTLINE);
  ctx.restore();
  ell(ctx, 42, 35.5, 1.4, 2.2, '#07252f', 0);
  ell(ctx, 55, 35.5, 1.4, 2.2, '#07252f', 0);
  // nose cavity
  poly(ctx, [[48, 38], [45.5, 44], [50.5, 44]], '#3b3644', 1.2);
  // jaw teeth
  for (let i = -2; i <= 2; i++) line(ctx, 48 + i * 3, 46, 48 + i * 3, 49.5, '#3b3644', 1.4);
  // beard wisps
  line(ctx, 40, 48, 42, 56, '#9b93a1', 2);
  line(ctx, 56, 48, 54, 56, '#9b93a1', 2);
  // crown
  crownShape(ctx, 48, 18, 30, 18, '#d8b04a');
  ell(ctx, 39, 15, 2.4, 2.4, '#5ff5ff', 1, OUTLINE);
  ell(ctx, 48, 10, 2.6, 2.6, '#5ff5ff', 1, OUTLINE);
  ell(ctx, 57, 15, 2.4, 2.4, '#5ff5ff', 1, OUTLINE);
  // staff
  line(ctx, 86, 30, 83, 98, '#3f3b47', 4.2);
  ctx.save();
  ctx.shadowColor = '#5ff5ff';
  ctx.shadowBlur = 16;
  ell(ctx, 87, 25, 9, 9.5, '#74f7ff', 2.8);
  ctx.restore();
  ell(ctx, 84.5, 22, 2.8, 3.2, '#e2fdff', 0);
  // bone fingers around staff
  for (const fy of [50, 56, 62]) ell(ctx, 83, fy, 4.4, 2.4, '#e6dfce', 1.6);
}

// ---------------------------------------------------------------------------
// Rider (king / queen, two gallop frames)
// ---------------------------------------------------------------------------

function drawRider(ctx: CanvasRenderingContext2D, variant: 'king' | 'queen', frame: number): void {
  const royal = variant === 'king' ? '#2f6bff' : '#e0447a';
  const royalDark = variant === 'king' ? '#1c3d9c' : '#9c2350';
  const gold = '#ffd05a';
  const horse = '#f4ecd9';
  const horseShade = '#d6c9ad';
  const stripes = variant === 'king' ? '#3558c8' : '#b43662';

  // ---- horse legs (behind body) ----------------------------------------
  const legPairs: Array<[number, number, number, number, number, number]> = frame === 0
    ? [[62, 56, 75, 66, 76, 76], [68, 56, 62, 68, 67, 77], [28, 56, 16, 68, 15, 77], [23, 56, 33, 68, 30, 77]]
    : [[62, 56, 68, 68, 64, 77], [68, 56, 78, 66, 80, 75], [28, 56, 36, 68, 40, 77], [23, 56, 12, 67, 9, 76]];
  for (const [x1, y1, x2, y2, x3, y3] of legPairs) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) / 2 + (x2 > x1 ? 3 : -3), (y1 + y2) / 2, x2, y2);
    ctx.lineTo(x3, y3);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 7.2; ctx.stroke();
    ctx.strokeStyle = horse; ctx.lineWidth = 3.8; ctx.stroke();
    // hoof
    ctx.beginPath();
    ctx.arc(x3, y3, 3.6, 0, 7);
    fs(ctx, '#3c3144', 1.6);
  }

  // ---- tail -------------------------------------------------------------
  ctx.beginPath();
  ctx.moveTo(22, 44);
  ctx.bezierCurveTo(10, 34, 6, 48 + (frame === 0 ? 2 : -3), 2 + (frame === 0 ? 0 : 3), 52 + (frame === 0 ? 3 : -2));
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 9; ctx.stroke();
  ctx.strokeStyle = variant === 'king' ? '#dce9ff' : '#ffe5ee'; ctx.lineWidth = 5; ctx.stroke();
  ctx.strokeStyle = royal; ctx.lineWidth = 2.2; ctx.stroke();

  // ---- caparison (royal cloth) -----------------------------------------
  ctx.beginPath();
  ctx.moveTo(24, 42);
  ctx.quadraticCurveTo(44, 36, 64, 42);
  ctx.lineTo(66, 59);
  ctx.lineTo(56, 55);
  ctx.lineTo(48, 61);
  ctx.lineTo(40, 55);
  ctx.lineTo(32, 61);
  ctx.lineTo(24, 55);
  ctx.closePath();
  fs(ctx, royal, 2.2);
  ctx.beginPath();
  ctx.moveTo(25, 53);
  ctx.quadraticCurveTo(44, 59, 65, 53);
  ctx.strokeStyle = gold; ctx.lineWidth = 2.2; ctx.stroke();
  // little crown emblem on cloth
  poly(ctx, [[44, 48], [41, 51.5], [42, 48.5], [44, 50.5], [46, 48.5], [47, 51.5]], gold, 1.1);

  // ---- horse body & neck ------------------------------------------------
  ctx.beginPath();
  ctx.ellipse(43, 48, 24, 11.5, -0.04, 0, Math.PI * 2);
  fs(ctx, horse, 2.4);
  ctx.beginPath();
  ctx.ellipse(42, 52.5, 16, 5, 0, 0, 7);
  ctx.fillStyle = horseShade;
  ctx.fill();
  // neck
  ctx.beginPath();
  ctx.moveTo(58, 43);
  ctx.quadraticCurveTo(66, 34, 72, 28);
  ctx.lineTo(80, 33);
  ctx.quadraticCurveTo(72, 42, 65, 51);
  ctx.closePath();
  fs(ctx, horse, 2.4);
  // head
  ctx.beginPath();
  ctx.moveTo(69, 27);
  ctx.quadraticCurveTo(74, 20, 81, 23);
  ctx.lineTo(88, 30);
  ctx.quadraticCurveTo(89, 35, 83, 36);
  ctx.lineTo(75, 35);
  ctx.closePath();
  fs(ctx, horse, 2.4);
  // ear
  poly(ctx, [[71, 26], [73, 17], [77, 22]], horse, 2.2);
  // nose highlight
  ell(ctx, 86, 32.5, 2.2, 1.8, '#e3d4c0', 0);
  // eye
  eye(ctx, 78.5, 27.5, 2, '#ffe37a', '#1b1326', 1.1, 0.3, 0.2);
  // bridle & mane
  line(ctx, 80, 25, 84, 35, gold, 1.9);
  ctx.beginPath();
  ctx.moveTo(72, 24);
  ctx.quadraticCurveTo(64 + (frame ? -1 : 2), 28, 61, 36 + (frame ? 1 : -1));
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 6.2; ctx.stroke();
  ctx.strokeStyle = variant === 'king' ? '#dce9ff' : '#ffe5ee'; ctx.lineWidth = 3.4; ctx.stroke();
  // spot
  ell(ctx, 34, 45, 4.5, 3, '#e2d7c2', 0, OUTLINE, -0.2);

  // ---- rider ------------------------------------------------------------
  // cape behind
  ctx.beginPath();
  ctx.moveTo(44, 26);
  ctx.bezierCurveTo(32, 24, 22, 30 + (frame ? -2 : 2), 16, 38 + (frame ? 2 : -2));
  ctx.bezierCurveTo(26, 40, 36, 36, 47, 34);
  ctx.closePath();
  fs(ctx, royalDark, 2.2);
  // torso
  ell(ctx, 47, 31, 7.6, 9.8, royal, 2.2, OUTLINE, -0.08);
  // chest emblem
  ctx.beginPath(); ctx.arc(48, 31, 2.2, 0, 7); fs(ctx, gold, 1.1);
  // belt
  line(ctx, 42, 35.5, 53, 36, gold, 2.2);
  // saddle
  ell(ctx, 45, 41.5, 11, 4.5, '#6b4226', 2);
  ell(ctx, 45, 40.5, 8, 2.8, '#8f5d37', 0);

  // head
  ell(ctx, 50, 19.5, 6.8, 7.2, '#f5c69c', 2.2);
  if (variant === 'king') {
    // beard + moustache
    ctx.beginPath();
    ctx.moveTo(45, 22.5);
    ctx.quadraticCurveTo(48, 23.5, 51, 22.5);
    ctx.quadraticCurveTo(52, 28, 48.5, 27.5);
    ctx.quadraticCurveTo(44, 28, 45, 22.5);
    ctx.closePath();
    fs(ctx, '#6b3f22', 1.4);
    // eye
    ctx.beginPath(); ctx.arc(53, 18.8, 1.1, 0, 7); ctx.fillStyle = '#1b1326'; ctx.fill();
    // crown
    crownShape(ctx, 50, 13, 15, 11, gold);
  } else {
    // hair flowing behind
    ctx.beginPath();
    ctx.moveTo(46, 14.5);
    ctx.bezierCurveTo(37, 16, 35, 27, 37 + (frame ? -1 : 1), 35);
    ctx.bezierCurveTo(42, 32, 44, 26, 46, 22);
    ctx.closePath();
    fs(ctx, '#9c4a1e', 2);
    // face / eye / lips
    ctx.beginPath(); ctx.arc(53.2, 18.8, 1.15, 0, 7); ctx.fillStyle = '#1b1326'; ctx.fill();
    line(ctx, 52.5, 23, 55.5, 22.6, '#c4264c', 1.5);
    // tiara
    crownShape(ctx, 50, 13.2, 13, 9, gold);
    // earring
    ctx.beginPath(); ctx.arc(46.5, 22, 1.2, 0, 7); ctx.fillStyle = gold; ctx.fill();
  }
  // arm + scepter
  line(ctx, 52, 28, 63, 30, royal, 4.2);
  line(ctx, 52, 28, 63, 30, OUTLINE, 1.2);
  ctx.beginPath();
  ctx.moveTo(61, 35);
  ctx.lineTo(68, 26);
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 4.6; ctx.stroke();
  ctx.strokeStyle = gold; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.save();
  ctx.shadowColor = '#ffe27a';
  ctx.shadowBlur = 8;
  ell(ctx, 70, 24.5, 4.2, 4.2, '#ffe27a', 1.8, OUTLINE);
  ctx.restore();
  ell(ctx, 69, 23.4, 1.3, 1.3, '#fff9de', 0);
  // hand
  ell(ctx, 64, 29.5, 2.8, 2.8, '#f5c69c', 1.5);
}

// ---------------------------------------------------------------------------
// Sprite pack
// ---------------------------------------------------------------------------

export interface SpritePack {
  ghoul: Sprite;
  orc: Sprite;
  ogre: Sprite;
  hexer: Sprite;
  spider: Sprite;
  ogre_king: Sprite;
  broodmother: Sprite;
  lich_king: Sprite;
  rider: { king: [Sprite, Sprite]; queen: [Sprite, Sprite] };
  shadow: Sprite;
}

let cached: SpritePack | null = null;

export function getSprites(): SpritePack {
  if (cached) return cached;
  cached = {
    ghoul: makeSprite(34, 36, drawGhoul),
    orc: makeSprite(46, 46, drawOrc),
    ogre: makeSprite(66, 62, drawOgre),
    hexer: makeSprite(38, 42, drawHexer),
    spider: makeSprite(30, 28, drawSpider),
    ogre_king: makeSprite(122, 112, drawOgreKing),
    broodmother: makeSprite(118, 98, drawBroodmother),
    lich_king: makeSprite(96, 102, drawLichKing),
    rider: {
      king: [makeSprite(94, 84, (c) => drawRider(c, 'king', 0)), makeSprite(94, 84, (c) => drawRider(c, 'king', 1))],
      queen: [makeSprite(94, 84, (c) => drawRider(c, 'queen', 0)), makeSprite(94, 84, (c) => drawRider(c, 'queen', 1))],
    },
    shadow: makeSprite(64, 24, (c) => {
      const g = c.createRadialGradient(32, 12, 2, 32, 12, 28);
      g.addColorStop(0, 'rgba(4,3,12,0.62)');
      g.addColorStop(1, 'rgba(4,3,12,0)');
      c.save();
      c.translate(32, 12);
      c.scale(1, 0.38);
      c.translate(-32, -12);
      c.fillStyle = g;
      c.beginPath();
      c.arc(32, 12, 28, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }),
  };
  return cached;
}
