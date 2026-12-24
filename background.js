'use strict';

importScripts('shared/config.js');

const DYNAMIC_SCRIPT_ID = 'snt-title-lock';
const SESSION_TRACKED_KEY = 'snt_tracked_newtabs';
const PENDING_TIMEOUT_MS = 20000;

let trackedCache = null;
let trackedLoadPromise = null;

async function getTrackedTabs() {
  if (trackedCache !== null) {
    return trackedCache;
  }
  if (!trackedLoadPromise) {
    trackedLoadPromise = (async () => {
      try {
        const res = await chrome.storage.session.get(SESSION_TRACKED_KEY);
        trackedCache = (res && res[SESSION_TRACKED_KEY]) || {};
      } catch (_) {
        trackedCache = {};
      }
      return trackedCache;
    })();
  }
  return trackedLoadPromise;
}

async function persistTrackedTabs(map) {
  trackedCache = map;
  trackedLoadPromise = Promise.resolve(map);
  try {
    await chrome.storage.session.set({ [SESSION_TRACKED_KEY]: map });
  } catch (_) {
    // Ignore session storage errors
  }
}

function getRootDomain(hostname) {
  if (!hostname) return '';
  const parts = hostname.toLowerCase().split('.');
  if (parts.length <= 2) return hostname.toLowerCase();
  return parts.slice(-2).join('.');
}

function isNewTabTransitionUrl(url) {
  if (!url) return true;
  const lower = url.toLowerCase();
  return (
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('extension://') ||
    lower === 'about:blank' ||
    /^(chrome|edge|brave|vivaldi|opera):\/\/newtab(\/.*)?$/.test(lower)
  );
}

function isInjectableUrl(url) {
  if (!url) return false;
  return (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('file://')
  );
}

async function syncDynamicContentScript(config) {
  if (!chrome.scripting || !chrome.scripting.registerContentScripts) {
    return;
  }

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [DYNAMIC_SCRIPT_ID],
    });
    if (existing && existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({
        ids: [DYNAMIC_SCRIPT_ID],
      });
    }
  } catch (_) {
    // Ignore if not registered yet
  }

  if (!config || config.mode !== 'url' || !config.lockTitle || !config.url) {
    return;
  }

  const matches = SNTConfig.getMatchPatternsForUrl(config.url);
  if (!matches.length) {
    return;
  }

  try {
    await chrome.scripting.registerContentScripts([
      {
        id: DYNAMIC_SCRIPT_ID,
        matches,
        js: ['content/title-lock.js'],
        runAt: 'document_start',
        allFrames: false,
        persistAcrossSessions: true,
      },
    ]);
  } catch (_) {
    // e.g. file:// access not yet granted; fallback executeScript handles http(s)
  }
}

async function ensureTitleLocked(tabId, title) {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'ENFORCE_TITLE',
      title,
    });
    return;
  } catch (_) {
    // Content script not present yet; inject it dynamically
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/title-lock.js'],
    });
  } catch (_) {
    // Page may still be committing or is restricted
  }
}

async function bootstrap() {
  const config = await SNTConfig.loadConfig();
  await syncDynamicContentScript(config);
}

chrome.runtime.onInstalled.addListener(() => {
  bootstrap();
});

chrome.runtime.onStartup.addListener(() => {
  bootstrap();
});

