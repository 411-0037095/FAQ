import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { getApiKey, saveApiKey, deleteApiKey } from "@/lib/settings";

export async function GET() {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const key = getApiKey();
  return NextResponse.json({
    hasKey: !!key,
    keyPreview: key ? `${key.slice(0, 10)}...${key.slice(-4)}` : null,
  });
}

export async function POST(req: NextRequest) {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { apiKey } = await req.json();
  if (!apiKey?.startsWith("sk-")) {
    return NextResponse.json({ error: "有効なAPIキーを入力してください（sk- で始まる形式）" }, { status: 400 });
  }

  saveApiKey(apiKey);
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  deleteApiKey();
  return NextResponse.json({ ok: true });
}
