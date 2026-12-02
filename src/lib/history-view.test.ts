import { describe, expect, it } from "vitest";
import { toHistoryItem } from "./history-view";

describe("toHistoryItem", () => {
  it("turns a row into plain text with a Pacific time stamp", () => {
    const item = toHistoryItem({ id: "a1", action: "mou.signed", actor: "client", createdAt: new Date("2026-12-02T03:58:00Z") });
    expect(item).toEqual({ id: "a1", label: "Client signed the MOU", actor: "client", when: "Dec 1, 2026, 7:58 PM" });
  });
  it("keeps an unknown action readable", () => {
    expect(toHistoryItem({ id: "b", action: "invoice.draft_made", actor: "system", createdAt: new Date() }).label).toBe("invoice draft made");
  });
});
