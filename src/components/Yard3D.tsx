// 3D isometric view of the yard — LOOK ONLY. Placement and every other
// edit happen in the Top view (the Room Planner's rule: place in the top
// view, view in 3D). This component reads the same saved placements and
// painted terrain the Top view uses and renders them in three.js:
//
// - Ground: the lot polygon, textured from a canvas built out of the
//   terrain tile data — dirt base with each painted 1' tile in its
//   terrain's color family (Dirt mode), or the registered aerial photo
//   draped on the ground with the painted tiles overlaid at the same
//   55% translucency the Top view uses (Photo mode).
// - Every placed component at its real footprint, position, and
//   rotation: plants as stylized forms by type — leafy canopies are
//   smooth forms wearing watercolor paintings as textures (the
//   Shokudex style) — 2x6 Boards as
//   thin boxes standing ON EDGE, Pavers as 5.5"-tall blocks, and the
//   U Shape composed from its three on-edge boards + paver blocks.
// - Controls (the app-wide gesture law: ONE FINGER NEVER ROTATES
//   ANYTHING, ANYWHERE): a one-finger drag PANS BY GROUND-GRAB —
//   the finger's screen position is unprojected onto the ground
//   plane (y = 0) at drag start, and on every move the camera
//   target shifts by (grabbed point − point now under the finger),
//   so the exact ground point grabbed stays under the finger for
//   the whole drag. Correct by construction at any azimuth /
//   elevation: there is no axis decomposition and no sign to
//   choose. The one-finger path never writes azimuth / elevation.
//   TWO fingers own every rotation: pinch zooms, twist spins the
//   azimuth, and vertical movement of the finger pair tilts the
//   elevation (clamped so the camera never goes under the ground).
//   There are NO editing gestures here. Input arrives through
//   native listeners on the mount element (pointerdown / move /
//   up / cancel plus a non-passive touchmove barrier) — the same
//   proven input path as the Top view.

"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { plantByType } from "./plants";
import {
  CONCRETE_TEX,
  FOLIAGE_TEX,
  ROSE_SINGLE_TEX,
  SUNSET_TEX,
  TERRAIN_TEX,
  WOOD_TEX,
} from "../lib/textures";

// The aerial lives in the Next app's public/ folder.
const aerialUrl = "/aerial.jpg";

export interface PlacementLike {
  id: number;
  plantType: string;
  x: number;
  y: number;
  rot: number;
  groupId: number | null;
}

export interface TerrainLike {
  x: number;
  y: number;
  terrain: string;
}

/** A string-light wire, in the API's shape: endpoints in plan feet
    (x east, y north) and the height each end hangs at. */
export interface WireLike {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  h1: number;
  h2: number;
}

// Plan geometry — mirrors App.tsx (feet; origin at the SW corner of the
// lot, x = east, y = north). In three.js the plan maps to X = east,
// Z = -north (north away from the default camera), Y = up.
const WORLD_W = 168;
const WORLD_H = 145;
const LOT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [156, 0],
  [156, 53.5],
  [19, 135],
  [0, 135],
];
// Aerial photo registration (same similarity fit as the Top view).
const PHOTO = { tx: -10.29, ty: 37.69, rot: 0.787, scale: 0.12165 };

const TERRAIN_BASE: Record<string, string> = {
  dirt: "#6b4a2f",
  zoysia: "#3e7a2e",
  sand: "#d9c08d",
  gravel: "#83837f",
  pineBark: "#452a18",
  blackMulch: "#201913",
  brownMulch: "#6e4a2a",
  bermuda: "#6f9c3a",
  clover: "#2e6b2a",
};

// --- terrain paintings -------------------------------------------------------
// Fifth pass (2026-11-28): the ground wears the same watercolor ground
// paintings as the Top view — TERRAIN_TEX is keyed by the terrain API
// names, the planner's terrain keys map to those names here. The
// paintings load async from their data URIs; buildGroundCanvas falls
// back to the flat TERRAIN_BASE color (plus the old speckle) for any
// painting that hasn't arrived, and the scene rebuilds the ground
// canvas each time another painting lands.

const TERRAIN_NAME_BY_KEY: Record<string, string> = {
  dirt: "Dirt",
  zoysia: "Zoysia",
  sand: "Sand",
  gravel: "Gravel",
  pineBark: "Pine Bark",
  blackMulch: "Black Mulch",
  brownMulch: "Brown Mulch",
  bermuda: "Bermuda",
  clover: "Clover",
};

const terrainImgByKey = new Map<string, HTMLImageElement>();
let terrainImgsStarted = false;
const terrainReadyCbs: Array<() => void> = [];

function ensureTerrainImages(cb?: () => void): void {
  if (cb) terrainReadyCbs.push(cb);
  if (terrainImgsStarted) return;
  terrainImgsStarted = true;
  for (const [key, name] of Object.entries(TERRAIN_NAME_BY_KEY)) {
    const uri = TERRAIN_TEX[name];
    if (!uri) continue;
    const img = new Image();
    img.onload = () => {
      terrainImgByKey.set(key, img);
      for (const f of terrainReadyCbs) f();
    };
    img.src = uri;
  }
}

function terrainImage(key: string): HTMLImageElement | null {
  return terrainImgByKey.get(key) ?? null;
}

// --- camera helpers ---------------------------------------------------------

/** Orbit state: spherical camera around a ground target (tx, tz). */
interface OrbitState {
  az: number;
  el: number;
  dist: number;
  tx: number;
  tz: number;
}

/**
 * Positions the camera from the orbit state — the single place the
 * camera placement math lives, used by the render loop and by the
 * gesture layer (which syncs the camera before unprojecting, so a
 * drag is measured against the current target, not the last frame).
 */
function placeCamera(camera: THREE.PerspectiveCamera, o: OrbitState): void {
  const ce = Math.cos(o.el);
  camera.position.set(
    o.tx + o.dist * ce * Math.sin(o.az),
    o.dist * Math.sin(o.el),
    o.tz + o.dist * ce * Math.cos(o.az),
  );
  camera.lookAt(o.tx, 0, o.tz);
  camera.updateMatrixWorld();
}

/**
 * Unprojects a client (viewport) point onto the ground plane y = 0
 * and returns the world (x, z) there, or null when the ray cannot
 * meet the plane (camera looking level or up — impossible at the
 * clamped elevations, but the guard keeps a bad frame harmless).
 * This is the entire basis of the pan: no axis decomposition, no
 * sign conventions — just where the finger actually points.
 */
function groundPointAt(
  camera: THREE.PerspectiveCamera,
  el: HTMLElement,
  clientX: number,
  clientY: number,
): { x: number; z: number } | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const ndc = new THREE.Vector3(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -(((clientY - rect.top) / rect.height) * 2 - 1),
    0.5,
  );
  ndc.unproject(camera);
  const dir = ndc.sub(camera.position).normalize();
  if (dir.y > -1e-6) return null;
  const t = -camera.position.y / dir.y;
  return {
    x: camera.position.x + dir.x * t,
    z: camera.position.z + dir.z * t,
  };
}

/** Deterministic PRNG so the ground speckle is stable between rebuilds. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws a square of a ground painting with a seeded quarter-turn
 * rotation and mirror flips derived from `seed` (a tile's or
 * patch's coordinates), so neighboring stamps of the same painting
 * never line up identically — the sixth pass's anti-quilt measure.
 * The seed is a pure function of position, so the same tile draws
 * the same way on every rebuild.
 */
function drawSeededTile(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  size: number,
  seed: number,
): void {
  const rand = mulberry32(seed);
  const rot = Math.floor(rand() * 4);
  const fx = rand() < 0.5 ? -1 : 1;
  const fy = rand() < 0.5 ? -1 : 1;
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.scale(fx, fy);
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.restore();
}

/**
 * Builds the ground texture on a canvas in plan space (1 unit = 1 foot,
 * canvas x = east, canvas y = south from the lot's north edge).
 * Dirt mode: dirt + painted tiles at full strength.
 * Photo mode: dirt, then the registered aerial, then the painted tiles
 * at 55% — the same layering the Top view draws.
 * Surfaces are the watercolor ground paintings (see the terrain
 * paintings section above): the base lot is the dirt painting in
 * overlapping 4 ft patches and each painted tile's 1 ft cell is
 * filled with its own painting — every stamp rotated/flipped by a
 * seed from its coordinates (sixth pass: no more identical-tile
 * quilt, and the fine-detail v2 dirt/grass paintings tile without
 * visible repeats). Any painting that hasn't loaded yet falls
 * back to its flat color + speckle.
 */
