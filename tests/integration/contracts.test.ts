import assert from 'node:assert/strict';
import test from 'node:test';
import { businessDate, indiaDay, period } from '../../shared/contracts/date';
import { formatPaise, parsePaise } from '../../shared/contracts/money';
import { errorStatus, page, pageInput } from '../../shared/contracts/http';
import { requestContext } from '../../shared/server/request';

test('decimal scale, exact sums, signs, bounds and JSON transport', () => {
  for (const value of ['', ' ', '.1', '1.', '1e2', '0.001', 'NaN', '1000000000000', '1,000']) {
    assert.throws(() => parsePaise(value));
  }
  for (const value of ['0.01', '-0.05', '999999999999.99']) {
    assert.equal(formatPaise(parsePaise(value)), value);
  }
  assert.equal(formatPaise(parsePaise('-0')), '0.00');
  assert.equal(JSON.stringify(formatPaise(parsePaise('0.1') + parsePaise('0.20'))), '"0.30"');
  assert.equal(formatPaise(parsePaise('999999999999.99') + BigInt(1)), '1000000000000.00');
});

test('calendar validity, India rollover and half-open periods', () => {
  for (const value of ['', '2025-02-29', '2024-04-31', '2025-1-1', '0000-01-01', '2025-01-01Z']) {
    assert.throws(() => businessDate(value));
  }
  assert.equal(businessDate('2024-02-29'), '2024-02-29');
  assert.equal(indiaDay(new Date('2025-12-31T18:29:59Z')), '2025-12-31');
  assert.equal(indiaDay(new Date('2025-12-31T18:30:00Z')), '2026-01-01');
  assert.throws(() => period('2026-01-01', '2026-01-01'));
});

test('bounded pages and independent attempt IDs for one intent', () => {
  assert.equal(pageInput.parse({}).limit, 25);
  for (const limit of [0, 101, 2.5, '']) assert.throws(() => pageInput.parse({ limit }));
  const headers = new Headers({ 'Idempotency-Key': 'same', 'X-Request-ID': 'untrusted' });
  const first = requestContext(headers, true);
  const second = requestContext(headers, true);
  assert.notEqual(first.requestId, 'untrusted');
  assert.notEqual(first.requestId, second.requestId);
  assert.equal(first.key, second.key);
  assert.equal(first.responseHeaders['X-Request-ID'], first.requestId);
  assert.throws(() => requestContext(new Headers(), true));
  assert.equal(errorStatus.KEY_REUSED, 409);
  const meta = { requestId: first.requestId, asOf: new Date(0).toISOString() };
  assert.equal(page([], meta, null).meta.hasMore, false);
  assert.equal(page(['x'], meta, 'next').meta.hasMore, true);
});
