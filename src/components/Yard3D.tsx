// 3D isometric view of the yard — LOOK ONLY. Placement and every other
// edit happen in the Top view (the Room Planner's rule: place in the top
// view, view in 3D). This component reads the same saved placements and
// painted terrain the Top view uses and renders them in three.js:
//
// - Ground: the lot polygon — in Dirt mode wearing the dirt
//   painting as a real repeating texture at world scale, in Photo
//   mode the registered aerial photo draped from a canvas. Painted
//   terrain tiles are real textured geometry laid over the ground
//   (one merged mesh per terrain type, world-scale UVs), at the
//   same 55% translucency over the photo the Top view uses.
// - Every placed component at its real footprint, position, and
//   rotation: plants as loaded GLB models (tenth pass — real
//   high-fidelity models per kind, fitted to each def's diameter /
//   height; see the plant-system section below), 2x6 Boards as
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
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  plantByType,
  brickRingCount,
  BRICK_RING_WALL,
  BRICK_RING_HEIGHT,
  BRICK_RING_MULCH_TOP,
  BED_PIECE_EDGES,
  BED_PIECE_CORNERS,
  BED_PAVER_SIZE,
  BED_BOARD_LENGTH,
  type BedCornerName,
  type BedPieceKind,
  type PlantDef,
} from "./plants";
import {
  CONCRETE_TEX,
  SUNSET_TEX,
  TERRAIN_TEX,
  WOOD_TEX,
} from "../lib/textures";
/** A tile corner, in plan terms (plan north = −Z). */
type TileCorner = "SW" | "SE" | "NE" | "NW";

// The aerial lives in the Next app's public/ folder.
const aerialUrl = "/aerial.jpg";

export interface PlacementLike {
  id: number;
  plantType: string;
  x: number;
  y: number;
  rot: number;
  groupId: number | null;
  /** Stored footprint in feet for resizable components (the Raised
      Bed); null/absent = the def's footprint. */
  w?: number | null;
  d?: number | null;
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
  soil: "#3a2312",
  bermuda: "#6f9c3a",
  clover: "#2e6b2a",
};

// --- terrain paintings -------------------------------------------------------
// Seventh pass (2026-11-28): terrain is REAL TEXTURED GEOMETRY, not
// a baked canvas. The old ground canvas downscaled every 512²
// painting into a 16 px cell and the GPU stretched it back up —
// blurry plastic no matter how good the painting. Now the dirt base
// is the dirt painting repeating over the lot mesh, and each terrain
// type's tiles are merged planes sampling the painting at world
// scale (see buildTerrainTiles). Same Shokudex watercolor + ink
// paintings — only the plumbing changed. TERRAIN_TEX is keyed by
// the terrain API names; the planner's terrain keys map to those
// names here. The THREE.Texture objects are handed to materials
// immediately and pop in when their image lands (the load callback
// flags a redraw), exactly like the plant paintings.

