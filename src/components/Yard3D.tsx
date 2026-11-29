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
      // Upright canes with foliage tufts and a few LARGE single
      // blossoms on long stems, total height = the card's height.
      const offs = [-0.3, -0.15, 0, 0.15, 0.3];
      offs.forEach((f, i) => {
        const x = f * d;
        const topY = hgt * (i === 2 ? 0.94 : 0.84);
        g.add(
          mesh(
            new THREE.CylinderGeometry(0.035, 0.05, topY, 5),
            "#5d6b35",
            x,
            topY / 2,
            0,
          ),
        );
        g.add(
          canopy(
            d * 0.15,
            i % 2 ? "#3a7329" : "#356b24",
            x * 0.85,
            hgt * 0.42,
            (i % 2 ? 0.13 : -0.11) * d,
            0.85,
          ),
        );
        g.add(
          mesh(
            new THREE.SphereGeometry(0.3, 8, 6),
            bloom2 && i % 3 === 2 ? bloom2 : bloom,
            x,
            topY + 0.2,
            0,
          ),
        );
      });
      break;
    }
    case "roseFloribunda": {
      // Rounded foliage mass covered in CLUSTERS of small blooms.
      const r = d * 0.46;
      const cy = Math.max(r * 0.78, hgt - r * 0.78);
      g.add(canopy(r, "#356b24", 0, cy, 0));
      g.add(canopy(r * 0.72, "#3a7329", d * 0.2, cy * 0.82, d * 0.14));
      dots(g, 0, cy, 0, r * 1.02, bloom, 0.15, 15, seed);
      if (bloom2) dots(g, 0, cy, 0, r * 1.02, bloom2, 0.15, 6, seed + 31);
      break;
    }
    case "roseGrandiflora": {
      // Taller hybrid-tea form: clustered large blossoms at cane tops.
      const offs = [-0.22, 0, 0.22];
      offs.forEach((f, i) => {
        const x = f * d;
        const topY = hgt * (i === 1 ? 0.94 : 0.85);
        g.add(
          mesh(
            new THREE.CylinderGeometry(0.04, 0.055, topY, 5),
            "#5d6b35",
            x,
            topY / 2,
            0,
          ),
        );
        g.add(
          canopy(
            d * 0.16,
            i % 2 ? "#3a7329" : "#356b24",
            x * 0.85,
            hgt * 0.45,
            (i % 2 ? 0.12 : -0.1) * d,
            0.85,
          ),
        );
        const c = bloom2 && i % 3 === 2 ? bloom2 : bloom;
        g.add(mesh(new THREE.SphereGeometry(0.3, 8, 6), c, x, topY + 0.2, 0));
        g.add(
          mesh(new THREE.SphereGeometry(0.2, 7, 6), c, x - 0.3, topY + 0.02, 0.12),
        );
        g.add(
          mesh(new THREE.SphereGeometry(0.2, 7, 6), c, x + 0.3, topY + 0.02, -0.12),
        );
      });
      break;
    }
    case "roseClimber": {
      // A small trellis — two posts and an arched top — with canes,
      // foliage and blooms climbing it. Total height = the card's
      // climbing height; the arch spans the footprint.
      const archR = Math.max(0.6, d / 2 - 0.15);
      const postH = Math.max(0.5, hgt - archR);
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
        g.add(canopy(d * 0.16, "#356b24", side * archR * 0.92, 0.35, 0, 0.8));
      }
      const top = mesh(
        new THREE.TorusGeometry(archR, 0.055, 6, 24, Math.PI),
        FRAME_C,
        0,
        postH,
        0,
      );
      g.add(top);
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * (k + 0.5)) / 6;
        const x = Math.cos(a) * archR;
        const y = postH + Math.sin(a) * archR;
        g.add(canopy(d * 0.15, k % 2 ? "#3a7329" : "#356b24", x, y, 0, 0.85));
        g.add(
          mesh(
            new THREE.SphereGeometry(0.19, 7, 6),
            bloom2 && k % 3 === 2 ? bloom2 : bloom,
            x,
            y + 0.14,
            0.14,
          ),
        );
      }
      break;
    }
    case "roseShrub": {
      // Large multi-lobed foliage mound with many blooms.
      const rC = d * 0.34;
      const cyC = Math.max(rC * 0.78, hgt - rC * 0.78);
      g.add(canopy(rC, "#356b24", 0, cyC, 0));
      g.add(canopy(d * 0.27, "#3a7329", -d * 0.26, cyC * 0.78, d * 0.1));
      g.add(canopy(d * 0.27, "#2f6121", d * 0.26, cyC * 0.78, -d * 0.1));
      dots(g, 0, cyC, 0, rC * 1.04, bloom, 0.16, 16, seed);
      if (bloom2) dots(g, 0, cyC, 0, rC * 1.04, bloom2, 0.16, 7, seed + 47);
      break;
    }
    case "roseGroundcover": {
      // A low, very flat foliage disc with small blooms across the top.
      const r = d / 2;
      const cy = hgt * 0.55;
      const disc = canopy(r, "#356b24", 0, cy, 0, 0.26);
      g.add(disc);
      g.add(canopy(r * 0.6, "#3a7329", d * 0.16, cy + 0.05, d * 0.12, 0.26));
      const rand = mulberry32(seed);
      for (let i = 0; i < 14; i++) {
        const a = rand() * Math.PI * 2;
        const rr = r * 0.85 * Math.sqrt(rand());
        g.add(
          mesh(
            new THREE.SphereGeometry(0.1, 6, 5),
            bloom2 && i % 3 === 2 ? bloom2 : bloom,
            Math.cos(a) * rr,
            cy + r * 0.26 * Math.sqrt(Math.max(0, 1 - (rr / r) ** 2)) + 0.07,
            Math.sin(a) * rr,
          ),
        );
      }
      break;
    }
    case "roseTree": {
      // A trunk carrying a round canopy ball of foliage + blooms,
      // total height = the card's height.
      const r = d / 2;
      const cy = Math.max(r * 0.78 + 0.4, hgt - r * 0.78);
      g.add(
        mesh(
          new THREE.CylinderGeometry(0.09, 0.15, cy, 7),
          "#6b4a2f",
          0,
          cy / 2,
          0,
        ),
      );
      g.add(canopy(r, "#356b24", 0, cy, 0));
      dots(g, 0, cy, 0, r * 1.02, bloom, 0.15, 12, seed);
      if (bloom2) dots(g, 0, cy, 0, r * 1.02, bloom2, 0.15, 5, seed + 53);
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
