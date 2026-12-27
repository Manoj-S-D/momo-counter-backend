export const PAYMENT_MODES = ['Cash', 'UPI', 'Swiggy'];

const indiaDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getBusinessDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(indiaDateFormatter.formatToParts(date).map(({ type, value: part }) => [type, part]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function getBusinessDateRange(value = new Date()) {
  const date = getBusinessDate(value);
  const startDate = new Date(`${date}T00:00:00+05:30`);
  return {
    date,
    start: startDate.toISOString(),
    end: new Date(startDate.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  };
}

export function emptyDailySummary(modes = PAYMENT_MODES) {
  return Object.fromEntries(modes.map((mode) => [mode, { amount: 0, count: 0 }]));
}

export function dailySummaryFromRows(rows, modes = PAYMENT_MODES) {
  const summary = emptyDailySummary(modes);
  for (const row of rows) {
    if (!modes.includes(row.payment_mode)) continue;
    summary[row.payment_mode] = {
      amount: Number(row.total) || 0,
      count: Number(row.bill_count) || 0,
    };
  }
  return summary;
}

export function addSaleToDailySummary(summary, sale, modes = PAYMENT_MODES) {
  if (!modes.includes(sale.paymentMode)) return summary;
  const next = { ...emptyDailySummary(modes), ...summary };
  const current = next[sale.paymentMode] || { amount: 0, count: 0 };
  next[sale.paymentMode] = {
    amount: current.amount + Number(sale.total || 0),
    count: current.count + 1,
  };
  return next;
}
