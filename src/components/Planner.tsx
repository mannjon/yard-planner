"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  COMPONENT_MAP,
  LOT_H,
  LOT_W,
  PARCEL,
  PARCEL_LABELS,
  PHOTO_H,
  PHOTO_ROT_DEG,
  TERRAIN_TYPES,
  type LayoutData,
  type Placement,
  type Pt,
  type TerrainTile,
} from "@/lib/catalog";
import { baseColor, patternDots } from "@/lib/textures";
import { ComponentIcon } from "./icons";
import { Drawer, type TileDragStart } from "./Drawer";
import Yard3D from "./Yard3D";

// ===========================================================================
// YARD PLANNER — TOP VIEW + shell.
//
// THE GESTURE LAW (user-approved over many iterations; do not improvise):
//  - One finger NEVER rotates anything, anywhere.
//  - Top view: one-finger drag on empty yard pans. One finger drags a piece
//    ONLY when that piece is already focused. A drag starting on an
//    unfocused piece pans instead of moving it.
//  - PAN IS ONLY EVER ONE FINGER. Two-finger gestures NEVER translate
//    the view (Top) or the camera target (3D): pinch + twist are anchored
//    to the gesture's START midpoint, and later midpoint drift is ignored.
//  - Pinch zooms the VIEW in every state — even mid-twist on a focused
//    piece (pinch zooms the view AND twist rotates the piece at once).
//  - Two-finger twist: rotates the focused piece in 15° snaps when one is
//    focused (fingers may be ANYWHERE on the yard); otherwise rotates the
//    view continuously.
//  - A second finger landing mid-drag abandons the drag (piece stays put)
//    and hands the gesture to the view.
//  - FOCUS: tap a piece to focus it; focus persists after the finger lifts.
//    Tap or drag on empty yard deselects (the drag also pans).
//  - PLACING NEVER FOCUSES the new piece. After a drag-placement, STAMP
//    MODE is armed: taps stamp copies until the user selects off (tap a
//    placed piece / drag a new item out / open the brush / switch to 3D).
//  - Placement is DRAG-ONLY from the drawer. Pieces snap to the nearest
//    half foot on release.
// ===========================================================================

