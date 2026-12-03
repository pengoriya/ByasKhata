import test from "node:test";
import assert from "node:assert/strict";
import { makeLoanCsvTemplate, parseLoanCsv } from "../loans-csv.mjs";

const headers = "loan_ref,borrower_name,phone,principal,annual_rate,compounding,start_date,item_type,gross_weight_g,net_weight_g,purity,assessed_value,valuation_date";

test("groups collateral rows into one loan and rounds currency", () => {
  const csv = [
    headers,
    "L-1,Asha,123,10000.129,12,monthly,2025-01-01,Necklace,20,18,22K,15000.129,2025-01-01",
    "L-1,Asha,123,10000.129,12,monthly,2025-01-01,Ring,5,4,18K,3000,2025-01-01",
  ].join("\n");

  const [loan] = parseLoanCsv(csv);
  assert.equal(loan.loan.principal, 10000.13);
  assert.equal(loan.collateralItems.length, 2);
  assert.equal(loan.collateralItems[0].assessed_value, 15000.13);
});

test("rejects inconsistent repeated loan details and invalid collateral weights", () => {
  const inconsistent = [
    headers,
    "L-1,Asha,123,10000,12,monthly,2025-01-01,Necklace,20,18,22K,15000,2025-01-01",
    "L-1,Asha,123,12000,12,monthly,2025-01-01,Ring,5,4,18K,3000,2025-01-01",
  ].join("\n");
  assert.throws(() => parseLoanCsv(inconsistent), /loan details do not match/);

  const invalidWeight = [
    headers,
    "L-2,Asha,123,10000,12,monthly,2025-01-01,Necklace,10,12,22K,15000,2025-01-01",
  ].join("\n");
  assert.throws(() => parseLoanCsv(invalidWeight), /net gold weight cannot exceed gross weight/);
});

test("creates a header-only spreadsheet template", () => {
  assert.ok(makeLoanCsvTemplate().startsWith(`${headers}\r\n`));
  assert.throws(() => parseLoanCsv(makeLoanCsvTemplate()), /at least one pledged gold item/);
});
