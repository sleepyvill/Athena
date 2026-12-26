// background.js - Athena MV3 service worker (Chrome/Edge/Brave) and event page (Firefox).
// Creates the right-click menus and talks to the local Athena host. Never throws unhandled.

import { readSettings, isValidKey, failureMessage } from './shared.js';

const HOST_TIMEOUT_MS = 12000;
const MENU = {
  selection: 'athena-save-selection',
  page: 'athena-save-page',
  ask: 'athena-ask-selection'
};
const BADGE_OK = '#16a34a';
const BADGE_ERROR = '#dc2626';

// POSTs JSON to the Athena host. Returns { ok, status, data }; never rejects.
async function callHost(path, body) {
  const settings = await readSettings();
  if (!isValidKey(settings.key)) {
    return { ok: false, status: 0, data: { error: 'Set your desktop key in Options.' } };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOST_TIMEOUT_MS);
  try {
    const response = await fetch(settings.host + path, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-athena': '1',
        Authorization: 'Bearer ' + settings.key
      },
      body: JSON.stringify(body ?? {})
    });
    const raw = await response.text();
    let data = {};
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        data = parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        data = { raw: raw.slice(0, 500) };
      }
    }
    if (!response.ok) data = { ...data, error: failureMessage(response.status, data) };
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 0,
        data: { error: 'Athena did not answer within 12 seconds. The local model may still be loading.' }
      };
    }
    return {
      ok: false,
      status: 0,
      data: { error: 'Could not reach Athena at ' + settings.host + '. Make sure the host is running on your PC.' }
    };
  } finally {
    clearTimeout(timer);
  }
}

function setBadge(text, color) {
  try {
    chrome.action.setBadgeText({ text: String(text || '').slice(0, 4) }, () => {
      void chrome.runtime.lastError;
    });
    if (color) {
      chrome.action.setBadgeBackgroundColor({ color }, () => {
        void chrome.runtime.lastError;
      });
    }
  } catch {
    // Badge feedback is best effort.
  }
}

// Shows a basic notification; falls back to the action badge when that fails.
function notify(title, message, badgeText, badgeColor) {
  const flat = String(message ?? '').replace(/\s+/g, ' ').trim();
  const body = flat.length > 600 ? flat.slice(0, 597).trimEnd() + '...' : flat;
  const id = 'athena-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  try {
    chrome.notifications.create(
      id,
      {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon-192.png'),
        title: title || 'Athena',
        message: body || 'Done.'
      },
      () => {
        if (chrome.runtime.lastError) {
          setBadge(badgeText || '!', badgeColor || BADGE_ERROR);
        } else {
          setBadge('');
        }
      }
    );
  } catch {
    setBadge(badgeText || '!', badgeColor || BADGE_ERROR);
  }
}

function finishCapture(res, savedText, failedPrefix) {
  if (res.ok) {
    const inbox =
      res.data && typeof res.data.inbox === 'number' ? ' (' + res.data.inbox + ' in Inbox)' : '';
    notify('Athena', savedText + inbox, '+', BADGE_OK);
    return;
  }
  const reason = res.data && res.data.error ? res.data.error : 'Request failed.';
  notify('Athena', failedPrefix + ': ' + reason, '!', BADGE_ERROR);
}

async function handleMenuClick(info, tab) {
  const itemId = String(info && info.menuItemId ? info.menuItemId : '');
  const pageUrl =
    typeof info?.pageUrl === 'string' && info.pageUrl ? info.pageUrl : (tab && tab.url) || '';
  const pageTitle = (tab && typeof tab.title === 'string' && tab.title) || '';
  const selection = String(info?.selectionText || '').trim();

  if (itemId === MENU.selection) {
    if (!selection) {
      notify('Athena', 'Select some text on the page first.', '!', BADGE_ERROR);
      return;
    }
    const text = 'From ' + pageUrl + ': ' + selection;
    const res = await callHost('/api/capture', {
      action: 'add',
      kind: 'note',
      text,
      source: 'extension'
    });
    finishCapture(res, 'Saved selection to Inbox.', 'Could not save selection');
    return;
  }

  if (itemId === MENU.page) {
    if (!/^https?:\/\//i.test(pageUrl)) {
      notify('Athena', 'Only http and https pages can be saved.', '!', BADGE_ERROR);
      return;
    }
    const body = { action: 'add', kind: 'link', url: pageUrl, source: 'extension' };
    if (pageTitle) body.title = pageTitle;
    const res = await callHost('/api/capture', body);
    finishCapture(res, 'Saved page to Inbox.', 'Could not save page');
    return;
  }

  if (itemId === MENU.ask) {
    if (!selection && !pageTitle && !pageUrl) {
      notify('Athena', 'Nothing to ask about on this page.', '!', BADGE_ERROR);
      return;
    }
    const about = selection || pageTitle || pageUrl;
    const text = 'Question about this page (' + pageUrl + '):\n' + about;
    const res = await callHost('/api/ask', { text });
    if (!res.ok) {
      const reason = res.data && res.data.error ? res.data.error : 'Athena could not answer.';
      notify('Athena', reason, '!', BADGE_ERROR);
      return;
    }
    const reply = res.data && typeof res.data.reply === 'string' ? res.data.reply.trim() : '';
    if (!reply) {
      notify('Athena', 'Athena returned an empty reply.', '!', BADGE_ERROR);
      return;
    }
    const hint =
      res.data && res.data.approval ? ' Open Athena on your PC to confirm this request.' : '';
    notify('Athena', reply + hint, 'OK', BADGE_OK);
    return;
  }
}

function addMenu(id, title, contexts) {
  try {
    chrome.contextMenus.create({ id, title, contexts }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    // Menus are recreated on the next install or update.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  try {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      addMenu(MENU.selection, 'Save selection to Athena', ['selection']);
      addMenu(MENU.page, 'Save page to Athena', ['page']);
      addMenu(MENU.ask, 'Ask Athena about selection', ['selection']);
      setBadge('');
    });
  } catch {
    // Ignore setup failures; the popup remains usable.
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  handleMenuClick(info, tab).catch((error) => {
    const message = error && error.message ? error.message : 'Something went wrong.';
    notify('Athena', message, '!', BADGE_ERROR);
  });
});

self.addEventListener('unhandledrejection', (event) => {
  event.preventDefault();
  try {
    console.warn('Athena extension error:', event.reason);
  } catch {
    // Nothing left to report to.
  }
});
