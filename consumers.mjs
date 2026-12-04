export function groupLoansByConsumer(loans) {
  const groups = new Map();
  for (const loan of loans) {
    const name = loan.borrower_name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
    const phone = (loan.phone ?? "").replace(/\D/g, "");
    const key = JSON.stringify([name, phone]);
    if (!groups.has(key)) {
      groups.set(key, { key, borrower_name: loan.borrower_name, phone: loan.phone ?? "", loans: [] });
    }
    groups.get(key).loans.push(loan);
  }
  return [...groups.values()];
}

export function paginateConsumers(consumers, requestedPage, pageSize = 25) {
  const pageCount = Math.ceil(consumers.length / pageSize);
  const page = Math.max(1, Math.min(requestedPage, pageCount || 1));
  const startIndex = (page - 1) * pageSize;
  return {
    items: consumers.slice(startIndex, startIndex + pageSize),
    page,
    pageCount,
    startIndex,
  };
}