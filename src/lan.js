import { createFirewall } from './firewall.js';
import { networkInterfaces } from 'node:os';
import { BlockList } from 'node:net';
import { createServer } from 'node:https';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { check, InputError } from './devices.js';

export function networks(interfaces = networkInterfaces()) {
  return Object.entries(interfaces)
    .flatMap(([name, entries]) =>
      entries
        .filter(
          (x) =>
            !x.internal &&
            x.family === 'IPv4' &&
            x.cidr &&
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address)
        )
        .map((x) => ({ name, ip: x.address, cidr: x.cidr }))
    )
    .sort((a, b) => Number(!/^(en|eth|wl|wi)/i.test(a.name)) - Number(!/^(en|eth|wl|wi)/i.test(b.name)));
}

export function localPhone(dir, hub, makeHandler) {
  const firewall = createFirewall();
  let active,
    server,
    busy = false;
  const config = join(dir, 'lan.json');
  function stop() {
    check(!busy, 'Wait for the current phone setup to finish.');
    rmSync(config, { force: true });
    if (!server) return;
    hub.disablePhone();
    server.close();
    server.closeAllConnections();
    active = undefined;
    server = undefined;
  }
  async function enable(ip) {
    check(!server && !busy, 'Phone sync is already active.');
    const network = networks().find((n) => n.ip === ip);
    check(network, 'Connect this PC to a private network and reopen Phone sync.');
    busy = true;
    let candidate;
    try {
      const keyFile = join(dir, 'lan-key.pem'),
        certFile = join(dir, 'lan-cert.pem');
      if (
        !existsSync(keyFile) ||
        !existsSync(certFile) ||
        !new X509Certificate(readFileSync(certFile)).checkIP(ip) ||
        Date.parse(new X509Certificate(readFileSync(certFile)).validTo) <= Date.now()
      ) {
        execFileSync(
          'openssl',
          [
            'req',
            '-x509',
            '-newkey',
            'ec',
            '-pkeyopt',
            'ec_paramgen_curve:prime256v1',
            '-nodes',
            '-days',
            '365',
            '-subj',
            '/CN=Athena LAN',
            '-addext',
            'subjectAltName=IP:' + ip,
            '-addext',
            'basicConstraints=critical,CA:FALSE',
            '-addext',
            'extendedKeyUsage=serverAuth',
            '-keyout',
            keyFile,
            '-out',
            certFile
          ],
          { windowsHide: true, timeout: 5000, stdio: 'ignore' }
        );
      }
      const cert = readFileSync(certFile);
      const pin = new X509Certificate(cert).fingerprint256.replaceAll(':', '').toLowerCase();
      const origin = 'https://' + ip + ':47832';
      const allow = new BlockList();
      allow.addSubnet(ip, Number(network.cidr.split('/')[1]));
      const handle = makeHandler(origin);
      candidate = createServer(
        { cert, key: readFileSync(keyFile), minVersion: 'TLSv1.2' },
        (req, res) => {
          if (server !== candidate || !allow.check(req.socket.remoteAddress))
            return req.socket.destroy();
          return handle(req, res);
        }
      );
      await new Promise((resolve, reject) => candidate.once('error', reject).listen(47832, ip, resolve));
      writeFileSync(config, JSON.stringify(network), { mode: 0o600 });
      active = network;
      server = candidate;
      hub.enableLan(origin, pin);
    } catch (e) {
      candidate?.close();
      throw new InputError(
        e.code === 'ENOENT'
          ? 'Install OpenSSL to create a local certificate.'
          : 'Could not start phone sync. Check the selected network and port 47832.'
      );
    } finally {
      busy = false;
    }
  }
  async function restore() {
    if (!existsSync(config)) return;
    const saved = JSON.parse(readFileSync(config, 'utf8'));
    if (networks().some((n) => n.ip === saved.ip && n.name === saved.name && n.cidr === saved.cidr))
      await enable(saved.ip);
    else rmSync(config, { force: true });
  }
  async function manageFirewall(body) {
    check(!busy, 'Phone setup is in progress.');
    check(
      active &&
        networks().some((n) => n.ip === active.ip && n.name === active.name && n.cidr === active.cidr),
      'Check the PC network and enable phone sync again.'
    );
    busy = true;
    try {
      return await firewall(active, body);
    } finally {
      busy = false;
    }
  }
  return { enable, stop, restore, networks, manageFirewall };
}
