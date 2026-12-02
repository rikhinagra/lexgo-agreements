import { prisma } from "../db/client";
import { Prisma } from "../../generated/prisma/client";
import type { AdminInput } from "../validation/admin";
import { leavesNoSigner } from "../admin-rules";
import { writeAudit } from "./audit";
import type { ServiceResult } from "./mou";

type Actor = { id: string; email: string; ip?: string | null };

export type AdminRow = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  notifyOnSign: boolean;
  notifyOnQuestion: boolean;
  /** False means this person gets emails but cannot sign in yet. */
  canSignIn: boolean;
  lastLoginAt: Date | null;
};

export const LAST_SIGNER_MESSAGE =
  "At least one active admin must be told when a client signs. Tick this for someone else first.";

export async function listAdmins(): Promise<AdminRow[]> {
  const rows = await prisma.admin.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    active: a.active,
    notifyOnSign: a.notifyOnSign,
    notifyOnQuestion: a.notifyOnQuestion,
    canSignIn: Boolean(a.passwordHash),
    lastLoginAt: a.lastLoginAt,
  }));
}

/** Email addresses of the active admins who ticked this kind of email. */
export async function getNotifyRecipients(kind: "sign" | "question"): Promise<string[]> {
  const rows = await prisma.admin.findMany({
    where: { active: true, ...(kind === "sign" ? { notifyOnSign: true } : { notifyOnQuestion: true }) },
    select: { email: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => r.email);
}

function isUniqueError(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

export async function createAdmin(input: AdminInput, actor: Actor): Promise<ServiceResult<{ id: string }>> {
  try {
    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.admin.create({
        data: {
          name: input.name,
          email: input.email,
          active: input.active,
          notifyOnSign: input.notifyOnSign,
          notifyOnQuestion: input.notifyOnQuestion,
        },
      });
      await writeAudit(tx, {
        actor: actor.email, action: "admin.created", entityType: "Admin", entityId: created.id,
        detail: { name: input.name, email: input.email, notifyOnSign: input.notifyOnSign, notifyOnQuestion: input.notifyOnQuestion },
        ip: actor.ip ?? null,
      });
      return created;
    });
    return { ok: true, value: { id: admin.id } };
  } catch (e) {
    if (isUniqueError(e)) return { ok: false, error: "An admin with this email already exists." };
    throw e;
  }
}

/**
 * Changes one admin. Two rules protect the team:
 * - You cannot switch yourself off.
 * - The last active admin who is told about signings cannot be removed from that list.
 * It runs as one serialized transaction, so two people cannot break the rule at the same moment.
 */
export async function updateAdmin(id: string, input: AdminInput, actor: Actor): Promise<ServiceResult<null>> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const before = await tx.admin.findUnique({ where: { id } });
        if (!before) return { ok: false as const, error: "Admin not found." };
        if (before.id === actor.id && !input.active) {
          return { ok: false as const, error: "You cannot switch yourself off." };
        }
        const wasSigner = before.active && before.notifyOnSign;
        const willBeSigner = input.active && input.notifyOnSign;
        if (wasSigner && !willBeSigner) {
          const othersCount = await tx.admin.count({ where: { id: { not: id }, active: true, notifyOnSign: true } });
          if (leavesNoSigner({ wasSigner, willBeSigner, othersCount })) return { ok: false as const, error: LAST_SIGNER_MESSAGE };
        }

        await tx.admin.update({
          where: { id },
          data: {
            name: input.name,
            email: input.email,
            active: input.active,
            notifyOnSign: input.notifyOnSign,
            notifyOnQuestion: input.notifyOnQuestion,
          },
        });
        // Someone who is switched off is signed out everywhere at once.
        if (before.active && !input.active) await tx.session.deleteMany({ where: { adminId: id } });

        const changes: Record<string, { from: unknown; to: unknown }> = {};
        const track = <K extends keyof AdminInput>(key: K, from: AdminInput[K]) => {
          if (from !== input[key]) changes[key] = { from, to: input[key] };
        };
        track("name", before.name);
        track("email", before.email);
        track("active", before.active);
        track("notifyOnSign", before.notifyOnSign);
        track("notifyOnQuestion", before.notifyOnQuestion);
        if (Object.keys(changes).length > 0) {
          await writeAudit(tx, {
            actor: actor.email, action: "admin.updated", entityType: "Admin", entityId: id,
            detail: changes as Prisma.InputJsonValue, ip: actor.ip ?? null,
          });
        }
        return { ok: true as const, value: null };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 20_000 },
    );
  } catch (e) {
    if (isUniqueError(e)) return { ok: false, error: "An admin with this email already exists." };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") {
      return { ok: false, error: "Someone else changed the team at the same moment. Please try again." };
    }
    throw e;
  }
}
