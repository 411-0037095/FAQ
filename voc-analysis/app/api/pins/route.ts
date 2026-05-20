import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { parseJsonField } from "@/lib/db-helpers";

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const { projectId, sentenceId, note } = await req.json();

    const pin = await prisma.pinnedQuote.create({
      data: { projectId, sentenceId, addedBy: user.id, note },
      include: { sentence: { include: { response: true } } },
    });

    return NextResponse.json(pin, { status: 201 });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get("projectId");
    if (!projectId) return NextResponse.json({ error: "projectIdが必要です" }, { status: 400 });

    const pins = await prisma.pinnedQuote.findMany({
      where: { projectId },
      include: {
        sentence: { include: { response: true } },
        user: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const normalized = pins.map((pin) => ({
      ...pin,
      sentence: {
        ...pin.sentence,
        response: {
          ...pin.sentence.response,
          attributes: parseJsonField<Record<string, string>>(pin.sentence.response.attributesJson, {}),
        },
      },
    }));

    return NextResponse.json(normalized);
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}
