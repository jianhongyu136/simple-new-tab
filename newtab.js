(function () {
  'use strict';

  function onDomReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  function getCurrentTab() {
    return new Promise((resolve) => {
      if (!chrome.tabs || !chrome.tabs.getCurrent) {
        resolve(null);
        return;
      }
      chrome.tabs.getCurrent((tab) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(tab || null);
      });
    });
  }

  function isFileAccessAllowed() {
    return new Promise((resolve) => {
      if (!chrome.extension || !chrome.extension.isAllowedFileSchemeAccess) {
        resolve(false);
        return;
      }
      chrome.extension.isAllowedFileSchemeAccess((allowed) => {
        resolve(Boolean(allowed));
      });
    });
  }

  function registerTabForTitleLock(tabId, targetUrl, tabTitle, lockTitle) {
    if (!lockTitle) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const timer = setTimeout(done, 600);
      try {
        chrome.runtime.sendMessage(
          {
            type: 'REGISTER_NEWTAB',
            tabId: typeof tabId === 'number' ? tabId : undefined,
            targetUrl,
            tabTitle,
            lockTitle,
          },
          () => {
            clearTimeout(timer);
            done();
          }
        );
      } catch (_) {
        clearTimeout(timer);
        done();
      }
    });
  }

  async function navigateToTarget(config, targetUrl) {
    const tabTitle = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    document.title = tabTitle;

    const currentTab = await getCurrentTab();
    const tabId = currentTab ? currentTab.id : null;

    if (
      config.lockTitle &&
      (SNTConfig.isHttpUrl(targetUrl) || SNTConfig.isFileUrl(targetUrl))
    ) {
      await registerTabForTitleLock(tabId, targetUrl, tabTitle, true);
    }

    const mustUseTabsApi =
      SNTConfig.isBrowserInternalUrl(targetUrl) || config.highlightUrl;

    if (mustUseTabsApi && typeof tabId === 'number') {
      chrome.tabs.update(tabId, { url: targetUrl });
      return;
    }

    window.location.replace(targetUrl);
  }

  function showBlankView(config) {
    document.title = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    onDomReady(() => {
      const gearBtn = document.getElementById('blank-gear');
      if (gearBtn && config.showBlankGear) {
        gearBtn.hidden = false;
        gearBtn.addEventListener('click', () => {
          chrome.runtime.openOptionsPage();
        });
      }
    });
  }

  function showPermissionView(config, targetUrl) {
    document.title = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    onDomReady(() => {
      const view = document.getElementById('view-permission');
      const urlCode = document.getElementById('permission-url');
      const grantBtn = document.getElementById('btn-grant-file');
      const optionsBtn = document.getElementById('btn-perm-options');

      if (urlCode) urlCode.textContent = targetUrl;
      if (view) view.hidden = false;

      if (grantBtn) {
        grantBtn.addEventListener('click', () => {
          chrome.tabs.create({
            url: 'chrome://extensions/?id=' + chrome.runtime.id,
          });
        });
      }
      if (optionsBtn) {
        optionsBtn.addEventListener('click', () => {
          chrome.runtime.openOptionsPage();
        });
      }
    });
  }

  function showSetupView(config) {
    document.title = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    onDomReady(() => {
      const view = document.getElementById('view-setup');
      const form = document.getElementById('setup-form');
      const input = document.getElementById('setup-url');
      const errorEl = document.getElementById('setup-error');
      const presetsContainer = document.getElementById('setup-presets');
      const useBlankBtn = document.getElementById('btn-use-blank');
      const openOptionsBtn = document.getElementById('btn-setup-options');

      if (view) view.hidden = false;

      if (presetsContainer) {
        for (const preset of SNTConfig.PRESETS) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'preset-chip';
          chip.textContent = preset.label;
          chip.addEventListener('click', () => {
            if (input) {
              input.value = preset.url;
              input.classList.remove('is-invalid');
              input.focus();
            }
            if (errorEl) {
              errorEl.hidden = true;
              errorEl.textContent = '';
            }
          });
          presetsContainer.appendChild(chip);
        }
      }

      if (form && input) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const result = SNTConfig.validateUrl(input.value);
          if (!result.valid || result.empty) {
            input.classList.add('is-invalid');
            if (errorEl) {
              errorEl.textContent = result.error || '请输入目标网址，或选择下方「改用纯净空白页」。';
              errorEl.hidden = false;
            }
            input.focus();
            return;
          }

          if (result.isBlank) {
            const saved = await SNTConfig.saveConfig({ mode: 'blank', url: '' });
            if (view) view.hidden = true;
            showBlankView(saved);
            return;
          }

          const saved = await SNTConfig.saveConfig({
            mode: 'url',
            url: result.normalized,
          });

          if (result.isFile) {
            const allowed = await isFileAccessAllowed();
            if (!allowed) {
              if (view) view.hidden = true;
              showPermissionView(saved, result.normalized);
              return;
            }
          }

          await navigateToTarget(saved, result.normalized);
        });
      }

      if (useBlankBtn) {
        useBlankBtn.addEventListener('click', async () => {
          const saved = await SNTConfig.saveConfig({ mode: 'blank' });
          if (view) view.hidden = true;
          showBlankView(saved);
        });
      }

      if (openOptionsBtn) {
        openOptionsBtn.addEventListener('click', () => {
          chrome.runtime.openOptionsPage();
        });
      }

      if (input) {
        input.focus();
      }
    });
  }

  async function init() {
    const config = await SNTConfig.loadConfig();
    SNTConfig.applyTheme(config.theme);

    const desiredTitle = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    document.title = desiredTitle;

    if (config.mode === 'blank' || SNTConfig.isBlankAlias(config.url)) {
      showBlankView(config);
      return;
    }

    const validation = SNTConfig.validateUrl(config.url);
    if (validation.empty || !validation.valid) {
      showSetupView(config);
      return;
    }

    const targetUrl = validation.normalized;

    if (validation.isFile) {
      const allowed = await isFileAccessAllowed();
      if (!allowed) {
        showPermissionView(config, targetUrl);
        return;
      }
    }

    await navigateToTarget(config, targetUrl);
  }

  init();
})();
