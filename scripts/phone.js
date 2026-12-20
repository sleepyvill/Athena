import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, rmSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { isIPv4 } from 'node:net';
import { createSecureContext } from 'node:tls';
import { data } from '../src/paths.js';

const config = join(data, 'phone.json');
function main() {
  const mode = process.argv[2];
  if (mode === 'off') {
    rmSync(config, { force: true });
    console.log(
      'Restart the host to turn off Tailscale phone access. Manual .env settings are unchanged.'
    );
    return;
  }
  if (mode !== 'enable') {
    console.log(
      'Run npm run phone -- enable to request a public TLS certificate for this PC’s Tailscale DNS name and enable paired access over your tailnet. The hostname will appear in certificate transparency logs. Run npm run phone -- off to disable it.'
    );
    return;
  }
  mkdirSync(data, { mode: 0o700, recursive: true });
  if (
    existsSync(join(data, '.env')) &&
    /ATHENA_PHONE_URL/.test(readFileSync(join(data, '.env'), 'utf8'))
  ) {
    throw new Error('A manual phone configuration exists in .local/.env. Use only one method.');
  }
  const cli = (...args) =>
    execFileSync('tailscale', args, { encoding: 'utf8', cwd: data, windowsHide: true });
  const { Self, BackendState } = JSON.parse(cli('status', '--json'));
  const name = Self?.DNSName?.replace(/\.$/, '');
  const ip = Self?.TailscaleIPs?.find(isIPv4);
  if (BackendState !== 'Running' || !name?.endsWith('.ts.net') || !ip)
    throw new Error('Connect to Tailscale with MagicDNS and HTTPS enabled first.');
  cli('cert', '--cert-file=ts-cert.tmp', '--key-file=ts-key.tmp', name);
  const cert = join(data, 'ts-cert.tmp'),
    key = join(data, 'ts-key.tmp');
  createSecureContext({ cert: readFileSync(cert), key: readFileSync(key) });
  renameSync(cert, join(data, 'ts-cert.pem'));
  renameSync(key, join(data, 'ts-key.pem'));
  const url = 'https://' + name + ':47832';
  writeFileSync(config, JSON.stringify({ url, ip }), { mode: 0o600 });
  console.log('Restart Athena and open Devices → Phone sync. Phone address', url);
}
try {
  main();
} catch (e) {
  console.error(
    e.code === 'ENOENT' ? 'Tailscale CLI not found. Install it on the PC and sign in first.' : e.message
  );
  process.exitCode = 1;
}
