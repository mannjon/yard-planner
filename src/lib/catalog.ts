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
      "Fern",
      "Classic Woman",
      "French Lace",
      "Earth Angel",
      "Bolero",
      "Top Cream",
      "White O'Hara",
      "Eden",
      "2x6 Board",
      "Paver",
      "U Shape",
      "Arch Trellis",
      "Brick Ring",
    ].map((type) => [type, { type }]),
  );

/** Terrain type names as stored through the terrain API ("Dirt" erases). */
export const TERRAIN_TYPES = [
  "Zoysia",
  "Sand",
  "Gravel",
  "Pine Bark",
  "Bermuda",
  "Clover",
] as const;