const TERRAIN_NAME_BY_KEY: Record<string, string> = {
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

/**
 * World feet covered by one terrain painting, PER TYPE (eighth
 * pass). One flat repeat for everything was wrong both ways: fine
 * textures (dirt, grasses, sand) want a SMALL repeat so a close
 * zoom still has source pixels to show, while chunky textures
 * (mulches, gravel) want a LARGE repeat so the painting's own
 * structure can't tile into a visible pattern.
 */
const TERRAIN_FT_BY_KEY: Record<string, number> = {
  dirt: 2,
  zoysia: 2,
  bermuda: 2,
  sand: 2,
  clover: 2.5,
  gravel: 2.5,
  pineBark: 4,
  blackMulch: 4,
  brownMulch: 4,
  soil: 2,
};
const TERRAIN_FT_DEFAULT = 3;

// Shared texture plumbing for the painted surfaces (terrain,
// wood, concrete): every painting samples at the renderer's
// maximum anisotropy — set from the scene effect before the first
// build — so the ink detail stays crisp at grazing angles and
// deep zooms. Every such texture registers here so the value
// reaches all of them; arrival callbacks fire a redraw when a
// painting lands.
let texAniso = 4;
const texRegistry = new Set<THREE.Texture>();
const texReadyCbs: Array<() => void> = [];

function setTexAnisotropy(n: number): void {
  texAniso = n;
  for (const t of texRegistry) t.anisotropy = n;
}

const terrainTexByKey = new Map<string, THREE.Texture>();
let terrainTexStarted = false;
const terrainTexReadyCbs: Array<() => void> = [];

function ensureTerrainTextures(cb?: () => void): void {
  if (cb) terrainTexReadyCbs.push(cb);
  if (terrainTexStarted) return;
  terrainTexStarted = true;
  const loader = new THREE.TextureLoader();
  for (const [key, name] of Object.entries(TERRAIN_NAME_BY_KEY)) {
    const uri = TERRAIN_TEX[name];
    if (!uri) continue;
    const tex = loader.load(uri, () => {
      for (const f of terrainTexReadyCbs) f();
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    // Mirrored wrapping (eighth pass): tile UV windows run past
    // the painting's edges in world space, and plain repeat would
    // draw the painting's edge pixels as seam lines where windows
    // cross a border. Mirroring folds the painting back on itself,
    // so no edge can ever line up into a seam.
    tex.wrapS = THREE.MirroredRepeatWrapping;
    tex.wrapT = THREE.MirroredRepeatWrapping;
    tex.anisotropy = texAniso;
    texRegistry.add(tex);
    terrainTexByKey.set(key, tex);
  }
}

function terrainTexture(key: string): THREE.Texture | null {
  return terrainTexByKey.get(key) ?? null;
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
 * Aims the scene's directional sun at the lot from a true solar
 * position: azimuth in degrees from north, clockwise; altitude in
 * degrees above the horizon (see src/lib/sun.ts). World axes here
 * are X = east, Z = −north, Y = up, so the unit vector toward the
 * sun is (cos alt · sin az, sin alt, −cos alt · cos az). The light
 * sits a fixed 260 ft from its target (the lot center) along that
 * vector. Intensity is the light's full 1.7 scaled by a smoothstep
 * of altitude over 0–20°: full at high sun, gone at and below the
 * horizon. The position altitude is floored at 2° so the shadow
 * camera never goes under the ground plane — with intensity at 0
 * below the horizon, that floor is invisible.
 */
function applySun(
  sun: THREE.DirectionalLight,
  azimuthDeg: number,
  altitudeDeg: number,
): void {
  const deg = Math.PI / 180;
  const az = azimuthDeg * deg;
  const al = Math.max(altitudeDeg, 2) * deg;
  const ca = Math.cos(al);
  sun.position
    .copy(sun.target.position)
    .addScaledVector(
      new THREE.Vector3(ca * Math.sin(az), Math.sin(al), -ca * Math.cos(az)),
      260,
    );
  const t = Math.min(1, Math.max(0, altitudeDeg / 20));
  sun.intensity = 1.7 * (t * t * (3 - 2 * t));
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
 * Builds the Photo mode ground canvas in plan space (1 unit = 1
 * foot, canvas x = east, canvas y = south from the lot's north
 * edge): ONLY the plain dirt-brown base with the registered aerial
 * draped over it. Seventh pass: terrain no longer lives here — in
 * Dirt mode the lot mesh wears the dirt painting as a real texture
 * and this canvas isn't used at all; painted tiles are geometry
 * (buildTerrainTiles) in both modes.
 */
function buildGroundCanvas(
  bg: "dirt" | "photo",
  photo: HTMLImageElement | null,
): HTMLCanvasElement {
  const ppf = 16; // canvas px per foot
  const canvas = document.createElement("canvas");
  canvas.width = WORLD_W * ppf;
  canvas.height = WORLD_H * ppf;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = TERRAIN_BASE.dirt!;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (bg === "photo" && photo) {
    ctx.save();
    ctx.translate(PHOTO.tx * ppf, PHOTO.ty * ppf);
    ctx.rotate((PHOTO.rot * Math.PI) / 180);
    ctx.scale(PHOTO.scale * ppf, PHOTO.scale * ppf);
    ctx.drawImage(photo, 0, 0);
    ctx.restore();
  }
  return canvas;
}

/**
 * Seventh pass: painted terrain as REAL TEXTURED GEOMETRY. One
 * merged mesh per terrain type present — each stored 1 ft tile is
 * a quad at y = 0.02 (plus polygonOffset) whose UVs sample a
 * world-scale window of that type's painting: 1 painting spans
 * that type's TERRAIN_FT_BY_KEY feet (eighth pass: 2 ft for fine
 * textures, 4 ft for chunky mulches), and each tile's window is
 * quarter-turned / mirrored around the tile centre by a seed from
 * its coordinates (the mulberry32-by-coordinates pick the canvas
 * stamps used), so neighbours never align. The painting reaches
 * the GPU at its full 1024² — the baked canvas could only ever
 * hand it 16 px per foot, which is what made the ground look like
 * blurry plastic. Photo mode keeps the Top view's 55%
 * translucency over the aerial.
 * Dirt tiles are never stored (painting dirt erases back to the
 * base ground), and any dirt entry is skipped here regardless.
 */
function buildTerrainTiles(
  terrain: TerrainLike[],
  bg: "dirt" | "photo",
): THREE.Group {
  const group = new THREE.Group();

  interface Bucket {
    positions: number[];
    uvs: number[];
    indices: number[];
    vi: number;
  }
  const buckets = new Map<string, Bucket>();
  const bucketFor = (key: string): Bucket => {
    let b = buckets.get(key);
    if (!b) {
      b = { positions: [], uvs: [], indices: [], vi: 0 };
      buckets.set(key, b);
    }
    return b;
  };

  // World position of a tile-local corner: plan X = x, Z = −y.
  const cornerWorld = (
    corner: TileCorner,
    x: number,
    y: number,
  ): readonly [number, number] => {
    switch (corner) {
      case "SW":
        return [x, -y];
      case "SE":
        return [x + 1, -y];
      case "NE":
        return [x + 1, -(y + 1)];
      case "NW":
        return [x, -(y + 1)];
    }
  };

  // The seeded per-tile UV transform the quads have always used:
  // the world-scale window quarter-turned / mirrored around the
  // tile's centre UV by the mulberry32-by-coordinates pick.
  const uvTransform = (x: number, y: number, ft: number) => {
    const cu = (x + 0.5) / ft;
    const cv = (-y - 0.5) / ft;
    const rand = mulberry32(x * 7919 + y * 104729 + 13);
    const rot = Math.floor(rand() * 4);
    const fx = rand() < 0.5 ? -1 : 1;
    const fy = rand() < 0.5 ? -1 : 1;
    return (wx: number, wz: number): readonly [number, number] => {
      let du = (wx / ft - cu) * fx;
      let dv = (wz / ft - cv) * fy;
      for (let r = 0; r < rot; r++) {
        const tmp = du;
        du = -dv;
        dv = tmp;
      }
      return [cu + du, cv + dv];
    };
  };

  const emitQuad = (key: string, x: number, y: number): void => {
    const b = bucketFor(key);
    const ft = TERRAIN_FT_BY_KEY[key] ?? TERRAIN_FT_DEFAULT;
    const uvOf = uvTransform(x, y, ft);
    const corners: readonly TileCorner[] = ["SW", "SE", "NE", "NW"];
    for (const c of corners) {
      const [wx, wz] = cornerWorld(c, x, y);
      b.positions.push(wx, 0.02, wz);
      const [u, v] = uvOf(wx, wz);
      b.uvs.push(u, v);
    }
    b.indices.push(b.vi, b.vi + 1, b.vi + 2, b.vi, b.vi + 2, b.vi + 3);
    b.vi += 4;
  };

  for (const t of terrain) {
    if (t.terrain !== "dirt") emitQuad(t.terrain, t.x, t.y);
  }

  for (const [key, b] of buckets) {
    const tex = terrainTexture(key);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(b.positions, 3),
    );
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
    geo.setIndex(b.indices);
    geo.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      map: tex,
      color: tex ? "#ffffff" : (TERRAIN_BASE[key] ?? TERRAIN_BASE.dirt!),
      roughness: 1,
      metalness: 0,
      transparent: bg === "photo",
      opacity: bg === "photo" ? 0.55 : 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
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

// --- board & paver surfaces --------------------------------------------------
// Sixth pass (2026-11-28): the boards and pavers wear paintings too
// — pressure-treated pine (WOOD_TEX, its grain pre-rotated to run
// along U and repeated along each board's length) and a concrete
// paver face (CONCRETE_TEX) on the paver tops. Arrival fires the
// shared redraw callbacks (the registry/callback declarations
// live with the terrain textures above — these functions only run
// at scene-build time).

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
    t.anisotropy = texAniso;
    texRegistry.add(t);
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
      map.anisotropy = texAniso;
      map.needsUpdate = true;
      texRegistry.add(map);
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

/** The Raised Bed's soil surface height: the frame is a 2x6 on edge
    (BOARD_H = 5.5"), and the soil sits just beneath the rim — its top
    at 5", a half inch below the frame top. */
const BED_SOIL_TOP = 5 / 12;

const bedSoilMatCache = new Map<string, THREE.Material[]>();
/** Materials for a bed's soil box: the Soil painting on top (tiled at
    the terrain's own world scale — one painting per 2 ft, like the
    painted soil tiles), dark soil on the sides. BoxGeometry material
    order: +x, −x, +y (top), −y, +z, −z. */
function bedSoilMats(iw: number, idp: number): THREE.Material[] {
  const rx = Math.max(1, Math.round(iw / 2));
  const ry = Math.max(1, Math.round(idp / 2));
  const key = `${rx}x${ry}`;
  let mats = bedSoilMatCache.get(key);
  if (!mats) {
    ensureTerrainTextures();
    const base = terrainTexture("soil");
    let top: THREE.Material;
    if (base) {
      const tex = base.clone();
      tex.repeat.set(rx, ry);
      tex.needsUpdate = true;
      texRegistry.add(tex);
      top = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
    } else {
      top = mat(TERRAIN_BASE.soil!, 1);
    }
    const side = mat("#2a1808", 1);
    mats = [side, side, top, side, side, side];
    bedSoilMatCache.set(key, mats);
  }
  return mats;
}

/** The Raised Bed at a placement's stored size (w × d feet), in local
    feet (local +z = south, matching the Top view drawing): four 2x6
    boards ON EDGE around the perimeter (5.5" tall, 1.5" thick), and
    the soil as a box inset by the frame thickness whose top sits at
    5" — just beneath the frame's rim. */
function buildRaisedBed(w: number, d: number): THREE.Group {
  const g = new THREE.Group();
  const t = BOARD_T;
  // North + south boards run the full width along X.
  const north = boardMesh(w);
  north.position.z = -d / 2 + t / 2;
  g.add(north);
  const south = boardMesh(w);
  south.position.z = d / 2 - t / 2;
  g.add(south);
  // East + west boards fit between them.
  const sideLen = Math.max(0.05, d - 2 * t);
  for (const side of [-1, 1]) {
    g.add(
      meshMat(
        new THREE.BoxGeometry(t, BOARD_H, sideLen),
        woodMat(sideLen),
        side * (w / 2 - t / 2),
        BOARD_H / 2,
        0,
      ),
    );
  }
  // Soil: inset by the frame, top at BED_SOIL_TOP.
  const iw = Math.max(0.05, w - 2 * t);
  const idp = Math.max(0.05, d - 2 * t);
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(iw, BED_SOIL_TOP, idp),
    bedSoilMats(iw, idp),
  );
  soil.position.set(0, BED_SOIL_TOP / 2, 0);
  soil.receiveShadow = true;
  g.add(soil);
  // Corner pavers: the real planter blocks, centered ON the corner
  // points — never inset — so each block sits where two gridlines
  // cross and the board ends slot into its middle notch (Jonathan,
  // 2026-12-01). The same blocks the modular bed pieces use.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const paver = bedPaverMesh();
      paver.position.x = sx * (w / 2);
      paver.position.z = sz * (d / 2);
      g.add(paver);
    }
  }
  return g;
}

/** A bed module's planter block: a 7.75″ cube of the notched
    concrete block, the concrete paver painting on top (the same
    material treatment as paverMesh, at the bed system's own block
    height — the blocks stand a full 7.75″ in Jonathan's beds). */
function bedPaverMesh(): THREE.Mesh {
  const s = BED_PAVER_SIZE;
  // BoxGeometry material order: +x, -x, +y (top), -y, +z, -z —
  // only the top face wears the concrete paver painting.
  const side = mat(PAVER_C);
  const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), [
    side,
    side,
    concreteMat(),
    side,
    side,
    side,
  ]);
  m.position.set(0, s / 2, 0);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A modular bed tile composed from its real pieces, in local feet
    (local +z = south, matching the Top view drawing), at rotation
    0 — the placement's own rotation turns the whole group. One
    4×4 ft cell: garden soil filling the whole cell with its top at
    5″ (just below the board tops, wearing the Soil painting like
    the Raised Bed's soil), 2x6 boards ON EDGE centered on their
    edge lines and spanning between the paver faces, and planter
    blocks centered on their corners. Which edges / corners the
    kind carries comes from plants.tsx (BED_PIECE_EDGES /
    BED_PIECE_CORNERS) — the same tables the Top view uses. The
    Middle is soil alone. Adjacent pieces share edges/corners
    exactly, so coincident boards/blocks between neighbours are
    expected — no neighbour-aware merging. */
function buildBedPiece(kind: BedPieceKind): THREE.Group {
  const g = new THREE.Group();
  // Soil: the whole 4×4 cell, top at BED_SOIL_TOP (5").
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(4, BED_SOIL_TOP, 4),
    bedSoilMats(4, 4),
  );
  soil.position.set(0, BED_SOIL_TOP / 2, 0);
  soil.receiveShadow = true;
  g.add(soil);
  // Boards on edge, centered on their edge lines.
  for (const edge of BED_PIECE_EDGES[kind]) {
    const b = boardMesh(BED_BOARD_LENGTH);
    if (edge === "n") b.position.z = -2;
    else if (edge === "s") b.position.z = 2;
    else {
      // East / west: the same board turned to run along Z.
      b.rotation.y = Math.PI / 2;
      b.position.x = edge === "e" ? 2 : -2;
    }
    g.add(b);
  }
  // Planter blocks centered on their corner points.
  const cornerXZ: Record<BedCornerName, [number, number]> = {
    nw: [-2, -2],
    ne: [2, -2],
    se: [2, 2],
    sw: [-2, 2],
  };
  for (const corner of BED_PIECE_CORNERS[kind]) {
    const [cx, cz] = cornerXZ[corner];
    const p = bedPaverMesh();
    p.position.x = cx;
    p.position.z = cz;
    g.add(p);
  }
  return g;
}

/** A single standard brick — the same brick the Brick Ring is built
    from, at the Brick def's footprint (0.635 × 0.302 ft, 0.1875 ft
    tall), in the ring's brick material. */
function buildBrick(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    mesh(
      new THREE.BoxGeometry(0.635, BRICK_RING_HEIGHT, 0.302),
      BRICK_C,
      0,
      BRICK_RING_HEIGHT / 2,
      0,
    ),
  );
  return g;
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

const ringMulchMatCache = new Map<string, THREE.Material[]>();
/** Materials for a Brick Ring's raised mulch interior: the Black
    Mulch painting on top (tiled at the terrain's own world scale —
    one painting per 4 ft, like the painted mulch tiles), dark mulch
    on the side and underside. CylinderGeometry material order:
    side, top cap, bottom cap. The repeat is rounded to quarter
    steps so the cache stays small across the whole-brick sizes. */
function ringMulchMats(rIn: number): THREE.Material[] {
  const ft = TERRAIN_FT_BY_KEY.blackMulch ?? TERRAIN_FT_DEFAULT;
  const rep = Math.max(0.25, Math.round(((2 * rIn) / ft) * 4) / 4);
  const key = `${rep}`;
  let mats = ringMulchMatCache.get(key);
  if (!mats) {
    ensureTerrainTextures();
    const base = terrainTexture("blackMulch");
    let top: THREE.Material;
    if (base) {
      const tex = base.clone();
      tex.repeat.set(rep, rep);
      tex.needsUpdate = true;
      texRegistry.add(tex);
      top = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
    } else {
      top = mat(TERRAIN_BASE.blackMulch!, 1);
    }
    const side = mat("#14100b", 1);
    mats = [side, top, side];
    ringMulchMatCache.set(key, mats);
  }
  return mats;
}

/** The Brick Ring composed from its real pieces, in local feet, at
    the placement's stored diameter (6' default): whole standard
    bricks laid flat in a circle — one brick width of wall, 2.25"
    tall — around a black-mulch interior RAISED to 1.75", just under
    the brick top, carried on a solid cylinder from the ground up so
    the terrain underneath can never show through the ring. The
    brick count follows the diameter at the fixed pitch (see
    plants.tsx): bigger rings get more bricks, never bigger ones. */
function buildBrickRing(diameter: number): THREE.Group {
  const g = new THREE.Group();
  const n = brickRingCount(diameter);
  const h = BRICK_RING_HEIGHT;
  const wall = BRICK_RING_WALL;
  const rMid = diameter / 2 - wall / 2;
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
  // Raised mulch interior: a solid cylinder from the ground to the
  // mulch surface at 1.75", its radius meeting the bricks' inner
  // faces exactly.
  const rIn = diameter / 2 - wall;
  const mulch = new THREE.Mesh(
    new THREE.CylinderGeometry(rIn, rIn, BRICK_RING_MULCH_TOP, 40),
    ringMulchMats(rIn),
  );
  mulch.position.set(0, BRICK_RING_MULCH_TOP / 2, 0);
  mulch.receiveShadow = true;
  g.add(mulch);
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

// --- plant system: loaded GLB models -----------------------------------------
// Eleventh pass (2026-11-29): the tenth pass's Mint library models
// were rejected on sight — the apple tree was a faceted sphere on
// a stick, a lollipop — so the mapping was re-sourced from
// scratch and every candidate model was rendered and visually
// inspected before integration. Plants are real GLTF models,
// loaded once per kind and cloned per placement:
//
// - Trees, shrubs and ground plants: Poly Haven photogrammetry
//   scans (CC0) — real geometry with real leaf cards — repacked
//   into single GLBs (meshopt compression, WebP textures ≤1024px).
//   Several scans are ROWS or patches of plants; those were
//   cropped to a single plant (triangle-level crop) so their
//   proportions stay honest when fitted to a def's footprint.
// - Pine, Italian cypress, fan palm, fern, sunflower, tomato:
//   Vinish.dev models (CC BY 4.0, see CREDITS.md) — natural-form
//   stand-ins for kinds with no usable scan (the Poly Haven
//   conifer scans render as sparse snags; no scanned cypress,
//   palm or fern was downloadable at all).
// - Corn and barrel cactus: Grab3D models (CC0).
// - Grape vine: the OpenGameArt vine (CC0) is retained — it is
//   still the only vine-with-grapes model that exists.
//
// The GLBs live in the app's public/models/ folder and are fetched
// from MODELS_BASE — binary files cannot travel through the
// text-only GitHub connector, so they are uploaded to the repo
// directly; MODELS_BASE is the single switch if they ever move to
// a CDN. A def's `model` key (plants.tsx) names its file.
//
// Fitting: a clone is uniformly scaled so its canopy width matches
// the def's diameter (the planning dimension), then ground-anchored
// (bounding-box min.y → 0) and centred on the placement point.
// Height-driven kinds fit by height instead (see modelScale):
// grape vine to a 5.5 ft trellis, palm to 11 ft, tree-form
// standards to def.h, pine to 1.3× its spread, sunflower to 6 ft,
// corn to 6.5 ft; the quiver tree used as a fruit-tree form is
// width-fitted with a height cap. Models whose source bakes a
// ground slab, soil tile or mound into the geometry are sunk a
// few inches so the baked edge hides below grade (MODEL_SINK).
// Each placement gets a deterministic full-circle Y rotation and a
// ±5% scale jitter (seeded by placement id) so clones of one model
// don't read as identical stamps.

const MODELS_BASE = "/models";

/**
 * Per-model sink in feet, applied after ground-anchoring: models
 * whose source geometry bakes in a ground slab, soil tile or
 * mound get lowered by this much so the baked edge hides below
 * grade. Keyed by model key (the GLB file name without
 * extension). Models not listed sink 0.
 */
const MODEL_SINK: Record<string, number> = {
  "ph-island-tree-03": 0.25,
  "vinish-tomato-plant": 0.12,
  "grab3d-corn-mature": 0.1,
  "grab3d-barrel-cactus": 0.08,
  "grab3d-rose": 0.08,
  "grab3d-hydrangea": 0.08,
  "ph-island-tree-01": 0.05,
  "ph-island-tree-02": 0.05,
};

interface ModelTemplate {
  scene: THREE.Group;
  size: THREE.Vector3;
  center: THREE.Vector3;
  minY: number;
}

const modelTemplates = new Map<string, ModelTemplate>();
const modelWaiters = new Map<string, Array<() => void>>();
let gltfLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!gltfLoader) {
    gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return gltfLoader;
}

function eachMaterial(
  mesh: THREE.Mesh,
  fn: (m: THREE.MeshStandardMaterial) => void,
): void {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const m of mats) {
    if (m instanceof THREE.MeshStandardMaterial) fn(m);
  }
}

/** Load (once) the template for a model key; cb fires when ready. */
function loadModelTemplate(key: string, cb: () => void): void {
  if (modelTemplates.has(key)) {
    cb();
    return;
  }
  const waiters = modelWaiters.get(key);
  if (waiters) {
    waiters.push(cb);
    return;
  }
  modelWaiters.set(key, [cb]);
  getLoader().load(
    `${MODELS_BASE}/${key}.glb`,
    (gltf) => {
      let scene = gltf.scene as THREE.Group;
      // SketchUp conversions (skp- keys) arrive as thousands of
      // single-leaf meshes — the peach tree alone is 8,792 nodes.
      // Cloning that per placement would bury a phone, so bake
      // world transforms and merge geometries by material into a
      // handful of meshes before the scene becomes a template.
      if (key.startsWith("skp-")) {
        scene.updateMatrixWorld(true);
        const byMaterial = new Map<
          THREE.Material,
          THREE.BufferGeometry[]
        >();
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            const mats = Array.isArray(o.material)
              ? o.material
              : [o.material];
            const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
            // Groups/multi-material meshes are not in these files;
            // merge under the first material.
            const list = byMaterial.get(mats[0]!) ?? [];
            list.push(g);
            byMaterial.set(mats[0]!, list);
          }
        });
        const merged = new THREE.Group();
        for (const [mat, geos] of byMaterial) {
          const g =
            geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
          if (g) {
            merged.add(new THREE.Mesh(g, mat));
          } else {
            // Inconsistent attributes: keep the pieces rather
            // than lose the material's geometry entirely.
            for (const gg of geos) merged.add(new THREE.Mesh(gg, mat));
          }
        }
        if (merged.children.length > 0) scene = merged;
      }
      // Foliage cards often ship as BLEND alpha; in a planner
      // scene cutout reads crisper and depth-sorts correctly, so
      // convert once, on the shared template materials.
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          eachMaterial(o, (m) => {
            if (m.map && m.transparent && m.alphaTest === 0) {
              m.alphaTest = 0.45;
              m.transparent = false;
              m.side = THREE.DoubleSide;
              m.needsUpdate = true;
            }
          });
        }
      });
      const box = new THREE.Box3().setFromObject(scene);
      modelTemplates.set(key, {
        scene,
        size: box.getSize(new THREE.Vector3()),
        center: box.getCenter(new THREE.Vector3()),
        minY: box.min.y,
      });
      const cbs = modelWaiters.get(key) ?? [];
      modelWaiters.delete(key);
      for (const f of cbs) f();
    },
    undefined,
    () => {
      // A missing or failed model leaves its placements empty
      // rather than breaking the whole scene build.
      modelWaiters.delete(key);
    },
  );
}

