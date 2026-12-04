import test from "node:test";
import assert from "node:assert/strict";
import { getDailyLending } from "../lending-activity.mjs";

test("summarizes only loans issued on the selected date", () => {
  const loans = [
    { id: "loan-1", start_date: "2026-12-03", principal: 1500.25 },
    { id: "loan-2", start_date: "2026-12-03", principal: 2499.75 },
    { id: "loan-3", start_date: "2026-12-02", principal: 900 },
  ];

  const result = getDailyLending(loans, "2026-12-03");

  assert.deepEqual(result.loans.map((loan) => loan.id), ["loan-1", "loan-2"]);
  assert.equal(result.totalPrincipal, 4000);
});