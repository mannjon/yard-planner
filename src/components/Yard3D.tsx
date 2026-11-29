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
  ROSE_MEDALLION_TEX,
  SUNSET_TEX,
  TERRAIN_TEX,
  WOOD_TEX,
} from "../lib/textures";
import {
  computeTerrainSplits,
  type TerrainSplit,
  type TileCorner,
} from "../lib/terrainSplits";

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
    tex.anisotropy = plantAniso;
    plantTexRegistry.add(tex);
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
 *
 * Ninth pass (2026-11-29): diagonal boundary smoothing, shared
 * with the Top view via src/lib/terrainSplits.ts. The odd tile of
 * a 3–1 block emits two triangles instead of a quad — its own
 * terrain's triangle into its own type's merged geometry, the
 * majority terrain's triangle into that type's — with UVs from
 * world position exactly as the quads compute them (same planar
 * mapping, same per-type repeat, same seeded rotation per tile,
 * applied to both triangles). A Dirt half is simply omitted in
 * Dirt mode (the base dirt ground shows through); in Photo mode
 * it is emitted with the Dirt painting so it renders at 55% over
 * the aerial like every other tile. A terrain with no whole tiles
 * of its own (only Dirt, in Photo mode) still gets its merged
 * geometry and material created for these triangles.
 */
