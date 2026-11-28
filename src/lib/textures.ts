// ---------------------------------------------------------------------------
// Procedural textures. The 2D view uses small SVG patterns generated from the
// dot specs below; the 3D view paints a full ground canvas with the same
// palette so both views read as the same yard.
// ---------------------------------------------------------------------------

import { DIRT_COLOR, LOT_H, LOT_W, PHOTO_H, PHOTO_ROT_DEG, TERRAIN_COLORS, type TerrainTile } from "./catalog";

/** Deterministic PRNG so textures are stable between renders. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Dot {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  opacity: number;
}

const SPECKLE_COLORS: Record<string, string[]> = {
  Dirt: ["#6B4E33", "#8A6A48", "#5D422A", "#93755A"],
  Zoysia: ["#527A33", "#6B9A48", "#466E2C"],
  Sand: ["#C4AB74", "#E4D09C", "#B89F66"],
  Gravel: ["#8A857B", "#ADA89C", "#7B766C", "#BDB8AC"],
  "Pine Bark": ["#573D24", "#7A5636", "#4A3018"],
  Bermuda: ["#639040", "#7CA856", "#578737"],
  Clover: ["#42702F", "#5C8A44", "#38602A"],
};

/** Dot field for a 24x24 pattern tile of the given surface type. */
export function patternDots(type: string, seed = 7): Dot[] {
  const colors = SPECKLE_COLORS[type] ?? SPECKLE_COLORS.Dirt;
  const rnd = mulberry32(seed * 131 + type.length * 17 + type.charCodeAt(0));
  const dots: Dot[] = [];
  const count = type === "Gravel" ? 26 : type === "Pine Bark" ? 16 : 20;
  for (let i = 0; i < count; i++) {
    dots.push({
      cx: rnd() * 24,
      cy: rnd() * 24,
      r: 0.7 + rnd() * (type === "Pine Bark" ? 2.4 : 1.5),
      fill: colors[Math.floor(rnd() * colors.length)],
      opacity: 0.35 + rnd() * 0.4,
    });
  }
  return dots;
}

export function baseColor(type: string): string {
  return type === "Dirt" ? DIRT_COLOR : TERRAIN_COLORS[type] ?? DIRT_COLOR;
}

// --- 3D ground canvas ---------------------------------------------------------

const PX_PER_FT = 8;

function paintSurface(
  ctx: CanvasRenderingContext2D,
  type: string,
  x: number,
  y: number,
  size: number,
  seed: number,
) {
  ctx.fillStyle = baseColor(type);
  ctx.fillRect(x, y, size, size);
  const rnd = mulberry32(seed);
  const colors = SPECKLE_COLORS[type] ?? SPECKLE_COLORS.Dirt;
  const n = Math.floor(size * 1.4);
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = 0.3 + rnd() * 0.4;
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const r = 0.6 + rnd() * 2;
    ctx.beginPath();
    ctx.arc(x + rnd() * size, y + rnd() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * Builds the 3D ground texture: the whole 156x135 parcel.
 * mode "dirt": procedural dirt + terrain tiles at full opacity.
 * mode "photo": the registered aerial + terrain tiles at 55% over it
 * (dirt shows where the parcel extends beyond the photo).
 */
export function buildGroundCanvas(
  mode: "dirt" | "photo",
  terrain: TerrainTile[],
  photo: HTMLImageElement | null,
): HTMLCanvasElement {
  const w = LOT_W * PX_PER_FT;
  const h = LOT_H * PX_PER_FT;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  // Canvas space: x = plan x, y = LOT_H - plan y (canvas y points south).
  const toCx = (px: number) => px * PX_PER_FT;
  const toCy = (py: number) => (LOT_H - py) * PX_PER_FT;

  // Dirt base everywhere (also the beyond-photo fill).
  for (let gx = 0; gx < LOT_W; gx += 4) {
    for (let gy = 0; gy < LOT_H; gy += 4) {
      paintSurface(ctx, "Dirt", toCx(gx), toCy(gy + 4), 4 * PX_PER_FT, gx * 31 + gy * 7);
    }
  }

  if (mode === "photo" && photo) {
    ctx.save();
    // Photo: south edge on y=0 spanning 156', rotated -0.79 deg, uniform scale.
    ctx.translate(toCx(0), toCy(0));
    ctx.rotate((PHOTO_ROT_DEG * Math.PI) / 180);
    ctx.scale(1, -1); // into plan orientation (north up) inside canvas space
    ctx.drawImage(photo, 0, 0, PHOTO_W_PLAN_W(), PHOTO_H * PX_PER_FT);
    ctx.restore();
  }

  // Terrain tiles.
  for (const t of terrain) {
    ctx.save();
    if (mode === "photo") ctx.globalAlpha = 0.55;
    paintSurface(ctx, t.type, toCx(t.x), toCy(t.y + 1), PX_PER_FT, t.x * 13 + t.y * 29);
    ctx.restore();
  }
  return canvas;
}

function PHOTO_W_PLAN_W() {
  return LOT_W * PX_PER_FT;
}
