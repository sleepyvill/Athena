import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

export class InputError extends Error {}
export function check(ok, reason = 'Invalid request.') {
  if (!ok) throw new InputError(reason);
}
function field(value, label, limit = 160, optional = false) {
  check(
    typeof value === 'string' &&
      value.length <= limit &&
      (optional || value.trim().length) &&
      !/[\x00-\x1f]/.test(value),
    'Check ' + label + '.'
  );
  return value;
}

export function normalize(s) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ');
}

function endpoint(address, protocols) {
  check(URL.canParse(address), 'Enter a valid server address including the protocol.');
  const url = new URL(address);
  check(
    protocols.includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      ['/', ''].includes(url.pathname),
    'Use the server address only, without credentials or a path.'
  );
  return address.replace(/\/$/, '');
}

export function createDevice(input) {
  const name = field(input.name, 'device name', 48).trim().replace(/\s+/g, ' ');
  check(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(name), 'Use a simple spoken name like Desk Lamp.');
  const d = { id: randomUUID(), name, type: input.type, mode: 'ask', shared: false };
  if (d.type === 'home') {
    d.url = endpoint(input.url, ['https:', 'http:']);
    d.token = field(input.token, 'access token', 4096).trim();
    check(
      /^(?:light|switch|input_boolean)\.[a-z0-9_]+$/.test(input.entity),
      'Use a light, switch or input_boolean entity ID.'
    );
    d.entity = input.entity;
  } else if (d.type === 'mqtt') {
    d.url = endpoint(input.url, ['mqtt:', 'mqtts:']);
    d.topic = field(input.topic, 'MQTT topic');
    check(!/[#+]/.test(d.topic), 'Use a single publish topic.');
    d.username = field(input.username ?? '', 'username', 128, true);
    d.password = field(input.password ?? '', 'password', 512, true);
    d.on = field(input.on, 'on payload', 512);
    d.off = field(input.off, 'off payload', 512);
  } else if (d.type === 'serial') {
    d.port = field(input.port, 'serial port');
    d.baudRate = Number(input.baudRate);
    check([9600, 19200, 38400, 57600, 115200].includes(d.baudRate), 'Select a serial speed.');
    d.on = field(input.on, 'on command');
    d.off = field(input.off, 'off command');
  } else throw new InputError('Unknown device type.');
  return d;
}

export async function ports() {
  const { SerialPort } = await import('serialport');
  return (await SerialPort.list()).map((p) => p.path);
}

async function sendSerial(d, state) {
  const { SerialPort } = await import('serialport');
  check((await ports()).includes(d.port), 'This serial device is disconnected.');
  const port = new SerialPort({ path: d.port, baudRate: d.baudRate, autoOpen: false });
  const call = (method) =>
    new Promise((resolve, reject) => method((err) => (err ? reject(err) : resolve())));
  let failure;
  port.on('error', (e) => {
    failure = e;
  });
  try {
    await call((cb) => port.open(cb));
    // USB boards such as the Uno can reset when the port opens.
    await sleep(1800);
    if (failure || !port.isOpen) throw failure || new Error('Serial port closed.');
    await call((cb) => port.write(d[state] + '\n', cb));
    await call((cb) => port.drain(cb));
  } finally {
    if (port.isOpen) await call((cb) => port.close(cb));
  }
}

async function publish(d, state) {
  const { connectAsync } = await import('mqtt');
  const client = await connectAsync(d.url, {
    reconnectPeriod: 0,
    connectTimeout: 5000,
    clean: true,
    ...(d.username ? { username: d.username, password: d.password } : {})
  });
  let timeout;
  try {
    await Promise.race([
      client.publishAsync(d.topic, d[state], { qos: 1, retain: false }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('MQTT timeout')), 6000);
      })
    ]);
  } finally {
    clearTimeout(timeout);
    await client.endAsync(true);
  }
}

async function homeAssistant(d, state, brightness) {
  const domain = d.entity.split('.')[0];
  const headers = { authorization: 'Bearer ' + d.token, 'content-type': 'application/json' };
  const request = async (path, options) => {
    const result = await fetch(d.url + '/api/' + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      ...options
    });
    check(result.ok, `Home Assistant returned ${result.status}. Check the entity and token.`);
    return result.json();
  };
  const before = await request('states/' + d.entity);
  if (state === 'status') return `${d.name} is ${before.state}.`;
  check(!['unavailable', 'unknown'].includes(before.state), d.name + ' is unavailable.');
  await request('services/' + domain + '/turn_' + state, {
    method: 'POST',
    body: JSON.stringify({ entity_id: d.entity, brightness_pct: brightness })
  });
  const after = await request('states/' + d.entity);
  if (after.state === state && brightness === undefined) return `${d.name} is ${state}.`;
  return `I sent the request for ${d.name} to Home Assistant.`;
}

export async function sendDevice(device, state, brightness) {
  check(['on', 'off', 'status'].includes(state), 'Unknown command.');
  if (brightness !== undefined) {
    check(
      device.entity?.startsWith('light.') &&
        Number.isInteger(brightness) &&
        brightness >= 1 &&
        brightness <= 100,
      'Choose a Home Assistant light and a brightness from 1 to 100 percent.'
    );
  }
  if (device.type === 'home') return homeAssistant(device, state, brightness);
  check(state !== 'status', 'This device accepts on and off commands only.');
  if (device.type === 'mqtt') await publish(device, state);
  else if (device.type === 'serial') await sendSerial(device, state);
  else throw new InputError('Unsupported integration.');
  return `I sent the ${state} command to ${device.name}.`;
}