function buildTerrainTiles(
  terrain: TerrainLike[],
  bg: "dirt" | "photo",
): THREE.Group {
  const group = new THREE.Group();

  const tileMap = new Map<string, string>();
  for (const t of terrain) tileMap.set(`${t.x},${t.y}`, t.terrain);
  const splits = computeTerrainSplits(tileMap);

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

  const emitTri = (
    key: string,
    x: number,
    y: number,
    tri: readonly [TileCorner, TileCorner, TileCorner],
  ): void => {
    const b = bucketFor(key);
    const ft = TERRAIN_FT_BY_KEY[key] ?? TERRAIN_FT_DEFAULT;
    const uvOf = uvTransform(x, y, ft);
    // `tri` arrives in cycle order (SW, SE, NE, NW), which winds
    // the triangle upward (+Y), same as the quads.
    for (const c of tri) {
      const [wx, wz] = cornerWorld(c, x, y);
      b.positions.push(wx, 0.02, wz);
      const [u, v] = uvOf(wx, wz);
      b.uvs.push(u, v);
    }
    b.indices.push(b.vi, b.vi + 1, b.vi + 2);
    b.vi += 3;
  };

  // A split tile emits its own terrain's triangle into its own
  // bucket and the majority terrain's triangle into that bucket.
  // A Dirt half is omitted in Dirt mode (base ground shows
  // through) and emitted in Photo mode (55% over the aerial).
  const emitSplit = (
    x: number,
    y: number,
    own: string,
    split: TerrainSplit,
  ): void => {
    if (own !== "dirt" || bg === "photo") emitTri(own, x, y, split.own);
    if (split.other !== "dirt" || bg === "photo") {
      emitTri(split.other, x, y, split.tri);
    }
  };

  const handled = new Set<string>();
  for (const t of terrain) {
    const key = `${t.x},${t.y}`;
    handled.add(key);
    const split = splits.get(key);
    if (!split) {
      if (t.terrain !== "dirt") emitQuad(t.terrain, t.x, t.y);
      continue;
    }
    emitSplit(t.x, t.y, t.terrain, split);
  }
  // Odd tiles that are unstored Dirt never appear in `terrain`;
  // their majority-terrain triangle (and, in Photo mode, their
  // Dirt triangle) still has to render.
  for (const [key, split] of splits) {
    if (handled.has(key)) continue;
    const [xs = "0", ys = "0"] = key.split(",");
    emitSplit(Number(xs), Number(ys), "dirt", split);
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
      plantTexRegistry.add(tex);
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

// --- plant system: silhouette-first rebuild ----------------------------------
// Ninth pass (2026-11-29): Jonathan, on the eighth-pass plants:
// "try again with the plant renderings. Don't patch - start over
// they are all horrible." The eighth pass hung ONE smooth painted
// ball on a straight trunk or a fan of straight stick canes — the
// lollipop look, rejected every time. That builder is DELETED
// here, not layered over. The new architecture is silhouette
// first, paintings second — a plant must read as a plant from its
// shape before any texture:
//
// - Woody plants grow a real branching structure: a tapered trunk
//   (or a splay of stems) of curved, tapered tubes that fork into
//   branches ending inside the canopy.
// - A canopy is a CLUSTER of 5-12 flattened, displaced-sphere
//   lobes of varied size — anchored at the branch ends, filled in
//   organically — over one dark under-canopy mass, so the outline
//   is irregular and gaps read as shadowed interior. No single
//   perfect sphere anywhere.
// - Blooms are flat painted MEDALLION DISCS (CircleGeometry with
//   the medallion painting across the disc — the rose undistorted
//   at the centre, its leaf ring at the rim), set on lobe surfaces
//   facing outward. Not spheres, not caps.
// - Non-woody kinds are built from their own geometry: arching
//   bent-cone grass blades, bent tapering fronds (palm crown,
//   fern rosette), stacked cactus columns, an aloe spike rosette,
//   stacked foliage-painted cones for evergreens.
//
// The paintings (foliage, medallion, terrain, wood, concrete,
// sunset) and all plant DATA are unchanged; sizes still come from
// each def's diameter / height — this is landscape planning, so a
// rendered plant matches its real spread. Geometries and
// materials are cached and shared so a full yard stays light.

let foliageTex: THREE.Texture | null = null;
let medallionTex: THREE.Texture | null = null;
const texReadyCbs: Array<() => void> = [];

// The paintings sample at the renderer's maximum anisotropy (set
// from the scene effect before the first build) so the ink detail
// stays crisp at grazing angles and deep zooms. Every plant
// texture (the bases and each per-canopy foliage clone) registers
// here so the value reaches all of them.
let plantAniso = 4;
const plantTexRegistry = new Set<THREE.Texture>();

function setPlantAnisotropy(n: number): void {
  plantAniso = n;
  for (const t of plantTexRegistry) t.anisotropy = n;
}

/**
 * Loads the two plant paintings once (base64 data URIs). `cb`
 * fires when a texture image arrives, so the render-on-demand
 * loop can draw a frame once the skins are on.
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
  medallionTex = loader.load(ROSE_MEDALLION_TEX, done);
  foliageTex.colorSpace = THREE.SRGBColorSpace;
  foliageTex.wrapS = THREE.RepeatWrapping;
  foliageTex.wrapT = THREE.RepeatWrapping;
  foliageTex.anisotropy = plantAniso;
  plantTexRegistry.add(foliageTex);
  // The medallion is sampled once per bloom disc, across the
  // disc's own [0, 1] UVs — clamped, never repeated.
  medallionTex.colorSpace = THREE.SRGBColorSpace;
  medallionTex.wrapS = THREE.ClampToEdgeWrapping;
  medallionTex.wrapT = THREE.ClampToEdgeWrapping;
  medallionTex.anisotropy = plantAniso;
  plantTexRegistry.add(medallionTex);
}

/**
 * Foliage repeat for a canopy lobe of radius r ft, scaled per
 * lobe so the painted leaves land at ~0.10 ft on a plant of any
 * size — a close zoom finds ink detail instead of a few giant
 * leaves.
 */
function foliageRep(r: number): number {
  return Math.min(36, Math.max(3, Math.round(1.57 * r * 1.5)));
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

/**
 * Bloom-disc material: the medallion painting across a flat disc,
 * tinted with the variety's bloom color, with a tinted emissive
 * layer under the same painting so the rose stays vivid under
 * ACES (the medallion's petals are cool-shadowed white — no warm
 * tan — so the tint multiplies true). Double-sided: a disc seen
 * edge-on or from behind still shows the flower.
 */
const bloomDiscMatCache = new Map<string, THREE.MeshStandardMaterial>();
function bloomDiscMat(tint: string): THREE.MeshStandardMaterial {
  let m = bloomDiscMatCache.get(tint);
  if (!m) {
    ensurePlantTextures();
    m = new THREE.MeshStandardMaterial({
      map: medallionTex,
      color: tint,
      emissiveMap: medallionTex,
      emissive: tint,
      emissiveIntensity: 0.35,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    bloomDiscMatCache.set(tint, m);
  }
  return m;
}

/**
 * Frond material: the foliage painting on a bent strip (the
 * painting's leaf clusters read as leaflets along the frond),
 * double-sided. The strip's own UVs carry the repeat, so the
 * shared base texture is used as-is.
 */
const frondMatCache = new Map<string, THREE.MeshStandardMaterial>();
function frondMat(tint: string): THREE.MeshStandardMaterial {
  let m = frondMatCache.get(tint);
  if (!m) {
    ensurePlantTextures();
    m = new THREE.MeshStandardMaterial({
      map: foliageTex,
      color: tint,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    frondMatCache.set(tint, m);
  }
  return m;
}

const BARK_C = "#6b4a2f";
const STEM_C = "#6f4b2c";
const CORE_C = "#1e3a17";

function v3(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

// --- shared plant geometries ---------------------------------------------------
// All cached: lobes share six displaced-sphere variants (scaled
// per instance), discs and balls are bucketed by size, fronds by
// rounded dimensions. Nothing per-placement is allocated twice.

const lobeGeoCache = new Map<number, THREE.SphereGeometry>();
/**
 * One canopy lobe: a unit sphere displaced by a few sine waves
 * along random axes (a pure function of direction, so the seam
 * vertices displace identically), giving an irregular organic
 * lump with smooth normals. Six seeded variants, shared by every
 * plant. The UV poles are turned to ±X so the foliage painting
 * never swirls into a rosette on a crown.
 */
function lobeGeo(variant: number): THREE.SphereGeometry {
  const key = ((variant % 6) + 6) % 6;
  let geo = lobeGeoCache.get(key);
  if (geo) return geo;
  const rand = mulberry32(9100 + key * 131);
  const waves = Array.from({ length: 4 }, () => ({
    ax: v3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize(),
    f: 1.6 + rand() * 1.9,
    p: rand() * Math.PI * 2,
    a: 0.5 + rand() * 0.5,
  }));
  const aSum = waves.reduce((s, w) => s + w.a, 0);
  geo = new THREE.SphereGeometry(1, 22, 16);
  const pos = geo.getAttribute("position");
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(pos, i).normalize();
    let d = 0;
    for (const w of waves) d += w.a * Math.sin(w.f * n.dot(w.ax) + w.p);
    const s = 1 + 0.13 * (d / aSum);
    pos.setXYZ(i, n.x * s, n.y * s, n.z * s);
  }
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  lobeGeoCache.set(key, geo);
  return geo;
}

const discGeoCache = new Map<number, THREE.CircleGeometry>();
/** A flat disc for a bloom medallion (CircleGeometry's UVs span
    the disc, so the painting's rose lands centred, leaf ring at
    the rim). */
function discGeo(size: number): THREE.CircleGeometry {
  const key = Math.round(size * 20);
  let geo = discGeoCache.get(key);
  if (!geo) {
    geo = new THREE.CircleGeometry(size / 2, 20);
    discGeoCache.set(key, geo);
  }
  return geo;
}

const ballGeoCache = new Map<number, THREE.SphereGeometry>();
/** A small plain ball (fruit), bucketed by size. */
function ballGeo(size: number): THREE.SphereGeometry {
  const key = Math.round(size * 20);
  let geo = ballGeoCache.get(key);
  if (!geo) {
    geo = new THREE.SphereGeometry(size / 2, 10, 8);
    ballGeoCache.set(key, geo);
  }
  return geo;
}

const frondGeoCache = new Map<string, THREE.BufferGeometry>();
/**
 * A frond: a tapering strip that grows up (+Y) and bends toward
 * +X as it goes, the bend steepening with `droop`. Three verts
 * per station — a raised centre ridge with the edges folded
 * down — so it catches light like a real leaf instead of a flat
 * card. UV v runs 2.2 repeats along the length.
 */
function frondGeo(
  len: number,
  wid: number,
  droop: number,
): THREE.BufferGeometry {
  const key = `${Math.round(len * 4)}|${Math.round(wid * 8)}|${Math.round(droop * 8)}`;
  let geo = frondGeoCache.get(key);
  if (geo) return geo;
  const N = 9;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let p = new THREE.Vector3(0, 0, 0);
  let ang = 0; // radians turned from +Y toward +X
  const step = len / N;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    if (i > 0) {
      ang = droop * Math.pow(t, 1.15) * 1.9;
      const dir = v3(Math.sin(ang), Math.cos(ang), 0);
      p = p.clone().addScaledVector(dir, step);
    }
    const prof = Math.pow(
      Math.sin(Math.PI * (0.03 + 0.94 * Math.pow(t, 0.8))),
      0.75,
    );
    const w = (wid / 2) * Math.max(0.02, prof);
    const fold = w * 0.45;
    // left edge, centre ridge, right edge (side axis = Z)
    pos.push(p.x, p.y - fold, p.z - w, p.x, p.y, p.z, p.x, p.y - fold, p.z + w);
    uv.push(0, t * 2.2, 0.5, t * 2.2, 1, t * 2.2);
    if (i > 0) {
      const a = (i - 1) * 3;
      const b = i * 3;
      idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
    }
  }
  geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  frondGeoCache.set(key, geo);
  return geo;
}

/** A frond mesh leaned outward: geometry bends toward +X, so a
    Z-lean tips it out and a Y-yaw aims it around the crown. */
function frondMesh(
  len: number,
  wid: number,
  droop: number,
  tint: string,
  yaw: number,
  lean: number,
): THREE.Mesh {
  const m = new THREE.Mesh(frondGeo(len, wid, droop), frondMat(tint));
  m.rotation.order = "YXZ";
  m.rotation.y = yaw;
  m.rotation.z = -lean;
  m.castShadow = true;
  return m;
}

const bladeGeoCache = new Map<string, THREE.BufferGeometry>();
/** A grass blade: a unit-height cone bent into an arch (the bend
    is baked in; per-blade scale gives height and thickness). */
function bladeGeo(): THREE.BufferGeometry {
  let geo = bladeGeoCache.get("b");
  if (geo) return geo;
  geo = new THREE.ConeGeometry(0.06, 1, 5, 5);
  geo.translate(0, 0.5, 0);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) + 0.34 * y * y);
  }
  geo.computeVertexNormals();
  bladeGeoCache.set("b", geo);
  return geo;
}

// --- branching structure -------------------------------------------------------

/**
 * A tapered tube along a curve through `points` — the trunk,
 * branch and stem primitive. Radius eases r0 → r1 along its
 * length; the watercolor bark is flat color (trunks read by
 * their silhouette and shadow, like the dex's ink trunks).
 */
function tubeAlong(
  points: THREE.Vector3[],
  r0: number,
  r1: number,
  color: string,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = 7;
  const radial = 6;
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [];
  const uvA: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i]!;
    const B = frames.binormals[i]!;
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      pos.push(
        p.x + r * (cos * N.x + sin * B.x),
        p.y + r * (cos * N.y + sin * B.y),
        p.z + r * (cos * N.z + sin * B.z),
      );
      uvA.push(j / radial, t);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvA, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * A tree's woody frame: a slightly leaning tapered trunk to
 * height `h`, then `branches` curved branches forking out of its
 * upper third plus a leader — returns the branch-end points,
 * which anchor the canopy lobes so the foliage sits ON the
 * branching that carries it.
 */
function growTrunk(
  g: THREE.Group,
  o: {
    h: number;
    r: number;
    branches: number;
    reach: number;
    rise: number;
    seed: number;
    color: string;
  },
): THREE.Vector3[] {
  const rand = mulberry32(o.seed);
  const leanA = rand() * Math.PI * 2;
  const lx = Math.cos(leanA) * o.h * 0.045;
  const lz = Math.sin(leanA) * o.h * 0.045;
  g.add(
    tubeAlong(
      [v3(0, -0.15, 0), v3(lx * 0.4, o.h * 0.55, lz * 0.4), v3(lx, o.h, lz)],
      o.r,
      o.r * 0.7,
      o.color,
    ),
  );
  const ends: THREE.Vector3[] = [];
  for (let i = 0; i < o.branches; i++) {
    const a = (i / o.branches) * Math.PI * 2 + rand() * 0.9;
    const startY = o.h * (0.7 + rand() * 0.28);
    const start = v3(lx * (startY / o.h), startY, lz * (startY / o.h));
    const out = 0.55 + rand() * 0.45;
    const end = v3(
      start.x + Math.cos(a) * o.reach * out,
      o.h + o.rise * (0.55 + rand() * 0.6),
      start.z + Math.sin(a) * o.reach * out,
    );
    const mid = start.clone().lerp(end, 0.5);
    mid.y += o.rise * 0.22;
    g.add(tubeAlong([start, mid, end], o.r * 0.5, 0.025, o.color));
    ends.push(end);
  }
  const top = v3(lx * 1.5, o.h + o.rise * 1.05, lz * 1.5);
  g.add(
    tubeAlong([v3(lx, o.h * 0.88, lz), top], o.r * 0.38, 0.02, o.color),
  );
  ends.push(top);
  return ends;
}

/**
 * A bush's woody frame: `count` stems splaying from the base,
 * curving out to (reach, ~h) — returns the stem tips, which
 * anchor the canopy lobes.
 */
function growStems(
  g: THREE.Group,
  o: {
    count: number;
    h: number;
    reach: number;
    r: number;
    seed: number;
    color: string;
  },
): THREE.Vector3[] {
  const rand = mulberry32(o.seed);
  const ends: THREE.Vector3[] = [];
  for (let i = 0; i < o.count; i++) {
    const a = (i / o.count) * Math.PI * 2 + rand() * 0.8;
    const base = v3(Math.cos(a) * 0.07, -0.05, Math.sin(a) * 0.07);
    const endR = o.reach * (0.55 + rand() * 0.5);
    const end = v3(
      Math.cos(a) * endR,
      o.h * (0.85 + rand() * 0.3),
      Math.sin(a) * endR,
    );
    const mid = base.clone().lerp(end, 0.5);
    mid.x *= 0.6;
    mid.z *= 0.6;
    g.add(tubeAlong([base, mid, end], o.r, o.r * 0.45, o.color));
    ends.push(end);
  }
  return ends;
}

// --- canopy clusters -----------------------------------------------------------

interface Lobe {
  c: THREE.Vector3;
  rx: number;
  ry: number;
  rz: number;
}

/** One foliage lobe mesh at `c`, radius r, vertically flattened
    by `flat`. */
function lobeMesh(
  c: THREE.Vector3,
  r: number,
  flat: number,
  tint: string,
  seed: number,
  leafR?: number,
): THREE.Mesh {
  const rand = mulberry32(seed);
  const m = new THREE.Mesh(
    lobeGeo(Math.floor(rand() * 6)),
    foliageMat(tint, foliageRep(leafR ?? r)),
  );
  m.position.copy(c);
  m.scale.set(r, r * flat, r * (0.85 + rand() * 0.3));
  m.rotation.y = rand() * Math.PI * 2;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * A canopy: one dark under-canopy mass at 0.8x (gaps between
 * lobes read as shadowed interior, never see-through) plus a
 * cluster of flattened lobes — one at each branch/stem anchor,
 * one on the crown, the rest filled over the envelope with
 * varied sizes, so the silhouette is irregular and lumpy in a
 * natural way. Returns the lobes for bloom / fruit placement.
 */
function addCanopyCluster(
  g: THREE.Group,
  o: {
    c: THREE.Vector3;
    rx: number;
    ry: number;
    rz: number;
    lobes: number;
    seed: number;
    tint: string;
    anchors?: THREE.Vector3[];
    leafR?: number;
  },
): Lobe[] {
  const rand = mulberry32(o.seed + 5);
  const mainR = (o.rx + o.rz) / 2;
  const core = new THREE.Mesh(
    lobeGeo(Math.abs(o.seed) % 6),
    mat(CORE_C, 1),
  );
  core.position.copy(o.c);
  core.scale.set(o.rx * 0.8, o.ry * 0.8, o.rz * 0.8);
  core.receiveShadow = true;
  g.add(core);

  const lobes: Lobe[] = [];
  const addLobe = (c: THREE.Vector3, r: number) => {
    const flat = 0.6 + rand() * 0.22;
    const m = lobeMesh(c, r, flat, o.tint, o.seed + lobes.length * 17, o.leafR);
    g.add(m);
    lobes.push({ c, rx: r, ry: r * flat, rz: r * (0.85 + rand() * 0.3) });
  };
  for (const a of o.anchors ?? []) {
    const out = a.clone().sub(o.c).multiplyScalar(0.12);
    addLobe(a.clone().add(out), mainR * (0.38 + rand() * 0.16));
  }
  addLobe(
    v3(o.c.x, o.c.y + o.ry * 0.5, o.c.z),
    mainR * (0.5 + rand() * 0.14),
  );
  const target = Math.max(o.lobes, lobes.length);
  let guard = 0;
  while (lobes.length < target && guard++ < target * 5) {
    const theta = rand() * Math.PI * 2;
    const dy = -0.55 + rand() * 1.45;
    const s = Math.sqrt(Math.max(0, 1 - dy * dy));
    const dir = v3(Math.cos(theta) * s, dy, Math.sin(theta) * s);
    const rr =
      1 /
      Math.sqrt(
        (dir.x / o.rx) ** 2 + (dir.y / o.ry) ** 2 + (dir.z / o.rz) ** 2,
      );
    addLobe(
      o.c.clone().addScaledVector(dir, rr * 0.45),
      mainR * (0.34 + rand() * 0.26),
    );
  }
  return lobes;
}

/**
 * `count` spots on the lobes' surfaces (weighted by lobe size),
 * spread over the whole visible surface with a mild top bias;
 * with `clusters` > 0 the spots group into sprays around a few
 * anchor directions (floribunda / grandiflora).
 */
function lobeSpots(
  lobes: Lobe[],
  count: number,
  seed: number,
  clusters = 0,
  upBias = 0.35,
): { p: THREE.Vector3; n: THREE.Vector3 }[] {
  const rand = mulberry32(seed);
  const weights = lobes.map((l) => l.rx * l.rz);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const pickLobe = (): Lobe => {
    let pick = rand() * totalW;
    for (let k = 0; k < lobes.length; k++) {
      pick -= weights[k]!;
      if (pick <= 0) return lobes[k]!;
    }
    return lobes[lobes.length - 1]!;
  };
  const spotOn = (
    lobe: Lobe,
    dir: THREE.Vector3,
  ): { p: THREE.Vector3; n: THREE.Vector3 } => {
    const rr =
      1 /
      Math.sqrt(
        (dir.x / lobe.rx) ** 2 +
          (dir.y / lobe.ry) ** 2 +
          (dir.z / lobe.rz) ** 2,
      );
    const p = lobe.c.clone().addScaledVector(dir, rr);
    const n = v3(
      dir.x / (lobe.rx * lobe.rx),
      dir.y / (lobe.ry * lobe.ry),
      dir.z / (lobe.rz * lobe.rz),
    ).normalize();
    return { p, n };
  };
  const sampleDir = (bias: number): THREE.Vector3 => {
    const theta = rand() * Math.PI * 2;
    const dy = -0.3 + 1.3 * Math.pow(rand(), 1 - bias * 0.5);
    const s = Math.sqrt(Math.max(0, 1 - dy * dy));
    return v3(Math.cos(theta) * s, dy, Math.sin(theta) * s);
  };
  const spots: { p: THREE.Vector3; n: THREE.Vector3 }[] = [];
  if (clusters > 0) {
    const per = Math.ceil(count / clusters);
    for (let c = 0; c < clusters && spots.length < count; c++) {
      const lobe = pickLobe();
      const anchor = sampleDir(0.6);
      for (let i = 0; i < per && spots.length < count; i++) {
        const dir = anchor
          .clone()
          .add(v3((rand() - 0.5) * 0.55, (rand() - 0.5) * 0.55, (rand() - 0.5) * 0.55))
          .normalize();
        spots.push(spotOn(lobe, dir));
      }
    }
  }
  while (spots.length < count) {
    spots.push(spotOn(pickLobe(), sampleDir(upBias)));
  }
  return spots;
}

/**
 * Pins `count` bloom medallions onto the lobes: each is a FLAT
 * DISC wearing the medallion painting (rose undistorted at its
 * centre, painted leaf ring at the rim blending into the lobe),
 * facing outward along the surface normal with a random spin
 * and a slight natural tilt, seated just proud of the surface
 * so the rim tucks against the foliage. bloom2 tints every
 * third disc on bicolor varieties.
 */
function placeBloomDiscs(
  g: THREE.Group,
  lobes: Lobe[],
  count: number,
  size: number,
  bloom: string,
  bloom2: string | undefined,
  seed: number,
  clusters = 0,
  upBias = 0.35,
): void {
  const rand = mulberry32(seed + 31);
  const spots = lobeSpots(lobes, count, seed + 7, clusters, upBias);
  const Z = v3(0, 0, 1);
  spots.forEach((s, k) => {
    const sz = size * (0.85 + rand() * 0.35);
    const m = new THREE.Mesh(
      discGeo(sz),
      bloomDiscMat(bloom2 && k % 3 === 2 ? bloom2 : bloom),
    );
    m.position.copy(s.p).addScaledVector(s.n, sz * 0.05);
    m.quaternion.setFromUnitVectors(Z, s.n);
    m.quaternion.premultiply(
      new THREE.Quaternion().setFromAxisAngle(s.n, rand() * Math.PI * 2),
    );
    const ref = Math.abs(s.n.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
    const tangent = new THREE.Vector3().crossVectors(s.n, ref).normalize();
    m.quaternion.premultiply(
      new THREE.Quaternion().setFromAxisAngle(tangent, (rand() - 0.5) * 0.45),
    );
    g.add(m);
  });
}

/**
 * Flower heads for the flowering shrubs (hydrangea, gardenia,
 * azalea): a small displaced-sphere cluster ball per head — it
 * reads as a ball of tiny florets, not a bead — seated on the
 * lobe surface.
 */
function placeFlowerHeads(
  g: THREE.Group,
  lobes: Lobe[],
  count: number,
  size: number,
  colors: string[],
  seed: number,
): void {
  const rand = mulberry32(seed + 43);
  const spots = lobeSpots(lobes, count, seed + 13);
  spots.forEach((s, k) => {
    const sz = size * (0.85 + rand() * 0.35);
    const m = new THREE.Mesh(
      lobeGeo(Math.floor(rand() * 6)),
      mat(colors[k % colors.length]!, 0.95),
    );
    m.position.copy(s.p).addScaledVector(s.n, sz * 0.2);
    m.scale.set(sz, sz * 0.72, sz);
    m.rotation.y = rand() * Math.PI * 2;
    g.add(m);
  });
}

/** Fruit scattered on the lobes: small balls half-sunk in the
    foliage surface. */
function placeFruit(
  g: THREE.Group,
  lobes: Lobe[],
  count: number,
  size: number,
  colors: string[],
  seed: number,
): void {
  const rand = mulberry32(seed + 53);
  const spots = lobeSpots(lobes, count, seed + 19);
  spots.forEach((s, k) => {
    const m = new THREE.Mesh(
      ballGeo(size),
      mat(colors[k % colors.length]!, 0.7),
    );
    m.position.copy(s.p).addScaledVector(s.n, size * 0.18);
    g.add(m);
  });
}

// --- roses ---------------------------------------------------------------------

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
    // Climbing rose on its own little trellis: two posts and an
    // arch (the frame is the plant's support, kept), stems as
    // curved tubes climbing the posts and following the arch,
    // lobe clusters along the frame, discs on the lobes.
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
    for (const side of [-1, 1]) {
      g.add(
        tubeAlong(
          [
            v3(side * archR * 0.92, -0.05, 0.07),
            v3(side * archR * 1.02, postH * 0.5, -0.05),
            v3(side * archR * 0.94, postH * 0.95, 0.04),
          ],
          0.038,
          0.02,
          STEM_C,
        ),
      );
    }
    const archPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const a = (i / 4) * Math.PI;
      archPts.push(
        v3(Math.cos(a) * archR, postH + Math.sin(a) * archR, i % 2 ? 0.06 : -0.06),
      );
    }
    g.add(tubeAlong(archPts, 0.03, 0.015, STEM_C));

    const lobes: Lobe[] = [];
    const tubeR = Math.min(0.55, Math.max(0.34, d / 6.5));
    const nArch = 7;
    for (let i = 0; i < nArch; i++) {
      const a = (Math.PI * (i + 0.5)) / nArch;
      const c = v3(Math.cos(a) * archR, postH + Math.sin(a) * archR, 0);
      g.add(lobeMesh(c, tubeR, 0.72, tint, seed + i * 7));
      lobes.push({ c, rx: tubeR, ry: tubeR * 0.72, rz: tubeR });
    }
    for (const side of [-1, 1]) {
      const c = v3(side * archR, postH * 0.5, 0);
      const m = lobeMesh(c, tubeR * 0.92, 1.5, tint, seed + 40 + side);
      g.add(m);
      lobes.push({ c, rx: tubeR * 0.92, ry: tubeR * 1.38, rz: tubeR * 0.92 });
    }
    placeBloomDiscs(g, lobes, 15, 0.3, bloom, bloom2, seed + 11);
    return;
  }

  if (kind === "gc") {
    // Groundcover: a low, wide mat of small lobes hugging the
    // ground (no stems — a mat is correct), discs across its top.
    const core = new THREE.Mesh(lobeGeo(Math.abs(seed) % 6), mat(CORE_C, 1));
    core.position.set(0, H * 0.3, 0);
    core.scale.set(R * 0.85, H * 0.3, R * 0.85);
    g.add(core);
    const lobes: Lobe[] = [];
    const rand = mulberry32(seed + 3);
    const addMat = (c: THREE.Vector3, r: number) => {
      g.add(lobeMesh(c, r, 0.5, tint, seed + lobes.length * 13));
      lobes.push({ c, rx: r, ry: r * 0.5, rz: r });
    };
    addMat(v3(0, H * 0.36, 0), R * 0.52);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rand() * 0.7;
      addMat(
        v3(Math.cos(a) * R * 0.42, H * 0.3, Math.sin(a) * R * 0.42),
        R * (0.42 + rand() * 0.12),
      );
    }
    placeBloomDiscs(g, lobes, 20, 0.22, bloom, bloom2, seed + 11, 0, 0.6);
    return;
  }

  if (kind === "tr") {
    // Tree rose: a taller clear trunk forking into short
    // branches, then the cluster — the standard's graft head.
    const ends = growTrunk(g, {
      h: H * 0.58,
      r: 0.06,
      branches: 3,
      reach: R * 0.42,
      rise: H * 0.12,
      seed,
      color: BARK_C,
    });
    const lobes = addCanopyCluster(g, {
      c: v3(0, H * 0.8, 0),
      rx: R * 0.95,
      ry: H * 0.22,
      rz: R * 0.95,
      lobes: 6,
      seed,
      tint,
      anchors: ends,
    });
    placeBloomDiscs(g, lobes, 14, 0.3, bloom, bloom2, seed + 11);
    return;
  }

  // Bush forms: a splay of curved stems carrying a lobe cluster.
  let stemCount = 5;
  let stemTop = 0.5;
  let stemReach = 0.42;
  let cyF = 0.7;
  let ryF = 0.3;
  let lobeCount = 6;
  let bloomCount = 8;
  let bloomSize = 0.42;
  let bloomClusters = 0;
  if (kind === "fl") {
    stemCount = 6; stemTop = 0.42; stemReach = 0.5;
    cyF = 0.62; ryF = 0.36; lobeCount = 7;
    bloomCount = 18; bloomSize = 0.3; bloomClusters = 5;
  } else if (kind === "gf") {
    stemTop = 0.55; cyF = 0.72; ryF = 0.28;
    bloomCount = 12; bloomSize = 0.4; bloomClusters = 4;
  } else if (kind === "sh") {
    stemCount = 6; stemTop = 0.45; stemReach = 0.55;
    cyF = 0.58; ryF = 0.4; lobeCount = 8;
    bloomCount = 18; bloomSize = 0.3;
  }
  const ends = growStems(g, {
    count: stemCount,
    h: H * stemTop,
    reach: R * stemReach,
    r: 0.04,
    seed: seed + 3,
    color: STEM_C,
  });
  const lobes = addCanopyCluster(g, {
    c: v3(0, H * cyF, 0),
    rx: R * 0.95,
    ry: H * ryF,
    rz: R * 0.95,
    lobes: lobeCount,
    seed,
    tint,
    anchors: ends,
  });
  placeBloomDiscs(g, lobes, bloomCount, bloomSize, bloom, bloom2, seed + 11, bloomClusters);
}

// --- shrubs, trees, and the non-woody kinds ------------------------------------

/**
 * A leafy bush on splayed stems with a lobe-cluster canopy —
 * the shared form for shrubs, berry bushes and flowering
 * shrubs, with fruit or flower heads scattered on the lobes.
 * `treeForm` swaps the stems for a taller clear trunk (Tree
 * Form Gardenia, per Jonathan's rule for tree-form plants).
 */
function buildBush(
  g: THREE.Group,
  o: {
    d: number;
    seed: number;
    plantType: string;
    fruit?: { colors: string[]; size: number; count: number };
    flowers?: { colors: string[]; size: number; count: number };
    treeForm?: boolean;
  },
): void {
  const d = o.d;
  const R = d / 2;
  const H = d * 0.92;
  const tint = FOLIAGE_TINTS[Math.abs(o.seed) % FOLIAGE_TINTS.length]!;
  let anchors: THREE.Vector3[];
  let c: THREE.Vector3;
  let ry: number;
  if (o.treeForm) {
    anchors = growTrunk(g, {
      h: 2.0,
      r: 0.075,
      branches: 3,
      reach: R * 0.5,
      rise: 0.5,
      seed: o.seed,
      color: BARK_C,
    });
    c = v3(0, 2.0 + R * 0.6, 0);
    ry = R * 0.64;
  } else {
    anchors = growStems(g, {
      count: 5,
      h: H * 0.45,
      reach: R * 0.42,
      r: 0.05,
      seed: o.seed + 3,
      color: BARK_C,
    });
    c = v3(0, H * 0.6, 0);
    ry = H * 0.4;
  }
  const lobes = addCanopyCluster(g, {
    c,
    rx: R * 0.98,
    ry,
    rz: R * 0.98,
    lobes: 7,
    seed: o.seed,
    tint,
    anchors,
  });
  if (o.fruit) {
    placeFruit(g, lobes, o.fruit.count, o.fruit.size, o.fruit.colors, o.seed + 21);
  }
  if (o.flowers) {
    placeFlowerHeads(g, lobes, o.flowers.count, o.flowers.size, o.flowers.colors, o.seed + 23);
  }
}

/** Evergreens: stacked cone layers wearing the foliage painting
    (Japanese Yew, Pringle Dwarf Yew), or — for the columnar
    Podocarpus — a stack of flattened lobes up a short trunk. */
function buildEvergreen(
  g: THREE.Group,
  plantType: string,
  d: number,
  seed: number,
): void {
  const rand = mulberry32(seed);
  const tint = "#b7ccb0";
  if (plantType.includes("Podocarpus")) {
    const H = Math.max(4.2, d * 1.9);
    g.add(mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 6), BARK_C, 0, 0.25, 0));
    const n = 6;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const y = 0.55 + (H - 1.0) * f;
      const r = (d / 2) * (0.95 - 0.18 * f) * (0.92 + rand() * 0.16);
      const m = lobeMesh(v3((rand() - 0.5) * 0.14, y, (rand() - 0.5) * 0.14), r, 0.62, tint, seed + i * 7);
      g.add(m);
    }
    return;
  }
  const H = Math.max(2.4, d * 1.08);
  g.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.55, 6), BARK_C, 0, 0.27, 0));
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const coneR = (d / 2) * (1 - f * 0.6);
    const coneH = H * 0.38;
    const baseY = 0.3 + f * (H - 1.1);
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(coneR, coneH, 20, 1),
      foliageMat(i % 2 ? tint : "#a9c2a2", foliageRep(coneR)),
    );
    m.position.set(0, baseY + coneH / 2, 0);
    m.rotation.y = rand() * Math.PI * 2;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  const tip = lobeMesh(v3(0, H + 0.1, 0), d * 0.13, 0.9, tint, seed + 31);
  g.add(tip);
}

