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
//   rotation: plants as stylized low-poly forms by type, 2x6 Boards as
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
  bermuda: "#6f9c3a",
  clover: "#2e6b2a",
};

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
 * Builds the ground texture on a canvas in plan space (1 unit = 1 foot,
 * canvas x = east, canvas y = south from the lot's north edge).
 * Dirt mode: dirt speckle + painted tiles at full strength.
 * Photo mode: dirt, then the registered aerial, then the painted tiles
 * at 55% — the same layering the Top view draws.
 */
function buildGroundCanvas(
  bg: "dirt" | "photo",
  terrain: TerrainLike[],
  photo: HTMLImageElement | null,
): HTMLCanvasElement {
  const ppf = 6; // canvas px per foot
  const canvas = document.createElement("canvas");
  canvas.width = WORLD_W * ppf;
  canvas.height = WORLD_H * ppf;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const rand = mulberry32(20261127);

  // Dirt base + speckle.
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
    const base = TERRAIN_BASE[t.terrain] ?? TERRAIN_BASE.dirt!;
    const cx = t.x * ppf;
    const cy = (WORLD_H - t.y - 1) * ppf;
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

const BOARD_H = 5.5 / 12; // 2x6 on edge: ~5.5" tall
const BOARD_T = 0.125; // 1.5" thick
const WOOD = "#926636";
const PAVER_C = "#948a80";

function boardMesh(len: number): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(len, BOARD_H, BOARD_T), WOOD, 0, BOARD_H / 2, 0);
}

function paverMesh(s: number): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(s, BOARD_H, s), PAVER_C, 0, BOARD_H / 2, 0);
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
    const b = mesh(
      new THREE.BoxGeometry(BOARD_T, BOARD_H, 4),
      WOOD,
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


// --- rose builders (rebuilt 2026-11-28, third pass) ------------------------
// The second pass still failed on Jonathan's phone: a handful of
// HUGE detail-0 blobs per bush read as green crystals/gemstones,
// and blooms placed on an ideal ellipsoid surface floated in
// mid-air like golf balls. This pass fixes facet size and bloom
// contact:
// - Foliage = a dark jittered CORE per canopy volume (85% of the
//   volume, fills every gap so you never see through the bush)
//   covered in MANY SMALL PUFFS: puff radius ~diameter/8 (clamped
//   0.28–0.6 ft), so every facet is far smaller than the plant.
// - Blooms are pinned to actual puffs: each bloom's center sits at
//   puffCenter + outwardDir * (puffRadius * 0.8), so a bloom always
//   touches real foliage. Nothing samples an abstract surface.
// - A bloom is a rose head: a squashed petal sphere with a smaller
//   darker cup nested on its outer face, sized like a real rose.
// - Canes are brown (#6f4b2c), not green sticks, and a bush's
//   canopy still sits on them (underside ~30–45% of height; the
//   tree rose's ball sits on its trunk at ~58%).

const ROSE_GREENS = ["#2c5f20", "#356b24", "#407a2a"];
const ROSE_CORE_C = "#24471c";
const CANE_C = "#6f4b2c";

const flatMatCache = new Map<string, THREE.MeshStandardMaterial>();
function flatMat(color: string): THREE.MeshStandardMaterial {
  let m = flatMatCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
    });
    flatMatCache.set(color, m);
  }
  return m;
}

/** Darkens (f < 1) a #rrggbb color — used for bloom cups. */
function shade(hex: string, f: number): string {
  const parts = [1, 3, 5].map((i) =>
    Math.max(
      0,
      Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f)),
    ),
  );
  return `#${parts.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * An icosahedron geometry whose vertices are jittered by up to
 * `jitter` (fraction of the radius, per axis). Identical positions
 * jitter identically, so faces stay joined.
 */
function jitteredIco(
  r: number,
  detail: number,
  jitter: number,
  seed: number,
): THREE.IcosahedronGeometry {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(r, detail);
  const pos = geo.getAttribute("position");
  const seen = new Map<string, [number, number, number]>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)}|${v.y.toFixed(3)}|${v.z.toFixed(3)}`;
    let off = seen.get(key);
    if (!off) {
      off = [
        (rand() - 0.5) * 2 * jitter * r,
        (rand() - 0.5) * 2 * jitter * r,
        (rand() - 0.5) * 2 * jitter * r,
      ];
      seen.set(key, off);
    }
    pos.setXYZ(i, v.x + off[0], v.y + off[1], v.z + off[2]);
  }
  geo.computeVertexNormals();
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

