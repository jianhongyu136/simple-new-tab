(function () {
  'use strict';

  if (window.__sntTitleLockLoaded) {
    return;
  }
  window.__sntTitleLockLoaded = true;

  let active = false;
  let lockedTitle = '';
  let lastRealTitle = '';
  let settledOrigin = null;
  let settledPathname = null;

  let docObserver = null;
  let headObserver = null;
  let titleObserver = null;
  let observedTitleEl = null;

  function disconnectObservers() {
    if (docObserver) {
      docObserver.disconnect();
      docObserver = null;
    }
    if (headObserver) {
      headObserver.disconnect();
      headObserver = null;
    }
    if (titleObserver) {
      titleObserver.disconnect();
      titleObserver = null;
    }
    observedTitleEl = null;
  }

  function unlock(restoreTitle) {
    if (!active) return;
    active = false;
    disconnectObservers();
    if (restoreTitle && lastRealTitle && document.title === lockedTitle) {
      document.title = lastRealTitle;
    }
  }

  function hasNavigatedAway() {
    if (!settledOrigin || settledPathname === null) return false;
    return (
      location.origin !== settledOrigin ||
      location.pathname !== settledPathname
    );
  }

  function checkSpaNavigation() {
    if (!active) return;
    if (hasNavigatedAway()) {
      unlock(true);
      try {
        chrome.runtime.sendMessage({ type: 'UNLOCK_TAB_SELF' }).catch(() => {});
      } catch (_) {
        // Ignore
      }
    }
  }

  function attachTitleObserver(titleEl) {
    if (!titleEl || observedTitleEl === titleEl) return;
    if (titleObserver) {
      titleObserver.disconnect();
    }
    observedTitleEl = titleEl;
    titleObserver = new MutationObserver(() => {
      if (!active) return;
      if (hasNavigatedAway()) {
        checkSpaNavigation();
        return;
      }
      enforceTitle();
    });
    titleObserver.observe(titleEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  function attachNarrowObservers() {
    if (!document.head) return false;

    let titleEl = document.head.querySelector('title');
    if (!titleEl) {
      titleEl = document.createElement('title');
      titleEl.textContent = lockedTitle;
      document.head.appendChild(titleEl);
    }

    if (docObserver) {
      docObserver.disconnect();
      docObserver = null;
    }

    if (!headObserver) {
      headObserver = new MutationObserver(() => {
        if (!active) return;
        if (hasNavigatedAway()) {
          checkSpaNavigation();
          return;
        }
        const currentTitleEl = document.head && document.head.querySelector('title');
        if (currentTitleEl && currentTitleEl !== observedTitleEl) {
          attachTitleObserver(currentTitleEl);
        }
        enforceTitle();
      });
      headObserver.observe(document.head, { childList: true });
    }

    attachTitleObserver(titleEl);
    return true;
  }

  function enforceTitle() {
    if (!active || !lockedTitle) return;
    const current = document.title;
    if (current && current !== lockedTitle) {
      lastRealTitle = current;
    }
    if (document.title !== lockedTitle) {
      document.title = lockedTitle;
    }
  }

  function activate(title) {
    if (!title) return;
    lockedTitle = title;
    active = true;
    enforceTitle();

    if (!attachNarrowObservers() && !docObserver) {
      docObserver = new MutationObserver(() => {
        if (!active) return;
        enforceTitle();
        attachNarrowObservers();
      });
      docObserver.observe(document, {
        childList: true,
        subtree: true,
      });
    }

    setTimeout(() => {
      if (active && !hasNavigatedAway()) {
        attachNarrowObservers();
        enforceTitle();
      }
    }, 300);
  }

  function markSettled() {
    if (!active) return;
    enforceTitle();
    settledOrigin = location.origin;
    settledPathname = location.pathname;
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => {
      if (active) {
        enforceTitle();
        attachNarrowObservers();
      }
    }, { once: true });

    window.addEventListener('load', () => {
      setTimeout(markSettled, 1200);
    }, { once: true });
  } else {
    setTimeout(markSettled, 600);
  }

  window.addEventListener('popstate', checkSpaNavigation);
  window.addEventListener('hashchange', checkSpaNavigation);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;
    if (message.type === 'ENFORCE_TITLE' && message.title) {
      activate(message.title);
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === 'UNLOCK_TITLE') {
      unlock(true);
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  // Handshake immediately at document_start to ask if this tab is a tracked New Tab
  try {
    chrome.runtime.sendMessage(
      { type: 'QUERY_NEWTAB_TITLE', href: location.href },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response && response.shouldLock && response.title) {
          activate(response.title);
        }
      }
    );
  } catch (_) {
    // Extension context invalidated
  }
})();
