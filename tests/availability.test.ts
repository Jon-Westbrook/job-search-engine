import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, openDatabase } from '../src/server/db/index.ts';
import { refreshAvailability } from '../src/server/jobs/availability.ts';
import { availabilitySignal } from '../src/web/availability.ts';

function freshDb() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

function addJob(db: ReturnType<typeof freshDb>, url: string) {
  return Number(db.prepare(
    `INSERT INTO jobs (canonical_url, title, first_seen, last_seen, created_at)
     VALUES (?, 'Designer', 'now', 'now', 'now')`,
  ).run(url).lastInsertRowid);
}

test('availability refresh verifies supported listings, closes only confirmed removals, and leaves ambiguity unknown', async () => {
  const db = freshDb();
  const openId = addJob(db, 'https://boards.greenhouse.io/acme/jobs/1');
  const closedId = addJob(db, 'https://jobs.ashbyhq.com/acme/2');
  const unknownId = addJob(db, 'https://jobs.lever.co/acme/3');
  addJob(db, 'https://www.linkedin.com/jobs/view/4');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/1')) return new Response('<div id="app_body">Role details</div>', { status: 200 });
    if (url.includes('/2')) return new Response('Not found', { status: 404 });
    return new Response('Try again later', { status: 503 });
  }) as typeof fetch;

  try {
    const result = await refreshAvailability(db, '2026-12-02T12:00:00.000Z');
    assert.deepEqual(result, { checked: 3, open: 1, closed: 1, uncertain: 1, skipped: 1 });
    const statuses = db.prepare('SELECT id, availability_status, closed_at FROM jobs ORDER BY id').all() as Array<{ id: number; availability_status: string; closed_at: string | null }>;
    assert.equal(statuses.find((row) => row.id === openId)?.availability_status, 'open');
    assert.equal(statuses.find((row) => row.id === closedId)?.availability_status, 'closed');
    assert.ok(statuses.find((row) => row.id === closedId)?.closed_at);
    assert.equal(statuses.find((row) => row.id === unknownId)?.availability_status, 'unknown');
    assert.equal(statuses[3]?.availability_status, 'unknown');
    assert.equal(statuses[3]?.closed_at, null);
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test('availability signals are green only for a recent verified open listing', () => {
  const now = new Date().toISOString();
  assert.equal(availabilitySignal({ availability_status: 'open', availability_checked_at: now, posted_at: null }).tone, 'green');
  assert.equal(availabilitySignal({ availability_status: 'open', availability_checked_at: '2020-01-01T00:00:00Z', posted_at: now }).tone, 'yel');
  assert.equal(availabilitySignal({ availability_status: 'unknown', availability_checked_at: null, posted_at: now }).tone, 'yel');
  assert.equal(availabilitySignal({ availability_status: 'closed', availability_checked_at: now, posted_at: now }).tone, 'red');
});
