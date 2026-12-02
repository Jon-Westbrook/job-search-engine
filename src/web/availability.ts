import type { JobListItem } from '../shared/types.ts';

export function availabilitySignal(job: Pick<JobListItem, 'availability_status' | 'availability_checked_at' | 'posted_at'>): { label: string; tone: string } {
  if (job.availability_status === 'closed') return { label: 'Closed', tone: 'red' };
  const checked = job.availability_checked_at ? Date.parse(job.availability_checked_at) : 0;
  const now = Date.now();
  const recentlyChecked = checked > 0 && now - checked < 14 * 24 * 60 * 60 * 1000;
  if (job.availability_status === 'open' && recentlyChecked) return { label: 'Verified open', tone: 'green' };
  return { label: 'Needs a check', tone: 'yel' };
}
