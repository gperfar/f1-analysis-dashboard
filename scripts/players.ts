/**
 * Who's in the predictions championship.
 *
 * Someone opens the invite link, picks a nickname and sends the email the site
 * writes. The owner gets "Martín wants to join", with the welcome they'd
 * receive and a button that opens a "PLAYERS: add 0123456789ab" issue. Only
 * the repository owner's issues count (see deploy.yml), and only then is the
 * person added and welcomed. "PLAYERS: remove ..." takes someone out and
 * "PLAYERS: list" emails the owner everyone who's in.
 *
 * Issues and logs are public, so they carry a code for each person, never a
 * name or an address. The list itself lives in the game's Gmail account.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cleanName } from '../src/lib/championship';
import { inviteUrl } from '../src/lib/game';
import { GAME_YEAR } from '../src/lib/seasonPicks';
import type { SeasonStory } from '../src/lib/story';
import { mailer, markSent, wasSent } from './email';
import { ACCENT, barButton, deliver, esc, issueUrl, Mail, nextToPick, SITE, welcomeEmail, withBar } from './game-email';
import { GameInbox, JoinRequest, notePlayer, Player } from './picks-inbox';

/** More than this many new people in one go is a leaked link, not friends. */
const MAX_ASKS = 5;

const addUrl = (id: string) => issueUrl(`PLAYERS: add ${id}`, 'Press "Create" to add this person to the championship and send them the welcome email.');
const removeUrl = (id: string) => issueUrl(`PLAYERS: remove ${id}`, 'Press "Create" to take this person out of the championship. They get no more emails and new picks don\'t count. Points from past weekends stay in the table.');

/** "Martín wants to join", above the welcome they'd get. */
export function askEmail(r: JoinRequest, welcome: Mail): Mail {
  const why = r.how === 'join' ? `<b>${esc(r.name)}</b> (${esc(r.address)}) wants to join the championship.` : `<b>${esc(r.name)}</b> (${esc(r.address)}) sent picks but isn't in the championship. It could be a friend writing from another address. Picks sent on time count once you add them.`;
  const plain = why.replace(/<[^>]+>/g, '');
  return {
    subject: r.how === 'join' ? `🙋 ${r.name} wants to join the championship` : `🤔 ${r.name} sent picks but isn't in the championship`,
    html: withBar(welcome, `${why} Adding them sends the welcome below.<br>${barButton(`✅ Add ${r.name}`, addUrl(r.id))}<br><span style="font-size:13px;">Don't know them? Ignore this email and nothing happens.</span>`),
    text: `${plain}\n\nAdd them and send the welcome below: ${addUrl(r.id)}\nDon't know them? Ignore this email and nothing happens.\n\n----\n\n${welcome.text}`,
  };
}

/** The owner's list: who's in, a button to remove each, and the invite link to share. */
export function listEmail(players: Player[], inbox: string, news: string): Mail {
  const invite = inviteUrl(SITE, inbox);
  const count = players.length === 1 ? '1 player' : `${players.length} players`;
  const row = (p: Player) => `<tr><td style="padding:12px 0;border-top:1px solid #2a2a33;"><div style="font-size:16px;font-weight:800;">${esc(p.name)}${p.stopped ? ' <span style="color:#ffd12e;font-weight:400;font-size:13px;">asked to stop emails</span>' : ''}</div><div style="font-size:14px;color:#9a9aa6;word-break:break-all;">${esc(p.address)}</div></td><td align="right" style="padding:12px 0 12px 14px;border-top:1px solid #2a2a33;"><a href="${esc(removeUrl(p.id))}" style="color:#9a9aa6;font-size:14px;">Remove</a></td></tr>`;
  const subject = `👥 ${news || `Your championship: ${count}`}`;
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="height:6px;background:${ACCENT};font-size:0;line-height:0;">&nbsp;</td></tr>
  <tr><td style="padding:22px 28px 26px;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:${ACCENT};">PREDICTIONS CHAMPIONSHIP · ONLY FOR YOU</div>
    ${news ? `<p style="font-size:18px;line-height:1.5;margin:14px 0 0;">${esc(news)}</p>` : ''}
    <div style="font-size:28px;font-weight:800;margin:14px 0 12px;">${count}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${players.map(row).join('')}</table>
    <div style="background:#1d1d24;border-radius:10px;padding:16px 18px;margin-top:20px;">
      <div style="font-size:17px;font-weight:800;">Invite someone</div>
      <div style="font-size:15px;line-height:1.55;color:#c9c9d1;margin:4px 0 10px;">Send them this link. You'll get an email to approve each person. Share it privately: it contains the game's email address.</div>
      <a href="${esc(invite)}" style="color:#ff6b60;font-size:14px;word-break:break-all;">${esc(invite)}</a>
    </div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [news, `${count}:`, ...players.map((p) => `- ${p.name} (${p.address})${p.stopped ? ', asked to stop emails' : ''}. Remove: ${removeUrl(p.id)}`), '', `Invite someone (share it privately): ${invite}`].filter((l, i) => l || i).join('\n');
  return { subject, html, text };
}