// ---------------------------------------------------------------------------
// Rose bloom colors (2026-11-29): every rose def carries its card's
// bloom color, but the one rose model ships a single pink texture —
// so all roses rendered pink regardless of color or type. The
// model's whole plant is one material with one tiling texture
// atlas; the petal texels are the only warm, saturated, bright
// pixels in it (validated against the atlas: petals sit at
// lightness 0.56+, the baked soil disc at saturation ≤ 0.40, the
// leaves are green-hued). recolorRoseTexture rewrites just those
// petal pixels toward the def's bloom color in HSL space, keeping
// each pixel's shading pattern; leaves, stems and the soil disc
// are untouched. Tinted materials are cached per bloom hex.
// Per-type form factors then stretch the same model into each
// rose type's habit (climbers tall, shrubs wide and low).
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbToHsl(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(
  h: number,
  s: number,
  l: number,
): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

function recolorRoseTexture(
  sourceTex: THREE.Texture,
  hex: string,
): THREE.Texture {
  const img = sourceTex.image as HTMLImageElement;
  const w = img.width;
  const h = img.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const [th, ts, tl] = rgbToHsl(...hexToRgb(hex));
  for (let i = 0; i < px.length; i += 4) {
    const [hh, ss, ll] = rgbToHsl(
      px[i]! / 255,
      px[i + 1]! / 255,
      px[i + 2]! / 255,
    );
    const warm = hh < 0.14 || hh > 0.9;
    const petal =
      warm && ((ss > 0.22 && ll > 0.5) || (ss > 0.55 && ll > 0.38));
    if (!petal) continue;
    const ns = Math.min(1, Math.max(0, ss * (ts / 0.55)));
    const nl = Math.min(0.96, Math.max(0.04, ll + (tl - 0.6) * 0.7));
    const [r, g, b] = hslToRgb(th, ns, nl);
    px[i] = r * 255;
    px[i + 1] = g * 255;
    px[i + 2] = b * 255;
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = sourceTex.wrapS;
  tex.wrapT = sourceTex.wrapT;
  tex.flipY = sourceTex.flipY;
  // The source atlas texture carries a repeat/offset transform;
  // the recolored copy must sample the identical window.
  tex.repeat.copy(sourceTex.repeat);
  tex.offset.copy(sourceTex.offset);
  tex.center.copy(sourceTex.center);
  tex.rotation = sourceTex.rotation;
  tex.channel = sourceTex.channel;
  tex.anisotropy = sourceTex.anisotropy;
  return tex;
}

const roseTintMaterials = new Map<string, THREE.MeshStandardMaterial>();
function roseTintMaterial(
  source: THREE.MeshStandardMaterial,
  hex: string,
): THREE.MeshStandardMaterial {
  let m = roseTintMaterials.get(hex);
  if (!m) {
    m = source.clone();
    if (source.map) m.map = recolorRoseTexture(source.map, hex);
    m.needsUpdate = true;
    roseTintMaterials.set(hex, m);
  }
  return m;
}

/** [x, y, z] form factors per rose type, applied over the fit. */
const ROSE_TYPE_FORM: Record<string, readonly [number, number, number]> = {
  Climber: [0.82, 1.7, 0.82],
  Shrub: [1.2, 0.8, 1.2],
  Floribunda: [1.1, 0.9, 1.1],
  Grandiflora: [1.0, 1.15, 1.0],
};

function seedFromString(s: string): number {
  let h = 11;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Uniform scale that fits a template to its def (see header). */
function modelScale(key: string, def: PlantDef, t: ModelTemplate): number {
  const nativeW = Math.max(t.size.x, t.size.z);
  const byWidth = nativeW > 0 ? def.diameter / nativeW : 1;
  const byHeight = (ft: number) => (t.size.y > 0 ? ft / t.size.y : 1);
  if (key.startsWith("roses/")) {
    // Per-variety baked rose variants (2026-12-04): each file's
    // native bounding box is already baked to its def's diameter
    // × height in feet, so fitting by width lands the height
    // exactly too (the aspect is baked — byHeight would agree).
    // Colors are baked into the texture: no runtime tint and no
    // ROSE_TYPE_FORM reshaping for these keys (both stay scoped
    // to the retired "grab3d-rose" path in populateModel).
    return byWidth;
  }
  switch (key) {
    case "oga-grape-vine":
      // One vine section on its post, fitted to trellis height;
      // the width follows (~7 ft of trellis run).
      return byHeight(5.5);
    case "vinish-fan-palm":
      return byHeight(11);
    case "ph-quiver-tree-02":
      // Tree-form standards (tree roses, Tree Form Gardenia):
      // trunk + head, fitted to the standard's height.
      return byHeight(def.h ?? 4.5);
    case "vinish-pine-tree":
      // Conifer: height is the salient dimension (~1.3× spread).
      return byHeight(def.diameter * 1.3);
    case "vinish-sunflower":
      return byHeight(6);
    case "grab3d-corn-mature":
      // A single stalk (tassel + one ear). It was fitted to
      // 6.5 ft, which towered over everything else in the
      // garden (Jonathan, 2026-12-03: "waaaaay too big"). Fit
      // to 4.5 ft — still the tallest garden crop, in
      // proportion with the beds around it.
      return byHeight(4.5);
    case "ph-quiver-tree-01":
      // Narrow aloe-tree form used as one of the fruit-tree
      // forms: width-fit, but capped so it never towers past
      // 0.85× its spread (orchard proportions).
      return Math.min(byWidth, byHeight(def.diameter * 0.85));
    case "skp-apple":
    case "skp-apple-fuji":
    case "skp-apple-gala":
    case "skp-apple-liberty":
    case "skp-apple-pink-lady":
    case "skp-apple-wolf-river":
    case "skp-peach":
    case "skp-pear":
    case "skp-pear-bartlett":
    case "skp-pear-moonglow":
    case "skp-pear-shinseiki":
    case "sf-persimmon":
    case "sf-mulberry":
    case "sf-jujube":
      // SketchUp orchard trees (approved 2026-12-01): young-tree
      // proportions — fit the spread, capped at 0.85× spread tall
      // so no placement turns into a 50-year-old tree. The
      // skp-apple-* / skp-pear-* keys are the per-variety fruit-
      // recolor variants of the same approved trees (2026-12-04),
      // identical native size, so the same fit applies.
      return Math.min(byWidth, byHeight(def.diameter * 0.85));
    case "sf-cabbage":
      // The model is the cabbage HEAD alone, while the def's
      // 2 ft is the whole plant's spread — fitting the head to
      // the full spread made a 2 ft head, and half the spread
      // was still too big (Jonathan, 2026-12-03). A savoy head
      // is 6–8 inches: fit it to 0.3× the spread.
      return byWidth * 0.3;
    case "sf-watermelon":
      // The vine model's melons are oversized for its spread —
      // fitted to the full 6 ft circle they ran ~2.4 ft long
      // (Jonathan, 2026-12-03: "Watermelon too large"). At
      // 0.6× the melons are ~1.4 ft, true to size.
      return byWidth * 0.6;
    case "sf-pepper":
      // The chili plant's canopy is airy, so at footprint width
      // its mass read tiny (Jonathan, 2026-12-03: "Pepper too
      // small"). Grown half again past the footprint; a bushy
      // pepper overhangs its circle a little, like the real one.
      return byWidth * 1.5;
    case "cults-cherry":
      // Cults3D cherry fill-in (Jonathan, 2026-12-02: "keep the
      // cherry as a fill in for now, but it needs to be
      // smaller"): fit by height only, 0.7× the spread — a young
      // tart cherry, well under the model's ball-canopy width.
      return byHeight(def.diameter * 0.7);
    default:
      return byWidth;
  }
}

/** Populate `outer` with a fitted clone of the loaded template. */
function populateModel(
  outer: THREE.Group,
  key: string,
  def: PlantDef,
  seedKey: string,
): void {
  const t = modelTemplates.get(key);
  if (!t) return;
  const s = modelScale(key, def, t);
  const rand = mulberry32(seedFromString(`${key}:${seedKey}`));
  const clone = t.scene.clone(true);
  // Roses wear their own bloom color (see recolorRoseTexture).
  const tintHex = key === "grab3d-rose" ? def.bloom : undefined;
  clone.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      // Clone geometry/materials are shared with the module-level
      // template cache: the scene cleanup must never dispose them.
      o.userData.noDispose = true;
      if (tintHex) {
        eachMaterial(o, (m) => {
          o.material = roseTintMaterial(m, tintHex);
        });
      }
      // Leaf-shaped shadows: where the material cuts out foliage,
      // give the mesh a matching alpha-tested depth material.
      eachMaterial(o, (m) => {
        if (m.map && m.alphaTest > 0 && !o.customDepthMaterial) {
          o.customDepthMaterial = new THREE.MeshDepthMaterial({
            depthPacking: THREE.RGBADepthPacking,
            map: m.map,
            alphaTest: m.alphaTest,
          });
        }
      });
    }
  });
  clone.position.set(
    -t.center.x * s,
    -t.minY * s - (MODEL_SINK[key] ?? 0),
    -t.center.z * s,
  );
  clone.scale.setScalar(s);
  const inner = new THREE.Group();
  inner.add(clone);
  inner.rotation.y = rand() * Math.PI * 2;
  inner.scale.setScalar(0.95 + rand() * 0.1);
  if (key === "grab3d-rose") {
    // Each rose type grows in its own habit (see ROSE_TYPE_FORM)
    // for width/depth, but the height is the rose's own card
    // height (Jonathan, 2026-12-01: "update rose height") —
    // scale Y so the plant stands exactly def.h tall. The ±5%
    // jitter stays on width/depth only.
    const f = ROSE_TYPE_FORM[def.roseType ?? ""] ?? [1, 1, 1];
    inner.scale.x *= f[0];
    inner.scale.z *= f[2];
    if (def.h && t.size.y > 0) {
      inner.scale.y = def.h / (t.size.y * s);
    } else {
      inner.scale.y *= f[1];
    }
  }
  outer.add(inner);
}

