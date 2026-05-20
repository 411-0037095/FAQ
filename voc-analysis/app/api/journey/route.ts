import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";

// GET /api/journey?projectId=xxx  → プロジェクトのジャーニーマップ一覧
export async function GET(req: NextRequest) {
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const projectId = req.nextUrl.searchParams.get("projectId");
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const maps = await prisma.journeyMap.findMany({
    where: { projectId },
    include: {
      phases: {
        orderBy: { order: "asc" },
        include: {
          mappings: {
            include: {
              sentence: {
                select: {
                  id: true,
                  text: true,
                  sentiment: true,
                  sentimentScore: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json(maps);
}

// POST /api/journey  { projectId, name, phases: [{name, order, emoji}] }
export async function POST(req: NextRequest) {
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await req.json();
  const { projectId, name, phases } = body as {
    projectId: string;
    name: string;
    phases: { name: string; order: number; emoji?: string }[];
  };

  if (!projectId || !name) {
    return NextResponse.json({ error: "projectId and name required" }, { status: 400 });
  }

  const journeyMap = await prisma.journeyMap.create({
    data: {
      projectId,
      name,
      phases: {
        create: (phases ?? []).map((p) => ({
          name: p.name,
          order: p.order,
          emoji: p.emoji,
        })),
      },
    },
    include: { phases: { orderBy: { order: "asc" } } },
  });

  return NextResponse.json(journeyMap);
}
