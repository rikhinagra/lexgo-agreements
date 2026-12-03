import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou } from "../validation/mou";
import { editInvoice, ensureInvoices, getInvoiceDetail, markInvoicePaid, voidInvoice } from "./invoices";
import { parseInvoiceEdit } from "../validation/invoice";
import { buildInvoicePdf, invoiceRecipients, sendInvoice } from "./invoice-send";
import { createMou } from "./mou";

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };
// All dates are in 2099, so tests never use up real invoice numbers.
const at = (iso: string) => new Date(`${iso}T20:00:00Z`); // noon in Pacific

async function billable(name: string, start: string, opts: { mode?: "ADVANCE" | "ARREARS"; agents?: string; status?: "SIGNED" | "ACTIVE" | "DRAFT" | "CANCELLED" } = {}) {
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
    const mou = await billable("later", "2099-05-10", { status: "ACTIVE" });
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

describe("an agreement that has not paid yet", () => {
  it("gets only its first invoice, and the next months only after it becomes Active", async () => {
    const mou = await billable("unpaid", "2099-08-10"); // Signed, not Active
    await ensureInvoices(mou.id, at("2099-08-10"));
    expect(await ensureInvoices(mou.id, at("2099-09-01"))).toHaveLength(0);
    expect(await ensureInvoices(mou.id, at("2099-10-15"))).toHaveLength(0);
    expect(await invoicesOf(mou.id)).toHaveLength(1);
    // The first payment makes it Active. The months that were skipped are now made as drafts to check.
    const [first] = await invoicesOf(mou.id);
    await markInvoicePaid(first.id, { email: "zztest-actor@example.com", ip: null });
    const caught = await ensureInvoices(mou.id, at("2099-10-15"));
    expect(caught.map((d) => d.serviceMonth)).toEqual(["2099-09", "2099-10"]);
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

describe("marking paid and voiding", () => {
  const who = { email: "zztest-actor@example.com", ip: null };

  it("paying the first invoice makes the agreement Active and writes a history line", async () => {
    const mou = await billable("pay", "2099-01-05");
    const [d] = await ensureInvoices(mou.id, at("2099-01-05"));
    const r = await markInvoicePaid(d.id, who);
    expect(r.ok && r.value.activated).toBe(true);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(inv.status).toBe("PAID");
    expect(inv.paidAt).not.toBeNull();
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("ACTIVE");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.paid" } })).toBe(1);
    const again = await markInvoicePaid(d.id, who);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toContain("already");
  });

  it("paying a later invoice leaves the agreement as it is", async () => {
    const mou = await billable("pay2", "2099-02-05", { status: "ACTIVE" });
    await ensureInvoices(mou.id, at("2099-02-05"));
    const [feb, mar] = [(await invoicesOf(mou.id))[0], (await ensureInvoices(mou.id, at("2099-03-01")))[0]];
    await markInvoicePaid(feb.id, who);
    const r = await markInvoicePaid(mar.id, who);
    expect(r.ok && r.value.activated).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("ACTIVE");
  });

  it("two people pressing paid at the same moment: one wins", async () => {
    const mou = await billable("pay3", "2099-04-05");
    const [d] = await ensureInvoices(mou.id, at("2099-04-05"));
    const results = await Promise.all([markInvoicePaid(d.id, who), markInvoicePaid(d.id, who)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.paid" } })).toBe(1);
  });

  it("a voided invoice stays void, cannot be paid, and the agreement is not activated", async () => {
    const mou = await billable("void", "2099-05-05");
    const [d] = await ensureInvoices(mou.id, at("2099-05-05"));
    const v = await voidInvoice(d.id, who);
    expect(v.ok).toBe(true);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } })).status).toBe("VOID");
    expect((await markInvoicePaid(d.id, who)).ok).toBe(false);
    expect((await voidInvoice(d.id, who)).ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("SIGNED");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.voided" } })).toBe(1);
  });

  it("a paid invoice cannot be voided", async () => {
    const mou = await billable("paidvoid", "2099-06-05");
    const [d] = await ensureInvoices(mou.id, at("2099-06-05"));
    await markInvoicePaid(d.id, who);
    const r = await voidInvoice(d.id, who);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("paid");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } })).status).toBe("PAID");
  });

  it("an unknown invoice gives a clear error, and detail returns the company", async () => {
    const r = await markInvoicePaid("does-not-exist", who);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("not found");
    const mou = await billable("detail", "2099-07-05");
    const [d] = await ensureInvoices(mou.id, at("2099-07-05"));
    const detail = await getInvoiceDetail(d.id);
    expect(detail?.mou.client.companyName).toBe(TEST_COMPANY_PREFIX + "detail");
    expect(await getInvoiceDetail("nope")).toBeNull();
  });
});

