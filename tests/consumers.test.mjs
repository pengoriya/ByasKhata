import test from "node:test";
import assert from "node:assert/strict";
import { groupLoansByConsumer, paginateConsumers } from "../consumers.mjs";

test("groups repeat loans for a consumer despite name and phone formatting", () => {
  const loans = [
    { id: "loan-1", borrower_name: "Asha Rao", phone: "+91 98765-43210" },
    { id: "loan-2", borrower_name: "  asha   rao ", phone: "919876543210" },
  ];

  const groups = groupLoansByConsumer(loans);

  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].loans.map((loan) => loan.id), ["loan-1", "loan-2"]);
});

test("keeps consumers with different phone numbers separate", () => {
  const groups = groupLoansByConsumer([
    { id: "loan-1", borrower_name: "Asha Rao", phone: "9876543210" },
    { id: "loan-2", borrower_name: "Asha Rao", phone: "9876543211" },
  ]);

  assert.equal(groups.length, 2);
});

test("paginates consumers in pages of 25 and clamps an out-of-range page", () => {
  const consumers = Array.from({ length: 26 }, (_, index) => ({ id: `consumer-${index + 1}` }));

  const firstPage = paginateConsumers(consumers, 1);
  const secondPage = paginateConsumers(consumers, 2);
  const clampedPage = paginateConsumers(consumers.slice(0, 3), 2);

  assert.equal(firstPage.items.length, 25);
  assert.equal(firstPage.pageCount, 2);
  assert.equal(secondPage.items.length, 1);
  assert.equal(secondPage.startIndex, 25);
  assert.equal(clampedPage.page, 1);
  assert.deepEqual(clampedPage.items, consumers.slice(0, 3));
});