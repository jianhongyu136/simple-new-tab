(function (root) {
  'use strict';

  const DEFAULT_CONFIG = Object.freeze({
    mode: 'url', // 'url' | 'blank'
    url: '',
    lockTitle: true,
    tabTitle: '新建标签页',
    highlightUrl: false,
    showBlankGear: true,
    theme: 'system', // 'system' | 'light' | 'dark'
    syncEnabled: true,
  });

  const SYNC_KEYS = [
    'mode',
    'url',
    'lockTitle',
    'tabTitle',
    'highlightUrl',
    'showBlankGear',
    'theme',
  ];

  const PRESETS = Object.freeze([
    { label: 'MSN 中国', url: 'https://ntp.msn.cn/edge/ntp' },
    { label: '必应', url: 'https://cn.bing.com' },
    { label: 'Google', url: 'https://www.google.com' },
    { label: '百度', url: 'https://www.baidu.com' },
    { label: '书签管理', url: 'chrome://bookmarks' },
  ]);

  const FORBIDDEN_SCHEMES = ['javascript:', 'data:', 'vbscript:'];
  const INTERNAL_SCHEMES = [
    'chrome://',
    'edge://',
    'brave://',
    'vivaldi://',
    'opera://',
    'chrome-extension://',
    'extension://',
    'about:',
  ];

  function isBlankAlias(url) {
    return typeof url === 'string' && url.trim().toLowerCase() === 'about:blank';
  }

  function isFileUrl(url) {
    return typeof url === 'string' && url.trim().toLowerCase().startsWith('file://');
  }

  function isBrowserInternalUrl(url) {
    if (typeof url !== 'string') return false;
    const lower = url.trim().toLowerCase();
    return INTERNAL_SCHEMES.some((scheme) => lower.startsWith(scheme));
  }

  function isHttpUrl(url) {
    if (typeof url !== 'string') return false;
    const lower = url.trim().toLowerCase();
    return lower.startsWith('http://') || lower.startsWith('https://');
  }

  function normalizeUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';

    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
    if (hasScheme) {
      return trimmed;
    }

    // Localhost or raw IPv4 defaults to http://, standard domains default to https://
    const isLocalHost =
      /^localhost(\b|:|\/)/i.test(trimmed) ||
      /^(\d{1,3}\.){3}\d{1,3}(\b|:|\/)/.test(trimmed) ||
      /^\[::1\]/.test(trimmed);

    return (isLocalHost ? 'http://' : 'https://') + trimmed;
  }

  function validateUrl(raw) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) {
      return {
        valid: true,
        empty: true,
        normalized: '',
        autoPrefixed: false,
        isFile: false,
        isInternal: false,
        isBlank: false,
        error: '',
      };
    }

    const lower = trimmed.toLowerCase();
    if (FORBIDDEN_SCHEMES.some((scheme) => lower.startsWith(scheme))) {
      return {
        valid: false,
        empty: false,
        normalized: trimmed,
        autoPrefixed: false,
        isFile: false,
        isInternal: false,
        isBlank: false,
        error: '出于安全限制，不支持该协议地址。',
      };
    }

    const normalized = normalizeUrl(trimmed);
    const autoPrefixed = normalized !== trimmed;

    if (isBlankAlias(normalized)) {
      return {
        valid: true,
        empty: false,
        normalized: 'about:blank',
        autoPrefixed: false,
        isFile: false,
        isInternal: true,
        isBlank: true,
        error: '',
      };
    }

    if (isFileUrl(normalized)) {
      return {
        valid: true,
        empty: false,
        normalized,
        autoPrefixed: false,
        isFile: true,
        isInternal: false,
        isBlank: false,
        error: '',
      };
    }

    if (isBrowserInternalUrl(normalized)) {
      return {
        valid: true,
        empty: false,
        normalized,
        autoPrefixed: false,
        isFile: false,
        isInternal: true,
        isBlank: false,
        error: '',
      };
    }

    try {
      const parsed = new URL(normalized);
      if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost' && !/^\[.*\]$/.test(parsed.hostname))) {
        return {
          valid: false,
          empty: false,
          normalized,
          autoPrefixed,
          isFile: false,
          isInternal: false,
          isBlank: false,
          error: '请输入完整有效的网址，例如 https://ntp.msn.cn/edge/ntp',
        };
      }

      return {
        valid: true,
        empty: false,
        normalized,
        autoPrefixed,
        isFile: false,
        isInternal: false,
        isBlank: false,
        error: '',
      };
    } catch (_) {
      return {
        valid: false,
        empty: false,
        normalized,
        autoPrefixed,
        isFile: false,
        isInternal: false,
        isBlank: false,
        error: '网址格式无效，请检查是否包含非法字符。',
      };
    }
  }

  function sanitizeConfig(raw) {
    const merged = Object.assign({}, DEFAULT_CONFIG, raw || {});
    merged.mode = merged.mode === 'blank' ? 'blank' : 'url';
    merged.url = typeof merged.url === 'string' ? merged.url.trim() : '';
    merged.lockTitle = Boolean(merged.lockTitle);
    const titleStr = typeof merged.tabTitle === 'string' ? merged.tabTitle.trim() : '';
    merged.tabTitle = titleStr || DEFAULT_CONFIG.tabTitle;
    merged.highlightUrl = Boolean(merged.highlightUrl);
    merged.showBlankGear = Boolean(merged.showBlankGear);
    merged.theme = ['system', 'light', 'dark'].includes(merged.theme) ? merged.theme : 'system';
    merged.syncEnabled = merged.syncEnabled !== false;
    return merged;
  }

  function storageGet(area, keys) {
    return new Promise((resolve) => {
      area.get(keys, (result) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          resolve({});
          return;
        }
        resolve(result || {});
      });
    });
  }

  function storageSet(area, items) {
    return new Promise((resolve, reject) => {
      area.set(items, () => {
        if (chrome.runtime && chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      });
    });
  }

  async function loadConfig() {
    const localRaw = await storageGet(chrome.storage.local, null);
    const hasLocalInit = Boolean(localRaw.__initialized);
    const syncEnabled = localRaw.syncEnabled !== false;

    if (!hasLocalInit && syncEnabled && chrome.storage.sync) {
      const syncRaw = await storageGet(chrome.storage.sync, SYNC_KEYS);
      const hasSyncData = SYNC_KEYS.some((k) => syncRaw[k] !== undefined);
      if (hasSyncData) {
        const merged = sanitizeConfig(Object.assign({}, localRaw, syncRaw, { syncEnabled: true }));
        await storageSet(chrome.storage.local, Object.assign({ __initialized: true }, merged)).catch(() => {});
        return merged;
      }
    }

    return sanitizeConfig(localRaw);
  }

  async function saveConfig(partial) {
    const current = await loadConfig();
    const next = sanitizeConfig(Object.assign({}, current, partial));

    await storageSet(chrome.storage.local, Object.assign({ __initialized: true }, next));

    if (next.syncEnabled && chrome.storage.sync) {
      const syncPayload = {};
      for (const key of SYNC_KEYS) {
        syncPayload[key] = next[key];
      }
      await storageSet(chrome.storage.sync, syncPayload).catch(() => {});
    }

    return next;
  }

  async function pullFromSync() {
    if (!chrome.storage.sync) return loadConfig();
    const syncRaw = await storageGet(chrome.storage.sync, SYNC_KEYS);
    const hasSyncData = SYNC_KEYS.some((k) => syncRaw[k] !== undefined);
    if (!hasSyncData) return loadConfig();
    const current = await loadConfig();
    const merged = sanitizeConfig(Object.assign({}, current, syncRaw, { syncEnabled: true }));
    await storageSet(chrome.storage.local, Object.assign({ __initialized: true }, merged));
    return merged;
  }

  async function resetConfig() {
    const fresh = sanitizeConfig(DEFAULT_CONFIG);
    await storageSet(chrome.storage.local, Object.assign({ __initialized: true }, fresh));
    if (fresh.syncEnabled && chrome.storage.sync) {
      const syncPayload = {};
      for (const key of SYNC_KEYS) {
        syncPayload[key] = fresh[key];
      }
      await storageSet(chrome.storage.sync, syncPayload).catch(() => {});
    }
    return fresh;
  }

  function applyTheme(theme) {
    if (typeof document === 'undefined') return;
    const valid = ['system', 'light', 'dark'].includes(theme) ? theme : 'system';
    document.documentElement.dataset.theme = valid;
  }

  function getMatchPatternsForUrl(url) {
    if (!url) return [];
    if (isFileUrl(url)) {
      return ['file:///*'];
    }
    if (!isHttpUrl(url)) {
      return [];
    }
    try {
      const parsed = new URL(url);
      const host = parsed.hostname;
      if (!host) return [];
      const patterns = new Set([`*://${host}/*`]);
      const parts = host.split('.');
      if (parts.length === 2 && !/^\d+$/.test(parts[1])) {
        patterns.add(`*://*.${host}/*`);
      } else if (parts.length >= 3 && parts[0] === 'www') {
        const apex = parts.slice(1).join('.');
        patterns.add(`*://${apex}/*`);
        patterns.add(`*://*.${apex}/*`);
      }
      return Array.from(patterns);
    } catch (_) {
      return [];
    }
  }

  function formatDisplayHost(url) {
    if (!url) return '';
    if (isFileUrl(url)) return url;
    if (isBrowserInternalUrl(url)) return url;
    try {
      const u = new URL(url);
      return u.hostname + (u.pathname && u.pathname !== '/' ? u.pathname : '');
    } catch (_) {
      return url;
    }
  }

  root.SNTConfig = Object.freeze({
    DEFAULT_CONFIG,
    SYNC_KEYS,
    PRESETS,
    isBlankAlias,
    isFileUrl,
    isBrowserInternalUrl,
    isHttpUrl,
    normalizeUrl,
    validateUrl,
    sanitizeConfig,
    loadConfig,
    saveConfig,
    pullFromSync,
    resetConfig,
    applyTheme,
    getMatchPatternsForUrl,
    formatDisplayHost,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