function buildGroundCanvas(
  bg: "dirt" | "photo",
  terrain: TerrainLike[],
  photo: HTMLImageElement | null,
): HTMLCanvasElement {
  const ppf = 16; // canvas px per foot (6 was mush at close zoom)
  const canvas = document.createElement("canvas");
  canvas.width = WORLD_W * ppf;
  canvas.height = WORLD_H * ppf;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const rand = mulberry32(20261127);

  // Dirt base: overlapping 4 ft patches of the dirt painting, each
  // with its own seeded rotation/flip, when it has loaded; the flat
  // color + speckle until then.
  const dirtImg = terrainImage("dirt");
  let dirtPainted = false;
  if (dirtImg) {
    const patchFt = 4;
    const drawFt = patchFt + 0.5; // the extra half foot overlaps the seams away
    for (let gy = 0; gy * patchFt - 0.25 < WORLD_H; gy++) {
      for (let gx = 0; gx * patchFt - 0.25 < WORLD_W; gx++) {
        drawSeededTile(
          ctx,
          dirtImg,
          (gx * patchFt - 0.25) * ppf,
          (gy * patchFt - 0.25) * ppf,
          drawFt * ppf,
          gx * 7919 + gy * 104729 + 101,
        );
      }
    }
    dirtPainted = true;
  }
  if (!dirtPainted) {
    ctx.fillStyle = TERRAIN_BASE.dirt!;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const dirtTones = ["#5a3d27", "#7d5a38", "#54381f", "#86643f", "#5f4028"];
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = dirtTones[Math.floor(rand() * dirtTones.length)]!;
      ctx.beginPath();
      ctx.arc(
        rand() * canvas.width,
        rand() * canvas.height,
        0.7 + rand() * 2.1,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // Photo mode: drape the registered aerial over the dirt.
  if (bg === "photo" && photo) {
    ctx.save();
    ctx.translate(PHOTO.tx * ppf, PHOTO.ty * ppf);
    ctx.rotate((PHOTO.rot * Math.PI) / 180);
    ctx.scale(PHOTO.scale * ppf, PHOTO.scale * ppf);
    ctx.drawImage(photo, 0, 0);
    ctx.restore();
  }

  // Painted terrain tiles (only non-dirt tiles are ever stored).
  ctx.save();
  if (bg === "photo") ctx.globalAlpha = 0.55;
  for (const t of terrain) {
    const cx = t.x * ppf;
    const cy = (WORLD_H - t.y - 1) * ppf;
    const img = terrainImage(t.terrain);
    if (img) {
      // The tile's 1 ft cell filled with its ground painting,
      // rotated/flipped by a seed from its own coordinates.
      drawSeededTile(ctx, img, cx, cy, ppf, t.x * 7919 + t.y * 104729 + 13);
      continue;
    }
    const base = TERRAIN_BASE[t.terrain] ?? TERRAIN_BASE.dirt!;
    ctx.fillStyle = base;
    ctx.fillRect(cx, cy, ppf, ppf);
    // A few darker speckles per tile so painted areas keep texture.
    const trand = mulberry32(t.x * 7919 + t.y * 104729 + 13);
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(
        cx + trand() * (ppf - 1.4),
        cy + trand() * (ppf - 1.4),
        1.4,
        1.4,
      );
    }
  }
  ctx.restore();

  // Faint 1' grid (5' lines slightly stronger), as on the Top view.
  ctx.strokeStyle = "rgba(232,220,192,0.10)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x++) {
    ctx.moveTo(x * ppf + 0.5, 0);
    ctx.lineTo(x * ppf + 0.5, canvas.height);
  }
  for (let y = 0; y <= WORLD_H; y++) {
    ctx.moveTo(0, y * ppf + 0.5);
    ctx.lineTo(canvas.width, y * ppf + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = "rgba(232,220,192,0.16)";
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 5) {
    ctx.moveTo(x * ppf + 0.5, 0);
    ctx.lineTo(x * ppf + 0.5, canvas.height);
  }
  for (let y = 0; y <= WORLD_H; y += 5) {
    ctx.moveTo(0, y * ppf + 0.5);
    ctx.lineTo(canvas.width, y * ppf + 0.5);
  }
  ctx.stroke();

  return canvas;
}

// --- low-poly component builders -------------------------------------------

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, roughness = 0.9): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    matCache.set(key, m);
  }
  return m;
}

function mesh(
  geo: THREE.BufferGeometry,
  color: string,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Rounded foliage mass (low-poly sphere), squashed vertically. */
function canopy(
  r: number,
  color: string,
  x = 0,
  y = 0,
  z = 0,
  squash = 0.78,
): THREE.Mesh {
  const m = mesh(new THREE.IcosahedronGeometry(r, 1), color, x, y, z);
  m.scale.y = squash;
  return m;
}

function trunk(h: number, rTop = 0.24, rBottom = 0.38): THREE.Mesh {
  return mesh(
    new THREE.CylinderGeometry(rTop, rBottom, h, 7),
    "#6b4a2f",
    0,
    h / 2,
    0,
  );
}

/** Small fruit/flower dots scattered on a bush or tree canopy. */
function dots(
  group: THREE.Group,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  color: string,
  size: number,
  count: number,
  seed: number,
) {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rr = r * (0.82 + rand() * 0.2);
    const d = mesh(
      new THREE.SphereGeometry(size, 6, 5),
      color,
      cx + rr * Math.sin(phi) * Math.cos(theta),
      cy + rr * Math.cos(phi) * 0.78,
      cz + rr * Math.sin(phi) * Math.sin(theta),
    );
    d.castShadow = false;
    group.add(d);
  }
}

// --- board & paver surfaces --------------------------------------------------
// Sixth pass (2026-11-28): the boards and pavers wear paintings too
// — pressure-treated pine (WOOD_TEX, its grain pre-rotated to run
// along U and repeated along each board's length) and a concrete
// paver face (CONCRETE_TEX) on the paver tops. Loaded like the
// plant paintings; arrival fires the same redraw callbacks (the
// registry/callback declarations live in the foliage section
// below — these functions only run at scene-build time).

let woodTex: THREE.Texture | null = null;
let concreteTex: THREE.Texture | null = null;

function ensureSurfaceTextures(): void {
  if (woodTex) return;
  const loader = new THREE.TextureLoader();
  const done = () => {
    for (const f of texReadyCbs) f();
  };
  woodTex = loader.load(WOOD_TEX, done);
  concreteTex = loader.load(CONCRETE_TEX, done);
  for (const t of [woodTex, concreteTex]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = plantAniso;
    plantTexRegistry.add(t);
  }
}

const woodMatCache = new Map<number, THREE.MeshStandardMaterial>();
/** Pine-board material for a board `lenFt` long: the painting
    repeats every ~2 ft along the length, grain running lengthwise. */
function woodMat(lenFt: number): THREE.MeshStandardMaterial {
  const rep = Math.max(1, Math.round(lenFt / 2));
  let m = woodMatCache.get(rep);
  if (!m) {
    ensureSurfaceTextures();
    let map = woodTex;
    if (woodTex && rep !== 1) {
      map = woodTex.clone();
      map.repeat.set(rep, 1);
      map.anisotropy = plantAniso;
      map.needsUpdate = true;
      plantTexRegistry.add(map);
    }
    m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });
    woodMatCache.set(rep, m);
  }
  return m;
}

let concreteMatCached: THREE.MeshStandardMaterial | null = null;
/** The concrete paver-face material (one painting per paver top). */
function concreteMat(): THREE.MeshStandardMaterial {
  if (!concreteMatCached) {
    ensureSurfaceTextures();
    concreteMatCached = new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.95,
      metalness: 0,
    });
  }
  return concreteMatCached;
}