/** Palm: a curved tapered trunk and a crown of long arching
    fronds, plus two hanging dead fronds and a fruit cluster. */
function buildPalm(g: THREE.Group, d: number, seed: number): void {
  const rand = mulberry32(seed);
  const H = Math.min(6, Math.max(3.6, d * 0.62));
  const leanA = rand() * Math.PI * 2;
  const lx = Math.cos(leanA) * 0.5;
  const lz = Math.sin(leanA) * 0.5;
  g.add(
    tubeAlong(
      [v3(0, -0.1, 0), v3(lx * 0.3, H * 0.52, lz * 0.3), v3(lx, H, lz)],
      0.21,
      0.13,
      "#7a6248",
    ),
  );
  const crown = v3(lx, H + 0.1, lz);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const f = frondMesh(
      d * 0.44,
      0.85,
      1.05,
      "#eef5e6",
      (i / n) * Math.PI * 2 + rand() * 0.5,
      0.55 + rand() * 0.65,
    );
    f.position.copy(crown);
    g.add(f);
  }
  for (let i = 0; i < 2; i++) {
    const f = frondMesh(
      d * 0.34,
      0.6,
      1.3,
      "#d8c49a",
      rand() * Math.PI * 2,
      2.1 + rand() * 0.3,
    );
    f.position.copy(crown);
    g.add(f);
  }
  for (const s of [-1, 1]) {
    const nut = new THREE.Mesh(ballGeo(0.34), mat("#6b5136", 0.9));
    nut.position.set(crown.x + s * 0.17, crown.y - 0.24, crown.z + s * 0.08);
    g.add(nut);
  }
}

