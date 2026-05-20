import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const { body } = await req.json();

    const insight = await prisma.insight.findUnique({ where: { id } });
    if (!insight) return NextResponse.json({ error: "インサイトが見つかりません" }, { status: 404 });

    const history = insight.editHistoryJson
      ? (JSON.parse(insight.editHistoryJson) as { body: string; editedAt: string; editedBy: string }[])
      : [];
    history.push({ body: insight.editedBody || insight.body, editedAt: new Date().toISOString(), editedBy: user.id });

    const updated = await prisma.insight.update({
      where: { id },
      data: { editedBody: body, editHistoryJson: JSON.stringify(history) },
    });

    return NextResponse.json(updated);
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}
