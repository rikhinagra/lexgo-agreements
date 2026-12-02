/**
 * True when a change would leave nobody active who is told about signings.
 * `othersCount` is the number of other active admins who have that tick.
 */
export function leavesNoSigner(input: { wasSigner: boolean; willBeSigner: boolean; othersCount: number }): boolean {
  return input.wasSigner && !input.willBeSigner && input.othersCount === 0;
}
