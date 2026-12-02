// ---------------------------------------------------------------------------
// Shared data contract between the API routes and the client.
// The component catalog mirrors the planner's own catalog
// (src/components/plants.tsx, transplanted from the Muse Space Yard
// Planner) — the placements API validates the `type` of a new placement
// against COMPONENT_MAP, so the two lists carry the same types.
// ---------------------------------------------------------------------------

export interface Placement {
  id: number;
  type: string;
  x: number;
  y: number;
  rot: number;
  groupId: string | null;
  /** Stored footprint (feet) for resizable components (the Raised
      Bed); null = the catalog def's footprint. */
  w: number | null;
  d: number | null;
}

export interface TerrainTile {
  x: number;
  y: number;
  type: string;
}

/** A string-light wire: two endpoints in plan feet (x east, y north)
    plus the height each end hangs at. Wires are not placements —
    they have their own table and API route. */
export interface Wire {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  h1: number;
  h2: number;
}

export interface LayoutData {
  placements: Placement[];
  terrain: TerrainTile[];
  wires: Wire[];
  settings: Record<string, string>;
}

/** Component types the API accepts — exactly the planner catalog's types. */
export const COMPONENT_MAP: Record<string, { type: string }> =
  Object.fromEntries(
    [
      "Shade Tree",
      "Fruit Tree",
      "Grape Vine",
      "Berry Bush",
      "Shrub",
      "Rose Bush",
      "Squash",
      "Tomato",
      "Cucumber",
      "Pepper",
      "Sunflower",
      "Corn",
      "Flower",
      "Herb",
      "Annabelle Hydrangea",
      "Apple — Fuji",
      "Apple — Gala",
      "Apple — Liberty",
      "Apple — Pink Lady",
      "Apple — Wolf River",
      "Apricot",
      "Azalea — Jubilee",
      "Azalea — White",
      "Blackberry",
      "Blueberry",
      "Cherry, Tart — Montmorency",
      "Cinnamon Girl",
      "Dwarf Red Mulberry",
      "Fuyu Persimmon",
      "Gardenia",
      "Grape — Moon Drop",
      "Japanese Yew",
      "Jujube",
      "Pampas Grass",
      "Peach — Contender",
      "Pear — Bartlett",
      "Pear — Moonglow",
      "Pear — Shinseiki",
      "Pink Muhly Grass",
      "Plum — AU Rosa",
      "Podocarpus — Roman Candle",
      "Pringle Dwarf Yew",
      "Raspberry",
      "Tree Form Gardenia",
      "Pawpaw",
      "Majesty Palm",
      "Croton",
      "Potted Cacti",
      "Aloe",
      "Poinsettia",
      "Fern",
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
      "2x6 Board",
      "Paver",
      "U Shape",
      "Arch Trellis",
      "Brick Ring",
      "Light Pole",
      "Raised Bed",
      "Bed Box",
      "Bed Cap",
      "Bed Corner",
      "Bed Side",
      "Bed Middle",
      "Brick",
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
      "Parsley",
      "Fennel",
      "Okra",
      "Tea Plant Camellia",
      "Hardy Kiwi",
      "Broccoli",
      "Peas",
      "Green Beans",
      "Cherry Tomato",
      "Purple Tomato",
      "Yellow Tomato",
    ].map((type) => [type, { type }]),
  );

/** Terrain type names as stored through the terrain API ("Dirt" erases). */
export const TERRAIN_TYPES = [
  "Zoysia",
  "Sand",
  "Gravel",
  "Pine Bark",
  "Black Mulch",
  "Brown Mulch",
  "Soil",
  "Bermuda",
  "Clover",
] as const;
