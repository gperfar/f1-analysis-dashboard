/**
 * Write the "ready to reveal" email for one session to disk, without sending:
 *   npx tsx scripts/email-preview.ts public/data/2026/20/R.json out-dir
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sessionEmail } from './email';

const [storyPath, outDir = 'email-preview'] = process.argv.slice(2);
const story = JSON.parse(await readFile(storyPath, 'utf8'));
const mail = sessionEmail(story);
await mkdir(outDir, { recursive: true });
if (mail.image) await writeFile(join(outDir, 'track.png'), mail.image);
await writeFile(join(outDir, 'email.html'), mail.html.replace('cid:track', 'track.png'));
await writeFile(join(outDir, 'email.txt'), `Subject: ${mail.subject}\n\n${mail.text}`);
console.log(`Subject: ${mail.subject}\nWrote ${outDir}/email.html`);
