import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import type { Wire } from "@/lib/catalog";

// String-light wires for the signed-in user. Every query is scoped
// to the session user, exactly like the placements routes — a wire
// belonging to another account simply does not exist here.

interface WireDbRow {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  h1: number;
  h2: number;
}

const WIRE_COLS = "id, x1, y1, x2, y2, h1, h2";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const rows = await query<WireDbRow>(
    `SELECT ${WIRE_COLS} FROM wires WHERE user_id = $1 ORDER BY id`,
    [user.id],
  );
  return NextResponse.json({ wires: rows });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const nums = ["x1", "y1", "x2", "y2", "h1", "h2"].map((k) =>
    Number(body?.[k]),
  );
  if (nums.some((n) => !Number.isFinite(n))) {
    return NextResponse.json({ error: "Bad wire" }, { status: 400 });
  }
  const rows = await query<WireDbRow>(
    `INSERT INTO wires (user_id, x1, y1, x2, y2, h1, h2)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${WIRE_COLS}`,
    [user.id, ...nums],
  );
  return NextResponse.json(rows[0] as Wire);
}

export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Bad id" }, { status: 400 });
  }
  await query("DELETE FROM wires WHERE id = $1 AND user_id = $2", [
    id,
    user.id,
  ]);
  return NextResponse.json({ ok: true });
}
