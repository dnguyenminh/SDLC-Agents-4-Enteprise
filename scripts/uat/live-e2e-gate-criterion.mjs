// SA4E-445 — ONE criterion of the gate report.
//
// A criterion is either PASS, FAIL or SKIP (the regression gate is skipped
// outside the `full` mode). The `skipped` flag is explicit — a skipped
// criterion must never look like a check that passed.
export function criterion(id, label, pass, detail, skipped = false) {
  return { id, label, pass, detail, ...(skipped ? { skipped: true } : {}) };
}
