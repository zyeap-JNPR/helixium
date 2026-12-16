(() => {
  "use strict";

  const HINT_CHARS = "sadfjklewcmpgh";
  const SCROLL_STEP = 60;
  const THEMES = [
    "helix",
    "catppuccin-mocha",
    "catppuccin-latte",
    "gruvbox",
    "tokyonight",
    "dracula",
    "nord",
    "kanagawa",
    "rose-pine",
  ];

  function generateHintLabels(count, chars = HINT_CHARS, minLen = 1) {
    if (count <= 0) return [];
    const base = chars.length;
    const len = Math.max(minLen, count <= base ? 1 : Math.ceil(Math.log(count) / Math.log(base)));
    const labels = [];
    for (let i = 0; i < count; i++) {
      let n = i;
      let label = "";
      for (let p = 0; p < len; p++) {
        label = chars[n % base] + label;
        n = Math.floor(n / base);
      }
      labels.push(label);
    }
    return labels;
  }

  function scoreToken(tok, t) {
    const subIdx = t.indexOf(tok);
    if (subIdx !== -1) {
      const boundary = subIdx === 0 || /[\s/_.-]/.test(t[subIdx - 1]) ? 40 : 0;
      return 100 + boundary - subIdx * 0.1 - t.length * 0.01;
    }
    let score = 0;
    let ti = 0;
    let prevMatch = -2;
    for (let qi = 0; qi < tok.length; qi++) {
      const ch = tok[qi];
      const found = t.indexOf(ch, ti);
      if (found === -1) return -1;
      if (found === prevMatch + 1) score += 25;
      if (found === 0 || /[\s/_.-]/.test(t[found - 1])) score += 20;
      score += 10 - (found - ti) * 0.5;
      prevMatch = found;
      ti = found + 1;
    }
    return score - t.length * 0.01;
  }

  function fuzzyScore(query, text) {
    const q = query.trim().toLowerCase();
    if (!q) return 0;
    const t = text.toLowerCase();
    let total = 0;
    for (const tok of q.split(/\s+/)) {
      const s = scoreToken(tok, t);
      if (s < 0) return -1;
      total += s;
    }
    return total;
  }

  function fuzzyMatch(query, text) {
    return fuzzyScore(query, text) >= 0;
  }

  function fuzzyFilter(items, query, getText) {
    if (!query.trim()) return items;
    return items
      .map((item) => ({ item, score: fuzzyScore(query, getText(item)) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }

  function normalizeKey(e) {
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      return `C-${e.key.toLowerCase()}`;
    }
    if (e.key === " ") return "Space";
    return e.key;
  }

  function resolveInputUrl(raw) {
    const s = raw.trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[^\s]+\.[^\s]{2,}$/.test(s)) return `https://${s}`;
    return `https://www.google.com/search?q=${encodeURIComponent(s)}`;
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    if (typeof module !== "undefined") {
      module.exports = { generateHintLabels, fuzzyMatch, fuzzyScore, fuzzyFilter, normalizeKey, resolveInputUrl };
    }
    return;
  }

  const state = {
    mode: "NORMAL", // NORMAL | INSERT | GOTO | SPACE | YANK | VIEW | HINT | FIND | MODAL
    count: "",
    lastFind: "",
    hintAction: "current", // current | new-tab | jump | yank
    hintPrefix: "",
    hints: [],
    theme: "helix",
    smoothScroll: false,
    disabledHosts: [],
    disabled: false,
    toastTimer: null,
    hudVisibleTimer: null,
  };

  let hudEl = null;
  let hintsEl = null;
  let modalEl = null;

  function deepActiveElement() {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const type = (el.type || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "image", "range", "color"].includes(type);
    }
    return false;
  }

  function send(msg, cb) {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime?.lastError) return;
        if (cb) cb(res);
      });
    } catch {
      // Extension context invalidated after reload.
    }
  }

  function applyTheme(el) {
    if (el) el.setAttribute("data-hx-theme", state.theme);
  }

  function syncDisabled() {
    state.disabled = state.disabledHosts.includes(location.hostname);
    if (hudEl) hudEl.style.display = state.disabled ? "none" : "flex";
  }

  function loadSettings() {
    try {
      chrome.storage?.local?.get(["theme", "smoothScroll", "disabledHosts"], (res) => {
        if (!res) return;
        if (THEMES.includes(res.theme)) state.theme = res.theme;
        if (typeof res.smoothScroll === "boolean") state.smoothScroll = res.smoothScroll;
        if (Array.isArray(res.disabledHosts)) state.disabledHosts = res.disabledHosts;
        syncDisabled();
        applyTheme(hudEl);
        applyTheme(modalEl);
        applyTheme(hintsEl);
      });
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes.theme && THEMES.includes(changes.theme.newValue)) {
          state.theme = changes.theme.newValue;
          applyTheme(hudEl);
          applyTheme(modalEl);
          applyTheme(hintsEl);
        }
        if (changes.smoothScroll) {
          state.smoothScroll = Boolean(changes.smoothScroll.newValue);
        }
        if (changes.disabledHosts) {
          state.disabledHosts = Array.isArray(changes.disabledHosts.newValue) ? changes.disabledHosts.newValue : [];
          syncDisabled();
        }
      });
    } catch {
      // Ignore outside extension context.
    }
  }

  function saveSetting(patch) {
    try {
      chrome.storage?.local?.set(patch);
    } catch {
      // Ignore outside extension context.
    }
  }

  function ensureHud() {
    if (window !== window.top) return null;
    if (hudEl && hudEl.isConnected) return hudEl;
    if (!document.documentElement) return null;
    if (!hudEl) {
      hudEl = document.createElement("div");
      hudEl.id = "helixium-hud";
    }
    applyTheme(hudEl);
    hudEl.style.display = state.disabled ? "none" : "flex";
    document.documentElement.appendChild(hudEl);
    return hudEl;
  }

  function renderHud(extra = "") {
    const el = ensureHud();
    if (!el) return;
    const short = {
      NORMAL: "NOR",
      INSERT: "INS",
      GOTO: "GOT",
      SPACE: "SPC",
      YANK: "YNK",
      VIEW: "VIW",
      VISUAL: "SEL",
      HINT: "HNT",
      FIND: "FND",
      MODAL: "PKR",
    }[state.mode] || state.mode;

    el.setAttribute("data-mode", state.mode);
    const parts = [`<span class="hx-badge">${short}</span>`];
    if (state.count) parts.push(`<span>${state.count}</span>`);
    if (extra) parts.push(`<span>${escapeHtml(extra)}</span>`);
    el.innerHTML = parts.join("");
  }

  function toast(msg) {
    clearTimeout(state.toastTimer);
    renderHud(msg);
    state.toastTimer = setTimeout(() => renderHud(), 1400);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function takeCount(fallback = 1) {
    const n = state.count ? Math.min(parseInt(state.count, 10), 9999) : fallback;
    state.count = "";
    return n;
  }

  function setMode(mode) {
    state.mode = mode;
    if (mode !== "NORMAL") state.count = "";
    renderHud();
  }

  function findScrollTarget(dx, dy) {
    const root = document.scrollingElement || document.documentElement;
    if (dy && root.scrollHeight > root.clientHeight) return window;
    if (dx && root.scrollWidth > root.clientWidth) return window;
    const candidates = document.querySelectorAll("main, [role='main'], div, section, article");
    let best = null;
    let bestArea = 0;
    for (const el of candidates) {
      const style = getComputedStyle(el);
      const canY = dy && (style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight > el.clientHeight;
      const canX = dx && (style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth;
      if (!canY && !canX) continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best || window;
  }

  function scrollBehavior() {
    return state.smoothScroll ? "smooth" : "instant";
  }

  function scrollBy(dx, dy) {
    findScrollTarget(dx, dy).scrollBy({ left: dx, top: dy, behavior: scrollBehavior() });
  }

  // --- Link Hints ---
  function getClickableElements() {
    const sel = 'a[href], button, summary, [role="button"], [role="link"], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
    const els = Array.from(document.querySelectorAll(sel));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return els.filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    });
  }

  function startHints(action) {
    clearHints();
    const els = getClickableElements();
    if (!els.length) {
      toast("no links");
      return;
    }
    const labels = generateHintLabels(els.length, HINT_CHARS, action === "jump" ? 2 : 1);
    hintsEl = document.createElement("div");
    hintsEl.id = "helixium-hints";
    applyTheme(hintsEl);
    state.hints = els.map((el, idx) => {
      const r = el.getBoundingClientRect();
      const badge = document.createElement("span");
      badge.className = "hx-hint";
      badge.style.left = `${Math.max(0, r.left)}px`;
      badge.style.top = `${Math.max(0, r.top)}px`;
      badge.textContent = labels[idx];
      hintsEl.appendChild(badge);
      return { el, label: labels[idx], badge };
    });
    document.documentElement.appendChild(hintsEl);
    state.hintAction = action;
    state.hintPrefix = "";
    setMode("HINT");
  }

  function clearHints() {
    if (hintsEl) {
      hintsEl.remove();
      hintsEl = null;
    }
    state.hints = [];
    state.hintPrefix = "";
  }

  function handleHintKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      clearHints();
      setMode("NORMAL");
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      state.hintPrefix = state.hintPrefix.slice(0, -1);
      updateHintBadges();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const ch = e.key.toLowerCase();
    if (!HINT_CHARS.includes(ch)) return;

    e.preventDefault();
    e.stopPropagation();
    state.hintPrefix += ch;

    const matches = state.hints.filter((h) => h.label.startsWith(state.hintPrefix));
    if (!matches.length) {
      clearHints();
      setMode("NORMAL");
      return;
    }
    if (matches.length === 1 && matches[0].label === state.hintPrefix) {
      const target = matches[0].el;
      const action = state.hintAction;
      clearHints();
      setMode("NORMAL");
      activateElement(target, action);
      return;
    }
    updateHintBadges();
  }

  function updateHintBadges() {
    for (const h of state.hints) {
      if (!h.label.startsWith(state.hintPrefix)) {
        h.badge.style.display = "none";
      } else {
        h.badge.style.display = "";
        const rest = h.label.slice(state.hintPrefix.length);
        h.badge.innerHTML = `<span class="hx-hint-matched">${escapeHtml(state.hintPrefix)}</span>${escapeHtml(rest)}`;
      }
    }
    renderHud(state.hintPrefix);
  }

  function activateElement(el, action) {
    if (action === "yank") {
      const text = el.href || el.textContent?.trim() || "";
      copyText(text, text ? "yanked link" : "nothing to yank");
      return;
    }
    if (action === "jump") {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: scrollBehavior() });
      el.focus({ preventScroll: true });
      if (isEditable(el)) setMode("INSERT");
      return;
    }
    if (action === "new-tab" && el.tagName === "A" && el.href) {
      send({ type: "open-tab", url: el.href });
      toast("opened tab");
      return;
    }
    if (isEditable(el)) {
      el.focus();
      setMode("INSERT");
      return;
    }
    el.focus({ preventScroll: true });
    el.click();
  }

  // --- Modals (Tab Picker, Find, Help) ---
  function closeModal() {
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }
    if (state.mode === "MODAL" || state.mode === "FIND") {
      setMode("NORMAL");
    }
  }

  function openTabPicker() {
    closeModal();
    send({ type: "list-tabs" }, (tabs) => {
      if (!tabs || !tabs.length) return;
      setMode("MODAL");
      modalEl = document.createElement("div");
      modalEl.id = "helixium-modal";
      applyTheme(modalEl);
      const input = document.createElement("input");
      input.placeholder = "Switch tab (fuzzy)...";
      const list = document.createElement("div");
      list.className = "hx-list";
      modalEl.append(input, list);
      document.documentElement.appendChild(modalEl);

      let filtered = tabs;
      let selected = Math.max(0, tabs.findIndex((t) => t.active));

      const render = () => {
        list.innerHTML = filtered
          .map(
            (t, i) =>
              `<div class="hx-item" data-idx="${i}" data-selected="${i === selected}">
                <span class="hx-item-title">${escapeHtml(t.title)}</span>
                <span class="hx-item-sub">${escapeHtml(t.url)}</span>
              </div>`
          )
          .join("");
        const selEl = list.querySelector('[data-selected="true"]');
        if (selEl) selEl.scrollIntoView({ block: "nearest" });
      };

      const pick = () => {
        const chosen = filtered[selected];
        closeModal();
        if (chosen) send({ type: "focus-tab", tabId: chosen.id });
      };

      input.addEventListener("input", () => {
        filtered = fuzzyFilter(tabs, input.value, (t) => `${t.title} ${t.url}`);
        selected = 0;
        render();
      });

      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          closeModal();
        } else if (e.key === "Enter") {
          e.preventDefault();
          pick();
        } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
          e.preventDefault();
          if (filtered.length) selected = (selected + 1) % filtered.length;
          render();
        } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
          e.preventDefault();
          if (filtered.length) selected = (selected - 1 + filtered.length) % filtered.length;
          render();
        }
      });

      list.addEventListener("click", (e) => {
        const item = e.target.closest(".hx-item");
        if (!item) return;
        selected = Number(item.getAttribute("data-idx"));
        pick();
      });

      render();
      input.focus();
    });
  }

  function openThemePicker() {
    closeModal();
    setMode("MODAL");
    modalEl = document.createElement("div");
    modalEl.id = "helixium-modal";
    applyTheme(modalEl);
    const input = document.createElement("input");
    input.placeholder = "Select theme (fuzzy)...";
    const list = document.createElement("div");
    list.className = "hx-list";
    modalEl.append(input, list);
    document.documentElement.appendChild(modalEl);

    let filtered = [...THEMES];
    let selected = Math.max(0, THEMES.indexOf(state.theme));

    const render = () => {
      list.innerHTML = filtered
        .map(
          (name, i) =>
            `<div class="hx-item" data-idx="${i}" data-selected="${i === selected}">
              <span class="hx-item-title">${escapeHtml(name)}</span>
              <span class="hx-item-sub">${name === state.theme ? "active" : ""}</span>
            </div>`
        )
        .join("");
    };

    const pick = () => {
      const chosen = filtered[selected];
      closeModal();
      if (chosen) {
        state.theme = chosen;
        applyTheme(hudEl);
        saveSetting({ theme: chosen });
        toast(`theme: ${chosen}`);
      }
    };

    input.addEventListener("input", () => {
      filtered = fuzzyFilter(THEMES, input.value, (t) => t);
      selected = 0;
      render();
    });

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      } else if (e.key === "Enter") {
        e.preventDefault();
        pick();
      } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
        e.preventDefault();
        if (filtered.length) selected = (selected + 1) % filtered.length;
        render();
      } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
        e.preventDefault();
        if (filtered.length) selected = (selected - 1 + filtered.length) % filtered.length;
        render();
      }
    });

    list.addEventListener("click", (e) => {
      const item = e.target.closest(".hx-item");
      if (!item) return;
      selected = Number(item.getAttribute("data-idx"));
      pick();
    });

    render();
    input.focus();
  }

  function toggleSmoothScroll() {
    state.smoothScroll = !state.smoothScroll;
    saveSetting({ smoothScroll: state.smoothScroll });
    toast(`smooth: ${state.smoothScroll ? "on" : "off"}`);
  }

  function disableCurrentHost() {
    const host = location.hostname;
    if (!host) return;
    if (!state.disabledHosts.includes(host)) {
      const next = [...state.disabledHosts, host];
      state.disabledHosts = next;
      syncDisabled();
      saveSetting({ disabledHosts: next });
    }
  }

  function openLauncher(newTab) {
    closeModal();
    setMode("MODAL");
    modalEl = document.createElement("div");
    modalEl.id = "helixium-modal";
    applyTheme(modalEl);
    const input = document.createElement("input");
    input.placeholder = newTab ? "Open URL / search in new tab..." : "Open URL / search...";
    const list = document.createElement("div");
    list.className = "hx-list";
    modalEl.append(input, list);
    document.documentElement.appendChild(modalEl);

    let allItems = [];
    let items = [];
    let selected = -1;

    const render = () => {
      list.innerHTML = items
        .map(
          (item, i) =>
            `<div class="hx-item" data-idx="${i}" data-selected="${i === selected}">
              <span class="hx-item-title">${escapeHtml(item.title)}</span>
              <span class="hx-item-sub">${escapeHtml(item.url)}</span>
            </div>`
        )
        .join("");
      const selEl = list.querySelector('[data-selected="true"]');
      if (selEl) selEl.scrollIntoView({ block: "nearest" });
    };

    const filterItems = () => {
      items = fuzzyFilter(allItems, input.value, (it) => `${it.title} ${it.url}`).slice(0, 25);
      selected = items.length && input.value.trim() ? 0 : -1;
      render();
    };

    const queryPlaces = (q) => {
      send({ type: "search-places", query: q }, (res) => {
        if (!Array.isArray(res)) return;
        const seen = new Set(allItems.map((it) => it.url));
        for (const it of res) {
          if (!seen.has(it.url)) {
            seen.add(it.url);
            allItems.push(it);
          }
        }
        filterItems();
      });
    };

    const launch = () => {
      const target = selected >= 0 && items[selected]
        ? items[selected].url
        : input.value.trim()
          ? resolveInputUrl(input.value)
          : "";
      closeModal();
      if (target) send({ type: "open-url", url: target, newTab });
    };

    input.addEventListener("input", () => {
      filterItems();
      if (input.value.trim()) queryPlaces(input.value);
    });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      } else if (e.key === "Enter") {
        e.preventDefault();
        launch();
      } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
        e.preventDefault();
        if (items.length) selected = (selected + 1) % items.length;
        render();
      } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
        e.preventDefault();
        if (items.length) selected = selected <= 0 ? items.length - 1 : selected - 1;
        render();
      }
    });

    list.addEventListener("click", (e) => {
      const row = e.target.closest(".hx-item");
      if (!row) return;
      selected = Number(row.getAttribute("data-idx"));
      launch();
    });

    queryPlaces("");
    input.focus();
  }

  function openFindPrompt() {
    closeModal();
    setMode("FIND");
    modalEl = document.createElement("div");
    modalEl.id = "helixium-modal";
    applyTheme(modalEl);
    const input = document.createElement("input");
    input.placeholder = "/ find in page...";
    input.value = state.lastFind;
    modalEl.appendChild(input);
    document.documentElement.appendChild(modalEl);

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      } else if (e.key === "Enter") {
        e.preventDefault();
        state.lastFind = input.value;
        closeModal();
        if (state.lastFind) window.find(state.lastFind, false, false, true);
      }
    });
    input.focus();
    input.select();
  }

  function toggleHelp() {
    if (modalEl) {
      closeModal();
      return;
    }
    setMode("MODAL");
    modalEl = document.createElement("div");
    modalEl.id = "helixium-modal";
    modalEl.className = "hx-help-modal";
    applyTheme(modalEl);
    const sections = [
      ["Scrolling & View", [
        ["j / k / h / l", "Scroll down / up / left / right"],
        ["d / C-d, u / C-u", "Half-page down / up"],
        ["C-f / C-b", "Full-page down / up"],
        ["g g / g e", "Top / bottom of page"],
        ["g h / g l", "Far left / right"],
        ["z z", "Center focused element"],
      ]],
      ["Links & Navigation", [
        ["f / F", "Link hints (same / new tab)"],
        ["g w", "Jump to element (2-char label)"],
        ["H / L", "History back / forward"],
        ["r / R", "Reload page"],
      ]],
      ["Tabs & Launcher", [
        ["o / O", "Open URL / history / bookmark"],
        ["Space b", "Fuzzy tab picker"],
        ["g n / g p", "Next / previous tab"],
        ["t / x / X", "New / close / restore tab"],
        ["Space q", "Close current tab"],
      ]],
      ["Yank & Find", [
        ["v", "Visual select mode (h/j/k/l/w/b/e, y)"],
        ["y y / Space y", "Yank selection or URL"],
        ["y f", "Yank link URL via hint"],
        ["/", "Find in page"],
        ["n / N", "Next / previous match"],
      ]],
      ["Modes & Settings", [
        ["i / Esc", "Focus input / exit mode"],
        ["Space t", "Theme picker"],
        ["Space s", "Toggle smooth scroll"],
        ["Space d", "Pause on current site"],
        ["?", "Toggle this help"],
      ]],
    ];
    modalEl.innerHTML = `<div class="hx-help-sections">${sections
      .map(
        ([title, rows]) =>
          `<div><div class="hx-help-title">${escapeHtml(title)}</div>${rows
            .map(
              ([k, d]) =>
                `<div class="hx-help-row"><span class="hx-help-key">${escapeHtml(k)}</span><span class="hx-help-desc">${escapeHtml(d)}</span></div>`
            )
            .join("")}</div>`
      )
      .join("")}</div>`;
    document.documentElement.appendChild(modalEl);
  }

  // --- Key Dispatch ---
  function handleNormal(key) {
    if (/^[1-9]$/.test(key) || (state.count && /^[0-9]$/.test(key))) {
      state.count += key;
      renderHud();
      return true;
    }

    switch (key) {
      case "j": scrollBy(0, SCROLL_STEP * takeCount()); return true;
      case "k": scrollBy(0, -SCROLL_STEP * takeCount()); return true;
      case "h": scrollBy(-SCROLL_STEP * takeCount(), 0); return true;
      case "l": scrollBy(SCROLL_STEP * takeCount(), 0); return true;
      case "d":
      case "C-d": scrollBy(0, window.innerHeight * 0.5 * takeCount()); return true;
      case "u":
      case "C-u": scrollBy(0, -window.innerHeight * 0.5 * takeCount()); return true;
      case "C-f": scrollBy(0, window.innerHeight * 0.9 * takeCount()); return true;
      case "C-b": scrollBy(0, -window.innerHeight * 0.9 * takeCount()); return true;
      case "g": setMode("GOTO"); return true;
      case "Space": setMode("SPACE"); return true;
      case "y": setMode("YANK"); return true;
      case "z": setMode("VIEW"); return true;
      case "v": startVisual(); return true;
      case "f": startHints("current"); return true;
      case "F": startHints("new-tab"); return true;
      case "o": openLauncher(false); return true;
      case "O": openLauncher(true); return true;
      case "H": history.back(); return true;
      case "L": history.forward(); return true;
      case "t": send({ type: "new-tab" }); return true;
      case "x": send({ type: "close-tab" }); return true;
      case "X": send({ type: "restore-tab" }); return true;
      case "r": location.reload(); return true;
      case "R": location.reload(); return true;
      case "/": openFindPrompt(); return true;
      case "n": if (state.lastFind) window.find(state.lastFind, false, false, true); return true;
      case "N": if (state.lastFind) window.find(state.lastFind, false, true, true); return true;
      case "?": toggleHelp(); return true;
      case "i": focusFirstInput(); return true;
      case "Escape":
        state.count = "";
        renderHud();
        return false;
      default:
        state.count = "";
        renderHud();
        return false;
    }
  }

  function handleGoto(key) {
    setMode("NORMAL");
    switch (key) {
      case "g": {
        const t = findScrollTarget(0, -1);
        t.scrollTo({ top: 0, behavior: scrollBehavior() });
        return true;
      }
      case "e": {
        const t = findScrollTarget(0, 1);
        const maxY = t === window ? document.documentElement.scrollHeight : t.scrollHeight;
        t.scrollTo({ top: maxY, behavior: scrollBehavior() });
        return true;
      }
      case "h": findScrollTarget(-1, 0).scrollTo({ left: 0, behavior: scrollBehavior() }); return true;
      case "l": {
        const t = findScrollTarget(1, 0);
        const maxX = t === window ? document.documentElement.scrollWidth : t.scrollWidth;
        t.scrollTo({ left: maxX, behavior: scrollBehavior() });
        return true;
      }
      case "w": startHints("jump"); return true;
      case "n":
      case "t": send({ type: "move-tab", delta: 1 }); return true;
      case "p":
      case "T": send({ type: "move-tab", delta: -1 }); return true;
      case "r": location.reload(); return true;
      default: return true;
    }
  }

  function handleSpace(key) {
    setMode("NORMAL");
    switch (key) {
      case "b": openTabPicker(); return true;
      case "t": openThemePicker(); return true;
      case "s": toggleSmoothScroll(); return true;
      case "d": disableCurrentHost(); return true;
      case "q": send({ type: "close-tab" }); return true;
      case "y": yankSmart(); return true;
      case "/": openFindPrompt(); return true;
      default: return true;
    }
  }

  function handleYank(key) {
    setMode("NORMAL");
    switch (key) {
      case "y": yankSmart(); return true;
      case "f": startHints("yank"); return true;
      default: return true;
    }
  }

  function handleView(key) {
    setMode("NORMAL");
    if (key === "z") {
      const active = deepActiveElement();
      if (active && active !== document.body && active !== document.documentElement) {
        active.scrollIntoView({ block: "center", inline: "nearest", behavior: scrollBehavior() });
      }
    }
    return true;
  }

  function startVisual() {
    const sel = window.getSelection();
    if (!sel) return;
    if (!sel.rangeCount || sel.isCollapsed) {
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const parent = node.parentElement;
        if (!parent) continue;
        const r = parent.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.bottom < 0 || r.top > window.innerHeight) continue;
        const style = getComputedStyle(parent);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const offset = node.nodeValue.search(/\S/);
        sel.collapse(node, Math.max(0, offset));
        sel.modify?.("extend", "forward", "word");
        break;
      }
    }
    setMode("VISUAL");
  }

  function handleVisual(key) {
    if (/^[1-9]$/.test(key) || (state.count && /^[0-9]$/.test(key))) {
      state.count += key;
      renderHud();
      return true;
    }
    const sel = window.getSelection();
    if (!sel) {
      setMode("NORMAL");
      return true;
    }
    const count = takeCount();
    const extend = (dir, gran) => {
      for (let i = 0; i < count; i++) sel.modify?.("extend", dir, gran);
    };
    switch (key) {
      case "h": extend("backward", "character"); return true;
      case "l": extend("forward", "character"); return true;
      case "j": extend("forward", "line"); return true;
      case "k": extend("backward", "line"); return true;
      case "w":
      case "e": extend("forward", "word"); return true;
      case "b": extend("backward", "word"); return true;
      case "0": extend("backward", "lineboundary"); return true;
      case "$": extend("forward", "lineboundary"); return true;
      case "y":
        yankSmart();
        sel.removeAllRanges();
        setMode("NORMAL");
        return true;
      case "v":
      case "Escape":
        sel.removeAllRanges();
        setMode("NORMAL");
        return true;
      default:
        return true;
    }
  }

  function copyText(text, label) {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => toast(label),
      () => toast("clipboard blocked")
    );
  }

  function yankSmart() {
    const sel = window.getSelection()?.toString().trim();
    if (sel) {
      copyText(sel, "yanked selection");
    } else {
      copyText(location.href, "yanked URL");
    }
  }

  function focusFirstInput() {
    const inputs = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"]'));
    const target = inputs.find((el) => {
      if (!isEditable(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (target) {
      target.focus();
      setMode("INSERT");
    } else {
      toast("no input");
    }
  }

  window.addEventListener("keydown", (e) => {
    if (state.disabled || e.isComposing) return;
    if (e.metaKey || e.altKey) return;
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;

    if (state.mode === "HINT") {
      handleHintKey(e);
      return;
    }

    if (state.mode === "MODAL" || state.mode === "FIND") {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
      return;
    }

    const active = deepActiveElement();
    if (isEditable(active)) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        active.blur();
        setMode("NORMAL");
      } else if (state.mode !== "INSERT") {
        setMode("INSERT");
      }
      return;
    }

    if (state.mode === "INSERT") setMode("NORMAL");

    const key = normalizeKey(e);
    let handled = false;
    if (state.mode === "GOTO") handled = handleGoto(key);
    else if (state.mode === "SPACE") handled = handleSpace(key);
    else if (state.mode === "YANK") handled = handleYank(key);
    else if (state.mode === "VIEW") handled = handleView(key);
    else if (state.mode === "VISUAL") handled = handleVisual(key);
    else handled = handleNormal(key);

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  document.addEventListener("focusin", (e) => {
    if (state.mode === "MODAL" || state.mode === "FIND") return;
    if (isEditable(e.target)) setMode("INSERT");
  }, true);

  document.addEventListener("focusout", () => {
    setTimeout(() => {
      if (state.mode === "INSERT" && !isEditable(deepActiveElement())) {
        setMode("NORMAL");
      }
    }, 0);
  }, true);

  loadSettings();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => renderHud(), { once: true });
  } else {
    renderHud();
  }
})();
