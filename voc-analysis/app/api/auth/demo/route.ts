import { NextResponse } from "next/server";
import { ensureDemoUser, DEMO_USER_ID } from "@/lib/auth";
import { cookies } from "next/headers";

export async function POST() {
  await ensureDemoUser();
  const cookieStore = await cookies();
  cookieStore.set("voc_session", DEMO_USER_ID, {
    httpOnly: true,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return NextResponse.json({ ok: true, userId: DEMO_USER_ID });
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete("voc_session");
  return NextResponse.json({ ok: true });
}
