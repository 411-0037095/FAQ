import { prisma } from "./prisma";

export const DEMO_SESSION_COOKIE = "voc_demo_session";
export const DEMO_USER_ID = "demo_user_001";

export async function ensureDemoUser() {
  const existing = await prisma.user.findUnique({ where: { id: DEMO_USER_ID } });
  if (existing) return existing;

  return await prisma.user.create({
    data: {
      id: DEMO_USER_ID,
      email: "demo@voc-analysis.local",
      name: "デモユーザー",
      role: "admin",
    },
  });
}

export async function getDemoUser() {
  return prisma.user.findUnique({ where: { id: DEMO_USER_ID } });
}
