import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

const inviteLifetime = 7 * 24 * 60 * 60 * 1000;

export const isInviteToken = (value: string) => /^[a-f0-9]{64}$/.test(value);
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function listWorkspaces(userId: string) {
  return prisma.membership.findMany({
    where: { userId },
    orderBy: { joinedAt: "desc" },
    include: { workspace: { include: { _count: { select: { memberships: true } } } } },
  });
}

export function findWorkspace(userId: string, workspaceId: string) {
  return prisma.membership.findUnique({
    where: { workspaceId_userId: { userId, workspaceId } },
    include: {
      workspace: {
        include: {
          memberships: {
            orderBy: { joinedAt: "asc" },
            include: { user: { select: { name: true, email: true } } },
          },
          boards: {
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            select: { id: true, name: true, _count: { select: { tasks: true } } },
          },
          whiteboards: {
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            select: { id: true, name: true },
          },
        },
      },
    },
  });
}

export function createWorkspace(userId: string, name: string, description?: string) {
  return prisma.workspace.create({
    data: { name, description, memberships: { create: { userId, role: "OWNER" } } },
    select: { id: true },
  });
}

export async function createInvitation(userId: string, workspaceId: string, email: string) {
  const owner = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  if (owner?.role !== "OWNER") return null;

  const token = randomBytes(32).toString("hex");
  await prisma.invitation.create({
    data: {
      workspaceId,
      email,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + inviteLifetime),
    },
  });
  return token;
}

export async function readInvitation(token: string, email: string) {
  const invite = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      email: true, expiresAt: true, acceptedAt: true,
      workspace: { select: { id: true, name: true } },
    },
  });
  if (!invite || (invite.expiresAt <= new Date() && !invite.acceptedAt)) {
    return { kind: "unavailable" } as const;
  }
  if (invite.email !== email.toLowerCase()) return { kind: "mismatch" } as const;
  return { kind: "available", workspace: invite.workspace, accepted: !!invite.acceptedAt } as const;
}

export function acceptInvitation(token: string, user: { id: string; email: string }) {
  return prisma.$transaction(async (transaction) => {
    const invite = await transaction.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!invite || invite.email !== user.email.toLowerCase()) return null;

    const workspaceId = invite.workspaceId;
    const membership = { workspaceId, userId: user.id };
    if (!invite.acceptedAt) {
      const now = new Date();
      const claim = await transaction.invitation.updateMany({
        where: { id: invite.id, acceptedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claim.count === 1) {
        await transaction.membership.createMany({
          data: [membership],
          skipDuplicates: true,
        });
        return workspaceId;
      }
    }

    const existing = await transaction.membership.findUnique({
      where: { workspaceId_userId: membership },
    });
    return existing ? workspaceId : null;
  });
}