describe("editing a draft invoice", () => {
  const who = { email: "zztest-actor@example.com", ip: null };
  const form = (extra: Record<string, string> = {}) => {
    const r = parseInvoiceEdit(
      { agents: "2", rate: "1800", periodStart: "2099-01-03", periodEnd: "2099-01-31", issueDate: "2099-01-03", dueDate: "2099-01-10", ...extra },
      { year: 2099, month: 1 },
    );
    if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
    return r.value;
  };

  it("saves the changes, works the total out again, and writes a history line with from and to", async () => {
    const mou = await billable("edit1", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    const r = await editInvoice(d.id, form({ agents: "3", rate: "2000", periodStart: "2099-01-01", dueDate: "2099-01-20" }), who);
    expect(r.ok).toBe(true);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(inv.agents).toBe(3);
    expect(inv.rateCents).toBe(200000);
    expect(inv.daysBilled).toBe(31);
    expect(inv.amountCents).toBe(600000); // full month, 3 x 2000
    expect(inv.dueDate.toISOString().slice(0, 10)).toBe("2099-01-20");
    expect(inv.status).toBe("DRAFT");
    expect(inv.number).toBe(d.number);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: mou.id, action: "invoice.edited" } });
    const fields = (log.detail as { changes: { field: string }[] }).changes.map((c) => c.field);
    expect(fields).toEqual(expect.arrayContaining(["People", "Rate per person", "First day", "Due date", "Total"]));
  });

  it("a part month is pro rated the same way as everywhere else", async () => {
    const mou = await billable("edit2", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    await editInvoice(d.id, form({ agents: "1", periodStart: "2099-01-16", periodEnd: "2099-01-31" }), who);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(inv.daysBilled).toBe(16);
    expect(inv.amountCents).toBe(92903); // 1800 x 16 / 31 = 929.03
  });

  it("no change means no change and no history line", async () => {
    const mou = await billable("edit3", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    const r = await editInvoice(d.id, form(), who);
    expect(r.ok && r.value.changes.length).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.edited" } })).toBe(0);
  });

  it("refuses a paid or voided invoice and leaves it untouched", async () => {
    const mou = await billable("edit4", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    await markInvoicePaid(d.id, who);
    const r = await editInvoice(d.id, form({ agents: "9" }), who);
    expect(r.ok).toBe(false);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } })).agents).toBe(2);

    const mou2 = await billable("edit5", "2099-02-03");
    const [d2] = await ensureInvoices(mou2.id, at("2099-02-03"));
    await voidInvoice(d2.id, who);
    expect((await editInvoice(d2.id, form({ agents: "9" }), who)).ok).toBe(false);
    expect((await editInvoice("does-not-exist", form(), who)).ok).toBe(false);
  });

  it("an edit and a payment at the same moment never both win", async () => {
    const mou = await billable("edit6", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    const [edit, pay] = await Promise.all([editInvoice(d.id, form({ agents: "5" }), who), markInvoicePaid(d.id, who)]);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(pay.ok).toBe(true);
    if (edit.ok && edit.value.changes.length > 0) {
      // The edit won the race. It must have happened before the payment, so the draft carries the new numbers.
      expect(inv.agents).toBe(5);
    } else {
      expect(inv.agents).toBe(2);
    }
    expect(inv.status).toBe("PAID");
  });

  it("does not change the agreement itself", async () => {
    const mou = await billable("edit7", "2099-01-03");
    const [d] = await ensureInvoices(mou.id, at("2099-01-03"));
    await editInvoice(d.id, form({ agents: "4", rate: "2500" }), who);
    const m = await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } });
    expect(m.agents).toBe(2);
    expect(m.rateCents).toBe(180000);
  });
});

