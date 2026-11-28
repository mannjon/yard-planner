// ---------------------------------------------------------------------------
// Shared yard data: the parcel, the component catalog, and terrain types.
// Plan coordinates are FEET, origin at the SW corner, x east, y north.
// ---------------------------------------------------------------------------

export interface Pt {
  x: number;
  y: number;
}

/** The parcel polygon (Jonathan's readings; the plat wins over the photo). */
export const PARCEL: Pt[] = [
  { x: 0, y: 0 },
  { x: 156, y: 0 },
  { x: 156, y: 53.5 },
  { x: 19, y: 135 },
  { x: 0, y: 135 },
];

export const PARCEL_LABELS: { text: string; at: Pt; dir: Pt }[] = [
  { text: "156'", at: { x: 78, y: -3.5 }, dir: { x: 1, y: 0 } },
  { text: "53.51'", at: { x: 159.5, y: 26.75 }, dir: { x: 0, y: 1 } },
  { text: "159' to street", at: { x: 84, y: 100 }, dir: { x: -137, y: 81.5 } },
];

export const LOT_W = 156;
export const LOT_H = 135;

// Aerial photo registration: the photo's south edge lies on y = 0 spanning
// the full 156' south fence, uniform scale, no warp.
// PHOTO_H is derived from the image aspect (1439x960) at 156' wide.
// PHOTO_ROT_DEG is in PLAN degrees (y-up, CCW positive): +0.79. The value
// was originally recorded as -0.79 from the Space version's SVG transform,
// where rotate() runs in screen space (y-down); the same physical
// registration is +0.79 in plan space. (In the image, the south fence
// descends toward the east; a CCW plan rotation is what levels it onto
// y = 0. Using -0.79 here tilts the photo ~1.6 degrees off the parcel.)
export const PHOTO_ROT_DEG = 0.79;
export const PHOTO_W = 156;
export const PHOTO_H = (156 * 960) / 1439;

// --- Components --------------------------------------------------------------

export type ComponentKind = "plant" | "paver" | "board" | "ushape";

export interface ComponentDef {
  type: string;
  kind: ComponentKind;
  /** Footprint in feet (width x depth) at rotation 0. */
  w: number;
  d: number;
  /** Height in feet (3D view only). */
  h: number;
  /** Canopy / body color used by the stylized renderers. */
  color: string;
}

const IN = 1 / 12; // one inch in feet

export const COMPONENTS: ComponentDef[] = [
  { type: "Tomato", kind: "plant", w: 2, d: 2, h: 4, color: "#4E7A3A" },
  { type: "Pepper", kind: "plant", w: 1.5, d: 1.5, h: 2.5, color: "#5C8A44" },
  { type: "Squash", kind: "plant", w: 3, d: 3, h: 2, color: "#6B9A4E" },
  { type: "Zucchini", kind: "plant", w: 3, d: 3, h: 2, color: "#55803C" },
  { type: "Cucumber", kind: "plant", w: 2, d: 2, h: 2, color: "#63914A" },
  { type: "Corn", kind: "plant", w: 1, d: 1, h: 7, color: "#7FA653" },
  { type: "Sunflower", kind: "plant", w: 1.5, d: 1.5, h: 8, color: "#8FAE4B" },
  { type: "Shade Tree", kind: "plant", w: 12, d: 12, h: 18, color: "#3E6B2F" },
  { type: "Fruit Tree", kind: "plant", w: 8, d: 8, h: 12, color: "#477A36" },
  { type: "Berry Bush", kind: "plant", w: 3, d: 3, h: 4, color: "#4E7A3A" },
  { type: "Herb", kind: "plant", w: 1, d: 1, h: 1, color: "#6FA055" },
  { type: "Flower", kind: "plant", w: 1, d: 1, h: 1.5, color: "#7C9A52" },
  { type: "Grass Clump", kind: "plant", w: 1.5, d: 1.5, h: 2, color: "#86AC58" },
  { type: "Shrub", kind: "plant", w: 3, d: 3, h: 4, color: "#446E33" },
  // The Oldcastle notched planter block. Just "Paver" — never "Concrete Paver".
  { type: "Paver", kind: "paver", w: 7.75 * IN, d: 7.75 * IN, h: 5.5 * IN, color: "#9A958C" },
  // A 2x6x4 pressure-treated board standing ON EDGE (slots into the pavers).
  { type: "2x6 Board", kind: "board", w: 4, d: 1.5 * IN, h: 5.5 * IN, color: "#A9805A" },
  // Pre-built bed section: 3 on-edge boards + pavers at both back corners
  // and at each open front end.
  { type: "U Shape", kind: "ushape", w: 4, d: 4, h: 5.5 * IN, color: "#A9805A" },
];

export const COMPONENT_MAP: Record<string, ComponentDef> = Object.fromEntries(
  COMPONENTS.map((c) => [c.type, c]),
);

// --- Terrain -------------------------------------------------------------------

export const TERRAIN_TYPES = [
  "Zoysia",
  "Sand",
  "Gravel",
  "Pine Bark",
  "Bermuda",
  "Clover",
] as const;

export type TerrainType = (typeof TERRAIN_TYPES)[number];

/** Base fill colors for terrain tiles (procedural detail is drawn over). */
export const TERRAIN_COLORS: Record<string, string> = {
  Zoysia: "#5D8A3C",
  Sand: "#D6C08A",
  Gravel: "#9C978C",
  "Pine Bark": "#6B4A2E",
  Bermuda: "#6E9A48",
  Clover: "#4E7A3A",
};

export const DIRT_COLOR = "#7A5C3E";

// --- Layout data shapes (shared client/server) ---------------------------------

export interface Placement {
  id: number;
  type: string;
  x: number;
  y: number;
  rot: number; // degrees
  groupId: string | null;
}

export interface TerrainTile {
  x: number;
  y: number;
  type: string;
}

export interface LayoutData {
  placements: Placement[];
  terrain: TerrainTile[];
  settings: Record<string, string>;
}
