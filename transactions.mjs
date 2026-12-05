const DAY_IN_MS = 24 * 60 * 60 * 1000;

function parseDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid date: ${value}`);
  }
  return date;
}

function addMonthsClamped(date, months) {
  const monthIndex = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

export function buildConsumerTransactions(loans) {
  return loans.flatMap((loan) => [
    {
      id: `given:${loan.id}`,
      type: "given",
      date: loan.start_date,
      amount: Number(loan.principal),
      createdAt: loan.created_at ?? "",
      loan,
      photos: loan.slip_photos ?? loan.slip_photo,
    },
    ...(loan.payments ?? []).map((payment, index) => ({
      id: `got:${payment.id ?? `${loan.id}:${index}`}`,
      type: "got",
      date: payment.payment_date,
      amount: Number(payment.amount),
      createdAt: payment.created_at ?? "",
      loan,
      payment,
      photos: payment.slip_photos ?? payment.slip_photo,
    })),
  ]).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export function formatElapsedDuration(fromDate, toDate) {
  const start = parseDate(fromDate);
  const end = parseDate(toDate);
  if (start > end) {
    throw new RangeError("The start date must not be after the end date.");
  }

  let totalMonths = (end.getUTCFullYear() - start.getUTCFullYear()) * 12
    + end.getUTCMonth() - start.getUTCMonth();
  if (addMonthsClamped(start, totalMonths) > end) {
    totalMonths -= 1;
  }
  const monthAnchor = addMonthsClamped(start, totalMonths);
  const days = Math.round((end - monthAnchor) / DAY_IN_MS);
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const parts = [];

  if (years > 0) parts.push(`${years} ${years === 1 ? "year" : "years"}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? "month" : "months"}`);
  if (days > 0 || parts.length === 0) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  return parts.join(", ");
}