/**
 * Ornamental grasses: a cluster of tapered, arching blade-cones
 * in varied greens over a low foliage mound. Pink Muhly gets
 * its pink haze (soft pink lobes riding the blades); Pampas
 * gets cream plumes.
 */
function buildGrass(
  g: THREE.Group,
  plantType: string,
  d: number,
  seed: number,
): void {
  const rand = mulberry32(seed);
  const R = d / 2;
  const H = Math.max(1.1, d * 0.52);
  const core = new THREE.Mesh(lobeGeo(Math.abs(seed) % 6), mat(CORE_C, 1));
  core.position.set(0, H * 0.14, 0);
  core.scale.set(R * 0.7, H * 0.16, R * 0.7);
  g.add(core);
  g.add(lobeMesh(v3(0, H * 0.2, 0), R * 0.55, 0.5, "#cfe0bd", seed + 2, R * 0.4));
  const greens = ["#67963c", "#598636", "#71a047"];
  const blades = 16;
  for (let i = 0; i < blades; i++) {
    const a = rand() * Math.PI * 2;
    const rr = R * (0.1 + rand() * 0.62);
    const b = new THREE.Mesh(
      bladeGeo(),
      mat(greens[i % greens.length]!, 0.95),
    );
    b.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    b.scale.set(1.5 + rand() * 0.9, H * (0.7 + rand() * 0.5), 1.5 + rand() * 0.9);
    b.rotation.order = "YXZ";
    b.rotation.y = rand() * Math.PI * 2;
    b.rotation.x = Math.sin(a) * 0.22 * (rr / R);
    b.rotation.z = -Math.cos(a) * 0.22 * (rr / R);
    b.castShadow = true;
    g.add(b);
  }
  if (plantType.includes("Muhly")) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rand() * 0.8;
      const m = new THREE.Mesh(
        lobeGeo(Math.floor(rand() * 6)),
        mat("#d98aa8", 1),
      );
      m.position.set(Math.cos(a) * R * 0.35, H * 0.78, Math.sin(a) * R * 0.35);
      m.scale.set(R * 0.42, R * 0.26, R * 0.42);
      g.add(m);
    }
  } else if (plantType.includes("Pampas")) {
    for (let i = 0; i < 4; i++) {
      const a = rand() * Math.PI * 2;
      const plume = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, H * 0.55, 6),
        mat("#dcc7a0", 1),
      );
      plume.position.set(Math.cos(a) * R * 0.2, H + H * 0.22, Math.sin(a) * R * 0.2);
      plume.rotation.set((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3);
      g.add(plume);
    }
  }
}