/** A mesh with an explicit material (the textured builders). */
function meshMat(
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const BOARD_H = 5.5 / 12; // 2x6 on edge: ~5.5" tall
const BOARD_T = 0.125; // 1.5" thick
const PAVER_C = "#948a80";

function boardMesh(len: number): THREE.Mesh {
  return meshMat(
    new THREE.BoxGeometry(len, BOARD_H, BOARD_T),
    woodMat(len),
    0,
    BOARD_H / 2,
    0,
  );
}

function paverMesh(s: number): THREE.Mesh {
  // BoxGeometry material order: +x, -x, +y (top), -y, +z, -z —
  // only the top face wears the concrete paver painting.
  const side = mat(PAVER_C);
  const m = new THREE.Mesh(new THREE.BoxGeometry(s, BOARD_H, s), [
    side,
    side,
    concreteMat(),
    side,
    side,
    side,
  ]);
  m.position.set(0, BOARD_H / 2, 0);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** The U Shape composed from its real pieces, in local feet (open side
    faces local +z = south, matching the Top view drawing). */
function buildUShape(): THREE.Group {
  const g = new THREE.Group();
  const s = 0.65;
  const back = boardMesh(4);
  back.position.z = -2 + BOARD_T / 2;
  g.add(back);
  for (const side of [-1, 1]) {
    const b = meshMat(
      new THREE.BoxGeometry(BOARD_T, BOARD_H, 4),
      woodMat(4),
      side * (2 - BOARD_T / 2),
      BOARD_H / 2,
      0,
    );
    g.add(b);
    const pBack = paverMesh(s);
    pBack.position.set(side * (2 - s / 2), BOARD_H / 2, -2 + s / 2);
    g.add(pBack);
    const pFront = paverMesh(s);
    pFront.position.set(side * (2 - s / 2), BOARD_H / 2, 2 - s / 2);
    g.add(pFront);
  }
  return g;
}

const FRAME_C = "#1f1e1c"; // black metal arch frame
const PLANTER_C = "#26241f"; // dark raised planter boxes
const BRICK_C = "#9a4f38"; // standard brick red-brown

/** The Arch Trellis composed from its real pieces, in local feet:
    a dark planter box at each foot and a black metal arch frame —
    two uprights curving over the top in a semicircle — spanning
    between them. 118.09" overall, 86.6" clear opening, 94.5" tall. */
function buildArchTrellis(): THREE.Group {
  const g = new THREE.Group();
  const ps = 15.75 / 12; // planter size (square in plan)
  const planterH = 1;
  const H = 94.5 / 12; // total height
  const cx = 118.09 / 12 / 2 - ps / 2; // planter centers at ±cx
  for (const side of [-1, 1]) {
    g.add(
      mesh(
        new THREE.BoxGeometry(ps, planterH, ps),
        PLANTER_C,
        side * cx,
        planterH / 2,
        0,
      ),
    );
    // Upright from the planter top up to the arch's spring line.
    const springY = H - cx;
    g.add(
      mesh(
        new THREE.CylinderGeometry(0.05, 0.05, springY - planterH, 8),
        FRAME_C,
        side * cx,
        (planterH + springY) / 2,
        0,
      ),
    );
  }
  // Semicircular top: a half torus whose ends land on the uprights
  // and whose peak reaches the full height.
  const top = mesh(
    new THREE.TorusGeometry(cx, 0.05, 8, 32, Math.PI),
    FRAME_C,
    0,
    H - cx,
    0,
  );
  g.add(top);
  return g;
}

/** The Brick Ring composed from its real pieces, in local feet:
    28 standard bricks laid flat in a circle — 6' outside diameter,
    one brick width (~3-5/8") of wall, 2.25" tall. */
function buildBrickRing(): THREE.Group {
  const g = new THREE.Group();
  const n = 28;
  const h = 2.25 / 12;
  const wall = 3.625 / 12;
  const rMid = 3 - wall / 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const brick = mesh(
      new THREE.BoxGeometry(0.62, h, wall),
      BRICK_C,
      rMid * Math.cos(a),
      h / 2,
      rMid * Math.sin(a),
    );
    brick.rotation.y = Math.PI / 2 - a;
    g.add(brick);
  }
  return g;
}


const POLE_C = "#17161a"; // matte black light pole / wire
const LAMP_EMISSIVE = "#ffb45c";

/** The string-light pole (the Costco 2-pack), in local feet: a matte
    black tapered pole on a small base disc, a curved hook at the
    top, and a warm lamp globe hanging under the hook's tip. Total
    pole height comes from the def (10'). */
function buildLightPole(poleH: number): THREE.Group {
  const g = new THREE.Group();
  // Base disc: Ø0.9', 0.12 tall.
  g.add(
    mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 20), POLE_C, 0, 0.06, 0),
  );
  // Tapered pole: r 0.09 at the base to r 0.06 at the top.
  const shaftH = poleH - 0.12;
  g.add(
    mesh(
      new THREE.CylinderGeometry(0.06, 0.09, shaftH, 10),
      POLE_C,
      0,
      0.12 + shaftH / 2,
      0,
    ),
  );
  // Hook: a half torus (r 0.55) centered beside the pole top — one
  // end lands on the pole top, the arch curves over, and the free
  // tip points down at x = +1.1.
  const hook = mesh(
    new THREE.TorusGeometry(0.55, 0.04, 8, 20, Math.PI),
    POLE_C,
    0.55,
    poleH,
    0,
  );
  g.add(hook);
  // Lamp globe (Ø0.28) hanging under the hook tip on a short stem.
  const stem = mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6),
    POLE_C,
    1.1,
    poleH - 0.08,
    0,
  );
  stem.castShadow = false;
  g.add(stem);
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 14, 10),
    new THREE.MeshStandardMaterial({
      color: "#3a2c14",
      emissive: LAMP_EMISSIVE,
      emissiveIntensity: 1.2,
      roughness: 0.6,
    }),
  );
  globe.position.set(1.1, poleH - 0.16 - 0.14, 0);
  g.add(globe);
  return g;
}

/** A string-light wire: a near-black tube along a quadratic curve
    whose midpoint sags below the endpoints' average height, with
    warm bulbs hung under the curve every ~1.5 ft (minimum 3). The
    sag formula matches the Top view's exactly. */
function buildWire(w: WireLike): THREE.Group {
  const g = new THREE.Group();
  const span = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const sag = Math.min(0.35 + 0.04 * span, 1.3);
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(w.x1, w.h1, -w.y1),
    new THREE.Vector3(
      (w.x1 + w.x2) / 2,
      (w.h1 + w.h2) / 2 - sag,
      -(w.y1 + w.y2) / 2,
    ),
    new THREE.Vector3(w.x2, w.h2, -w.y2),
  );
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 20, 0.03, 6),
    mat(POLE_C),
  );
  tube.castShadow = false;
  g.add(tube);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: "#3a2c14",
    emissive: LAMP_EMISSIVE,
    emissiveIntensity: 1.4,
    roughness: 0.6,
  });
  const n = Math.max(3, Math.floor(curve.getLength() / 1.5));
  for (let i = 1; i <= n; i++) {
    const pt = curve.getPoint(i / (n + 1));
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.12, 5),
      mat(POLE_C),
    );
    stem.position.set(pt.x, pt.y - 0.06, pt.z);
    stem.castShadow = false;
    g.add(stem);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), bulbMat);
    bulb.position.set(pt.x, pt.y - 0.12 - 0.09, pt.z);
    bulb.castShadow = false;
    g.add(bulb);
  }
  return g;
}

// --- watercolor-textured smooth foliage ------------------------------------
// Fourth pass (2026-11-28): Jonathan rejected flat-shaded low-poly
// three times — "I want the 3D to ideally resemble the same style
// as Shokudex but 3D." The Shokudex style is watercolor + ink
// botanical illustration, so the method changed completely: SMOOTH
// geometry wearing the watercolor paintings as textures
// (src/lib/textures.ts). Canopy volumes are spheres displaced by
// smooth low-frequency lumps only (no per-vertex jitter, no flat
// shading), skinned with the foliage painting at 2x2 repeat so the
// painted leaves land at real leaf scale (~0.2 ft); blooms are
// smooth squashed spheres skinned with the rose painting, tinted
// with each variety's own bloom color. Canopy volumes, underside
// heights, bloom sizes/counts and the brown canes are unchanged
// from the third pass — only the surface treatment changed.
//
// Fifth pass (2026-11-28): one more layer of fidelity, plus the
// ground joins the style. The ground canvas and the Top view now
// paint every terrain with its own detailed watercolor ground
// texture (individual grass blades, clover leaves, gravel stones,
// mulch chips — TERRAIN_TEX in src/lib/textures.ts), including two
// new terrains, Black Mulch and Brown Mulch. The plant paintings
// sample at maximum anisotropy; foliage repeat scales per canopy
// so leaves land ~0.15 ft; every canopy hides a dark-green core at
// 0.82x so gaps read as shadowed interior; blooms wear a single
// cropped rose (ROSE_SINGLE_TEX) instead of the packed sheet. And
// the sky is now the sunset over Jonathan's own yard (SUNSET_TEX),
// with dusky-plum fog to match.

let foliageTex: THREE.Texture | null = null;
let roseTex: THREE.Texture | null = null;
const texReadyCbs: Array<() => void> = [];

// Fifth pass: the paintings sample at the renderer's maximum
// anisotropy (set from the scene effect before the first build) so
// the ink detail stays crisp at grazing angles and deep zooms.
// Every plant texture (the two bases and each per-canopy foliage
// clone) registers here so the value reaches all of them.
let plantAniso = 4;
const plantTexRegistry = new Set<THREE.Texture>();

function setPlantAnisotropy(n: number): void {
  plantAniso = n;
  for (const t of plantTexRegistry) t.anisotropy = n;
}

/**
 * Loads the two paintings once (base64 data URIs). `cb` fires when
 * a texture image arrives, so the render-on-demand loop can draw a
 * frame once the skins are on. Blooms wear ROSE_SINGLE_TEX — one
 * complete painted rose per head — instead of the packed sheet.
 */
