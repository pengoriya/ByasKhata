import test from "node:test";
import assert from "node:assert/strict";
import { calculateBalance, calculateInterestEarned } from "../interest.mjs";

const dayAfterYearStart = "2025-01-01";
const oneYearLater = "2026-01-01";

test("calculates a year's monthly-compounded interest", () => {
  const result = calculateBalance({
    principal: 12000,
    annualRate: 12,
    compounding: "monthly",
    startDate: dayAfterYearStart,
    payments: [],
  }, oneYearLater);

  assert.equal(result, 13521.9);
});

test("calculates yearly compounding over a leap year", () => {
  const result = calculateBalance({
    principal: 10000,
    annualRate: 10,
    compounding: "yearly",
    startDate: "2024-01-01",
    payments: [],
  }, "2025-01-01");

  assert.equal(result, 11000);
});

test("compounds interest on the remaining balance after a payment", () => {
  const result = calculateBalance({
    principal: 10000,
    annualRate: 12,
    compounding: "yearly",
    startDate: "2025-01-01",
    payments: [{ id: "p1", amount: 5000, date: "2025-07-02" }],
  }, "2026-01-01");

  assert.equal(result, 5907.68);
});

test("counts interest already collected in payments as earned interest", () => {
  const result = calculateInterestEarned({
    principal: 10000,
    annualRate: 12,
    compounding: "yearly",
    startDate: "2025-01-01",
    payments: [{ amount: 5000, date: "2025-07-02" }],
  }, "2026-01-01");

  assert.equal(result, 907.68);
});

test("does not apply payments dated after the calculation date", () => {
  const result = calculateBalance({
    principal: 10000,
    annualRate: 0,
    compounding: "monthly",
    startDate: "2025-01-01",
    payments: [{ id: "p1", amount: 1000, date: "2025-06-01" }],
  }, "2025-05-01");

  assert.equal(result, 10000);
});