/** Potted cacti: a terracotta pot holding stacked, segmented
    rounded columns of varied heights. */
function buildCactus(g: THREE.Group, d: number, seed: number): void {
  const rand = mulberry32(seed);
  const potTopR = d * 0.27;
  const potH = 0.5;
  g.add(
    mesh(new THREE.CylinderGeometry(potTopR, potTopR * 0.78, potH, 12), "#a15c38", 0, potH / 2, 0),
  );
  g.add(
    mesh(new THREE.CylinderGeometry(potTopR * 1.07, potTopR * 1.07, 0.09, 12), "#b06a42", 0, potH - 0.04, 0),
  );
  const column = (
    x: number,
    z: number,
    r: number,
    len: number,
    tilt: number,
  ) => {
    const m = new THREE.Mesh(
      new THREE.CapsuleGeometry(r, len, 4, 10),
      mat("#3e7d3a", 0.95),
    );
    m.position.set(x, potH + (len + 2 * r) / 2 - 0.06, z);
    m.rotation.z = tilt;
    m.castShadow = true;
    g.add(m);
    return m;
  };
  column(0, 0, 0.29, 0.85, 0.03);
  column(potTopR * 0.52, 0.1, 0.19, 0.42, -0.07);
  column(-potTopR * 0.5, -0.12, 0.15, 0.26, 0.09);
  const flower = new THREE.Mesh(ballGeo(0.15), mat("#d96f8a", 0.8));
  flower.position.set(0.02, potH + 1.5 + rand() * 0.05, 0);
  g.add(flower);
}

