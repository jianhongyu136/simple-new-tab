(function () {
  'use strict';

  let config = Object.assign({}, SNTConfig.DEFAULT_CONFIG);
  let msgTimer = null;

  const els = {};

  function showMessage(text, type) {
    clearTimeout(msgTimer);
    els.msg.classList.remove('ok', 'err');
    if (type) els.msg.classList.add(type);
    els.msg.textContent = text || '';
    if (type === 'ok') {
      msgTimer = setTimeout(() => {
        els.msg.textContent = '';
        els.msg.classList.remove('ok');
      }, 2200);
    }
  }

  function render() {
    const isBlank = config.mode === 'blank';
    SNTConfig.applyTheme(config.theme);

    els.modeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === config.mode));
    });

    els.urlForm.hidden = isBlank;
    els.urlInput.value = config.url;

    const titleText = config.tabTitle || SNTConfig.DEFAULT_CONFIG.tabTitle;
    els.lockLabel.textContent = '锁定标题为「' + titleText + '」';
    els.lockToggle.checked = isBlank ? true : config.lockTitle;
    els.lockToggle.disabled = isBlank;
    els.lockSub.textContent = isBlank
      ? '空白页模式将始终使用该标题'
      : '避免标签页直接显示原始 URL';
  }

  async function init() {
    els.btnOpenOptions = document.getElementById('btn-open-options');
    els.modeBtns = Array.from(document.querySelectorAll('[data-mode]'));
    els.urlForm = document.getElementById('popup-url-form');
    els.urlInput = document.getElementById('popup-url');
    els.msg = document.getElementById('popup-msg');
    els.lockLabel = document.getElementById('popup-lock-label');
    els.lockSub = document.getElementById('popup-lock-sub');
    els.lockToggle = document.getElementById('popup-lock-toggle');
    els.btnNewTab = document.getElementById('btn-new-tab');

    config = await SNTConfig.loadConfig();
    render();

    els.btnOpenOptions.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
      window.close();
    });

    els.btnNewTab.addEventListener('click', () => {
      chrome.tabs.create({});
      window.close();
    });

    els.modeBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMode = btn.dataset.mode;
        if (nextMode === config.mode) return;
        config = await SNTConfig.saveConfig({ mode: nextMode });
        render();
      });
    });

    els.urlInput.addEventListener('input', () => {
      els.urlInput.classList.remove('is-invalid');
      if (els.msg.classList.contains('err')) {
        showMessage('', '');
      }
    });

    els.urlForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const validation = SNTConfig.validateUrl(els.urlInput.value);
      if (!validation.valid) {
        els.urlInput.classList.add('is-invalid');
        showMessage(validation.error, 'err');
        return;
      }

      if (validation.isBlank) {
        config = await SNTConfig.saveConfig({ mode: 'blank', url: '' });
        render();
        return;
      }

      config = await SNTConfig.saveConfig({
        mode: 'url',
        url: validation.empty ? '' : validation.normalized,
      });
      els.urlInput.value = config.url;
      showMessage(validation.empty ? '已清空网址' : '已保存新标签页网址', 'ok');
    });

    els.lockToggle.addEventListener('change', async () => {
      config = await SNTConfig.saveConfig({ lockTitle: els.lockToggle.checked });
      render();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
