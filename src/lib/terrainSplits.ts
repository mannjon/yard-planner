// ---------------------------------------------------------------------------
// Terrain boundary smoothing (Jonathan, 2026-11-29): where painted
// terrain regions meet along a diagonal, the 1 ft tile grid renders
// the boundary as a staircase. This module derives, purely from the
// tile map, which tiles render SPLIT along a center diagonal — half
// their own terrain, half the neighbour's — so the staircase becomes
// a chain of 45° cuts. It is a render-time derivation only: no
// stored data changes, so yards painted before this existed smooth
// retroactively in both renderers (Top view SVG and 3D geometry),
// which share this one helper.
//
// THE RULE: for every 2×2 block of tiles where exactly THREE share
// one terrain X and the fourth (the "odd" tile) has a different
// terrain Y, the odd tile splits along the diagonal from its
// block-center corner to the opposite corner. One triangular half
// keeps Y; the other renders X. A diagonal boundary is a chain of
// such 3–1 blocks, so the whole staircase is cut. 2–2 and uniform
// blocks never split. Absent tiles are Dirt, and Dirt counts as a
// terrain like any other: a lone painted tile in open dirt is the
// odd tile of its surrounding blocks and gets its corners cut.
//
// THE FOUR FORMS: a split tile has 2 diagonal orientations × 2 side
// assignments, and all four arise from the neighbourhood — nothing
// is hard-coded:
//   * Orientation comes from the odd tile's position in its block.
//     Odd tile at the block's SW or NE position → the diagonal runs
//     SW–NE across the tile; at the SE or NW position → NW–SE.
//   * Assignment comes from scoring the two candidate triangles
//     (below); either can win for either diagonal, and the
//     north-edge tie-break picks the other one when scores level.
// So the four forms are: SW–NE with X on the SE triangle, SW–NE
// with X on the NW triangle, NW–SE with X on the NE triangle, and
// NW–SE with X on the SW triangle.
//
// SCORING: each candidate triangle has two tile edges (its third
// side is the diagonal). Score = how many of the tiles across those
// two edges have terrain X. One edge always faces an in-block X
// tile (a constant point for both candidates); the other faces
// outside the block, where the boundary is heading, and decides.
// Higher score wins; on a tie, the triangle containing the tile's
// north edge wins.
//
// A tile belongs to four 2×2 blocks and can be the odd tile in more
// than one (checkerboard-ish neighbourhoods). Claims resolve by a
// fixed role order — the block where the tile sits at the NE
// position first, then SE, then SW, then NW — and the rest are
// ignored.
// ---------------------------------------------------------------------------

/** Tile-local corners, in plan terms (x east, y north). */
export type TileCorner = "SW" | "SE" | "NE" | "NW";

export interface TerrainSplit {
  /** Terrain key of the majority terrain X taking one triangle. */
  other: string;
  /** The triangle rendered as `other` (the X half). */
  tri: readonly [TileCorner, TileCorner, TileCorner];
  /** The triangle that keeps the odd tile's own terrain. */
  own: readonly [TileCorner, TileCorner, TileCorner];
}

/** Corners in the cycle that winds counter-clockwise seen from
    above (the order both renderers emit for upward faces). */
const CYCLE: readonly TileCorner[] = ["SW", "SE", "NE", "NW"];

const OPPOSITE: Record<TileCorner, TileCorner> = {
  SW: "NE",
  NE: "SW",
  SE: "NW",
  NW: "SE",
};

/** The block-center corner of the odd tile, by the tile's position
    (role) within its 2×2 block: the corner shared with the other
    three tiles of the block. */
const CENTER_CORNER: Record<TileCorner, TileCorner> = {
  SW: "NE",
  SE: "NW",
  NW: "SE",
  NE: "SW",
};

/** Claim resolution order for tiles odd in several blocks. */
const ROLE_ORDER: readonly TileCorner[] = ["NE", "SE", "SW", "NW"];

/** The tile across a tile edge, by the edge's two corners. */
function acrossEdge(
  cornerA: TileCorner,
  cornerB: TileCorner,
  x: number,
  y: number,
): readonly [number, number] {
  const pair = [cornerA, cornerB].sort().join("");
  if (pair === "SESW") return [x, y - 1]; // south edge SW–SE
  if (pair === "NESE") return [x + 1, y]; // east edge SE–NE
  if (pair === "NENW") return [x, y + 1]; // north edge NE–NW
  return [x - 1, y]; // west edge NW–SW ("NWSW")
}