function ensurePlantTextures(cb?: () => void): void {
  if (foliageTex) {
    if (cb) {
      const img = foliageTex.image as HTMLImageElement | undefined;
      if (img?.complete) cb();
      else texReadyCbs.push(cb);
    }
    return;
  }
  if (cb) texReadyCbs.push(cb);
  const loader = new THREE.TextureLoader();
  const done = () => {
    for (const f of texReadyCbs.splice(0)) f();
  };
  foliageTex = loader.load(FOLIAGE_TEX, done);
  roseTex = loader.load(ROSE_SINGLE_TEX, done);
  for (const t of [foliageTex, roseTex]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = plantAniso;
    plantTexRegistry.add(t);
  }
}

/**
 * Foliage repeat for a canopy of radius r ft, scaled per canopy so
 * the painted leaves land at ~0.15 ft on a bush of any size (the
 * fourth pass used a flat 2x2 repeat everywhere, ~0.2 ft leaves on
 * a rose bush and far bigger on a shade tree).
 */
function foliageRep(r: number): number {
  return Math.min(24, Math.max(2, Math.round(1.57 * r)));
}

/** Near-white tints so the painting reads true, varied per bush. */
const FOLIAGE_TINTS = ["#ffffff", "#eef5e6", "#e2efdb"];

const foliageMatCache = new Map<string, THREE.MeshStandardMaterial>();
function foliageMat(tint: string, rep: number): THREE.MeshStandardMaterial {
  const key = `${tint}|${rep}`;
  let m = foliageMatCache.get(key);
  if (!m) {
    ensurePlantTextures();
    // Per-repeat clone of the foliage painting (clones share the
    // decoded image; only the UV repeat differs).
    let map = foliageTex;
    if (foliageTex && rep !== 1) {
      map = foliageTex.clone();
      map.repeat.set(rep, rep);
      map.anisotropy = plantAniso;
      map.needsUpdate = true;
      plantTexRegistry.add(map);
    }
    m = new THREE.MeshStandardMaterial({
      map,
      color: tint,
      roughness: 0.95,
      metalness: 0,
      flatShading: false,
    });
    foliageMatCache.set(key, m);
  }
  return m;
}

const roseMatCache = new Map<string, THREE.MeshStandardMaterial>();
function roseMat(tint: string): THREE.MeshStandardMaterial {
  let m = roseMatCache.get(tint);
  if (!m) {
    ensurePlantTextures();
    m = new THREE.MeshStandardMaterial({
      map: roseTex,
      color: tint,
      // Sixth pass: a tinted emissive layer under the same painting
      // lifts the color — cream × tint under ACES read as muddy
      // beige; the emissive keeps the painted rose vivid.
      emissiveMap: roseTex,
      emissive: tint,
      emissiveIntensity: 0.35,
      roughness: 0.9,
      metalness: 0,
      flatShading: false,
    });
    roseMatCache.set(tint, m);
  }
  return m;
}

const smoothGeoCache = new Map<number, THREE.SphereGeometry>();
/**
 * A unit sphere displaced by smooth low-frequency lumps only —
 * three broad sine products, amplitude ~9–12% of radius — giving a
 * soft organic silhouette with smooth normals. NO random jitter,
 * NO flat shading: the watercolor skin does the visual work.
 * Cached per seed; each canopy scales it to its own volume.
 */
function smoothBlobGeo(seed: number): THREE.SphereGeometry {
  let geo = smoothGeoCache.get(seed);
  if (geo) return geo;
  const rand = mulberry32(seed);
  const ph = Array.from({ length: 6 }, () => rand() * Math.PI * 2);
  const amp = 0.09 + rand() * 0.03;
  geo = new THREE.SphereGeometry(1, 28, 20);
  const pos = geo.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n =
      (Math.sin(v.x * 2.9 + ph[0]!) * Math.sin(v.y * 3.4 + ph[1]!) * 0.55 +
        Math.sin(v.y * 2.3 + ph[2]!) * Math.sin(v.z * 3.1 + ph[3]!) * 0.45 +
        Math.sin(v.z * 2.6 + ph[4]!) * Math.sin(v.x * 2.1 + ph[5]!) * 0.35) /
      1.35;
    const s = 1 + amp * n;
    pos.setXYZ(i, v.x * s, v.y * s, v.z * s);
  }
  geo.computeVertexNormals();
  smoothGeoCache.set(seed, geo);
  return geo;
}

interface Vol {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

/** Radius of ellipsoid `vol` along the unit direction (dx, dy, dz). */
function volRadius(vol: Vol, dx: number, dy: number, dz: number): number {
  return (
    1 /
    Math.sqrt((dx / vol.rx) ** 2 + (dy / vol.ry) ** 2 + (dz / vol.rz) ** 2)
  );
}

/**
 * Interior depth core (fifth pass): a smooth dark-green volume at
 * 0.82x inside every canopy, so any gap between the painted outer
 * volumes reads as shadowed interior foliage, never as hollow.
 */
const CANOPY_CORE_COLOR = "#1e3a17";
function addCanopyCore(
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): void {
  const core = new THREE.Mesh(smoothBlobGeo(seed + 31), mat(CANOPY_CORE_COLOR, 1));
  core.position.set(x, y, z);
  core.scale.set(rx * 0.82, ry * 0.82, rz * 0.82);
  g.add(core);
}

/** One smooth watercolor-skinned canopy volume (an ellipsoid). */
function addCanopyVol(
  g: THREE.Group,
  vol: Vol,
  tint: string,
  seed: number,
): void {
  addCanopyCore(g, vol.cx, vol.cy, vol.cz, vol.rx, vol.ry, vol.rz, seed);
  const m = new THREE.Mesh(
    smoothBlobGeo(seed),
    foliageMat(tint, foliageRep((vol.rx + vol.rz) / 2)),
  );
  m.position.set(vol.cx, vol.cy, vol.cz);
  m.scale.set(vol.rx, vol.ry, vol.rz);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
}

/**
 * Smooth watercolor-skinned canopy for the non-rose leafy builders
 * — same treatment as the roses, shaped like the old low-poly
 * `canopy()` helper (a sphere squashed vertically).
 */
function texCanopy(
  r: number,
  x = 0,
  y = 0,
  z = 0,
  squash = 0.78,
  seed = 7,
): THREE.Group {
  const g = new THREE.Group();
  addCanopyCore(g, x, y, z, r, r * squash, r, seed);
  const m = new THREE.Mesh(
    smoothBlobGeo(seed),
    foliageMat(
      FOLIAGE_TINTS[Math.abs(seed) % FOLIAGE_TINTS.length]!,
      foliageRep(r),
    ),
  );
  m.position.set(x, y, z);
  m.scale.set(r, r * squash, r);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return g;
}

interface BloomSpot {
  x: number;
  y: number;
  z: number;
  /** Center of the volume the spot was sampled on (for sinking). */
  cx: number;
  cy: number;
  cz: number;
}

/**
 * `count` spots on the surface of `vols`, spread over the whole
 * visible surface with only a mild top bias (sixth pass — the old
 * strong top bias piled every bloom on the crown). With
 * `clusters` > 0 the spots group into sprays around a few anchor
 * directions (floribunda / grandiflora).
 */
function surfaceSpots(
  vols: Vol[],
  count: number,
  seed: number,
  clusters = 0,
): BloomSpot[] {
  const rand = mulberry32(seed);
  const weights = vols.map((v) => v.rx * v.rz);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const pickVol = (): Vol => {
    let pick = rand() * totalW;
    for (let k = 0; k < vols.length; k++) {
      pick -= weights[k]!;
      if (pick <= 0) return vols[k]!;
    }
    return vols[vols.length - 1]!;
  };
  const sampleDir = (biasUp: number): [number, number, number] => {
    const theta = rand() * Math.PI * 2;
    const dy = -0.3 + 1.3 * Math.pow(rand(), 1 - biasUp * 0.5);
    const s = Math.sqrt(Math.max(0, 1 - dy * dy));
    return [Math.cos(theta) * s, dy, Math.sin(theta) * s];
  };
  const spotAt = (vol: Vol, dir: [number, number, number]): BloomSpot => {
    const rr = volRadius(vol, dir[0], dir[1], dir[2]);
    return {
      x: vol.cx + dir[0] * rr,
      y: vol.cy + dir[1] * rr,
      z: vol.cz + dir[2] * rr,
      cx: vol.cx,
      cy: vol.cy,
      cz: vol.cz,
    };
  };
  const spots: BloomSpot[] = [];
  if (clusters > 0) {
    const per = Math.ceil(count / clusters);
    for (let c = 0; c < clusters && spots.length < count; c++) {
      const vol = pickVol();
      const anchor = sampleDir(0.6);
      for (let i = 0; i < per && spots.length < count; i++) {
        const dir = new THREE.Vector3(
          anchor[0] + (rand() - 0.5) * 0.55,
          Math.max(-0.1, anchor[1] + (rand() - 0.5) * 0.55),
          anchor[2] + (rand() - 0.5) * 0.55,
        ).normalize();
        spots.push(spotAt(vol, [dir.x, dir.y, dir.z]));
      }
    }
  }
  while (spots.length < count) {
    spots.push(spotAt(pickVol(), sampleDir(0.35)));
  }
  return spots;
}

const bloomGeoCache = new Map<number, THREE.SphereGeometry>();
function bloomGeo(size: number): THREE.SphereGeometry {
  const key = Math.round(size * 100);
  let geo = bloomGeoCache.get(key);
  if (!geo) {
    geo = new THREE.SphereGeometry(size / 2, 20, 14);
    bloomGeoCache.set(key, geo);
  }
  return geo;
}

/**
 * Pins `count` rose heads onto the canopy volumes: each is a
 * smooth squashed sphere wearing a single painted rose
 * (ROSE_SINGLE_TEX), tinted with the variety's bloom color
 * (bloom2 every third head), randomly rotated so the painted
 * roses vary head to head. No separate center cup — the
 * painting has its own centers.
 */
function placeBlooms(
  g: THREE.Group,
  vols: Vol[],
  count: number,
  size: number,
  bloom: string,
  bloom2: string | undefined,
  seed: number,
  clusters = 0,
) {
  const rand = mulberry32(seed + 101);
  const spots = surfaceSpots(vols, count, seed + 77, clusters);
  spots.forEach((s, k) => {
    const m = new THREE.Mesh(
      bloomGeo(size),
      roseMat(bloom2 && k % 3 === 2 ? bloom2 : bloom),
    );
    // Sixth pass: nestle each head ~30% of its squashed height
    // INTO the canopy, pulled toward the volume's center along
    // the surface direction, so blooms sit in the foliage
    // instead of perched on it like potatoes.
    const sink = size * 0.6 * 0.3;
    const nx = s.x - s.cx;
    const ny = s.y - s.cy;
    const nz = s.z - s.cz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    m.position.set(
      s.x - (nx / nl) * sink,
      s.y - (ny / nl) * sink,
      s.z - (nz / nl) * sink,
    );
    m.scale.set(1, 0.6, 1);
    m.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    m.castShadow = false;
    g.add(m);
  });
}

const CANE_C = "#6f4b2c";

/** One cane: a thin cylinder from a base point to a top point. */
function cane(
  g: THREE.Group,
  x0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  r = 0.04,
) {
  const a = new THREE.Vector3(x0, 0, z0);
  const b = new THREE.Vector3(x1, y1, z1);
  const m = mesh(
    new THREE.CylinderGeometry(r * 0.8, r, a.distanceTo(b), 5),
    CANE_C,
  );
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.sub(a).normalize(),
  );
  g.add(m);
}