// Mirror Chrome Sync changes into local storage so newtab.html reads fast in 1 hop
chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === 'sync') {
    const localFlags = await chrome.storage.local.get({ syncEnabled: true });
    if (localFlags.syncEnabled !== false) {
      const patch = {};
      let hasRelevant = false;
      for (const key of SNTConfig.SYNC_KEYS) {
        if (changes[key] && changes[key].newValue !== undefined) {
          patch[key] = changes[key].newValue;
          hasRelevant = true;
        }
      }
      if (hasRelevant) {
        patch.__initialized = true;
        await chrome.storage.local.set(patch).catch(() => {});
      }
    }
    return;
  }

  if (areaName === 'local') {
    if (changes.url || changes.mode || changes.lockTitle) {
      const config = await SNTConfig.loadConfig();
      await syncDynamicContentScript(config);
    }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'REGISTER_NEWTAB') {
    (async () => {
      const tabId = message.tabId || (sender.tab && sender.tab.id);
      if (typeof tabId !== 'number') {
        sendResponse({ ok: false });
        return;
      }

      let targetHost = '';
      try {
        targetHost = new URL(message.targetUrl).hostname;
      } catch (_) {
        targetHost = '';
      }

      const tracked = await getTrackedTabs();
      tracked[String(tabId)] = {
        targetUrl: message.targetUrl || '',
        targetHost,
        tabTitle: message.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle,
        lockTitle: Boolean(message.lockTitle),
        completed: false,
        seenTargetHost: false,
        settledOrigin: null,
        settledPathname: null,
        registeredAt: Date.now(),
      };
      await persistTrackedTabs(tracked);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === 'QUERY_NEWTAB_TITLE') {
    (async () => {
      const tabId = sender.tab && sender.tab.id;
      if (typeof tabId !== 'number') {
        sendResponse({ shouldLock: false });
        return;
      }

      const tracked = await getTrackedTabs();
      const key = String(tabId);
      const entry = tracked[key];
      if (!entry || !entry.lockTitle) {
        sendResponse({ shouldLock: false });
        return;
      }

      const href = message.href || (sender.tab && sender.tab.url) || '';
      if (!isInjectableUrl(href)) {
        sendResponse({ shouldLock: false });
        return;
      }

      try {
        const parsed = new URL(href);
        if (entry.completed && entry.settledOrigin) {
          if (
            parsed.origin !== entry.settledOrigin ||
            parsed.pathname !== entry.settledPathname
          ) {
            delete tracked[key];
            await persistTrackedTabs(tracked);
            sendResponse({ shouldLock: false });
            return;
          }
        }
      } catch (_) {
        sendResponse({ shouldLock: false });
        return;
      }

      sendResponse({
        shouldLock: true,
        title: entry.tabTitle,
      });
    })();
    return true;
  }

  if (message.type === 'UNLOCK_TAB_SELF') {
    (async () => {
      const tabId = sender.tab && sender.tab.id;
      if (typeof tabId === 'number') {
        const tracked = await getTrackedTabs();
        if (tracked[String(tabId)]) {
          delete tracked[String(tabId)];
          await persistTrackedTabs(tracked);
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const tracked = await getTrackedTabs();
  const key = String(tabId);
  const entry = tracked[key];
  if (!entry) return;

  const currentUrl = changeInfo.url || (tab && tab.url) || '';
  if (isNewTabTransitionUrl(currentUrl)) {
    return;
  }

  if (!isInjectableUrl(currentUrl)) {
    // Navigated to a non-newtab internal page like edge://settings or chrome://extensions
    delete tracked[key];
    await persistTrackedTabs(tracked);
    return;
  }

  let parsed;
  try {
    parsed = new URL(currentUrl);
  } catch (_) {
    return;
  }

  if (!entry.completed) {
    if (Date.now() - entry.registeredAt > PENDING_TIMEOUT_MS) {
      delete tracked[key];
      await persistTrackedTabs(tracked);
      return;
    }

    const currentRoot = getRootDomain(parsed.hostname);
    const targetRoot = getRootDomain(entry.targetHost);

    if (entry.seenTargetHost && targetRoot && currentRoot && currentRoot !== targetRoot) {
      // User already started loading target domain and manually jumped elsewhere
      delete tracked[key];
      await persistTrackedTabs(tracked);
      chrome.tabs.sendMessage(tabId, { type: 'UNLOCK_TITLE' }).catch(() => {});
      return;
    }

    if (targetRoot && currentRoot === targetRoot) {
      entry.seenTargetHost = true;
    }

    if (changeInfo.status === 'complete') {
      entry.completed = true;
      entry.settledOrigin = parsed.origin;
      entry.settledPathname = parsed.pathname;
      await persistTrackedTabs(tracked);
    }
  } else if (changeInfo.url) {
    if (
      parsed.origin !== entry.settledOrigin ||
      parsed.pathname !== entry.settledPathname
    ) {
      delete tracked[key];
      await persistTrackedTabs(tracked);
      chrome.tabs.sendMessage(tabId, { type: 'UNLOCK_TITLE' }).catch(() => {});
      return;
    }
  }

  if (
    entry.lockTitle &&
    (changeInfo.url ||
      changeInfo.status === 'loading' ||
      changeInfo.status === 'complete' ||
      (changeInfo.title && changeInfo.title !== entry.tabTitle))
  ) {
    await ensureTitleLocked(tabId, entry.tabTitle);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const tracked = await getTrackedTabs();
  const key = String(tabId);
  if (tracked[key]) {
    delete tracked[key];
    await persistTrackedTabs(tracked);
  }
});