/** Aloe: a rosette of thick tapered spikes in two rings over a
    small pot. */
function buildAloe(g: THREE.Group, d: number, seed: number): void {
  const rand = mulberry32(seed);
  const potTopR = d * 0.26;
  const potH = 0.42;
  g.add(
    mesh(new THREE.CylinderGeometry(potTopR, potTopR * 0.78, potH, 12), "#a15c38", 0, potH / 2, 0),
  );
  const spikeGeo = new THREE.ConeGeometry(0.17, 1, 6);
  spikeGeo.translate(0, 0.5, 0);
  const shades = ["#4d8a52", "#437a47", "#5f9a68"];
  const spike = (
    a: number,
    ringR: number,
    len: number,
    tilt: number,
    k: number,
  ) => {
    const m = new THREE.Mesh(spikeGeo, mat(shades[k % shades.length]!, 0.9));
    m.position.set(Math.cos(a) * ringR, potH - 0.03, Math.sin(a) * ringR);
    m.scale.set(1, len, 0.55);
    // Aim +Y along the outward-tilted direction, then a random
    // twist about the spike's own axis so the flattened leaves
    // don't all face the same way.
    const dir = v3(
      Math.cos(a) * Math.sin(tilt),
      Math.cos(tilt),
      Math.sin(a) * Math.sin(tilt),
    );
    m.quaternion.setFromUnitVectors(v3(0, 1, 0), dir);
    m.rotateY(rand() * Math.PI * 2);
    m.castShadow = true;
    g.add(m);
  };
  for (let i = 0; i < 7; i++) {
    spike((i / 7) * Math.PI * 2 + rand() * 0.3, 0.15, 0.85, 0.8, i);
  }
  for (let i = 0; i < 5; i++) {
    spike((i / 5) * Math.PI * 2 + 0.4 + rand() * 0.3, 0.08, 1.0, 0.38, i + 1);
  }
  spike(rand() * Math.PI * 2, 0, 1.15, 0.06, 2);
}