/** One surface puff of foliage, with its outward direction. */
interface Puff {
  x: number;
  y: number;
  z: number;
  r: number;
  dx: number;
  dy: number;
  dz: number;
}

/**
 * Builds a canopy over `vols`: one dark core per vol (detail-1
 * icosahedron at 85% of the vol's radii, jitter ≤12%) plus
 * `puffCount` small surface puffs (jitter ≤18%, mixed greens),
 * their centers at 0.8–1.0× the core radius in each sampled
 * direction. Returns the puffs so blooms can pin to them.
 */
function buildCanopy(
  g: THREE.Group,
  vols: Vol[],
  puffCount: number,
  puffR: number,
  seed: number,
  puffSquash = 1,
  minDirY = -1,
): Puff[] {
  const rand = mulberry32(seed);
  for (const vol of vols) {
    const core = new THREE.Mesh(
      jitteredIco(1, 1, 0.12, seed + 17),
      flatMat(ROSE_CORE_C),
    );
    core.position.set(vol.cx, vol.cy, vol.cz);
    core.scale.set(vol.rx * 0.85, vol.ry * 0.85, vol.rz * 0.85);
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);
  }
  const weights = vols.map((v) => v.rx * v.rz);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const puffs: Puff[] = [];
  for (let i = 0; i < puffCount; i++) {
    let pick = rand() * totalW;
    let vol = vols[vols.length - 1]!;
    for (let k = 0; k < vols.length; k++) {
      pick -= weights[k]!;
      if (pick <= 0) {
        vol = vols[k]!;
        break;
      }
    }
    const theta = rand() * Math.PI * 2;
    const dy = minDirY + (1 - minDirY) * rand();
    const s = Math.sqrt(Math.max(0, 1 - dy * dy));
    const dx = Math.cos(theta) * s;
    const dz = Math.sin(theta) * s;
    const dist = volRadius(vol, dx, dy, dz) * 0.85 * (0.8 + rand() * 0.2);
    const r = puffR * (0.85 + rand() * 0.3);
    const sy = puffSquash * (0.85 + rand() * 0.3);
    const px = vol.cx + dx * dist;
    const py = Math.max(vol.cy + dy * dist, r * sy * 0.55);
    const pz = vol.cz + dz * dist;
    const m = new THREE.Mesh(
      jitteredIco(r, 0, 0.18, seed + 31 + i * 7),
      flatMat(ROSE_GREENS[Math.floor(rand() * ROSE_GREENS.length)]!),
    );
    m.position.set(px, py, pz);
    m.scale.y = sy;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    // Outward direction (for bloom pinning): from this vol's center
    // to the puff, undoing the vertical squash so side puffs point
    // sideways rather than down.
    const ox = px - vol.cx;
    const oy = (py - vol.cy) / Math.max(puffSquash, 0.05);
    const oz = pz - vol.cz;
    const len = Math.hypot(ox, oy, oz) || 1;
    puffs.push({ x: px, y: py, z: pz, r, dx: ox / len, dy: oy / len, dz: oz / len });
  }
  return puffs;
}

const UP_V = new THREE.Vector3(0, 1, 0);

/**
 * A rose head pinned to a puff: center at
 * puffCenter + outwardDir * (puffRadius * 0.8), so it always
 * touches its puff. A squashed petal sphere (scaleY 0.55 along the
 * outward direction) with a smaller darker cup (45% size) nested
 * on its outer face.
 */
function addBloom(g: THREE.Group, puff: Puff, size: number, color: string) {
  const dir = new THREE.Vector3(puff.dx, puff.dy, puff.dz).normalize();
  const cx = puff.x + dir.x * puff.r * 0.8;
  const cy = puff.y + dir.y * puff.r * 0.8;
  const cz = puff.z + dir.z * puff.r * 0.8;
  const q = new THREE.Quaternion().setFromUnitVectors(UP_V, dir);
  const head = mesh(new THREE.SphereGeometry(size / 2, 9, 7), color, cx, cy, cz);
  head.quaternion.copy(q);
  head.scale.set(1, 0.55, 1);
  head.castShadow = false;
  g.add(head);
  const cup = mesh(
    new THREE.SphereGeometry(size * 0.225, 7, 5),
    shade(color, 0.6),
    cx + dir.x * size * 0.2,
    cy + dir.y * size * 0.2,
    cz + dir.z * size * 0.2,
  );
  cup.quaternion.copy(q);
  cup.scale.set(1, 0.55, 1);
  cup.castShadow = false;
  g.add(cup);
}

