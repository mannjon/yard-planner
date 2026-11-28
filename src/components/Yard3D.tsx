"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  COMPONENT_MAP,
  LOT_H,
  LOT_W,
  PARCEL,
  type Placement,
  type TerrainTile,
} from "@/lib/catalog";
import { buildGroundCanvas } from "@/lib/textures";

// ===========================================================================
// 3D VIEW — view-only (no editing here; placing/moving happens in Top view).
//
// CAMERA LAW (settled after many iterations; do not flip):
//  - ONE FINGER = PAN BY GROUND-GRAB: the finger is raycast onto the ground
//    plane at drag start and that exact ground point stays under the finger
//    for the whole drag. Correct by construction at any angle.
//  - One finger NEVER rotates.
//  - PAN IS ONLY EVER ONE FINGER: a two-finger gesture NEVER moves the
//    camera target (tx/tz) — it writes dist/az/el only.
//  - TWO FINGERS: pinch = camera distance (25–600 ft); twist = azimuth spin
//    with the WORLD FOLLOWING THE FINGERS (clockwise twist turns the ground
//    clockwise on screen, so az += twistDelta); pair vertical slide tilts
//    elevation (clamped 0.16–1.38 rad).
//  - Render ON DEMAND only — no perpetual render loop (a previous version
//    with a full-rate shadow-mapped loop froze phones). No shadow maps.
// ===========================================================================

interface Cam {
  az: number;
  el: number;
  dist: number;
  tx: number; // target, world coords (x east, z south)
  tz: number;
}

const EL_MIN = 0.16;
const EL_MAX = 1.38;

function buildPiece(p: Placement): THREE.Object3D | null {
  const def = COMPONENT_MAP[p.type];
  if (!def) return null;
  const g = new THREE.Group();
  const mat = (color: string) =>
    new THREE.MeshLambertMaterial({ color: new THREE.Color(color) });

  if (def.kind === "plant") {
    const r = Math.min(def.w, def.d) / 2;
    const trunkH = Math.max(0.4, def.h * 0.45);
    if (def.h > 3) {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.18, trunkH, 6),
        mat("#6B4A2E"),
      );
      trunk.position.y = trunkH / 2;
      g.add(trunk);
    }
    const canopy = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 1),
      mat(def.color),
    );
    canopy.position.y = trunkH + r * 0.75;
    canopy.scale.y = 0.82;
    g.add(canopy);
    if (p.type === "Sunflower") {
      const head = new THREE.Mesh(
        new THREE.CircleGeometry(r * 0.45, 12),
        new THREE.MeshBasicMaterial({ color: "#E8B93C", side: THREE.DoubleSide }),
      );
      head.position.set(0, trunkH + r * 0.9, r * 0.7);
      g.add(head);
    }
  } else if (def.kind === "paver" || def.kind === "board") {
    const box = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d), mat(def.color));
    box.position.y = def.h / 2;
    g.add(box);
  } else {
    // U Shape: three on-edge boards + four pavers, same layout as Top view.
    const bt = 1.5 / 12;
    const pv = 7.75 / 12;
    const hw = def.w / 2;
    const hd = def.d / 2;
    const boardMat = mat(def.color);
    const back = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, bt), boardMat);
    back.position.set(0, def.h / 2, -(hd - bt / 2));
    g.add(back);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(bt, def.h, def.d - 2 * bt), boardMat);
      side.position.set(s * (hw - bt / 2), def.h / 2, 0);
      g.add(side);
      for (const e of [-1, 1]) {
        const paver = new THREE.Mesh(new THREE.BoxGeometry(pv, def.h, pv), mat("#9A958C"));
        paver.position.set(s * (hw - pv / 2), def.h / 2, e * (hd - pv / 2));
        g.add(paver);
      }
    }
  }
  g.position.set(p.x, 0, -p.y);
  g.rotation.y = (p.rot * Math.PI) / 180;
  return g;
}