/** Fern: a ground-level rosette of arching fronds. */
function buildFern(g: THREE.Group, d: number, seed: number): void {
  const rand = mulberry32(seed);
  const core = new THREE.Mesh(lobeGeo(Math.abs(seed) % 6), mat(CORE_C, 1));
  core.position.set(0, 0.12, 0);
  core.scale.set(0.3, 0.14, 0.3);
  g.add(core);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const f = frondMesh(
      d * 0.62,
      0.36,
      1.0,
      "#b9d2ac",
      (i / n) * Math.PI * 2 + rand() * 0.4,
      0.75 + rand() * 0.4,
    );
    f.position.set(0, 0.05, 0);
    g.add(f);
  }
}

/** Grape vine: posts and a crossbar scaled to the def's spread,
    woody stems climbing the posts, and a hedge of flattened
    lobes along the bar. */
function buildGrape(g: THREE.Group, d: number, seed: number): void {
  const tint = FOLIAGE_TINTS[Math.abs(seed) % FOLIAGE_TINTS.length]!;
  const half = d / 2 - 0.25;
  for (const side of [-1, 1]) {
    g.add(
      mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.3, 6), "#7a6248", side * half, 1.15, 0),
    );
    g.add(
      tubeAlong(
        [
          v3(side * half * 0.94, -0.05, 0.09),
          v3(side * half * 1.01, 1.1, -0.06),
          v3(side * half * 0.96, 2.1, 0.03),
        ],
        0.05,
        0.03,
        STEM_C,
      ),
    );
  }
  const bar = mesh(new THREE.CylinderGeometry(0.07, 0.07, d - 0.2, 6), "#7a6248", 0, 2.15, 0);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  const core = new THREE.Mesh(lobeGeo(Math.abs(seed) % 6), mat(CORE_C, 1));
  core.position.set(0, 1.92, 0);
  core.scale.set(d * 0.42, 0.5, 0.75);
  g.add(core);
  const rand = mulberry32(seed + 9);
  const n = Math.max(3, Math.round(d / 1.7));
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const c = v3(f * (d / 2 - 0.85), 1.98 + rand() * 0.22, (rand() - 0.5) * 0.5);
    g.add(lobeMesh(c, 0.95, 0.62, tint, seed + i * 11));
  }
}

// --- the dispatch ---------------------------------------------------------------

