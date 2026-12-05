const DAY_IN_MS = 24 * 60 * 60 * 1000;

function toDateKey(value) {
  if (typeof value === "string") {
    return value;
  }

  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid date: ${value}`);
  }
  return date;
}

function yearFraction(from, to) {
  let cursor = from;
  let fraction = 0;

  while (cursor < to) {
    const year = cursor.getUTCFullYear();
    const nextYear = Date.UTC(year + 1, 0, 1);
    const segmentEnd = Math.min(to.getTime(), nextYear);
    const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_IN_MS;
    fraction += (segmentEnd - cursor.getTime()) / DAY_IN_MS / daysInYear;
    cursor = new Date(segmentEnd);
  }

  return fraction;
}

function roundMoney(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function calculateBalance(account, asOf = new Date()) {
  const principal = Number(account.principal);
  const annualRate = Number(account.annualRate);
  const periodsPerYear = account.compounding === "monthly" ? 12 : 1;
  const start = parseDate(account.startDate);
  const end = parseDate(toDateKey(asOf));

  if (!Number.isFinite(principal) || principal < 0 || !Number.isFinite(annualRate) || annualRate < 0) {
    throw new TypeError("Principal and annual interest rate must be non-negative numbers.");
  }
  if (account.compounding !== "monthly" && account.compounding !== "yearly") {
    throw new TypeError("Compounding must be monthly or yearly.");
  }

  let balance = principal;
  let lastDate = start;
  const payments = [...(account.payments ?? [])]
    .filter((payment) => parseDate(payment.date) <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const events = [
    ...payments.map((payment) => ({ date: parseDate(payment.date), amount: Number(payment.amount) })),
    { date: end, amount: 0 },
  ].sort((a, b) => a.date - b.date);

  for (const event of events) {
    if (event.date < start || event.date < lastDate) {
      continue;
    }

    const elapsedPeriods = yearFraction(lastDate, event.date) * periodsPerYear;
    const periodRate = annualRate / 100 / periodsPerYear;
    balance *= (1 + periodRate) ** elapsedPeriods;

    if (event.amount > 0) {
      balance -= event.amount;
    }
    lastDate = event.date;
  }

  return roundMoney(Math.max(0, balance));
}

export function calculateInterestEarned(account, asOf = new Date()) {
  const endDate = toDateKey(asOf);
  const payments = (account.payments ?? [])
    .filter((payment) => payment.date <= endDate)
    .reduce((total, payment) => total + Number(payment.amount), 0);
  const balance = calculateBalance(account, endDate);
  return roundMoney(Math.max(0, balance + payments - Number(account.principal)));
}

export function staysWithinBalance(account, candidatePayment) {
  const payments = [...(account.payments ?? []), candidatePayment]
    .sort((a, b) => a.date.localeCompare(b.date));
  const recordedPayments = [];

  for (const payment of payments) {
    const availableBalance = calculateBalance(
      { ...account, payments: recordedPayments },
      payment.date,
    );
    if (Number(payment.amount) > availableBalance + 0.005) {
      return false;
    }
    recordedPayments.push(payment);
  }
  return true;
}

export function todayDateString() {
  return toDateKey(new Date());
}

export function roundCurrency(amount) {
  return roundMoney(amount);
}
