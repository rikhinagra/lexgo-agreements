import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou } from "../validation/mou";
import { ensureInvoices } from "./invoices";
import { createMou } from "./mou";

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };
// All dates are in 2099, so tests never use up real invoice numbers.
const at = (iso: string) => new Date(`${iso}T20:00:00Z`); // noon in Pacific

async function billable(name: string, start: string, opts: { mode?: "ADVANCE" | "ARREARS"; agents?: string; status?: "SIGNED" | "DRAFT" | "CANCELLED" } = {}) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: opts.agents ?? "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: opts.mode ?? "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  const { mou } = await createMou(parsed.value, actor);
  await prisma.mou.update({
    where: { id: mou.id },
    data: { status: opts.status ?? "SIGNED", signedAt: at(start), startDate: new Date(`${start}T00:00:00Z`) },
  });
  return mou;
}
const invoicesOf = (mouId: string) => prisma.invoice.findMany({ where: { mouId }, orderBy: { issueDate: "asc" } });

beforeAll(async () => {
  await cleanupTestData();
  await prisma.$queryRaw`select 1`;
});
afterAll(async () => {
  await cleanupTestData();
  await prisma.$disconnect();
});

describe("the first invoice", () => {
  it("is a draft for the part month, with the right number, dates and amount", async () => {
    const mou = await billable("first", "2099-01-03");
    const made = await ensureInvoices(mou.id, at("2099-01-03"));
    expect(made).toHaveLength(1);
    const [inv] = await invoicesOf(mou.id);
    expect(inv.status).toBe("DRAFT");
    expect(inv.kind).toBe("INITIAL");
    expect(inv.number).toMatch(/^INV-2099-01-\d{3}$/);
    expect(inv.daysBilled).toBe(29);
    expect(inv.daysInMonth).toBe(31);
    expect(inv.agents).toBe(2);
    expect(inv.rateCents).toBe(180000);
    expect(inv.amountCents).toBe(336774); // 2 x 1800 x 29 / 31, rounded half up
    expect(inv.periodStart.toISOString().slice(0, 10)).toBe("2099-01-03");
    expect(inv.periodEnd.toISOString().slice(0, 10)).toBe("2099-01-31");
    expect(inv.issueDate.toISOString().slice(0, 10)).toBe("2099-01-03");
    expect(inv.dueDate.toISOString().slice(0, 10)).toBe("2099-01-10");
    expect(inv.sentAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.drafted" } })).toBe(1);
  });

  it("signing on the 1st bills the full month", async () => {
    const mou = await billable("full", "2099-02-01");
    await ensureInvoices(mou.id, at("2099-02-01"));
    const [inv] = await invoicesOf(mou.id);
    expect(inv.daysBilled).toBe(28);
    expect(inv.amountCents).toBe(360000);
  });

  it("running it again, or twice at once, never makes a second invoice", async () => {
    const mou = await billable("twice", "2099-03-05");
    const results = await Promise.all([ensureInvoices(mou.id, at("2099-03-05")), ensureInvoices(mou.id, at("2099-03-05"))]);
    expect(results.flat()).toHaveLength(1);
    expect(await ensureInvoices(mou.id, at("2099-03-05"))).toHaveLength(0);
    expect(await invoicesOf(mou.id)).toHaveLength(1);
  });
});

describe("numbers", () => {
  it("count up for the same month with no gaps, even after a lost race", async () => {
    const a = await billable("num-a", "2099-04-02");
    const b = await billable("num-b", "2099-04-03");
    const c = await billable("num-c", "2099-04-04");
    await Promise.all([ensureInvoices(a.id, at("2099-04-05")), ensureInvoices(a.id, at("2099-04-05"))]);
    await ensureInvoices(b.id, at("2099-04-05"));
    await ensureInvoices(c.id, at("2099-04-05"));
    const all = await prisma.invoice.findMany({ where: { mouId: { in: [a.id, b.id, c.id] } }, orderBy: { number: "asc" } });
    expect(all.map((i) => i.number)).toEqual(["INV-2099-04-001", "INV-2099-04-002", "INV-2099-04-003"]);
    const seq = await prisma.invoiceSequence.findUniqueOrThrow({ where: { yearMonth: "2099-04" } });
    expect(seq.lastValue).toBe(3);
  });
});

describe("later months", () => {
  it("the 1st of the next month makes the next draft, and a missed month is caught up", async () => {
    const mou = await billable("later", "2099-05-10");
    await ensureInvoices(mou.id, at("2099-05-10"));
    expect(await ensureInvoices(mou.id, at("2099-05-31"))).toHaveLength(0);
    const june = await ensureInvoices(mou.id, at("2099-06-01"));
    expect(june).toHaveLength(1);
    expect(june[0].kind).toBe("MONTHLY");
    // Nobody ran it in July, August is checked on the 20th.
    const caught = await ensureInvoices(mou.id, at("2099-08-20"));
    expect(caught.map((d) => d.serviceMonth)).toEqual(["2099-07", "2099-08"]);
    const all = await invoicesOf(mou.id);
    expect(all).toHaveLength(4);
    expect(all.find((i) => i.serviceMonth === 7)?.amountCents).toBe(360000);
  });

  it("a voided month is not made again", async () => {
    const mou = await billable("voided", "2099-09-02");
    await ensureInvoices(mou.id, at("2099-09-02"));
    await prisma.invoice.updateMany({ where: { mouId: mou.id }, data: { status: "VOID", voidedAt: new Date() } });
    expect(await ensureInvoices(mou.id, at("2099-09-20"))).toHaveLength(0);
  });
});

describe("arrears", () => {
  it("bills a month only after it ends", async () => {
    const mou = await billable("arrears", "2099-10-03", { mode: "ARREARS" });
    expect(await ensureInvoices(mou.id, at("2099-10-20"))).toHaveLength(0);
    const made = await ensureInvoices(mou.id, at("2099-11-01"));
    expect(made).toHaveLength(1);
    expect(made[0].serviceMonth).toBe("2099-10");
    const [inv] = await invoicesOf(mou.id);
    expect(inv.issueDate.toISOString().slice(0, 10)).toBe("2099-11-01");
  });
});

describe("what is never billed", () => {
  it("unsigned, cancelled and unknown MOUs get nothing", async () => {
    const draft = await billable("nb-draft", "2099-12-03", { status: "DRAFT" });
    const cancelled = await billable("nb-cancel", "2099-12-03", { status: "CANCELLED" });
    expect(await ensureInvoices(draft.id, at("2099-12-20"))).toHaveLength(0);
    expect(await ensureInvoices(cancelled.id, at("2099-12-20"))).toHaveLength(0);
    expect(await ensureInvoices("does-not-exist", at("2099-12-20"))).toHaveLength(0);
  });
  it("a signed MOU whose start day has not come yet gets nothing", async () => {
    const mou = await billable("future", "2099-12-25");
    expect(await ensureInvoices(mou.id, at("2099-12-10"))).toHaveLength(0);
  });
});
