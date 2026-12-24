(function () {
  'use strict';

  let currentConfig = Object.assign({}, SNTConfig.DEFAULT_CONFIG);
  let urlSaveTimer = null;
  let titleSaveTimer = null;
  let resetConfirmArmed = false;
  let resetConfirmTimer = null;

  const els = {};

  function cacheElements() {
    els.versionBadge = document.getElementById('version-badge');
    els.btnTestTab = document.getElementById('btn-test-tab');

    // Preview
    els.previewTabTitle = document.getElementById('preview-tab-title');
    els.previewOmniboxText = document.getElementById('preview-omnibox-text');
    els.previewDot = document.getElementById('preview-dot');
    els.previewSummary = document.getElementById('preview-summary');
    els.previewNote = document.getElementById('preview-note');

    // Mode & URL
    els.modeBtns = Array.from(document.querySelectorAll('[data-mode]'));
    els.rowUrlConfig = document.getElementById('row-url-config');
    els.rowBlankGear = document.getElementById('row-blank-gear');
    els.urlInput = document.getElementById('url-input');
    els.btnClearUrl = document.getElementById('btn-clear-url');
    els.urlFeedback = document.getElementById('url-feedback');
    els.presetChips = document.getElementById('preset-chips');
    els.fileWarning = document.getElementById('file-warning');
    els.btnGrantFile = document.getElementById('btn-grant-file');
    els.toggleBlankGear = document.getElementById('toggle-blank-gear');

    // Title
    els.toggleLockTitle = document.getElementById('toggle-lock-title');
    els.titleInputBlock = document.getElementById('title-input-block');
    els.titleInput = document.getElementById('title-input');
    els.btnResetTitle = document.getElementById('btn-reset-title');

    // Behavior & Appearance
    els.rowHighlight = document.getElementById('row-highlight');
    els.toggleHighlight = document.getElementById('toggle-highlight');
    els.themeBtns = Array.from(document.querySelectorAll('[data-theme]'));
    els.toggleSync = document.getElementById('toggle-sync');
    els.btnPullSync = document.getElementById('btn-pull-sync');

    // Footer
    els.saveStatus = document.getElementById('save-status');
    els.saveStatusText = document.getElementById('save-status-text');
    els.btnResetAll = document.getElementById('btn-reset-all');
  }

  function setStatus(state, text) {
    els.saveStatus.classList.remove('is-saving', 'is-error');
    if (state === 'saving') {
      els.saveStatus.classList.add('is-saving');
    } else if (state === 'error') {
      els.saveStatus.classList.add('is-error');
    }
    els.saveStatusText.textContent = text;
  }

  function checkFilePermission(url) {
    if (!SNTConfig.isFileUrl(url)) {
      els.fileWarning.hidden = true;
      return;
    }
    if (!chrome.extension || !chrome.extension.isAllowedFileSchemeAccess) {
      els.fileWarning.hidden = false;
      return;
    }
    chrome.extension.isAllowedFileSchemeAccess((allowed) => {
      els.fileWarning.hidden = Boolean(allowed);
    });
  }

  function updatePresetActiveState(currentUrl) {
    const normalized = SNTConfig.normalizeUrl(currentUrl || '');
    const chips = els.presetChips.querySelectorAll('.preset-chip');
    chips.forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.url === normalized);
    });
  }

  function updatePreview() {
    const isBlank = currentConfig.mode === 'blank';
    const customTitle = (els.titleInput.value.trim() || SNTConfig.DEFAULT_CONFIG.tabTitle);
    const rawUrl = els.urlInput.value.trim();
    const validation = SNTConfig.validateUrl(rawUrl);

    els.previewDot.classList.remove('warn');
    els.previewOmniboxText.classList.remove('is-highlighted');

    if (isBlank) {
      els.previewTabTitle.textContent = customTitle;
      els.previewOmniboxText.textContent = '搜索或输入网址';
      els.previewSummary.textContent = '纯净空白页模式';
      els.previewNote.textContent = '标题始终显示为「' + customTitle + '」';
      return;
    }

    if (validation.empty) {
      els.previewTabTitle.textContent = customTitle;
      els.previewOmniboxText.textContent = '尚未设置目标网址（打开新标签页将进入引导）';
      els.previewDot.classList.add('warn');
      els.previewSummary.textContent = '待配置目标网址';
      els.previewNote.textContent = '可从下方快捷预设一键填入';
      return;
    }

    if (!validation.valid) {
      els.previewTabTitle.textContent = customTitle;
      els.previewOmniboxText.textContent = rawUrl;
      els.previewDot.classList.add('warn');
      els.previewSummary.textContent = '网址格式待修正';
      els.previewNote.textContent = '修正为有效网址后自动生效';
      return;
    }

    const displayUrl = validation.normalized;
    els.previewOmniboxText.textContent = displayUrl;
    if (currentConfig.highlightUrl) {
      els.previewOmniboxText.classList.add('is-highlighted');
    }

    if (validation.isInternal) {
      els.previewTabTitle.textContent = SNTConfig.formatDisplayHost(displayUrl);
      els.previewSummary.textContent = '浏览器内部页';
      els.previewNote.textContent = '内部页标题由浏览器接管';
    } else if (currentConfig.lockTitle) {
      els.previewTabTitle.textContent = customTitle;
      els.previewSummary.textContent = '标题已锁定';
      els.previewNote.textContent = '离开此页后自动恢复网页原标题';
    } else {
      els.previewTabTitle.textContent = SNTConfig.formatDisplayHost(displayUrl);
      els.previewSummary.textContent = '跟随目标网页标题';
      els.previewNote.textContent = '加载瞬间可能短暂显示 URL';
    }
  }

  function renderUI() {
    const isBlank = currentConfig.mode === 'blank';

    els.modeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === currentConfig.mode));
    });

    els.rowUrlConfig.hidden = isBlank;
    els.rowBlankGear.hidden = !isBlank;
    els.rowHighlight.hidden = isBlank;

    if (document.activeElement !== els.urlInput) {
      els.urlInput.value = currentConfig.url;
    }
    els.btnClearUrl.disabled = !els.urlInput.value.trim();

    els.toggleBlankGear.checked = currentConfig.showBlankGear;
    els.toggleLockTitle.checked = currentConfig.lockTitle;
    els.toggleLockTitle.disabled = isBlank;

    if (document.activeElement !== els.titleInput) {
      els.titleInput.value = currentConfig.tabTitle;
    }
    els.titleInputBlock.hidden = !isBlank && !currentConfig.lockTitle;

    els.toggleHighlight.checked = currentConfig.highlightUrl;
    els.toggleSync.checked = currentConfig.syncEnabled;
    els.btnPullSync.hidden = !currentConfig.syncEnabled;

    els.themeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.theme === currentConfig.theme));
    });

    SNTConfig.applyTheme(currentConfig.theme);
    updatePresetActiveState(els.urlInput.value);
    checkFilePermission(els.urlInput.value);
    updatePreview();
  }

  async function persistPatch(patch, customMsg) {
    setStatus('saving', '正在保存…');
    try {
      currentConfig = await SNTConfig.saveConfig(patch);
      setStatus('ok', customMsg || '所有更改已自动保存');
    } catch (err) {
      setStatus('error', '保存失败：' + (err && err.message ? err.message : '未知错误'));
    }
  }

  function renderUrlFeedback(validation) {
    els.urlInput.classList.remove('is-invalid');
    els.urlFeedback.classList.remove('is-error', 'is-info');

    if (validation.empty) {
      els.urlFeedback.textContent = '留空时，打开新标签页将展示快速引导页。';
      return;
    }

    if (!validation.valid) {
      els.urlInput.classList.add('is-invalid');
      els.urlFeedback.classList.add('is-error');
      els.urlFeedback.textContent = validation.error;
      return;
    }

    if (validation.isBlank) {
      els.urlFeedback.classList.add('is-info');
      els.urlFeedback.textContent = '提示：检测到 about:blank，建议直接切换到上方「纯净空白页」模式。';
      return;
    }

    if (validation.autoPrefixed) {
      els.urlFeedback.classList.add('is-info');
      els.urlFeedback.textContent = '将自动补全为 ' + validation.normalized;
      return;
    }

    els.urlFeedback.textContent = '';
  }

  function handleUrlInput(immediate) {
    const raw = els.urlInput.value;
    els.btnClearUrl.disabled = !raw.trim();

    const validation = SNTConfig.validateUrl(raw);
    renderUrlFeedback(validation);
    updatePresetActiveState(raw);
    checkFilePermission(validation.normalized);
    updatePreview();

    clearTimeout(urlSaveTimer);

    if (!validation.valid) {
      setStatus('error', '网址格式无效，暂未保存');
      return;
    }

    const doSave = async () => {
      await persistPatch({ url: validation.empty ? '' : validation.normalized });
    };

    if (immediate) {
      doSave();
    } else {
      setStatus('saving', '输入中…');
      urlSaveTimer = setTimeout(doSave, 260);
    }
  }

  function handleTitleInput(immediate) {
    updatePreview();
    clearTimeout(titleSaveTimer);
    const val = els.titleInput.value.trim() || SNTConfig.DEFAULT_CONFIG.tabTitle;

    const doSave = async () => {
      await persistPatch({ tabTitle: val });
    };

    if (immediate) {
      doSave();
    } else {
      setStatus('saving', '输入中…');
      titleSaveTimer = setTimeout(doSave, 260);
    }
  }

  function buildPresets() {
    els.presetChips.innerHTML = '';
    for (const preset of SNTConfig.PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip';
      btn.dataset.url = preset.url;
      btn.textContent = preset.label;
      btn.title = preset.url;
      btn.addEventListener('click', () => {
        els.urlInput.value = preset.url;
        handleUrlInput(true);
      });
      els.presetChips.appendChild(btn);
    }
  }

  function bindEvents() {
    els.btnTestTab.addEventListener('click', () => {
      chrome.tabs.create({});
    });

    els.modeBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMode = btn.dataset.mode;
        if (nextMode === currentConfig.mode) return;
        currentConfig.mode = nextMode;
        renderUI();
        await persistPatch({ mode: nextMode });
      });
    });

    els.urlInput.addEventListener('input', () => handleUrlInput(false));
    els.urlInput.addEventListener('blur', () => {
      const validation = SNTConfig.validateUrl(els.urlInput.value);
      if (validation.valid && !validation.empty && validation.autoPrefixed) {
        els.urlInput.value = validation.normalized;
        handleUrlInput(true);
      }
    });

    els.btnClearUrl.addEventListener('click', () => {
      els.urlInput.value = '';
      handleUrlInput(true);
      els.urlInput.focus();
    });

    els.btnGrantFile.addEventListener('click', () => {
      chrome.tabs.create({
        url: 'chrome://extensions/?id=' + chrome.runtime.id,
      });
    });

    els.toggleBlankGear.addEventListener('change', async () => {
      currentConfig.showBlankGear = els.toggleBlankGear.checked;
      await persistPatch({ showBlankGear: currentConfig.showBlankGear });
    });

    els.toggleLockTitle.addEventListener('change', async () => {
      currentConfig.lockTitle = els.toggleLockTitle.checked;
      renderUI();
      await persistPatch({ lockTitle: currentConfig.lockTitle });
    });

    els.titleInput.addEventListener('input', () => handleTitleInput(false));
    els.titleInput.addEventListener('blur', () => {
      if (!els.titleInput.value.trim()) {
        els.titleInput.value = SNTConfig.DEFAULT_CONFIG.tabTitle;
        handleTitleInput(true);
      }
    });

    els.btnResetTitle.addEventListener('click', () => {
      els.titleInput.value = SNTConfig.DEFAULT_CONFIG.tabTitle;
      handleTitleInput(true);
    });

    els.toggleHighlight.addEventListener('change', async () => {
      currentConfig.highlightUrl = els.toggleHighlight.checked;
      updatePreview();
      await persistPatch({ highlightUrl: currentConfig.highlightUrl });
    });

    els.themeBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextTheme = btn.dataset.theme;
        if (nextTheme === currentConfig.theme) return;
        currentConfig.theme = nextTheme;
        renderUI();
        await persistPatch({ theme: nextTheme });
      });
    });

    els.toggleSync.addEventListener('change', async () => {
      currentConfig.syncEnabled = els.toggleSync.checked;
      renderUI();
      await persistPatch({ syncEnabled: currentConfig.syncEnabled });
    });

    els.btnPullSync.addEventListener('click', async () => {
      setStatus('saving', '正在拉取云端配置…');
      currentConfig = await SNTConfig.pullFromSync();
      els.urlInput.value = currentConfig.url;
      els.titleInput.value = currentConfig.tabTitle;
      renderUI();
      renderUrlFeedback(SNTConfig.validateUrl(currentConfig.url));
      setStatus('ok', '已从云端同步最新配置');
    });

    els.btnResetAll.addEventListener('click', async () => {
      if (!resetConfirmArmed) {
        resetConfirmArmed = true;
        els.btnResetAll.textContent = '再次点击确认重置';
        resetConfirmTimer = setTimeout(() => {
          resetConfirmArmed = false;
          els.btnResetAll.textContent = '恢复默认设置';
        }, 3500);
        return;
      }

      clearTimeout(resetConfirmTimer);
      resetConfirmArmed = false;
      els.btnResetAll.textContent = '恢复默认设置';

      currentConfig = await SNTConfig.resetConfig();
      els.urlInput.value = currentConfig.url;
      els.titleInput.value = currentConfig.tabTitle;
      renderUI();
      renderUrlFeedback(SNTConfig.validateUrl(currentConfig.url));
      setStatus('ok', '已恢复默认设置');
    });

    chrome.storage.onChanged.addListener((_changes, areaName) => {
      if (areaName !== 'local') return;
      if (
        document.activeElement === els.urlInput ||
        document.activeElement === els.titleInput
      ) {
        return;
      }
      SNTConfig.loadConfig().then((fresh) => {
        currentConfig = fresh;
        renderUI();
      });
    });
  }

  async function init() {
    cacheElements();
    const manifest = chrome.runtime.getManifest();
    if (els.versionBadge && manifest && manifest.version) {
      els.versionBadge.textContent = 'v' + manifest.version;
    }

    buildPresets();
    bindEvents();

    currentConfig = await SNTConfig.loadConfig();
    els.urlInput.value = currentConfig.url;
    els.titleInput.value = currentConfig.tabTitle;
    renderUI();
    renderUrlFeedback(SNTConfig.validateUrl(currentConfig.url));
  }

  document.addEventListener('DOMContentLoaded', init);
})();
