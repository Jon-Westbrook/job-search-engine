import { test } from 'node:test';
import { validateViews } from '../src/server/saved-views.ts';
import { postedTooOld } from '../src/shared/app.ts';
import assert from 'node:assert/strict';
import { decisionOf } from '../src/shared/decision.ts';
import { SOURCE_CHANNELS, SOURCE_CHANNEL_KEYS, isSourceChannel } from '../src/shared/channels.ts';
import type { JobListItem } from '../src/shared/types.ts';

type Fields = Pick<JobListItem, 'blocked' | 'rule_blocked' | 'applied' | 'closed' | 'verdict'>;
const fresh: Fields = { blocked: null, rule_blocked: false, applied: null, closed: null, verdict: null };

function job(id: number, patch: Partial<JobListItem>): JobListItem {
  return { ...fresh, id, title: 'Designer', url: 'https://example.org/jobs/1', company: 'Acme', location: null, arrangement: null, channels: ['linkedin'], posted_at: null, posted_estimated: false, pay: null, score: null, confidence: null, mode: null, weight_version: null, tn_label: null, direct_tier: 0, direct_label: 'None', flags: [], missing: [], target: null, asked: null, possible_duplicate: false, source_count: 1, first_seen: '', last_seen: '', band: 'unscored', ...patch } as JobListItem;
}

test('each job has one canonical decision', () => {
  assert.equal(decisionOf(fresh), 'undecided');
  assert.equal(decisionOf({ ...fresh, verdict: 'bad' }), 'not_interested');
  assert.equal(decisionOf({ ...fresh, verdict: 'maybe' }), 'undecided');
  assert.equal(decisionOf({ ...fresh, closed: { at: 'x', reason: 'y' } }), 'not_available');
  assert.equal(decisionOf({ ...fresh, applied: { date: null, reason: 'z', status: 'applied' } }), 'applied');
  assert.equal(decisionOf({ ...fresh, verdict: 'bad', applied: { date: null, reason: 'z', status: 'applied' } }), 'applied');
  assert.equal(decisionOf({ ...fresh, blocked: { at: 'x', reason: 'y' }, verdict: 'bad' }), 'blocked');
});

test('the four channel names come from one list that covers every provider', () => {
  for (const provider of ['linkedin', 'greenhouse', 'ashby', 'jibe', 'workday']) assert.ok(isSourceChannel(provider), provider);
  assert.equal(SOURCE_CHANNELS.linkedin, 'LinkedIn email');
  assert.deepEqual(SOURCE_CHANNEL_KEYS, ['linkedin', 'greenhouse', 'ashby', 'jibe', 'workday']);
  assert.equal(isSourceChannel('indeed'), false);
});

test('saved views keep a name, a filter, and short search text, and refuse the rest', () => {
  assert.deepEqual(validateViews([{ name: ' Omnicom ', filter: 'targets', q: 'omnicom' }]), [{ name: 'Omnicom', filter: 'targets', q: 'omnicom' }]);
  assert.throws(() => validateViews([{ name: '', filter: 'targets', q: '' }]));
  assert.throws(() => validateViews('nope'));
});

test('a posting with a stated date older than seven days is not stored, and an undated one is', () => {
  const now = '2026-11-08T00:00:00.000Z';
  assert.equal(postedTooOld('2026-10-20', now), true);
  assert.equal(postedTooOld('2026-11-05', now), false);
  assert.equal(postedTooOld(null, now), false);
});
