// Starter plant catalog for the Yard Planner.
//
// PLACEHOLDER SET: Jonathan will supply his real plant list later and
// redesign these icons himself. Each plant has a footprint diameter in feet
// (drawn at real scale on the plan) and a small stylized minimal line
// drawing used both on the drawer tile and inside the placed circle.
//
// The last entries are hardscape components Jonathan asked to add
// (2026-11-27): a 2x6x4 pressure treated board, an Oldcastle-style
// paver block, and a pre-built U-shaped bed section made from those
// pieces. They carry a rectangular footprint (w x h in feet)
// instead of a round canopy, and render as filled rectangles on the plan.

import type { ReactNode } from "react";

/** Fruit pictogram icons: the drawer card (and the Top-view
    marker) shows the FRUIT itself, filled with the variety's own
    fruit color (the def's `bloom`) — an apple for an apple tree,
    red, yellow or green as the variety runs (Jonathan,
    2026-12-01: "I can't tell what things are from your horrible
    icons. Use a fucking apple for an apple tree."). */
export type FruitIconName =
  | "apple"
  | "pear"
  | "peach"
  | "plum"
  | "cherry"
  | "apricot"
  | "persimmon"
  | "mulberry"
  | "jujube"
  | "pawpawFruit";

export type PlantIconName =
  | FruitIconName
  | "shadeTree"
  | "fruitTree"
  | "berryBush"
  | "shrub"
  | "roseHybridTea"
  | "roseFloribunda"
  | "roseClimber"
  | "roseShrub"
  | "roseGroundcover"
  | "roseTree"
  | "roseGrandiflora"
  | "squash"
  | "tomato"
  | "cucumber"
  | "pepper"
  | "melon"
  | "carrot"
  | "onion"
  | "cabbage"
  | "broccoli"
  | "pod"
  | "sunflower"
  | "corn"
  | "flower"
  | "herb"
  | "grapeVine"
  | "bloomShrub"
  | "grass"
  | "evergreen"
  | "palm"
  | "cactus"
  | "aloe"
  | "fern"
  | "board"
  | "paver"
  | "uShape"
  | "archTrellis"
  | "brickRing"
  | "lightPole"
  | "bed"
  | "bedBox"
  | "bedCap"
  | "bedCorner"
  | "bedSide"
  | "bedMiddle"
  | "brick";

export interface PlantDef {
  type: string;
  /** Footprint diameter in feet (round items). For rectangular items this
      is the longer side, used for label thresholds. */
  diameter: number;
  icon: PlantIconName;
  /** Rectangular footprint width in feet (east-west), when not round. */
  w?: number;
  /** Rectangular footprint depth in feet (north-south) — set only
      together with `w`. Roses are round (no `w`), so for them `h` is
      instead the mature height in feet, used by the 3D rose builders. */
  h?: number;
  /** Rose class from Jonathan's rose plan cards ("Hybrid Tea",
      "Floribunda", "Climber", "Shrub", "Groundcover", "Tree",
      "Grandiflora"). Present on rose defs only; drives the per-type
      icon, the 3D form, and the drawer's Roses sub-grouping. */
  roseType?: string;
  /** Rose bloom color family from the plan cards ("White & Cream",
      "Pink", …). Present on rose defs only. */
  colorGroup?: string;
  /** Bloom / fruit color (hex). On roses it tints the icon's
      blossoms and the 3D model's blooms; on fruit trees it is the
      variety's fruit color and fills the fruit pictogram icon. */
  bloom?: string;
  /** Second bloom color (hex) for bicolor roses. */
  bloom2?: string;
  /** Stylized illustration reused from the Shokudex (repo
      mannjon/shokudex): the plant's card-front art there — its
      `-mature` botanical illustration, or `-render` where the dex
      uses one (Fuyu Persimmon). Shown on the drawer tile instead of
      the glyph when present; hotlinked so the art stays in sync
      with the dex. Present on Shokudex-roster defs only. */
  art?: string;
  /** Size text shown on the tile / selected panel instead of "N′ spread". */
  sizeLabel?: string;
  /** Short variety word shown on the drawer tile under the icon
      (Jonathan, 2026-12-01): fruit trees carry their variety —
      "Bartlett", "Fuyu" — one word where the variety allows it;
      roses carry their name, shortened to the distinctive word
      when the full name is too long for a tile. Assigned from
      TILE_LABELS below, not per-def. */
  label?: string;
  /** Plan fill color override (hardscape items). */
  fill?: string;
  /** Plan outline color override (hardscape items). */
  ring?: string;
  /** Composite piece ("uShape" bed section, "archTrellis", "brickRing"):
      drawn from several sub-shapes instead of one filled rect / disc. */
  composite?: "uShape" | "archTrellis" | "brickRing";
  /** The resizable Raised Bed: placed at its def footprint (1×1 ft),
      then a FOCUSED bed is resized by dragging any edge (whole feet,
      the opposite edge anchored). The placement row's own w / d carry
      its current size; the def's w / h are only the starter tile. */
  bed?: boolean;
  /** Modular raised-bed tile (added 2026-11-29 at Jonathan's
      request): one 4×4 ft module of the paver-and-board bed system
      his real beds are built from — notched concrete planter blocks
      at the corners/junctions with 2x6 boards ON EDGE slotted
      between them, garden soil inside just below the board tops.
      The kind names which edges carry a board and which corners
      carry a paver (see BED_PIECE_EDGES / BED_PIECE_CORNERS below).
      Like everything else, pieces snap at half-foot increments in
      the planner (the 4 ft lattice snap was tried and removed on
      Jonathan's order, 2026-12-01). */
  bedPiece?: BedPieceKind;
  /**
   * 3D model key for the Yard3D view: the GLB file (without
   * extension) under public/models/. Assigned from the kind
   * mapping below the PLANTS table, not per-def. Present on every
   * plant def; hardscape defs have none — Yard3D builds those
   * procedurally instead.
   */
  model?: string;
}

// ---------------------------------------------------------------------------
// Brick Ring geometry — shared by the Top view (Planner) and the 3D
// view (Yard3D) so both always build the same ring from the same
// stored diameter. The ring is one course of standard bricks laid
// flat: the wall is one brick width, the course is one brick tall,
// and the interior is black mulch RAISED to just under the brick
// top (a ½″ reveal, like soil in a raised bed) so the ground under
// the ring never shows through it.
//
// A ring RESIZES BY ADDING BRICKS, never by stretching them: the
// tangential brick pitch is fixed at the value the original 6′ ring
// shipped with (its circumference ÷ its 28 bricks), so a diameter D
// holds round(π·D / pitch) bricks and every reachable diameter is
// exactly N·pitch/π for a whole brick count N. A placement stores
// its diameter in its w (d = w); null w is the default 6′ / 28.
// ---------------------------------------------------------------------------

/** Wall thickness: one standard brick width (3-5/8″), feet. */
export const BRICK_RING_WALL = 3.625 / 12;
/** Course height: one standard brick laid flat (2.25″), feet. */
export const BRICK_RING_HEIGHT = 2.25 / 12;
/** Interior mulch surface height: 1.75″, feet — ½″ below the top of
    the bricks (BRICK_RING_HEIGHT − this = 0.5″ of reveal). */
export const BRICK_RING_MULCH_TOP = 1.75 / 12;
/** Fixed tangential brick pitch, feet: the 6′ ring's circumference
    divided by its 28 bricks (≈ 0.673 ft). Never changes with size. */
export const BRICK_PITCH = (Math.PI * 6) / 28;
/** Default ring diameter (the def's footprint), feet. */
export const BRICK_RING_DEFAULT_D = 6;
/** Smallest / largest ring diameter a resize can reach, feet. */
export const BRICK_RING_MIN_D = 3;
export const BRICK_RING_MAX_D = 12;

/** Whole bricks in a ring of the given diameter at the fixed pitch. */
export function brickRingCount(diameter: number): number {
  return Math.round((Math.PI * diameter) / BRICK_PITCH);
}

/** The exact diameter of a ring of `count` whole bricks. */
export function brickRingDiameter(count: number): number {
  return (count * BRICK_PITCH) / Math.PI;
}

/** Snap a raw dragged diameter to the nearest whole-brick diameter,
    clamped to the [BRICK_RING_MIN_D, BRICK_RING_MAX_D] range (in
    brick counts, so the result is always an exact N-brick size). */
export function snapBrickRingDiameter(raw: number): number {
  const min = brickRingCount(BRICK_RING_MIN_D);
  const max = brickRingCount(BRICK_RING_MAX_D);
  const n = Math.min(max, Math.max(min, brickRingCount(raw)));
  return brickRingDiameter(n);
}

// ---------------------------------------------------------------------------
// Modular bed-piece geometry — shared by the Top view (Planner) and
// the 3D view (Yard3D) so both build the same pieces. Jonathan's real
// beds (his photos) are assembled from notched concrete planter
// blocks (7.75″ × 7.75″) at the corners/junctions with 2x6 boards
// ON EDGE (5.5″ tall, 1.5″ thick) slotted between them; the module
// is the 4 ft board length. Each piece is one 4×4 ft cell centered
// on its placement point, edges at ±2 ft:
//
// - A board is centered ON its edge line and spans between the
//   paver faces: length 4 − 0.646 ≈ 3.354 ft.
// - A paver is centered ON its corner point: a 0.646 ft square.
// - Garden soil fills the whole cell, its top at 5″ — just below
//   the 5.5″ board tops, the same reveal as the Raised Bed.
//
// Edge / corner sets are named for rotation 0 (the planner rotates
// the whole piece with the placement, like every other component):
// the Cap is open to the SOUTH, the Corner carries the north + east
// boards, the Side carries the north board. Adjacent pieces share
// edges/corners exactly, so coincident boards/pavers between
// neighbours are expected — no neighbour-aware merging.
// ---------------------------------------------------------------------------

export type BedPieceKind = "box" | "cap" | "corner" | "side" | "middle";

/** Cell size of one bed module, feet (the 4 ft board length). */
export const BED_CELL = 4;
/** Planter block size, feet: 7.75″ square. */
export const BED_PAVER_SIZE = 7.75 / 12;
/** Board length between paver faces, feet: cell − one paver. */
export const BED_BOARD_LENGTH = BED_CELL - BED_PAVER_SIZE;
/** Soil surface height inside a bed piece, feet: 5″ — just below
    the 5.5″ board tops (the Raised Bed's BED_SOIL_TOP). */
export const BED_PIECE_SOIL_TOP = 5 / 12;

export type BedEdgeName = "n" | "e" | "s" | "w";
export type BedCornerName = "nw" | "ne" | "se" | "sw";

/** Which edges carry a board, per piece kind (at rotation 0). */
export const BED_PIECE_EDGES: Record<BedPieceKind, BedEdgeName[]> = {
  box: ["n", "e", "s", "w"],
  cap: ["n", "e", "w"],
  corner: ["n", "e"],
  side: ["n"],
  middle: [],
};

/** Which corners carry a paver, per piece kind (at rotation 0): the
    corner piece's pavers are its shared corner plus the two board
    ends; the side piece's are its one board's two ends. */
export const BED_PIECE_CORNERS: Record<BedPieceKind, BedCornerName[]> = {
  box: ["nw", "ne", "se", "sw"],
  cap: ["nw", "ne", "se", "sw"],
  corner: ["ne", "nw", "se"],
  side: ["nw", "ne"],
  middle: [],
};

