import type { Db } from '../db/index.ts';
import { HttpError } from '../http/router.ts';
import { createApplication, findApplicationMatch, updateApplicationStatus } from '../applications.ts';
import { closeJob, reopenJob, setVerdict } from './actions.ts';

// The decisions a job can take. Each one is stored against the job id, so every view shows the same state.
export const BATCH_ACTIONS = ['applied', 'not_interested', 'bring_back', 'not_available', 'reopen'] as const;
export type BatchAction = (typeof BATCH_ACTIONS)[number];

export interface DecisionContext {
  db: Db;
  nowIso: () => string;
  scoreVersionOf: (jobId: number) => number | null;
  aliases: Record<string, string>;
}

function jobRow(db: Db, id: number) {
  const job = db
    .prepare('SELECT id, canonical_url, title, company, company_key, title_key, blocked_at, rule_blocked, closed_at FROM jobs WHERE id = ?')
    .get(id) as { id: number; canonical_url: string; title: string; company: string | null; company_key: string | null; title_key: string | null; blocked_at: string | null; rule_blocked: number; closed_at: string | null } | undefined;
  if (!job) throw new HttpError(404, 'Job not found', 'not_found');
  return job;
}

// Applied works from any state; an existing matching application is updated in place.
export function markApplied(ctx: DecisionContext, id: number): void {
  const job = jobRow(ctx.db, id);
  const match = findApplicationMatch(ctx.db, job);
  if (match) {
    updateApplicationStatus(ctx.db, match.application_id, 'applied', null, ctx.nowIso());
    return;
  }
  const applicationId = createApplication(
    ctx.db,
    { company: job.company ?? 'Unknown company', title: job.title, source_url: job.canonical_url, status: 'applied' },
    'manual',
    { jobId: job.id, scoreVersion: ctx.scoreVersionOf(id), nowIso: ctx.nowIso(), aliases: ctx.aliases },
  );
  updateApplicationStatus(ctx.db, applicationId, 'applied', null, ctx.nowIso());
}

export function decide(ctx: DecisionContext, id: number, action: BatchAction): void {
  const now = ctx.nowIso();
  if (action === 'applied') markApplied(ctx, id);
  else if (action === 'not_interested') setVerdict(ctx.db, id, 'bad', [], null, now);
  else if (action === 'bring_back') setVerdict(ctx.db, id, 'maybe', [], null, now);
  else if (action === 'not_available') closeJob(ctx.db, id, 'Marked not available by the owner', now);
  else reopenJob(ctx.db, id, now);
}
