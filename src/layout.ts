/** Logical geometry shared by the app, renderer and pointer input. */
export interface Layout {
  /** Logical height of the shell; width is always 540. At least 960. */
  logicalH: number;
  /** World (540x960) is vertically offset inside the logical area on tall phones. */
  worldOffsetY: number;
  /** CSS scale from logical pixels to real viewport pixels. */
  scale: number;
  /** Backing-store pixel ratio for the canvas (clamped 1..2). */
  renderScale: number;
}

export const WORLD_W = 540;
export const WORLD_H = 960;

export function computeLayout(vw: number, vh: number, dpr: number): Layout {
  // Tall phones get extra logical height instead of letterbox bars. The world
  // (540x960) stays centred-ish; HUD and controls live in the extra strips.
  const rawH = (WORLD_W * vh) / Math.max(1, vw);
  const logicalH = Math.max(WORLD_H, Math.min(1280, rawH));
  const scale = Math.min(vw / WORLD_W, vh / logicalH);
  const extra = logicalH - WORLD_H;
  // Favour extra breathing room at the bottom for the thumbs.
  const worldOffsetY = Math.round(extra * 0.42);
  const renderScale = Math.max(1, Math.min(2, dpr * scale));
  return { logicalH, worldOffsetY, scale, renderScale };
}

/** True when the viewport is a phone held sideways. */
export function isLandscapePhone(vw: number, vh: number): boolean {
  return vh < 560 && vw > vh;
}
