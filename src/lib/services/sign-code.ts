import { prisma } from "../db/client";
import { CODE_LIFETIME_MINUTES, CODE_MAX_WRONG_TRIES, codeMatches, generateCode, hashCode } from "../sign-code";
import type { ServiceResult } from "./mou";

/** Makes and stores a fresh code. Older codes for the same MOU stop working. Returns the plain code once. */
export async function createSignCode(
  mou: { id: string; clientEmail: string },
  ip: string | null,
  now = new Date(),
): Promise<{ id: string; code: string }> {
  const code = generateCode();
  const id = await prisma.$transaction(async (tx) => {
    await tx.signCode.updateMany({ where: { mouId: mou.id, usedAt: null }, data: { usedAt: now } });
    const row = await tx.signCode.create({
      data: {
        mouId: mou.id,
        codeHash: hashCode(mou.id, code),
        sentTo: mou.clientEmail,
        expiresAt: new Date(now.getTime() + CODE_LIFETIME_MINUTES * 60_000),
        ip,
      },
    });
    return row.id;
  });
  return { id, code };
}

export const WRONG_CODE_MESSAGE = "That code is not right. Please check it and try again.";
export const NO_CODE_MESSAGE = "Please ask for a new code. The old one has run out.";

/**
 * Checks the typed code. Every wrong try is counted first, so guesses cannot be made in parallel.
 * On success it returns the code row id. The signing step then uses it up inside its own transaction.
 */
export async function checkSignCode(
  mouId: string,
  typed: string,
  now = new Date(),
): Promise<ServiceResult<{ codeId: string }>> {
  const row = await prisma.signCode.findFirst({
    where: { mouId, usedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
  });
  if (!row) return { ok: false, error: NO_CODE_MESSAGE };
  if (row.attempts >= CODE_MAX_WRONG_TRIES) return { ok: false, error: "Too many wrong tries. Please ask for a new code." };

  // Count this try before looking at it. Only a try that fits under the limit goes on.
  const counted = await prisma.signCode.updateMany({
    where: { id: row.id, usedAt: null, attempts: { lt: CODE_MAX_WRONG_TRIES } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count !== 1) return { ok: false, error: "Too many wrong tries. Please ask for a new code." };

  if (!codeMatches(mouId, typed, row.codeHash)) return { ok: false, error: WRONG_CODE_MESSAGE };
  return { ok: true, value: { codeId: row.id } };
}
