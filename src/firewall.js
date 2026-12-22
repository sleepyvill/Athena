import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { win32 } from 'node:path';
import { promisify } from 'node:util';
import { check } from './devices.js';

const execute = promisify(execFile);
const run = async (file, args, timeout = 5000) =>
  (await execute(file, args, { timeout, windowsHide: true, maxBuffer: 65536 })).stdout.trim();
const read = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};
const find = (name) => ['/usr/sbin/', '/usr/bin/', '/sbin/'].map((d) => d + name).find(existsSync);
const port = '47832';
const label = 'Athena-Phone-47832';

// Every privileged argument comes from a live interface or fixed strings.
export function scopeOf({ ip, cidr, name }) {
  const [addr, bits] = cidr.split('/');
  check(isIPv4(ip) && ip === addr && /^\d{1,2}$/.test(bits) && +bits <= 32);
  const value = ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
  const size = 2 ** (32 - Number(bits));
  const start = Math.floor(value / size) * size;
  const subnet = [24, 16, 8, 0].map((n) => (start >>> n) & 255).join('.') + '/' + bits;
  const min = ip.startsWith('10.')
    ? 8
    : ip.startsWith('192.168.')
      ? 16
      : /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
        ? 12
        : 33;
  check(+bits >= min, 'Choose a private IPv4 subnet.');
  return { ip, subnet, name };
}

export function ufwStatus(text, { ip, name, subnet }) {
  const sources = [];
  let managed = false;
  const tag = Buffer.from(label).toString('hex');
  for (const line of text.split('\n')) {
    const fields = line.split(/\s+/);
    if (
      fields.slice(0, 6).join(' ') !== '### tuple ### allow tcp 47832' ||
      fields[6] !== ip ||
      fields[7] !== 'any' ||
      fields[9] !== 'in_' + name
    )
      continue;
    if (fields[8] === subnet && fields[10] === 'comment=' + tag) managed = true;
    if (isIPv4(fields[8]) || fields[8] === subnet) sources.push(fields[8]);
  }
  return { managed, sources };
}

export function windowsRule({ ip, subnet }, action) {
  const id = 'name=' + label + '-' + ip + '-' + subnet.replace('/', '-');
  if (action === 'check') return ['advfirewall', 'firewall', 'show', 'rule', id];
  const args = [
    'advfirewall',
    'firewall',
    action === 'allow' ? 'add' : 'delete',
    'rule',
    id,
    'dir=in',
    'protocol=TCP',
    'localport=' + port,
    'localip=' + ip,
    'remoteip=' + subnet,
    'profile=private'
  ];
  if (action === 'allow') args.push('action=allow', 'enable=yes');
  return args;
}

export function createFirewall({
  platform = process.platform,
  locate = find,
  readText = read,
  exec = run
} = {}) {
  const added = new Set();
  let busy = false;
  async function inspect(network) {
    const scope = scopeOf(network);
    const { ip, name, subnet } = scope;
    const basic = { ...scope, port, managed: false, sources: [], kind: 'manual' };
    if (platform === 'win32') {
      const system = win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
      const netsh = win32.join(system, 'netsh.exe');
      const powershell = win32.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      let managed = false;
      try {
        await exec(netsh, windowsRule(scope, 'check'));
        managed = true;
      } catch (e) {
        if (e.code !== 1) return basic;
      }
      const action = managed ? 'remove' : 'allow';
      const args = windowsRule(scope, action);
      // Start only the built-in firewall utility under UAC. No user-supplied PowerShell.
      const command =
        "$p=Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\netsh.exe') -Verb RunAs -Wait -PassThru -ArgumentList '" +
        args.join(' ') +
        "'; exit $p.ExitCode";
      return {
        ...basic,
        kind: 'Windows Firewall',
        managed,
        action,
        manual: 'netsh ' + args.join(' '),
        apply: () =>
          exec(
            powershell,
            ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; " + command],
            90000
          )
      };
    }
    if (platform !== 'linux') return basic;
    const ufw = locate('ufw'),
      fire = locate('firewall-cmd'),
      pk = locate('pkexec');
    const elevate = pk && !/^NoNewPrivs:\s*1/m.test(readText('/proc/self/status'));
    const conf = readText('/etc/ufw/ufw.conf');
    if (ufw && /^ENABLED=yes\s*$/m.test(conf)) {
      check(/^[a-zA-Z0-9_.][a-zA-Z0-9_.-]{0,14}$/.test(name), 'Unsupported network adapter name.');
      const rules = readText('/etc/ufw/user.rules');
      const status = ufwStatus(rules, scope);
      if (!rules && added.has('UFW:' + ip + '/' + subnet)) status.managed = true;
      if (!status.managed && status.sources.includes(subnet))
        return { ...basic, ...status, kind: 'UFW' };
      const action = status.managed ? 'remove' : 'allow';
      const args = [
        ...(status.managed ? ['delete'] : []),
        'allow',
        'in',
        'on',
        name,
        'proto',
        'tcp',
        'from',
        subnet,
        'to',
        ip,
        'port',
        port,
        'comment',
        label
      ];
      return {
        ...basic,
        ...status,
        kind: 'UFW',
        action,
        manual: 'sudo ufw ' + args.join(' '),
        apply: elevate ? () => exec(pk, [ufw, ...args], 90000) : null
      };
    }
    if (fire) {
      try {
        let zone = await exec(fire, ['--get-zone-of-interface=' + name]);
        if (zone === 'no zone' || !zone) zone = await exec(fire, ['--get-default-zone']);
        if (!/^[a-zA-Z0-9_.-]+$/.test(zone)) return basic;
        const rule =
          'rule family="ipv4" source address="' +
          subnet +
          '" destination address="' +
          ip +
          '" port port="47832" protocol="tcp" accept';
        const args = (verb) => ['--zone=' + zone, '--' + verb + '-rich-rule=' + rule];
        let managed = false;
        try {
          managed = (await exec(fire, args('query'))) === 'yes';
        } catch (e) {
          if (e.code !== 1) return basic;
        }
        if (managed && !added.has('firewalld:' + ip + '/' + subnet))
          return { ...basic, kind: 'firewalld', sources: [subnet] };
        const action = managed ? 'remove' : 'allow';
        const change = args(managed ? 'remove' : 'add');
        return {
          ...basic,
          kind: 'firewalld',
          managed,
          action,
          manual: 'sudo firewall-cmd ' + change[0] + " '" + change[1] + "'",
          apply: elevate ? () => exec(pk, [fire, ...change], 90000) : null
        };
      } catch {
        return basic;
      }
    }
    if (ufw && /^ENABLED=no\s*$/m.test(conf)) return { ...basic, kind: 'UFW off' };
    return basic;
  }
  return async (network, body) => {
    check(network, 'Enable phone sync first.');
    check(!busy, 'A firewall request is already in progress.');
    busy = true;
    try {
      const { apply, ...info } = await inspect(network);
      const result = { ...info, canApply: !!apply };
      if (body.action === 'check') return result;
      check(
        apply &&
          body.action === info.action &&
          body.ip === info.ip &&
          body.subnet === info.subnet &&
          body.kind === info.kind &&
          body.name === info.name,
        'The network or rule changed. Reopen Phone sync.'
      );
      try {
        await apply();
      } catch {
        return { ...result, failed: true };
      }
      const key = info.kind + ':' + info.ip + '/' + info.subnet;
      if (info.action === 'allow') added.add(key);
      else added.delete(key);
      return { ...result, changed: true };
    } finally {
      busy = false;
    }
  };
}