export default function Yard3D({
  placements,
  terrain,
  bgMode,
}: {
  placements: Placement[];
  terrain: TerrainTile[];
  bgMode: "dirt" | "photo";
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    cam: Cam;
    groundMat: THREE.MeshLambertMaterial;
    pieces: THREE.Group;
    photo: HTMLImageElement | null;
    render: () => void;
  } | null>(null);
  const dataRef = useRef({ placements, terrain, bgMode });
  dataRef.current = { placements, terrain, bgMode };

  // Rebuild scene content (ground texture + pieces) when data changes.
  const refreshContent = () => {
    const st = stateRef.current;
    if (!st) return;
    const { placements: ps, terrain: tt, bgMode: mode } = dataRef.current;
    const canvas = buildGroundCanvas(mode, tt, st.photo);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (st.groundMat.map) st.groundMat.map.dispose();
    st.groundMat.map = tex;
    st.groundMat.needsUpdate = true;
    // Pieces
    while (st.pieces.children.length) {
      const child = st.pieces.children.pop()!;
      st.pieces.remove(child);
    }
    for (const p of ps) {
      const obj = buildPiece(p);
      if (obj) st.pieces.add(obj);
    }
    st.render();
  };
  const refreshRef = useRef(refreshContent);
  refreshRef.current = refreshContent;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#14161A");
    const camera = new THREE.PerspectiveCamera(
      50,
      mount.clientWidth / Math.max(1, mount.clientHeight),
      0.5,
      2000,
    );
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 1.1);
    sun.position.set(80, 140, 60);
    scene.add(sun);

    const groundMat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(LOT_W, LOT_H), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(LOT_W / 2, 0, -LOT_H / 2);
    scene.add(ground);

    // Cream lot outline.
    const outlinePts = [...PARCEL, PARCEL[0]].map(
      (p) => new THREE.Vector3(p.x, 0.06, -p.y),
    );
    const outline = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(outlinePts),
      new THREE.LineBasicMaterial({ color: "#F4F1EA" }),
    );
    scene.add(outline);

    const pieces = new THREE.Group();
    scene.add(pieces);

    const cam: Cam = { az: 0.6, el: 0.72, dist: 235, tx: LOT_W / 2, tz: -LOT_H / 2 };

    const render = () => {
      const ce = Math.cos(cam.el);
      camera.position.set(
        cam.tx + cam.dist * ce * Math.sin(cam.az),
        cam.dist * Math.sin(cam.el),
        cam.tz + cam.dist * ce * Math.cos(cam.az),
      );
      camera.lookAt(cam.tx, 0, cam.tz);
      // Publish the camera state on the mount so the gesture contract is
      // observable (e.g. two fingers must leave camTx/camTz untouched).
      mount.dataset.camAz = String(cam.az);
      mount.dataset.camEl = String(cam.el);
      mount.dataset.camDist = String(cam.dist);
      mount.dataset.camTx = String(cam.tx);
      mount.dataset.camTz = String(cam.tz);
      renderer.render(scene, camera);
    };

    stateRef.current = {
      renderer,
      scene,
      camera,
      cam,
      groundMat,
      pieces,
      photo: null,
      render,
    };

    const img = new Image();
    img.src = "/aerial.jpg";
    img.onload = () => {
      if (stateRef.current) {
        stateRef.current.photo = img;
        refreshRef.current();
      }
    };
    refreshRef.current();

    // --- gestures -------------------------------------------------------------
    const pointers = new Map<number, { x: number; y: number }>();
    const ray = new THREE.Raycaster();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let grab: THREE.Vector3 | null = null;
    let two: {
      dist: number;
      angle: number;
      midY: number;
      camDist: number;
      az: number;
      el: number;
    } | null = null;

    const ndc = (x: number, y: number) => {
      const r = renderer.domElement.getBoundingClientRect();
      return new THREE.Vector2(
        ((x - r.left) / r.width) * 2 - 1,
        -(((y - r.top) / r.height) * 2 - 1),
      );
    };
    const groundPoint = (x: number, y: number): THREE.Vector3 | null => {
      ray.setFromCamera(ndc(x, y), camera);
      const out = new THREE.Vector3();
      return ray.ray.intersectPlane(groundPlane, out) ? out : null;
    };

    const down = (e: PointerEvent) => {
      renderer.domElement.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        grab = groundPoint(e.clientX, e.clientY);
        two = null;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        two = {
          dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
          angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
          midY: (a.y + b.y) / 2,
          camDist: cam.dist,
          az: cam.az,
          el: cam.el,
        };
        grab = null;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && grab) {
        // GROUND-GRAB PAN: the grabbed ground point stays under the finger.
        const now = groundPoint(e.clientX, e.clientY);
        if (now) {
          cam.tx += grab.x - now.x;
          cam.tz += grab.z - now.z;
          cam.tx = Math.min(220, Math.max(-60, cam.tx));
          cam.tz = Math.min(60, Math.max(-200, cam.tz));
          render();
        }
      } else if (pointers.size === 2 && two) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        const midY = (a.y + b.y) / 2;
        let dAng = angle - two.angle;
        while (dAng > 180) dAng -= 360;
        while (dAng < -180) dAng += 360;
        cam.dist = Math.min(600, Math.max(25, two.camDist * (two.dist / dist)));
        cam.az = two.az + (dAng * Math.PI) / 180; // world follows the fingers
        cam.el = Math.min(EL_MAX, Math.max(EL_MIN, two.el - (midY - two.midY) * 0.005));
        render();
      }
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        grab = null;
        two = null;
      } else if (pointers.size === 1) {
        // Leftover finger goes inert until it lifts (no re-grab mid-gesture).
        grab = null;
        two = null;
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      cam.dist = Math.min(600, Math.max(25, cam.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
      render();
    };
    const resize = () => {
      const w = mount.clientWidth;
      const h = Math.max(1, mount.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    };
    const el = renderer.domElement;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    render();

    return () => {
      ro.disconnect();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      stateRef.current = null;
      renderer.dispose();
      renderer.forceContextLoss();
      if (el.parentElement === mount) mount.removeChild(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refreshRef.current();
  }, [placements, terrain, bgMode]);

  return <div ref={mountRef} className="absolute inset-0" style={{ touchAction: "none" }} />;
}