const CREAM = "#F4F1EA";
const ACCENT = "#00EAD6";
const ACTIVE = "#FF4D0D";
const TAP_SLOP = 6; // px before a press becomes a drag
const HOLD_MS = 350;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap05 = (v: number) => Math.round(v * 2) / 2;
const snap15 = (v: number) => Math.round(v / 15) * 15;
const normDeg = (d: number) => {
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};
/** Standard math rotation in plan space (y up), degrees, CCW positive. */
function rotPlan(p: Pt, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

interface View {
  scale: number; // px per foot
  rot: number; // degrees
  tx: number;
  ty: number;
}

function planToScreen(v: View, p: Pt): Pt {
  const r = (v.rot * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const ux = p.x * v.scale;
  const uy = -p.y * v.scale;
  return { x: v.tx + c * ux - s * uy, y: v.ty + s * ux + c * uy };
}
function screenToPlan(v: View, p: Pt): Pt {
  const r = (v.rot * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = p.x - v.tx;
  const dy = p.y - v.ty;
  const ux = c * dx + s * dy;
  const uy = -s * dx + c * dy;
  return { x: ux / v.scale, y: -uy / v.scale };
}

type Session =
  | { kind: "none" }
  | { kind: "inert" } // leftover finger after a two-finger gesture: does nothing
  | {
      kind: "press";
      targetId: number | null;
      startX: number;
      startY: number;
      startPlan: Pt;
      held: boolean;
    }
  | { kind: "pan"; lastX: number; lastY: number }
  | {
      kind: "drag-piece";
      ids: number[];
      startPlan: Pt;
      orig: Map<number, { x: number; y: number }>;
    }
  | { kind: "paint" }
  | { kind: "two" };

interface TwoStart {
  dist: number;
  angle: number;
  mid: Pt;
  view: View;
  focusRot: Map<number, { x: number; y: number; rot: number }> | null;
  centroid: Pt | null;
}

let tempId = -1;

export default function Planner({ email }: { email: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 390, h: 700 });
  const [view, setView] = useState<View>({ scale: 2, rot: 0, tx: 0, ty: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const fitScale = useMemo(
    () => Math.min(size.w / (LOT_W + 16), size.h / (LOT_H + 16)),
    [size],
  );

  const [placements, setPlacements] = useState<Placement[]>([]);
  const placementsRef = useRef(placements);
  placementsRef.current = placements;
  const [terrain, setTerrain] = useState<Map<string, string>>(new Map());
  const terrainRef = useRef(terrain);
  terrainRef.current = terrain;

  const [bgMode, setBgMode] = useState<"dirt" | "photo">("dirt");
  const [viewMode, setViewMode] = useState<"top" | "3d">("top");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const focusedIdRef = useRef(focusedId);
  focusedIdRef.current = focusedId;
  const [highlight, setHighlight] = useState<Set<number>>(new Set());
  const [stamp, setStamp] = useState<{ type: string; rot: number } | null>(null);
  const [brush, setBrush] = useState<string | null>(null); // terrain type or "Dirt"
  const [interacting, setInteracting] = useState(false);
  const [tileDrag, setTileDrag] = useState<{ type: string; x: number; y: number } | null>(null);

  const pointers = useRef(new Map<number, Pt>());
  const session = useRef<Session>({ kind: "none" });
  const twoStart = useRef<TwoStart | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paintedBatch = useRef<TerrainTile[]>([]);
  const loaded = useRef(false);

  // ---- data loading ---------------------------------------------------------
  useEffect(() => {
    fetch("/api/layout")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LayoutData | null) => {
        if (!data) return;
        setPlacements(data.placements);
        setTerrain(
          new Map(data.terrain.map((t) => [`${t.x},${t.y}`, t.type])),
        );
        if (data.settings.bg === "photo" || data.settings.bg === "dirt") {
          setBgMode(data.settings.bg);
        }
        if (data.settings.view) {
          try {
            const v = JSON.parse(data.settings.view) as View;
            if (Number.isFinite(v.scale) && v.scale > 0) setView(v);
          } catch {
            /* keep fit view */
          }
        }
        loaded.current = true;
      })
      .catch(() => undefined);
  }, []);

  // Fit the parcel on first size measurement (only if no saved view).
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || size.w < 50) return;
    fitted.current = true;
    if (!loaded.current) {
      const s = Math.min(size.w / (LOT_W + 16), size.h / (LOT_H + 16));
      setView((v) => ({
        ...v,
        scale: s,
        tx: size.w / 2 - (LOT_W / 2) * s,
        ty: size.h / 2 + (LOT_H / 2) * s,
      }));
    }
  }, [size]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Persist view (debounced) once data has loaded.
  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => {
      fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "view", value: JSON.stringify(view) }),
      }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(t);
  }, [view]);

  const saveSetting = useCallback((key: string, value: string) => {
    fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, value }),
    }).catch(() => undefined);
  }, []);

  // ---- placement persistence --------------------------------------------------
  const createPlacement = useCallback(
    async (type: string, x: number, y: number, rot: number): Promise<Placement> => {
      const local: Placement = { id: tempId--, type, x, y, rot, groupId: null };
      setPlacements((ps) => [...ps, local]);
      try {
        const r = await fetch("/api/placements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, x, y, rot }),
        });
        const { id } = (await r.json()) as { id: number };
        setPlacements((ps) => ps.map((p) => (p.id === local.id ? { ...p, id } : p)));
        return { ...local, id };
      } catch {
        return local;
      }
    },
    [],
  );

  const patchPlacement = useCallback(
    (id: number, fields: Partial<{ x: number; y: number; rot: number; groupId: string | null }>) => {
      setPlacements((ps) => ps.map((p) => (p.id === id ? { ...p, ...fields } : p)));
      if (id < 0) return;
      fetch(`/api/placements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      }).catch(() => undefined);
    },
    [],
  );

  const deletePlacements = useCallback((ids: number[]) => {
    setPlacements((ps) => ps.filter((p) => !ids.includes(p.id)));
    for (const id of ids) {
      if (id < 0) continue;
      fetch(`/api/placements/${id}`, { method: "DELETE" }).catch(() => undefined);
    }
  }, []);

  // ---- terrain painting ---------------------------------------------------------
  const flushPaint = useCallback(() => {
    if (paintedBatch.current.length === 0) return;
    const tiles = paintedBatch.current;
    paintedBatch.current = [];
    fetch("/api/terrain", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tiles }),
    }).catch(() => undefined);
  }, []);

  const paintAt = useCallback(
    (plan: Pt) => {
      if (!brush) return;
      const tx = Math.floor(plan.x);
      const ty = Math.floor(plan.y);
      const key = `${tx},${ty}`;
      const cur = terrainRef.current;
      if (brush === "Dirt") {
        if (cur.has(key)) {
          const next = new Map(cur);
          next.delete(key);
          setTerrain(next);
          paintedBatch.current.push({ x: tx, y: ty, type: "Dirt" });
        }
      } else if (cur.get(key) !== brush) {
        const next = new Map(cur);
        next.set(key, brush);
        setTerrain(next);
        paintedBatch.current.push({ x: tx, y: ty, type: brush });
      }
    },
    [brush],
  );

  // ---- hit testing ----------------------------------------------------------------
  const hitTest = useCallback((plan: Pt): Placement | null => {
    const ps = placementsRef.current;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      const def = COMPONENT_MAP[p.type];
      if (!def) continue;
      const local = rotPlan({ x: plan.x - p.x, y: plan.y - p.y }, -p.rot);
      if (Math.abs(local.x) <= def.w / 2 && Math.abs(local.y) <= def.d / 2) return p;
    }
    return null;
  }, []);

  const groupMembers = useCallback((p: Placement): Placement[] => {
    if (!p.groupId) return [p];
    return placementsRef.current.filter((q) => q.groupId === p.groupId);
  }, []);

  // ---- drawer drag-out --------------------------------------------------------------
  const onTilePress = useCallback(
    (start: TileDragStart) => {
      const pid = start.pointerId;
      let mode: " undecided" | "drag" | "scroll" = " undecided";
      const move = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        const dx = e.clientX - start.startX;
        const dy = e.clientY - start.startY;
        if (mode === " undecided") {
          if (Math.abs(dx) > TAP_SLOP && Math.abs(dx) > Math.abs(dy)) {
            mode = "drag";
            setDrawerOpen(false);
            setStamp(null);
          } else if (Math.abs(dy) > TAP_SLOP) {
            mode = "scroll";
            cleanup();
            return;
          }
        }
        if (mode === "drag") setTileDrag({ type: start.type, x: e.clientX, y: e.clientY });
      };
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        cleanup();
        if (mode === "drag") {
          setTileDrag(null);
          const rect = wrapRef.current?.getBoundingClientRect();
          if (rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const plan = screenToPlan(viewRef.current, {
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
            const x = snap05(plan.x);
            const y = snap05(plan.y);
            void createPlacement(start.type, x, y, 0).then(() => {
              // Placing NEVER focuses the new piece; it arms stamp mode.
              setStamp({ type: start.type, rot: 0 });
            });
          }
        }
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [createPlacement],
  );

  // ---- yard gestures ------------------------------------------------------------------
  const clearHold = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const endSession = useCallback(() => {
    session.current = { kind: "none" };
    twoStart.current = null;
    setInteracting(false);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (viewMode !== "top") return;
    // Touches that start on UI chrome (drawer, control stack, palette)
    // are not yard gestures.
    if ((e.target as HTMLElement).closest?.("[data-ui]")) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const rect = wrapRef.current!.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    pointers.current.set(e.pointerId, pt);

    if (pointers.current.size === 2) {
      // SECOND FINGER: abandon any one-finger work and hand the gesture to
      // the view. A dragged piece snaps back to where it started.
      clearHold();
      const s = session.current;
      if (s.kind === "drag-piece") {
        for (const [id, o] of s.orig) {
          setPlacements((ps) => ps.map((p) => (p.id === id ? { ...p, x: o.x, y: o.y } : p)));
        }
      }
      if (s.kind === "paint") flushPaint();
      const [a, b] = [...pointers.current.values()];
      const focused = placementsRef.current.find((p) => p.id === focusedIdRef.current) ?? null;
      let focusRot: TwoStart["focusRot"] = null;
      let centroid: Pt | null = null;
      if (focused) {
        const members = groupMembers(focused);
        focusRot = new Map(members.map((m) => [m.id, { x: m.x, y: m.y, rot: m.rot }]));
        centroid = {
          x: members.reduce((acc, m) => acc + m.x, 0) / members.length,
          y: members.reduce((acc, m) => acc + m.y, 0) / members.length,
        };
      }
      twoStart.current = {
        dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        view: viewRef.current,
        focusRot,
        centroid,
      };
      session.current = { kind: "two" };
      setInteracting(true);
      return;
    }
    if (pointers.current.size > 2) return;

    // ONE FINGER.
    setInteracting(true);
    const plan = screenToPlan(viewRef.current, pt);
    if (brush) {
      session.current = { kind: "paint" };
      paintAt(plan);
      return;
    }
    const hit = hitTest(plan);
    const sess: Session = {
      kind: "press",
      targetId: hit?.id ?? null,
      startX: pt.x,
      startY: pt.y,
      startPlan: plan,
      held: false,
    };
    session.current = sess;
    if (hit) {
      holdTimer.current = setTimeout(() => {
        if (session.current.kind !== "press" || session.current.targetId !== hit.id) return;
        session.current.held = true;
        // Press-and-hold: a grouped piece leaves its group; any other piece
        // toggles its highlight (for grouping / multi-remove).
        if (hit.groupId) {
          patchPlacement(hit.id, { groupId: null });
        } else {
          setHighlight((h) => {
            const next = new Set(h);
            if (next.has(hit.id)) next.delete(hit.id);
            else next.add(hit.id);
            return next;
          });
        }
      }, HOLD_MS);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (viewMode !== "top") return;
    const rect = wrapRef.current!.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, pt);
    const s = session.current;

    if (s.kind === "two" && pointers.current.size === 2 && twoStart.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const st = twoStart.current;
      const delta = normDeg(angle - st.angle);
      // Pinch ALWAYS zooms the view, in every state. Zoom and twist are
      // anchored to the gesture's START midpoint ONLY: the current
      // midpoint is never read, so midpoint drift cannot translate the
      // view. PAN IS ONE FINGER ONLY — two fingers zoom and rotate, never pan.
      const newScale = clamp(st.view.scale * (dist / st.dist), fitScale * 0.25, fitScale * 100);
      const anchorPlan = screenToPlan(st.view, st.mid);
      const rot = st.focusRot ? st.view.rot : st.view.rot + delta;
      const placed = planToScreen({ scale: newScale, rot, tx: 0, ty: 0 }, anchorPlan);
      setView({ scale: newScale, rot, tx: st.mid.x - placed.x, ty: st.mid.y - placed.y });
      // Twist on a focused piece: rotate it (15° snaps) around its centroid.
      if (st.focusRot && st.centroid) {
        const dRot = -snap15(delta);
        if (dRot !== 0) {
          setPlacements((ps) =>
            ps.map((p) => {
              const o = st.focusRot!.get(p.id);
              if (!o) return p;
              const rel = rotPlan({ x: o.x - st.centroid!.x, y: o.y - st.centroid!.y }, dRot);
              return { ...p, x: st.centroid!.x + rel.x, y: st.centroid!.y + rel.y, rot: o.rot + dRot };
            }),
          );
        }
      }
      return;
    }

    if (s.kind === "press") {
      const moved = Math.hypot(pt.x - s.startX, pt.y - s.startY);
      if (moved > TAP_SLOP) {
        clearHold();
        const plan = screenToPlan(viewRef.current, pt);
        const target = s.targetId != null
          ? placementsRef.current.find((p) => p.id === s.targetId) ?? null
          : null;
        if (target && focusedIdRef.current === target.id) {
          // Drag the focused piece (and its group, as one unit).
          const members = groupMembers(target);
          session.current = {
            kind: "drag-piece",
            ids: members.map((m) => m.id),
            startPlan: s.startPlan,
            orig: new Map(members.map((m) => [m.id, { x: m.x, y: m.y }])),
          };
        } else {
          // Drag on empty yard — or on an UNFOCUSED piece — pans the view.
          // (A piece is never moved by a drag that did not start focused.)
          if (s.targetId == null) setFocusedId(null);
          session.current = { kind: "pan", lastX: pt.x, lastY: pt.y };
          setView((v) => ({ ...v, tx: v.tx + (pt.x - s.startX), ty: v.ty + (pt.y - s.startY) }));
        }
      }
      return;
    }

    if (s.kind === "pan") {
      setView((v) => ({ ...v, tx: v.tx + (pt.x - s.lastX), ty: v.ty + (pt.y - s.lastY) }));
      s.lastX = pt.x;
      s.lastY = pt.y;
      return;
    }

    if (s.kind === "drag-piece") {
      const plan = screenToPlan(viewRef.current, pt);
      const dx = plan.x - s.startPlan.x;
      const dy = plan.y - s.startPlan.y;
      setPlacements((ps) =>
        ps.map((p) => {
          const o = s.orig.get(p.id);
          return o ? { ...p, x: o.x + dx, y: o.y + dy } : p;
        }),
      );
      return;
    }

    if (s.kind === "paint") {
      paintAt(screenToPlan(viewRef.current, pt));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (viewMode !== "top") return;
    const rect = wrapRef.current!.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    pointers.current.delete(e.pointerId);
    const s = session.current;
    clearHold();

    if (s.kind === "two") {
      // Persist any twist rotation, then the leftover finger goes inert.
      if (twoStart.current?.focusRot) {
        for (const p of placementsRef.current) {
          const o = twoStart.current.focusRot.get(p.id);
          if (o && (o.rot !== p.rot || o.x !== p.x || o.y !== p.y)) {
            patchPlacement(p.id, { x: p.x, y: p.y, rot: p.rot });
          }
        }
      }
      if (pointers.current.size === 0) endSession();
      else session.current = { kind: "inert" };
      return;
    }
    if (pointers.current.size > 0) return;

    if (s.kind === "press" && !s.held) {
      // A TAP.
      const plan = screenToPlan(viewRef.current, pt);
      if (s.targetId != null) {
        // Tapping a placed piece focuses it (and exits stamp mode).
        setStamp(null);
        setFocusedId(s.targetId);
      } else if (stamp) {
        void createPlacement(stamp.type, snap05(plan.x), snap05(plan.y), stamp.rot);
      } else {
        setFocusedId(null);
      }
    } else if (s.kind === "drag-piece") {
      // Snap to the nearest half foot on release and save.
      for (const id of s.ids) {
        const p = placementsRef.current.find((q) => q.id === id);
        if (p) patchPlacement(id, { x: snap05(p.x), y: snap05(p.y) });
      }
    } else if (s.kind === "paint") {
      flushPaint();
    }
    endSession();
  };

  // ---- controls ---------------------------------------------------------------------
  const exitStampAnd = (fn: () => void) => () => {
    setStamp(null);
    fn();
  };

  const onRemove = () => {
    if (highlight.size > 0) {
      deletePlacements([...highlight]);
      setHighlight(new Set());
      if (focusedId != null && highlight.has(focusedId)) setFocusedId(null);
    } else if (focusedId != null) {
      deletePlacements([focusedId]);
      setFocusedId(null);
    }
  };

  const onGroup = () => {
    const ids = [...highlight];
    if (ids.length < 2) return;
    const pieces = placementsRef.current.filter((p) => ids.includes(p.id));
    const shared = pieces[0]?.groupId && pieces.every((p) => p.groupId === pieces[0].groupId);
    if (shared) {
      for (const p of pieces) patchPlacement(p.id, { groupId: null });
    } else {
      const gid = `g${Date.now().toString(36)}`;
      for (const p of pieces) patchPlacement(p.id, { groupId: gid });
    }
    setHighlight(new Set());
  };

  const zoomBy = (f: number) => {
    setView((v) => {
      const scale = clamp(v.scale * f, fitScale * 0.25, fitScale * 100);
      const cx = size.w / 2;
      const cy = size.h / 2;
      const anchor = screenToPlan(v, { x: cx, y: cy });
      const placed = planToScreen({ ...v, scale, tx: 0, ty: 0 }, anchor);
      return { ...v, scale, tx: cx - placed.x, ty: cy - placed.y };
    });
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  };

  // ---- rendering ---------------------------------------------------------------------
  const parcelPath = useMemo(() => {
    const pts = PARCEL.map((p) => planToScreen(view, p));
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") + " Z";
  }, [view]);

  const gridPath = useMemo(() => {
    const parts: string[] = [];
    for (let x = 0; x <= LOT_W; x++) {
      const a = planToScreen(view, { x, y: 0 });
      const b = planToScreen(view, { x, y: LOT_H });
      parts.push(`M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)}`);
    }
    for (let y = 0; y <= LOT_H; y++) {
      const a = planToScreen(view, { x: 0, y });
      const b = planToScreen(view, { x: LOT_W, y });
      parts.push(`M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)}`);
    }
    return parts.join(" ");
  }, [view]);

  const photoMatrix = useMemo(() => {
    // Map image pixels (1439x960) -> plan (registered) -> screen.
    const W = 1439;
    const H = 960;
    const toPlan = (u: number, v: number): Pt => {
      const p = { x: (u / W) * LOT_W, y: (1 - v / H) * PHOTO_H };
      return rotPlan(p, PHOTO_ROT_DEG);
    };
    const p00 = planToScreen(view, toPlan(0, 0));
    const p10 = planToScreen(view, toPlan(1, 0));
    const p01 = planToScreen(view, toPlan(0, 1));
    return `matrix(${p10.x - p00.x} ${p10.y - p00.y} ${p01.x - p00.x} ${p01.y - p00.y} ${p00.x} ${p00.y})`;
  }, [view]);

  const patterns = useMemo(() => ["Dirt", ...TERRAIN_TYPES], []);

  const renderPiece = (p: Placement) => {
    const def = COMPONENT_MAP[p.type];
    if (!def) return null;
    const c = planToScreen(view, { x: p.x, y: p.y });
    const isFocused = p.id === focusedId;
    const isHi = highlight.has(p.id);
    const sw = 2 / view.scale;
    const stroke = isFocused ? ACCENT : isHi ? ACTIVE : "rgba(0,0,0,0.45)";
    let body: React.ReactNode;
    if (def.kind === "plant") {
      const r = Math.min(def.w, def.d) / 2;
      body = (
        <>
          <circle cx={0} cy={0} r={r} fill={def.color} fillOpacity={0.92} stroke={stroke} strokeWidth={sw} />
          <g transform={`scale(1,-1) scale(${(r * 1.15) / 24}) translate(-12,-12)`} color="#0E2408">
            <ComponentIcon type={p.type} size={24} strokeWidth={1.6} />
          </g>
        </>
      );
    } else if (def.kind === "paver") {
      body = (
        <>
          <rect x={-def.w / 2} y={-def.d / 2} width={def.w} height={def.d} fill={def.color} stroke={stroke} strokeWidth={sw} />
          <path d={`M${-def.w / 2},${-def.d / 6} h${def.w / 3} M${-def.w / 2},${def.d / 6} h${def.w / 3} M${def.w / 2},${-def.d / 6} h${-def.w / 3} M${def.w / 2},${def.d / 6} h${-def.w / 3}`} stroke="rgba(0,0,0,0.4)" strokeWidth={sw * 0.7} fill="none" />
        </>
      );
    } else if (def.kind === "board") {
      body = (
        <>
          <rect x={-def.w / 2} y={-def.d / 2} width={def.w} height={def.d} fill={def.color} stroke={stroke} strokeWidth={sw} />
          <path d={`M${-def.w / 2},0 h${def.w}`} stroke="rgba(0,0,0,0.3)" strokeWidth={sw * 0.6} />
        </>
      );
    } else {
      // U Shape: back + side boards, pavers at back corners and front ends.
      const bt = 1.5 / 12; // board thickness, ft
      const pv = 7.75 / 12; // paver size, ft
      const hw = def.w / 2;
      const hd = def.d / 2;
      body = (
        <>
          <rect x={-hw} y={hd - bt} width={def.w} height={bt} fill={def.color} stroke="rgba(0,0,0,0.35)" strokeWidth={sw * 0.6} />
          <rect x={-hw} y={-hd + bt} width={bt} height={def.d - 2 * bt} fill={def.color} stroke="rgba(0,0,0,0.35)" strokeWidth={sw * 0.6} />
          <rect x={hw - bt} y={-hd + bt} width={bt} height={def.d - 2 * bt} fill={def.color} stroke="rgba(0,0,0,0.35)" strokeWidth={sw * 0.6} />
          {[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy], i) => (
            <rect key={i} x={sx * hw - (sx > 0 ? pv : 0)} y={sy * hd - (sy > 0 ? pv : 0)} width={pv} height={pv} fill="#9A958C" stroke="rgba(0,0,0,0.4)" strokeWidth={sw * 0.6} />
          ))}
          {(isFocused || isHi) && (
            <rect x={-hw} y={-hd} width={def.w} height={def.d} fill="none" stroke={stroke} strokeWidth={sw} />
          )}
        </>
      );
    }
    return (
      <g key={p.id} transform={`translate(${c.x} ${c.y}) rotate(${view.rot - p.rot}) scale(${view.scale} ${-view.scale})`}>
        {body}
      </g>
    );
  };

  const showRemove = focusedId != null || highlight.size > 0;
  const showGrp = highlight.size >= 2;

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#1A1A1A] text-[#F4F1EA] select-none">
      {/* Header (~40px) */}
      <header className="z-40 flex h-10 shrink-0 items-center gap-2 bg-black/90 px-2">
        <div className="flex overflow-hidden rounded-[5px] border border-white/20 text-[11px]">
          <button
            className={`px-2.5 py-1 ${viewMode === "top" ? "bg-[#00EAD6] text-black" : "text-white/70"}`}
            onClick={exitStampAnd(() => setViewMode("top"))}
          >
            Top
          </button>
          <button
            className={`px-2.5 py-1 ${viewMode === "3d" ? "bg-[#00EAD6] text-black" : "text-white/70"}`}
            onClick={exitStampAnd(() => setViewMode("3d"))}
          >
            3D
          </button>
        </div>
        <div className="flex overflow-hidden rounded-[5px] border border-white/20 text-[11px]">
          <button
            className={`px-2.5 py-1 ${bgMode === "dirt" ? "bg-[#00EAD6] text-black" : "text-white/70"}`}
            onClick={() => { setBgMode("dirt"); saveSetting("bg", "dirt"); }}
          >
            Dirt
          </button>
          <button
            className={`px-2.5 py-1 ${bgMode === "photo" ? "bg-[#00EAD6] text-black" : "text-white/70"}`}
            onClick={() => { setBgMode("photo"); saveSetting("bg", "photo"); }}
          >
            Photo
          </button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="max-w-[110px] truncate text-[10px] text-white/50">{email}</span>
          <button
            onClick={logout}
            className="rounded-[5px] border border-white/20 px-2 py-1 text-[11px] text-white/70"
          >
            Log out
          </button>
        </div>
      </header>

      {/* Yard */}
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1"
        style={{ touchAction: "none", overflow: "hidden" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {viewMode === "3d" ? (
          <Yard3D placements={placements} terrain={[...terrain.entries()].map(([k, type]) => {
            const [x, y] = k.split(",").map(Number);
            return { x, y, type };
          })} bgMode={bgMode} />
        ) : (
          <svg width={size.w} height={size.h} className="block">
            <defs>
              {patterns.map((t) => (
                <pattern key={t} id={`pat-${t.replace(" ", "-")}`} width={24} height={24} patternUnits="userSpaceOnUse">
                  <rect width={24} height={24} fill={baseColor(t)} />
                  {patternDots(t).map((d, i) => (
                    <circle key={i} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} opacity={d.opacity} />
                  ))}
                </pattern>
              ))}
              <clipPath id="lotClip">
                <path d={parcelPath} />
              </clipPath>
            </defs>

            {/* Parcel base: dirt texture everywhere; photo over it in Photo mode. */}
            <path d={parcelPath} fill="url(#pat-Dirt)" />
            <g clipPath="url(#lotClip)">
              {bgMode === "photo" && (
                <image href="/aerial.jpg" width={1439} height={960} transform={photoMatrix} preserveAspectRatio="none" />
              )}
              {/* Terrain tiles (55% over the photo, full over dirt). */}
              <g opacity={bgMode === "photo" ? 0.55 : 1}>
                {[...terrain.entries()].map(([key, type]) => {
                  const [tx, ty] = key.split(",").map(Number);
                  const pts = [
                    planToScreen(view, { x: tx, y: ty }),
                    planToScreen(view, { x: tx + 1, y: ty }),
                    planToScreen(view, { x: tx + 1, y: ty + 1 }),
                    planToScreen(view, { x: tx, y: ty + 1 }),
                  ];
                  return (
                    <polygon
                      key={key}
                      points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
                      fill={`url(#pat-${type.replace(" ", "-")})`}
                    />
                  );
                })}
              </g>
              {/* 1' grid, contrasting lines. */}
              <path d={gridPath} stroke={CREAM} strokeOpacity={0.28} strokeWidth={1} fill="none" />
            </g>
            <path d={parcelPath} fill="none" stroke={CREAM} strokeWidth={2} />

            {/* Edge labels */}
            {PARCEL_LABELS.map((l) => {
              const at = planToScreen(view, l.at);
              const dirS = planToScreen(view, { x: l.at.x + l.dir.x, y: l.at.y + l.dir.y });
              const ang = (Math.atan2(dirS.y - at.y, dirS.x - at.x) * 180) / Math.PI;
              const flip = ang > 90 || ang < -90;
              return (
                <text
                  key={l.text}
                  x={at.x}
                  y={at.y}
                  fill={CREAM}
                  fontSize={11}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${flip ? ang + 180 : ang} ${at.x} ${at.y})`}
                >
                  {l.text}
                </text>
              );
            })}

            {/* Placed pieces */}
            {placements.map(renderPiece)}
          </svg>
        )}

        {/* Drawer (Top view only) */}
        {viewMode === "top" && (
          <Drawer
            open={drawerOpen}
            onOpen={() => setDrawerOpen(true)}
            onClose={() => setDrawerOpen(false)}
            onTilePress={onTilePress}
          />
        )}

        {/* Right control stack */}
        {viewMode === "top" && (
          <div
            data-ui
            className={`absolute right-2 top-1/2 z-30 flex -translate-y-1/2 flex-col gap-1.5 transition-opacity ${interacting ? "pointer-events-none opacity-0" : ""}`}
            style={{ marginBottom: "env(safe-area-inset-bottom)" }}
          >
            <button
              aria-label="Brush"
              onClick={exitStampAnd(() => setBrush((b) => (b ? null : "Zoysia")))}
              className={`flex h-7 w-7 items-center justify-center rounded-[5px] border ${brush ? "border-[#FF4D0D] bg-[#FF4D0D]/20 text-[#FF4D0D]" : "border-white/20 bg-black/80 text-white/80"}`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M18 3l3 3L10 17H7v-3L18 3Z" />
                <path d="M7 17c-1.5 1-2 2.5-2 4 1.5 0 3-.5 4-2" />
              </svg>
            </button>
            {showGrp && (
              <button
                onClick={onGroup}
                className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-white/20 bg-black/80 text-[9px] font-bold text-white/85"
              >
                GRP
              </button>
            )}
            {showRemove && (
              <button
                aria-label="Remove"
                onClick={onRemove}
                className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-white/20 bg-black/80 text-white/85"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
                </svg>
              </button>
            )}
            <button aria-label="Zoom in" onClick={() => zoomBy(1.3)} className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-white/20 bg-black/80 text-sm text-white/85">+</button>
            <button aria-label="Zoom out" onClick={() => zoomBy(1 / 1.3)} className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-white/20 bg-black/80 text-sm text-white/85">−</button>
          </div>
        )}

        {/* Brush palette — sits clear of the Android nav row. */}
        {viewMode === "top" && brush && (
          <div
            data-ui
            className={`absolute left-1/2 z-30 flex -translate-x-1/2 gap-1.5 rounded-[5px] bg-black/90 p-1.5 transition-opacity ${interacting ? "pointer-events-none opacity-0" : ""}`}
            style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 56px)" }}
          >
            {["Dirt", ...TERRAIN_TYPES].map((t) => (
              <button
                key={t}
                aria-label={t}
                onClick={() => setBrush(t)}
                className={`h-7 w-7 rounded-[4px] border-2 ${brush === t ? "border-[#00EAD6]" : "border-white/15"}`}
                style={{ backgroundColor: baseColor(t) }}
              />
            ))}
            <button
              aria-label="Done painting"
              onClick={() => setBrush(null)}
              className="flex h-7 w-7 items-center justify-center rounded-[4px] text-white/80"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="2" fill="none">
                <path d="M2 2l8 8M10 2l-8 8" />
              </svg>
            </button>
          </div>
        )}

        {/* Drag-out ghost */}
        {tileDrag && (
          <div
            className="pointer-events-none fixed z-50 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[5px] bg-black/70 text-[#00EAD6]"
            style={{ left: tileDrag.x, top: tileDrag.y }}
          >
            <ComponentIcon type={tileDrag.type} size={36} />
          </div>
        )}
      </div>
    </div>
  );
}
