import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, openDatabase, type Db } from '../src/server/db/index.ts';
import { parseLinkedInAlert } from '../src/server/ingest/linkedin.ts';
import { upsertPosting } from '../src/server/ingest/store.ts';
import { groupNewPostings } from '../src/server/grouping.ts';
import { APPLICATION_STATUSES, createApplication, updateApplicationStatus } from '../src/server/applications.ts';
import { listJobs } from '../src/server/jobs/read.ts';
import { fixtureMessages } from './support/fixtures.ts';

const NOW = '2026-10-28T20:00:00.000Z';
const LATER = '2026-10-29T09:00:00.000Z';

function oneJob(): { db: Db; jobId: number } {
  const db = openDatabase(':memory:');
  migrate(db);
  const [posting] = parseLinkedInAlert(fixtureMessages('single-job-posted-on')[0]!).postings;
  assert.ok(posting);
  upsertPosting(db, posting, NOW, 'linkedin-alert-v1');
  groupNewPostings(db, {}, NOW);
  const job = db.prepare('SELECT id, title, company FROM jobs ORDER BY id LIMIT 1').get() as { id: number; title: string; company: string };
  return { db, jobId: job.id };
}

test('application statuses contain outcomes only, without the retired Saved stage', () => {
  assert.deepEqual(APPLICATION_STATUSES, ['applied', 'interviewing', 'rejected', 'offer']);
});

test('application outcomes leave the Inbox queue and retain the original applied date', () => {
  const { db, jobId } = oneJob();
  const job = db.prepare('SELECT title, company, canonical_url FROM jobs WHERE id = ?').get(jobId) as { title: string; company: string; canonical_url: string };
  const appId = createApplication(db, { company: job.company, title: job.title, source_url: job.canonical_url, status: 'applied' }, 'manual', { jobId, nowIso: LATER });
  let item = listJobs(db, { filter: 'all', direct: 'any', sort: 'score' }).items[0]!;
  assert.equal(item.applied?.status, 'applied');
  assert.equal(listJobs(db, { filter: 'undecided', direct: 'any', sort: 'score' }).items.length, 0);

  updateApplicationStatus(db, appId, 'interviewing', null, '2026-11-02T09:00:00.000Z');
  item = listJobs(db, { filter: 'all', direct: 'any', sort: 'score' }).items[0]!;
  assert.equal(item.applied?.status, 'interviewing');
  assert.equal(item.applied?.date, LATER);
  const row = db.prepare('SELECT applied_at, stage FROM applications WHERE id = ?').get(appId) as { applied_at: string; stage: string };
  assert.equal(row.applied_at, LATER);
  assert.equal(row.stage, 'tracked');
  db.close();
});
