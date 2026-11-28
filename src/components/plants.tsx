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

export type PlantIconName =
  | "shadeTree"
  | "fruitTree"
  | "berryBush"
  | "shrub"
  | "rose"
  | "squash"
  | "tomato"
  | "cucumber"
  | "pepper"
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
  | "brickRing";

export interface PlantDef {
  type: string;
  /** Footprint diameter in feet (round items). For rectangular items this
      is the longer side, used for label thresholds. */
  diameter: number;
  icon: PlantIconName;
  /** Rectangular footprint width in feet (east-west), when not round. */
  w?: number;
  /** Rectangular footprint depth in feet (north-south), when not round. */
  h?: number;
  /** Size text shown on the tile / selected panel instead of "N′ spread". */
  sizeLabel?: string;
  /** Plan fill color override (hardscape items). */
  fill?: string;
  /** Plan outline color override (hardscape items). */
  ring?: string;
  /** Composite piece ("uShape" bed section, "archTrellis", "brickRing"):
      drawn from several sub-shapes instead of one filled rect / disc. */
  composite?: "uShape" | "archTrellis" | "brickRing";
}

export const PLANTS: PlantDef[] = [
  { type: "Shade Tree", diameter: 15, icon: "shadeTree" },
  { type: "Fruit Tree", diameter: 12, icon: "fruitTree" },
  { type: "Grape Vine", diameter: 6, icon: "grapeVine" },
  { type: "Berry Bush", diameter: 4, icon: "berryBush" },
  { type: "Shrub", diameter: 3, icon: "shrub" },
  { type: "Rose Bush", diameter: 3, icon: "rose" },
  { type: "Squash", diameter: 3, icon: "squash" },
  { type: "Tomato", diameter: 2, icon: "tomato" },
  { type: "Cucumber", diameter: 2, icon: "cucumber" },
  { type: "Pepper", diameter: 1.5, icon: "pepper" },
  { type: "Sunflower", diameter: 1.5, icon: "sunflower" },
  { type: "Corn", diameter: 1, icon: "corn" },
  { type: "Flower", diameter: 1, icon: "flower" },
  { type: "Herb", diameter: 1, icon: "herb" },
  // Shokudex plants (added 2026-11-28 at Jonathan's request): every
  // plant in the Shokudex (repo mannjon/shokudex — index.html roster
  // plus the landscaping-sun-planner.html set). Diameter is the
  // midpoint of the dex's mature width range in feet; the six
  // sun-planner-only plants use that file's width.
  { type: "Annabelle Hydrangea", diameter: 5, icon: "bloomShrub" },
  { type: "Apple — Fuji", diameter: 16.5, icon: "fruitTree" },
  { type: "Apple — Gala", diameter: 15, icon: "fruitTree" },
  { type: "Apple — Liberty", diameter: 13.5, icon: "fruitTree" },
  { type: "Apple — Pink Lady", diameter: 13.5, icon: "fruitTree" },
  { type: "Apple — Wolf River", diameter: 20, icon: "fruitTree" },
  { type: "Apricot", diameter: 17.5, icon: "fruitTree" },
  { type: "Azalea — Jubilee", diameter: 4, icon: "bloomShrub" },
  { type: "Azalea — White", diameter: 3.5, icon: "bloomShrub" },
  { type: "Blackberry", diameter: 5, icon: "berryBush" },
  { type: "Blueberry", diameter: 6, icon: "berryBush" },
  { type: "Cherry, Tart — Montmorency", diameter: 17.5, icon: "fruitTree" },
  { type: "Cinnamon Girl", diameter: 3.5, icon: "evergreen" },
  { type: "Dwarf Red Mulberry", diameter: 8, icon: "fruitTree" },
  { type: "Fuyu Persimmon", diameter: 22.5, icon: "fruitTree" },
  { type: "Gardenia", diameter: 5, icon: "bloomShrub" },
  { type: "Grape — Moon Drop", diameter: 16, icon: "grapeVine" },
  { type: "Japanese Yew", diameter: 10, icon: "evergreen" },
  { type: "Jujube", diameter: 15, icon: "fruitTree" },
  { type: "Pampas Grass", diameter: 5, icon: "grass" },
  { type: "Peach — Contender", diameter: 13.5, icon: "fruitTree" },
  { type: "Pear — Bartlett", diameter: 15.5, icon: "fruitTree" },
  { type: "Pear — Moonglow", diameter: 13.5, icon: "fruitTree" },
  { type: "Pear — Shinseiki", diameter: 12.5, icon: "fruitTree" },
  { type: "Pink Muhly Grass", diameter: 2.5, icon: "grass" },
  { type: "Plum — AU Rosa", diameter: 16.5, icon: "fruitTree" },
  { type: "Podocarpus — Roman Candle", diameter: 2.5, icon: "evergreen" },
  { type: "Pringle Dwarf Yew", diameter: 3.5, icon: "evergreen" },
  { type: "Raspberry", diameter: 4, icon: "berryBush" },
  { type: "Tree Form Gardenia", diameter: 2.5, icon: "bloomShrub" },
  { type: "Pawpaw", diameter: 15, icon: "fruitTree" },
  { type: "Majesty Palm", diameter: 8, icon: "palm" },
  { type: "Croton", diameter: 3, icon: "shrub" },
  { type: "Potted Cacti", diameter: 2, icon: "cactus" },
  { type: "Aloe", diameter: 2, icon: "aloe" },
  { type: "Fern", diameter: 2, icon: "fern" },
  // Roses from the Front Vegetable Garden Rose Plan (added 2026-11-28
  // at Jonathan's request). Diameter is the midpoint of the plan's
  // mature width for each variety; Earth Angel and Bolero appear in
  // both beds on the plan but are one component each. Eden is the
  // climbing rose for the front trellis — the plan gives height only
  // (8–12 ft+), so its footprint uses the same 3 ft base as the other
  // 3 ft-wide varieties on the plan.
  { type: "Classic Woman", diameter: 3.5, icon: "rose" },
  { type: "French Lace", diameter: 3, icon: "rose" },
  { type: "Earth Angel", diameter: 3.5, icon: "rose" },
  { type: "Bolero", diameter: 3.5, icon: "rose" },
  { type: "Top Cream", diameter: 3.5, icon: "rose" },
  { type: "White O'Hara", diameter: 3, icon: "rose" },
  { type: "Eden", diameter: 3, icon: "rose" },
  // Elizabeth's Rose Garden roses (added 2026-11-28 at Jonathan's
  // request): Show Bed, container roses, potting bench / hydrant
  // area, Main Garden pages 1-4, and the Breeder Bed. Diameter is
  // the midpoint of each card's mature width. The Show Bed's
  // 'To Be Determined (TBD)' open spot is not a rose and is not
  // included. Rose Quartz Duo's card gives no size ('Measure tree
  // + canopy'); its 3.5 ft is a placeholder pending measurement.
  { type: "Francis Meilland", diameter: 3, icon: "rose" },
  { type: "Princesse Charlene de Monaco", diameter: 2.5, icon: "rose" },
  { type: "Sweet Mademoiselle", diameter: 3, icon: "rose" },
  { type: "Sunbelt Savannah", diameter: 3.25, icon: "rose" },
  { type: "Pomponella", diameter: 2, icon: "rose" },
  { type: "Dee-Lish", diameter: 3, icon: "rose" },
  { type: "Parfuma Bliss", diameter: 2.5, icon: "rose" },
  { type: "Iceberg Duo", diameter: 3.5, icon: "rose" },
  { type: "Rose Quartz Duo", diameter: 3.5, icon: "rose" },
  { type: "Peach Sunblaze", diameter: 2.5, icon: "rose" },
  { type: "Koko Loko", diameter: 3.5, icon: "rose" },
  { type: "Connie's Sandstorm", diameter: 3.5, icon: "rose" },
  { type: "Julia's Rose", diameter: 2.5, icon: "rose" },
  { type: "Romantica Ball Gown", diameter: 2.5, icon: "rose" },
  { type: "Mutabilis", diameter: 6, icon: "rose" },
  { type: "Sweet Drift", diameter: 2.5, icon: "rose" },
  { type: "Popcorn Drift", diameter: 2, icon: "rose" },
  { type: "Martha Stewart", diameter: 2.5, icon: "rose" },
  { type: "Héloïse-Grace", diameter: 2.5, icon: "rose" },
  { type: "Fashion Forward", diameter: 2.75, icon: "rose" },
  { type: "Sitting Pretty", diameter: 3.5, icon: "rose" },
  { type: "Summer Romance", diameter: 3, icon: "rose" },
  { type: "True Serenity", diameter: 3.5, icon: "rose" },
  { type: "Poseidon", diameter: 3, icon: "rose" },
  { type: "Neptune", diameter: 3.5, icon: "rose" },
  { type: "Sterling Silver", diameter: 2.5, icon: "rose" },
  { type: "Rainy Blue", diameter: 4.5, icon: "rose" },
  { type: "Michelangelo", diameter: 3.5, icon: "rose" },
  { type: "Wilhelmina-Grace", diameter: 2.5, icon: "rose" },
  { type: "Westerland", diameter: 5, icon: "rose" },
  { type: "Cherry Parfait", diameter: 2.5, icon: "rose" },
  { type: "Rock & Roll", diameter: 3.5, icon: "rose" },
  { type: "Grateful Dead", diameter: 3.5, icon: "rose" },
  { type: "Carefree Beauty", diameter: 4.5, icon: "rose" },
  { type: "Friendly Purple", diameter: 2.5, icon: "rose" },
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
  // flat). The component is the ring itself — the interior stays
  // open so the yard shows through.
  {
    type: "Brick Ring",
    diameter: 6,
    icon: "brickRing",
    sizeLabel: "6′ diameter ring",
    fill: "rgba(154, 79, 56, 0.92)",
    ring: "#5f3423",
    composite: "brickRing",
  },
];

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
    ],
  },
  {
    name: "Garden",
    types: ["Squash", "Tomato", "Cucumber", "Pepper", "Corn"],
  },
  {
    name: "Herbs",
    types: ["Herb"],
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
    types: ["Potted Cacti", "Aloe"],
  },
  {
    name: "Hardscape",
    types: ["2x6 Board", "Paver", "U Shape", "Arch Trellis", "Brick Ring"],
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

// Minimal stroke glyphs in a 24x24 box. `currentColor` is the stroke color;
// a few dots use a filled currentColor circle for fruit/berries.
const GLYPHS: Record<PlantIconName, ReactNode> = {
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
  rose: (
    <>
      <path d="M12 21 V12" />
      <path d="M12 16.5 C9.5 16.5 8.2 15 8 13.5 C9.8 13.4 11.5 14.4 12 16.5 Z" />
      <circle cx="12" cy="8" r="3.4" />
      <circle cx="12" cy="8" r="1.3" />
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
};

/** The glyph paths alone, for embedding inside the plan's SVG at plan scale. */
export function PlantGlyph({
  icon,
  strokeWidth = 1.6,
}: {
  icon: PlantIconName;
  strokeWidth?: number;
}) {
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[icon]}
    </g>
  );
}

/** Standalone icon (drawer tiles, ghost) rendered as its own SVG. */
export function PlantIcon({
  icon,
  size = 24,
  color = "#e8dcc0",
  strokeWidth = 1.6,
}: {
  icon: PlantIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ color }}
      aria-hidden="true"
    >
      <PlantGlyph icon={icon} strokeWidth={strokeWidth} />
    </svg>
  );
}
