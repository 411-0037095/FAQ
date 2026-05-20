import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { normalizeProject, normalizeDataset, normalizeRun, parseJsonField } from "@/lib/db-helpers";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const project = await prisma.project.findFirst({
      where: {
        id,
        OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
        datasets: { orderBy: { uploadedAt: "desc" } },
        analysisRuns: { orderBy: { createdAt: "desc" }, take: 10 },
        _count: { select: { datasets: true, analysisRuns: true } },
      },
    });

    if (!project) return NextResponse.json({ error: "プロジェクトが見つかりません" }, { status: 404 });

    const normalized = {
      ...normalizeProject(project),
      datasets: project.datasets.map(normalizeDataset),
      analysisRuns: project.analysisRuns.map(normalizeRun),
    };
    return NextResponse.json(normalized);
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    console.error(e);
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const body = await req.json();

    const project = await prisma.project.findFirst({
      where: { id, OR: [{ ownerId: user.id }, { members: { some: { userId: user.id, role: "admin" } } }] },
    });
    if (!project) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

    const updated = await prisma.project.update({
      where: { id },
      data: {
        name: body.name,
        description: body.description,
        tagsJson: body.tags ? JSON.stringify(body.tags) : undefined,
        industry: body.industry,
        serviceDesc: body.serviceDesc,
        hypothesis: body.hypothesis,
      },
    });

    await logAudit(user.id, "project.update", { projectId: id });
    return NextResponse.json(normalizeProject(updated));
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const project = await prisma.project.findFirst({ where: { id, ownerId: user.id } });
    if (!project) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

    await prisma.project.delete({ where: { id } });
    await logAudit(user.id, "project.delete", { target: project.name });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}
