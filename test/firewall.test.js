import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirewall, scopeOf } from '../src/firewall.js';

const network = { ip: '192.168.7.19', cidr: '192.168.7.19/24', name: 'enp1s0' };
const inspect = { action: 'check' };
const missing = () => {
  throw Object.assign(new Error('missing'), { code: 1 });
};
function ufw(rules = '', restricted = false) {
  const calls = [];
  const manage = createFirewall({
    platform: 'linux',
    locate: (name) => '/usr/bin/' + name,
    readText: (path) =>
      path.endsWith('ufw.conf')
        ? 'ENABLED=yes\n'
        : path.endsWith('user.rules')
          ? rules
          : restricted
            ? 'NoNewPrivs:\t1'
            : '',
    exec: async (...args) => calls.push(args)
  });
  return { calls, manage };
}
test('firewall scope is a private network including non-byte masks', () => {
  assert.equal(scopeOf({ ...network, cidr: network.ip + '/22' }).subnet, '192.168.4.0/22');
  for (const cidr of [
    network.ip + '/0',
    network.ip + '/15',
    network.ip + '/33',
    network.ip + '/24;echo',
    '10.0.0.1/8'
  ])
    assert.throws(() => scopeOf({ ...network, cidr }));
});
test('UFW checks are read-only and preserving an existing phone rule is the default', async () => {
  const { manage, calls } = ufw(
    '### tuple ### allow tcp 47832 192.168.7.19 any 192.168.7.55 in_enp1s0 comment=abcd'
  );
  const info = await manage(network, inspect);
  assert.deepEqual(info.sources, ['192.168.7.55']);
  assert.equal(info.managed, false);
  for (const changes of [
    { action: 'remove' },
    { ip: '0.0.0.0' },
    { subnet: '0.0.0.0/0' },
    { kind: 'other' },
    { name: 'eth2' }
  ])
    await assert.rejects(manage(network, { ...info, ...changes }));
  await assert.rejects(manage({ ...network, name: 'bad;echo' }, inspect));
  assert.equal(calls.length, 0);
  assert((await manage(network, info)).changed);
  assert.equal(calls[0][0], '/usr/bin/pkexec');
  assert.equal(
    calls[0][1].join(' '),
    '/usr/bin/ufw allow in on enp1s0 proto tcp from 192.168.7.0/24 to 192.168.7.19 port 47832 comment Athena-Phone-47832'
  );
});
test('UFW removal identifies the exact tagged subnet and respects restricted sessions', async () => {
  const tag = Buffer.from('Athena-Phone-47832').toString('hex');
  const { manage, calls } = ufw(
    '### tuple ### allow tcp 47832 192.168.7.19 any 192.168.7.0/24 in_enp1s0 comment=' + tag,
    true
  );
  const info = await manage(network, inspect);
  assert.equal(info.canApply, false);
  assert.equal(info.action, 'remove');
  assert.match(info.manual, /^sudo ufw delete allow/);
  await assert.rejects(manage(network, info));
  assert.equal(calls.length, 0);
});
test('Windows requests UAC for the private profile only and handles denial', async () => {
  let exists = false;
  const commands = [];
  const manage = createFirewall({
    platform: 'win32',
    exec: async (file, args) => {
      if (file.endsWith('netsh.exe')) {
        if (!exists) missing();
        return 'OK';
      }
      commands.push(args.at(-1));
      if (!exists) throw Error('cancelled');
    }
  });
  const n = { ...network, name: "Wi-Fi ' other" };
  const info = await manage(n, inspect);
  assert.equal(commands.length, 0);
  assert.equal((await manage(n, info)).failed, true);
  assert.match(
    commands[0],
    /-Verb RunAs.*add rule .*localport=47832 localip=192.168.7.19 remoteip=192.168.7.0\/24 profile=private/
  );
  assert(!commands[0].includes(n.name));
  exists = true;
  const remove = await manage(n, inspect);
  assert.equal(remove.action, 'remove');
  await manage(n, remove);
  assert.match(commands[1], /delete rule name=Athena-Phone-47832/);
});
test('firewalld requests one runtime rich rule for the selected zone', async () => {
  const calls = [];
  const manage = createFirewall({
    platform: 'linux',
    readText: () => '',
    locate: (name) => '/usr/bin/' + name,
    exec: async (file, args) => {
      if (args[0].includes('--get-zone')) return 'home';
      if (args[1].includes('--query')) return missing();
      calls.push(args);
    }
  });
  const info = await manage(network, inspect);
  await manage(network, info);
  assert.deepEqual(calls[0], [
    '/usr/bin/firewall-cmd',
    '--zone=home',
    '--add-rich-rule=rule family="ipv4" source address="192.168.7.0/24" destination address="192.168.7.19" port port="47832" protocol="tcp" accept'
  ]);
});

test('paired phones cannot check or modify the PC firewall', async (t) => {
  const { handler } = await import('../src/server.js');
  const { createServer } = await import('node:http');
  let invoked = false;
  const origin = 'https://phone.example';
  const srv = createServer(
    handler(
      { authenticate: () => 'paired-phone' },
      {
        remote: true,
        origin,
        lan: {
          manageFirewall() {
            invoked = true;
          }
        }
      }
    )
  );
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const { request } = await import('node:http');
  for (const action of ['check', 'allow', 'remove']) {
    const status = await new Promise((resolve, reject) => {
      const call = request(
        {
          hostname: '127.0.0.1',
          port: srv.address().port,
          path: '/api/firewall',
          method: 'POST',
          headers: { Host: 'phone.example', Origin: origin, 'X-Athena': '1' }
        },
        (r) => {
          r.resume();
          resolve(r.statusCode);
        }
      );
      call.on('error', reject);
      call.end(JSON.stringify({ action }));
    });
    assert.equal(status, 400);
  }
  assert(!invoked);
});
