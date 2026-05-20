import { prisma } from "./prisma";

export async function logAudit(
  userId: string,
  action: string,
  options?: { projectId?: string; target?: string; payload?: Record<string, unknown> }
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        action,
        projectId: options?.projectId,
        target: options?.target,
        payloadJson: options?.payload ? JSON.stringify(options.payload) : null,
      },
    });
  } catch {
    console.error("[AuditLog] Failed to write audit log:", { userId, action });
  }
}
