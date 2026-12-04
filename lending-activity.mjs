export function getDailyLending(loans, date) {
  const dailyLoans = loans.filter((loan) => loan.start_date === date);
  const totalPrincipal = dailyLoans.reduce((total, loan) => total + Number(loan.principal), 0);

  return {
    loans: dailyLoans,
    totalPrincipal: Math.round((totalPrincipal + Number.EPSILON) * 100) / 100,
  };
}