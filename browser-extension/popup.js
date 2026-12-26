// popup.js - popup controls for saving notes, saving the current page and asking Athena.
import { callHost, isValidKey, readSettings } from './shared.js';

const textEl = document.getElementById('text');
const saveNoteBtn = document.getElementById('saveNote');
const askBtn = document.getElementById('ask');
const savePageBtn = document.getElementById('savePage');
const optionsBtn = document.getElementById('optionsBtn');
const keyWarn = document.getElementById('keyWarn');
const keyWarnOpen = document.getElementById('keyWarnOpen');
const output = document.getElementById('output');

let busy = false;

function openOptions() {
  try {
    const pending = chrome.runtime.openOptionsPage();
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch {
    // Nothing else to open options with.
  }
}

function showOutput(kind, message, options = {}) {
  output.replaceChildren();
  output.className = 'output ' + kind;
  const body = document.createElement('div');
  body.className = 'output-body';
  body.textContent = message;
  output.append(body);
  if (options.needsKey) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'link-btn';
    link.textContent = 'Open Options';
    link.addEventListener('click', openOptions);
    output.append(link);
  }
  output.hidden = false;
}

function setBusy(next) {
  busy = next;
  for (const button of [saveNoteBtn, askBtn, savePageBtn]) button.disabled = next;
  document.body.setAttribute('aria-busy', next ? 'true' : 'false');
}

function activeTab() {
  return new Promise((resolve) => {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        void chrome.runtime.lastError;
        resolve(tabs && tabs[0] ? tabs[0] : null);
      });
    } catch {
      resolve(null);
    }
  });
}

function inboxSuffix(data) {
  return data && typeof data.inbox === 'number'
    ? ' ' + data.inbox + (data.inbox === 1 ? ' item' : ' items') + ' in Inbox.'
    : '';
}

function failFromHost(res, prefix) {
  const detail =
    res.data && typeof res.data.error === 'string' && res.data.error
      ? res.data.error
      : 'Request failed.';
  if (res.status === 401) {
    showOutput('error', detail, { needsKey: true });
    return;
  }
  showOutput('error', prefix + ': ' + detail);
}

async function refreshKeyWarning() {
  const settings = await readSettings();
  keyWarn.hidden = isValidKey(settings.key);
}

async function runBusy(thinking, work) {
  if (busy) return;
  setBusy(true);
  showOutput('busy', thinking);
  try {
    const settings = await readSettings();
    if (!isValidKey(settings.key)) {
      showOutput('error', 'Set your desktop key in Options', { needsKey: true });
      void refreshKeyWarning();
      return;
    }
    await work(settings);
  } catch (error) {
    showOutput('error', (error && error.message) || 'Something went wrong.');
  } finally {
    setBusy(false);
  }
}

saveNoteBtn.addEventListener('click', () => {
  const text = textEl.value.trim();
  if (!text) {
    showOutput('error', 'Write a note first.');
    textEl.focus();
    return;
  }
  void runBusy('Saving note...', async (settings) => {
    const res = await callHost(
      '/api/capture',
      { action: 'add', kind: 'note', text, source: 'extension' },
      settings
    );
    if (!res.ok) {
      failFromHost(res, "Couldn't save the note");
      return;
    }
    showOutput('ok', 'Saved to Inbox.' + inboxSuffix(res.data));
    if (textEl.value.trim() === text) textEl.value = '';
    textEl.focus();
  });
});

askBtn.addEventListener('click', () => {
  const text = textEl.value.trim();
  if (!text) {
    showOutput('error', 'Write a question for Athena first.');
    textEl.focus();
    return;
  }
  void runBusy('Asking Athena...', async (settings) => {
    const res = await callHost('/api/ask', { text }, settings);
    if (!res.ok) {
      failFromHost(res, 'Athena could not answer');
      return;
    }
    const reply = res.data && typeof res.data.reply === 'string' ? res.data.reply.trim() : '';
    if (!reply) {
      showOutput('error', 'Athena returned an empty reply.');
      return;
    }
    const hint =
      res.data && res.data.approval ? '\n\nThis request needs confirmation in Athena on your PC.' : '';
    showOutput('ok', reply + hint);
    if (textEl.value.trim() === text) textEl.value = '';
    textEl.focus();
  });
});

savePageBtn.addEventListener('click', () => {
  void runBusy('Reading the current page...', async (settings) => {
    const tab = await activeTab();
    const url = tab && typeof tab.url === 'string' ? tab.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) {
      showOutput('error', 'Only http and https pages can be saved.');
      return;
    }
    const title = tab && typeof tab.title === 'string' ? tab.title.trim() : '';
    const body = { action: 'add', kind: 'link', url, source: 'extension' };
    if (title) body.title = title;
    showOutput('busy', 'Saving page...');
    const res = await callHost('/api/capture', body, settings);
    if (!res.ok) {
      failFromHost(res, "Couldn't save the page");
      return;
    }
    showOutput('ok', 'Saved page to Inbox.' + inboxSuffix(res.data));
  });
});

textEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!busy) askBtn.click();
  }
});

optionsBtn.addEventListener('click', openOptions);
keyWarnOpen.addEventListener('click', openOptions);

try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.key) void refreshKeyWarning();
  });
} catch {
  // Storage events are optional; the popup re-reads settings on every open.
}

void refreshKeyWarning();
textEl.focus();
