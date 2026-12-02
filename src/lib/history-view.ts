import { actionLabel, formatDateTime } from "./format";

/** One history line, already turned into plain text so it can go to the browser as it is. */
export type HistoryItem = { id: string; label: string; actor: string; when: string };

export function toHistoryItem(row: { id: string; action: string; actor: string; createdAt: Date }): HistoryItem {
  return { id: row.id, label: actionLabel(row.action), actor: row.actor, when: formatDateTime(row.createdAt) };
}
