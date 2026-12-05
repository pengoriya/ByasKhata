import test from "node:test";
import assert from "node:assert/strict";
import { buildConsumerTransactions, formatElapsedDuration } from "../transactions.mjs";

test("builds and sorts one transaction per loan issue and repayment", () => {
  const loan = {
    id: "loan-1",
    start_date: "2026-01-01",
    principal: 10000,
    payments: [
      { id: "payment-1", payment_date: "2026-02-01", amount: 2000 },
      { id: "payment-2", payment_date: "2026-03-01", amount: 1500 },
    ],
  };

  const transactions = buildConsumerTransactions([loan]);

  assert.deepEqual(transactions.map(({ type, date, amount }) => ({ type, date, amount })), [
    { type: "got", date: "2026-03-01", amount: 1500 },
    { type: "got", date: "2026-02-01", amount: 2000 },
    { type: "given", date: "2026-01-01", amount: 10000 },
  ]);
});

test("formats elapsed time in calendar years, months, and days", () => {
  assert.equal(formatElapsedDuration("2024-02-29", "2025-02-28"), "1 year");
  assert.equal(formatElapsedDuration("2026-01-31", "2026-03-01"), "1 month, 1 day");
  assert.equal(formatElapsedDuration("2026-12-05", "2026-12-05"), "0 days");
});
