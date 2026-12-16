chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tab = sender.tab;
  if (!tab) return false;

  switch (msg.type) {
    case "new-tab":
      chrome.tabs.create({ index: tab.index + 1 });
      return false;

    case "close-tab":
      chrome.tabs.remove(tab.id);
      return false;

    case "restore-tab":
      chrome.sessions.restore();
      return false;

    case "open-tab":
      chrome.tabs.create({ url: msg.url, active: false, index: tab.index + 1 });
      return false;

    case "move-tab": {
      chrome.tabs.query({ windowId: tab.windowId }, (tabs) => {
        if (!tabs.length) return;
        const next = (tab.index + msg.delta + tabs.length) % tabs.length;
        chrome.tabs.update(tabs[next].id, { active: true });
      });
      return false;
    }

    case "list-tabs": {
      chrome.tabs.query({ currentWindow: true }, (tabs) => {
        sendResponse(
          tabs.map((t) => ({
            id: t.id,
            title: t.title || "(untitled)",
            url: t.url || "",
            active: t.active,
          }))
        );
      });
      return true;
    }

    case "focus-tab":
      chrome.tabs.update(msg.tabId, { active: true });
      return false;

    case "open-url":
      if (msg.newTab) {
        chrome.tabs.create({ url: msg.url, index: tab.index + 1 });
      } else {
        chrome.tabs.update(tab.id, { url: msg.url });
      }
      return false;

    case "search-places": {
      const q = (msg.query || "").trim();
      Promise.all([
        chrome.history.search({ text: q, maxResults: 25 }),
        q ? chrome.bookmarks.search(q) : chrome.bookmarks.getRecent(15),
      ]).then(([hist, bms]) => {
        const seen = new Set();
        const items = [];
        for (const entry of [...bms, ...hist]) {
          if (!entry.url || seen.has(entry.url)) continue;
          seen.add(entry.url);
          items.push({ title: entry.title || entry.url, url: entry.url });
          if (items.length >= 25) break;
        }
        sendResponse(items);
      });
      return true;
    }

    default:
      return false;
  }
});

function updateActionBadge(tabId, url) {
  if (!url || !url.startsWith("http")) return;
  const host = new URL(url).hostname;
  chrome.storage.local.get(["disabledHosts"], (res) => {
    const disabled = Array.isArray(res?.disabledHosts) && res.disabledHosts.includes(host);
    chrome.action.setBadgeText({ tabId, text: disabled ? "OFF" : "" });
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#6c7086" });
  });
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.url || !tab.url.startsWith("http")) return;
  const host = new URL(tab.url).hostname;
  chrome.storage.local.get(["disabledHosts"], (res) => {
    const list = Array.isArray(res?.disabledHosts) ? res.disabledHosts : [];
    const next = list.includes(host) ? list.filter((h) => h !== host) : [...list, host];
    chrome.storage.local.set({ disabledHosts: next }, () => updateActionBadge(tab.id, tab.url));
  });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (!chrome.runtime.lastError && tab) updateActionBadge(tab.id, tab.url);
  });
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete" && tab) updateActionBadge(tabId, tab.url);
});