/** A splayed fan of canes rising from the base into the canopy. */
function canes(
  g: THREE.Group,
  count: number,
  topY: number,
  topSpread: number,
  seed: number,
) {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.6;
    const ts = topSpread * (0.45 + rand() * 0.55);
    cane(
      g,
      Math.cos(a) * 0.09,
      Math.sin(a) * 0.09,
      Math.cos(a) * ts,
      topY,
      Math.sin(a) * ts,
      0.035 + rand() * 0.015,
    );
  }
}

type RoseKind = "ht" | "fl" | "gf" | "sh" | "gc" | "tr" | "cl";

function buildRose(
  g: THREE.Group,
  kind: RoseKind,
  d: number,
  H: number,
  bloom: string,
  bloom2: string | undefined,
  seed: number,
) {
  const R = d / 2;
  const tint = FOLIAGE_TINTS[Math.abs(seed) % FOLIAGE_TINTS.length]!;

  if (kind === "cl") {
    // Trellis: two posts + an arched top, canes climbing it (all
    // kept from the previous build) — the foliage is now smooth
    // watercolor-skinned clusters along the arch and posts, with
    // blooms on their surfaces.
    const archR = Math.max(0.6, d / 2 - 0.15);
    const postH = Math.max(0.5, H - archR);
    for (const side of [-1, 1]) {
      g.add(
        mesh(
          new THREE.CylinderGeometry(0.055, 0.055, postH, 6),
          FRAME_C,
          side * archR,
          postH / 2,
          0,
        ),
      );
    }
    g.add(
      mesh(new THREE.TorusGeometry(archR, 0.055, 6, 24, Math.PI), FRAME_C, 0, postH, 0),
    );
    // Canes from the bases up onto the arch.
    cane(g, -archR * 0.95, 0.07, Math.cos(Math.PI * 0.28) * archR, postH + Math.sin(Math.PI * 0.28) * archR, 0, 0.04);
    cane(g, archR * 0.95, -0.07, Math.cos(Math.PI * 0.72) * archR, postH + Math.sin(Math.PI * 0.72) * archR, 0, 0.04);
    cane(g, -archR * 0.95, -0.07, Math.cos(Math.PI * 0.45) * archR, postH + Math.sin(Math.PI * 0.45) * archR, 0, 0.035);
    cane(g, archR * 0.95, 0.07, Math.cos(Math.PI * 0.55) * archR, postH + Math.sin(Math.PI * 0.55) * archR, 0, 0.035);

    const tubeR = Math.min(0.6, Math.max(0.28, d / 8)) * 1.5;
    const vols: Vol[] = [];
    const nArch = 9;
    for (let i = 0; i < nArch; i++) {
      const a = (Math.PI * (i + 0.5)) / nArch;
      vols.push({
        cx: Math.cos(a) * archR,
        cy: postH + Math.sin(a) * archR,
        cz: 0,
        rx: tubeR,
        ry: tubeR,
        rz: tubeR,
      });
    }
    for (const side of [-1, 1]) {
      vols.push({
        cx: side * archR,
        cy: postH * 0.5,
        cz: 0,
        rx: tubeR * 0.9,
        ry: Math.max(tubeR, postH * 0.55),
        rz: tubeR * 0.9,
      });
    }
    vols.forEach((vol, i) => addCanopyVol(g, vol, tint, seed + 5 + i * 3));
    placeBlooms(g, vols, 15, 0.3, bloom, bloom2, seed + 11);
    return;
  }

  if (kind === "gc") {
    // Groundcover: a low, wide mat hugging the ground (no canes —
    // a mat is correct), one smooth textured volume, blooms
    // across its top.
    const vol: Vol = { cx: 0, cy: H * 0.48, cz: 0, rx: R * 0.98, ry: H * 0.48, rz: R * 0.98 };
    addCanopyVol(g, vol, tint, seed + 5);
    placeBlooms(g, [vol], 20, 0.22, bloom, bloom2, seed + 11);
    return;
  }

  // Bush forms: canopy volume in the upper part of the plant, held
  // off the ground by canes (or, for the tree rose, a trunk).
  let underside: number;
  let bloomCount: number;
  let bloomSize: number;
  let bloomClusters = 0;
  let caneCount = 6;
  if (kind === "ht") {
    underside = 0.42; bloomCount = 8; bloomSize = 0.42;
  } else if (kind === "fl") {
    underside = 0.3; bloomCount = 20; bloomSize = 0.3; bloomClusters = 5; caneCount = 5;
  } else if (kind === "gf") {
    underside = 0.45; bloomCount = 12; bloomSize = 0.4; bloomClusters = 4;
  } else if (kind === "sh") {
    underside = 0.35; bloomCount = 20; bloomSize = 0.3;
  } else {
    underside = 0.58; bloomCount = 15; bloomSize = 0.3; // tr
  }
  const caneTop = underside * H * 1.25;

  const ry = ((1 - underside) / 2) * H;
  const vol: Vol = {
    cx: 0,
    cy: underside * H + ry,
    cz: 0,
    rx: R * 0.95,
    ry,
    rz: R * 0.95,
  };
  const vols =
    kind === "sh"
      ? [
          vol,
          { cx: -R * 0.42, cy: vol.cy - H * 0.06, cz: R * 0.15, rx: R * 0.6, ry: ry * 0.78, rz: R * 0.6 },
          { cx: R * 0.42, cy: vol.cy - H * 0.06, cz: -R * 0.15, rx: R * 0.6, ry: ry * 0.78, rz: R * 0.6 },
        ]
      : [vol];

  if (kind === "tr") {
    // One straight trunk to the canopy ball.
    g.add(
      mesh(
        new THREE.CylinderGeometry(0.05, 0.075, underside * H, 7),
        "#6b4a2f",
        0,
        (underside * H) / 2,
        0,
      ),
    );
  } else {
    canes(g, caneCount, caneTop, vol.rx * 0.5, seed + 3);
  }
  vols.forEach((v2, i) => addCanopyVol(g, v2, tint, seed + 5 + i * 3));
  placeBlooms(g, vols, bloomCount, bloomSize, bloom, bloom2, seed + 11, bloomClusters);
}