/**
 * Pins `count` blooms to actual puffs, biased to the top and outer
 * puffs. With `clusters` > 0, blooms group onto the puffs nearest
 * a few top anchor puffs (floribunda / grandiflora sprays).
 */
function puffBlooms(
  g: THREE.Group,
  puffs: Puff[],
  count: number,
  size: number,
  bloom: string,
  bloom2: string | undefined,
  seed: number,
  clusters = 0,
) {
  if (puffs.length === 0) return;
  const rand = mulberry32(seed);
  const scored = puffs.map((p) => ({ p, s: Math.max(0, p.dy) + rand() * 0.6 }));
  scored.sort((a, b) => b.s - a.s);
  const ranked = scored.map((e) => e.p);
  const picks: Puff[] = [];
  if (clusters > 0) {
    const per = Math.ceil(count / clusters);
    for (const a of ranked.slice(0, clusters)) {
      const near = [...puffs].sort(
        (p, q2) =>
          (p.x - a.x) ** 2 + (p.y - a.y) ** 2 + (p.z - a.z) ** 2 -
          ((q2.x - a.x) ** 2 + (q2.y - a.y) ** 2 + (q2.z - a.z) ** 2),
      );
      for (const p of near.slice(0, per)) {
        if (!picks.includes(p)) picks.push(p);
      }
    }
  }
  for (const p of ranked) {
    if (picks.length >= count) break;
    if (!picks.includes(p)) picks.push(p);
  }
  let i = 0;
  while (picks.length < count) picks.push(ranked[i++ % ranked.length]!);
  picks
    .slice(0, count)
    .forEach((p, k) =>
      addBloom(g, p, size, bloom2 && k % 3 === 2 ? bloom2 : bloom),
    );
}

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
  // Puff radius scales with the bush (~diameter/8), clamped so
  // facets stay far smaller than the plant at any size.
  const puffR = Math.min(0.6, Math.max(0.28, d / 8));

  if (kind === "cl") {
    // Trellis: two posts + an arched top (kept from the previous
    // build), canes climbing it, foliage as small puffs around a
    // dark core tube following the arch and posts, blooms pinned
    // to those puffs.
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

    const rand = mulberry32(seed + 21);
    const tubeR = puffR * 1.15;
    // Dark core blobs along the arch tube and the posts.
    const coreAt = (x: number, y: number, z: number, r: number, s: number) => {
      const m = new THREE.Mesh(jitteredIco(r, 0, 0.12, s), flatMat(ROSE_CORE_C));
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    };
    const nCore = 11;
    for (let i = 0; i < nCore; i++) {
      const a = (Math.PI * (i + 0.5)) / nCore;
      coreAt(Math.cos(a) * archR, postH + Math.sin(a) * archR, 0, tubeR, seed + 7 + i);
    }
    for (const side of [-1, 1]) {
      for (let i = 1; i <= 3; i++) {
        coreAt(side * archR, (postH * i) / 4, 0, tubeR * 0.95, seed + 13 + i);
      }
    }
    // Surface puffs around the arch tube and the posts.
    const puffs: Puff[] = [];
    const puffAt = (cx: number, cy: number, cz: number, ox: number, oy: number, oz: number) => {
      const r = puffR * (0.85 + rand() * 0.3);
      const m = new THREE.Mesh(
        jitteredIco(r, 0, 0.18, seed + 41 + puffs.length * 7),
        flatMat(ROSE_GREENS[Math.floor(rand() * ROSE_GREENS.length)]!),
      );
      m.position.set(cx, cy, cz);
      m.scale.y = 0.85 + rand() * 0.3;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      const len = Math.hypot(ox, oy, oz) || 1;
      puffs.push({ x: cx, y: cy, z: cz, r, dx: ox / len, dy: oy / len, dz: oz / len });
    };
    const nArch = 30;
    for (let i = 0; i < nArch; i++) {
      const a = (Math.PI * (i + 0.5)) / nArch;
      const bx = Math.cos(a) * archR;
      const by = postH + Math.sin(a) * archR;
      // Offset around the tube: radial in the arch plane, or ±z.
      const phi = rand() * Math.PI * 2;
      const ox = Math.cos(a) * Math.cos(phi);
      const oy = Math.sin(a) * Math.cos(phi);
      const oz = Math.sin(phi);
      const dist = tubeR * (0.8 + rand() * 0.2);
      puffAt(bx + ox * dist, by + oy * dist, oz * dist, ox, oy, oz);
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const psi = rand() * Math.PI * 2;
        const ox = Math.cos(psi);
        const oz = Math.sin(psi);
        const dist = tubeR * 0.9 * (0.8 + rand() * 0.2);
        puffAt(
          side * archR + ox * dist,
          (postH * (i + 0.5)) / 7,
          oz * dist,
          ox,
          0.15,
          oz,
        );
      }
    }
    puffBlooms(g, puffs, 15, 0.3, bloom, bloom2, seed + 11);
    return;
  }

  if (kind === "gc") {
    // Groundcover: a low, wide mat hugging the ground — dark core
    // under many small squashed puffs, blooms pinned to top puffs.
    // (No canes — a mat is correct.)
    const vol: Vol = { cx: 0, cy: H * 0.48, cz: 0, rx: R * 0.98, ry: H * 0.48, rz: R * 0.98 };
    const puffs = buildCanopy(g, [vol], 60, puffR, seed + 5, 0.55, -0.1);
    puffBlooms(g, puffs, 20, 0.22, bloom, bloom2, seed + 11);
    return;
  }

  // Bush forms: canopy volume in the upper part of the plant, held
  // off the ground by canes (or, for the tree rose, a trunk).
  let underside: number;
  let puffCount: number;
  let bloomCount: number;
  let bloomSize: number;
  let bloomClusters = 0;
  let caneCount = 6;
  if (kind === "ht") {
    underside = 0.42; puffCount = 48; bloomCount = 8; bloomSize = 0.42;
  } else if (kind === "fl") {
    underside = 0.3; puffCount = 60; bloomCount = 20; bloomSize = 0.3; bloomClusters = 5; caneCount = 5;
  } else if (kind === "gf") {
    underside = 0.45; puffCount = 52; bloomCount = 12; bloomSize = 0.4; bloomClusters = 4;
  } else if (kind === "sh") {
    underside = 0.35; puffCount = 76; bloomCount = 20; bloomSize = 0.3;
  } else {
    underside = 0.58; puffCount = 48; bloomCount = 15; bloomSize = 0.3; // tr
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
  const puffs = buildCanopy(g, vols, puffCount, puffR, seed + 5, kind === "sh" ? 0.92 : 0.95);
  puffBlooms(g, puffs, bloomCount, bloomSize, bloom, bloom2, seed + 11, bloomClusters);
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
      g.add(canopy(4.6, "#2f6b27", 0, 6.4, 0));
      g.add(canopy(3.1, "#38782e", 2.7, 5.3, 1.5));
      g.add(canopy(2.9, "#2a6124", -2.9, 5.5, -1.3));
      break;
    }
    case "fruitTree": {
      g.add(trunk(3.1));
      g.add(canopy(3.9, "#35702a", 0, 5.4, 0));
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
      g.add(canopy(d / 2, "#2e6b2a", 0, d / 2 + 0.35, 0));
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
      g.add(canopy(d / 2, "#3e7a2e", 0, d / 2 + 0.3, 0));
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
      g.add(canopy(d / 2, "#3e7a2e", 0, d / 2 + 0.3, 0));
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
  bg,
}: {
  placements: PlacementLike[];
  terrain: TerrainLike[];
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
    scene.background = new THREE.Color("#0d0d0d");
    scene.fog = new THREE.Fog("#0d0d0d", 420, 950);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2200);
    cameraRef.current = camera;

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
      // Ground: the lot polygon with the canvas ground texture.
      const shape = new THREE.Shape();
      LOT.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();
      const groundGeo = new THREE.ShapeGeometry(shape);
      groundGeo.rotateX(-Math.PI / 2);
      const groundTex = new THREE.CanvasTexture(
        buildGroundCanvas(bg, terrain, photo),
      );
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
  }, [placements, terrain, bg]);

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
        // Pinch zooms (25–600 ft range).
        if (p.dist > 0 && dist > 0) {
          // Zoom gain (Jonathan, 2026-11-28): ratio squared, same as
          // the Top view — 1:1 pinch travel was far too slow.
          o.dist = Math.min(600, Math.max(25, o.dist * Math.pow(p.dist / dist, 2)));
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
        Math.max(25, o.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12)),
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
