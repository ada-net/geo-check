import { createSettings } from './lib/settings.js';

// The settings are only for the extension's own pages: scripts running in web pages (content/*.js) get no access
// to the storage. storage.session is closed to them by default, storage.local is not. Runs at every worker start.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch((error) => console.error(error));
createSettings().removeStoredKeys().catch((error) => console.error(error));

// A click on the toolbar icon releases the current tab for the check (activeTab) and opens the side panel.
// sidePanel.open must be the first call, without any await before it: it needs the user gesture.
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId }).catch((error) => console.error(error));
  // If the panel is already open it starts the check right away; a panel that is still
  // loading misses the message, then the user clicks "Check page" (the release stays until navigation).
  chrome.runtime.sendMessage({ type: 'granted', tabId: tab.id }).catch(() => {});
});

// The side panel keeps a port open and reports the tab it last checked.
// When the panel closes, the port disconnects and the marks in that tab are removed.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  let tabId = null;
  port.onMessage.addListener((message) => {
    if (Number.isInteger(message?.tabId)) tabId = message.tabId;
  });
  port.onDisconnect.addListener(() => {
    if (tabId === null) return;
    chrome.scripting
      .executeScript({ target: { tabId }, func: () => globalThis.__geoHighlight?.clear() })
      .catch(() => {});
  });
});
