// Winding road from the dark forest (top) to the palace gate (bottom).
// A Catmull-Rom spline is sampled into evenly-spaced points; enemies travel by
// arc-length ("dist") along it, which makes speeds and wave timing predictable.

export interface Pt {
  x: number;
  y: number;
}

export const PATH_HALF_WIDTH = 42;

const CONTROL: Pt[] = [
  { x: 270, y: -60 },
  { x: 270, y: 55 },
  { x: 170, y: 88 },
  { x: 98, y: 140 },
  { x: 92, y: 196 },
  { x: 175, y: 208 },
  { x: 270, y: 208 },
  { x: 365, y: 209 },
  { x: 448, y: 218 },
  { x: 458, y: 290 },
  { x: 450, y: 358 },
  { x: 360, y: 368 },
  { x: 270, y: 369 },
  { x: 180, y: 369 },
  { x: 98, y: 376 },
  { x: 84, y: 452 },
  { x: 90, y: 524 },
  { x: 170, y: 540 },
  { x: 270, y: 545 },
  { x: 370, y: 549 },
  { x: 452, y: 558 },
  { x: 464, y: 632 },
  { x: 454, y: 700 },
  { x: 365, y: 716 },
  { x: 270, y: 722 },
  { x: 185, y: 724 },
  { x: 122, y: 734 },
  { x: 105, y: 790 },
  { x: 124, y: 836 },
  { x: 196, y: 856 },
  { x: 262, y: 870 },
  { x: 270, y: 910 },
  { x: 270, y: 980 },
];

const SAMPLES_PER_SEG = 26;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

class RoadPath {
  readonly points: Pt[];
  readonly tangents: Pt[];
  readonly cumulative: number[];
  readonly length: number;
  /** y coordinate where the road visually meets the gate. */
  readonly gateY: number;

  constructor() {
    const pts: Pt[] = [];
    const n = CONTROL.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = CONTROL[Math.max(0, i - 1)];
      const p1 = CONTROL[i];
      const p2 = CONTROL[i + 1];
      const p3 = CONTROL[Math.min(n - 1, i + 2)];
      for (let j = 0; j < SAMPLES_PER_SEG; j++) {
        const t = j / SAMPLES_PER_SEG;
        pts.push({ x: catmull(p0.x, p1.x, p2.x, p3.x, t), y: catmull(p0.y, p1.y, p2.y, p3.y, t) });
      }
    }
    pts.push({ ...CONTROL[n - 1] });
    this.points = pts;
    const cum: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      cum.push(cum[i - 1] + Math.hypot(dx, dy));
    }
    this.cumulative = cum;
    this.length = cum[cum.length - 1];
    this.tangents = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const m = Math.hypot(dx, dy) || 1;
      return { x: dx / m, y: dy / m };
    });
    this.gateY = 886;
  }

  pointAt(dist: number, out: Pt = { x: 0, y: 0 }): Pt {
    const d = Math.max(0, Math.min(this.length, dist));
    // Binary search for the segment containing d.
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid] <= d) lo = mid;
      else hi = mid;
    }
    const segLen = this.cumulative[hi] - this.cumulative[lo] || 1;
    const f = (d - this.cumulative[lo]) / segLen;
    const a = this.points[lo];
    const b = this.points[hi];
    out.x = a.x + (b.x - a.x) * f;
    out.y = a.y + (b.y - a.y) * f;
    return out;
  }

  tangentAt(dist: number): Pt {
    const d = Math.max(0, Math.min(this.length, dist));
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid] <= d) lo = mid;
      else hi = mid;
    }
    return this.tangents[lo];
  }

  /** Closest distance from an arbitrary point to the road centreline. */
  distanceTo(x: number, y: number): number {
    let best = Infinity;
    const pts = this.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i].x, ay = pts[i].y;
      const bx = pts[i + 1].x, by = pts[i + 1].y;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < best) best = d;
    }
    return best;
  }

  /**
   * Sample the centreline every `step` pixels. Used for the background road and
   * for distance checks.
   */
  sampleEvery(step: number): Array<Pt & { dist: number }> {
    const out: Array<Pt & { dist: number }> = [];
    for (let d = 0; d <= this.length; d += step) {
      const p = this.pointAt(d);
      out.push({ x: p.x, y: p.y, dist: d });
    }
    return out;
  }
}

export const ROAD = new RoadPath();
