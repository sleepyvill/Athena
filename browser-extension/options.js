// options.js - saves the Athena host and desktop key in chrome.storage.local and tests the host.
import { normalizeHost, isValidKey, readSettings, callHost } from './shared.js';

const form = document.getElementById('optionsForm');
const hostInput = document.getElementById('host');
const keyInput = document.getElementById('key');
const showKeyBtn = document.getElementById('showKey');
const saveBtn = document.getElementById('save');
const testBtn = document.getElementById('test');
const statusEl = document.getElementById('status');

let testing = false;

function setStatus(kind, text) {
  statusEl.hidden = false;
  statusEl.className = 'status ' + kind;
  statusEl.textContent = text;
}

function markInvalid(input, message) {
  input.setAttribute('aria-invalid', 'true');
  input.focus();
  setStatus('error', message);
}

function clearInvalid(event) {
  event.currentTarget.removeAttribute('aria-invalid');
}

function writeSettings(values) {
  return new Promise((resolve, reject) => {
    try {
      chrome.storage.local.set(values, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message || 'Could not save settings.'));
        else resolve();
      });
    } catch {
      reject(new Error('Could not save settings.'));
    }
  });
}

function validate() {
  const host = normalizeHost(hostInput.value);
  if (!host) {
    markInvalid(
      hostInput,
      'Host must be http://127.0.0.1:<port>, http://localhost:<port>, or an https:// address.'
    );
    return null;
  }
  const key = keyInput.value.trim();
  if (!isValidKey(key)) {
    markInvalid(keyInput, 'Desktop key must be exactly 64 lowercase hex characters (0-9, a-f).');
    return null;
  }
  return { host, key };
}

async function save() {
  if (testing) return;
  const values = validate();
  if (!values) return;
  saveBtn.disabled = true;
  try {
    await writeSettings(values);
    hostInput.value = values.host;
    keyInput.value = values.key;
    hostInput.removeAttribute('aria-invalid');
    keyInput.removeAttribute('aria-invalid');
    setStatus('ok', 'Saved. This browser will use ' + values.host + '.');
  } catch (error) {
    setStatus('error', (error && error.message) || 'Could not save settings.');
  } finally {
    saveBtn.disabled = false;
  }
}

async function testConnection() {
  if (testing) return;
  const values = validate();
  if (!values) return;
  testing = true;
  saveBtn.disabled = true;
  testBtn.disabled = true;
  setStatus('info', 'Testing connection to ' + values.host + '...');
  try {
    // Listing one capture confirms reachability, headers and the owner key without
    // invoking the model or changing any data.
    const res = await callHost('/api/capture', { action: 'list', limit: 1 }, values);
    if (res.ok) {
      setStatus('ok', 'Connected to ' + values.host + '. Desktop key accepted.');
      return;
    }
    const detail =
      res.data && typeof res.data.error === 'string' && res.data.error
        ? res.data.error
        : 'Connection failed (' + res.status + ').';
    if (res.status === 401) {
      setStatus(
        'error',
        'Connected, but the desktop key was rejected (401). Copy the key from .local/owner.key and try again.'
      );
    } else {
      setStatus('error', detail);
    }
  } catch (error) {
    setStatus('error', (error && error.message) || 'Connection test failed.');
  } finally {
    testing = false;
    saveBtn.disabled = false;
    testBtn.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void save();
});

testBtn.addEventListener('click', () => {
  void testConnection();
});

showKeyBtn.addEventListener('click', () => {
  const showing = keyInput.type === 'text';
  keyInput.type = showing ? 'password' : 'text';
  showKeyBtn.textContent = showing ? 'Show' : 'Hide';
  showKeyBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
  showKeyBtn.setAttribute('aria-label', showing ? 'Show desktop key' : 'Hide desktop key');
  keyInput.focus();
});

hostInput.addEventListener('input', clearInvalid);
keyInput.addEventListener('input', clearInvalid);

async function init() {
  const settings = await readSettings();
  hostInput.value = settings.host;
  keyInput.value = settings.key;
  if (!isValidKey(settings.key)) {
    setStatus('info', 'Enter your desktop key from .local/owner.key, then Save.');
  }
}

void init();