function buildPlant(plantType: string): THREE.Group {
  const def = plantByType(plantType);
  const g = new THREE.Group();
  const d = def.diameter;
  // Rose metadata (present on rose defs only): mature height from the
  // plan cards rides in def.h, and the bloom colors tint the model's
  // blossoms. The seed varies the bloom scatter per variety.
  const hgt = def.h ?? 3.5;
  const bloom = def.bloom ?? "#c93a4a";
  const bloom2 = def.bloom2;
  const seed = [...plantType].reduce((a, c) => a + c.charCodeAt(0), 11);
  switch (def.icon) {
    case "shadeTree": {
      g.add(trunk(3.6, 0.3, 0.46));
      g.add(texCanopy(4.6, 0, 6.4, 0, 0.78, seed));
      g.add(texCanopy(3.1, 2.7, 5.3, 1.5, 0.78, seed + 1));
      g.add(texCanopy(2.9, -2.9, 5.5, -1.3, 0.78, seed + 2));
      break;
    }
    case "fruitTree": {
      g.add(trunk(3.1));
      g.add(texCanopy(3.9, 0, 5.4, 0, 0.78, seed));
      dots(g, 0, 5.4, 0, 3.9, "#d96f32", 0.3, 7, 41);
      break;
    }
    case "grapeVine": {
      for (const side of [-1, 1]) {
        g.add(
          mesh(
            new THREE.CylinderGeometry(0.09, 0.09, 2.3, 6),
            "#7a6248",
            side * 2.4,
            1.15,
            0,
          ),
        );
      }
      const bar = mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 5, 6),
        "#7a6248",
        0,
        2.15,
        0,
      );
      bar.rotation.z = Math.PI / 2;
      g.add(bar);
      const hedge = canopy(1, "#3a7d33", 0, 1.55, 0);
      hedge.scale.set(2.9, 0.95, 1.05);
      g.add(hedge);
      break;
    }
    case "berryBush": {
      g.add(texCanopy(d / 2, 0, d / 2 + 0.35, 0, 0.78, seed));
      dots(g, 0, d / 2 + 0.35, 0, d / 2, "#5b3a8a", 0.17, 8, 97);
      break;
    }
    case "roseHybridTea": {
      buildRose(g, "ht", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseFloribunda": {
      buildRose(g, "fl", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseGrandiflora": {
      buildRose(g, "gf", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseClimber": {
      buildRose(g, "cl", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseShrub": {
      buildRose(g, "sh", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseGroundcover": {
      buildRose(g, "gc", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "roseTree": {
      buildRose(g, "tr", d, hgt, bloom, bloom2, seed);
      break;
    }
    case "shrub": {
      g.add(texCanopy(d / 2, 0, d / 2 + 0.3, 0, 0.78, seed));
      break;
    }
    case "squash":
    case "cucumber": {
      const mound = canopy(d / 2, "#4c8a36", 0, 0.42, 0, 0.34);
      g.add(mound);
      g.add(canopy(d / 4, "#57a047", d / 4, 0.5, d / 5, 0.4));
      break;
    }
    case "tomato": {
      g.add(canopy(0.88, "#3a7d33", 0, 0.85, 0, 0.85));
      dots(g, 0, 0.85, 0, 0.88, "#c93a2e", 0.16, 6, 23);
      break;
    }
    case "pepper": {
      g.add(canopy(0.62, "#3f8a36", 0, 0.62, 0, 0.9));
      dots(g, 0, 0.62, 0, 0.62, "#d96f32", 0.11, 4, 31);
      break;
    }
    case "sunflower": {
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.7, 6), "#4c8a36", 0, 1.35, 0));
      const head = mesh(new THREE.SphereGeometry(0.55, 10, 8), "#e8b93a", 0, 2.85, 0);
      head.scale.z = 0.4;
      g.add(head);
      const center = mesh(new THREE.SphereGeometry(0.3, 8, 6), "#5a3d27", 0, 2.85, 0.14);
      center.scale.z = 0.4;
      g.add(center);
      break;
    }
    case "corn": {
      for (const [ox, oz] of [
        [0, 0],
        [0.42, 0.2],
        [-0.38, 0.28],
      ] as const) {
        g.add(
          mesh(
            new THREE.CylinderGeometry(0.045, 0.06, 3.3, 5),
            "#6f9c3a",
            ox,
            1.65,
            oz,
          ),
        );
        g.add(canopy(0.34, "#83ae48", ox, 3.35, oz, 1.15));
      }
      break;
    }
    case "flower": {
      g.add(canopy(0.42, "#47913c", 0, 0.36, 0, 0.8));
      dots(g, 0, 0.48, 0, 0.45, "#c95d8a", 0.13, 6, 71);
      break;
    }
    case "herb": {
      g.add(mesh(new THREE.ConeGeometry(0.5, 0.85, 8), "#47913c", 0, 0.42, 0));
      g.add(canopy(0.3, "#57a047", 0, 0.8, 0, 0.8));
      break;
    }
    case "bloomShrub": {
      g.add(texCanopy(d / 2, 0, d / 2 + 0.3, 0, 0.78, seed));
      dots(g, 0, d / 2 + 0.3, 0, d / 2, "#ece7da", 0.17, 8, 61);
      break;
    }
    case "grass": {
      const h = Math.max(1.6, d * 0.9);
      g.add(canopy(d / 2.6, "#557d31", 0, 0.3, 0, 0.5));
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const blade = mesh(
          new THREE.ConeGeometry(0.09, h, 5),
          k % 2 ? "#67963c" : "#598636",
          Math.cos(a) * d * 0.16,
          h / 2,
          Math.sin(a) * d * 0.16,
        );
        blade.rotation.set(Math.sin(a) * 0.38, 0, -Math.cos(a) * 0.38);
        g.add(blade);
      }
      g.add(mesh(new THREE.ConeGeometry(0.1, h * 1.15, 5), "#67963c", 0, (h * 1.15) / 2, 0));
      break;
    }
    case "evergreen": {
      const h = Math.max(1.8, d * 1.1);
      g.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.7, 6), "#5a4230", 0, 0.35, 0));
      g.add(mesh(new THREE.ConeGeometry(d / 2, h * 0.62, 8), "#2c5a2e", 0, 0.5 + h * 0.31, 0));
      g.add(mesh(new THREE.ConeGeometry(d / 3.2, h * 0.5, 8), "#336633", 0, 0.5 + h * 0.62, 0));
      break;
    }
    case "palm": {
      g.add(mesh(new THREE.CylinderGeometry(0.14, 0.22, 4.4, 7), "#7a6248", 0, 2.2, 0));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const frond = canopy(
          1.5,
          k % 2 ? "#3f8a3a" : "#357a32",
          Math.cos(a) * 1.35,
          4.75,
          Math.sin(a) * 1.35,
          0.3,
        );
        frond.scale.x = 1.5;
        g.add(frond);
      }
      g.add(canopy(0.7, "#478f3e", 0, 4.45, 0, 0.7));
      break;
    }
    case "cactus": {
      g.add(mesh(new THREE.CylinderGeometry(0.62, 0.45, 0.7, 10), "#a15c38", 0, 0.35, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.26, 0.3, 1.7, 8), "#3e7d3a", 0, 1.55, 0));
      g.add(mesh(new THREE.SphereGeometry(0.26, 8, 6), "#3e7d3a", 0, 2.4, 0));
      const arm = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.8, 6), "#3e7d3a", 0.42, 1.55, 0);
      g.add(arm);
      break;
    }
    case "aloe": {
      g.add(mesh(new THREE.CylinderGeometry(0.55, 0.4, 0.6, 10), "#a15c38", 0, 0.3, 0));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const leaf = mesh(
          new THREE.ConeGeometry(0.13, 1.05, 5),
          k % 2 ? "#4d8a52" : "#437a47",
          Math.cos(a) * 0.22,
          0.95,
          Math.sin(a) * 0.22,
        );
        leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        g.add(leaf);
      }
      g.add(mesh(new THREE.ConeGeometry(0.14, 1.25, 5), "#4d8a52", 0, 1.1, 0));
      break;
    }
    case "fern": {
      g.add(canopy(0.5, "#2f7031", 0, 0.28, 0, 0.55));
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const frond = mesh(
          new THREE.ConeGeometry(0.07, 1.5, 4),
          k % 2 ? "#3c8540" : "#347a38",
          Math.cos(a) * 0.3,
          0.62,
          Math.sin(a) * 0.3,
        );
        frond.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
        g.add(frond);
      }
      break;
    }
    case "board": {
      g.add(boardMesh(def.w ?? 4));
      break;
    }
    case "paver": {
      g.add(paverMesh(def.w ?? 0.65));
      break;
    }
    case "uShape": {
      g.add(buildUShape());
      break;
    }
    case "archTrellis": {
      g.add(buildArchTrellis());
      break;
    }
    case "brickRing": {
      g.add(buildBrickRing());
      break;
    }
    case "lightPole": {
      g.add(buildLightPole(hgt));
      break;
    }
    default: {
      g.add(canopy(Math.max(0.5, d / 2), "#3e7a2e", 0, d / 2 + 0.3, 0));
    }
  }
  return g;
}

