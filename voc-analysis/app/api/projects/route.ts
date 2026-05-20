import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { normalizeProject } from "@/lib/db-helpers";

export async function GET() {
  try {
    const user = await requireUser();
    const projects = await prisma.project.findMany({
      where: {
        OR: [
          { ownerId: user.id },
          { members: { some: { userId: user.id } } },
        ],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        _count: { select: { datasets: true, analysisRuns: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
    return NextResponse.json(projects.map(normalizeProject));
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    console.error(e);
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = await req.json();
    const { name, description, tags, industry, serviceDesc, hypothesis } = body;

    if (!name?.trim()) {
      return NextResponse.json({ error: "プロジェクト名は必須です" }, { status: 400 });
    }

    const project = await prisma.project.create({
      data: {
        name: name.trim(),
        description,
        ownerId: user.id,
        tagsJson: JSON.stringify(tags || []),
        industry,
        serviceDesc,
        hypothesis,
      },
      include: {
        _count: { select: { datasets: true, analysisRuns: true } },
      },
    });

    await logAudit(user.id, "project.create", {
      projectId: project.id,
      target: project.name,
    });

    return NextResponse.json(normalizeProject(project), { status: 201 });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    console.error(e);
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}
