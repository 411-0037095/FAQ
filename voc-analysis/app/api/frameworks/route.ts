import { NextResponse } from "next/server";
import { loadAllFrameworks } from "@/lib/claude";

export async function GET() {
  try {
    const frameworks = loadAllFrameworks();
    return NextResponse.json(frameworks);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "フレームワーク読み込みエラー" }, { status: 500 });
  }
}
