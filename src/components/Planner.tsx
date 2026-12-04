"use client";

import {
Fragment,
useCallback,
useEffect,
useMemo,
useRef,
useState,
type PointerEvent as ReactPointerEvent,
type ReactNode,
} from "react";
import {
  PLANT_CATEGORIES,
  ROSE_GROUPS,
  PlantGlyph,
  PlantIcon,
  plantByType,
  isFruitIcon,
  brickRingCount,
  snapBrickRingDiameter,
  BRICK_RING_WALL,
  BED_PIECE_EDGES,
  BED_PIECE_CORNERS,
  BED_PAVER_SIZE,
  BED_BOARD_LENGTH,
  type BedCornerName,
  type BedPieceKind,
  type PlantDef,
} from "./plants";
import { Yard3D } from "./Yard3D";
import { CompassDial } from "./CompassDial";
import { TERRAIN_TEX } from "../lib/textures";
import { sunPosition, YARD_LOCATION } from "../lib/sun";


// The aerial lives in the Next app's public/ folder.
const aerialUrl = "/aerial.jpg";

// ---------------------------------------------------------------------------
// REST data layer. This planner is the Muse Space Yard Planner transplanted
// into the standalone web app: every planner behavior below is the Space's,
// unchanged. Only persistence differs — the Space's widget-bridge state is
// replaced by this app's REST API, following the data-layer pattern the
// app already uses: load /api/layout once, placements POST/PATCH/DELETE
// (creates carry a temporary negative id that is swapped for the server
// id when the POST returns), terrain PUT batches, settings PUT for the
// background mode. Per-user layouts are entirely the API's business —
// every request is scoped to the signed-in account by the session cookie.
// ---------------------------------------------------------------------------

/** A placement in the planner's own terms (the Space's shape). */
interface PlacementRow {
  id: number;
  plantType: string;
  x: number;
  y: number;
  rot: number;
  groupId: number | null;
  /** Stored footprint in feet for resizable components (the Raised
      Bed); null = the def's footprint. */
  w: number | null;
  d: number | null;
}

/** A painted terrain tile in the planner's own terms (lowercase keys). */
interface TerrainRow {
  x: number;
  y: number;
  terrain: string;
}

/** A string-light wire in the planner's own terms (the API's shape):
    endpoints in plan feet (x east, y north), each with its hang
    height. Wires are not placements — they are drawn between two
    tapped points, never dragged. */
interface WireRow {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  h1: number;
  h2: number;
}

interface YardState {
  placements: PlacementRow[];
  terrain: TerrainRow[];
  wires: WireRow[];
  background: BgMode;
}

// Terrain names cross the API boundary in the API's stored spelling;
// "Dirt" erases a tile. Inside the planner, the Space's keys rule.
const TERRAIN_TO_API: Record<string, string> = {
  dirt: "Dirt",
  zoysia: "Zoysia",
  sand: "Sand",
  gravel: "Gravel",
  pineBark: "Pine Bark",
  blackMulch: "Black Mulch",
  brownMulch: "Brown Mulch",
  soil: "Soil",
  bermuda: "Bermuda",
  clover: "Clover",
};
const TERRAIN_FROM_API: Record<string, string> = {
  Zoysia: "zoysia",
  Sand: "sand",
  Gravel: "gravel",
  "Pine Bark": "pineBark",
  "Black Mulch": "blackMulch",
  "Brown Mulch": "brownMulch",
  Soil: "soil",
  Bermuda: "bermuda",
  Clover: "clover",
};

/** The API stores group ids as text; the planner's are numbers. A
    non-numeric legacy id is hashed so pieces that shared a group
    still share one after the mapping. */
function groupIdFromApi(raw: string | null): number | null {
  if (raw == null) return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n;
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
  return Math.abs(h) + 1;
}

interface LayoutResponse {
  placements: Array<{
    id: number;
    type: string;
    x: number;
    y: number;
    rot: number;
    groupId: string | null;
    w: number | null;
    d: number | null;
  }>;
  terrain: Array<{ x: number; y: number; type: string }>;
  wires: Array<{
    id: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    h1: number;
    h2: number;
  }>;
  settings: Record<string, string>;
}

async function fetchLayout(): Promise<YardState> {
  const r = await fetch("/api/layout");
  if (!r.ok) throw new Error(`Couldn’t load the yard plan (${r.status}).`);
  const data = (await r.json()) as LayoutResponse;
  return {
    placements: data.placements.map((p) => ({
      id: p.id,
      plantType: p.type,
      x: p.x,
      y: p.y,
      rot: p.rot,
      groupId: groupIdFromApi(p.groupId),
      w: p.w ?? null,
      d: p.d ?? null,
    })),
    terrain: data.terrain.map((t) => ({
      x: t.x,
      y: t.y,
      terrain: TERRAIN_FROM_API[t.type] ?? t.type,
    })),
    wires: data.wires ?? [],
    background: data.settings.bg === "photo" ? "photo" : "dirt",
  };
}

// ---------------------------------------------------------------------------
// Yard geometry (feet). Origin at the SW corner of the lot, x = east,
// y = north. The lot outline is the FULL parcel, from Jonathan's own
// outlines (annotated aerial, plat, plat close-up, pink-line screenshot):
//   (0,0) SW corner
//   -> (156, 0) SE corner: south edge, 156'
//   -> (156, 53.5): east edge, 53.51' due north (plat N 00°23'04" E)
//   -> (19, 135): the diagonal property line (his yellow/pink line) run
//      its FULL 159' length to the street — it does not stop at the
//      aerial photo's top edge
//   -> (0, 135): street edge, 19' west
//   -> close down the west edge to (0, 0).
// The planning area is the whole parcel, including the part north of
// the aerial photo's coverage toward the street.
// The aerial photo (1439x960 px) is registered with a similarity
// transform ONLY (uniform scale + a -0.79° rotation + shift, never
// warped): a least-squares best fit anchoring the photo's south fence
// on y=0 spanning 156', its east fence on x=156 topping out at the
// corner, and its visible diagonal fence along the boundary line. The
// registration is unchanged; where the photo does not cover the parcel
// (toward the street), Photo mode shows the dirt texture instead.
// No house or patio overlay is drawn in either mode (removed entirely
// at Jonathan's direction, 2026-11-27): Photo mode shows the real roof
// from the aerial itself, Dirt mode is plain dirt and grid there.
// ---------------------------------------------------------------------------
const WORLD_W = 168;
const WORLD_H = 145;
const LOT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [156, 0],
  [156, 53.5],
  [19, 135],
  [0, 135],
];
// The aerial photo placed in plan coordinates (u = ft east, v = ft south)
// by the similarity fit described above: the image is drawn at its natural
// pixel size and mapped with translate -> rotate -> scale, so a photo
// pixel (px, py) lands at rotate(0.787°) · (0.12165 · (px, py)) offset by
// (-10.29, 37.69) in (u, v). (ty grew by 25 when WORLD_H went 120 -> 145
// so the photo stays registered to the same world points; v is measured
// from the world's north edge.)
const PHOTO = { tx: -10.29, ty: 37.69, rot: 0.787, scale: 0.12165, w: 1439, h: 960 };
const CX = WORLD_W / 2;
const CY = WORLD_H / 2;
const HEADER_H = 40;

type BgMode = "dirt" | "photo";

interface View {
  scale: number; // screen px per foot
  tx: number;
  ty: number;
  rot: number; // degrees clockwise, continuous (two-finger twist)
  fit: number; // fit-to-window scale, the zoom range reference
}

