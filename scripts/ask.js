#!/usr/bin/env node
// language: JavaScript, file: scripts/ask.js, runtime: Node >= 22
// Ask the local Athena host from a terminal: npm run ask -- "what time is it?"
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askHost } from '../src/askcli.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => /^--[a-z]+$/i.test(a)));
if (flags.has('--help') || flags.has('-h') || (!args.some((a) => !a.startsWith('--')) && !flags.has('--help'))) {
  console.log('Usage: npm run ask -- [--json] [--allow] "question"\n  --json   print the full JSON result\n  --allow  confirm an approval ticket immediately');
  process.exit(0);
}
const question = args.filter((a) => !a.startsWith('--')).join(' ');
const local = process.env.ATHENA_LOCAL_DIR || join(root, '.local');
let key;
try {
  key = readFileSync(join(local, 'owner.key'), 'utf8').trim();
} catch {
  console.error('Athena owner key not found. Start Athena on this PC first.');
  process.exit(1);
}
const host = process.env.ATHENA_URL || 'http://127.0.0.1:' + (process.env.ATHENA_PORT || 47831);
const result = await askHost({ text: question, allow: flags.has('--allow'), host, key });
if (flags.has('--json')) console.log(JSON.stringify(result, null, 2));
else if (result.kind === 'error') console.error(result.message);
else if (result.kind === 'approval') console.log(result.message);
else console.log(result.reply);
process.exit(result.exitCode);