function inCycleOrder(
  corners: readonly TileCorner[],
): readonly [TileCorner, TileCorner, TileCorner] {
  const sorted = [...corners].sort(
    (a, b) => CYCLE.indexOf(a) - CYCLE.indexOf(b),
  );
  return [sorted[0]!, sorted[1]!, sorted[2]!];
}

interface Claim {
  role: TileCorner;
  other: string;
}

/**
 * Derives all diagonal splits for a tile map. `tiles` maps "x,y" →
 * terrain key for stored (painted) tiles; absent tiles are Dirt.
 * Returns a map "x,y" → TerrainSplit for each odd tile.
 */
export function computeTerrainSplits(
  tiles: ReadonlyMap<string, string>,
): Map<string, TerrainSplit> {
  const get = (x: number, y: number): string =>
    tiles.get(`${x},${y}`) ?? "dirt";

  // Candidate blocks: every 2×2 block containing at least one
  // stored tile. A 3–1 block always contains a non-Dirt tile (or is
  // 3 stored + 1 Dirt), so this covers every possible split.
  const blocks = new Set<string>();
  for (const key of tiles.keys()) {
    const [xs = "0", ys = "0"] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    for (const dx of [-1, 0]) {
      for (const dy of [-1, 0]) blocks.add(`${x + dx},${y + dy}`);
    }
  }

  // Collect claims: block lower-left (bx,by) → members by role.
  const claims = new Map<string, Claim>();
  for (const bKey of blocks) {
    const [bxs = "0", bys = "0"] = bKey.split(",");
    const bx = Number(bxs);
    const by = Number(bys);
    const members: Array<{ role: TileCorner; x: number; y: number; t: string }> = [
      { role: "SW", x: bx, y: by, t: get(bx, by) },
      { role: "SE", x: bx + 1, y: by, t: get(bx + 1, by) },
      { role: "NW", x: bx, y: by + 1, t: get(bx, by + 1) },
      { role: "NE", x: bx + 1, y: by + 1, t: get(bx + 1, by + 1) },
    ];
    const counts = new Map<string, number>();
    for (const m of members) counts.set(m.t, (counts.get(m.t) ?? 0) + 1);
    if (counts.size !== 2) continue;
    let majority: string | null = null;
    for (const [t, n] of counts) if (n === 3) majority = t;
    if (majority === null) continue;
    const odd = members.find((m) => m.t !== majority)!;
    const key = `${odd.x},${odd.y}`;
    const prev = claims.get(key);
    if (
      !prev ||
      ROLE_ORDER.indexOf(odd.role) < ROLE_ORDER.indexOf(prev.role)
    ) {
      claims.set(key, { role: odd.role, other: majority });
    }
  }

  // Resolve each claim into a diagonal + scored triangle choice.
  const splits = new Map<string, TerrainSplit>();
  for (const [key, claim] of claims) {
    const [xs = "0", ys = "0"] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    const center = CENTER_CORNER[claim.role];
    const diagonal: readonly [TileCorner, TileCorner] = [
      center,
      OPPOSITE[center],
    ];
    const offDiagonal = CYCLE.filter((c) => !diagonal.includes(c));
    const candidates = offDiagonal.map((off) =>
      inCycleOrder([diagonal[0], diagonal[1], off]),
    );
    const score = (tri: readonly TileCorner[]): number => {
      // The triangle's two tile edges are the sides from its
      // off-diagonal corner to each diagonal endpoint.
      const off = tri.find((c) => !diagonal.includes(c))!;
      let s = 0;
      for (const end of diagonal) {
        const [nx, ny] = acrossEdge(off, end, x, y);
        if (get(nx, ny) === claim.other) s++;
      }
      return s;
    };
    let winner = candidates[0]!;
    let loser = candidates[1]!;
    const sw = score(winner);
    const sl = score(loser);
    if (
      sl > sw ||
      (sl === sw &&
        loser.includes("NE") &&
        loser.includes("NW") &&
        !(winner.includes("NE") && winner.includes("NW")))
    ) {
      winner = candidates[1]!;
      loser = candidates[0]!;
    }
    splits.set(key, { other: claim.other, tri: winner, own: loser });
  }
  return splits;
}
