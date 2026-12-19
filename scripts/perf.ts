// npm run perf              report on the newest log
// npm run perf -- <file>    report on another one
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLog, report } from '../server/report.ts';

const dir = join(import.meta.dirname, '../logs'); let file = process.argv[2];
if (!file) { try { const newest = readdirSync(dir).filter(f => /^perf-.*\.jsonl$/.test(f)).sort().at(-1); if (newest) file = join(dir, newest); } catch { /* no folder yet */ } }
if (!file) { console.log('No performance log yet. Start the server, play a match, then run this again.'); process.exit(1); }
console.log(`${file}\n\n${report(parseLog(readFileSync(file, 'utf8')))}\n`);
