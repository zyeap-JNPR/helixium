const noop = () => void chrome.runtime.lastError;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tab = sender.tab;
  if (!tab) return false;

  switch (msg.type) {
    case "new-tab":
      chrome.tabs.create({ index: tab.index + 1 }, noop);
      return false;

    case "close-tab":
      chrome.tabs.remove(tab.id, noop);
      return false;

    case "restore-tab":
      chrome.sessions.restore(undefined, noop);
      return false;

    case "open-tab":
      chrome.tabs.create({ url: msg.url, active: false, index: tab.index + 1 }, noop);
      return false;

    case "move-tab": {
      chrome.tabs.query({ windowId: tab.windowId }, (tabs) => {
        if (chrome.runtime.lastError || !tabs?.length) return;
        const next = (tab.index + msg.delta + tabs.length) % tabs.length;
        chrome.tabs.update(tabs[next].id, { active: true }, noop);
      });
      return false;
    }

    case "list-tabs": {
      chrome.tabs.query({ currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError || !tabs) {
          sendResponse([]);
          return;
        }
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
      chrome.tabs.update(msg.tabId, { active: true }, noop);
      return false;

    case "open-url":
      if (msg.newTab) {
        chrome.tabs.create({ url: msg.url, index: tab.index + 1 }, noop);
      } else {
        chrome.tabs.update(tab.id, { url: msg.url }, noop);
      }
      return false;

    case "search-places": {
      const q = (msg.query || "").trim();
      Promise.all([
        chrome.history.search({ text: "", maxResults: 200 }).catch(() => []),
        (q ? chrome.bookmarks.search(q) : chrome.bookmarks.getRecent(50)).catch(() => []),
      ]).then(([hist, bms]) => {
        const seen = new Set();
        const items = [];
        for (const entry of [...bms, ...hist]) {
          if (!entry.url || seen.has(entry.url)) continue;
          seen.add(entry.url);
          items.push({ title: entry.title || entry.url, url: entry.url });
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
    if (chrome.runtime.lastError) return;
    const disabled = Array.isArray(res?.disabledHosts) && res.disabledHosts.includes(host);
    chrome.action.setBadgeText({ tabId, text: disabled ? "OFF" : "" }, noop);
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#6c7086" }, noop);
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