/**
 * A plant placement rendered from its GLB model. Returns a group
 * that is populated immediately when the template is cached, or
 * when the load lands (onReady then asks for a frame). Kinds with
 * no model key return an empty group.
 */
function buildModelPlant(
  def: PlantDef,
  seedKey: string,
  onReady: () => void,
): THREE.Group {
  const outer = new THREE.Group();
  const key = def.model;
  if (!key) return outer;
  if (modelTemplates.has(key)) {
    populateModel(outer, key, def, seedKey);
  } else {
    loadModelTemplate(key, () => {
      populateModel(outer, key, def, seedKey);
      onReady();
    });
  }
  return outer;
}

function buildPlant(
  plantType: string,
  pw?: number | null,
  pd?: number | null,
  seedKey: string = plantType,
  onReady: () => void = () => {},
): THREE.Group {
  const def = plantByType(plantType);
  const g = new THREE.Group();
  switch (def.icon) {
    // Hardscape stays procedural — simple manufactured pieces.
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
      // The placement's stored diameter rules (its w); the def's 6'
      // is only the fallback for a never-resized ring.
      g.add(buildBrickRing(pw ?? def.diameter));
      break;
    }
    case "lightPole": {
      g.add(buildLightPole(def.h ?? 10));
      break;
    }
    case "bed": {
      // The placement's stored size rules; the def's 1×1 starter
      // tile is only the fallback for a never-resized bed.
      g.add(buildRaisedBed(pw ?? def.w ?? 1, pd ?? def.h ?? 1));
      break;
    }
    case "bedBox":
    case "bedCap":
    case "bedCorner":
    case "bedSide":
    case "bedMiddle": {
      // A modular bed tile, built from the def's piece kind.
      g.add(buildBedPiece(def.bedPiece ?? "box"));
      break;
    }
    case "brick": {
      g.add(buildBrick());
      break;
    }
    default: {
      // Every plant kind renders from its loaded GLB model.
      g.add(buildModelPlant(def, seedKey, onReady));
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
  sunAzimuth,
  sunAltitude,
  onNorthScreenAngle,
}: {
  placements: PlacementLike[];
  terrain: TerrainLike[];
  wires: WireLike[];
  bg: "dirt" | "photo";
  /** Sun position for the selected hour (src/lib/sun.ts): azimuth in
   *  degrees from true north, clockwise; altitude above the horizon. */
  sunAzimuth: number;
  sunAltitude: number;
  /** Reports the screen direction of grid north (degrees clockwise
   *  from screen-up) as the camera orbits, for the compass dial. */
  onNorthScreenAngle?: (deg: number) => void;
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

  // Sun simulation plumbing. The current hour's sun position and the
  // north-angle callback ride in refs (refreshed every render) so
  // the scene effect — which rebuilds only when the layout changes —
  // always sees the latest values without taking them as deps. The
  // scene effect registers the light it builds in sunLightRef.
  const sunPosRef = useRef({ azimuth: sunAzimuth, altitude: sunAltitude });
  sunPosRef.current = { azimuth: sunAzimuth, altitude: sunAltitude };
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const northCbRef = useRef(onNorthScreenAngle);
  northCbRef.current = onNorthScreenAngle;

  // An hour change moves the already-built sun and buys exactly one
  // re-rendered frame; the scene itself is never rebuilt for it.
  useEffect(() => {
    const sun = sunLightRef.current;
    if (!sun) return;
    applySun(sun, sunAzimuth, sunAltitude);
    dirtyRef.current = true;
  }, [sunAzimuth, sunAltitude]);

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

    // The painted surfaces (terrain, wood, concrete) sample at
    // the renderer's maximum anisotropy; this must land before
    // the first scene build so every texture picks it up.
    setTexAnisotropy(renderer.capabilities.getMaxAnisotropy());

    // Plant GLB models load lazily from buildScene (one load per
    // model kind, then clones); each arrival marks the frame dirty
    // through buildPlant's onReady callback. The terrain paintings
    // (real geometry textures now) do the same: a frame when they
    // land so the ground skins pop in.
    ensureTerrainTextures(() => {
      dirtyRef.current = true;
    });

    scene.add(new THREE.HemisphereLight("#d8ecff", "#54432a", 0.85));
    const sun = new THREE.DirectionalLight("#fff2d8", 1.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -170;
    sun.shadow.camera.right = 170;
    sun.shadow.camera.top = 170;
    sun.shadow.camera.bottom = -170;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 520;
    sun.target.position.set(78, 0, -67.5);
    // The sun sits at the simulated solar position for the selected
    // hour (the target must be set first — applySun measures from
    // it). Registered so hour changes can move it in place.
    applySun(sun, sunPosRef.current.azimuth, sunPosRef.current.altitude);
    sunLightRef.current = sun;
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

    const buildScene = (photo: HTMLImageElement | null) => {
      if (disposed) return;
      // Ground: the lot polygon. Dirt mode wears the dirt painting
      // as a REAL repeating texture at world scale (ShapeGeometry
      // UVs are plan feet, so repeat 1/TERRAIN_FT_BY_KEY.dirt makes
      // one painting span 2 ft) — seventh pass: no baked canvas
      // under the dirt.
      // Photo mode keeps a canvas holding only the aerial over the
      // dirt-brown base. Painted tiles are geometry in both modes.
      const shape = new THREE.Shape();
      LOT.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();
      const groundGeo = new THREE.ShapeGeometry(shape);
      groundGeo.rotateX(-Math.PI / 2);
      let groundMat: THREE.MeshStandardMaterial;
      if (bg === "photo") {
        const groundTex = new THREE.CanvasTexture(
          buildGroundCanvas(bg, photo),
        );
        groundTex.colorSpace = THREE.SRGBColorSpace;
        groundTex.repeat.set(1 / WORLD_W, 1 / WORLD_H);
        groundTex.anisotropy = Math.min(
          8,
          renderer.capabilities.getMaxAnisotropy(),
        );
        groundMat = new THREE.MeshStandardMaterial({
          map: groundTex,
          roughness: 1,
          metalness: 0,
        });
      } else {
        const dirtTex = terrainTexture("dirt");
        if (dirtTex) {
          const dirtFt = TERRAIN_FT_BY_KEY.dirt ?? TERRAIN_FT_DEFAULT;
          dirtTex.repeat.set(1 / dirtFt, 1 / dirtFt);
        }
        groundMat = new THREE.MeshStandardMaterial({
          map: dirtTex,
          color: dirtTex ? "#ffffff" : TERRAIN_BASE.dirt!,
          roughness: 1,
          metalness: 0,
        });
      }
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.receiveShadow = true;
      scene.add(ground);

      // Painted terrain tiles as real textured geometry.
      scene.add(buildTerrainTiles(terrain, bg));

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
        const obj = buildPlant(p.plantType, p.w, p.d, `${p.id}`, () => {
          dirtyRef.current = true;
        });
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
    let lastNorthDeg = NaN;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const o = orbitRef.current;
      placeCamera(camera, o);
      // Publish the screen direction of grid north for the compass
      // dial. Projected through the camera basis, the north ground
      // direction is (sin az, sin el · cos az) in (right, up)
      // screen space, so its angle clockwise from screen-up is the
      // atan2 of those two. Reported only when it actually moves.
      const northDeg =
        ((Math.atan2(Math.sin(o.az), Math.sin(o.el) * Math.cos(o.az)) *
          180) /
          Math.PI +
          360) %
        360;
      if (
        Number.isNaN(lastNorthDeg) ||
        Math.abs(northDeg - lastNorthDeg) >= 0.5
      ) {
        lastNorthDeg = northDeg;
        northCbRef.current?.(northDeg);
      }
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
      if (sunLightRef.current === sun) sunLightRef.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (photoTimer != null) clearTimeout(photoTimer);
      if (photoImg) {
        photoImg.onload = null;
        photoImg.onerror = null;
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          // GLB model clones share geometry, materials and textures
          // with the module-level template cache — disposing any of
          // them would break every later clone of that kind. Only
          // the per-clone depth material is ours to release.
          if (obj.userData.noDispose) {
            if (obj instanceof THREE.Mesh && obj.customDepthMaterial) {
              obj.customDepthMaterial.dispose();
            }
            return;
          }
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
