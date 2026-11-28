import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { TERRAIN_TYPES } from "@/lib/catalog";

// PUT a batch of tile changes: [{x, y, type}] paints a tile;
// type null (or "Dirt") erases it. Scoped to the session user.
export async function PUT(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const tiles: unknown[] = Array.isArray(body?.tiles) ? body.tiles : [];
  for (const raw of tiles) {
    const t = raw as { x?: unknown; y?: unknown; type?: unknown };
    const x = Math.round(Number(t.x));
    const y = Math.round(Number(t.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (
      t.type === null ||
      t.type === undefined ||
      t.type === "Dirt" ||
      !(TERRAIN_TYPES as readonly string[]).includes(t.type as string)
    ) {
      if (t.type !== null && t.type !== undefined && t.type !== "Dirt") continue;
      await query(
        "DELETE FROM terrain_tiles WHERE user_id = $1 AND x = $2 AND y = $3",
        [user.id, x, y],
      );
    } else {
      await query(
        `INSERT INTO terrain_tiles (user_id, x, y, type) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, x, y) DO UPDATE SET type = EXCLUDED.type`,
        [user.id, x, y, t.type],
      );
    }
  }
  return NextResponse.json({ ok: true });
}
