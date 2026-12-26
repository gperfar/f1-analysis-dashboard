/**
 * "Owner mode": on the site owner's devices, sessions without AI text show a
 * button to request it. Visiting #/owner once turns it on for that device.
 * (Anyone could turn it on, but requests only count when the GitHub issue is
 * opened by the repository owner, so it can't spend anyone else's credit.)
 */
export const REPO = 'gperfar/f1-analysis-dashboard';
const KEY = 'f1:owner';

export function isOwner(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setOwner(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked
  }
}

/** A pre-filled "new issue" link that asks the build for one session's AI text. */
export function aiRequestUrl(year: number, round: number, code: string, label: string): string {
  const title = `AI: ${year}/${round}/${code}`;
  const body = `Write the AI text for ${label}: recap, No Spoilers teaser and driver lines${code === 'R' ? ', commentary' : ''} and press digest.\n\nJust press **Submit**. The site updates in about 5 minutes and this issue closes itself.`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

/** A pre-filled "new issue" link that has the build email the owner who's in the championship, with the invite link. */
export const playerListUrl = () => `https://github.com/${REPO}/issues/new?title=${encodeURIComponent('PLAYERS: list')}&body=${encodeURIComponent('Press "Create" and the player list arrives by email in about 5 minutes, with the invite link to share.')}`;