describe("sending an invoice", () => {
  const who = { email: "zztest-actor@example.com", ip: null };
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_testkey";
    process.env.EMAIL_FROM = "LexGo Agreements <agreements@send.example.com>";
  });
  afterEach(() => vi.unstubAllGlobals());
  function mockFetch(status: number, json: unknown) {
    const fn = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => json });
    vi.stubGlobal("fetch", fn);
    return fn;
  }
  const bodies = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map((c) => JSON.parse(c[1].body));
  async function draftFor(name: string, month: string, cc: string[] = []) {
    const mou = await billable(name, `${month}-05`);
    await prisma.mou.update({ where: { id: mou.id }, data: { ccEmails: cc, signerEmail1: `signer-${name}@example.com`, signerEmail2: `second-${name}@example.com`, signerName: "Maria Lopez" } });
    const [d] = await ensureInvoices(mou.id, at(`${month}-05`));
    return { mou, d };
  }

  it("emails the client with the PDF, marks it Sent, copies the team, and locks editing", async () => {
    const { mou, d } = await draftFor("send1", "2099-01", ["copy@example.com"]);
    const fn = mockFetch(200, { id: "mail-1" });
    const r = await sendInvoice(d.id, who);
    expect(r.ok).toBe(true);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(inv.status).toBe("SENT");
    expect(inv.sentAt).not.toBeNull();
    const all = bodies(fn);
    const client = all.find((b) => b.to.includes("client-send1@example.com"));
    expect(client.cc).toEqual(expect.arrayContaining(["copy@example.com", "signer-send1@example.com", "second-send1@example.com"]));
    expect(client.subject).toContain(d.number);
    expect(client.attachments[0].filename).toBe(`Invoice ${d.number}.pdf`);
    expect(Buffer.from(client.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    for (const t of all.filter((b) => b !== client)) expect(t.attachments).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.sent" } })).toBe(1);
    const parsed = parseInvoiceEdit({ agents: "5", rate: "1800", periodStart: "2099-01-05", periodEnd: "2099-01-31", issueDate: "2099-01-05", dueDate: "2099-01-12" }, { year: 2099, month: 1 });
    if (!parsed.ok) throw new Error("bad form");
    const edit = await editInvoice(d.id, parsed.value, who);
    expect(edit.ok).toBe(false);
  });

  it("sending it again is refused", async () => {
    const { d } = await draftFor("send2", "2099-02");
    mockFetch(200, { id: "mail-1" });
    expect((await sendInvoice(d.id, who)).ok).toBe(true);
    const again = await sendInvoice(d.id, who);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toContain("already been sent");
  });

  it("a failed email puts it back to Draft, writes a history line, and a retry works", async () => {
    const { mou, d } = await draftFor("send3", "2099-03");
    mockFetch(500, { message: "boom" });
    const r = await sendInvoice(d.id, who);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("still a draft");
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: d.id } });
    expect(inv.status).toBe("DRAFT");
    expect(inv.sentAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.email_failed" } })).toBe(1);
    mockFetch(200, { id: "mail-2" });
    expect((await sendInvoice(d.id, who)).ok).toBe(true);
  });

  it("two people pressing send at the same moment: one email to the client", async () => {
    const { d } = await draftFor("send4", "2099-04");
    const fn = mockFetch(200, { id: "mail-1" });
    const results = await Promise.all([sendInvoice(d.id, who), sendInvoice(d.id, who)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const toClient = bodies(fn).filter((b) => b.to.includes("client-send4@example.com"));
    expect(toClient).toHaveLength(1);
  });

  it("a voided or unknown invoice is not sent and nothing goes out", async () => {
    const { d } = await draftFor("send5", "2099-05");
    await voidInvoice(d.id, who);
    const fn = mockFetch(200, { id: "x" });
    const r = await sendInvoice(d.id, who);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("voided");
    expect((await sendInvoice("does-not-exist", who)).ok).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it("the PDF can be made for a draft, and recipients are listed once each", async () => {
    const { d } = await draftFor("send6", "2099-06");
    const detail = await getInvoiceDetail(d.id);
    const pdf = await buildInvoicePdf(detail!);
    expect(Buffer.from(pdf.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(pdf.filename).toBe(`Invoice ${d.number}.pdf`);
    expect(invoiceRecipients({ clientEmail: "A@x.com", ccEmails: ["a@x.com", "b@x.com"], signerEmail1: "B@x.com", signerEmail2: null })).toEqual({ to: "a@x.com", cc: ["b@x.com"] });
  });
});