function rotPt(u: number, v: number, rot: number): [number, number] {
  const dx = u - CX;
  const dy = v - CY;
  const rad = (rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [CX + dx * c - dy * s, CY + dx * s + dy * c];
}

/** Rotated bounds of the (padded) world rect in plan coordinates. */
function rotatedBounds(rot: number): {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
} {
  const pad = 7;
  const corners: Array<[number, number]> = [
    [-pad, -pad],
    [WORLD_W + pad, -pad],
    [-pad, WORLD_H + pad],
    [WORLD_W + pad, WORLD_H + pad],
  ];
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;
  for (const [u, v] of corners) {
    const [ru, rv] = rotPt(u, v, rot);
    minU = Math.min(minU, ru);
    maxU = Math.max(maxU, ru);
    minV = Math.min(minV, rv);
    maxV = Math.max(maxV, rv);
  }
  return { minU, maxU, minV, maxV };
}

function fitView(w: number, h: number, rot: number): View {
  const b = rotatedBounds(rot);
  const scale =
    Math.min(w / (b.maxU - b.minU), h / (b.maxV - b.minV)) * 0.98;
  return {
    scale,
    fit: scale,
    rot,
    tx: w / 2 - ((b.minU + b.maxU) / 2) * scale,
    ty: h / 2 - ((b.minV + b.maxV) / 2) * scale,
  };
}

function clampView(view: View, w: number, h: number): View {
  const b = rotatedBounds(view.rot);
  const margin = 70;
  let { tx, ty } = view;
  const left = tx + b.minU * view.scale;
  const right = tx + b.maxU * view.scale;
  const top = ty + b.minV * view.scale;
  const bottom = ty + b.maxV * view.scale;
  if (right < margin) tx += margin - right;
  if (left > w - margin) tx -= left - (w - margin);
  if (bottom < margin) ty += margin - bottom;
  if (top > h - margin) ty -= top - (h - margin);
  return { ...view, tx, ty };
}

function invertView(view: View, sx: number, sy: number): [number, number] {
  const ru = (sx - view.tx) / view.scale;
  const rv = (sy - view.ty) / view.scale;
  return rotPt(ru, rv, -view.rot);
}

/** Rotate the view by deltaDeg around the screen point (sx, sy), keeping
    the world point under that screen point glued to it. */
function rotateAt(view: View, sx: number, sy: number, deltaDeg: number): View {
  const [u, v] = invertView(view, sx, sy);
  const rot = (((view.rot + deltaDeg) % 360) + 360) % 360;
  const [ru, rv] = rotPt(u, v, rot);
  return { ...view, rot, tx: sx - ru * view.scale, ty: sy - rv * view.scale };
}

function zoomAt(view: View, sx: number, sy: number, factor: number): View {
  const [u, v] = invertView(view, sx, sy);
  const scale = Math.min(
    view.fit * 100,
    Math.max(view.fit * 0.25, view.scale * factor),
  );
  const [ru, rv] = rotPt(u, v, view.rot);
  return { ...view, scale, tx: sx - ru * scale, ty: sy - rv * scale };
}

function snapHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

/** Normalize a rotation to [0, 360). */
function normRot(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Snap a rotation to the nearest 15° increment. */
function snap15(deg: number): number {
  return normRot(Math.round(deg / 15) * 15);
}

function inLot(x: number, y: number): boolean {
  // Ray casting over LOT in world (x east, y north) coordinates.
  let inside = false;
  for (let i = 0, j = LOT.length - 1; i < LOT.length; j = i++) {
    const [xi, yi] = LOT[i]!;
    const [xj, yj] = LOT[j]!;
    if (
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

// ---------------------------------------------------------------------------
// The Raised Bed's resize geometry. A placement's local frame (the one
// its rendered <g> draws in, and the one the two-pointer rotation math
// above uses): local +x runs toward the bed's east edge, local +y
// toward its south edge, and a world offset (dx, dy) from the center
// maps to local (lx, ly) by
//   lx = dx·cos(rot) − dy·sin(rot)
//   ly = −dx·sin(rot) − dy·cos(rot)
// so the local axes as world unit vectors are
//   ax = (cos rot, −sin rot)   (toward the east edge)
//   ay = (−sin rot, −cos rot)  (toward the south edge)
// A resize is computed entirely from the bed's state at drag start
// plus the pointer's current world position: the dragged edge follows
// the pointer snapped to whole feet (beds size in whole tiles, 1 ft
// minimum per side) and the opposite edge — the anchor — never moves,
// so the center shifts along the resized axis by half the size change.
// ---------------------------------------------------------------------------

/** How close (feet, in bed-local coordinates) a press on a FOCUSED bed
    must land to an edge for the press to resize from that edge
    instead of moving the bed. */
const BED_EDGE_ZONE = 0.35;

type BedEdge = "e" | "w" | "n" | "s";

interface BedStart {
  x: number;
  y: number;
  rot: number;
  w: number;
  d: number;
}

/** A world point in the bed's local frame (feet from its center). */
function bedLocal(
  b: { x: number; y: number; rot: number },
  wx: number,
  wy: number,
): { lx: number; ly: number } {
  const rad = (b.rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = wx - b.x;
  const dy = wy - b.y;
  return { lx: dx * c - dy * s, ly: -dx * s - dy * c };
}

/** The edge a press at local (lx, ly) grabs, or null when the press
    is interior (a move). The press may sit up to BED_EDGE_ZONE
    outside the footprint (the rendered hit area extends that far);
    at a corner the closer edge wins. */
function bedEdgeAt(w: number, d: number, lx: number, ly: number): BedEdge | null {
  let best: BedEdge | null = null;
  let bestDist = BED_EDGE_ZONE;
  const consider = (edge: BedEdge, dist: number, along: number, alongMax: number) => {
    if (along <= alongMax + BED_EDGE_ZONE && dist <= bestDist) {
      best = edge;
      bestDist = dist;
    }
  };
  consider("e", Math.abs(lx - w / 2), Math.abs(ly), d / 2);
  consider("w", Math.abs(lx + w / 2), Math.abs(ly), d / 2);
  consider("s", Math.abs(ly - d / 2), Math.abs(lx), w / 2);
  consider("n", Math.abs(ly + d / 2), Math.abs(lx), w / 2);
  return best;
}

/** The bed geometry while `edge` is dragged to the world point
    (wx, wy): size snapped to whole feet, anchor edge fixed. */
function bedResizeGeometry(
  start: BedStart,
  edge: BedEdge,
  wx: number,
  wy: number,
): { x: number; y: number; w: number; d: number } {
  const rad = (start.rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ax = { x: c, y: -s };
  const ay = { x: -s, y: -c };
  const { lx, ly } = bedLocal(start, wx, wy);
  let { x, y, w, d } = start;
  if (edge === "e" || edge === "w") {
    const half = start.w / 2;
    const raw = edge === "e" ? lx + half : half - lx;
    w = Math.max(1, Math.round(raw));
    // Anchor: the opposite edge's center, fixed in world.
    const aOff = edge === "e" ? -half : half;
    const dir = edge === "e" ? 1 : -1;
    x = start.x + ax.x * aOff + ax.x * dir * (w / 2);
    y = start.y + ax.y * aOff + ax.y * dir * (w / 2);
  } else {
    const half = start.d / 2;
    const raw = edge === "s" ? ly + half : half - ly;
    d = Math.max(1, Math.round(raw));
    const aOff = edge === "s" ? -half : half;
    const dir = edge === "s" ? 1 : -1;
    x = start.x + ay.x * aOff + ay.x * dir * (d / 2);
    y = start.y + ay.y * aOff + ay.y * dir * (d / 2);
  }
  return { x, y, w, d };
}

/** True when all four corners of a bed geometry sit inside the
    parcel — a resize stops at the last geometry for which this
    holds, so a bed can never be dragged out of the lot. */
function bedCornersInLot(
  rot: number,
  g: { x: number; y: number; w: number; d: number },
): boolean {
  const rad = (rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ax = { x: c, y: -s };
  const ay = { x: -s, y: -c };
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = g.x + ax.x * sx * (g.w / 2) + ay.x * sy * (g.d / 2);
      const py = g.y + ax.y * sx * (g.w / 2) + ay.y * sy * (g.d / 2);
      if (!inLot(px, py)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// The Brick Ring's resize geometry — the radial counterpart of the
// bed's edge resize above. A press on a FOCUSED ring within
// RING_EDGE_ZONE of its circumference grabs the ring's edge; the
// drag is computed entirely from the ring's state at drag start plus
// the pointer: the point of the circumference OPPOSITE the grab
// point is the anchor and never moves, the dragged edge follows the
// pointer's travel along the grab ray, and the diameter snaps to
// whole bricks (see snapBrickRingDiameter in plants.tsx — a bigger
// ring gets MORE bricks at the fixed pitch, never bigger bricks),
// so the center shifts along the grab ray by half the size change.
// The stored rotation plays no part: a circle has no orientation.
// ---------------------------------------------------------------------------

/** How close (feet) a press on a FOCUSED ring must land to its
    circumference for the press to resize instead of moving it. */
const RING_EDGE_ZONE = 0.35;

interface RingStart {
  x: number;
  y: number;
  rot: number;
  diameter: number;
}

/** The ring geometry while its edge is dragged to the world point
    (wx, wy): diameter snapped to whole bricks, the circumference
    point opposite the grab (start center − dir · start radius)
    anchored in place. (dirX, dirY) is the unit vector from the
    ring's center to the grab point, captured at drag start. */
function ringResizeGeometry(
  start: RingStart,
  dirX: number,
  dirY: number,
  wx: number,
  wy: number,
): { x: number; y: number; diameter: number } {
  const ax = start.x - dirX * (start.diameter / 2);
  const ay = start.y - dirY * (start.diameter / 2);
  const raw = (wx - ax) * dirX + (wy - ay) * dirY;
  const diameter = snapBrickRingDiameter(raw);
  return {
    x: ax + dirX * (diameter / 2),
    y: ay + dirY * (diameter / 2),
    diameter,
  };
}

/** True when the whole ring sits inside the parcel — the center and
    a sampling of circumference points all in the lot. A resize
    stops at the last geometry for which this holds, exactly like
    the bed's corner test. */
function ringInLot(g: { x: number; y: number; diameter: number }): boolean {
  if (!inLot(g.x, g.y)) return false;
  const r = g.diameter / 2;
  const SAMPLES = 24;
  for (let i = 0; i < SAMPLES; i++) {
    const a = (i / SAMPLES) * Math.PI * 2;
    if (!inLot(g.x + r * Math.cos(a), g.y + r * Math.sin(a))) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Paintable ground terrain. Dirt is the default ground and is never
// stored — painting dirt erases a tile back to it. Every terrain's SVG
// pattern (defined in the canvas <defs>) is filled with its watercolor
// ground painting from src/lib/textures.ts (TERRAIN_TEX, keyed by the
// label/API name), one pattern cell per 1 ft tile; `base` is the flat
// color under the painting and the palette swatch chip color.
// ---------------------------------------------------------------------------
const TERRAINS = [
  { key: "dirt", label: "Dirt", base: "#6b4a2f", pattern: "dirtTex" },
  { key: "zoysia", label: "Zoysia", base: "#3e7a2e", pattern: "zoysiaTex" },
  { key: "sand", label: "Sand", base: "#d9c08d", pattern: "sandTex" },
  { key: "gravel", label: "Gravel", base: "#8a8a86", pattern: "gravelTex" },
  { key: "pineBark", label: "Pine Bark", base: "#503018", pattern: "pineBarkTex" },
  { key: "blackMulch", label: "Black Mulch", base: "#201913", pattern: "blackMulchTex" },
  { key: "brownMulch", label: "Brown Mulch", base: "#6e4a2a", pattern: "brownMulchTex" },
  { key: "soil", label: "Soil", base: "#3a2312", pattern: "soilTex" },
  { key: "bermuda", label: "Bermuda", base: "#6f9c3a", pattern: "bermudaTex" },
  { key: "clover", label: "Clover", base: "#2e6b2a", pattern: "cloverTex" },
] as const;
type TerrainKey = (typeof TERRAINS)[number]["key"];
function terrainByKey(key: string): (typeof TERRAINS)[number] {
  for (const t of TERRAINS) if (t.key === key) return t;
  return {
    key: "dirt",
    label: "Dirt",
    base: "#6b4a2f",
    pattern: "dirtTex",
  } as const;
}

// ---------------------------------------------------------------------------
// String-light wires. A wire hangs between two tapped points; both
// endpoints resolve to WIRE_H for now — pole tops are 10', the tree
// attach height is 10', and a free point is 10' (Jonathan, confirmed
// 2026-11-28) — but the height is stored per endpoint so it can
// diverge later. The wire's curve is a quadratic with a deliberate
// little sag (Jonathan: the sag is intentional, for the look); the
// sag grows gently with span and is capped. In the flat Top view the
// sag bows the drawn line sideways off the straight chord; in 3D the
// same sag drops the curve's midpoint in height (Yard3D carries the
// identical formula).
// ---------------------------------------------------------------------------

/** The one wire height, in feet — see above. */
const WIRE_H = 10;

/** Snap radius (feet) for wire endpoints: a wire-mode tap landing
    this close to a snap target's center takes that placement's
    exact position as the endpoint. */
const WIRE_SNAP_RADIUS = 1.5;

/** Snap targets: Light Poles, and every tree — the drawer's
    "Fruit Trees" and "Trees" categories. Derived from the category
    definitions so a tree added to either category snaps too. */
const WIRE_SNAP_TYPES: ReadonlySet<string> = new Set([
  "Light Pole",
  ...PLANT_CATEGORIES.filter(
    (c) => c.name === "Fruit Trees" || c.name === "Trees",
  ).flatMap((c) => c.defs.map((d) => d.type)),
]);

type WireEnds = Pick<WireRow, "x1" | "y1" | "x2" | "y2">;

function wireSag(span: number): number {
  return Math.min(0.35 + 0.04 * span, 1.3);
}

/** The wire curve's quadratic control point, in world feet: the
    chord midpoint bowed perpendicular by the sag. */
function wireControl(w: WireEnds): [number, number] {
  const mx = (w.x1 + w.x2) / 2;
  const my = (w.y1 + w.y2) / 2;
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const span = Math.hypot(dx, dy);
  if (span < 1e-6) return [mx, my];
  const sag = wireSag(span);
  return [mx + (-dy / span) * sag, my + (dx / span) * sag];
}

/** Point at parameter t (0..1) on the wire's quadratic curve. */
function wirePointAt(w: WireEnds, t: number): [number, number] {
  const [cx, cy] = wireControl(w);
  const a = (1 - t) * (1 - t);
  const b = 2 * (1 - t) * t;
  const c = t * t;
  return [a * w.x1 + b * cx + c * w.x2, a * w.y1 + b * cy + c * w.y2];
}

/** Bulb anchor points along the curve, spaced ~1.5 ft of arc apart
    (minimum 3), in world feet. The 3D view spaces its bulbs with
    the same rule. */
function wireBulbs(w: WireEnds): Array<[number, number]> {
  const N = 32;
  const cum: Array<{ t: number; d: number }> = [{ t: 0, d: 0 }];
  let prev = wirePointAt(w, 0);
  let len = 0;
  for (let i = 1; i <= N; i++) {
    const p = wirePointAt(w, i / N);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    cum.push({ t: i / N, d: len });
    prev = p;
  }
  const n = Math.max(3, Math.floor(len / 1.5));
  const pts: Array<[number, number]> = [];
  for (let i = 1; i <= n; i++) {
    const target = (len * i) / (n + 1);
    let j = 1;
    while (j < cum.length - 1 && cum[j]!.d < target) j++;
    const d0 = cum[j - 1]!;
    const d1 = cum[j]!;
    const f = d1.d > d0.d ? (target - d0.d) / (d1.d - d0.d) : 0;
    pts.push(wirePointAt(w, d0.t + (d1.t - d0.t) * f));
  }
  return pts;
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  const t =
    l2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Distance from a world point to the wire's curve (feet). */
function wireDistance(w: WireEnds, x: number, y: number): number {
  const N = 24;
  let best = Infinity;
  let prev = wirePointAt(w, 0);
  for (let i = 1; i <= N; i++) {
    const p = wirePointAt(w, i / N);
    best = Math.min(best, distToSegment(x, y, prev[0], prev[1], p[0], p[1]));
    prev = p;
  }
  return best;
}

// Grid path builders (plan coordinates: u = feet east, v = feet south).
function gridPath(step: number): string {
  let d = "";
  for (let x = 0; x <= WORLD_W; x += step) d += `M${x} 0V${WORLD_H}`;
  for (let y = 0; y <= WORLD_H; y += step) d += `M0 ${y}H${WORLD_W}`;
  return d;
}

const LOT_POINTS = LOT.map(([x, y]) => `${x},${WORLD_H - y}`).join(" ");
const GRID_MINOR = gridPath(1);
const GRID_MAJOR = gridPath(5);
const RULER_BOTTOM = Array.from({ length: 16 }, (_, i) => i * 10);
const RULER_RIGHT = Array.from({ length: 14 }, (_, i) => i * 10);

// ---------------------------------------------------------------------------

interface Transform {
  x: number;
  y: number;
  rot: number;
  /** In-flight footprint override (a Raised Bed or Brick Ring
      mid-resize); absent everywhere else — the placement row's
      w / d (or the def's) rule. */
  w?: number;
  d?: number;
}

// ---------------------------------------------------------------------------
// Top view gesture layer (rewritten from zero — the previous pointer /
// pinch / component-rotation refs are deleted, not patched).
//
// ONE session object owns all pointer state for the yard canvas:
//
//   pointers — every pointer currently down on the canvas, by id. It is
//     the only input the mode logic reads, and it is emptied completely
//     whenever the last pointer lifts, and on ANY pointercancel, so a
//     stale entry can never survive into a later touch and turn a
//     one-finger drag into a phantom two-finger twist.
//   mode — derived from the pointer count:
//     "idle"  no pointers down.
//     "one"   exactly one pointer: a pan, a drag of the FOCUSED
//             component, a press on an unfocused component
//             (tap-to-focus or pan), or a paint stroke. These paths
//             are TRANSLATION-ONLY by construction — they never
//             receive or write the view's rotation, so one finger
//             cannot rotate the view, full stop.
//     "two"   exactly two pointers: pinch zoom + twist. This is the
//             ONLY mode whose move handler can change any rotation.
//     "inert" a two-pointer gesture ended with one finger still down:
//             that finger is dead — it pans, drags, paints, and rotates
//             NOTHING — until it lifts and the map empties.
//
// GESTURES ARE NEVER CAPTURED BY STATE (the standing invariant):
//   - PINCH ZOOM IS UNCONDITIONAL. Every two-pointer move applies its
//     pinch to the VIEW scale, in every state — nothing selected, a
//     component selected, mid component-drag, stamp mode, pieces
//     highlighted. No code path may consume a two-pointer gesture
//     without zooming the view. The twist in the same gesture rotates
//     the FOCUSED component (15° snaps) whenever one is focused —
//     the fingers do NOT need to touch the piece, or even be near
//     it; the target is the focus, not the touch points. With
//     nothing focused, the twist rotates the view — unless pieces
//     are highlighted: while a component is active OR highlighted,
//     the twist NEVER rotates the view (Jonathan, 2026-11-28); with
//     a highlight but no focus, the twist does nothing at all.
//   - PAN IS UNCONDITIONAL. A one-finger drag on empty yard always
//     pans, in every state; selection never gates it. A second finger
//     landing mid component-drag abandons the drag instantly (the
//     component stays exactly where it was) and the gesture becomes
//     the view's pinch/twist — the twist targeting the focus as
//     usual, since the dragged component IS the focused one.
//   - FOCUS IS A REAL, PERSISTENT SELECTION — AND IT GATES
//     MANIPULATION. A TAP on a component focuses it (decided on
//     release, within the tap threshold); the focus PERSISTS after
//     the finger lifts, showing the component's outline, until the
//     user clicks off: a tap on empty yard deselects, a one-finger
//     drag on empty yard deselects AND pans in the same gesture, and
//     tapping another component moves the focus to it. ONLY the
//     focused component can be moved or rotated: a one-finger drag
//     moves a component only when it starts on the focused one (a
//     "plant" gesture is created for no other press), and a
//     two-finger twist rotates the focused component no matter
//     where the fingers land — the two-pointer session takes its
//     component target from the focus itself (an in-flight unmoved
//     press on the piece supplies its own members; every other
//     press falls back to the focus). A press on empty ground does
//     NOT clear the focus at pointerdown — it clears when the press
//     resolves (tap on release, or a drag crossing the tap
//     threshold) — precisely so the focus survives long enough for
//     a second finger to turn the press into a twist on the piece.
//     A press on an UNFOCUSED component is a "press" gesture:
//     travel turns it into a view pan (the component stays put and
//     unfocused), a tap focuses it, a hold highlights it. Focus
//     never captures a gesture: the pinch zooms the view in every
//     state, focus included — focus only ever claims the TWIST,
//     never the pinch or the pan. The press-and-hold highlight set
//     may also persist visually — Remove runs off it when pieces
//     are highlighted and off the focused component otherwise, GRP
//     runs off it — and, like the focus, it claims the TWIST while
//     it is non-empty: a twist with pieces highlighted never
//     rotates the view (it rotates the focused component when one
//     is focused, and is otherwise dropped). Pan and pinch work
//     identically whether or not pieces are highlighted.
// ---------------------------------------------------------------------------

interface TrackedPointer {
  x: number;
  y: number;
}

type OneGesture =
  | {
      kind: "pan";
      id: number;
      /** Where the press started — a press that stays within a few px
          of here is a tap (deselect), not a pan, however much the
          finger jitters. */
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: "paint";
      id: number;
      /** Last painted point, in world feet — moves paint every tile on
          the segment from here to the new point, so fast drags leave
          no gaps. */
      lastWX: number;
      lastWY: number;
    }
  | {
      kind: "plant";
      id: number;
      plantId: number;
      /** Every placement that moves with this drag (the plant plus its
          group mates), with positions captured at drag start. */
      members: Array<{ id: number; x: number; y: number; rot: number }>;
      grabDX: number;
      grabDY: number;
      /** Press start in client px — only used to cancel the pending
          press-and-hold once the finger has clearly travelled; the
          drag itself starts on the first move, with no threshold. */
      startX: number;
      startY: number;
      moved: boolean;
      /** Set once a press-and-hold fires: the press becomes a highlight /
          ungroup toggle instead of a drag. */
      held: boolean;
    }
  | {
      kind: "resize";
      id: number;
      plantId: number;
      /** The edge being dragged, in the bed's local axes. */
      edge: BedEdge;
      /** The bed's state at drag start. Every move recomputes the
          geometry from this plus the pointer, so the anchored edge
          cannot drift no matter how the drag wanders. */
      start: BedStart;
      /** The current geometry — also the LAST VALID one: a move whose
          corners would leave the parcel is refused, so the drag
          stops here instead of following the pointer out of the lot. */
      cur: { x: number; y: number; w: number; d: number };
      /** Press start in client px — only used to cancel the pending
          press-and-hold once the finger has clearly travelled. */
      startX: number;
      startY: number;
      moved: boolean;
      /** Set once a press-and-hold fires: the press becomes a
          highlight / ungroup toggle instead of a resize. */
      held: boolean;
    }
  | {
      kind: "ringResize";
      id: number;
      plantId: number;
      /** The ring's state at drag start. Every move recomputes the
          geometry from this plus the pointer, so the anchored
          circumference point cannot drift. */
      start: RingStart;
      /** Unit vector from the ring's center to the grab point at
          drag start — the ray the dragged edge travels along. */
      dirX: number;
      dirY: number;
      /** The current geometry — also the LAST VALID one: a move
          whose ring would leave the parcel is refused, so the drag
          stops here instead of following the pointer out of the lot. */
      cur: { x: number; y: number; diameter: number };
      /** Press start in client px — only used to cancel the pending
          press-and-hold once the finger has clearly travelled. */
      startX: number;
      startY: number;
      moved: boolean;
      /** Set once a press-and-hold fires: the press becomes a
          highlight / ungroup toggle instead of a resize. */
      held: boolean;
    }
  | {
      kind: "press";
      id: number;
      plantId: number;
      /** A press on an UNFOCUSED component. It can never drag the
          component: it resolves into a TAP that focuses the component
          (decided on release, within the tap threshold), a PAN once
          the finger travels past the threshold, or a press-and-hold
          highlight toggle. */
      startX: number;
      startY: number;
      moved: boolean;
      held: boolean;
    };

interface TwoGesture {
  /** Baseline of the two-pointer geometry, refreshed on every move. */
  dist: number;
  angle: number;
  cx: number;
  cy: number;
  /** The gesture's START midpoint, captured when the second finger
      landed. Pinch zoom and twist rotation anchor HERE and only here:
      PAN IS ONLY EVER ONE FINGER (Jonathan's hard rule, 2026-11-28),
      so the fingers' later midpoint drift must never translate the
      view. cx / cy above are refreshed baselines for the incremental
      distance / angle math — never an anchor. */
  startCx: number;
  startCy: number;
  /** Component-rotation session, present whenever a component is
      FOCUSED as this two-pointer gesture begins — the target is the
      focus, not the fingers: the twist rotates the focused
      component (or its group) in 15° snaps while the pinch STILL
      zooms the view and the view does not turn, no matter where on
      the yard the two fingers landed. A paint stroke never creates
      one. Null = the twist rotates the view — unless blockViewTwist
      is set, in which case the twist does nothing (the pinch zooms
      the view either way). */
  comp: {
    members: Array<{ id: number; x: number; y: number; rot: number }>;
    pivotX: number;
    pivotY: number;
    accumDeg: number;
  } | null;
  /** True when the press-and-hold HIGHLIGHT set was non-empty as
      this two-pointer gesture began: the twist then NEVER rotates
      the view (Jonathan, 2026-11-28: while a component is active or
      highlighted, don't rotate the screen until it is not active).
      With no comp session to spend the twist on, the twist is
      simply dropped. Captured once, here, so the state at the
      gesture's start governs the whole gesture; the pinch zooms
      the view regardless. */
  blockViewTwist: boolean;
}

interface PointerSession {
  pointers: Map<number, TrackedPointer>;
  mode: "idle" | "one" | "two" | "inert";
  one: OneGesture | null;
  two: TwoGesture | null;
  /** A one-finger drag on empty ground (or a travelled press on an
      unfocused component) is clicking off: it ends the focus. But
      while the gesture is in flight the deselect is only PENDING —
      it is applied when the gesture finishes as a one-pointer
      gesture (finishOnePointer), and discarded if a second finger
      lands (abandonOnePointer), so the focus is still live when the
      two-pointer session decides what the twist targets. Applying
      it mid-drag destroyed the focus before the second finger could
      land: the first finger's own few px of travel while the second
      finger comes down deselected the piece, and the twist then
      rotated the view instead of the component. */
  deselectPending: boolean;
}

/**
 * The U-shaped bed section drawn from its real pieces, in local feet
 * centered on the placement (local +y = south, the open side): three 4'
 * boards ON EDGE — back along the north edge, two sides running south —
 * with paver blocks at the two back corners and at the open front end of
 * each side board.
 */
function UShapeArt({
  boardFill,
  boardRing,
  sel,
}: {
  boardFill: string;
  boardRing: string;
  sel: boolean;
}) {
  const paver = plantByType("Paver");
  const t = 0.125; // board thickness (1.5"), feet
  const s = paver.w ?? 0.65; // paver block size, feet
  const sw = sel ? 0.06 : 0.035;
  const board = { fill: boardFill, stroke: boardRing, strokeWidth: sw };
  const block = {
    fill: paver.fill ?? "rgba(148, 138, 128, 0.65)",
    stroke: paver.ring ?? "#e6ded2",
    strokeWidth: sw,
  };
  return (
    <>
      {/* Boards on edge: back + two sides */}
      <rect x={-2} y={-2} width={4} height={t} {...board} />
      <rect x={-2} y={-2} width={t} height={4} {...board} />
      <rect x={2 - t} y={-2} width={t} height={4} {...board} />
      {/* Pavers: both back corners + each open front end */}
      <rect x={-2} y={-2} width={s} height={s} {...block} />
      <rect x={2 - s} y={-2} width={s} height={s} {...block} />
      <rect x={-2} y={2 - s} width={s} height={s} {...block} />
      <rect x={2 - s} y={2 - s} width={s} height={s} {...block} />
    </>
  );
}

/**
 * The Raised Bed drawn in plan, in local feet centered on the
 * placement (local +y = south): a perimeter frame of 2x6 boards ON
 * EDGE (1.5" thick in plan) around soil — the Soil terrain painting
 * (the soilTex pattern) over its base color — with a small paver-gray
 * post square at each corner, like the real construction. Drawn at
 * the bed's CURRENT size (w × d from the placement / live resize).
 */
function RaisedBedArt({
  w,
  d,
  frameFill,
  frameRing,
  sel,
}: {
  w: number;
  d: number;
  frameFill: string;
  frameRing: string;
  sel: boolean;
}) {
  const paver = plantByType("Paver");
  const t = 0.125; // board thickness (1.5"), feet
  const hw = w / 2;
  const hh = d / 2;
  // The corner pavers are the real planter blocks (7.75"), centered
  // ON the corner points — never inset — so a paver sits where two
  // gridlines cross and the boards slot into its middle notch
  // (Jonathan, 2026-12-01). Same treatment as the bed pieces.
  const post = BED_PAVER_SIZE;
  const sw = sel ? 0.06 : 0.035;
  const board = { fill: frameFill };
  const block = {
    fill: paver.fill ?? "rgba(148, 138, 128, 0.65)",
    stroke: paver.ring ?? "#e6ded2",
    strokeWidth: sw,
  };
  return (
    <>
      {/* Soil interior, inset by the frame thickness. */}
      <rect
        x={-hw + t}
        y={-hh + t}
        width={Math.max(0, w - 2 * t)}
        height={Math.max(0, d - 2 * t)}
        fill="url(#soilTex)"
      />
      {/* Frame: four board strips around the perimeter. */}
      <rect x={-hw} y={-hh} width={w} height={t} {...board} />
      <rect x={-hw} y={hh - t} width={w} height={t} {...board} />
      <rect x={-hw} y={-hh + t} width={t} height={Math.max(0, d - 2 * t)} {...board} />
      <rect x={hw - t} y={-hh + t} width={t} height={Math.max(0, d - 2 * t)} {...board} />
      {/* Frame outlines: outer rim + the soil-side edge of the boards. */}
      <rect
        x={-hw}
        y={-hh}
        width={w}
        height={d}
        fill="none"
        stroke={frameRing}
        strokeWidth={sw}
      />
      <rect
        x={-hw + t}
        y={-hh + t}
        width={Math.max(0, w - 2 * t)}
        height={Math.max(0, d - 2 * t)}
        fill="none"
        stroke={frameRing}
        strokeWidth={sw * 0.8}
      />
      {/* Corner pavers: the planter block centered on each corner. */}
      {(
        [
          [-hw, -hh],
          [hw, -hh],
          [-hw, hh],
          [hw, hh],
        ] as const
      ).map(([px, py], i) => (
        <rect
          key={i}
          x={px - post / 2}
          y={py - post / 2}
          width={post}
          height={post}
          {...block}
        />
      ))}
    </>
  );
}

/**
 * A modular bed tile drawn in plan, in local feet centered on the
 * placement (local +y = south), at rotation 0 — the placement's own
 * rotation turns the whole piece, like every other component. The
 * garden-soil painting fills the whole 4×4 cell (under the boards
 * too, so a composed bed reads as one soil field); the boards sit
 * centered ON their edge lines, spanning between the paver faces;
 * the pavers sit centered ON their corners. Which edges / corners
 * a kind carries comes from plants.tsx (BED_PIECE_EDGES /
 * BED_PIECE_CORNERS) — the same tables the 3D builder uses.
 */
function BedPieceArt({
  kind,
  boardFill,
  boardRing,
  sel,
}: {
  kind: BedPieceKind;
  boardFill: string;
  boardRing: string;
  sel: boolean;
}) {
  const paver = plantByType("Paver");
  const t = 0.125; // board thickness (1.5"), feet
  const s = BED_PAVER_SIZE; // planter block size (7.75"), feet
  const len = BED_BOARD_LENGTH; // board span between paver faces
  const sw = sel ? 0.06 : 0.035;
  const board = { fill: boardFill, stroke: boardRing, strokeWidth: sw };
  const block = {
    fill: paver.fill ?? "rgba(148, 138, 128, 0.65)",
    stroke: paver.ring ?? "#e6ded2",
    strokeWidth: sw,
  };
  // Board rects per edge, centered on the edge line (local +y south).
  const boardRect: Record<string, ReactNode> = {
    n: <rect x={-len / 2} y={-2 - t / 2} width={len} height={t} {...board} />,
    s: <rect x={-len / 2} y={2 - t / 2} width={len} height={t} {...board} />,
    w: <rect x={-2 - t / 2} y={-len / 2} width={t} height={len} {...board} />,
    e: <rect x={2 - t / 2} y={-len / 2} width={t} height={len} {...board} />,
  };
  // Paver squares centered on their corner points.
  const cornerXY: Record<BedCornerName, [number, number]> = {
    nw: [-2, -2],
    ne: [2, -2],
    se: [2, 2],
    sw: [-2, 2],
  };
  return (
    <>
      {/* Garden soil over the whole cell. */}
      <rect x={-2} y={-2} width={4} height={4} fill="url(#soilTex)" />
      {BED_PIECE_EDGES[kind].map((e) => (
        <Fragment key={e}>{boardRect[e]}</Fragment>
      ))}
      {BED_PIECE_CORNERS[kind].map((c) => {
        const [cx, cy] = cornerXY[c];
        return (
          <rect
            key={c}
            x={cx - s / 2}
            y={cy - s / 2}
            width={s}
            height={s}
            {...block}
          />
        );
      })}
    </>
  );
}

/**
 * The Arch Trellis drawn in plan, in local feet centered on the
 * placement: a dark planter box at each end (square in plan, the
 * footprint depth) with the black arch frame as a thin line down
 * the centerline connecting them.
 */
function ArchTrellisArt({
  planterFill,
  planterRing,
  sel,
}: {
  planterFill: string;
  planterRing: string;
  sel: boolean;
}) {
  const def = plantByType("Arch Trellis");
  const w = def.w ?? 118.09 / 12;
  const h = def.h ?? 15.75 / 12;
  const s = h; // planter boxes are square in plan (~15.7")
  const hw = w / 2;
  const hh = h / 2;
  const sw = sel ? 0.06 : 0.035;
  const box = { fill: planterFill, stroke: planterRing, strokeWidth: sw };
  return (
    <>
      {/* Arch frame from above: a thin line down the centerline,
          running planter center to planter center. */}
      <line
        x1={-hw + s / 2}
        y1={0}
        x2={hw - s / 2}
        y2={0}
        stroke="#17161a"
        strokeWidth={0.09}
      />
      {/* Planter boxes at the two feet */}
      <rect x={-hw} y={-hh} width={s} height={h} {...box} />
      <rect x={hw - s} y={-hh} width={s} height={h} {...box} />
    </>
  );
}

/**
 * The Brick Ring drawn in plan, in local feet centered on the
 * placement, at the placement's CURRENT diameter (its stored w, or
 * the def's 6' default): the whole-brick count for that diameter as
 * annular segments with radial mortar joints, around a RAISED
 * black-mulch interior — the mulch disc is filled with the Black
 * Mulch terrain painting so the yard beneath never shows through
 * the ring. Brick size is fixed (see plants.tsx): a bigger ring
 * simply has more segments.
 */
function BrickRingArt({
  brickFill,
  brickRing,
  sel,
  diameter,
}: {
  brickFill: string;
  brickRing: string;
  sel: boolean;
  diameter: number;
}) {
  const R = diameter / 2; // outer radius, feet
  const rIn = R - BRICK_RING_WALL; // wall is one brick width
  const n = brickRingCount(diameter);
  const step = (Math.PI * 2) / n;
  const gap = 0.014; // radial mortar joint, radians (~3/8" at the wall)
  const pt = (r: number, a: number) =>
    `${(r * Math.cos(a)).toFixed(3)},${(r * Math.sin(a)).toFixed(3)}`;
  const bricks = [];
  for (let i = 0; i < n; i++) {
    const a0 = i * step + gap / 2;
    const a1 = (i + 1) * step - gap / 2;
    bricks.push(
      <path
        key={i}
        d={`M${pt(R, a0)} A${R},${R} 0 0 1 ${pt(R, a1)} L${pt(rIn, a1)} A${rIn},${rIn} 0 0 0 ${pt(rIn, a0)} Z`}
        fill={brickFill}
        stroke={brickRing}
        strokeWidth={sel ? 0.03 : 0.02}
      />,
    );
  }
  return (
    <>
      {/* Invisible fat hit area, inflated by the edge-grab zone: a
          press just outside the ring still lands on it, so its edge
          can be grabbed to resize (the Raised Bed's hit rect does
          the same). The filled interior below makes the whole disc
          pressable, so an interior press can focus / move the ring. */}
      <circle r={R + RING_EDGE_ZONE} fill="transparent" />
      {/* Raised black-mulch interior, drawn slightly UNDER the
          bricks' inner edge so no hairline of yard can show between
          the mulch and the wall. */}
      <circle r={rIn + 0.03} fill="url(#blackMulchTex)" />
      {bricks}
    </>
  );
}

export default function Planner({ email }: { email: string }) {
  // The layout, loaded once from /api/layout and kept in local state;
  // mutations below apply changes locally and persist them through the
  // API. `stateQuery` keeps the Space code's read shape (data /
  // isPending / isError / refetch) over that state.
  const [data, setData] = useState<YardState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const tempIdRef = useRef(-1);

  const refetch = useCallback(async () => {
    const next = await fetchLayout();
    setData(next);
    setLoadFailed(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLayout()
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stateQuery = {
    data,
    isPending: data == null && !loadFailed,
    isError: loadFailed && data == null,
    refetch,
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  viewRef.current = view;

  const [bg, setBg] = useState<BgMode | null>(null);
  const effectiveBg: BgMode = bg ?? stateQuery.data?.background ?? "dirt";

  // Top view is where all placing/editing happens; the 3D view is
  // look-only (orbit / zoom / pan). Always opens in Top. The Top view's
  // own pan/zoom/rotation state (`view`) is untouched while in 3D, so
  // switching back restores it exactly.
  const [viewMode, setViewMode] = useState<"top" | "3d">("top");

  // Time-of-day sun simulation: an hour of TODAY (local), driving the
  // compass dial's sun dot in both views and the 3D scene's sun light.
  // Defaults to the current hour. Hours only — nothing fancy.
  const [sunHour, setSunHour] = useState<number>(() => new Date().getHours());
  const sunPos = useMemo(() => {
    const d = new Date();
    d.setHours(sunHour, 0, 0, 0);
    return sunPosition(d, YARD_LOCATION.lat, YARD_LOCATION.lng);
  }, [sunHour]);
  // Screen direction of grid north in the 3D view (degrees clockwise
  // from screen-up), reported by Yard3D from its live camera. The Top
  // view's equivalent is exactly `view.rot`, so this is 3D-only.
  const [camNorthDeg, setCamNorthDeg] = useState(0);
  const onNorthScreenAngle = useCallback((deg: number) => {
    setCamNorthDeg((prev) => (Math.abs(prev - deg) > 0.01 ? deg : prev));
  }, []);
  const sunHourLabel =
    sunHour === 0
      ? "12 AM"
      : sunHour < 12
        ? `${sunHour} AM`
        : sunHour === 12
          ? "12 PM"
          : `${sunHour - 12} PM`;

  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Stamp mode: after an item is placed from the drawer, the app stays
  // armed with that item — each TAP on empty yard places another copy
  // (same type, same rotation) until the user selects off the
  // component. Exits: tapping a placed component (selects it),
  // dragging a different item out of the drawer (stamp switches to
  // it), opening the brush, or switching to 3D. A one-finger DRAG in
  // stamp mode still pans — tap vs drag stay distinct via the pan
  // gesture's existing movement threshold. Nothing is ever selected
  // while stamping.
  const [stamp, setStamp] = useState<{
    type: string;
    rot: number;
    /** A resizable component stamps at the size it was placed with. */
    w?: number | null;
    d?: number | null;
  } | null>(
    null,
  );
  // Light Wire tool: wire mode is session-only (never persisted).
  // While it is on, a TAP on the yard sets a wire endpoint — the
  // first tap leaves a pending start marker, the second creates the
  // wire and becomes the pending start for the next one (chaining).
  // Entering wire mode clears stamp mode and vice versa. A focused
  // wire (tapped in normal mode) is the wire counterpart of the
  // focused component: the trash button deletes it.
  const [wireMode, setWireMode] = useState(false);
  const [wirePending, setWirePending] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [focusedWireId, setFocusedWireId] = useState<number | null>(null);
  // In-flight transforms (drag, group drag, component rotation) keyed by
  // placement id; server values show through wherever there is no entry.
  const [live, setLive] = useState<Record<number, Transform>>({});
  // Components highlighted by press-and-hold, waiting to be grouped.
  const [highlighted, setHighlighted] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const [ghost, setGhost] = useState<{ type: string; x: number; y: number } | null>(null);
  // Brush tool: the terrain being painted (null = brush off), whether the
  // terrain palette is open, and the tiles painted by the current stroke
  // that the server has not confirmed yet (keyed "x,y"; server rows show
  // through wherever there is no pending entry).
  const [brushTerrain, setBrushTerrain] = useState<TerrainKey | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingTiles, setPendingTiles] = useState<
    Record<string, TerrainKey>
  >({});
  // True while any canvas gesture (drag, pinch, paint) is in flight — the
  // bottom-anchored panels hide for the duration.
  const [gesturing, setGesturing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Drawer category accordion: the name of the one expanded category,
  // or null when all are collapsed (the starting state). Tapping a
  // category header expands it and collapses any other; tapping the
  // expanded header collapses it again.
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  // Roses sub-accordion (Roses > type > color): the one expanded rose
  // type and, within it, the one expanded color group. Switching type
  // resets the color, so a color name from another type can never
  // appear open.
  const [openRoseType, setOpenRoseType] = useState<string | null>(null);
  const [openRoseColor, setOpenRoseColor] = useState<string | null>(null);
  // Drawer pull/swipe in flight: the drawer's translateX in px while a
  // handle pull or a frame/backdrop swipe is tracking the finger, or
  // null when the drawer is settled (open at 0, or closed/unmounted).
  const [drawerDrag, setDrawerDrag] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The gesture session: the ONLY pointer state for the yard canvas.
  // See the PointerSession comment above for the mode contract. Every
  // transition that empties the pointer map also nulls `one` and `two`
  // and returns the mode to "idle" — no gesture state of any kind
  // survives from one touch into the next.
  const sessionRef = useRef<PointerSession>({
    pointers: new Map(),
    mode: "idle",
    one: null,
    two: null,
    deselectPending: false,
  });
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Dragged components are driven by direct DOM transform writes (see
  // applyDomTransform), NOT React state: a pointermove during a drag
  // causes no re-render of the plan at all. plantElsRef maps placement
  // id -> its rendered <g>; dragRef holds the in-flight UNSNAPPED
  // transforms; dragRafRef throttles the DOM writes to one per frame.
  const plantElsRef = useRef(new Map<number, SVGGElement>());
  const dragRef = useRef<{
    members: Array<{ id: number; x: number; y: number; rot: number }>;
    cur: Record<number, Transform>;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  // The drawer drag ghost's position is likewise written straight to its
  // DOM node; React state only tracks WHICH type is being dragged.
  const ghostElRef = useRef<HTMLDivElement>(null);
  // Tiles touched by the in-progress paint stroke, keyed "x,y" — flushed
  // to the server in one batch when the stroke ends.
  const strokeRef = useRef(new Map<string, TerrainKey>());

  const placements = useMemo(
    () => stateQuery.data?.placements ?? [],
    [stateQuery.data],
  );
  // Render order: beds (the Raised Bed and the modular bed pieces)
  // draw FIRST, everything else above them — a bed's soil field
  // must never cover a plant placed inside it (Jonathan,
  // 2026-12-01: plants in the soil were hidden behind the soil
  // layer in Top view). The sort is stable, so relative order
  // inside each group is the placement order, as before.
  const renderOrder = useMemo(() => {
    const rank = (p: PlacementRow): number => {
      const d = plantByType(p.plantType);
      return d.bed || d.bedPiece ? 0 : 1;
    };
    return [...placements].sort((a, b) => rank(a) - rank(b));
  }, [placements]);
  const wires = useMemo(
    () => stateQuery.data?.wires ?? [],
    [stateQuery.data],
  );
  // Painted terrain: server rows (non-dirt tiles only) with the current
  // stroke's pending tiles laid over them, grouped by terrain so each
  // terrain renders as one pattern-filled path of 1' tile rects.
  const terrainPaths = useMemo(() => {
    const merged = new Map<string, string>();
    for (const t of stateQuery.data?.terrain ?? []) {
      merged.set(`${t.x},${t.y}`, t.terrain);
    }
    for (const [key, terrain] of Object.entries(pendingTiles)) {
      if (terrain === "dirt") merged.delete(key);
      else merged.set(key, terrain);
    }
    const byTerrain = new Map<string, string>();
    const addPath = (terrain: string, d: string) =>
      byTerrain.set(terrain, (byTerrain.get(terrain) ?? "") + d);
    for (const [key, terrain] of merged) {
      const [xs = "0", ys = "0"] = key.split(",");
      const x = Number(xs);
      const y = Number(ys);
      addPath(terrain, `M${x} ${WORLD_H - y - 1}h1v1h-1z`);
    }
    return [...byTerrain.entries()];
  }, [stateQuery.data, pendingTiles]);
  // True when any press-and-hold-highlighted component belongs to a
  // group — the GRP button then offers to dissolve those groups.
  // (GRP runs off the highlight set; Remove runs off the highlight
  // set when pieces are highlighted, and off the focused component
  // otherwise. Both the highlight set and the focus may persist.)
  const highlightedHasGroup = useMemo(
    () =>
      placements.some(
        (p) => highlighted.has(p.id) && p.groupId != null,
      ),
    [placements, highlighted],
  );

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current != null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  /** Live (possibly in-flight) transform of a placement. */
  const liveOf = useCallback(
    (p: { id: number; x: number; y: number; rot: number }): Transform =>
      live[p.id] ?? { x: p.x, y: p.y, rot: p.rot },
    [live],
  );

  /** Writes a placement's transform straight onto its rendered <g>,
      bypassing React entirely — this is what makes a drag follow the
      finger 1:1 with zero lag and zero plan re-renders. */
  const applyDomTransform = useCallback((id: number, t: Transform) => {
    const el = plantElsRef.current.get(id);
    if (el) {
      el.setAttribute(
        "transform",
        `translate(${t.x} ${WORLD_H - t.y}) rotate(${t.rot})`,
      );
    }
  }, []);

  const flushDragDom = useCallback(() => {
    dragRafRef.current = null;
    const d = dragRef.current;
    if (!d) return;
    for (const m of d.members) {
      const t = d.cur[m.id];
      if (t) applyDomTransform(m.id, t);
    }
  }, [applyDomTransform]);

  /** Schedules one DOM flush per animation frame during a drag. */
  const scheduleDragDom = useCallback(() => {
    if (dragRafRef.current != null) return;
    dragRafRef.current = requestAnimationFrame(flushDragDom);
  }, [flushDragDom]);

  // --- container size + initial fit -------------------------------------
  // Re-runs when the view mode flips: the Top canvas unmounts in 3D mode
  // and remounts on return, and its new element needs observing again.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ w: rect.width, h: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  useEffect(() => {
    if (!view && size.w > 0 && size.h > 0) {
      setView(fitView(size.w, size.h, 0));
    }
  }, [view, size]);

  // Touch-delivery guard for the yard canvas: a one-finger drag on the
  // yard must reach the pointer handlers as a pan / piece drag, never be
  // claimed by the browser as a scroll. The canvas carries
  // touch-action: none (which is what makes the browser deliver the
  // moves as pointer events), and this NON-PASSIVE native touchmove
  // listener is the second, independent barrier: even in a WebView that
  // mishandles touch-action on SVG targets, a touchmove that starts on
  // the yard is default-prevented, so no scroller — the shell root, the
  // document, or any ancestor — can take the gesture over (a taken-over
  // gesture would surface here as a lone pointercancel and a scrolled
  // surface, with the pan handler never seeing a single move).
  // preventDefault on touchmove does not block pointermove delivery, so
  // pan / drag / paint and the two-finger pinch are unaffected. Scoped
  // to the canvas element only: the drawer tile list keeps its native
  // scrolling, and no other surface is touched. Re-attached whenever
  // the Top canvas remounts (viewMode flips).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const blockScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    el.addEventListener("touchmove", blockScroll, { passive: false });
    return () => el.removeEventListener("touchmove", blockScroll);
  }, [viewMode]);

  // Clear in-flight transforms once fresh server data lands.
  useEffect(() => {
    setLive({});
    setPendingTiles({});
  }, [stateQuery.data]);

  // NOTE: a placement is deliberately NEVER auto-selected. Placing an
  // item ends clean — nothing focused, nothing active — so the user's
  // very next one-finger swipe pans the view instead of dragging the
  // piece they just dropped, and a two-finger twist turns the view
  // rather than the piece. (Auto-selecting the new piece was the
  // "gets stuck after placing" bug.)

  useEffect(() => {
    if (!saveError) return;
    const t = setTimeout(() => setSaveError(null), 4500);
    return () => clearTimeout(t);
  }, [saveError]);

  // --- mutations ----------------------------------------------------------
  const onSaveError = useCallback((e: unknown) => {
    setSaveError(e instanceof Error ? e.message : "Save failed. Try again.");
  }, []);

  // The Space's mutations, re-based on the REST API: each one applies
  // its change to local state immediately and persists it (a create
  // carries a temporary negative id until the POST returns the server
  // id). A failed save surfaces the error banner and resyncs from the
  // server, so the plan on screen never silently diverges from the
  // saved layout.
  const applyData = useCallback((fn: (cur: YardState) => YardState) => {
    setData((cur) => (cur ? fn(cur) : cur));
  }, []);
  const resync = useCallback(() => {
    void refetch().catch(() => undefined);
  }, [refetch]);
  const saveFailed = (status: number) =>
    new Error(`Save failed (${status}). Try again.`);

  const patchPlacement = async (
    id: number,
    fields: Partial<{
      x: number;
      y: number;
      rot: number;
      groupId: string | null;
      w: number | null;
      d: number | null;
    }>,
  ) => {
    const r = await fetch(`/api/placements/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    if (!r.ok) throw saveFailed(r.status);
  };

  const addMutation = {
    mutate: (args: {
      plantType: string;
      x: number;
      y: number;
      rot?: number;
      /** Stored footprint for a resizable component created at a
          size (a stamped Raised Bed); null = the def's footprint. */
      w?: number | null;
      d?: number | null;
    }) => {
      const tempId = tempIdRef.current--;
      const rot = args.rot ?? 0;
      const w = args.w ?? null;
      const d = args.d ?? null;
      applyData((cur) => ({
        ...cur,
        placements: [
          ...cur.placements,
          {
            id: tempId,
            plantType: args.plantType,
            x: args.x,
            y: args.y,
            rot,
            groupId: null,
            w,
            d,
          },
        ],
      }));
      void (async () => {
        try {
          const r = await fetch("/api/placements", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: args.plantType,
              x: args.x,
              y: args.y,
              rot,
              w,
              d,
            }),
          });
          if (!r.ok) throw saveFailed(r.status);
          const { id } = (await r.json()) as { id: number };
          // No selection, no focus: the placement is done, full stop.
          applyData((cur) => ({
            ...cur,
            placements: cur.placements.map((p) =>
              p.id === tempId ? { ...p, id } : p,
            ),
          }));
        } catch (e) {
          applyData((cur) => ({
            ...cur,
            placements: cur.placements.filter((p) => p.id !== tempId),
          }));
          onSaveError(e);
        }
      })();
    },
  };
  /** A finished bed resize: the bed's new center AND size land in one
      PATCH — the same update route a move uses, extended with w / d. */
  const resizeMutation = {
    mutate: (args: { id: number; x: number; y: number; w: number; d: number }) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.map((p) =>
          p.id === args.id
            ? { ...p, x: args.x, y: args.y, w: args.w, d: args.d }
            : p,
        ),
      }));
      void (async () => {
        try {
          await patchPlacement(args.id, {
            x: args.x,
            y: args.y,
            w: args.w,
            d: args.d,
          });
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const moveMutation = {
    mutate: (args: { id: number; x: number; y: number }) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.map((p) =>
          p.id === args.id ? { ...p, x: args.x, y: args.y } : p,
        ),
      }));
      void (async () => {
        try {
          await patchPlacement(args.id, { x: args.x, y: args.y });
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const transformMutation = {
    mutate: (
      items: Array<{ id: number; x: number; y: number; rot: number }>,
    ) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.map((p) => {
          const it = items.find((i) => i.id === p.id);
          return it ? { ...p, x: it.x, y: it.y, rot: it.rot } : p;
        }),
      }));
      void (async () => {
        try {
          await Promise.all(
            items.map((it) =>
              patchPlacement(it.id, { x: it.x, y: it.y, rot: it.rot }),
            ),
          );
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const setGroupMutation = {
    mutate: (args: { ids: number[]; groupId: number }) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.map((p) =>
          args.ids.includes(p.id) ? { ...p, groupId: args.groupId } : p,
        ),
      }));
      void (async () => {
        try {
          await Promise.all(
            args.ids.map((id) =>
              patchPlacement(id, { groupId: String(args.groupId) }),
            ),
          );
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const clearGroupMutation = {
    mutate: (ids: number[]) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.map((p) =>
          ids.includes(p.id) ? { ...p, groupId: null } : p,
        ),
      }));
      void (async () => {
        try {
          await Promise.all(
            ids.map((id) => patchPlacement(id, { groupId: null })),
          );
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const removeMutation = {
    mutate: (id: number) => {
      applyData((cur) => ({
        ...cur,
        placements: cur.placements.filter((p) => p.id !== id),
      }));
      void (async () => {
        try {
          const r = await fetch(`/api/placements/${id}`, {
            method: "DELETE",
          });
          if (!r.ok) throw saveFailed(r.status);
          setSelectedId(null);
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  // Wires persist exactly like placements: optimistic local state,
  // a temporary negative id swapped for the server id when the POST
  // returns, and a failed save removes the optimistic row, surfaces
  // the banner, and (for deletes) resyncs.
  const addWireMutation = {
    mutate: (w: Omit<WireRow, "id">) => {
      const tempId = tempIdRef.current--;
      applyData((cur) => ({
        ...cur,
        wires: [...cur.wires, { ...w, id: tempId }],
      }));
      void (async () => {
        try {
          const r = await fetch("/api/wires", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(w),
          });
          if (!r.ok) throw saveFailed(r.status);
          const row = (await r.json()) as WireRow;
          applyData((cur) => ({
            ...cur,
            wires: cur.wires.map((x) =>
              x.id === tempId ? { ...x, id: row.id } : x,
            ),
          }));
        } catch (e) {
          applyData((cur) => ({
            ...cur,
            wires: cur.wires.filter((x) => x.id !== tempId),
          }));
          onSaveError(e);
        }
      })();
    },
  };
  const removeWireMutation = {
    mutate: (id: number) => {
      applyData((cur) => ({
        ...cur,
        wires: cur.wires.filter((x) => x.id !== id),
      }));
      setFocusedWireId((cur) => (cur === id ? null : cur));
      void (async () => {
        try {
          const r = await fetch(`/api/wires?id=${id}`, {
            method: "DELETE",
          });
          if (!r.ok) throw saveFailed(r.status);
        } catch (e) {
          onSaveError(e);
          resync();
        }
      })();
    },
  };
  const bgMutation = {
    mutate: (mode: BgMode) => {
      void (async () => {
        try {
          const r = await fetch("/api/settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: "bg", value: mode }),
          });
          if (!r.ok) throw saveFailed(r.status);
        } catch (e) {
          onSaveError(e);
        }
      })();
    },
  };
  const paintMutation = {
    mutate: (items: Array<{ x: number; y: number; terrain: TerrainKey }>) => {
      void (async () => {
        try {
          const r = await fetch("/api/terrain", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tiles: items.map((it) => ({
                x: it.x,
                y: it.y,
                type: TERRAIN_TO_API[it.terrain] ?? "Dirt",
              })),
            }),
          });
          if (!r.ok) throw saveFailed(r.status);
          applyData((cur) => {
            const merged = new Map<string, TerrainRow>(
              cur.terrain.map((t) => [`${t.x},${t.y}`, t] as const),
            );
            for (const it of items) {
              const key = `${it.x},${it.y}`;
              if (it.terrain === "dirt") merged.delete(key);
              else merged.set(key, { x: it.x, y: it.y, terrain: it.terrain });
            }
            return { ...cur, terrain: [...merged.values()] };
          });
        } catch (e) {
          // Revert the unconfirmed stroke so the plan shows what's saved.
          setPendingTiles({});
          onSaveError(e);
        }
      })();
    },
  };

  // --- coordinate helpers --------------------------------------------------
  const screenToWorld = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const el = containerRef.current;
      const v = viewRef.current;
      if (!el || !v) return null;
      const rect = el.getBoundingClientRect();
      const [u, vv] = invertView(v, clientX - rect.left, clientY - rect.top);
      return [u, WORLD_H - vv];
    },
    [],
  );

  const placeAt = useCallback(
    (
      type: string,
      clientX: number,
      clientY: number,
      rot: number = 0,
      w: number | null = null,
      d: number | null = null,
    ): boolean => {
      const world = screenToWorld(clientX, clientY);
      if (!world) return false;
      // Everything snaps at half-foot increments — on a gridline
      // or halfway between two (Jonathan, 2026-12-01).
      const x = snapHalf(world[0]);
      const y = snapHalf(world[1]);
      if (!inLot(x, y)) return false;
      addMutation.mutate({ plantType: type, x, y, rot, w, d });
      return true;
    },
    [addMutation, screenToWorld],
  );

  // --- light wires ------------------------------------------------------------
  /** A tap on the yard in wire mode: resolves the endpoint (with
      snapping — a tap within WIRE_SNAP_RADIUS of a Light Pole or a
      tree takes that placement's exact position; any other tap is
      used exactly as tapped), then either leaves it as the pending
      start or completes a wire from the pending start to it. The
      completed wire's far end becomes the pending start for the
      next wire, so strings chain pole-to-pole without re-tapping. */
  const wireTapAt = (clientX: number, clientY: number) => {
    const world = screenToWorld(clientX, clientY);
    if (!world) return;
    let [x, y] = world;
    if (!inLot(x, y)) return;
    let snapD = WIRE_SNAP_RADIUS;
    for (const p of placements) {
      if (!WIRE_SNAP_TYPES.has(p.plantType)) continue;
      const t = liveOf(p);
      const d = Math.hypot(t.x - x, t.y - y);
      if (d <= snapD) {
        snapD = d;
        x = t.x;
        y = t.y;
      }
    }
    if (!wirePending) {
      setWirePending({ x, y });
      return;
    }
    // A second tap on (nearly) the pending point itself is not a wire.
    if (Math.hypot(x - wirePending.x, y - wirePending.y) < 0.25) return;
    addWireMutation.mutate({
      x1: wirePending.x,
      y1: wirePending.y,
      x2: x,
      y2: y,
      h1: WIRE_H,
      h2: WIRE_H,
    });
    setWirePending({ x, y });
  };

  // --- terrain painting -------------------------------------------------------
  /** Paints the single 1' tile under a world point (feet) with the active
      brush terrain, if that tile is inside the lot. */
  const paintTileAt = useCallback(
    (wx: number, wy: number) => {
      const terrain = brushTerrain;
      if (!terrain) return;
      const tx = Math.floor(wx);
      const ty = Math.floor(wy);
      if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) return;
      if (!inLot(tx + 0.5, ty + 0.5)) return;
      const key = `${tx},${ty}`;
      if (strokeRef.current.get(key) === terrain) return;
      strokeRef.current.set(key, terrain);
      setPendingTiles((cur) =>
        cur[key] === terrain ? cur : { ...cur, [key]: terrain },
      );
    },
    [brushTerrain],
  );

  /** Paints every tile along the segment between two world points. */
  const paintSegment = useCallback(
    (x0: number, y0: number, x1: number, y1: number) => {
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(dist / 0.35));
      for (let i = 0; i <= steps; i++) {
        paintTileAt(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      }
    },
    [paintTileAt],
  );

  /** Sends the finished stroke's tiles to the server in one batch. */
  const commitStroke = useCallback(() => {
    if (strokeRef.current.size === 0) return;
    const items = [...strokeRef.current.entries()].map(([key, terrain]) => {
      const [xs = "0", ys = "0"] = key.split(",");
      return { x: Number(xs), y: Number(ys), terrain };
    });
    strokeRef.current.clear();
    if (items.length > 0) paintMutation.mutate(items);
  }, [paintMutation]);

  const exitBrush = useCallback(() => {
    setBrushTerrain(null);
    setPaletteOpen(false);
  }, []);

  /** Leaving wire mode drops the pending start marker with it. */
  const exitWireMode = useCallback(() => {
    setWireMode(false);
    setWirePending(null);
  }, []);

  /** The Light Wire tile: a tap toggles wire mode (the tile is a
      tool, not a placeable — placement stays drag-only for real
      components). Turning it on ends brush and stamp mode and
      closes the drawer so the yard is reachable for the two taps. */
  const onWireTilePress = () => {
    if (wireMode) {
      exitWireMode();
    } else {
      exitBrush();
      setStamp(null);
      setWireMode(true);
      setDrawerOpen(false);
    }
  };

  /** Brush button: opens the terrain palette; tapping it again (palette
      open or brush active) leaves brush mode. */
  const onBrushPress = () => {
    if (paletteOpen || brushTerrain) {
      exitBrush();
    } else {
      // Opening the brush ends stamp mode and wire mode.
      setStamp(null);
      exitWireMode();
      setPaletteOpen(true);
    }
  };

  const pickTerrain = (key: TerrainKey) => {
    setBrushTerrain(key);
    setPaletteOpen(false);
    setStamp(null);
    exitWireMode();
    setSelectedId(null);
    setFocusedWireId(null);
    setDrawerOpen(false);
  };

  // --- grouping ---------------------------------------------------------------
  /** Press-and-hold on a placed component: highlight it (or un-highlight
      it), or — if it belongs to a group — pull just it out of the group. */
  const holdToggle = useCallback(
    (plantId: number) => {
      const p = placements.find((pl) => pl.id === plantId);
      if (!p) return;
      if (p.groupId != null) {
        clearGroupMutation.mutate([plantId]);
        return;
      }
      setHighlighted((cur) => {
        const next = new Set(cur);
        if (next.has(plantId)) next.delete(plantId);
        else next.add(plantId);
        return next;
      });
    },
    [placements, clearGroupMutation],
  );

  /** The GRP button: group everything highlighted (2+), or — when
      highlighted components belong to groups — dissolve every group
      the highlight set touches (all of each group's members, not
      just the highlighted ones). Runs entirely off the highlight
      set: selection no longer outlives its touch, so nothing here
      may depend on it. */
  const onGrpPress = () => {
    if (highlighted.size >= 2) {
      const ids = [...highlighted];
      const groupId =
        Math.max(0, ...placements.map((p) => p.groupId ?? 0)) + 1;
      setGroupMutation.mutate({ ids, groupId });
      setHighlighted(new Set());
    } else if (highlightedHasGroup) {
      const gids = new Set(
        placements
          .filter((p) => highlighted.has(p.id) && p.groupId != null)
          .map((p) => p.groupId),
      );
      const ids = placements
        .filter((p) => p.groupId != null && gids.has(p.groupId))
        .map((p) => p.id);
      if (ids.length > 0) clearGroupMutation.mutate(ids);
      setHighlighted(new Set());
    }
  };

  /** The Remove button: deletes every highlighted component. */
  const onRemoveHighlighted = () => {
    const ids = [...highlighted];
    setHighlighted(new Set());
    for (const id of ids) removeMutation.mutate(id);
  };

  // --- canvas gestures (rewritten from zero) -------------------------------
  // Native listeners on the canvas element (attached in the effect at
  // the bottom of this section), NOT React synthetic props: the session
  // machine below is the only code that ever sees a canvas pointer
  // event. The handlers are re-created every render and published
  // through canvasHandlersRef, so they always read current placements /
  // selection / brush state, while the listeners themselves attach once
  // per canvas mount.

  /** Translation ONLY — the one-pointer pan path. Moves tx/ty; the
      view's rotation and scale are not reachable from here. */
  const translateViewBy = (dx: number, dy: number) => {
    setView((cur) =>
      cur
        ? clampView(
            { ...cur, tx: cur.tx + dx, ty: cur.ty + dy },
            size.w,
            size.h,
          )
        : cur,
    );
  };

  /** Ends whatever one-pointer gesture is in flight WITHOUT finishing
      it (used when a second finger lands, and on teardown): a paint
      stroke is committed (its tiles are already on the plan), a
      component drag is reverted to its exact start position. */
  const abandonOnePointer = () => {
    const s = sessionRef.current;
    const g = s.one;
    s.one = null;
    // A second finger landed: the abandoned press never resolves as
    // a click-off, so its pending deselect is discarded — the focus
    // stays live for the two-pointer session that replaces it.
    s.deselectPending = false;
    clearHoldTimer();
    if (!g) return;
    if (g.kind === "paint") {
      commitStroke();
    } else if (g.kind === "resize") {
      // A resize never touched saved state — it lives entirely in
      // the live override — so dropping the override reverts the bed
      // to its exact start size and position.
      setLive({});
    } else if (g.kind === "ringResize") {
      // Same as the bed resize: the ring's in-flight size lives
      // entirely in the live override, so dropping it reverts the
      // ring to its exact start size and position.
      setLive({});
    } else if (g.kind === "plant") {
      if (dragRafRef.current != null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      for (const m of g.members) {
        applyDomTransform(m.id, { x: m.x, y: m.y, rot: m.rot });
      }
      dragRef.current = null;
      setLive({});
    }
  };

  /** Full session teardown: revert/commit anything in flight, then
      clear EVERYTHING — pointer map, both gesture slots, hold timer.
      Runs on any pointercancel, and if a pointerdown ever arrives for
      an id that is still tracked (its up/cancel was missed). */
  const teardownSession = () => {
    abandonOnePointer();
    const s = sessionRef.current;
    if (s.two?.comp) setLive({});
    s.two = null;
    s.pointers.clear();
    s.mode = "idle";
    setGesturing(false);
    // A cancelled gesture clears gesture state only. Component focus
    // is selection state, not gesture state — it survives (it never
    // gates a gesture, so nothing needs it gone).
  };

  /** Starts the one-pointer gesture for a fresh single touch. Only
      translation outcomes exist here: paint, drag the FOCUSED
      component, press an unfocused component (tap-to-focus or pan),
      or pan. This function has no access to any rotation state. */
  const beginOnePointer = (e: PointerEvent) => {
    const s = sessionRef.current;
    // Brush mode: a one-finger drag paints terrain tiles instead of
    // panning or dragging components.
    if (brushTerrain) {
      // Painting starts on the yard, off any component: drop the
      // selection so nothing stays active while painting.
      setSelectedId(null);
      setFocusedWireId(null);
      const world = screenToWorld(e.clientX, e.clientY);
      if (world) {
        strokeRef.current.clear();
        s.one = {
          kind: "paint",
          id: e.pointerId,
          lastWX: world[0],
          lastWY: world[1],
        };
        s.mode = "one";
        paintTileAt(world[0], world[1]);
        return;
      }
    }
    // Wire mode: a press has exactly two possible outcomes — a TAP
    // (sets a wire endpoint on release, in finishOnePointer) or a
    // DRAG (pans, exactly as always). It never starts a component
    // press or drag, wherever it lands, so the plain pan gesture
    // carries both outcomes.
    if (wireMode) {
      s.one = {
        kind: "pan",
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
      s.mode = "one";
      return;
    }
    const plantEl = (e.target as Element | null)?.closest?.(
      "[data-plant-id]",
    );
    const world = screenToWorld(e.clientX, e.clientY);
    if (plantEl && world) {
      const plantId = Number(plantEl.getAttribute("data-plant-id"));
      const p = placements.find((pl) => pl.id === plantId);
      if (p && plantId !== selectedId) {
        // A press on an UNFOCUSED component can never drag it. The
        // press resolves later: a TAP (release within the tap
        // threshold) focuses the component — and focusing a component
        // is what ends stamp mode — travel past the threshold turns
        // the gesture into a view pan instead, and a press-and-hold
        // still highlights / ungroups it. Until it resolves, the
        // component is neither focused nor moved.
        const g: OneGesture = {
          kind: "press",
          id: e.pointerId,
          plantId,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          held: false,
        };
        s.one = g;
        s.mode = "one";
        // Press-and-hold (~350ms, without moving) highlights the
        // component — or pulls it out of its group — exactly as on
        // the focused component's drag press.
        clearHoldTimer();
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          if (sessionRef.current.one === g && !g.moved) {
            g.held = true;
            holdToggle(plantId);
          }
        }, 350);
        return;
      }
      if (p) {
        // A press on the FOCUSED component — the only press that may
        // drag a component (its group unit moves with it).
        setStamp(null);
        const pDef = plantByType(p.plantType);
        if (pDef.bed) {
          // A press on a focused Raised Bed within BED_EDGE_ZONE of
          // one of its edges RESIZES from that edge (the opposite
          // edge anchored); a press in its interior falls through to
          // the move below. The hit test runs in bed-local
          // coordinates against the bed's live transform, so the
          // bed's rotation is fully accounted for.
          const t = liveOf(p);
          const bw = t.w ?? p.w ?? pDef.w ?? 1;
          const bd = t.d ?? p.d ?? pDef.h ?? 1;
          const { lx, ly } = bedLocal(t, world[0], world[1]);
          const edge = bedEdgeAt(bw, bd, lx, ly);
          if (edge) {
            const start: BedStart = {
              x: t.x,
              y: t.y,
              rot: t.rot,
              w: bw,
              d: bd,
            };
            const g: OneGesture = {
              kind: "resize",
              id: e.pointerId,
              plantId,
              edge,
              start,
              cur: { x: t.x, y: t.y, w: bw, d: bd },
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
              held: false,
            };
            s.one = g;
            s.mode = "one";
            // Press-and-hold (~350ms, without moving) highlights the
            // bed — or pulls it out of its group — exactly as on any
            // other focused component's press; the resize is given up
            // (the live override drops, the bed sits at its start).
            clearHoldTimer();
            holdTimerRef.current = setTimeout(() => {
              holdTimerRef.current = null;
              if (sessionRef.current.one === g && !g.moved) {
                g.held = true;
                setLive({});
                holdToggle(plantId);
              }
            }, 350);
            return;
          }
        }
        if (pDef.composite === "brickRing") {
          // A press on a focused Brick Ring within RING_EDGE_ZONE of
          // its circumference RESIZES it (the circumference point
          // opposite the grab anchored, the diameter snapping to
          // whole bricks); a press in its interior falls through to
          // the move below. The ring's current diameter is its live
          // transform's w, else the placement's stored w, else the
          // def's default.
          const t = liveOf(p);
          const dia = t.w ?? p.w ?? pDef.diameter;
          const distC = Math.hypot(world[0] - t.x, world[1] - t.y);
          if (Math.abs(distC - dia / 2) <= RING_EDGE_ZONE && distC > 0) {
            const start: RingStart = {
              x: t.x,
              y: t.y,
              rot: t.rot,
              diameter: dia,
            };
            const g: OneGesture = {
              kind: "ringResize",
              id: e.pointerId,
              plantId,
              start,
              dirX: (world[0] - t.x) / distC,
              dirY: (world[1] - t.y) / distC,
              cur: { x: t.x, y: t.y, diameter: dia },
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
              held: false,
            };
            s.one = g;
            s.mode = "one";
            // Press-and-hold (~350ms, without moving) highlights the
            // ring — or pulls it out of its group — exactly as on
            // any other focused component's press; the resize is
            // given up (the live override drops, the ring sits at
            // its start size).
            clearHoldTimer();
            holdTimerRef.current = setTimeout(() => {
              holdTimerRef.current = null;
              if (sessionRef.current.one === g && !g.moved) {
                g.held = true;
                setLive({});
                holdToggle(plantId);
              }
            }, 350);
            return;
          }
        }
        // Dragging a grouped component drags its whole group with it.
        const members = (
          p.groupId != null
            ? placements.filter((pl) => pl.groupId === p.groupId)
            : [p]
        ).map((pl) => ({ id: pl.id, x: pl.x, y: pl.y, rot: pl.rot }));
        const g: OneGesture = {
          kind: "plant",
          id: e.pointerId,
          plantId,
          members,
          grabDX: world[0] - p.x,
          grabDY: world[1] - p.y,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          held: false,
        };
        s.one = g;
        s.mode = "one";
        // In-flight drag transforms start at the members' current
        // positions; pointermove rewrites them unsnapped and flushes
        // them to the DOM, so the piece never jumps to the finger —
        // the exact grab offset above is preserved throughout.
        const cur: Record<number, Transform> = {};
        for (const m of members) cur[m.id] = { x: m.x, y: m.y, rot: m.rot };
        dragRef.current = { members, cur };
        // Press-and-hold (~350ms, without moving) highlights the
        // component — or pulls it out of its group.
        clearHoldTimer();
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          if (sessionRef.current.one === g && !g.moved) {
            g.held = true;
            // The press became a hold, not a drag: settle the piece
            // back onto its exact start position.
            if (dragRafRef.current != null) {
              cancelAnimationFrame(dragRafRef.current);
              dragRafRef.current = null;
            }
            for (const m of g.members) {
              applyDomTransform(m.id, { x: m.x, y: m.y, rot: m.rot });
            }
            holdToggle(plantId);
          }
        }, 350);
        return;
      }
    }
    // A touch on empty ground does NOT kill component focus at
    // pointerdown: the focus has to survive this press in case a
    // second finger lands and turns it into a twist on the focused
    // component (the twist targets the FOCUS, wherever the fingers
    // are). Clicking off still deselects — the focus clears when
    // this press resolves: a drag crossing the tap threshold marks
    // the deselect pending in the move handler and finishOnePointer
    // applies it on release if the gesture stayed one-pointer (the
    // pan itself is unconditional and runs identically either way),
    // and a tap clears it on release in finishOnePointer.
    s.one = {
      kind: "pan",
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    s.mode = "one";
  };

  /** The component-rotation target supplied by FOCUS alone: while a
      component is focused, ANY two-finger twist rotates it — the
      fingers never need to touch the piece (on a 7.75" paver,
      landing two fingers on the piece itself is nearly impossible,
      which is exactly why the old press-on-the-piece targeting made
      rotation unusable). Returns the focused component's unit —
      itself plus its group mates, positions as saved — or null when
      nothing is focused. */
  const focusedCompSource = (): {
    members: Array<{ id: number; x: number; y: number; rot: number }>;
  } | null => {
    if (selectedId == null) return null;
    const p = placements.find((pl) => pl.id === selectedId);
    if (!p) return null;
    const members = (
      p.groupId != null
        ? placements.filter((pl) => pl.groupId === p.groupId)
        : [p]
    ).map((pl) => ({ id: pl.id, x: pl.x, y: pl.y, rot: pl.rot }));
    return members.length > 0 ? { members } : null;
  };

  /** Starts the two-pointer session from the two tracked points. The
      component-rotation target comes from `compSource`: the members
      of an unmoved press on the FOCUSED component that this second
      finger just interrupted (a one-pointer plant gesture only ever
      starts on the focused component, so the interrupted press IS
      the focus, still resting on the piece), or — for every other
      interrupted press — the FOCUSED component itself, wherever the
      fingers landed (see focusedCompSource). Nothing focused, or a
      paint stroke in flight, means no target: the twist turns the
      view — unless the highlight set is non-empty, which blocks
      the view twist outright (see TwoGesture.blockViewTwist).
      Nothing here can stop the pinch from zooming the view. */
  const beginTwoPointer = (
    compSource: {
      members: Array<{ id: number; x: number; y: number; rot: number }>;
    } | null,
  ) => {
    const s = sessionRef.current;
    const pts = [...s.pointers.values()];
    const a = pts[0];
    const b = pts[1];
    if (!a || !b) return;
    let comp: TwoGesture["comp"] = null;
    if (compSource && compSource.members.length > 0) {
      const members = compSource.members;
      comp = {
        members,
        pivotX: members.reduce((sum, m) => sum + m.x, 0) / members.length,
        pivotY: members.reduce((sum, m) => sum + m.y, 0) / members.length,
        accumDeg: 0,
      };
    }
    s.two = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      startCx: (a.x + b.x) / 2,
      startCy: (a.y + b.y) / 2,
      comp,
      // The highlight set as this gesture begins: while pieces are
      // highlighted, the twist may not rotate the view either (see
      // TwoGesture.blockViewTwist).
      blockViewTwist: highlighted.size > 0,
    };
    s.mode = "two";
  };

  /** Ends the two-pointer session, persisting a finished component /
      group rotation. Called the moment EITHER finger lifts — a
      two-pointer gesture never degrades into a one-pointer one. */
  const finishTwoPointer = () => {
    const s = sessionRef.current;
    const two = s.two;
    s.two = null;
    if (two?.comp) {
      const cr = two.comp;
      if (snap15(cr.accumDeg) !== 0) {
        const items = cr.members
          .map((m) => {
            const t = live[m.id];
            return t ? { id: m.id, x: t.x, y: t.y, rot: t.rot } : null;
          })
          .filter((it) => it != null);
        if (items.length > 0) transformMutation.mutate(items);
      } else {
        setLive({});
      }
    }
  };

  /** Finishes the one-pointer gesture whose pointer just lifted:
      commit a paint stroke, settle + save a component drag exactly
      once, or treat a still press on empty ground as a tap (deselect). */
  const finishOnePointer = (e: PointerEvent) => {
    const s = sessionRef.current;
    const g = s.one;
    s.one = null;
    if (!g) return;
    clearHoldTimer();
    if (s.deselectPending) {
      // The gesture travelled like a click-off drag (see
      // PointerSession.deselectPending): it finished as a
      // one-pointer gesture, so the pending deselect lands now —
      // the same end state as clearing the focus mid-drag, except
      // the focus survived long enough for a second finger to have
      // claimed the twist instead.
      s.deselectPending = false;
      setSelectedId(null);
      setFocusedWireId(null);
    }
    if (g.kind === "paint") {
      commitStroke();
    } else if (g.kind === "press") {
      // A press on an unfocused component that never travelled and
      // never became a hold is a TAP: it focuses the component — the
      // focus persists after the finger lifts, until the user clicks
      // off — and focusing a component ends stamp mode. A press that
      // travelled was a pan (handled in the move handler, focus
      // already dropped there), and a press that became a hold
      // already toggled the highlight / group membership.
      if (
        !g.held &&
        !g.moved &&
        Math.hypot(e.clientX - g.startX, e.clientY - g.startY) <= 6
      ) {
        setStamp(null);
        setFocusedWireId(null);
        setSelectedId(g.plantId);
      }
    } else if (g.kind === "resize") {
      if (g.held) {
        // The press was a hold (highlight / ungroup toggle) — no
        // resize; the bed sits exactly at its start size (the live
        // override was already dropped when the hold fired).
        setLive({});
      } else {
        // The finished geometry is handed to React state in a single
        // render and saved to the server exactly once — the only save
        // of the whole drag. A drag that ends where it started saves
        // nothing.
        const changed =
          g.cur.w !== g.start.w ||
          g.cur.d !== g.start.d ||
          g.cur.x !== g.start.x ||
          g.cur.y !== g.start.y;
        if (changed) {
          setLive({
            [g.plantId]: {
              x: g.cur.x,
              y: g.cur.y,
              rot: g.start.rot,
              w: g.cur.w,
              d: g.cur.d,
            },
          });
          resizeMutation.mutate({
            id: g.plantId,
            x: g.cur.x,
            y: g.cur.y,
            w: g.cur.w,
            d: g.cur.d,
          });
        } else {
          setLive({});
        }
      }
      // Focus is untouched here: the resized bed IS the focused one,
      // and its focus persists after the resize ends.
    } else if (g.kind === "ringResize") {
      if (g.held) {
        // The press was a hold (highlight / ungroup toggle) — no
        // resize; the ring sits exactly at its start size (the live
        // override was already dropped when the hold fired).
        setLive({});
      } else {
        // The finished geometry is handed to React state in a single
        // render and saved to the server exactly once — the only
        // save of the whole drag, through the same mutation a bed
        // resize uses (center + w / d in one PATCH; the ring's
        // diameter is stored in both w and d). A drag that ends
        // where it started saves nothing.
        const changed =
          g.cur.diameter !== g.start.diameter ||
          g.cur.x !== g.start.x ||
          g.cur.y !== g.start.y;
        if (changed) {
          setLive({
            [g.plantId]: {
              x: g.cur.x,
              y: g.cur.y,
              rot: g.start.rot,
              w: g.cur.diameter,
              d: g.cur.diameter,
            },
          });
          resizeMutation.mutate({
            id: g.plantId,
            x: g.cur.x,
            y: g.cur.y,
            w: g.cur.diameter,
            d: g.cur.diameter,
          });
        } else {
          setLive({});
        }
      }
      // Focus is untouched here: the resized ring IS the focused
      // one, and its focus persists after the resize ends.
    } else if (g.kind === "plant") {
      if (dragRafRef.current != null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const d = dragRef.current;
      dragRef.current = null;
      if (g.held) {
        // The press was a hold (highlight / ungroup toggle) — no drag;
        // the piece sits exactly at its start position.
        for (const m of g.members) {
          applyDomTransform(m.id, { x: m.x, y: m.y, rot: m.rot });
        }
      } else if (d) {
        // Soft snap on release: the grabbed member settles onto the
        // nearest half foot and the whole unit shifts with it. The final positions are handed
        // to React state in a single render and saved to the server
        // exactly once — the only save of the whole drag. A drag
        // that settles back where it started saves nothing.
        const anchor =
          g.members.find((m) => m.id === g.plantId) ?? g.members[0];
        const curAnchor = anchor ? d.cur[anchor.id] : undefined;
        if (anchor && curAnchor) {
          const sx = snapHalf(curAnchor.x) - curAnchor.x;
          const sy = snapHalf(curAnchor.y) - curAnchor.y;
          const final: Record<number, Transform> = {};
          let changed = false;
          for (const m of g.members) {
            const c = d.cur[m.id] ?? { x: m.x, y: m.y, rot: m.rot };
            const f = { x: c.x + sx, y: c.y + sy, rot: m.rot };
            final[m.id] = f;
            if (f.x !== m.x || f.y !== m.y) changed = true;
          }
          setLive(final);
          if (changed) {
            const items = g.members.map((m) => {
              const f = final[m.id]!;
              return { id: m.id, x: f.x, y: f.y, rot: f.rot };
            });
            if (items.length === 1) {
              const it = items[0]!;
              moveMutation.mutate({ id: it.id, x: it.x, y: it.y });
            } else if (items.length > 1) {
              transformMutation.mutate(items);
            }
          }
        }
        // Focus is untouched here: the dragged component IS the
        // focused one, and its focus persists after the drag ends.
      }
    } else if (
      !g.moved &&
      Math.hypot(e.clientX - g.startX, e.clientY - g.startY) <= 6
    ) {
      if (wireMode) {
        // Wire mode: the tap sets a wire endpoint (see wireTapAt) —
        // it neither stamps nor deselects.
        wireTapAt(e.clientX, e.clientY);
      } else if (stamp) {
        // Stamp mode: a TAP on empty ground places another copy of
        // the item last placed (same type, same rotation) and stamp
        // mode stays armed for the next tap. Only taps reach here —
        // a drag already panned via the move handler above. A bed
        // stamps at its current size, like everything else.
        placeAt(
          stamp.type,
          e.clientX,
          e.clientY,
          stamp.rot,
          stamp.w ?? null,
          stamp.d ?? null,
        );
      } else {
        // A tap near a wire's curve focuses the wire (and unfocuses
        // any plant); a tap on truly empty ground just deselects —
        // clicking off clears the plant focus and the wire focus.
        const world = screenToWorld(e.clientX, e.clientY);
        let hit: WireRow | null = null;
        let hitD = 0.6;
        if (world) {
          for (const w of wires) {
            const d = wireDistance(w, world[0], world[1]);
            if (d <= hitD) {
              hitD = d;
              hit = w;
            }
          }
        }
        if (hit) {
          setSelectedId(null);
          setFocusedWireId(hit.id);
        } else {
          setSelectedId(null);
          setFocusedWireId(null);
        }
      }
    }
  };

  const handleCanvasDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = containerRef.current;
    if (!el || !viewRef.current) return;
    const s = sessionRef.current;
    // A pointer id that is somehow still tracked means its up/cancel
    // was missed: reset the whole session rather than let a ghost
    // pointer poison this fresh touch.
    if (s.pointers.has(e.pointerId)) teardownSession();
    if (s.pointers.size >= 2) return; // a third finger is ignored entirely
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a tracking aid only; the session map is the truth.
    }
    s.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setGesturing(true);
    if (s.pointers.size === 1 && s.mode === "idle") {
      beginOnePointer(e);
    } else if (s.pointers.size === 2 && s.mode === "one") {
      // Second finger: the one-pointer gesture is abandoned (never
      // converted) and a two-pointer session starts from scratch.
      // The twist target is the FOCUSED component, wherever the
      // fingers are: a press resting on the focused component that
      // is still just a press — not yet moved into a drag, not yet
      // fired as a hold — supplies its own members (a plant gesture
      // only ever starts on the focused component); every other
      // interrupted press (a pan on empty ground, a press on an
      // unfocused component) falls back to the focus itself via
      // focusedCompSource, so the twist rotates the focused piece
      // even with both fingers on empty yard far from it. A
      // component DRAG interrupted by the second finger falls back
      // to the focus too: abandonOnePointer reverts the piece to
      // its exact start position (it stays put — no jump), and the
      // twist rotates the focused piece from there — while a
      // component is active, the twist never turns the view
      // (Jonathan's rule, 2026-11-28). A paint stroke yields no
      // target (painting already dropped the focus when the stroke
      // began). Focus itself persists through
      // the two-pointer gesture — it never needs clearing, because
      // the pinch zooms the view regardless.
      const g = s.one;
      const compSource =
        g && g.kind === "plant" && !g.moved && !g.held
          ? { members: g.members }
          : g && g.kind === "paint"
            ? null
            : focusedCompSource();
      abandonOnePointer();
      beginTwoPointer(compSource);
    } else if (s.pointers.size === 2 && s.mode === "inert") {
      // A fresh second finger joining the leftover of a finished
      // two-pointer gesture: a brand-new two-pointer session,
      // baselined from exactly these two points. The leftover finger
      // began its life in an earlier gesture, so it supplies no
      // press of its own — but the FOCUS still targets the twist,
      // exactly as for any other two-finger gesture: a focused
      // component rotates, otherwise the twist turns the view.
      beginTwoPointer(focusedCompSource());
    }
  };

  /** The two-pointer move handler — the ONLY place in the Top view
      where any rotation can change. It runs solely while exactly two
      pointers are tracked in the session map. */
  const moveTwoPointer = () => {
    const s = sessionRef.current;
    const two = s.two;
    if (!two) return;
    const pts = [...s.pointers.values()];
    const a = pts[0];
    const b = pts[1];
    if (!a || !b) return;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    let dAngle = ((angle - two.angle) * 180) / Math.PI;
    dAngle = ((dAngle + 540) % 360) - 180;
    const cr = two.comp;
    // PINCH ZOOM IS UNCONDITIONAL: the pinch ALWAYS zooms the view,
    // whether or not a component is targeted. This block runs first
    // and runs in every state; there is no branch that consumes the
    // gesture without it.
    //
    // PAN IS ONLY EVER ONE FINGER (Jonathan's hard rule, 2026-11-28,
    // the one deliberate deviation from the Space build): the zoom
    // and the twist anchor to the gesture's START midpoint
    // (two.startCx / startCy), and the fingers' current midpoint is
    // never read in this block — a pure two-finger slide (no pinch,
    // no twist) changes the view by exactly nothing. There is
    // deliberately no midpoint-gluing step: that translation was a
    // two-finger pan.
    const v = viewRef.current;
    const el = containerRef.current;
    if (v && el && two.dist > 0) {
      const rect = el.getBoundingClientRect();
      const anchorX = two.startCx - rect.left;
      const anchorY = two.startCy - rect.top;
      // Zoom gain (Jonathan, 2026-11-28): the pinch ratio is squared,
      // so one pinch travels twice as far through the zoom range —
      // at 1:1 it took forever to reach a useful zoom. The anchor is
      // unchanged (the gesture's start midpoint).
      let next = zoomAt(v, anchorX, anchorY, Math.pow(dist / two.dist, 2));
      // The twist turns the VIEW — unless a component is targeted
      // (cr set: the focused component, wherever the fingers are),
      // in which case the twist is spent on the component below and
      // the view's rotation is left alone — or the highlight set
      // was non-empty as the gesture began (blockViewTwist: while
      // pieces are highlighted, the screen does not rotate either).
      // The pinch above applied either way.
      if (!cr && !two.blockViewTwist && dAngle !== 0) {
        next = rotateAt(next, anchorX, anchorY, dAngle);
      }
      setView(clampView(next, size.w, size.h));
    }
    if (cr) {
      // A component is targeted (the focused one): the twist rotates
      // the component (or its group) around the unit's center,
      // snapped to 15°. Only the twist is spent here — the pinch
      // already zoomed the view above.
      cr.accumDeg += dAngle;
      const total = snap15(cr.accumDeg);
      const rad = (total * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const next: Record<number, Transform> = {};
      for (const m of cr.members) {
        const dx = m.x - cr.pivotX;
        const dy = m.y - cr.pivotY;
        next[m.id] = {
          x: cr.pivotX + dx * cos + dy * sin,
          y: cr.pivotY - dx * sin + dy * cos,
          rot: snap15(m.rot + total),
        };
      }
      setLive(next);
    }
    two.dist = dist;
    two.angle = angle;
    two.cx = cx;
    two.cy = cy;
  };

  /** The one-pointer move handler — translation only. It dispatches to
      pan / paint / press-on-unfocused-component (which pans) /
      focused-component drag, none of which can reach a rotation
      value: pan goes through translateViewBy (tx/ty only), painting
      writes terrain tiles, and a component drag rewrites x/y with each
      member's rot carried through unchanged from drag start. */
  const moveOnePointer = (e: PointerEvent, prevX: number, prevY: number) => {
    const s = sessionRef.current;
    const g = s.one;
    if (!g || g.id !== e.pointerId) return;
    if (g.kind === "paint") {
      const world = screenToWorld(e.clientX, e.clientY);
      if (world) {
        paintSegment(g.lastWX, g.lastWY, world[0], world[1]);
        g.lastWX = world[0];
        g.lastWY = world[1];
      }
      return;
    }
    if (g.kind === "pan") {
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      if (dx !== 0 || dy !== 0) {
        // Only a real drag counts as moved: finger jitter of a few px
        // during a tap must not turn the tap into a pan (which would
        // swallow the tap-off deselect on release).
        if (
          !g.moved &&
          Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6
        ) {
          g.moved = true;
          // The press has become a genuine drag on empty ground:
          // that is clicking off, so any component focus ends — but
          // only when this gesture finishes as a one-pointer gesture
          // (finishOnePointer applies it). Until then the deselect
          // is pending: if a second finger lands first, the focus
          // must still be live for the twist to target the piece,
          // not the view.
          s.deselectPending = true;
        }
        translateViewBy(dx, dy);
      }
      return;
    }
    if (g.kind === "press") {
      // A press on an UNFOCUSED component: once the finger travels it
      // pans exactly like a press on empty ground — the component
      // itself never moves and never gains focus from a drag, and
      // panning away drops whatever focus was set (clicking off).
      // Sub-threshold jitter changes nothing; the tap-vs-pan call is
      // made on release.
      if (g.held) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      if (
        !g.moved &&
        Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6
      ) {
        g.moved = true;
        clearHoldTimer();
        // Clicking off, exactly like the empty-ground drag: the
        // deselect is pending until the gesture finishes as a
        // one-pointer gesture — never applied mid-gesture, so a
        // second finger can still claim the twist for the focus.
        s.deselectPending = true;
      }
      if (dx !== 0 || dy !== 0) translateViewBy(dx, dy);
      return;
    }
    if (g.kind === "resize") {
      // A bed edge drag: translation of the dragged edge only — the
      // bed's rotation is never reachable from here. A held press
      // (highlight toggle) ignores moves, exactly like a held drag.
      if (g.held) return;
      // Real finger travel cancels the pending press-and-hold.
      if (
        !g.moved &&
        Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6
      ) {
        g.moved = true;
        clearHoldTimer();
      }
      const world = screenToWorld(e.clientX, e.clientY);
      if (!world) return;
      // The geometry is recomputed from the drag START plus the
      // pointer, snapped to whole feet with the opposite edge
      // anchored. A result whose corners would leave the parcel is
      // refused: the drag stops at the last valid size instead of
      // following the pointer out of the lot.
      const next = bedResizeGeometry(g.start, g.edge, world[0], world[1]);
      if (bedCornersInLot(g.start.rot, next)) g.cur = next;
      setLive({
        [g.plantId]: {
          x: g.cur.x,
          y: g.cur.y,
          rot: g.start.rot,
          w: g.cur.w,
          d: g.cur.d,
        },
      });
      return;
    }
    if (g.kind === "ringResize") {
      // A ring edge drag: the dragged circumference point follows
      // the pointer along the grab ray — no rotation is reachable
      // from here. A held press (highlight toggle) ignores moves,
      // exactly like a held drag.
      if (g.held) return;
      // Real finger travel cancels the pending press-and-hold.
      if (
        !g.moved &&
        Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6
      ) {
        g.moved = true;
        clearHoldTimer();
      }
      const world = screenToWorld(e.clientX, e.clientY);
      if (!world) return;
      // The geometry is recomputed from the drag START plus the
      // pointer, snapped to whole bricks with the opposite
      // circumference point anchored. A result whose ring would
      // leave the parcel is refused: the drag stops at the last
      // valid size instead of following the pointer out of the lot.
      const next = ringResizeGeometry(
        g.start,
        g.dirX,
        g.dirY,
        world[0],
        world[1],
      );
      if (ringInLot(next)) g.cur = next;
      setLive({
        [g.plantId]: {
          x: g.cur.x,
          y: g.cur.y,
          rot: g.start.rot,
          w: g.cur.diameter,
          d: g.cur.diameter,
        },
      });
      return;
    }
    // Component drag (the FOCUSED component only).
    if (g.held) return;
    // Real finger travel cancels the pending press-and-hold. The drag
    // itself has NO threshold: the piece starts following on the very
    // first move, so there is no sticky delay before it responds.
    if (
      !g.moved &&
      Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6
    ) {
      g.moved = true;
      clearHoldTimer();
    }
    const world = screenToWorld(e.clientX, e.clientY);
    const d = dragRef.current;
    if (world && d) {
      const anchor =
        g.members.find((m) => m.id === g.plantId) ?? g.members[0];
      if (!anchor) return;
      // NO snap while dragging: the grabbed member tracks the finger
      // 1:1 at the exact grab offset and the whole unit (group) shifts
      // by the same delta. The half-foot snap lands once, on release,
      // so the piece never fights the finger. Positions go straight to
      // the DOM via rAF — no React state, no server call, no plan
      // re-render per move.
      const tx = Math.min(WORLD_W, Math.max(0, world[0] - g.grabDX));
      const ty = Math.min(WORLD_H, Math.max(0, world[1] - g.grabDY));
      const ddx = tx - anchor.x;
      const ddy = ty - anchor.y;
      for (const m of g.members) {
        d.cur[m.id] = { x: m.x + ddx, y: m.y + ddy, rot: m.rot };
      }
      scheduleDragDom();
    }
  };

  const handleCanvasMove = (e: PointerEvent) => {
    const s = sessionRef.current;
    const pt = s.pointers.get(e.pointerId);
    if (!pt) return; // a pointer we never tracked (or already forgot)
    const prevX = pt.x;
    const prevY = pt.y;
    pt.x = e.clientX;
    pt.y = e.clientY;
    if (s.mode === "two" && s.pointers.size === 2) {
      moveTwoPointer();
    } else if (s.mode === "one") {
      moveOnePointer(e, prevX, prevY);
    }
    // "inert": the leftover finger of a finished two-pointer gesture —
    // its position stays tracked (so a fresh second finger baselines
    // cleanly) and its moves otherwise do nothing at all.
  };

  const handleCanvasUp = (e: PointerEvent) => {
    const s = sessionRef.current;
    if (!s.pointers.has(e.pointerId)) return;
    s.pointers.delete(e.pointerId);
    if (s.mode === "one" && s.one && s.one.id === e.pointerId) {
      finishOnePointer(e);
      s.mode = "idle";
    } else if (s.mode === "two") {
      // Either finger lifting ends the two-pointer gesture on the
      // spot; the finger still down becomes inert until it lifts too.
      finishTwoPointer();
      s.mode = s.pointers.size > 0 ? "inert" : "idle";
    } else if (s.mode === "inert" && s.pointers.size === 0) {
      s.mode = "idle";
    }
    if (s.pointers.size === 0) {
      // FULL CLEAR of gesture state: no pointer entry, no gesture,
      // and no pinch baseline survives into the next touch. Component
      // FOCUS is not gesture state — it persists across touches until
      // the user clicks off (a tap or a drag on empty ground, or a
      // pan that started on an unfocused component) or focuses
      // another component.
      s.one = null;
      s.two = null;
      s.mode = "idle";
      s.deselectPending = false;
      clearHoldTimer();
      setGesturing(false);
    }
  };

  const handleCanvasCancel = () => {
    // The browser interrupted a touch (it took the gesture over, a
    // system gesture intervened, …): tear the whole session down and
    // clear every tracked pointer, so nothing stale can leak into
    // whatever touch comes next.
    teardownSession();
  };

  // Publish the latest handlers for the native listeners below: the
  // handlers close over this render's placements / selection / brush /
  // live state, so the listeners always dispatch to a fresh closure.
  const canvasHandlersRef = useRef<{
    down: (e: PointerEvent) => void;
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
    cancel: (e: PointerEvent) => void;
  }>({
    down: handleCanvasDown,
    move: handleCanvasMove,
    up: handleCanvasUp,
    cancel: handleCanvasCancel,
  });
  canvasHandlersRef.current = {
    down: handleCanvasDown,
    move: handleCanvasMove,
    up: handleCanvasUp,
    cancel: handleCanvasCancel,
  };

  // Attach the canvas pointer listeners natively. Re-attached whenever
  // the Top canvas remounts (viewMode flips).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const down = (e: PointerEvent) => canvasHandlersRef.current.down(e);
    const move = (e: PointerEvent) => canvasHandlersRef.current.move(e);
    const up = (e: PointerEvent) => canvasHandlersRef.current.up(e);
    const cancel = (e: PointerEvent) => canvasHandlersRef.current.cancel(e);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
    };
  }, [viewMode]);
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const v = viewRef.current;
    const el = containerRef.current;
    if (!v || !el) return;
    const rect = el.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView(
      clampView(
        zoomAt(v, e.clientX - rect.left, e.clientY - rect.top, factor),
        size.w,
        size.h,
      ),
    );
  };

  // --- view controls ---------------------------------------------------------
  const resetView = () => {
    if (size.w > 0) setView(fitView(size.w, size.h, viewRef.current?.rot ?? 0));
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  // --- plants drawer -------------------------------------------------------
  // Drawer width is 25% of the screen width, per Jonathan's spec, with a
  // single column of tiles inside it. There is NO "Plants" button: the
  // drawer opens from a slim pull handle on the left edge of the screen
  // (tap it, or pull/swipe right from it and the drawer follows the
  // finger — releasing past ~30% of the drawer width leaves it open, a
  // shorter pull rolls it back closed). It closes from the × button, a
  // tap on the yard backdrop, or a left swipe that starts on the
  // drawer's header frame or on the backdrop. The open/close gesture
  // handling lives ONLY on the handle, the header frame, and the
  // backdrop — never on or over the tile list — and the list itself is
  // exactly as built before: a plain bounded native scroll container.
  const drawerW = Math.round(size.w * 0.25) || 100;

  // --- tile drag ------------------------------------------------------------
  // Scroll-vs-drag is decided by the BROWSER first and by one tiny
  // window-level watcher second:
  //
  // - Tiles and the list carry touch-action: pan-y. A vertical swipe
  //   starting anywhere on the drawer — tile, gap, or background — is
  //   native list scrolling, owned entirely by the browser. No handler
  //   in this file calls preventDefault on a drawer touch, takes
  //   pointer capture over the drawer, or otherwise touches a vertical
  //   gesture; the browser ends such a touch with pointercancel and
  //   the watcher below simply forgets it.
  // - A pointerdown on a tile only RECORDS the touch (type, start
  //   point) in tileDragRef. Window pointermove events then decide,
  //   once, within the first few px: if sideways travel clearly beats
  //   vertical travel the touch becomes a component drag (ghost under
  //   the finger, tracked on window so it keeps tracking over the
  //   yard); if vertical travel wins, the touch is marked "scroll"
  //   and can NEVER become a drag afterwards, and vice versa.
  // - Release (window pointerup) of a dragging touch over the yard
  //   drops the component via placeAt (half-foot snap, saved once,
  //   drawer closes). Release over the drawer or outside the lot, a
  //   pointercancel, and a plain tap all place nothing. Tiles have no
  //   click handler and there is no arm/select state anywhere — drag
  //   out is the only placement path.
  const tileDragRef = useRef<{
    type: string;
    pointerId: number;
    startX: number;
    startY: number;
    mode: "pending" | "dragging" | "scroll";
  } | null>(null);
  // The window watcher is registered once; it reads the latest placeAt
  // and drawer width through refs so it never needs re-registering.
  const placeAtRef = useRef(placeAt);
  placeAtRef.current = placeAt;
  const drawerWRef = useRef(drawerW);
  drawerWRef.current = drawerW;

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const t = tileDragRef.current;
      if (!t || t.pointerId !== ev.pointerId) return;
      if (t.mode === "pending") {
        const dx = ev.clientX - t.startX;
        const dy = ev.clientY - t.startY;
        if (Math.abs(dx) >= 6 && Math.abs(dx) > Math.abs(dy)) {
          t.mode = "dragging";
          setGhost({ type: t.type, x: ev.clientX, y: ev.clientY });
        } else if (Math.abs(dy) >= 6 && Math.abs(dy) >= Math.abs(dx)) {
          // Vertical won: this touch is the browser's scroll. It can
          // never become a drag now.
          t.mode = "scroll";
        }
        return;
      }
      if (t.mode !== "dragging") return;
      // Ghost follows the finger via a direct style write — no React
      // re-render of the plan per move.
      const gel = ghostElRef.current;
      if (gel) {
        gel.style.left = `${ev.clientX}px`;
        gel.style.top = `${ev.clientY}px`;
      } else {
        // Ghost node not mounted yet (a move in the same frame as the
        // drag start): fall back to state so the ghost still tracks.
        setGhost({ type: t.type, x: ev.clientX, y: ev.clientY });
      }
    };
    const onUp = (ev: PointerEvent) => {
      const t = tileDragRef.current;
      if (!t || t.pointerId !== ev.pointerId) return;
      tileDragRef.current = null;
      setGhost(null);
      if (
        t.mode === "dragging" &&
        ev.clientX > drawerWRef.current &&
        placeAtRef.current(t.type, ev.clientX, ev.clientY)
      ) {
        setDrawerOpen(false);
        // Dragging a component out of the drawer exits wire mode,
        // and arming stamp mode clears it too (the two are mutually
        // exclusive).
        setWireMode(false);
        setWirePending(null);
        // Placement ends clean (nothing selected) and stamp mode arms
        // with the item just placed: subsequent taps on the yard stamp
        // copies of it. Dragging a different item out later switches
        // the stamp to that item.
        setStamp({ type: t.type, rot: 0 });
      }
    };
    const onCancel = (ev: PointerEvent) => {
      const t = tileDragRef.current;
      if (!t || t.pointerId !== ev.pointerId) return;
      // The browser took the touch (native scroll) or the gesture was
      // interrupted: forget it, place nothing.
      tileDragRef.current = null;
      setGhost(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, []);

  const onTilePointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    type: string,
  ) => {
    if (tileDragRef.current) return; // one touch tracked at a time
    // Record ONLY: no capture, no preventDefault. The browser stays
    // free to take this touch for scrolling (touch-action: pan-y);
    // the window watcher decides scroll-vs-drag on the first moves.
    tileDragRef.current = {
      type,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode: "pending",
    };
  };

  // --- drawer open/close gestures ------------------------------------------
  // Started ONLY by a pointerdown on the edge pull handle (opening), the
  // drawer's header frame, or the yard backdrop (closing) — the three
  // recorders below are the only places a drawer gesture can begin, and
  // none of them is on or over the tile list. A single window watcher
  // then tracks that one pointer: the drawer follows the finger via
  // drawerDrag (its translateX), and on release it settles open or
  // closed at the ~30%-of-drawer-width threshold. Touches that start on
  // the tile list never reach these recorders, so the watcher can never
  // intercept a list scroll or a tile drag-out.
  const drawerGestureRef = useRef<{
    pointerId: number;
    startX: number;
    origin: "handle" | "frame" | "backdrop";
    moved: boolean;
  } | null>(null);
  const backdropClickSuppressRef = useRef(false);
  const handleClickSuppressRef = useRef(false);
  const exitBrushRef = useRef(exitBrush);
  exitBrushRef.current = exitBrush;

  const startDrawerGesture = (
    origin: "handle" | "frame" | "backdrop",
    pointerId: number,
    clientX: number,
  ) => {
    if (drawerGestureRef.current) return;
    // A new gesture on the handle/backdrop supersedes any click
    // suppression left over from a previous settle: a settle that
    // opens or closes the drawer unmounts the element before its
    // follow-up click can clear the flag, so without this reset the
    // NEXT genuine tap would be swallowed by the stale flag.
    if (origin === "handle") handleClickSuppressRef.current = false;
    if (origin === "backdrop") backdropClickSuppressRef.current = false;
    drawerGestureRef.current = { pointerId, startX: clientX, origin, moved: false };
    setDrawerDrag(
      origin === "handle" ? -drawerWRef.current : 0,
    );
  };

  const onHandlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    startDrawerGesture("handle", e.pointerId, e.clientX);
  };
  const onDrawerFramePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    startDrawerGesture("frame", e.pointerId, e.clientX);
  };
  const onBackdropPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    startDrawerGesture("backdrop", e.pointerId, e.clientX);
  };

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const g = drawerGestureRef.current;
      if (!g || g.pointerId !== ev.pointerId) return;
      const w = drawerWRef.current;
      const dx = ev.clientX - g.startX;
      if (Math.abs(dx) > 6) g.moved = true;
      if (g.origin === "handle") {
        // Pulling right from the left edge: the drawer slides out
        // following the finger.
        setDrawerDrag(Math.min(0, Math.max(-w, -w + dx)));
      } else {
        // Swiping left on the frame/backdrop: the open drawer follows
        // the finger back toward the edge.
        setDrawerDrag(Math.min(0, Math.max(-w, dx)));
      }
    };
    const finish = (ev: PointerEvent, cancelled: boolean) => {
      const g = drawerGestureRef.current;
      if (!g || g.pointerId !== ev.pointerId) return;
      drawerGestureRef.current = null;
      const w = drawerWRef.current;
      const dx = ev.clientX - g.startX;
      setDrawerDrag(null);
      if (cancelled) return;
      if (g.origin === "handle") {
        // Only a real pull settles here: past ~30% of the drawer width
        // it stays open, a shorter pull rolls back closed — and the
        // pull suppresses the button's follow-up click so the click
        // can't undo the settle. A plain tap (no pull) is left entirely
        // to the button's own click, which opens the drawer.
        if (g.moved) {
          handleClickSuppressRef.current = true;
          if (dx > w * 0.3) {
            exitBrushRef.current();
            setDrawerOpen(true);
          } else {
            setDrawerOpen(false);
          }
        }
      } else if (g.origin === "frame") {
        // A tap on the frame does nothing (the × button handles its
        // own click); only a real left swipe past the threshold closes.
        if (g.moved && dx < -w * 0.3) setDrawerOpen(false);
      } else {
        // Backdrop: a left swipe past the threshold closes and a
        // shorter drag rolls back open (any drag suppresses the
        // follow-up click so it can't close a drawer that just rolled
        // back); a plain tap is left to the backdrop's own click,
        // which closes.
        if (g.moved) {
          backdropClickSuppressRef.current = true;
          if (dx < -w * 0.3) setDrawerOpen(false);
        }
      }
    };
    const onUp = (ev: PointerEvent) => finish(ev, false);
    const onCancel = (ev: PointerEvent) => finish(ev, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, []);

  // --- render ---------------------------------------------------------------------
  const btnCls =
    "flex items-center justify-center rounded-[5px] border border-[#404040] bg-[#262626] text-[#ece5d3] hover:bg-[#333333] active:bg-[#3d3d3d]";

  // Bottom-anchored panels must stay clear of the Android system
  // navigation row: safe-area inset plus a clear 56px margin above the
  // screen's bottom edge.
  const bottomPanelStyle = {
    bottom: "calc(env(safe-area-inset-bottom, 0px) + 56px)",
  } as const;

  // Drawer tile: the one button every category renders — icon only,
  // no name. pan-y lets the browser own vertical scrolling from the
  // tile itself; horizontal moves stay with the window watcher and
  // become a component drag (decided in the first few pixels).
  const renderDrawerTile = (def: PlantDef) => (
    <button
      key={def.type}
      type="button"
      aria-label={`Drag to place ${def.type}`}
      className={
        def.art
          ? "flex w-full items-center justify-center"
          : "flex w-full items-center justify-center px-1 py-2"
      }
      style={{
        background: "#595959",
        border: "1px solid #bfbfbf",
        borderRadius: 5,
        boxShadow: "3px 3px 0 0 #262626",
        touchAction: "pan-y",
        // Incomplete plants (no 3D model of their own) stay in
        // the list but grayed out (Jonathan, 2026-12-03).
        ...(def.incomplete
          ? { opacity: 0.42, filter: "grayscale(1)" }
          : {}),
      }}
      onPointerDown={(e) => onTilePointerDown(e, def.type)}
    >
      {def.art ? (
        // Shokudex illustration fills the tile. pointerEvents none +
        // draggable false keep the tile's own pointer handling (the
        // drag-out watcher) exactly as it is for glyph tiles.
        <img
          src={def.art}
          alt=""
          draggable={false}
          style={{
            width: "100%",
            height: 46,
            objectFit: "cover",
            display: "block",
            borderRadius: 4,
            pointerEvents: "none",
          }}
        />
      ) : def.label ? (
        // Variety tiles (fruit trees + roses, 2026-12-01): the
        // icon with its variety word under it, so the tile says
        // WHICH variety it places — "Bartlett", "Fuyu", "Eden".
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            pointerEvents: "none",
          }}
        >
          <PlantIcon
            icon={def.icon}
            size={26}
            color="#f2ecd9"
            strokeWidth={1.5}
            bloom={def.bloom}
            bloom2={def.bloom2}
          />
          <span
            style={{
              marginTop: 2,
              fontSize: 9,
              lineHeight: 1.1,
              color: "#f2ecd9",
              textAlign: "center",
              whiteSpace: "nowrap",
            }}
          >
            {def.label}
          </span>
        </span>
      ) : (
        <PlantIcon
          icon={def.icon}
          size={30}
          color="#f2ecd9"
          strokeWidth={1.5}
          bloom={def.bloom}
          bloom2={def.bloom2}
        />
      )}
    </button>
  );

  // The Light Wire tile (Hardscape category): the same tile chrome
  // as a component tile, but it is a TOOL — a plain tap toggles wire
  // mode, and it never takes part in the drag-out watcher (no
  // onTilePointerDown). Its icon is the wire itself: a sagging line
  // with warm bulbs along it. The active state fills the tile so
  // the mode reads at a glance.
  const renderWireTile = () => (
    <button
      key="Light Wire"
      type="button"
      aria-label="String light wire tool"
      aria-pressed={wireMode}
      className="flex w-full items-center justify-center px-1 py-2"
      style={{
        background: wireMode ? "#7a6430" : "#595959",
        border: wireMode ? "1px solid #ffd98a" : "1px solid #bfbfbf",
        borderRadius: 5,
        boxShadow: "3px 3px 0 0 #262626",
        touchAction: "pan-y",
      }}
      onClick={onWireTilePress}
    >
      <svg
        width="30"
        height="30"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#f2ecd9"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M3 5 Q12 11.5 21 5" />
        <path d="M7.5 6.9 V8" />
        <path d="M12 8.2 V9.3" />
        <path d="M16.5 6.9 V8" />
        <circle cx="7.5" cy="9.2" r="1.2" fill="#ffca7a" stroke="none" />
        <circle cx="12" cy="10.5" r="1.2" fill="#ffca7a" stroke="none" />
        <circle cx="16.5" cy="9.2" r="1.2" fill="#ffca7a" stroke="none" />
      </svg>
    </button>
  );

  // Sub-header for the Roses accordion (type rows, then color rows):
  // a smaller, indented version of the category header — the same
  // plain tap toggle, chevron rotating open, no pointer handling of
  // its own beyond the click.
  const renderSubHeader = (
    label: string,
    open: boolean,
    onToggle: () => void,
    depth: 1 | 2,
  ) => (
    <button
      type="button"
      aria-expanded={open}
      className="flex w-full items-center justify-between py-1 pr-1"
      style={{ touchAction: "pan-y", paddingLeft: depth === 1 ? 12 : 22 }}
      onClick={onToggle}
    >
      <span
        className={
          depth === 1
            ? "text-[10px] font-medium tracking-wide text-[#c9c2ae]"
            : "text-[10px] tracking-wide text-[#a49d89]"
        }
      >
        {label}
      </span>
      <svg
        width="7"
        height="10"
        viewBox="0 0 10 16"
        fill="none"
        stroke="#a8a294"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{
          transform: open ? "rotate(90deg)" : undefined,
          transition: "transform 120ms ease-out",
        }}
      >
        <path d="M2 2 L8 8 L2 14" />
      </svg>
    </button>
  );

  // Roses category body: Roses > type > color — type headers open one
  // at a time, color headers one at a time within the open type, and
  // the open color shows its name-sorted tiles (ROSE_GROUPS, derived
  // in plants.tsx from the roses' type/color metadata).
  const renderRoseGroups = () => (
    <>
      {ROSE_GROUPS.map((tg) => {
        const typeOpen = openRoseType === tg.type;
        return (
          <div key={tg.type} className="flex flex-col gap-2">
            {renderSubHeader(tg.type, typeOpen, () => {
              setOpenRoseType(typeOpen ? null : tg.type);
              setOpenRoseColor(null);
            }, 1)}
            {typeOpen &&
              tg.colors.map((cg) => {
                const colorOpen = openRoseColor === cg.color;
                return (
                  <div key={cg.color} className="flex flex-col gap-2">
                    {renderSubHeader(
                      cg.color,
                      colorOpen,
                      () =>
                        setOpenRoseColor(colorOpen ? null : cg.color),
                      2,
                    )}
                    {colorOpen && cg.defs.map(renderDrawerTile)}
                  </div>
                );
              })}
          </div>
        );
      })}
    </>
  );

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-[#0d0d0d] text-[#f0ead8] select-none"
      style={{ overscrollBehavior: "none" }}
    >
      {/* Canvas: the Top view (all editing) or the look-only 3D view */}
      {viewMode === "3d" ? (
        <Yard3D
          placements={placements}
          terrain={stateQuery.data?.terrain ?? []}
          wires={wires}
          bg={effectiveBg}
          sunAzimuth={sunPos.azimuth}
          sunAltitude={sunPos.altitude}
          onNorthScreenAngle={onNorthScreenAngle}
        />
      ) : (
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{
          touchAction: "none",
          cursor: brushTerrain || wireMode ? "crosshair" : "grab",
        }}
        onWheel={onWheel}
      >
        {view && size.w > 0 && (
          <svg
            width={size.w}
            height={size.h}
            className="block"
            aria-label="Yard plan"
          >
            <defs>
              {/* Terrain fills: each pattern cell is exactly one 1 ft
                  tile, filled with that terrain's watercolor ground
                  painting (TERRAIN_TEX) over its flat base color. */}
              <pattern
                id="dirtTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#6b4a2f" />
                <image
                  href={TERRAIN_TEX["Dirt"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="zoysiaTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#3e7a2e" />
                <image
                  href={TERRAIN_TEX["Zoysia"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="bermudaTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#6f9c3a" />
                <image
                  href={TERRAIN_TEX["Bermuda"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="cloverTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#2e6b2a" />
                <image
                  href={TERRAIN_TEX["Clover"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="sandTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#d9c08d" />
                <image
                  href={TERRAIN_TEX["Sand"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="gravelTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#8a8a86" />
                <image
                  href={TERRAIN_TEX["Gravel"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="pineBarkTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#452a18" />
                <image
                  href={TERRAIN_TEX["Pine Bark"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="blackMulchTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#201913" />
                <image
                  href={TERRAIN_TEX["Black Mulch"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="brownMulchTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#6e4a2a" />
                <image
                  href={TERRAIN_TEX["Brown Mulch"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <pattern
                id="soilTex"
                width="1"
                height="1"
                patternUnits="userSpaceOnUse"
              >
                <rect width="1" height="1" fill="#3a2312" />
                <image
                  href={TERRAIN_TEX["Soil"]}
                  width="1"
                  height="1"
                  preserveAspectRatio="none"
                />
              </pattern>
              <clipPath id="lotClip">
                <polygon points={LOT_POINTS} />
              </clipPath>
            </defs>

            {/* Surround outside the lot */}
            <rect width={size.w} height={size.h} fill="#171008" />

            <g transform={`translate(${view.tx} ${view.ty}) scale(${view.scale})`}>
              <g transform={`rotate(${view.rot} ${CX} ${CY})`}>
                {/* Lot fill: dirt texture everywhere; in Photo mode the
                    aerial is drawn over it, clipped to the lot, so the
                    part of the parcel beyond the photo's coverage (toward
                    the street) still shows dirt. */}
                <polygon points={LOT_POINTS} fill="url(#dirtTex)" />
                {effectiveBg === "photo" && (
                  <g clipPath="url(#lotClip)">
                    <image
                      href={aerialUrl}
                      x={0}
                      y={0}
                      width={PHOTO.w}
                      height={PHOTO.h}
                      transform={`translate(${PHOTO.tx} ${PHOTO.ty}) rotate(${PHOTO.rot}) scale(${PHOTO.scale})`}
                    />
                  </g>
                )}

                {/* Painted terrain tiles: in Dirt mode they replace the
                    dirt texture outright; in Photo mode they overlay the
                    aerial translucently so the plan reads against the
                    real yard. */}
                <g clipPath="url(#lotClip)">
                  {terrainPaths.map(([terrain, d]) => (
                    <path
                      key={terrain}
                      d={d}
                      fill={`url(#${terrainByKey(terrain).pattern})`}
                      opacity={effectiveBg === "photo" ? 0.55 : 1}
                      stroke="none"
                    />
                  ))}
                </g>

                {/* 1-foot grid, clipped to the lot */}
                <g clipPath="url(#lotClip)">
                  <path
                    d={GRID_MINOR}
                    stroke="#e8dcc0"
                    strokeWidth={0.07}
                    opacity={effectiveBg === "photo" ? 0.5 : 0.38}
                    fill="none"
                  />
                  <path
                    d={GRID_MAJOR}
                    stroke="#e8dcc0"
                    strokeWidth={0.15}
                    opacity={effectiveBg === "photo" ? 0.65 : 0.52}
                    fill="none"
                  />
                </g>

                {/* Fence line */}
                <polygon
                  points={LOT_POINTS}
                  fill="none"
                  stroke="#241708"
                  strokeWidth={0.85}
                />
                <polygon
                  points={LOT_POINTS}
                  fill="none"
                  stroke="#f2e8cf"
                  strokeWidth={0.34}
                />

                {/* Lot edge measurements (Jonathan's numbers) */}
                <g
                  fill="#f4efdd"
                  stroke="#1c1206"
                  strokeWidth={0.5}
                  paintOrder="stroke"
                  fontSize={3.4}
                  fontFamily="ui-monospace, monospace"
                >
                  <text x={78} y={WORLD_H - 4} textAnchor="middle">
                    156′
                  </text>
                  <text x={150.5} y={WORLD_H - 26.75 + 1.2} textAnchor="middle">
                    53.51′
                  </text>
                  <text
                    x={87.5}
                    y={WORLD_H - 94.25 + 1.2}
                    textAnchor="middle"
                    transform={`rotate(30.7 87.5 ${WORLD_H - 94.25})`}
                  >
                    159′ to street
                  </text>
                </g>

                {/* Ruler labels every 10 feet */}
                <g fill="#e8dcc0" opacity={0.85} fontSize={3.4} fontFamily="ui-monospace, monospace">
                  {RULER_BOTTOM.map((x) => (
                    <text key={`b${x}`} x={x} y={WORLD_H + 5} textAnchor="middle">
                      {x}′
                    </text>
                  ))}
                  {RULER_RIGHT.map((y) => (
                    <text key={`r${y}`} x={WORLD_W + 2.5} y={WORLD_H - y + 1.2} textAnchor="start">
                      {y}′
                    </text>
                  ))}
                </g>

                {/* Placed components: no text labels on the plan — the
                    icon/fill alone identifies each piece. */}
                {renderOrder.map((p) => {
                  const def = plantByType(p.plantType);
                  const t = liveOf(p);
                  const isSel = p.id === selectedId;
                  const isHl = highlighted.has(p.id);
                  // Group mates of the FOCUSED component get the same
                  // emphasis as the focused piece itself.
                  const touchedGroupId =
                    selectedId != null
                      ? (placements.find((pl) => pl.id === selectedId)
                          ?.groupId ?? null)
                      : null;
                  const inSelGroup =
                    touchedGroupId != null && p.groupId === touchedGroupId;
                  const ring = isSel ? "#ffd98a" : (def.ring ?? "#d7ecc0");
                  const fill = def.fill ?? "rgba(43, 92, 40, 0.58)";
                  if (def.bed) {
                    // The Raised Bed, at its CURRENT size: the live
                    // resize override while an edge drag is in flight,
                    // else the placement's stored w / d, else the
                    // def's 1×1 starter tile.
                    const bw = t.w ?? p.w ?? def.w ?? 1;
                    const bd = t.d ?? p.d ?? def.h ?? 1;
                    return (
                      <g
                        key={p.id}
                        ref={(el) => {
                          if (el) plantElsRef.current.set(p.id, el);
                          else plantElsRef.current.delete(p.id);
                        }}
                        data-plant-id={p.id}
                        transform={`translate(${t.x} ${WORLD_H - t.y}) rotate(${t.rot})`}
                        style={{ cursor: "grab" }}
                      >
                        {/* Fat hit area, inflated by the edge-grab
                            zone: a press just outside the frame still
                            lands on the bed, so its edge can be
                            grabbed to resize. */}
                        <rect
                          x={-bw / 2 - BED_EDGE_ZONE}
                          y={-bd / 2 - BED_EDGE_ZONE}
                          width={bw + 2 * BED_EDGE_ZONE}
                          height={bd + 2 * BED_EDGE_ZONE}
                          fill="transparent"
                        />
                        {isHl && (
                          <rect
                            x={-bw / 2 - 0.45}
                            y={-bd / 2 - 0.45}
                            width={bw + 0.9}
                            height={bd + 0.9}
                            fill="none"
                            stroke="#ff5a3c"
                            strokeWidth={0.22}
                            strokeDasharray="0.7 0.45"
                          />
                        )}
                        <RaisedBedArt
                          w={bw}
                          d={bd}
                          frameFill={fill}
                          frameRing={ring}
                          sel={isSel || inSelGroup}
                        />
                      </g>
                    );
                  }
                  const hlRing = (
                    <>
                      {def.w != null && def.h != null ? (
                        <rect
                          x={-def.w / 2 - 0.45}
                          y={-def.h / 2 - 0.45}
                          width={def.w + 0.9}
                          height={def.h + 0.9}
                          fill="none"
                          stroke="#ff5a3c"
                          strokeWidth={0.22}
                          strokeDasharray="0.7 0.45"
                        />
                      ) : (
                        <circle
                          r={
                            (def.composite === "brickRing"
                              ? (t.w ?? p.w ?? def.diameter)
                              : def.diameter) /
                              2 +
                            0.45
                          }
                          fill="none"
                          stroke="#ff5a3c"
                          strokeWidth={0.22}
                          strokeDasharray="0.7 0.45"
                        />
                      )}
                    </>
                  );
                  if (def.w != null && def.h != null) {
                    // Rectangular footprint (board, paver, U section).
                    const hw = def.w / 2;
                    const hh = def.h / 2;
                    return (
                      <g
                        key={p.id}
                        ref={(el) => {
                          if (el) plantElsRef.current.set(p.id, el);
                          else plantElsRef.current.delete(p.id);
                        }}
                        data-plant-id={p.id}
                        transform={`translate(${t.x} ${WORLD_H - t.y}) rotate(${t.rot})`}
                        style={{ cursor: "grab" }}
                      >
                        {/* Invisible fat hit area: at true scale the
                            on-edge board is ~1px tall on screen, so the
                            visible strip alone could never be grabbed. */}
                        <rect
                          x={-hw - 0.25}
                          y={-Math.max(hh, 0.75)}
                          width={def.w + 0.5}
                          height={Math.max(def.h, 1.5)}
                          fill="transparent"
                        />
                        {isHl && hlRing}
                        {def.bedPiece ? (
                          <BedPieceArt
                            kind={def.bedPiece}
                            boardFill={fill}
                            boardRing={ring}
                            sel={isSel || inSelGroup}
                          />
                        ) : def.composite === "uShape" ? (
                          <UShapeArt
                            boardFill={fill}
                            boardRing={ring}
                            sel={isSel || inSelGroup}
                          />
                        ) : def.composite === "archTrellis" ? (
                          <ArchTrellisArt
                            planterFill={fill}
                            planterRing={ring}
                            sel={isSel || inSelGroup}
                          />
                        ) : (
                          <>
                            <rect
                              x={-hw}
                              y={-hh}
                              width={def.w}
                              height={def.h}
                              fill={fill}
                              stroke={ring}
                              strokeWidth={isSel || inSelGroup ? 0.06 : 0.03}
                            />
                            <g
                              transform={`translate(${-hw} ${-hh}) scale(${def.w / 24} ${def.h / 24})`}
                              color="#f4efdd"
                            >
                              <PlantGlyph icon={def.icon} strokeWidth={1.4} bloom={def.bloom} bloom2={def.bloom2} />
                            </g>
                          </>
                        )}
                      </g>
                    );
                  }
                  const r = def.diameter / 2;
                  // Fruit pictograms are solid filled shapes: at the
                  // usual 0.84 they'd swamp the canopy circle, so
                  // they sit smaller, a fruit badge at the center.
                  const glyphBox =
                    def.diameter * (isFruitIcon(def.icon) ? 0.52 : 0.84);
                  return (
                    <g
                      key={p.id}
                      ref={(el) => {
                        if (el) plantElsRef.current.set(p.id, el);
                        else plantElsRef.current.delete(p.id);
                      }}
                      data-plant-id={p.id}
                      transform={`translate(${t.x} ${WORLD_H - t.y}) rotate(${t.rot})`}
                      style={{ cursor: "grab" }}
                    >
                      {def.composite === "brickRing" ? (
                        <BrickRingArt
                          brickFill={fill}
                          brickRing={ring}
                          sel={isSel || inSelGroup}
                          diameter={t.w ?? p.w ?? def.diameter}
                        />
                      ) : (
                        <>
                          <circle
                            r={r}
                            fill={fill}
                            stroke={ring}
                            strokeWidth={isSel || inSelGroup ? 0.3 : 0.16}
                          />
                          <g
                            transform={`translate(${-glyphBox / 2} ${-glyphBox / 2}) scale(${glyphBox / 24})`}
                            color="#eef6dc"
                          >
                            <PlantGlyph icon={def.icon} strokeWidth={1.7} bloom={def.bloom} bloom2={def.bloom2} />
                          </g>
                        </>
                      )}
                      {isHl && hlRing}
                    </g>
                  );
                })}

                {/* String-light wires: a flat, transparent overlay —
                    just the sagging wire and its bulbs, no background
                    (Jonathan). Drawn over the placements: the wires
                    hang above everything in the yard. Pointer events
                    pass through, so taps land on the canvas gesture
                    layer exactly as if the wires weren't drawn. */}
                <g pointerEvents="none">
                  {wires.map((w) => {
                    const [cx, cy] = wireControl(w);
                    const isFocused = w.id === focusedWireId;
                    return (
                      <g key={`wire-${w.id}`}>
                        <path
                          d={`M${w.x1} ${WORLD_H - w.y1} Q${cx} ${WORLD_H - cy} ${w.x2} ${WORLD_H - w.y2}`}
                          fill="none"
                          stroke={isFocused ? "#ffd98a" : "#1c1a17"}
                          strokeWidth={0.09}
                        />
                        {wireBulbs(w).map(([bx, by], i) => (
                          <g key={i}>
                            <circle
                              cx={bx}
                              cy={WORLD_H - by}
                              r={0.14}
                              fill="#ffca7a"
                            />
                            <circle
                              cx={bx}
                              cy={WORLD_H - by}
                              r={0.06}
                              fill="#fff3d6"
                            />
                          </g>
                        ))}
                      </g>
                    );
                  })}
                  {/* Pending start marker while wire mode waits for
                      the second tap. */}
                  {wirePending && (
                    <g>
                      <circle
                        cx={wirePending.x}
                        cy={WORLD_H - wirePending.y}
                        r={0.32}
                        fill="none"
                        stroke="#ffd98a"
                        strokeWidth={0.09}
                      />
                      <circle
                        cx={wirePending.x}
                        cy={WORLD_H - wirePending.y}
                        r={0.1}
                        fill="#ffd98a"
                      />
                    </g>
                  )}
                </g>
              </g>
            </g>
          </svg>
        )}

        {stateQuery.isPending && (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="text-xs text-[#bdb49c]">Loading your yard…</p>
          </div>
        )}
        {stateQuery.isError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            <p className="text-xs text-[#e0a49a]">
              Couldn’t load the yard plan.
            </p>
            <button
              type="button"
              className={`${btnCls} px-3 text-xs`}
              onClick={() => void stateQuery.refetch()}
            >
              Retry
            </button>
          </div>
        )}
      </div>
      )}

      {/* Header */}
      <header
        className="absolute inset-x-0 top-0 z-40 flex items-center gap-2 bg-[#0d0d0d] px-3 pt-safe"
        style={{ height: HEADER_H }}
      >
        {/* No "Plants" button: the drawer opens from its left-edge pull
            handle. This same-size spacer keeps the Dirt/Photo toggle
            centered in the header. */}
        <div className="h-7 w-7" aria-hidden="true" />

        <div className="mx-auto flex items-center gap-2">
          <div
            className="flex overflow-hidden rounded-[5px] border border-[#404040]"
            role="group"
            aria-label="Background"
          >
            {(["dirt", "photo"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={effectiveBg === mode}
                className="h-7 px-2 text-[11px] capitalize"
                style={{
                  background: effectiveBg === mode ? "#595959" : "#1a1a1a",
                  color: effectiveBg === mode ? "#ffffff" : "#a8a294",
                }}
                onClick={() => {
                  setBg(mode);
                  bgMutation.mutate(mode);
                }}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* View switch: Top is where everything is placed/edited;
              3D is look-only. Same compact size as the other controls. */}
          <div
            className="flex overflow-hidden rounded-[5px] border border-[#404040]"
            role="group"
            aria-label="View mode"
          >
            {(["top", "3d"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={viewMode === mode}
                className="h-7 px-2 text-[11px]"
                style={{
                  background: viewMode === mode ? "#595959" : "#1a1a1a",
                  color: viewMode === mode ? "#ffffff" : "#a8a294",
                }}
                onClick={() => {
                  if (mode === "3d") {
                    // No drawer, palette, brush, stamp, or wire mode in 3D.
                    setDrawerOpen(false);
                    setDrawerDrag(null);
                    setPaletteOpen(false);
                    setStamp(null);
                    exitWireMode();
                  }
                  setViewMode(mode);
                }}
              >
                {mode === "top" ? "Top" : "3D"}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          aria-label="Toggle full screen"
          className={`${btnCls} h-7 w-7`}
          onClick={toggleFullscreen}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 9 V4 h5" />
            <path d="M20 9 V4 h-5" />
            <path d="M4 15 v5 h5" />
            <path d="M20 15 v5 h-5" />
          </svg>
        </button>

        {/* Account (web-app shell): who is signed in, and the way out —
            each account keeps its own separate layout. */}
        <span className="max-w-[84px] truncate text-[10px] text-[#a8a294]">
          {email}
        </span>
        <button
          type="button"
          className={`${btnCls} h-7 px-2 text-[11px]`}
          onClick={() => {
            void fetch("/api/auth/logout", { method: "POST" })
              .catch(() => undefined)
              .then(() => {
                window.location.href = "/login";
              });
          }}
        >
          Log out
        </button>
      </header>

      {/* View controls (Top view only — hidden in the 3D view) */}
      <div
        className="absolute right-2 z-20 flex flex-col items-center gap-1.5"
        style={{
          top: HEADER_H + 8,
          display: viewMode === "3d" ? "none" : undefined,
        }}
      >
        <div
          className="flex h-7 w-7 items-center justify-center rounded-full border border-[#404040] bg-[#1a1a1a]"
          aria-hidden="true"
          title="North"
        >
          <span
            className="text-[8px] font-bold text-[#e8dcc0]"
            style={{
              transform: `rotate(${view?.rot ?? 0}deg)`,
              display: "inline-block",
            }}
          >
            N↑
          </span>
        </div>
        <button
          type="button"
          aria-label="Reset view"
          className={`${btnCls} h-7 w-7`}
          onClick={resetView}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="6.5" />
            <path d="M12 2.5 V6" />
            <path d="M12 18 v3.5" />
            <path d="M2.5 12 H6" />
            <path d="M18 12 h3.5" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Paint terrain"
          aria-pressed={brushTerrain != null || paletteOpen}
          className={`${btnCls} relative h-7 w-7`}
          style={
            brushTerrain
              ? { background: "#3d3d3d", borderColor: "#8a8a86" }
              : undefined
          }
          onClick={onBrushPress}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3.5" width="13" height="5" rx="1" />
            <path d="M16 6h2.75A2.25 2.25 0 0 1 21 8.25v2.5a2.25 2.25 0 0 1-2.25 2.25H12a2 2 0 0 0-2 2v.5" />
            <rect x="8.5" y="15.5" width="3" height="5.5" rx="1" />
          </svg>
          {brushTerrain && (
            <span
              className="absolute right-0.5 bottom-0.5 h-1.5 w-1.5 rounded-full border border-black/50"
              style={{ background: terrainByKey(brushTerrain).base }}
              aria-hidden="true"
            />
          )}
        </button>
        {(highlighted.size >= 2 || highlightedHasGroup) && (
          <button
            type="button"
            aria-label={
              highlighted.size >= 2
                ? "Group the highlighted components"
                : "Ungroup the highlighted components"
            }
            className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-[#8a6a1f] bg-[#5c4510] font-mono text-[9px] font-bold text-[#ffd98a] hover:bg-[#6d5413] active:bg-[#7d6217]"
            onClick={onGrpPress}
          >
            GRP
          </button>
        )}
        {(highlighted.size > 0 || selectedId != null || focusedWireId != null) && (
          <button
            type="button"
            aria-label={
              highlighted.size > 0
                ? "Remove highlighted components"
                : focusedWireId != null
                  ? "Remove focused wire"
                  : "Remove focused component"
            }
            className={`${btnCls} h-7 w-7`}
            style={{ background: "#8c3520", borderColor: "#a53f26", color: "#ffffff" }}
            onClick={() => {
              if (highlighted.size > 0) onRemoveHighlighted();
              else if (focusedWireId != null) removeWireMutation.mutate(focusedWireId);
              else if (selectedId != null) removeMutation.mutate(selectedId);
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </svg>
          </button>
        )}
      </div>

      {/* Terrain palette (brush tool) */}
      {paletteOpen && viewMode === "top" && (
        <div
          className="absolute right-11 z-30 flex flex-col gap-0.5 rounded-[5px] border border-[#404040] bg-[#141414] p-1.5"
          style={{ top: HEADER_H + 8 }}
          role="group"
          aria-label="Terrain to paint"
        >
          {TERRAINS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-label={`Paint ${t.label}`}
              aria-pressed={brushTerrain === t.key}
              className="flex items-center gap-1.5 rounded-[4px] px-1.5 py-1 text-left hover:bg-[#262626]"
              style={{
                background: brushTerrain === t.key ? "#333333" : undefined,
              }}
              onClick={() => pickTerrain(t.key)}
            >
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-[3px] border border-white/30"
                style={{ background: t.base }}
                aria-hidden="true"
              />
              <span className="text-[10px] whitespace-nowrap">{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Drawer backdrop: tapping the yard closes the drawer, and a
          left swipe starting here drags it closed. It sits BELOW the
          drawer, so it can never intercept a touch meant for the list;
          its pointerdown is one of only three places a drawer
          open/close gesture can start. */}
      {drawerOpen && viewMode === "top" && (
        <div
          className="absolute inset-x-0 bottom-0 z-20 bg-black/40"
          style={{ top: HEADER_H }}
          onPointerDown={onBackdropPointerDown}
          onClick={() => {
            if (backdropClickSuppressRef.current) {
              backdropClickSuppressRef.current = false;
              return;
            }
            setDrawerOpen(false);
          }}
          aria-hidden="true"
        />
      )}

      {/* Plants drawer: solid 90% black, one column, 25% of the screen
          width. Rendered while open and while a pull/swipe is tracking
          the finger (translateX = drawerDrag, settling with a short
          transition when the gesture ends). The header row is the
          drawer's frame — a left swipe starting on it drags the drawer
          closed. The tile list below it is an absolutely positioned,
          explicitly bounded native scroll container (top offset =
          header height, bottom = drawer bottom), so its height never
          depends on flex sizing, and it carries no drawer gesture
          handling of any kind. */}
      {viewMode === "top" && (drawerOpen || drawerDrag !== null) && (
        <aside
          className="absolute bottom-0 left-0 z-30 bg-[#0d0d0d]"
          style={{
            top: HEADER_H,
            width: drawerW,
            transform: `translateX(${drawerDrag ?? 0}px)`,
            transition:
              drawerDrag === null ? "transform 160ms ease-out" : "none",
          }}
          aria-label="Plants drawer"
        >
          <div
            className="flex items-center justify-end px-2"
            style={{ height: 30 }}
            onPointerDown={onDrawerFramePointerDown}
          >
            <button
              type="button"
              aria-label="Close plants drawer"
              className={`${btnCls} h-6 w-6 text-xs`}
              onClick={() => setDrawerOpen(false)}
            >
              ×
            </button>
          </div>
          <div
            data-drawer-list="true"
            className="absolute right-0 bottom-0 left-0 overflow-y-auto px-2"
            style={{
              top: 30,
              paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 56px)",
              // The list owns its scrolling: pan-y lets the browser
              // take every vertical gesture natively, and overscroll
              // never chains out to anything behind the drawer.
              touchAction: "pan-y",
              overscrollBehavior: "contain",
              WebkitOverflowScrolling: "touch",
            }}
          >
            <div className="flex flex-col gap-2">
              {PLANT_CATEGORIES.map((cat) => {
                const open = openCategory === cat.name;
                return (
                  <div key={cat.name} className="flex flex-col gap-2">
                    {/* Category header: a plain tap toggle for the
                        accordion. It carries no pointer handling of
                        its own beyond the click — vertical drags on it
                        scroll the list natively (pan-y), exactly like
                        the gaps between tiles. */}
                    <button
                      type="button"
                      aria-expanded={open}
                      className="flex w-full items-center justify-between px-1 py-1"
                      style={{ touchAction: "pan-y" }}
                      onClick={() =>
                        setOpenCategory(open ? null : cat.name)
                      }
                    >
                      <span className="text-[11px] font-medium tracking-wide text-[#d8d2c0]">
                        {cat.name}
                      </span>
                      <svg
                        width="8"
                        height="12"
                        viewBox="0 0 10 16"
                        fill="none"
                        stroke="#a8a294"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{
                          transform: open ? "rotate(90deg)" : undefined,
                          transition: "transform 120ms ease-out",
                        }}
                      >
                        <path d="M2 2 L8 8 L2 14" />
                      </svg>
                    </button>
                    {open &&
                      (cat.name === "Roses" ? (
                        renderRoseGroups()
                      ) : (
                        <>
                          {cat.defs.map(renderDrawerTile)}
                          {cat.name === "Hardscape" && renderWireTile()}
                        </>
                      ))}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      )}

      {/* Drawer pull handle: a slim tab on the left edge, vertically
          centered, shown only while the drawer is closed. No text —
          just a right-pointing chevron. Tap it to open the drawer, or
          pull right and the drawer follows your finger (past ~30% of
          the drawer width it stays open; a shorter pull rolls back).
          While a pull is in flight the tab rides the drawer's leading
          edge. touch-action: none keeps the browser from taking the
          pull for anything else. */}
      {!drawerOpen && viewMode === "top" && (
        <button
          type="button"
          aria-label="Open plants drawer"
          aria-expanded={drawerOpen}
          className="absolute left-0 z-40 flex items-center justify-center border border-l-0 border-[#404040] bg-[#0d0d0d]"
          style={{
            top: "50%",
            marginTop: -36,
            width: 22,
            height: 72,
            borderRadius: "0 6px 6px 0",
            boxShadow: "2px 0 6px rgba(0,0,0,0.5)",
            touchAction: "none",
            transform:
              drawerDrag !== null
                ? `translateX(${Math.max(0, drawerW + drawerDrag)}px)`
                : undefined,
          }}
          onPointerDown={onHandlePointerDown}
          onClick={() => {
            if (handleClickSuppressRef.current) {
              handleClickSuppressRef.current = false;
              return;
            }
            // Keyboard / non-pointer activation: just open it.
            exitBrush();
            setDrawerOpen(true);
          }}
        >
          <svg
            width="10"
            height="16"
            viewBox="0 0 10 16"
            fill="none"
            stroke="#a8a294"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 2 L8 8 L2 14" />
          </svg>
        </button>
      )}

      {/* Drag ghost: icon only, no name */}
      {ghost && (
        <div
          ref={ghostElRef}
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
          style={{ left: ghost.x, top: ghost.y }}
          aria-hidden="true"
        >
          <div
            className="flex h-11 w-11 items-center justify-center border-2"
            style={{
              borderRadius:
                plantByType(ghost.type).w != null ? 6 : "50%",
              borderColor: plantByType(ghost.type).ring ?? "#d7ecc0",
              background:
                plantByType(ghost.type).fill ?? "rgba(43,92,40,0.65)",
            }}
          >
            <PlantIcon
              icon={plantByType(ghost.type).icon}
              size={26}
              color="#eef6dc"
              bloom={plantByType(ghost.type).bloom}
              bloom2={plantByType(ghost.type).bloom2}
            />
          </div>
        </div>
      )}

      {/* Time-of-day sun bar: one slim bottom-center strip — sun
          glyph, hour slider, hour label. It drives the compass dial
          in both views and the sun light in 3D. Only the bar itself
          takes pointer events; the yard around it is untouched. */}
      <div
        className="absolute bottom-2 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-[5px] border border-[#404040] bg-[#141414] px-2.5 py-1.5"
        role="group"
        aria-label="Time of day for sun position"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#ffd76a"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="M4.9 4.9l1.4 1.4" />
          <path d="M17.7 17.7l1.4 1.4" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="M4.9 19.1l1.4-1.4" />
          <path d="M17.7 6.3l1.4-1.4" />
        </svg>
        <input
          type="range"
          min={0}
          max={23}
          step={1}
          value={sunHour}
          onChange={(ev) => setSunHour(Number(ev.target.value))}
          className="h-1 w-32 cursor-pointer accent-[#c9a227] sm:w-44"
          aria-label="Hour of day"
        />
        <span className="w-10 text-[11px] font-medium whitespace-nowrap text-[#e8dcc0]">
          {sunHourLabel}
        </span>
      </div>

      {/* Compass: N always points at grid north on screen — the Top
          view's rotation in Top mode, the camera-derived angle in 3D.
          The sun dot rides the rim at the sun's azimuth. */}
      <CompassDial
        rotationDeg={viewMode === "3d" ? camNorthDeg : (view?.rot ?? 0)}
        sunAzimuth={sunPos.azimuth}
        sunAltitude={sunPos.altitude}
      />

      {/* Save error */}
      {saveError && (
        <div
          className="absolute left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-xs -translate-x-1/2 rounded-[5px] bg-[#7c2d1e] px-2.5 py-1.5 text-center text-[11px] text-white"
          style={{ top: HEADER_H + 8 }}
          role="alert"
        >
          {saveError}
        </div>
      )}
    </div>
  );
}
