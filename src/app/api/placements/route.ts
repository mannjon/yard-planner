import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { COMPONENT_MAP } from "@/lib/catalog";

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const type = body?.type;
  if (typeof type !== "string" || !COMPONENT_MAP[type]) {
    return NextResponse.json({ error: "Unknown component" }, { status: 400 });
  }
  const x = Number(body?.x);
  const y = Number(body?.y);
  const rot = Number(body?.rot ?? 0);
  const groupId = typeof body?.groupId === "string" ? body.groupId : null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rot)) {
    return NextResponse.json({ error: "Bad position" }, { status: 400 });
  }
  const rows = await query<{ id: number }>(
    `INSERT INTO placements (user_id, type, x, y, rot, group_id)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [user.id, type, x, y, rot, groupId],
  );
  return NextResponse.json({ id: rows[0].id });
}