export interface PlayersRun {
  out: string;
  inbox: GameInbox;
  /** "add 0123456789ab", "remove 0123456789ab" or "list", several separated by commas; empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  note?: typeof notePlayer;
}

/**
 * Do what the owner asked, and tell them about anyone new or anyone who wants
 * out. Changes `inbox.players`, so this run's scores already count them.
 * Returns lines for the public log and issue: no names or addresses.
 */
export async function runPlayers({ out, inbox, request = '', now = Date.now(), post, note = notePlayer }: PlayersRun): Promise<string[]> {
  const report: string[] = [];
  const box = post ?? mailer();
  const season = await readFile(join(out, String(GAME_YEAR), 'season.json'), 'utf8').then((t) => JSON.parse(t) as SeasonStory, () => null);
  const on = season && nextToPick(season, now) ? season : null; // null: no weekend left to pick
  const tell = (mail: Mail) => deliver(mail, box.to, box);

  const handle = async (text: string) => {
    const asked = text.match(/^(?:(list)|(add|remove) ([0-9a-f]{12}))$/);
    if (!asked) report.push('Nothing was done: the request was not understood.');
    else if (asked[1]) report.push((await tell(listEmail(inbox.players, box.user, ''))) ? 'The player list is in your inbox.' : "The player list couldn't be sent.");

    if (asked?.[2] === 'add') {
      const ask = inbox.asks.find((a) => a.id === asked[3]);
      const already = ask ? inbox.players.find((p) => p.address === ask.address) : inbox.players.find((p) => p.id === asked[3]);
      if (!on) report.push("Nobody was added: there's no weekend left to pick this season.");
      else if (!ask && !already) report.push("Nobody was added: that request isn't in the inbox any more. Ask them to send it again.");
      else {
        let player = already;
        if (!player) {
          const taken = new Set(inbox.players.map((p) => p.name.toLowerCase()));
          const base = cleanName(ask!.name);
          let name = base;
          for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
          player = { id: ask!.id, address: ask!.address, name, since: now, stopped: false };
          await note(player, false, now);
          inbox.players.push(player);
          inbox.requests = inbox.requests.filter((r) => r.address !== player!.address);
        }
        const welcomed = `game-welcome/${player.id}`;
        if (already && (await wasSent(out, welcomed))) report.push('They were already in, so nothing was sent.');
        else if (await deliver(welcomeEmail(on, now, { name: player.name, inbox: box.user }), [player.address], box)) {
          await markSent(out, welcomed);
          await tell(listEmail(inbox.players, box.user, `${player.name} is in, and the welcome email is on its way.`));
          report.push('Added, and their welcome email is on its way.');
        } else report.push("Added, but the welcome email couldn't be sent. Press the button again to retry.");
      }
    }

    if (asked?.[2] === 'remove') {
      const player = inbox.players.find((p) => p.id === asked[3]);
      if (!player) report.push("Nobody was removed: they're not in the championship.");
      else {
        await note(player, true, now);
        inbox.players = inbox.players.filter((p) => p !== player);
        await tell(listEmail(inbox.players, box.user, `${player.name} is out of the championship.`));
        report.push('Removed. They get no more emails, and new picks from them don\'t count.');
      }
    }
  };
  // one at a time, so a problem with one doesn't stop the others
  for (const text of request.split(',').map((x) => x.trim()).filter(Boolean)) {
    try {
      await handle(text);
    } catch {
      report.push('One request failed and may not have been done: press its button again.'); // no details: they can name an address
    }
  }

  // anyone new, once each
  let told = 0;
  for (const r of on ? inbox.requests : []) {
    if (told >= MAX_ASKS) break;
    if (await wasSent(out, `game-ask/${r.id}`)) continue;
    if (!(await tell(askEmail(r, welcomeEmail(on!, now, { name: r.name, inbox: box.user }))))) continue;
    await markSent(out, `game-ask/${r.id}`);
    told++;
  }
  if (told) console.log(`• players: told the owner about ${told} new request${told === 1 ? '' : 's'}`);

  // anyone who wants out: they already get no emails, the owner decides the rest
  for (const p of inbox.players.filter((x) => x.stopped)) {
    if (await wasSent(out, `game-stop/${p.id}/${p.since}`)) continue;
    if (await tell(listEmail(inbox.players, box.user, `${p.name} asked to stop the emails, so they won't get any more. Remove them below if they're not playing either.`))) await markSent(out, `game-stop/${p.id}/${p.since}`);
  }
  return report;
}
