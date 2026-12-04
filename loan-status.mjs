export function closeLoanIfSettled(loan, remainingBalance, paymentDate, closedAt) {
  if (remainingBalance > 0) {
    return false;
  }

  loan.closed_date = paymentDate;
  loan.closed_at = closedAt;
  return true;
}