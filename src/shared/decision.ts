import type { JobListItem } from './types.ts';

// The one decision a job has in the Inbox.
export type Decision = 'undecided' | 'applied' | 'not_interested' | 'not_available' | 'blocked';

// Applied wins, then not available, then not interested. Blocked jobs have no decision.
export function decisionOf(job: Pick<JobListItem, 'blocked' | 'rule_blocked' | 'applied' | 'closed' | 'verdict'>): Decision {
  if (job.blocked || job.rule_blocked) return 'blocked';
  if (job.applied) return 'applied';
  if (job.closed) return 'not_available';
  if (job.verdict === 'bad') return 'not_interested';
  return 'undecided';
}
