/**
 * Which sessions may use the Claude API. AI text (recaps, reveal copy,
 * commentary, press digests) is only written on request:
 *   - one session, e.g. "2026/22/R" (the site's "Get the AI magic" button)
 *   - a whole weekend, e.g. "2026/23" (replying "yes" to the weekly reminder),
 *     which covers its qualifying, sprint and race as they happen.
 * Requests are kept in ai-requests.json next to the data, so later runs keep
 * honouring them.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface AiRequests {
  sessions: string[];
  weekends: string[];
  updatedAt: string;
}

export async function loadRequests(out: string, add?: string): Promise<AiRequests> {
  const path = join(out, 'ai-requests.json');
  let requests: AiRequests = { sessions: [], weekends: [], updatedAt: new Date().toISOString() };
  try {
    requests = { ...requests, ...JSON.parse(await readFile(path, 'utf8')) };
  } catch {
    // first request
  }
  const spec = add?.trim().replace(/^\/+|\/+$/g, '');
  if (spec) {
    if (/^\d{4}\/\d{1,2}\/[A-Z0-9]{1,3}$/i.test(spec)) {
      const id = spec.toUpperCase().replace(/^(\d{4}\/\d+)\/(.*)$/, (_, a, b) => `${a}/${b}`);
      if (!requests.sessions.includes(id)) requests.sessions.push(id);
    } else if (/^\d{4}\/\d{1,2}$/.test(spec)) {
      if (!requests.weekends.includes(spec)) requests.weekends.push(spec);
    } else {
      console.warn(`  ignoring AI request "${spec}" (expected 2026/22/R or 2026/23)`);
    }
    requests.updatedAt = new Date().toISOString();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(requests, null, 1));
  }
  return requests;
}

export function aiAllowed(requests: AiRequests, year: number, round: number, code: string): boolean {
  return requests.sessions.includes(`${year}/${round}/${code}`) || requests.weekends.includes(`${year}/${round}`);
}
