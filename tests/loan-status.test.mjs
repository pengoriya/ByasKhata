import test from "node:test";
import assert from "node:assert/strict";
import { closeLoanIfSettled } from "../loan-status.mjs";

test("closes a loan at full payment without removing its record", () => {
  const loan = { id: "loan-1", payments: [{ amount: 1100 }] };

  const closed = closeLoanIfSettled(loan, 0, "2026-12-03", "2026-12-03T10:00:00.000Z");

  assert.equal(closed, true);
  assert.equal(loan.closed_date, "2026-12-03");
  assert.equal(loan.closed_at, "2026-12-03T10:00:00.000Z");
  assert.equal(loan.payments.length, 1);
});

test("keeps a loan open when a balance remains", () => {
  const loan = { id: "loan-2" };

  assert.equal(closeLoanIfSettled(loan, 0.01, "2026-12-03", "2026-12-03T10:00:00.000Z"), false);
  assert.equal(loan.closed_date, undefined);
});