export const PLANTS: PlantDef[] = [
  { type: "Shade Tree", diameter: 15, icon: "shadeTree" },
  { type: "Fruit Tree", diameter: 12, icon: "apple", bloom: "#C93327" },
  { type: "Grape Vine", diameter: 6, icon: "grapeVine" },
  { type: "Berry Bush", diameter: 4, icon: "berryBush" },
  { type: "Shrub", diameter: 3, icon: "shrub" },
  { type: "Rose Bush", diameter: 3, icon: "roseShrub", roseType: "Shrub", colorGroup: "Red & Deep Pink", bloom: "#C21847", h: 3.5 },
  { type: "Squash", diameter: 3, icon: "squash" },
  { type: "Tomato", diameter: 2, icon: "tomato" },
  { type: "Cucumber", diameter: 2, icon: "cucumber" },
  { type: "Pepper", diameter: 1.5, icon: "pepper" },
  { type: "Sunflower", diameter: 1.5, icon: "sunflower" },
  { type: "Corn", diameter: 1, icon: "corn" },
  { type: "Flower", diameter: 1, icon: "flower" },
  { type: "Herb", diameter: 1, icon: "herb" },
  // Garden batch (Jonathan's list, 2026-12-01): the vegetables,
  // melons, peppers, tomatoes and garden crops he grows, as their
  // own components. Diameters are typical mature spreads in feet
  // (flagged to him for correction). Blueberry / Raspberry /
  // Blackberry from the same list already exist (Shokudex defs).
  { type: "Watermelon", diameter: 6, icon: "melon" },
  { type: "Cantaloupe", diameter: 4, icon: "melon" },
  { type: "Zucchini", diameter: 3, icon: "squash" },
  { type: "Bell Pepper", diameter: 1.5, icon: "pepper" },
  { type: "Cayenne Pepper", diameter: 1.5, icon: "pepper" },
  { type: "Jalapeño", diameter: 1.5, icon: "pepper" },
  { type: "Carrot", diameter: 1, icon: "carrot" },
  { type: "Onion", diameter: 1, icon: "onion" },
  { type: "Green Onion", diameter: 1, icon: "onion" },
  { type: "Cabbage", diameter: 2, icon: "cabbage" },
  { type: "Cauliflower", diameter: 2, icon: "cabbage" },
  { type: "Red Cabbage", diameter: 2, icon: "cabbage" },
  { type: "Parsley", diameter: 1.25, icon: "herb" },
  { type: "Fennel", diameter: 1.5, icon: "herb" },
  { type: "Okra", diameter: 2, icon: "pod", h: 5 },
  { type: "Tea Plant Camellia", diameter: 3.5, icon: "bloomShrub", h: 4 },
  { type: "Hardy Kiwi", diameter: 8, icon: "grapeVine" },
  { type: "Broccoli", diameter: 2, icon: "broccoli" },
  { type: "Peas", diameter: 2, icon: "pod" },
  { type: "Green Beans", diameter: 2, icon: "pod" },
  { type: "Cherry Tomato", diameter: 2.5, icon: "tomato" },
  { type: "Purple Tomato", diameter: 3, icon: "tomato" },
  { type: "Yellow Tomato", diameter: 3, icon: "tomato" },
  // Shokudex plants (added 2026-11-28 at Jonathan's request): every
  // plant in the Shokudex (repo mannjon/shokudex — index.html roster
  // plus the landscaping-sun-planner.html set). Diameter is the
  // midpoint of the dex's mature width range in feet; the six
  // sun-planner-only plants use that file's width.
  { type: "Annabelle Hydrangea", diameter: 5, icon: "bloomShrub", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/hydrangea-annabelle-mature.jpg" },
  { type: "Apple — Fuji", diameter: 16.5, icon: "apple", bloom: "#D43A2F" },
  { type: "Apple — Gala", diameter: 15, icon: "apple", bloom: "#E0583A" },
  { type: "Apple — Liberty", diameter: 13.5, icon: "apple", bloom: "#B01E28" },
  { type: "Apple — Pink Lady", diameter: 13.5, icon: "apple", bloom: "#E2607A" },
  { type: "Apple — Wolf River", diameter: 20, icon: "apple", bloom: "#C93327" },
  { type: "Apricot", diameter: 17.5, icon: "apricot", bloom: "#F08A2E" },
  { type: "Azalea — Jubilee", diameter: 4, icon: "bloomShrub", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/azalea-jubilee-mature.jpg" },
  { type: "Azalea — White", diameter: 3.5, icon: "bloomShrub", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/azalea-white-mature.jpg" },
  { type: "Blackberry", diameter: 5, icon: "berryBush", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/blackberry-mature.jpg" },
  { type: "Blueberry", diameter: 6, icon: "berryBush", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/blueberry-mature.jpg" },
  { type: "Cherry, Tart — Montmorency", diameter: 17.5, icon: "cherry", bloom: "#D42B2B" },
  { type: "Cinnamon Girl", diameter: 3.5, icon: "evergreen", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/cinnamon-girl-mature.jpg" },
  { type: "Dwarf Red Mulberry", diameter: 8, icon: "mulberry", bloom: "#7A2438" },
  { type: "Fuyu Persimmon", diameter: 22.5, icon: "persimmon", bloom: "#E8711A" },
  { type: "Gardenia", diameter: 5, icon: "bloomShrub", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/gardenia-mature.jpg" },
  { type: "Grape — Moon Drop", diameter: 16, icon: "grapeVine", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/grape-moondrop-mature.jpg" },
  { type: "Japanese Yew", diameter: 10, icon: "evergreen", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/yew-japanese-mature.jpg" },
  { type: "Jujube", diameter: 15, icon: "jujube", bloom: "#9A5A30" },
  { type: "Pampas Grass", diameter: 5, icon: "grass", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/pampas-mature.jpg" },
  { type: "Peach — Contender", diameter: 13.5, icon: "peach", bloom: "#EE8B5F" },
  { type: "Pear — Bartlett", diameter: 15.5, icon: "pear", bloom: "#C9C25E" },
  { type: "Pear — Moonglow", diameter: 13.5, icon: "pear", bloom: "#E3C94F" },
  { type: "Pear — Shinseiki", diameter: 12.5, icon: "pear", bloom: "#D8CF6A" },
  { type: "Pink Muhly Grass", diameter: 2.5, icon: "grass", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/muhly-pink-mature.jpg" },
  { type: "Plum — AU Rosa", diameter: 16.5, icon: "plum", bloom: "#8E2F4A" },
  { type: "Podocarpus — Roman Candle", diameter: 2.5, icon: "evergreen", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/podocarpus-romancandle-mature.jpg" },
  { type: "Pringle Dwarf Yew", diameter: 3.5, icon: "evergreen", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/yew-pringle-mature.jpg" },
  { type: "Raspberry", diameter: 4, icon: "berryBush", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/raspberry-mature.jpg" },
  { type: "Tree Form Gardenia", diameter: 2.5, icon: "bloomShrub", art: "https://raw.githubusercontent.com/mannjon/shokudex/main/gardenia-tree-mature.jpg" },
  { type: "Pawpaw", diameter: 15, icon: "pawpawFruit", bloom: "#B9C25A" },
  { type: "Majesty Palm", diameter: 8, icon: "palm" },
  { type: "Croton", diameter: 3, icon: "shrub" },
  { type: "Potted Cacti", diameter: 2, icon: "cactus" },
  { type: "Aloe", diameter: 2, icon: "aloe" },
  { type: "Poinsettia", diameter: 1.5, icon: "flower", h: 1.75 },
  { type: "Fern", diameter: 2, icon: "fern" },
  // Roses from the Front Vegetable Garden Rose Plan (added 2026-11-28
  // at Jonathan's request). Diameter is the midpoint of the plan's
  // mature width for each variety; Earth Angel and Bolero appear in
  // both beds on the plan but are one component each. Eden is the
  // climbing rose for the front trellis — the plan gives height only
  // (8–12 ft+), so its footprint uses the same 3 ft base as the other
  // 3 ft-wide varieties on the plan.
  { type: "Classic Woman", diameter: 3.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "White & Cream", bloom: "#FFFFFF", h: 4.5 },
  { type: "French Lace", diameter: 3, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "White & Cream", bloom: "#F3EAD3", h: 4.5 },
  { type: "Earth Angel", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "White & Cream", bloom: "#F7E3DC", h: 3.5 },
  { type: "Bolero", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "White & Cream", bloom: "#F5EFE0", h: 3.5 },
  { type: "Top Cream", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "White & Cream", bloom: "#F6E7CE", h: 3.5 },
  { type: "White O'Hara", diameter: 3, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "White & Cream", bloom: "#F8F1E6", h: 4.5 },
  { type: "Eden", diameter: 3, icon: "roseClimber", roseType: "Climber", colorGroup: "Pink", bloom: "#F2B8C6", h: 10 },
  // Elizabeth's Rose Garden roses (added 2026-11-28 at Jonathan's
  // request): Show Bed, container roses, potting bench / hydrant
  // area, Main Garden pages 1-4, and the Breeder Bed. Diameter is
  // the midpoint of each card's mature width. The Show Bed's
  // 'To Be Determined (TBD)' open spot is not a rose and is not
  // included. Rose Quartz Duo's card gives no size ('Measure tree
  // + canopy'); its 3.5 ft is a placeholder pending measurement.
  { type: "Francis Meilland", diameter: 3, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Pink", bloom: "#F4C6CE", h: 6.25 },
  { type: "Princesse Charlene de Monaco", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Apricot & Peach", bloom: "#F6C39A", h: 5.25 },
  { type: "Sweet Mademoiselle", diameter: 3, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Apricot & Peach", bloom: "#F49E7A", h: 5.5 },
  { type: "Sunbelt Savannah", diameter: 3.25, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Apricot & Peach", bloom: "#F28C8C", h: 4.5 },
  { type: "Pomponella", diameter: 2, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Pink", bloom: "#E35D8F", h: 3.25 },
  { type: "Dee-Lish", diameter: 3, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Red & Deep Pink", bloom: "#B91C4A", h: 6.25 },
  { type: "Parfuma Bliss", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Pink", bloom: "#F2A7BB", h: 3.5 },
  { type: "Iceberg Duo", diameter: 3.5, icon: "roseShrub", roseType: "Shrub", colorGroup: "Bicolor & Multicolor", bloom: "#FFFFFF", bloom2: "#7A1F2B", h: 4.5 },
  { type: "Rose Quartz Duo", diameter: 3.5, icon: "roseTree", roseType: "Tree", colorGroup: "Pink", bloom: "#F4A9C0", bloom2: "#D6336C", h: 4.5 },
  { type: "Peach Sunblaze", diameter: 2.5, icon: "roseTree", roseType: "Tree", colorGroup: "Pink", bloom: "#F27D9B", h: 2.5 },
  { type: "Koko Loko", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Mauve & Café", bloom: "#B08D7A", h: 3.5 },
  { type: "Connie's Sandstorm", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Mauve & Café", bloom: "#B59A8D", h: 3.5 },
  { type: "Julia's Rose", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Mauve & Café", bloom: "#C97B4A", h: 2.5 },
  { type: "Romantica Ball Gown", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Pink", bloom: "#EE6AA5", h: 6 },
  { type: "Mutabilis", diameter: 6, icon: "roseShrub", roseType: "Shrub", colorGroup: "Bicolor & Multicolor", bloom: "#E75480", bloom2: "#F2C230", h: 6 },
  { type: "Sweet Drift", diameter: 2.5, icon: "roseGroundcover", roseType: "Groundcover", colorGroup: "Pink", bloom: "#F28FB1", h: 1.5 },
  { type: "Popcorn Drift", diameter: 2, icon: "roseGroundcover", roseType: "Groundcover", colorGroup: "Yellow", bloom: "#F2D060", h: 1.5 },
  { type: "Martha Stewart", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Pink", bloom: "#F7B1C8", h: 2.5 },
  { type: "Héloïse-Grace", diameter: 2.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Pink", bloom: "#EF5B92", h: 3.5 },
  { type: "Fashion Forward", diameter: 2.75, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Pink", bloom: "#F06FA8", h: 3.5 },
  { type: "Sitting Pretty", diameter: 3.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Pink", bloom: "#F6B8D0", h: 3.5 },
  { type: "Summer Romance", diameter: 3, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Red & Deep Pink", bloom: "#D6336C", h: 4.25 },
  { type: "True Serenity", diameter: 3.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Red & Deep Pink", bloom: "#CE1B74", h: 5 },
  { type: "Poseidon", diameter: 3, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Lavender & Purple", bloom: "#AE9BD8", h: 3.75 },
  { type: "Neptune", diameter: 3.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Lavender & Purple", bloom: "#B79FD1", h: 4.5 },
  { type: "Sterling Silver", diameter: 2.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Lavender & Purple", bloom: "#CFC3E0", h: 3.5 },
  { type: "Rainy Blue", diameter: 4.5, icon: "roseClimber", roseType: "Climber", colorGroup: "Lavender & Purple", bloom: "#C0AEDD", h: 7 },
  { type: "Michelangelo", diameter: 3.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Yellow", bloom: "#F2C230", h: 5 },
  { type: "Wilhelmina-Grace", diameter: 2.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "White & Cream", bloom: "#F7ECD8", h: 3.5 },
  { type: "Westerland", diameter: 5, icon: "roseClimber", roseType: "Climber", colorGroup: "Apricot & Peach", bloom: "#F08A3C", h: 10 },
  { type: "Cherry Parfait", diameter: 2.5, icon: "roseFloribunda", roseType: "Floribunda", colorGroup: "Bicolor & Multicolor", bloom: "#E5385F", bloom2: "#F3EAD3", h: 3.5 },
  { type: "Rock & Roll", diameter: 3.5, icon: "roseGrandiflora", roseType: "Grandiflora", colorGroup: "Bicolor & Multicolor", bloom: "#A61C3C", bloom2: "#F3EAD3", h: 4.5 },
  { type: "Grateful Dead", diameter: 3.5, icon: "roseHybridTea", roseType: "Hybrid Tea", colorGroup: "Red & Deep Pink", bloom: "#8B1E2D", h: 5 },
  { type: "Carefree Beauty", diameter: 4.5, icon: "roseShrub", roseType: "Shrub", colorGroup: "Pink", bloom: "#F15B9A", h: 4.5 },
  { type: "Friendly Purple", diameter: 2.5, icon: "roseShrub", roseType: "Shrub", colorGroup: "Lavender & Purple", bloom: "#A85FA5", h: 2.5 },
  // Hardscape components (added 2026-11-27 at Jonathan's request).
  // 2x6x4 pressure treated board standing ON EDGE: it slots into the
  // notched paver blocks to form a raised-bed / edging wall, so its ground
  // footprint is 4' long x 1.5" thick (0.125'), standing ~5.5" tall.
  {
    type: "2x6 Board",
    diameter: 4,
    icon: "board",
    w: 4,
    h: 0.125,
    sizeLabel: "4′ × 1.5″ on edge",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  // Oldcastle planter/garden wall block from Jonathan's photo:
  // 7.75" x 7.75" footprint (≈0.65'), 5.5" tall, notched interlock shape.
  {
    type: "Paver",
    diameter: 0.65,
    icon: "paver",
    w: 0.65,
    h: 0.65,
    sizeLabel: "7.75″ × 7.75″",
    fill: "rgba(148, 138, 128, 0.65)",
    ring: "#e6ded2",
  },
  // Pre-built U-shaped bed section (added 2026-11-27 at Jonathan's
  // request): three 4' boards ON EDGE — a back and two sides — joined by
  // paver blocks at the two back corners, plus a paver at each open front
  // end of the side boards. 4' wide x 4' deep overall, so custom-size
  // beds are easy to build out from these.
  {
    type: "U Shape",
    diameter: 4,
    icon: "uShape",
    w: 4,
    h: 4,
    sizeLabel: "4′ × 4′ bed section",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
    composite: "uShape",
  },
  // Black metal garden arch with a raised planter box at each foot
  // (added 2026-11-28 at Jonathan's request, from his product
  // reference): 118.09" overall length, 86.6" clear opening between
  // the planters, 94.5" tall. Each planter is (118.09 − 86.6) / 2 ≈
  // 15.7" square in plan, so the footprint depth is taken as 15.75".
  {
    type: "Arch Trellis",
    diameter: 118.09 / 12,
    icon: "archTrellis",
    w: 118.09 / 12,
    h: 15.75 / 12,
    sizeLabel: "118″ arch · 94.5″ tall",
    fill: "rgba(32, 30, 28, 0.88)",
    ring: "#cfc8b8",
    composite: "archTrellis",
  },
  // One-course ring of standard bricks around a tree (added
  // 2026-11-28 at Jonathan's request, from his photo): 6' outside
  // diameter, ~4" wall (one brick width), 2.25" tall (one brick laid
  // flat). The interior is black mulch RAISED to 1.75" — just under
  // the brick top — so the ground beneath never shows through the
  // ring (geometry in the BRICK_RING block above). A FOCUSED ring
  // resizes by dragging its edge; the diameter snaps to whole
  // bricks (more bricks, never bigger bricks) and is stored in the
  // placement's w / d; this def's diameter is only the default.
  {
    type: "Brick Ring",
    diameter: 6,
    icon: "brickRing",
    sizeLabel: "6′ diameter ring",
    fill: "rgba(154, 79, 56, 0.92)",
    ring: "#5f3423",
    composite: "brickRing",
  },
  // String-light pole (added 2026-11-28 at Jonathan's request — the
  // 2-pack sold at Costco): a slim black pole, 10' tall exactly, with
  // a hook at the top for hanging string lights. Round 1' footprint
  // (its base disc). For round defs `h` is the pole's height, which
  // drives the 3D builder.
  {
    type: "Light Pole",
    diameter: 1,
    icon: "lightPole",
    h: 10,
    sizeLabel: "10′ pole",
    fill: "rgba(23, 22, 26, 0.9)",
    ring: "#cfc8b8",
  },
  // The resizable Raised Bed (added 2026-11-28 at Jonathan's request):
  // place the 1×1 ft starter tile, focus it, then drag any edge to
  // expand it over whole tiles — the opposite edge stays anchored.
  // The frame is 2x6 boards ON EDGE (5.5" tall, 1.5" thick) and the
  // soil inside sits just beneath the rim (top at 5"). The placement
  // row's w / d carry the bed's current size once resized.
  {
    type: "Raised Bed",
    diameter: 1,
    icon: "bed",
    w: 1,
    h: 1,
    bed: true,
    sizeLabel: "Drag its edges to size",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  // Modular bed tiles (added 2026-11-29 at Jonathan's request, from
  // his photos of the real beds): 4×4 ft modules of the paver-and-
  // board system above — compose a bed of any shape by snapping
  // pieces edge-to-edge (their centers snap to a 4 ft lattice).
  // Box = closed tile, Cap = closed on 3 sides (open south at
  // rotation 0), Corner = an L (north + east boards), Side = one
  // boarded edge, Middle = bare garden soil to fill a bed's
  // interior. Geometry: BED_PIECE_EDGES / BED_PIECE_CORNERS above.
  {
    type: "Bed Box",
    diameter: 4,
    icon: "bedBox",
    w: 4,
    h: 4,
    bedPiece: "box",
    sizeLabel: "4′ × 4′ bed tile",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  {
    type: "Bed Cap",
    diameter: 4,
    icon: "bedCap",
    w: 4,
    h: 4,
    bedPiece: "cap",
    sizeLabel: "4′ × 4′ · 3 closed sides",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  {
    type: "Bed Corner",
    diameter: 4,
    icon: "bedCorner",
    w: 4,
    h: 4,
    bedPiece: "corner",
    sizeLabel: "4′ × 4′ · corner",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  {
    type: "Bed Side",
    diameter: 4,
    icon: "bedSide",
    w: 4,
    h: 4,
    bedPiece: "side",
    sizeLabel: "4′ × 4′ · one side",
    fill: "rgba(146, 102, 54, 0.6)",
    ring: "#e8cf9f",
  },
  {
    type: "Bed Middle",
    diameter: 4,
    icon: "bedMiddle",
    w: 4,
    h: 4,
    bedPiece: "middle",
    sizeLabel: "4′ × 4′ · soil only",
    fill: "rgba(58, 35, 18, 0.9)",
    ring: "#b08954",
  },
  // A single standard brick (added 2026-11-29 at Jonathan's
  // request) — the same brick the Brick Ring is built from: 0.635 ft
  // long × 0.302 ft wide × 0.1875 ft tall. A loose piece for edging
  // and detail work; it keeps the normal half-foot placement snap
  // (it is not a bed module).
  {
    type: "Brick",
    diameter: 0.635,
    icon: "brick",
    w: 0.635,
    h: 0.302,
    sizeLabel: "7.6″ × 3.6″",
    fill: "rgba(154, 79, 56, 0.92)",
    ring: "#5f3423",
  },
];

// 3D model assignment: plant kinds render in the 3D view from a
// real GLB model — see Yard3D.tsx. Sources: Poly Haven
// photogrammetry scans (CC0), Grab3D (CC0), Vinish.dev (CC BY
// 4.0 — see CREDITS.md) and the OpenGameArt grape vine (CC0),
// each repacked to a single compressed GLB in public/models/.
// Roses share their class's model: the bush/climber classes use
// the Grab3D rose Jonathan picked from the rendered candidate
// sheet; groundcover roses keep the leipoldtia mat and tree
// roses the quiver tree. Flowering shrubs use the Grab3D
// hydrangea, the herb the Grab3D lavender (both his picks from
// the same sheet). TREES HAVE NO MODELS as of 2026-12-01: the
// fruit/shade/evergreen tree scans were removed wholesale on
// Jonathan's order ("stupid and chaotic" — do not patch, start
// again), and replacements wait on his approval of a rendered
// candidate sheet. Hardscape defs get no key: Yard3D builds
// those procedurally.
const MODEL_BY_ICON: Partial<Record<PlantIconName, string>> = {
  // NO tree models by icon (2026-12-01): on Jonathan's order the
  // current trees were removed wholesale — "stupid and chaotic",
  // the windswept island scans and the rest. Do not re-add the
  // old keys. Approved replacements live in MODEL_BY_TYPE below
  // (SKP apple + peach, approved from renders 2026-12-01); the
  // remaining tree slots stay EMPTY until he approves more.
  // NO STAND-INS (Jonathan, 2026-12-01, absolute): "I do not
  // want stand ins! If it can't be recognized it doesn't need
  // to go in this app." A model is mapped ONLY where the model
  // actually IS that plant (or its own species). Everything
  // else stays EMPTY in 3D. Removed on this order: the
  // anthurium foliage plant (was faking squash, cucumber,
  // melon, cabbage, broccoli — "can't see the melons at all, I
  // HATE this stupid looking foliage plant"), the celandine
  // (was faking peppers — "peppers look like fucking
  // flowers"), the leipoldtia mat (Drift roses), the quiver
  // tree (tree roses, Tree Form Gardenia) and the potted-plant
  // scan (Aloe). Do not re-add stand-in mappings.
  grapeVine: "oga-grape-vine",
  berryBush: "ph-othonna-single",
  shrub: "ph-shrub-04-crop",
  roseHybridTea: "grab3d-rose",
  roseFloribunda: "grab3d-rose",
  roseGrandiflora: "grab3d-rose",
  roseShrub: "grab3d-rose",
  roseClimber: "grab3d-rose",
  tomato: "vinish-tomato-plant",
  corn: "grab3d-corn-mature",
  sunflower: "vinish-sunflower",
  flower: "ph-celandine-crop",
  herb: "grab3d-lavender-bush",
  bloomShrub: "grab3d-hydrangea",
  grass: "ph-grass-medium-01",
  palm: "vinish-fan-palm",
  cactus: "grab3d-barrel-cactus",
  fern: "vinish-fern",
};
const MODEL_BY_TYPE: Record<string, string> = {
  Poinsettia: "grab3d-poinsettia",
  "Pink Muhly Grass": "ph-grass-medium-02-crop",
  // Orchard trees from SketchUp 3D Warehouse .skp files,
  // converted with OpenSKP and approved by Jonathan from my
  // renders on 2026-12-01: the Yoshi Productions apple (big red
  // apples, open canopy) serves every apple variety and the
  // generic Fruit Tree; Sunny's peach serves the Contender.
  // Cherry fill-in (Jonathan, 2026-12-02): the Cults3D cherry
  // by diateh (CULTS PU — Private Use), converted from its 3MF;
  // diorama disc removed, basic green/brown coloring applied
  // here (the 3MF's cherries are paint, not geometry). Kept as
  // a fill-in "for now" on his order despite the toy form, and
  // scaled smaller in Yard3D (0.7× spread tall).
  "Cherry, Tart — Montmorency": "cults-cherry",
  "Fruit Tree": "skp-apple",
  "Apple — Fuji": "skp-apple",
  "Apple — Gala": "skp-apple",
  "Apple — Liberty": "skp-apple",
  "Apple — Pink Lady": "skp-apple",
  "Apple — Wolf River": "skp-apple",
  "Peach — Contender": "skp-peach",
  // Sunny's pear, fixed by me and approved by Jonathan from the
  // clean render on 2026-12-01: ground planes and a rogue leaf
  // cluster deleted, leaf materials deepened to a real green.
  "Pear — Bartlett": "skp-pear",
  "Pear — Moonglow": "skp-pear",
  "Pear — Shinseiki": "skp-pear",
  // Sketchfab CC-BY models, downloaded with Jonathan's account
  // and approved by him from my renders on 2026-12-02: UESReseach
  // persimmon / mulberry / jujube trees (fruit confirmed visible
  // in renders), marcovolino's Savoy cabbage scan, ellievaskali's
  // chili pepper (long red chilies — the Cayenne only; the dish
  // it sat in was cut out on his order), FixIK's watermelon vine
  // (two striped melons), mj.artsi's pea vine (its terracotta pot
  // and roots were removed on his order; the trellis stick stays).
  "Fuyu Persimmon": "sf-persimmon",
  "Dwarf Red Mulberry": "sf-mulberry",
  Jujube: "sf-jujube",
  "Cayenne Pepper": "sf-pepper",
  Watermelon: "sf-watermelon",
  Cabbage: "sf-cabbage",
  Peas: "sf-pea",
  // The other fruit trees and the Podocarpus had scanned/
  // stylized tree models here until 2026-12-01, when Jonathan
  // ordered the trees removed and restarted (see MODEL_BY_ICON
  // note). Their slots stay empty until he approves replacements
  // from renders — the SKP cherry skeletonized under decimation
  // and the SKP plum shows no fruit, so both were rejected.
};
// Types whose icon carries a model for a DIFFERENT plant of
// that icon class — under the no-stand-ins rule these get no
// model at all: the hydrangea is only the Annabelle Hydrangea
// (not the azaleas, gardenias or the tea plant), the lavender
// is only the generic Herb (not parsley or fennel), and the
// grape vine is only grapes (not the hardy kiwi).
const NO_MODEL_TYPES = new Set([
  "Azalea — Jubilee",
  "Azalea — White",
  "Gardenia",
  "Tree Form Gardenia",
  "Tea Plant Camellia",
  "Parsley",
  "Fennel",
  "Hardy Kiwi",
]);
for (const def of PLANTS) {
  def.model = NO_MODEL_TYPES.has(def.type)
    ? undefined
    : MODEL_BY_TYPE[def.type] ?? MODEL_BY_ICON[def.icon];
}

// Drawer-tile variety labels (Jonathan, 2026-12-01): one word
// where possible — "Bartlett", "Fuyu" — so a tile says WHICH
// variety it is, not just which species or rose class. Roses
// whose full name is too long for a tile use the distinctive
// word (Charlene, Sandstorm, Ball Gown…).
const TILE_LABELS: Record<string, string> = {
  // Fruit trees: the variety.
  "Apple — Fuji": "Fuji",
  "Apple — Gala": "Gala",
  "Apple — Liberty": "Liberty",
  "Apple — Pink Lady": "Pink Lady",
  "Apple — Wolf River": "Wolf River",
  Apricot: "Apricot",
  "Cherry, Tart — Montmorency": "Montmorency",
  "Dwarf Red Mulberry": "Mulberry",
  "Fuyu Persimmon": "Fuyu",
  Jujube: "Jujube",
  "Peach — Contender": "Contender",
  "Pear — Bartlett": "Bartlett",
  "Pear — Moonglow": "Moonglow",
  "Pear — Shinseiki": "Shinseiki",
  "Plum — AU Rosa": "Rosa",
  Pawpaw: "Pawpaw",
  // Garden batch (2026-12-01): the crop name, one word where
  // the kind allows it (Bell / Cayenne / Cherry / Purple…).
  Watermelon: "Watermelon",
  Cantaloupe: "Cantaloupe",
  Zucchini: "Zucchini",
  "Bell Pepper": "Bell",
  "Cayenne Pepper": "Cayenne",
  "Jalapeño": "Jalapeño",
  Carrot: "Carrots",
  Onion: "Onions",
  "Green Onion": "Green Onions",
  Cabbage: "Cabbage",
  Cauliflower: "Cauliflower",
  "Red Cabbage": "Red Cabbage",
  Parsley: "Parsley",
  Fennel: "Fennel",
  Okra: "Okra",
  "Tea Plant Camellia": "Tea Plant",
  "Hardy Kiwi": "Kiwi",
  Broccoli: "Broccoli",
  Peas: "Peas",
  "Green Beans": "Green Beans",
  "Cherry Tomato": "Cherry",
  "Purple Tomato": "Purple",
  "Yellow Tomato": "Yellow",
  // Roses: the name, shortened only where it cannot fit.
  "Rose Bush": "Rose Bush",
  "Classic Woman": "Classic Woman",
  "French Lace": "French Lace",
  "Earth Angel": "Earth Angel",
  Bolero: "Bolero",
  "Top Cream": "Top Cream",
  "White O'Hara": "White O'Hara",
  Eden: "Eden",
  "Francis Meilland": "Meilland",
  "Princesse Charlene de Monaco": "Charlene",
  "Sweet Mademoiselle": "Mademoiselle",
  "Sunbelt Savannah": "Savannah",
  Pomponella: "Pomponella",
  "Dee-Lish": "Dee-Lish",
  "Parfuma Bliss": "Parfuma Bliss",
  "Iceberg Duo": "Iceberg Duo",
  "Rose Quartz Duo": "Rose Quartz",
  "Peach Sunblaze": "Peach Sunblaze",
  "Koko Loko": "Koko Loko",
  "Connie's Sandstorm": "Sandstorm",
  "Julia's Rose": "Julia's Rose",
  "Romantica Ball Gown": "Ball Gown",
  Mutabilis: "Mutabilis",
  "Sweet Drift": "Sweet Drift",
  "Popcorn Drift": "Popcorn Drift",
  "Martha Stewart": "Martha Stewart",
  "Héloïse-Grace": "Héloïse-Grace",
  "Fashion Forward": "Fashion Forward",
  "Sitting Pretty": "Sitting Pretty",
  "Summer Romance": "Summer Romance",
  "True Serenity": "True Serenity",
  Poseidon: "Poseidon",
  Neptune: "Neptune",
  "Sterling Silver": "Sterling Silver",
  "Rainy Blue": "Rainy Blue",
  Michelangelo: "Michelangelo",
  "Wilhelmina-Grace": "Wilhelmina",
  Westerland: "Westerland",
  "Cherry Parfait": "Cherry Parfait",
  "Rock & Roll": "Rock & Roll",
  "Grateful Dead": "Grateful Dead",
  "Carefree Beauty": "Carefree Beauty",
  "Friendly Purple": "Friendly Purple",
};
for (const def of PLANTS) {
  def.label = TILE_LABELS[def.type];
}

export function plantByType(type: string): PlantDef {
  return PLANTS.find((p) => p.type === type) ?? PLANTS[3]!;
}

// Drawer categories (added 2026-11-28 at Jonathan's request): with 97
// components the flat drawer list got too long to scroll, so the
// drawer groups every component under one collapsible category
// heading. Every PLANTS type appears in exactly one category, and
// the order here is the drawer's display order.
export interface PlantCategory {
  name: string;
  defs: PlantDef[];
}

const CATEGORY_TYPES: { name: string; types: string[] }[] = [
  {
    name: "Roses",
    types: [
      "Rose Bush",
      "Classic Woman",
      "French Lace",
      "Earth Angel",
      "Bolero",
      "Top Cream",
      "White O'Hara",
      "Eden",
      "Francis Meilland",
      "Princesse Charlene de Monaco",
      "Sweet Mademoiselle",
      "Sunbelt Savannah",
      "Pomponella",
      "Dee-Lish",
      "Parfuma Bliss",
      "Iceberg Duo",
      "Rose Quartz Duo",
      "Peach Sunblaze",
      "Koko Loko",
      "Connie's Sandstorm",
      "Julia's Rose",
      "Romantica Ball Gown",
      "Mutabilis",
      "Sweet Drift",
      "Popcorn Drift",
      "Martha Stewart",
      "Héloïse-Grace",
      "Fashion Forward",
      "Sitting Pretty",
      "Summer Romance",
      "True Serenity",
      "Poseidon",
      "Neptune",
      "Sterling Silver",
      "Rainy Blue",
      "Michelangelo",
      "Wilhelmina-Grace",
      "Westerland",
      "Cherry Parfait",
      "Rock & Roll",
      "Grateful Dead",
      "Carefree Beauty",
      "Friendly Purple",
    ],
  },
  {
    name: "Fruit Trees",
    types: [
      "Fruit Tree",
      "Apple — Fuji",
      "Apple — Gala",
      "Apple — Liberty",
      "Apple — Pink Lady",
      "Apple — Wolf River",
      "Apricot",
      "Cherry, Tart — Montmorency",
      "Dwarf Red Mulberry",
      "Fuyu Persimmon",
      "Jujube",
      "Peach — Contender",
      "Pear — Bartlett",
      "Pear — Moonglow",
      "Pear — Shinseiki",
      "Plum — AU Rosa",
      "Pawpaw",
    ],
  },
  {
    name: "Berries & Grapes",
    types: [
      "Berry Bush",
      "Blackberry",
      "Blueberry",
      "Raspberry",
      "Grape Vine",
      "Grape — Moon Drop",
      "Hardy Kiwi",
    ],
  },
  {
    name: "Garden",
    types: [
      "Squash",
      "Tomato",
      "Cucumber",
      "Pepper",
      "Corn",
      "Watermelon",
      "Cantaloupe",
      "Zucchini",
      "Bell Pepper",
      "Cayenne Pepper",
      "Jalapeño",
      "Carrot",
      "Onion",
      "Green Onion",
      "Cabbage",
      "Cauliflower",
      "Red Cabbage",
      "Okra",
      "Tea Plant Camellia",
      "Broccoli",
      "Peas",
      "Green Beans",
      "Cherry Tomato",
      "Purple Tomato",
      "Yellow Tomato",
    ],
  },
  {
    name: "Herbs",
    types: ["Herb", "Parsley", "Fennel"],
  },
  {
    name: "Shrubs",
    types: [
      "Shrub",
      "Annabelle Hydrangea",
      "Azalea — Jubilee",
      "Azalea — White",
      "Gardenia",
      "Tree Form Gardenia",
      "Cinnamon Girl",
      "Japanese Yew",
      "Podocarpus — Roman Candle",
      "Pringle Dwarf Yew",
      "Croton",
    ],
  },
  {
    name: "Trees",
    types: ["Shade Tree", "Majesty Palm"],
  },
  {
    name: "Flowers & Grasses",
    types: ["Flower", "Sunflower", "Pampas Grass", "Pink Muhly Grass", "Fern"],
  },
  {
    name: "Pots",
    types: ["Potted Cacti", "Aloe", "Poinsettia"],
  },
  {
    name: "Hardscape",
    types: ["2x6 Board", "Paver", "U Shape", "Arch Trellis", "Brick Ring", "Light Pole", "Raised Bed", "Bed Box", "Bed Cap", "Bed Corner", "Bed Side", "Bed Middle", "Brick"],
  },
];

export const PLANT_CATEGORIES: PlantCategory[] = CATEGORY_TYPES.map(
  ({ name, types }) => ({
    name,
    defs: types
      .map((t) => PLANTS.find((p) => p.type === t))
      .filter((d): d is PlantDef => d != null),
  }),
);

// Roses sub-grouping for the drawer (Jonathan, 2026-11-28): inside the
// Roses category the 43 roses are nested Roses > type > color, types
// alphabetical, colors in the plan cards' family order below, and the
// roses inside each color sorted by name. Derived from the defs'
// roseType / colorGroup metadata, so a rose added to PLANTS with that
// metadata lands in the grouping automatically.
export const ROSE_TYPE_ORDER = [
  "Climber",
  "Floribunda",
  "Grandiflora",
  "Groundcover",
  "Hybrid Tea",
  "Shrub",
  "Tree",
];

export const ROSE_COLOR_ORDER = [
  "White & Cream",
  "Pink",
  "Red & Deep Pink",
  "Apricot & Peach",
  "Yellow",
  "Lavender & Purple",
  "Mauve & Café",
  "Bicolor & Multicolor",
];

export interface RoseColorGroup {
  color: string;
  defs: PlantDef[];
}

export interface RoseTypeGroup {
  type: string;
  colors: RoseColorGroup[];
}

export const ROSE_GROUPS: RoseTypeGroup[] = (() => {
  const roses = PLANTS.filter((p) => p.roseType != null);
  const byName = (a: PlantDef, b: PlantDef) => a.type.localeCompare(b.type);
  return ROSE_TYPE_ORDER.map((type) => {
    const ofType = roses.filter((p) => p.roseType === type);
    const colors = ROSE_COLOR_ORDER.map((color) => ({
      color,
      defs: ofType.filter((p) => p.colorGroup === color).sort(byName),
    })).filter((c) => c.defs.length > 0);
    return { type, colors };
  }).filter((t) => t.colors.length > 0);
})();

export type RoseIconName =
  | "roseHybridTea"
  | "roseFloribunda"
  | "roseClimber"
  | "roseShrub"
  | "roseGroundcover"
  | "roseTree"
  | "roseGrandiflora";

// Minimal stroke glyphs in a 24x24 box. `currentColor` is the stroke color;
// a few dots use a filled currentColor circle for fruit/berries. The rose
// icons are NOT here — they are drawn by ROSE_GLYPHS below, parameterized
// by each rose's own bloom colors.
const GLYPHS: Record<
  Exclude<PlantIconName, RoseIconName | FruitIconName>,
  ReactNode
> = {
  shadeTree: (
    <>
      <path d="M12 21 V12" />
      <path d="M12 15 L9 11" />
      <path d="M12 14 L15 10" />
      <circle cx="12" cy="7" r="4" />
      <circle cx="7.5" cy="9.5" r="2.8" />
      <circle cx="16.5" cy="9.5" r="2.8" />
    </>
  ),
  fruitTree: (
    <>
      <path d="M12 21 V13" />
      <path d="M12 16 L9.5 13" />
      <circle cx="12" cy="8.5" r="5" />
      <circle cx="10" cy="7" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14" cy="9.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="11.8" cy="11" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  berryBush: (
    <>
      <circle cx="8" cy="15" r="3.4" />
      <circle cx="12" cy="13" r="4" />
      <circle cx="16" cy="15" r="3.4" />
      <circle cx="9.5" cy="13.5" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="11.5" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="15" cy="15.5" r="0.85" fill="currentColor" stroke="none" />
      <path d="M3 21 H21" />
    </>
  ),
  shrub: (
    <>
      <path d="M5 20 C4 13 7 9.5 12 9.5 C17 9.5 20 13 19 20 Z" />
      <path d="M9 16 C9.5 13.5 11 12.5 12.5 12.5" />
      <path d="M3 21 H21" />
    </>
  ),
  squash: (
    <>
      <path d="M3 19 C6 15 9 20 12 16.5 C15 13.5 18 18 21 15.5" />
      <path d="M7 15.5 C6 13 7.5 11.5 9.5 12 C10 14 8.8 15.5 7 15.5 Z" />
      <path d="M16 13 C15.4 10.8 16.8 9.4 18.6 9.8 C19 12 17.7 13.2 16 13 Z" />
      <circle cx="11" cy="18" r="2.1" />
    </>
  ),
  tomato: (
    <>
      <path d="M12 21 V10" />
      <path d="M12 15 C9.5 15 8 13.8 7.6 12.4 C9.4 12.3 11.3 13.2 12 15 Z" />
      <path d="M12 13 C14 13 15.2 11.9 15.5 10.6 C13.9 10.5 12.4 11.4 12 13 Z" />
      <circle cx="12" cy="17.5" r="0.1" fill="currentColor" />
      <circle cx="15.8" cy="16" r="2.6" />
      <path d="M14 13.8 L17.6 13.8" />
    </>
  ),
  cucumber: (
    <>
      <path d="M9 21 C7.5 16.5 10.5 13.5 8.8 8.5 C8 6 9 4 10.5 3" />
      <path d="M9.2 14 C6.8 14 5.4 12.8 5 11.2 C6.9 11.2 8.7 12.2 9.2 14 Z" />
      <ellipse cx="15.5" cy="14.5" rx="2" ry="4.2" transform="rotate(18 15.5 14.5)" />
    </>
  ),
  pepper: (
    <>
      <path d="M12 8.5 C11 6.5 11.5 4.5 13 3.5" />
      <path d="M8.8 9.5 H15.2" />
      <path d="M9.2 9.5 C8.2 13 8.8 17.5 12 20 C15.2 17.5 15.8 13 14.8 9.5 Z" />
      <path d="M12 11 V17.5" />
    </>
  ),
  melon: (
    <>
      <circle cx="12" cy="13" r="7.5" />
      <path d="M12 5.5 C9.5 9 9.5 17 12 20.5" />
      <path d="M12 5.5 C14.5 9 14.5 17 12 20.5" />
      <path d="M12 5.5 C12.2 4 13 3.2 14.2 2.8" />
    </>
  ),
  carrot: (
    <>
      <path d="M10 8.5 H14 L12.6 20.3 C12.4 21.2 11.6 21.2 11.4 20.3 Z" />
      <path d="M12 8.5 C11.8 6 10.6 4.2 8.6 3.6" />
      <path d="M12 8.5 C12.2 5.8 13.4 4 15.4 3.2" />
      <path d="M12 8.5 V3.4" />
      <path d="M10.8 13 H13.4" />
      <path d="M11.2 16.5 H13" />
    </>
  ),
  onion: (
    <>
      <path d="M12 8.5 C15.3 10.3 16.8 12.7 16.8 15.4 C16.8 18.7 14.7 20.8 12 20.8 C9.3 20.8 7.2 18.7 7.2 15.4 C7.2 12.7 8.7 10.3 12 8.5 Z" />
      <path d="M12 8.5 C11.2 6.2 11.4 4.2 12.6 3" />
      <path d="M12 11.5 C10.9 13.4 10.4 15.2 10.4 17.6" />
      <path d="M12 11.5 C13.1 13.4 13.6 15.2 13.6 17.6" />
    </>
  ),
  cabbage: (
    <>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 6.4 C10.4 8.6 10.4 11.2 12 13.4 C13.6 11.2 13.6 8.6 12 6.4 Z" />
      <path d="M5.6 11.2 C8.2 9.8 10.2 10.6 12 12.4 C13.8 10.6 15.8 9.8 18.4 11.2" />
      <path d="M6.6 16 C9.2 14.8 11 15.4 12 17 C13 15.4 14.8 14.8 17.4 16" />
    </>
  ),
  broccoli: (
    <>
      <path d="M10.8 21 L11.5 13.8 H12.5 L13.2 21" />
      <circle cx="8.6" cy="10.6" r="2.6" />
      <circle cx="12" cy="8.6" r="2.9" />
      <circle cx="15.4" cy="10.6" r="2.6" />
      <circle cx="10.3" cy="11.9" r="2.3" />
      <circle cx="13.7" cy="11.9" r="2.3" />
    </>
  ),
  pod: (
    <>
      <path d="M7.2 3.6 C6.2 9.2 8.7 16.6 16.1 20.1 C17.1 20.6 18.1 19.7 17.6 18.7 C14.6 12.1 11.1 6.6 8.7 3.3 C8.2 2.7 7.4 2.9 7.2 3.6 Z" />
      <circle cx="10.4" cy="9.6" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="12.7" cy="13.1" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.7" cy="16.3" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  sunflower: (
    <>
      <path d="M12 21 V13" />
      <path d="M12 17 C9.6 17 8.2 15.8 7.8 14.2 C9.7 14.2 11.5 15.2 12 17 Z" />
      <circle cx="12" cy="8.5" r="2.1" />
      <path d="M12 3.4 V5" />
      <path d="M12 12 V13.6" />
      <path d="M6.9 8.5 H8.4" />
      <path d="M15.6 8.5 H17.1" />
      <path d="M8.4 4.9 L9.5 6" />
      <path d="M14.5 11 L15.6 12.1" />
      <path d="M15.6 4.9 L14.5 6" />
      <path d="M9.5 11 L8.4 12.1" />
    </>
  ),
  corn: (
    <>
      <path d="M12 21 V3.5" />
      <path d="M12 6 C10 5 8.8 3.8 8.4 2.4 C10.2 2.6 11.6 3.8 12 6 Z" />
      <path d="M12 6 C14 5 15.2 3.8 15.6 2.4 C13.8 2.6 12.4 3.8 12 6 Z" />
      <ellipse cx="8.6" cy="13" rx="1.7" ry="3.2" transform="rotate(-22 8.6 13)" />
      <ellipse cx="15.4" cy="11" rx="1.7" ry="3.2" transform="rotate(22 15.4 11)" />
    </>
  ),
  flower: (
    <>
      <path d="M12 21 V13" />
      <path d="M12 17 C9.8 17 8.5 15.9 8.1 14.4 C9.8 14.4 11.5 15.3 12 17 Z" />
      <circle cx="12" cy="5.9" r="1.9" />
      <circle cx="15" cy="8.3" r="1.9" />
      <circle cx="13.9" cy="11.6" r="1.9" />
      <circle cx="10.1" cy="11.6" r="1.9" />
      <circle cx="9" cy="8.3" r="1.9" />
      <circle cx="12" cy="8.8" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  herb: (
    <>
      <path d="M12 21 V5.5" />
      <path d="M12 9 C9.8 9 8.4 7.9 8 6.2 C9.8 6.2 11.5 7.2 12 9 Z" />
      <path d="M12 9 C14.2 9 15.6 7.9 16 6.2 C14.2 6.2 12.5 7.2 12 9 Z" />
      <path d="M12 13.5 C9.8 13.5 8.4 12.4 8 10.7 C9.8 10.7 11.5 11.7 12 13.5 Z" />
      <path d="M12 13.5 C14.2 13.5 15.6 12.4 16 10.7 C14.2 10.7 12.5 11.7 12 13.5 Z" />
      <path d="M12 18 C10 18 8.8 17 8.4 15.6 C10 15.6 11.6 16.4 12 18 Z" />
      <path d="M12 18 C14 18 15.2 17 15.6 15.6 C14 15.6 12.4 16.4 12 18 Z" />
    </>
  ),
  grapeVine: (
    <>
      <path d="M4.5 21 V4.5" />
      <path d="M2.5 6.5 H21.5" />
      <path d="M4.5 6.5 C8 9 11 4.8 14.5 6.8" />
      <path d="M16.5 6.5 V9" />
      <circle cx="16.5" cy="10.8" r="1.7" />
      <circle cx="14.9" cy="13" r="1.7" />
      <circle cx="18.1" cy="13" r="1.7" />
      <circle cx="16.5" cy="15.2" r="1.7" />
    </>
  ),
  // Flowering shrub: the shrub dome carrying a few round blooms
  // (hydrangea, azalea, gardenia in the Shokudex set).
  bloomShrub: (
    <>
      <path d="M5 20 C4 13 7 9.5 12 9.5 C17 9.5 20 13 19 20 Z" />
      <circle cx="9" cy="13.5" r="1.6" />
      <circle cx="14.6" cy="12.6" r="1.9" />
      <circle cx="13" cy="16.6" r="1.5" />
      <path d="M3 21 H21" />
    </>
  ),
  // Ornamental grass: a fan of arching blades (pampas, muhly).
  grass: (
    <>
      <path d="M12 21 C11.4 15 11.4 9 12 3.8" />
      <path d="M9.6 21 C8.6 15.5 6.6 10.8 3.8 7.8" />
      <path d="M14.4 21 C15.4 15.5 17.4 10.8 20.2 7.8" />
      <path d="M6.9 21 C6.6 17 5.6 13.4 3.9 10.8" />
      <path d="M17.1 21 C17.4 17 18.4 13.4 20.1 10.8" />
    </>
  ),
  // Evergreen conifer: two stacked tiers on a short trunk (yews,
  // podocarpus, distylium in the Shokudex set).
  evergreen: (
    <>
      <path d="M12 2.8 L17 9.5 H7 Z" />
      <path d="M12 7.2 L18.5 15 H5.5 Z" />
      <path d="M12 15 V21" />
      <path d="M9.5 21 H14.5" />
    </>
  ),
  // Palm: a curving trunk topped with fanning fronds and two nuts.
  palm: (
    <>
      <path d="M10.8 21 C11.4 16 12 11.5 12.6 8" />
      <path d="M12.6 8 C9.8 5.2 6.2 4.6 3.4 6.2" />
      <path d="M12.6 8 C11.8 4.6 13 2.6 15.2 1.8" />
      <path d="M12.6 8 C15.6 5.4 18.9 5.2 21.2 6.8" />
      <path d="M12.6 8 C10.4 6.4 7.8 6.2 5.8 7.4" />
      <circle cx="11.6" cy="9.2" r="1" />
      <circle cx="13.8" cy="9.4" r="1" />
    </>
  ),
  // Potted cacti: a ribbed column with one arm, sitting in a pot.
  cactus: (
    <>
      <path d="M10.2 16.5 V7.8 C10.2 6.4 11 5.5 12 5.5 C13 5.5 13.8 6.4 13.8 7.8 V16.5" />
      <path d="M10.2 11.5 H8.4 C7.5 11.5 6.9 10.9 6.9 10 V8.2" />
      <path d="M13.8 13.5 H15.6 C16.5 13.5 17.1 12.9 17.1 12 V10.2" />
      <path d="M8.2 16.5 H15.8 L15 21 H9 Z" />
    </>
  ),
  // Aloe: a rosette of pointed leaves rising from a pot.
  aloe: (
    <>
      <path d="M12 17 C11.2 13.5 11.2 9.5 12 5.8 C12.8 9.5 12.8 13.5 12 17 Z" />
      <path d="M10.8 17 C9 13.8 7 11.6 4.6 10.2 C7.8 10.4 9.9 12.8 10.8 17 Z" />
      <path d="M13.2 17 C15 13.8 17 11.6 19.4 10.2 C16.2 10.4 14.1 12.8 13.2 17 Z" />
      <path d="M8.4 17 H15.6 L14.8 21 H9.2 Z" />
    </>
  ),
  // Fern: arching fronds over a low crown.
  fern: (
    <>
      <path d="M12 21 V9" />
      <path d="M12 14 C9.2 13.4 7 11.6 5.9 8.6" />
      <path d="M12 14 C14.8 13.4 17 11.6 18.1 8.6" />
      <path d="M12 11 C9.9 10.1 8.3 8.4 7.5 5.8" />
      <path d="M12 11 C14.1 10.1 15.7 8.4 16.5 5.8" />
      <path d="M7 21 H17" />
    </>
  ),
  // A 2x6 standing ON EDGE, drawn as a long, low, narrow wall strip in
  // slight perspective: the wide face runs the length, the thin top edge
  // (the 1.5" thickness) sits above it, end grain at the left end.
  board: (
    <>
      <path d="M3 10.5 H21 V15.5 H3 Z" />
      <path d="M5 8.5 H23 L21 10.5 H3 Z" />
      <path d="M5 8.5 V13.5 L3 15.5" />
      <path d="M8.5 13 C12 12.6 16 13.2 19.5 12.8" opacity={0.6} />
    </>
  ),
  // Oldcastle-style planter wall block from above: a square block with the
  // interlocking notch cut into one side and the matching tongue on the
  // other, as in Jonathan's photo.
  paver: (
    <>
      <path d="M5 4.5 H19 V10 H16.2 V14 H19 V19.5 H5 V14 H7.8 V10 H5 Z" />
      <path d="M5 4.5 H19" strokeDasharray="0" />
      <path d="M8.5 7.5 H15.5" opacity={0.55} />
    </>
  ),
  // U-shaped bed section from above: three thin board strips (back + two
  // sides, open at the bottom) with square paver blocks at the two back
  // corners and at the open front end of each side board.
  uShape: (
    <>
      <path d="M4.5 3.5 H19.5 V6 H4.5 Z" />
      <path d="M4.5 3.5 H7 V20.5 H4.5 Z" />
      <path d="M17 3.5 H19.5 V20.5 H17 Z" />
      <rect x="3.4" y="2.6" width="4.8" height="4.8" />
      <rect x="15.8" y="2.6" width="4.8" height="4.8" />
      <rect x="3.4" y="16.6" width="4.8" height="4.8" />
      <rect x="15.8" y="16.6" width="4.8" height="4.8" />
    </>
  ),
  // Garden arch trellis, front elevation: two uprights curving over
  // the top, a side rail on each upright, and a planter block at
  // each foot.
  archTrellis: (
    <>
      <path d="M5 17.5 V10 C5 5.8 8.2 3.8 12 3.8 C15.8 3.8 19 5.8 19 10 V17.5" />
      <path d="M5 13 H7.4" />
      <path d="M16.6 13 H19" />
      <rect x="3.2" y="17.5" width="3.8" height="3.8" />
      <rect x="17" y="17.5" width="3.8" height="3.8" />
    </>
  ),
  // Brick ring from above: two concentric circles (the ring wall)
  // with radial mortar joints.
  brickRing: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <circle cx="12" cy="12" r="5.8" />
      <path d="M12 3.8 V6.2" />
      <path d="M12 17.8 V20.2" />
      <path d="M3.8 12 H6.2" />
      <path d="M17.8 12 H20.2" />
      <path d="M16.1 7.9 L17.8 6.2" />
      <path d="M7.9 16.1 L6.2 17.8" />
      <path d="M16.1 16.1 L17.8 17.8" />
      <path d="M7.9 7.9 L6.2 6.2" />
    </>
  ),
  // String-light pole, front elevation: a slim pole on a small base,
  // a hook curving over at the top, and one warm lamp dot hanging
  // under the hook's tip.
  lightPole: (
    <>
      <path d="M11 21 V4.5" />
      <path d="M11 4.5 C11 2.9 12.1 2 13.5 2.2 C14.9 2.4 15.6 3.5 15.1 4.9" />
      <path d="M15.1 4.9 V6.4" />
      <circle cx="15.1" cy="7.6" r="1.15" fill="#ffb45c" stroke="none" />
      <path d="M7.5 21 H14.5" />
    </>
  ),
  // The Raised Bed from above: a board frame (outer rect) around the
  // soil (inner rect), with a square post block at each corner.
  bed: (
    <>
      <rect x="4.5" y="4.5" width="15" height="15" />
      <rect x="7.5" y="7.5" width="9" height="9" />
      <rect x="3.2" y="3.2" width="3.6" height="3.6" />
      <rect x="17.2" y="3.2" width="3.6" height="3.6" />
      <rect x="3.2" y="17.2" width="3.6" height="3.6" />
      <rect x="17.2" y="17.2" width="3.6" height="3.6" />
    </>
  ),
  // Modular bed tiles from above, in the uShape glyph's language:
  // thick strips where the boards run, square blocks at the paver
  // corners. Box: boards on all four edges, pavers at all corners.
  bedBox: (
    <>
      <path d="M4.5 3.5 H19.5 V6 H4.5 Z" />
      <path d="M4.5 18 H19.5 V20.5 H4.5 Z" />
      <path d="M4.5 3.5 H7 V20.5 H4.5 Z" />
      <path d="M17 3.5 H19.5 V20.5 H17 Z" />
      <rect x="3.4" y="2.6" width="4.8" height="4.8" />
      <rect x="15.8" y="2.6" width="4.8" height="4.8" />
      <rect x="3.4" y="16.6" width="4.8" height="4.8" />
      <rect x="15.8" y="16.6" width="4.8" height="4.8" />
    </>
  ),
  // Cap: boards on three edges (open at the bottom), pavers at all
  // four corners — the U Shape's arrangement, as a bed module.
  bedCap: (
    <>
      <path d="M4.5 3.5 H19.5 V6 H4.5 Z" />
      <path d="M4.5 3.5 H7 V20.5 H4.5 Z" />
      <path d="M17 3.5 H19.5 V20.5 H17 Z" />
      <rect x="3.4" y="2.6" width="4.8" height="4.8" />
      <rect x="15.8" y="2.6" width="4.8" height="4.8" />
      <rect x="3.4" y="16.6" width="4.8" height="4.8" />
      <rect x="15.8" y="16.6" width="4.8" height="4.8" />
    </>
  ),
  // Corner: an L — boards along the top and right edges, pavers at
  // the shared corner and at the two board ends.
  bedCorner: (
    <>
      <path d="M4.5 3.5 H19.5 V6 H4.5 Z" />
      <path d="M17 3.5 H19.5 V20.5 H17 Z" />
      <rect x="15.8" y="2.6" width="4.8" height="4.8" />
      <rect x="3.4" y="2.6" width="4.8" height="4.8" />
      <rect x="15.8" y="16.6" width="4.8" height="4.8" />
    </>
  ),
  // Side: one board along the top edge, a paver at each of its ends.
  bedSide: (
    <>
      <path d="M4.5 3.5 H19.5 V6 H4.5 Z" />
      <rect x="3.4" y="2.6" width="4.8" height="4.8" />
      <rect x="15.8" y="2.6" width="4.8" height="4.8" />
    </>
  ),
  // Middle: bare garden soil — a plain filled square.
  bedMiddle: (
    <rect x="5" y="5" width="14" height="14" fill="currentColor" stroke="none" />
  ),
  // A single brick: one small rectangle at brick proportions.
  brick: <rect x="4.5" y="8.5" width="15" height="7" />,
};

// --- rose glyphs -----------------------------------------------------------
// A rose drawn as a real plant — leafy foliage, visible canes, and
// spiral-petal rose heads filled with the variety's OWN bloom color
// from the plan cards. One composition per rose class. Each head is
// outlined in a darker shade of its bloom, so white and cream roses
// still read against the gray drawer tile; bicolor roses mix their
// second color into every third head.

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * f)))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(n >> 16)}${ch((n >> 8) & 0xff)}${ch(n & 0xff)}`;
}

const LEAF_FILL = "#55833c";
const LEAF_LIGHT = "#6da34c";
const LEAF_DEEP = "#40662c";
const LEAF_LINE = "#33541f";
const CANE = "#5d6b35";
const WOOD_C = "#6b4a2f";
const FRAME_C = "#7a6248";

/** One spiral-petal rose head: filled bloom disc, petal ring, dark heart. */
function roseHead(
  cx: number,
  cy: number,
  r: number,
  color: string,
  key: string,
): ReactNode {
  const dark = shade(color, 0.68);
  return (
    <g key={key}>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={color}
        stroke={dark}
        strokeWidth={0.8}
      />
      <circle
        cx={cx - r * 0.1}
        cy={cy - r * 0.08}
        r={r * 0.55}
        fill="none"
        stroke={dark}
        strokeWidth={0.6}
      />
      <circle cx={cx} cy={cy} r={r * 0.2} fill={dark} stroke="none" />
    </g>
  );
}

/** One pointed leaf drawn along +x from (cx, cy), rotated into place. */
function leaf(
  cx: number,
  cy: number,
  len: number,
  angle: number,
  key: string,
  light = false,
): ReactNode {
  const w = len * 0.44;
  return (
    <path
      key={key}
      d={`M 0 0 Q ${len * 0.35} ${-w} ${len} 0 Q ${len * 0.35} ${w} 0 0 Z`}
      transform={`translate(${cx} ${cy}) rotate(${angle})`}
      fill={light ? LEAF_LIGHT : LEAF_FILL}
      stroke={LEAF_LINE}
      strokeWidth={0.45}
    />
  );
}

/** Rose heads at [x, y, r] spots; every third head takes bloom2. */
function heads(
  spots: ReadonlyArray<readonly [number, number, number]>,
  bloom: string,
  bloom2: string | undefined,
  prefix: string,
): ReactNode[] {
  return spots.map(([x, y, r], i) =>
    roseHead(x, y, r, bloom2 && i % 3 === 2 ? bloom2 : bloom, `${prefix}${i}`),
  );
}

const GROUND = (
  <path d="M3.5 21.3 H20.5" stroke={LEAF_LINE} strokeWidth={0.9} />
);

type RoseGlyphFn = (
  bloom: string,
  bloom2: string | undefined,
) => ReactNode;

const ROSE_GLYPHS: Record<RoseIconName, RoseGlyphFn> = {
  // Hybrid Tea: upright canes, a few LARGE single blossoms on long stems.
  roseHybridTea: (bloom, bloom2) => (
    <>
      {GROUND}
      <path d="M12 21 C10.8 17.5 8.6 13.8 6.8 10.6" stroke={CANE} strokeWidth={1.05} fill="none" />
      <path d="M12 21 C12 17 12 12.5 12 8.6" stroke={CANE} strokeWidth={1.05} fill="none" />
      <path d="M12 21 C13.2 17.5 15.4 13.8 17.2 10.6" stroke={CANE} strokeWidth={1.05} fill="none" />
      {leaf(10.2, 16.8, 3.6, 155, "a")}
      {leaf(13.8, 16.8, 3.6, 25, "b", true)}
      {leaf(11, 13.4, 3.2, 168, "c", true)}
      {leaf(13, 13.4, 3.2, 12, "d")}
      {heads(
        [
          [6.8, 7.8, 2.6],
          [12, 5.6, 2.8],
          [17.2, 7.8, 2.6],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Floribunda: a rounded bush carrying CLUSTERS of smaller blossoms.
  roseFloribunda: (bloom, bloom2) => (
    <>
      {GROUND}
      <path
        d="M5 20.8 C4.4 13.8 7.6 9.8 12 9.8 C16.4 9.8 19.6 13.8 19 20.8 Z"
        fill={LEAF_DEEP}
        stroke={LEAF_LINE}
        strokeWidth={0.6}
      />
      {leaf(6.2, 16.5, 3.6, -140, "a")}
      {leaf(17.8, 16.5, 3.6, -40, "b", true)}
      {leaf(8, 12.8, 3.4, -105, "c", true)}
      {leaf(16, 12.8, 3.4, -75, "d")}
      {leaf(12, 11.2, 3.2, -90, "e")}
      {heads(
        [
          [7.3, 12.6, 1.15],
          [9.3, 11.4, 1.15],
          [8.2, 14.2, 1.15],
          [12.2, 10.8, 1.15],
          [14, 12, 1.15],
          [11.2, 13.2, 1.15],
          [16.8, 12.8, 1.15],
          [15.2, 14.4, 1.15],
          [17.8, 14.6, 1.15],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Grandiflora: tall upright canes with clustered large blossoms.
  roseGrandiflora: (bloom, bloom2) => (
    <>
      {GROUND}
      <path d="M12 21 C11 16 9.5 11 8.6 8.6" stroke={CANE} strokeWidth={1.05} fill="none" />
      <path d="M12 21 C12 15.5 12 9.5 12 7" stroke={CANE} strokeWidth={1.05} fill="none" />
      <path d="M12 21 C13 16 14.5 11 15.4 8.6" stroke={CANE} strokeWidth={1.05} fill="none" />
      {leaf(10.3, 15.5, 3.4, 155, "a")}
      {leaf(13.7, 15.5, 3.4, 25, "b", true)}
      {leaf(11, 12.4, 3, 168, "c", true)}
      {leaf(13, 12.4, 3, 12, "d")}
      {heads(
        [
          [8.6, 6.2, 2.1],
          [6.4, 7.8, 1.3],
          [12, 4.4, 2.3],
          [14.4, 5.8, 1.35],
          [15.4, 6.2, 2.1],
          [17.6, 7.8, 1.3],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Climber: arching canes over a fan/arch support, blossoms along them.
  roseClimber: (bloom, bloom2) => (
    <>
      {GROUND}
      <path
        d="M5 21 V11.5 C5 6.6 8.1 4 12 4 C15.9 4 19 6.6 19 11.5 V21"
        stroke={FRAME_C}
        strokeWidth={1.15}
        fill="none"
      />
      <path d="M5 14.5 H19" stroke={FRAME_C} strokeWidth={0.8} />
      <path
        d="M6.3 21 C6.3 12.5 8.6 6.4 12 6.1 C15.4 6.4 17.7 12.5 17.7 21"
        stroke={CANE}
        strokeWidth={0.95}
        fill="none"
      />
      {leaf(6.6, 12.5, 3, -120, "a")}
      {leaf(9, 7.4, 3, -55, "b", true)}
      {leaf(15, 7.4, 3, -125, "c")}
      {leaf(17.4, 12.5, 3, -60, "d", true)}
      {heads(
        [
          [6.2, 16, 1.45],
          [7.6, 9.8, 1.45],
          [12, 6.2, 1.55],
          [16.4, 9.8, 1.45],
          [17.8, 16, 1.45],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Shrub: a big mounding bush with many blossoms.
  roseShrub: (bloom, bloom2) => (
    <>
      {GROUND}
      <path
        d="M3.5 20.8 C3 12.5 6.8 7.8 12 7.8 C17.2 7.8 21 12.5 20.5 20.8 Z"
        fill={LEAF_DEEP}
        stroke={LEAF_LINE}
        strokeWidth={0.6}
      />
      {leaf(5.8, 14.5, 3.8, -140, "a")}
      {leaf(18.2, 14.5, 3.8, -40, "b", true)}
      {leaf(8.4, 11, 3.4, -105, "c", true)}
      {leaf(15.6, 11, 3.4, -75, "d")}
      {leaf(12, 9.8, 3.2, -90, "e")}
      {heads(
        [
          [6.8, 12.6, 1.35],
          [10.2, 10.4, 1.35],
          [13.8, 10.8, 1.35],
          [17.2, 13, 1.35],
          [8.6, 16, 1.35],
          [12.2, 14.4, 1.35],
          [15.8, 16.4, 1.35],
          [10.8, 18, 1.35],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Groundcover: a low, wide mat with many small blossoms on top.
  roseGroundcover: (bloom, bloom2) => (
    <>
      {GROUND}
      <path
        d="M2.5 20.8 C2.5 16.8 6 14.8 12 14.8 C18 14.8 21.5 16.8 21.5 20.8 Z"
        fill={LEAF_DEEP}
        stroke={LEAF_LINE}
        strokeWidth={0.6}
      />
      {leaf(5, 17.6, 2.6, -120, "a")}
      {leaf(9.5, 16.3, 2.6, -95, "b", true)}
      {leaf(14.5, 16.3, 2.6, -85, "c")}
      {leaf(19, 17.6, 2.6, -60, "d", true)}
      {heads(
        [
          [5.2, 18.8, 0.95],
          [8.2, 17.6, 0.95],
          [11, 18.6, 0.95],
          [14, 17.6, 0.95],
          [17, 18.6, 0.95],
          [19.6, 19.2, 0.95],
          [7, 20, 0.95],
          [15.8, 20, 0.95],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
  // Tree: a trunk topped with a round canopy ball of foliage + blossoms.
  roseTree: (bloom, bloom2) => (
    <>
      {GROUND}
      <path d="M12 12.8 L9.6 9.6" stroke={WOOD_C} strokeWidth={0.9} />
      <path d="M12 12.8 L14.4 9.6" stroke={WOOD_C} strokeWidth={0.9} />
      <path
        d="M11.1 21 L11.55 11.8 H12.45 L12.9 21 Z"
        fill={WOOD_C}
        stroke={shade(WOOD_C, 0.7)}
        strokeWidth={0.5}
      />
      <circle
        cx={12}
        cy={7.4}
        r={4.7}
        fill={LEAF_DEEP}
        stroke={LEAF_LINE}
        strokeWidth={0.6}
      />
      {leaf(8.6, 5.4, 3, -130, "a")}
      {leaf(15.4, 5.4, 3, -50, "b", true)}
      {leaf(12, 3.8, 2.8, -90, "c")}
      {leaf(8.2, 9.2, 2.8, -160, "d", true)}
      {leaf(15.8, 9.2, 2.8, -20, "e")}
      {heads(
        [
          [9.2, 6.2, 1.3],
          [12, 5, 1.3],
          [14.8, 6.2, 1.3],
          [10.4, 9.6, 1.3],
          [13.8, 9.6, 1.3],
          [12, 7.8, 1.2],
        ],
        bloom,
        bloom2,
        "h",
      )}
    </>
  ),
};

type FruitGlyphFn = (fruit: string) => ReactNode;

const FRUIT_LEAF =
  "M14.8 3.2 C17.2 2.3 19.4 3.2 20.2 5.2 C18.3 6.6 15.7 5.9 14.8 3.2 Z";
const FRUIT_EDGE = "rgba(0,0,0,0.30)";

/** Fruit pictograms (Jonathan, 2026-12-01): the fruit itself,
    filled with the variety's own fruit color, so a drawer card
    reads at a glance — red apple, yellow pear, orange persimmon.
    Drawn bold and simple: they must survive the 30px drawer tile
    and the Top-view canopy marker alike. */
const FRUIT_GLYPHS: Record<FruitIconName, FruitGlyphFn> = {
  apple: (fruit) => (
    <>
      <path
        d="M12 8.4 C11 6.5 8.1 6.2 6.5 8.1 C4.8 10.2 5.5 14.7 7.8 17.9 C9.3 20 10.6 19.4 12 19.4 C13.4 19.4 14.7 20 16.2 17.9 C18.5 14.7 19.2 10.2 17.5 8.1 C15.9 6.2 13 6.5 12 8.4 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path d="M12 8.2 C12 5.9 12.8 4.3 14.4 3.2" stroke="#7a5a38" strokeWidth={1.4} fill="none" />
      <path d={FRUIT_LEAF} fill="#4E7A3A" stroke={FRUIT_EDGE} strokeWidth={0.7} />
    </>
  ),
  pear: (fruit) => (
    <>
      <path
        d="M12 6.8 C10.9 6.8 10.3 7.9 10 9.4 C9.4 11.2 7.4 13 7.4 15.5 C7.4 18.7 9.5 20.7 12 20.7 C14.5 20.7 16.6 18.7 16.6 15.5 C16.6 13 14.6 11.2 14 9.4 C13.7 7.9 13.1 6.8 12 6.8 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path d="M12 6.6 C12 4.9 12.5 3.7 13.7 2.9" stroke="#7a5a38" strokeWidth={1.4} fill="none" />
      <path d={FRUIT_LEAF} fill="#4E7A3A" stroke={FRUIT_EDGE} strokeWidth={0.7} />
    </>
  ),
  peach: (fruit) => (
    <>
      <path
        d="M12 5.4 C16.7 5.4 19.6 8.7 19.6 12.8 C19.6 17.3 16 20.6 12 20.6 C8 20.6 4.4 17.3 4.4 12.8 C4.4 8.7 7.3 5.4 12 5.4 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path d="M12 5.6 C10.7 9.2 10.7 15.8 12 20.4" stroke="rgba(0,0,0,0.25)" strokeWidth={1.1} fill="none" />
      <path d="M12.4 5.2 C12.6 3.9 13.3 3 14.4 2.5" stroke="#7a5a38" strokeWidth={1.3} fill="none" />
    </>
  ),
  apricot: (fruit) => (
    <>
      <path
        d="M12 6.6 C16 6.6 18.8 9.4 18.8 13.2 C18.8 17.2 15.8 20.2 12 20.2 C8.2 20.2 5.2 17.2 5.2 13.2 C5.2 9.4 8 6.6 12 6.6 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path d="M12 6.8 C10.9 9.8 10.9 15.6 12 20" stroke="rgba(0,0,0,0.25)" strokeWidth={1.1} fill="none" />
      <circle cx="12" cy="6.9" r="1" fill="#7a5a38" stroke="none" />
    </>
  ),
  plum: (fruit) => (
    <>
      <path
        d="M12 4.9 C16 4.9 18.7 8.4 18.7 12.7 C18.7 17 16 20.3 12 20.3 C8 20.3 5.3 17 5.3 12.7 C5.3 8.4 8 4.9 12 4.9 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path d="M9.3 5.6 C8 9.2 8 16.2 9.3 19.9" stroke="rgba(255,255,255,0.28)" strokeWidth={1.1} fill="none" />
      <path d="M12 4.9 C12.2 3.7 12.8 2.8 13.8 2.3" stroke="#7a5a38" strokeWidth={1.3} fill="none" />
    </>
  ),
  cherry: (fruit) => (
    <>
      <path d="M9.2 11.8 C10 7.2 13 4.4 17.6 3" stroke="#5A7A3A" strokeWidth={1.3} fill="none" />
      <path d="M16.8 13.4 C17 9.8 17.2 6.2 17.6 3" stroke="#5A7A3A" strokeWidth={1.3} fill="none" />
      <path d="M17.6 3 C19.8 2.2 21.8 3 22.4 4.8 C20.7 6.1 18.4 5.5 17.6 3 Z" fill="#4E7A3A" stroke={FRUIT_EDGE} strokeWidth={0.7} />
      <circle cx="8.8" cy="16" r="4.7" fill={fruit} stroke={FRUIT_EDGE} strokeWidth={0.8} />
      <circle cx="16.9" cy="17.4" r="4.1" fill={fruit} stroke={FRUIT_EDGE} strokeWidth={0.8} />
    </>
  ),
  persimmon: (fruit) => (
    <>
      <path
        d="M4.8 11.4 C4.8 8.9 8.1 7.5 12 7.5 C15.9 7.5 19.2 8.9 19.2 11.4 C19.2 16.8 15.8 20.3 12 20.3 C8.2 20.3 4.8 16.8 4.8 11.4 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <path
        d="M7.3 8.4 C8.9 6.4 10.5 7.5 12 6.3 C13.5 7.5 15.1 6.4 16.7 8.4 C15.2 9.9 13.5 9.2 12 10.1 C10.5 9.2 8.8 9.9 7.3 8.4 Z"
        fill="#5A7A3A"
        stroke={FRUIT_EDGE}
        strokeWidth={0.7}
      />
      <circle cx="12" cy="6.3" r="0.9" fill="#7a5a38" stroke="none" />
    </>
  ),
  mulberry: (fruit) => (
    <>
      <path d="M12 5.4 C12.3 4 13 3 14.2 2.4" stroke="#5A7A3A" strokeWidth={1.3} fill="none" />
      {[
        [12, 7.2],
        [9.7, 9.3],
        [14.3, 9.3],
        [8.9, 12.2],
        [12, 11.9],
        [15.1, 12.2],
        [9.9, 15.2],
        [14.1, 15.2],
        [12, 17.9],
      ].map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r={2.6} fill={fruit} stroke={FRUIT_EDGE} strokeWidth={0.7} />
      ))}
    </>
  ),
  jujube: (fruit) => (
    <>
      <ellipse cx="12" cy="13.4" rx="5.7" ry="7.1" fill={fruit} stroke={FRUIT_EDGE} strokeWidth={0.8} />
      <circle cx="12" cy="6.9" r="1" fill="#7a5a38" stroke="none" />
      <path d="M12.8 6.2 C14.4 4.6 16.6 4.2 18.2 5.2 C17.2 7 14.8 7.4 12.8 6.2 Z" fill="#4E7A3A" stroke={FRUIT_EDGE} strokeWidth={0.7} />
    </>
  ),
  pawpawFruit: (fruit) => (
    <>
      <path
        d="M8.6 4.3 C12.2 2.7 16.7 5.3 17.7 9.9 C18.6 14.6 16.1 19.2 12.5 20.5 C8.9 21.8 5.7 18.6 5.8 13.9 C5.9 9.5 6.9 5.7 8.6 4.3 Z"
        fill={fruit}
        stroke={FRUIT_EDGE}
        strokeWidth={0.8}
      />
      <circle cx="11" cy="10.5" r="1.1" fill="rgba(0,0,0,0.18)" stroke="none" />
      <circle cx="13.5" cy="14.5" r="1.1" fill="rgba(0,0,0,0.18)" stroke="none" />
      <circle cx="10.2" cy="16.8" r="1.1" fill="rgba(0,0,0,0.18)" stroke="none" />
      <path d="M8.8 4.4 C9.2 3.2 10 2.4 11.2 2" stroke="#7a5a38" strokeWidth={1.3} fill="none" />
    </>
  ),
};

export function isFruitIcon(icon: PlantIconName): boolean {
  return icon in FRUIT_GLYPHS;
}

/** The glyph paths alone, for embedding inside the plan's SVG at plan scale. */
export function PlantGlyph({
  icon,
  strokeWidth = 1.6,
  bloom,
  bloom2,
}: {
  icon: PlantIconName;
  strokeWidth?: number;
  /** Bloom / fruit color — the rose glyphs use it for blossoms,
      the fruit glyphs as the fruit's fill. */
  bloom?: string;
  bloom2?: string;
}) {
  const roseFn = (ROSE_GLYPHS as Partial<Record<string, RoseGlyphFn>>)[
    icon
  ];
  const fruitFn = (FRUIT_GLYPHS as Partial<Record<string, FruitGlyphFn>>)[
    icon
  ];
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {roseFn
        ? roseFn(bloom ?? "#C21847", bloom2)
        : fruitFn
          ? fruitFn(bloom ?? "#C93327")
          : GLYPHS[
              icon as Exclude<PlantIconName, RoseIconName | FruitIconName>
            ]}
    </g>
  );
}

/** Standalone icon (drawer tiles, ghost) rendered as its own SVG. */
export function PlantIcon({
  icon,
  size = 24,
  color = "#e8dcc0",
  strokeWidth = 1.6,
  bloom,
  bloom2,
}: {
  icon: PlantIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Bloom / fruit color — the rose glyphs use it for blossoms,
      the fruit glyphs as the fruit's fill. */
  bloom?: string;
  bloom2?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ color }}
      aria-hidden="true"
    >
      <PlantGlyph
        icon={icon}
        strokeWidth={strokeWidth}
        bloom={bloom}
        bloom2={bloom2}
      />
    </svg>
  );
}