// --- the view ---------------------------------------------------------------

export function Yard3D({
  placements,
  terrain,
  wires,
  bg,
}: {
  placements: PlacementLike[];
  terrain: TerrainLike[];
  wires: WireLike[];
  bg: "dirt" | "photo";
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // Orbit state lives in refs — drags never re-render React.
  const orbitRef = useRef<OrbitState>({
    az: 0.6,
    el: 0.72,
    dist: 235,
    tx: 78,
    tz: -67.5,
  });
  // Render-on-demand flag: set by anything that can change what the
  // camera sees (orbit gestures, wheel, resize, scene build). The
  // render loop draws a frame only while this is set — an idle 3D
  // view renders NOTHING. The previous build redrew the full scene
  // (shadow-mapped, tone-mapped, at up to 2x device pixel ratio) on
  // every animation frame forever; on the user's phone that sustained
  // full-throttle GPU load is what locked the app up.
  const dirtyRef = useRef(true);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  // Two-finger session: previous finger separation (pinch → zoom),
  // previous finger-pair angle (twist → azimuth spin), and previous
  // pair midpoint height (vertical pair movement → elevation).
  const pinchRef = useRef<{ dist: number; angle: number; my: number } | null>(
    null,
  );
  // One-finger ground-grab session: the world ground point (x, z)
  // the finger grabbed at drag start. Every move shifts the target
  // by (grabbed − current under the finger), pinning that point
  // under the finger for the whole drag.
  const grabRef = useRef<{ id: number; x: number; z: number } | null>(null);
  // Pointers still down after their two-finger partner lifted: inert
  // until they lift, so a leftover finger can never resume a pan
  // (or anything else) mid-gesture.
  const inertRef = useRef(new Set<number>());
  // The live three.js camera, published by the scene effect so the
  // gesture layer can unproject finger positions onto the ground.
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setFailed("3D isn’t available on this device.");
      return;
    }
    let disposed = false;
    let raf = 0;
    const scene = new THREE.Scene();
    // Fifth pass: the sky is the sunset over Jonathan's own yard
    // (the supplied photo, SUNSET_TEX). The dusky plum is both the
    // pre-load background and the fog color — fog distances stay
    // 420-950 so the lot itself stays clear and only the far
    // surround fades into the evening.
    scene.background = new THREE.Color("#2a1e2e");
    scene.fog = new THREE.Fog("#2a1e2e", 420, 950);
    const sunsetTex = new THREE.TextureLoader().load(SUNSET_TEX, () => {
      dirtyRef.current = true;
    });
    sunsetTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = sunsetTex;

    // Near plane at 0.1 ft: the orbit distance now goes down to
    // 3.5 ft (zoom way in on a single bush) without clipping.
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2200);
    cameraRef.current = camera;

    // The plant paintings sample at the renderer's maximum
    // anisotropy; this must land before the first scene build so
    // every texture (and per-canopy clone) picks it up.
    setPlantAnisotropy(renderer.capabilities.getMaxAnisotropy());

    // Start the watercolor paintings loading; when they arrive,
    // draw a frame so the textured skins show.
    ensurePlantTextures(() => {
      dirtyRef.current = true;
    });

    scene.add(new THREE.HemisphereLight("#d8ecff", "#54432a", 0.85));
    const sun = new THREE.DirectionalLight("#fff2d8", 1.7);
    sun.position.set(150, 150, -140);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -170;
    sun.shadow.camera.right = 170;
    sun.shadow.camera.top = 170;
    sun.shadow.camera.bottom = -170;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 520;
    sun.target.position.set(78, 0, -67.5);
    scene.add(sun, sun.target);

    // Surround: one big dark plane so no void shows at the lot's edge.
    const surround = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      mat("#171008", 1),
    );
    surround.rotation.x = -Math.PI / 2;
    surround.position.set(78, -0.08, -67.5);
    surround.receiveShadow = true;
    scene.add(surround);

    // The live ground canvas/texture and the photo it was built
    // with, so terrain paintings that arrive after the build can
    // repaint the ground in place (see ensureTerrainImages below).
    let groundCanvas: HTMLCanvasElement | null = null;
    let groundTexLive: THREE.CanvasTexture | null = null;
    let builtPhoto: HTMLImageElement | null = null;

    const buildScene = (photo: HTMLImageElement | null) => {
      if (disposed) return;
      builtPhoto = photo;
      // Ground: the lot polygon with the canvas ground texture.
      const shape = new THREE.Shape();
      LOT.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();
      const groundGeo = new THREE.ShapeGeometry(shape);
      groundGeo.rotateX(-Math.PI / 2);
      groundCanvas = buildGroundCanvas(bg, terrain, photo);
      const groundTex = new THREE.CanvasTexture(groundCanvas);
      groundTexLive = groundTex;
      groundTex.colorSpace = THREE.SRGBColorSpace;
      groundTex.repeat.set(1 / WORLD_W, 1 / WORLD_H);
      groundTex.anisotropy = Math.min(
        8,
        renderer.capabilities.getMaxAnisotropy(),
      );
      const ground = new THREE.Mesh(
        groundGeo,
        new THREE.MeshStandardMaterial({
          map: groundTex,
          roughness: 1,
          metalness: 0,
        }),
      );
      ground.receiveShadow = true;
      scene.add(ground);

      // Lot outline as an edge line just above the ground.
      const edgePts = LOT.map(
        ([x, y]) => new THREE.Vector3(x, 0.07, -y),
      );
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(edgePts),
        new THREE.LineBasicMaterial({ color: "#f2e8cf" }),
      );
      scene.add(edge);

      // Placed components at their real footprint / position / rotation.
      for (const p of placements) {
        const obj = buildPlant(p.plantType);
        obj.position.set(p.x, 0, -p.y);
        obj.rotation.y = (-p.rot * Math.PI) / 180;
        scene.add(obj);
      }

      // String-light wires strung between their endpoints.
      for (const w of wires) {
        scene.add(buildWire(w));
      }
    };

    let built = false;
    const buildOnce = (photo: HTMLImageElement | null) => {
      if (built || disposed) return;
      built = true;
      buildScene(photo);
      dirtyRef.current = true;
    };
    let photoImg: HTMLImageElement | null = null;
    let photoTimer: ReturnType<typeof setTimeout> | null = null;
    if (bg === "photo") {
      const img = new Image();
      photoImg = img;
      img.src = aerialUrl;
      if (img.complete && img.naturalWidth > 0) {
        buildOnce(img);
      } else {
        img.onload = () => buildOnce(img);
        img.onerror = () => buildOnce(null);
        // Never hang the scene on the photo: build without it shortly.
        photoTimer = setTimeout(() => buildOnce(null), 2500);
      }
    } else {
      buildOnce(null);
    }

    // Terrain paintings load async: each arrival repaints the ground
    // canvas with whatever paintings are ready (buildGroundCanvas
    // falls back to flat color for the rest) and flags a redraw.
    ensureTerrainImages(() => {
      if (disposed || !groundCanvas || !groundTexLive) return;
      const fresh = buildGroundCanvas(bg, terrain, builtPhoto);
      const g2 = groundCanvas.getContext("2d");
      if (!g2) return;
      g2.clearRect(0, 0, groundCanvas.width, groundCanvas.height);
      g2.drawImage(fresh, 0, 0);
      groundTexLive.needsUpdate = true;
      dirtyRef.current = true;
    });

    // Pixel ratio capped at 1.5: at a phone's full 2-3x ratio the
    // fragment cost of this scene quadruples for no visible gain.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    mount.appendChild(renderer.domElement);

    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dirtyRef.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // Render ON DEMAND: the loop wakes every frame but only draws
    // while the dirty flag is set (a gesture moved the camera, the
    // scene was built, or the viewport resized). An idle 3D view
    // costs no GPU, so it can sit open indefinitely without heating
    // the phone or starving the UI thread.
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const o = orbitRef.current;
      placeCamera(camera, o);
      // Publish the live camera state on the mount element so the
      // gesture contract is observable: a one-finger drag must move
      // tx/tz with az/el bit-for-bit unchanged, a twist must move
      // az, and a pinch must move dist.
      mount.dataset.az = String(o.az);
      mount.dataset.el = String(o.el);
      mount.dataset.dist = String(o.dist);
      mount.dataset.tx = String(o.tx);
      mount.dataset.tz = String(o.tz);
      // Also publish the PROJECTED SCREEN position (client
      // coordinates) of a fixed ground landmark — plan (78 E,
      // 67.5 N), the middle of the lot — so the pan contract can be
      // proven in screen space: after a one-finger drag, the
      // landmark must have moved WITH the finger by the drag
      // distance, in whatever direction the finger went, at any
      // azimuth.
      const lp = new THREE.Vector3(78, 0, -67.5).project(camera);
      const rect = renderer.domElement.getBoundingClientRect();
      mount.dataset.lx = String(rect.left + ((lp.x + 1) / 2) * rect.width);
      mount.dataset.ly = String(rect.top + ((1 - lp.y) / 2) * rect.height);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      if (cameraRef.current === camera) cameraRef.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (photoTimer != null) clearTimeout(photoTimer);
      if (photoImg) {
        photoImg.onload = null;
        photoImg.onerror = null;
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          const m = obj.material;
          if (m instanceof THREE.MeshStandardMaterial && m.map) {
            m.map.dispose();
            m.dispose();
          } else if (m instanceof THREE.LineBasicMaterial) {
            m.dispose();
          }
        }
      });
      renderer.dispose();
      // Release the WebGL context NOW, not at GC: browsers cap the
      // number of live contexts, and Top<->3D switching must never
      // accumulate them until context creation starts failing.
      renderer.forceContextLoss();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // Rebuild when the underlying plan data or background changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, terrain, wires, bg]);

  // --- camera gestures (look only — nothing here edits the plan) ----------
  // REWRITTEN FROM ZERO (2026-11-28). The previous implementation
  // decomposed every one-finger move into camera-axis components
  // with a hand-tuned scale (dist / 620) and hand-chosen signs; the
  // vertical direction was reported backwards three times and two
  // sign flips failed to fix it on the user's phone. That approach
  // is ABANDONED — no axis decomposition, no signs, no scale factor.
  //
  // The new model is GROUND-GRAB. At drag start the finger's screen
  // position is unprojected onto the ground plane (y = 0); that
  // world point is the grab. On every move the camera target shifts
  // by (grabbed point − ground point now under the finger). Because
  // the camera position is derived from the target, the shift moves
  // the camera by the same vector, which puts the grabbed point
  // exactly back under the finger — the ground follows the finger
  // in every direction, at any azimuth and elevation, BY
  // CONSTRUCTION. There is nothing left that could be backwards.
  //
  // Input path: native listeners on the mount element — the same
  // proven path as the Top view (native pointerdown / move / up /
  // cancel, a non-passive touchmove preventDefault barrier, and
  // touch-action: none on the element), so real touch on the phone
  // takes the identical route the tests drive.
  //
  // The app-wide gesture law holds: the one-finger path has NO
  // write to az / el / dist at all. Rotation exists solely in the
  // two-finger branch (twist → azimuth, vertical pair movement →
  // elevation), alongside pinch zoom.
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    // Touch-delivery barrier, identical to the Top view's: even in
    // a WebView that mishandles touch-action, a touchmove starting
    // here is default-prevented, so no ancestor scroller can claim
    // the drag. preventDefault on touchmove does not block pointer
    // event delivery.
    const blockScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    el.addEventListener("touchmove", blockScroll, { passive: false });

    // Ground point under a client position, measured against the
    // CURRENT orbit state: the camera is synced from the orbit
    // before unprojecting, so a move is never measured against a
    // stale rendered frame.
    const currentGround = (clientX: number, clientY: number) => {
      const camera = cameraRef.current;
      if (!camera) return null;
      placeCamera(camera, orbitRef.current);
      return groundPointAt(camera, el, clientX, clientY);
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Capture is a delivery aid only; the gesture works without.
      }
      inertRef.current.delete(e.pointerId);
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...pointersRef.current.values()];
      if (pts.length === 2) {
        // Second finger down: any one-finger grab is abandoned on
        // the spot — the gesture now belongs to the two-finger
        // controls, and the pan can never resume under one finger.
        grabRef.current = null;
        const [a, b] = pts as [
          { x: number; y: number },
          { x: number; y: number },
        ];
        pinchRef.current = {
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          angle: Math.atan2(b.y - a.y, b.x - a.x),
          my: (a.y + b.y) / 2,
        };
      } else if (pts.length === 1) {
        const gp = currentGround(e.clientX, e.clientY);
        grabRef.current = gp
          ? { id: e.pointerId, x: gp.x, z: gp.z }
          : null;
      } else {
        // Three or more fingers: no session survives.
        grabRef.current = null;
        pinchRef.current = null;
      }
    };

    const move = (e: PointerEvent) => {
      const prev = pointersRef.current.get(e.pointerId);
      if (!prev) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const o = orbitRef.current;

      if (pointersRef.current.size === 2 && pinchRef.current) {
        const [a, b] = [...pointersRef.current.values()] as [
          { x: number; y: number },
          { x: number; y: number },
        ];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const my = (a.y + b.y) / 2;
        const p = pinchRef.current;
        // Pinch zooms (1–600 ft range — down to a single bloom
        // filling the screen).
        if (p.dist > 0 && dist > 0) {
          // Zoom gain (Jonathan, 2026-11-28): ratio squared, same as
          // the Top view — 1:1 pinch travel was far too slow.
          o.dist = Math.min(600, Math.max(1.0, o.dist * Math.pow(p.dist / dist, 2)));
        }
        // Twist spins the azimuth — the ONLY azimuth write in the
        // 3D view. CONVENTION (same grab-the-world law as the Top
        // view's twist and the ground-grab pan, DO NOT FLIP): the
        // world follows the fingers. A clockwise finger twist
        // (dAngle > 0 in screen atan2, y-down) must turn the ground
        // clockwise on screen — a landmark above the screen center
        // moves rightward. Projecting a ground landmark through
        // placeCamera: its screen offset from the target is
        // proportional to (sin az, sin el · cos az), so INCREASING
        // az moves an above-center landmark rightward — clockwise.
        // Hence az += dAngle. (The previous build had az -= dAngle,
        // which turned the world against the fingers.)
        let dAngle = angle - p.angle;
        if (dAngle > Math.PI) dAngle -= Math.PI * 2;
        if (dAngle < -Math.PI) dAngle += Math.PI * 2;
        o.az += dAngle;
        // Vertical movement of the pair tilts the elevation,
        // clamped so the camera never goes level with or under
        // the ground.
        o.el = Math.min(1.38, Math.max(0.16, o.el + (my - p.my) * 0.005));
        pinchRef.current = { dist, angle, my };
        dirtyRef.current = true;
        return;
      }

      if (pointersRef.current.size === 1) {
        // ONE FINGER = GROUND-GRAB PAN, full stop.
        const grab = grabRef.current;
        if (!grab || grab.id !== e.pointerId) return;
        if (inertRef.current.has(e.pointerId)) return;
        const gp = currentGround(e.clientX, e.clientY);
        if (!gp) return;
        o.tx = Math.min(230, Math.max(-50, o.tx + (grab.x - gp.x)));
        o.tz = Math.min(50, Math.max(-200, o.tz + (grab.z - gp.z)));
        dirtyRef.current = true;
      }
    };

    const end = (e: PointerEvent) => {
      const wasTwo = pointersRef.current.size === 2;
      pointersRef.current.delete(e.pointerId);
      inertRef.current.delete(e.pointerId);
      if (grabRef.current?.id === e.pointerId) grabRef.current = null;
      if (pointersRef.current.size < 2) pinchRef.current = null;
      if (wasTwo && pointersRef.current.size === 1) {
        // The surviving finger of a finished two-finger gesture is
        // inert until it lifts: it must not resume the pan its
        // partner's arrival interrupted.
        const [remaining] = [...pointersRef.current.keys()];
        if (remaining !== undefined) inertRef.current.add(remaining);
        grabRef.current = null;
      }
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbitRef.current;
      o.dist = Math.min(
        600,
        Math.max(1.0, o.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12)),
      );
      dirtyRef.current = true;
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("touchmove", blockScroll);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("wheel", wheel);
    };
  }, []);

  if (failed) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#0d0d0d]">
        <p className="px-4 text-center text-xs text-[#e0a49a]">{failed}</p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="absolute inset-0"
      style={{ touchAction: "none", cursor: "grab" }}
      role="img"
      aria-label="3D view of the yard plan"
    />
  );
}