function buildPlant(
  plantType: string,
  pw?: number | null,
  pd?: number | null,
): THREE.Group {
  const def = plantByType(plantType);
  const g = new THREE.Group();
  const d = def.diameter;
  const R = d / 2;
  // Rose metadata (present on rose defs only): mature height from
  // the plan cards rides in def.h, and the bloom colors tint the
  // model's blossoms. The seed varies the growth per variety.
  const hgt = def.h ?? 3.5;
  const bloom = def.bloom ?? "#c93a4a";
  const bloom2 = def.bloom2;
  const seed = [...plantType].reduce((a, c) => a + c.charCodeAt(0), 11);
  const tint = FOLIAGE_TINTS[Math.abs(seed) % FOLIAGE_TINTS.length]!;
  switch (def.icon) {
    case "shadeTree": {
      const trunkH = Math.min(3.8, Math.max(2.6, d * 0.24));
      const ends = growTrunk(g, {
        h: trunkH,
        r: 0.4,
        branches: 5,
        reach: R * 0.5,
        rise: R * 0.24,
        seed,
        color: BARK_C,
      });
      addCanopyCluster(g, {
        c: v3(0, trunkH + R * 0.32, 0),
        rx: R * 0.99,
        ry: R * 0.47,
        rz: R * 0.99,
        lobes: 10,
        seed,
        tint,
        anchors: ends,
      });
      break;
    }
    case "fruitTree": {
      const trunkH = Math.min(3.4, Math.max(2.4, d * 0.22));
      const ends = growTrunk(g, {
        h: trunkH,
        r: 0.32,
        branches: 5,
        reach: R * 0.48,
        rise: R * 0.22,
        seed,
        color: BARK_C,
      });
      const lobes = addCanopyCluster(g, {
        c: v3(0, trunkH + R * 0.3, 0),
        rx: R * 0.99,
        ry: R * 0.48,
        rz: R * 0.99,
        lobes: 9,
        seed,
        tint,
        anchors: ends,
      });
      placeFruit(g, lobes, 11, 0.27, ["#d96f32", "#c93a2e"], seed + 21);
      break;
    }
    case "grapeVine": {
      buildGrape(g, d, seed);
      break;
    }
    case "berryBush": {
      const fruitColor = plantType.includes("Raspberry")
        ? "#c93a5e"
        : plantType.includes("Blackberry")
          ? "#46325e"
          : plantType.includes("Blueberry")
            ? "#5468a8"
            : "#7a3a6e";
      buildBush(g, {
        d,
        seed,
        plantType,
        fruit: { colors: [fruitColor], size: 0.15, count: 12 },
      });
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
      buildBush(g, { d, seed, plantType });
      break;
    }
    case "squash":
    case "cucumber": {
      // A low vine mat: flattened lobes over a dark core, with a
      // coarser foliage repeat so the leaves read big.
      const core = new THREE.Mesh(lobeGeo(Math.abs(seed) % 6), mat(CORE_C, 1));
      core.position.set(0, 0.2, 0);
      core.scale.set(R * 0.85, 0.26, R * 0.85);
      g.add(core);
      const rand = mulberry32(seed + 4);
      g.add(lobeMesh(v3(0, 0.36, 0), R * 0.52, 0.45, tint, seed + 1, R * 0.3));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + rand() * 0.7;
        g.add(
          lobeMesh(
            v3(Math.cos(a) * R * 0.4, 0.3, Math.sin(a) * R * 0.4),
            R * (0.42 + rand() * 0.12),
            0.45,
            tint,
            seed + 3 + i * 7,
            R * 0.3,
          ),
        );
      }
      break;
    }
    case "tomato": {
      const ends = growStems(g, {
        count: 4,
        h: 0.85,
        reach: 0.4,
        r: 0.03,
        seed: seed + 3,
        color: "#4c7a36",
      });
      const lobes = addCanopyCluster(g, {
        c: v3(0, 1.05, 0),
        rx: R * 0.98,
        ry: 0.62,
        rz: R * 0.98,
        lobes: 5,
        seed,
        tint,
        anchors: ends,
      });
      placeFruit(g, lobes, 7, 0.16, ["#c93a2e"], seed + 21);
      break;
    }
    case "pepper": {
      const ends = growStems(g, {
        count: 3,
        h: 0.5,
        reach: 0.3,
        r: 0.025,
        seed: seed + 3,
        color: "#4c7a36",
      });
      const lobes = addCanopyCluster(g, {
        c: v3(0, 0.66, 0),
        rx: R * 0.98,
        ry: 0.44,
        rz: R * 0.98,
        lobes: 4,
        seed,
        tint,
        anchors: ends,
      });
      placeFruit(g, lobes, 5, 0.11, ["#d96f32"], seed + 21);
      break;
    }
    case "sunflower": {
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.075, 2.7, 6), "#4c8a36", 0, 1.35, 0));
      for (const [fy, fl] of [
        [1.05, 0.7],
        [1.65, 2.4],
      ] as const) {
        const f = frondMesh(1.0, 0.42, 0.8, "#cfe0bd", fl, 0.95);
        f.position.set(0, fy, 0);
        g.add(f);
      }
      const head = new THREE.Group();
      const back = new THREE.Mesh(
        new THREE.SphereGeometry(0.52, 16, 8, 0, Math.PI * 2, 0, 0.95),
        mat("#e8b93a", 0.9),
      );
      back.geometry.rotateX(Math.PI / 2);
      back.scale.set(1, 1, 0.35);
      head.add(back);
      const face = new THREE.Mesh(
        new THREE.SphereGeometry(0.31, 14, 8, 0, Math.PI * 2, 0, 0.95),
        mat("#5a3d27", 0.95),
      );
      face.geometry.rotateX(Math.PI / 2);
      face.scale.set(1, 1, 0.4);
      face.position.z = 0.1;
      head.add(face);
      head.position.set(0, 2.82, 0);
      head.rotation.set(-0.38, 0.5, 0);
      g.add(head);
      break;
    }
    case "corn": {
      const rand = mulberry32(seed + 6);
      for (const [ox, oz] of [
        [0, 0],
        [0.42, 0.2],
        [-0.38, 0.28],
      ] as const) {
        g.add(
          tubeAlong(
            [v3(ox, -0.05, oz), v3(ox * 1.12, 1.7, oz * 1.12), v3(ox * 1.3, 3.3, oz * 1.3)],
            0.05,
            0.028,
            "#6f9c3a",
          ),
        );
        for (let k = 0; k < 4; k++) {
          const f = frondMesh(
            1.15,
            0.3,
            0.9,
            "#cfe0b8",
            rand() * Math.PI * 2,
            0.65 + rand() * 0.5,
          );
          f.position.set(ox * 1.15, 1.15 + k * 0.62, oz * 1.15);
          g.add(f);
        }
        const tassel = new THREE.Mesh(
          new THREE.ConeGeometry(0.07, 0.42, 5),
          mat("#c9b458", 1),
        );
        tassel.position.set(ox * 1.3, 3.5, oz * 1.3);
        g.add(tassel);
      }
      break;
    }
    case "flower": {
      growStems(g, {
        count: 3,
        h: 0.38,
        reach: 0.2,
        r: 0.02,
        seed: seed + 3,
        color: "#4c7a36",
      });
      const lobes: Lobe[] = [];
      for (const [lx, lz] of [
        [0, 0],
        [0.22, 0.14],
        [-0.2, 0.16],
      ] as const) {
        const c = v3(lx, 0.44, lz);
        g.add(lobeMesh(c, 0.32, 0.7, tint, seed + lobes.length * 7));
        lobes.push({ c, rx: 0.32, ry: 0.22, rz: 0.32 });
      }
      placeFlowerHeads(g, lobes, 6, 0.17, ["#c95d8a", "#e8b93a", "#f4efe3"], seed + 23);
      break;
    }
    case "herb": {
      addCanopyCluster(g, {
        c: v3(0, 0.34, 0),
        rx: R,
        ry: 0.3,
        rz: R,
        lobes: 3,
        seed,
        tint,
        leafR: R * 0.5,
      });
      break;
    }
    case "bloomShrub": {
      const flowerColors = plantType.includes("Azalea")
        ? ["#e0688f", "#d94f70"]
        : ["#f4efe3"];
      buildBush(g, {
        d,
        seed,
        plantType,
        flowers: { colors: flowerColors, size: 0.34, count: 9 },
        treeForm: plantType.includes("Tree Form"),
      });
      break;
    }
    case "grass": {
      buildGrass(g, plantType, d, seed);
      break;
    }
    case "evergreen": {
      buildEvergreen(g, plantType, d, seed);
      break;
    }
    case "palm": {
      buildPalm(g, d, seed);
      break;
    }
    case "cactus": {
      buildCactus(g, d, seed);
      break;
    }
    case "aloe": {
      buildAloe(g, d, seed);
      break;
    }
    case "fern": {
      buildFern(g, d, seed);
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
    case "bed": {
      // The placement's stored size rules; the def's 1×1 starter
      // tile is only the fallback for a never-resized bed.
      g.add(buildRaisedBed(pw ?? def.w ?? 1, pd ?? def.h ?? 1));
      break;
    }
    default: {
      const ends = growStems(g, {
        count: 3,
        h: d * 0.3,
        reach: R * 0.35,
        r: 0.04,
        seed: seed + 3,
        color: BARK_C,
      });
      addCanopyCluster(g, {
        c: v3(0, d * 0.55, 0),
        rx: R * 0.95,
        ry: d * 0.34,
        rz: R * 0.95,
        lobes: 5,
        seed,
        tint,
        anchors: ends,
      });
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
    // Same for the terrain paintings (real geometry textures now):
    // a frame when they land so the ground skins pop in.
    ensureTerrainTextures(() => {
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
        const obj = buildPlant(p.plantType, p.w, p.d);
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
