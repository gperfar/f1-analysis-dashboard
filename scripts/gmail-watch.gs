/**
 * F1 predictions: tells the site when picks or sign-ups arrive.
 *
 * This runs in the game's Gmail account (script.google.com), not on GitHub.
 * GitHub's own timer skips most of its runs, so this looks at the inbox every
 * five minutes and starts the site's usual check when something new is there,
 * or when there hasn't been one for a while. It never sends, changes or
 * deletes any of the account's emails, except a warning to ALERT_EMAIL if
 * it stops working.
 *
 * Set up once:
 *   1. Project Settings > Script properties: GITHUB_TOKEN (a fine-grained key
 *      for this repository only, with Actions: Read and write) and ALERT_EMAIL.
 *   2. Choose "setup" at the top and press Run.
 * To stop it, run "stop".
 */
const REPO = 'gperfar/f1-analysis-dashboard';
const WORKFLOW = 'https://api.github.com/repos/' + REPO + '/actions/workflows/deploy.yml';
const NEW_MAIL = '{subject:"F1 picks" subject:"F1 join"} -from:me -in:drafts in:anywhere newer_than:2d';
const HOUR = 60 * 60 * 1000;

/** Run this once, and again after changing the key. */
function setup() {
  startCheck_(); // fails here, with the reason, if the key is wrong
  stop();
  ScriptApp.newTrigger('check').timeBased().everyMinutes(5).create();
  props_().deleteProperty('FAILING_SINCE');
  console.log('All set. The site is checking now, and this will look for new emails every 5 minutes.');
}

/** Stop looking. */
function stop() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

/** Every five minutes. */
function check() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // the last one is still going
  try {
    const seen = JSON.parse(props_().getProperty('SEEN') || '[]');
    const ids = mailIds_();
    const isNew = ids.some((id) => !seen.includes(id));
    // the site's runs only need a look when there's mail, or now and then
    const minute = new Date().getMinutes();
    if (isNew || minute % 15 < 5) {
      const runs = JSON.parse(github_('get', '/runs?per_page=10')).workflow_runs;
      // one that's waiting to start will read the inbox too, and starting another would push it out: look again in 5 minutes
      const waiting = runs.some((r) => ['queued', 'pending', 'waiting', 'requested'].includes(r.status));
      const newest = Math.max(0, ...runs.map((r) => Date.parse(r.created_at)));
      if (!waiting && (isNew || Date.now() - newest > longestGap_())) {
        startCheck_();
        props_().setProperty('SEEN', JSON.stringify(ids));
      }
      props_().deleteProperty('FAILING_SINCE');
    }
  } catch (e) {
    warn_(e);
  } finally {
    lock.releaseLock();
  }
}

/** Race days need a check every hour; the rest of the week, every three. */
function longestGap_() {
  const day = new Date().getUTCDay(); // 0 is Sunday
  return [5, 6, 0, 1].includes(day) ? HOUR : 3 * HOUR;
}

/** The picks and sign-ups of the last two days. */
function mailIds_() {
  return GmailApp.search(NEW_MAIL, 0, 100).flatMap((thread) => thread.getMessages().map((m) => m.getId())).slice(-300);
}

function startCheck_() {
  github_('post', '/dispatches', { ref: 'main' });
}

function github_(method, path, body) {
  const token = (props_().getProperty('GITHUB_TOKEN') || '').trim();
  if (!token) throw new Error('GITHUB_TOKEN is missing from the script properties.');
  const res = UrlFetchApp.fetch(WORKFLOW + path, {
    method: method,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    muteHttpExceptions: true,
    ...(body ? { contentType: 'application/json', payload: JSON.stringify(body) } : {}),
  });
  const code = res.getResponseCode();
  if (code >= 200 && code < 300) return res.getContentText();
  const why = code === 401 ? 'The GitHub key is wrong or has expired.' : code === 403 || code === 404 ? "The GitHub key can't start runs: it needs this repository, with Actions set to Read and write." : 'GitHub had a problem.';
  throw new Error(why + ' (' + code + ')');
}

/** A single failure is nothing. After an hour of them, one email a day. */
function warn_(e) {
  console.error(e.message);
  const p = props_();
  const now = Date.now();
  const since = Number(p.getProperty('FAILING_SINCE'));
  if (!since) return void p.setProperty('FAILING_SINCE', String(now));
  const to = p.getProperty('ALERT_EMAIL');
  if (!to || now - since < HOUR || now - Number(p.getProperty('WARNED') || 0) < 24 * HOUR) return;
  MailApp.sendEmail(to.trim(), '⚠️ F1 predictions: quick checks have stopped', e.message + "\n\nPicks and sign-ups are still safe, and GitHub's own timer still reads them, but it can take hours. If it's the key: make a new one, put it in GITHUB_TOKEN in the script's properties, and run setup again.");
  p.setProperty('WARNED', String(now));
}

function props_() {
  return PropertiesService.getScriptProperties();
}
