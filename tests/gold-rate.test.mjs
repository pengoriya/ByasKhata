import test from "node:test";
import assert from "node:assert/strict";
import { calculateGoldValue, parsePurityFraction } from "../gold-rate.mjs";

test("parses karat, percentage, and fineness purity values", () => {
  assert.ok(Math.abs(parsePurityFraction("22K") - 22 / 24) < 1e-12);
  assert.ok(Math.abs(parsePurityFraction("91.6%") - 0.916) < 1e-12);
  assert.ok(Math.abs(parsePurityFraction("916") - 0.916) < 1e-12);
});

test("calculates estimated collateral value using net weight and purity", () => {
  assert.equal(calculateGoldValue(10, "22K", 7000), 10 * (22 / 24) * 7000);
});

test("rejects unsupported purity and non-positive weights or rates", () => {
  assert.throws(() => parsePurityFraction("gold"), /Enter purity/);
  assert.throws(() => calculateGoldValue(0, "22K", 7000), /positive numbers/);
  assert.throws(() => calculateGoldValue(10, "25K", 7000), /cannot exceed 24K/);
});