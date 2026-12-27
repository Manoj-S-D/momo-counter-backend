import test from 'node:test';
import assert from 'node:assert/strict';
import { addSaleToDailySummary, dailySummaryFromRows, emptyDailySummary, getBusinessDate, getBusinessDateRange } from '../src/utils/posMetrics.js';

test('business day follows India time at midnight boundaries', () => {
  assert.equal(getBusinessDate('2026-12-18T18:29:59.000Z'), '2026-12-18');
  assert.equal(getBusinessDate('2026-12-18T18:30:00.000Z'), '2026-12-19');
  assert.equal(getBusinessDate('2026-12-19T20:00:00.000Z'), '2026-12-20');
});

test('business-day query range is the India calendar day expressed in UTC', () => {
  assert.deepEqual(getBusinessDateRange('2026-12-19T12:00:00.000Z'), {
    date: '2026-12-19',
    start: '2026-12-18T18:30:00.000Z',
    end: '2026-12-19T18:30:00.000Z',
  });
});

test('daily summaries track bills and amounts separately by payment mode', () => {
  const serverSummary = dailySummaryFromRows([
    { payment_mode: 'Cash', bill_count: '3', total: '240' },
    { payment_mode: 'UPI', bill_count: '2', total: '160.5' },
  ]);
  const next = addSaleToDailySummary(serverSummary, { paymentMode: 'Swiggy', total: 85 });
  assert.deepEqual(next, {
    Cash: { count: 3, amount: 240 },
    UPI: { count: 2, amount: 160.5 },
    Swiggy: { count: 1, amount: 85 },
  });
  assert.deepEqual(serverSummary.Swiggy, emptyDailySummary().Swiggy);
});

test('configured shop payment modes drive daily totals', () => {
  const modes = ['Cash', 'UPI', 'Card', 'Swiggy'];
  const summary = dailySummaryFromRows([
    { payment_mode: 'Card', bill_count: '2', total: '750' },
    { payment_mode: 'Unconfigured', bill_count: '9', total: '999' },
  ], modes);
  const next = addSaleToDailySummary(summary, { paymentMode: 'Swiggy', total: 125 }, modes);
  assert.deepEqual(next, {
    Cash: { amount: 0, count: 0 },
    UPI: { amount: 0, count: 0 },
    Card: { amount: 750, count: 2 },
    Swiggy: { amount: 125, count: 1 },
  });
});
