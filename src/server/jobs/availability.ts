import type { Db } from '../db/index.ts';
import { closeJob } from './actions.ts';
import { guardedFetch } from '../net/guard.ts';

const ALLOWED_HOSTS = ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.ashbyhq.com', 'jobs.lever.co'];
const MAX_CHECKS = 100;
const TIMEOUT_MS = 8_000;
const CLOSED_COPY = /(?:job|position|role|application).{0,80}(?:no longer available|no longer accepting|has been filled|is closed|has expired)|(?:no longer accepting applications|position has been filled|job has expired)/i;
const OPEN_COPY = /"@type"\s*:\s*"JobPosting"|application\/ld\+json[\s\S]{0,4000}JobPosting|id=["']app_body["']|class=["'][^"']*(?:posting-page|posting-headline|job-posting-title)[^"']*["']/i;

export type AvailabilityResult = { checked: number; open: number; closed: number; uncertain: number; skipped: number };

function supported(urlText: string): URL | null {
  try {
    const url = new URL(urlText);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!ALLOWED_HOSTS.includes(host) || (url.port && url.port !== '443')) return null;
    return url;
  } catch {
    return null;
  }
}

async function checkUrl(url: URL): Promise<'open' | 'closed' | 'unknown'> {
  try {
    const response = await guardedFetch(url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Range: 'bytes=0-65535', 'User-Agent': 'AUTOJOB availability check (personal use)' },
    });
    if ([404, 410].includes(response.status)) return 'closed';
    if (response.status >= 300 && response.status < 400) return 'unknown';
    if (!response.ok) return 'unknown';
    const reader = response.body?.getReader();
    if (!reader) return 'unknown';
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < 80_000) {
      const part = await reader.read();
      if (part.done) break;
      const chunk = part.value.subarray(0, 80_000 - size);
      chunks.push(chunk);
      size += chunk.length;
      if (chunk.length !== part.value.length) {
        await reader.cancel();
        break;
      }
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    if (CLOSED_COPY.test(text)) return 'closed';
    return OPEN_COPY.test(text) ? 'open' : 'unknown';
  } catch {
    return 'unknown';
  }
}

// Only known public ATS pages are checked. LinkedIn and unsupported hosts remain unverified.
// A timeout, block, redirect, or other ambiguous response never closes a job.
export async function refreshAvailability(db: Db, nowIso: string): Promise<AvailabilityResult> {
  const rows = db.prepare(
    `SELECT id, canonical_url FROM jobs
     WHERE closed_at IS NULL AND blocked_at IS NULL AND rule_blocked = 0
       AND (canonical_url LIKE 'https://boards.greenhouse.io/%'
         OR canonical_url LIKE 'https://job-boards.greenhouse.io/%'
         OR canonical_url LIKE 'https://jobs.ashbyhq.com/%'
         OR canonical_url LIKE 'https://jobs.lever.co/%')
     ORDER BY COALESCE(availability_checked_at, '1970-01-01') ASC, id DESC
     LIMIT ?`,
  ).all(MAX_CHECKS) as Array<{ id: number; canonical_url: string }>;
  const candidates = rows.flatMap((row) => {
    const url = supported(row.canonical_url);
    return url ? [{ ...row, url }] : [];
  });
  const active = (db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE closed_at IS NULL AND blocked_at IS NULL AND rule_blocked = 0').get() as { n: number }).n;
  const result: AvailabilityResult = { checked: 0, open: 0, closed: 0, uncertain: 0, skipped: Math.max(0, active - candidates.length) };
  const update = db.prepare('UPDATE jobs SET availability_status = ?, availability_checked_at = ? WHERE id = ?');
  for (let i = 0; i < candidates.length; i += 5) {
    await Promise.all(candidates.slice(i, i + 5).map(async (row) => {
      const status = await checkUrl(row.url);
      update.run(status, nowIso, row.id);
      result.checked++;
      if (status === 'open') result.open++;
      else if (status === 'closed') {
        result.closed++;
        closeJob(db, row.id, 'Confirmed closed by availability refresh', nowIso);
      } else result.uncertain++;
    }));
  }
  return result;
}
