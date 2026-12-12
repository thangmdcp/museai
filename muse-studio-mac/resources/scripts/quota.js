(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && (e.offsetParent !== null || (e.getClientRects && e.getClientRects().length > 0)));
  const txt = (e) => ((e && (e.innerText || e.textContent)) || "").replace(/\u00a0/g, " ").trim();
  const round1 = (n) => Math.round(n * 10) / 10;
  const clampPct = (n) => (Number.isFinite(n) ? Math.max(0, Math.min(100, round1(n))) : null);

  async function waitFor(fn, timeoutMs = 2500, stepMs = 150) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const res = fn();
      if (res) return res;
      await sleep(stepMs);
    }
    return fn();
  }

  function clickEl(e) {
    if (!e) return false;
    try {
      e.scrollIntoView({ block: "nearest", inline: "nearest" });
    } catch {}
    const rect = e.getBoundingClientRect ? e.getBoundingClientRect() : { left: 0, top: 0, width: 10, height: 10 };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const baseOpts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 };
    try {
      if (typeof PointerEvent === "function") {
        e.dispatchEvent(new PointerEvent("pointerdown", { ...baseOpts, pointerId: 1, pointerType: "mouse", isPrimary: true }));
      }
      if (typeof MouseEvent === "function") {
        e.dispatchEvent(new MouseEvent("mousedown", baseOpts));
      }
      if (typeof PointerEvent === "function") {
        e.dispatchEvent(new PointerEvent("pointerup", { ...baseOpts, pointerId: 1, pointerType: "mouse", isPrimary: true }));
      }
      if (typeof MouseEvent === "function") {
        e.dispatchEvent(new MouseEvent("mouseup", baseOpts));
      }
    } catch {}
    e.click();
    return true;
  }

  const DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], [data-radix-dialog-content]';
  const SETTINGS_EXACT_RE = /^(settings|cài\s*đặt|thiết\s*lập)$/i;
  const USAGE_EXACT_RE = /^(usage|sử\s*dụng|hạn\s*mức|quota|credits|token)$/i;
  const USAGE_LOOSE_RE = /(usage|sử\s*dụng|hạn\s*mức|gói\s*(?:&|và)\s*sử\s*dụng|plan\s*(?:&|and)\s*usage|credits)/i;
  const FIVE_H_RE = /(5[\s\-]*(?:hour|hr|giờ|h)\b|giới\s*hạn(?:\s*phiên)?\s*5\s*giờ|phiên\s*(?:hiện\s*tại|5\s*giờ)|current\s*session|session\s*limit)/i;
  const WEEKLY_RE = /(weekly|7[\s\-]*(?:day|ngày)|hàng\s*tuần|mức\s*sử\s*dụng\s*(?:hàng\s*)?tuần|giới\s*hạn\s*tuần|\btuần\b|all\s*models)/i;
  const RESET_RE = /((?:sẽ\s*được\s*)?đặt\s*lại[^.\n]*|resets?\b[^.\n]*|làm\s*mới[^.\n]*)/i;
  const LIMIT_REACHED_RE = /(đạt đến giới hạn|hết hạn mức|vượt quá giới hạn|usage limit reached|out of credits|reached your limit|limit reached)/i;
  const BAR_PCT_SELECTOR = '[role="progressbar"], progress, [style*="width:"], [style*="width :"]';
  const EXCLUDE_BTN_RE = /new\s*(?:chat|thread)|tạo\s*mới|send|gửi|stop|dừng|collapse|expand|sidebar|thu\s*gọn|mở\s*rộng|history|lịch\s*sử|attach|đính\s*kèm|model|upload|tải\s*lên/i;

  function findSettingsTriggers() {
    const out = [];
    const seen = new Set();
    const push = (el) => {
      if (el && vis(el) && !seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    };

    const directSelectors = [
      'button[aria-label="Settings"]',
      'button[aria-label="Cài đặt"]',
      'button[title*="Settings" i]',
      'button[title*="Cài đặt" i]',
      '[data-testid*="settings" i]',
      'a[href*="/settings" i]',
      'a[href*="/usage" i]',
    ];
    for (const sel of directSelectors) {
      Array.from(document.querySelectorAll(sel)).forEach(push);
    }
    Array.from(document.querySelectorAll('button, a, [role="button"]'))
      .filter((e) => vis(e) && e.children.length <= 4 && SETTINGS_EXACT_RE.test(txt(e)))
      .forEach(push);

    const profileSelectors = [
      'button[aria-label*="account" i]',
      'button[aria-label*="profile" i]',
      'button[aria-label*="user" i]',
      'button[aria-label*="tài khoản" i]',
      'button[aria-label*="hồ sơ" i]',
      '[data-testid*="user" i]',
      '[data-testid*="profile" i]',
      '[data-testid*="account" i]',
    ];
    for (const sel of profileSelectors) {
      Array.from(document.querySelectorAll(sel)).forEach(push);
    }

    // Check menu triggers & sidebar/footer profile buttons from bottom-to-top
    const menuTriggers = Array.from(
      document.querySelectorAll('button[aria-haspopup="menu"], aside button, nav button, header button')
    )
      .filter((e) => {
        if (!vis(e)) return false;
        const meta = (txt(e) + " " + (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("title") || "")).trim();
        return !EXCLUDE_BTN_RE.test(meta);
      })
      .reverse();

    menuTriggers
      .filter((e) => /@|\b(free|plus|pro|max)\b|account|profile|user|tài khoản|cài đặt|settings/i.test(txt(e) + " " + (e.getAttribute("aria-label") || "")))
      .forEach(push);
    menuTriggers.filter((e) => e.getAttribute("aria-haspopup") === "menu").forEach(push);
    menuTriggers.slice(0, 3).forEach(push);

    return out.slice(0, 6);
  }

  function findMenuItem(re, excludeEl) {
    return Array.from(document.querySelectorAll('[role="menuitem"], [role="option"], [data-radix-collection-item], a, button, div, span'))
      .filter((e) => {
        if (!vis(e) || e === excludeEl || e.children.length > 4) return false;
        const t = txt(e);
        if (!t || t.length > 48) return false;
        return re.test(t);
      })
      .pop();
  }

  function extractPercentFromText(str) {
    if (!str) return null;
    const remMatch =
      str.match(/(\d+(?:\.\d+)?)\s*%\s*(?:left|remaining|available|còn\s*lại|khả\s*dụng)/i) ||
      str.match(/(?:còn\s*lại|remaining|left|available)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*%/i);
    if (remMatch) {
      const rem = clampPct(parseFloat(remMatch[1] || remMatch[2]));
      if (rem !== null) return { used_percent: clampPct(100 - rem), remaining_percent: rem };
    }
    const usedMatch =
      str.match(/(\d+(?:\.\d+)?)\s*%\s*(?:used|đã\s*sử\s*dụng|đã\s*dùng|đã\s*tiêu)?/i) ||
      str.match(/(?:đã\s*sử\s*dụng|đã\s*dùng|used)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*%/i);
    if (usedMatch) {
      const used = clampPct(parseFloat(usedMatch[1] || usedMatch[2]));
      if (used !== null) return { used_percent: used, remaining_percent: clampPct(100 - used) };
    }
    return null;
  }

  function extractPercentFromBar(el) {
    if (!el) return null;
    const bars = Array.from(el.querySelectorAll(BAR_PCT_SELECTOR));
    for (const bar of bars) {
      const now = parseFloat(bar.getAttribute("aria-valuenow") || "");
      const max = parseFloat(bar.getAttribute("aria-valuemax") || "100") || 100;
      if (Number.isFinite(now) && max > 0) {
        const used = clampPct((now / max) * 100);
        if (used !== null) return { used_percent: used, remaining_percent: clampPct(100 - used) };
      }
      if (bar.tagName === "PROGRESS") {
        const val = Number(bar.value);
        const mx = Number(bar.max) || 100;
        if (Number.isFinite(val) && mx > 0) {
          const used = clampPct((val / mx) * 100);
          if (used !== null) return { used_percent: used, remaining_percent: clampPct(100 - used) };
        }
      }
      const styleWidth = (bar.getAttribute("style") || "").match(/width\s*:\s*(\d+(?:\.\d+)?)\s*%/i);
      if (styleWidth) {
        const used = clampPct(parseFloat(styleWidth[1]));
        if (used !== null) return { used_percent: used, remaining_percent: clampPct(100 - used) };
      }
    }
    return null;
  }

  function extractWindowFromDom(root, targetRe, otherRe, defaultLabel) {
    const candidates = Array.from(root.querySelectorAll("div, section, li, article")).filter((el) => {
      if (!vis(el)) return false;
      const t = txt(el);
      return t.length >= 6 && t.length <= 500 && targetRe.test(t) && !otherRe.test(t);
    });
    const scored = candidates
      .map((el) => {
        const t = txt(el);
        const hasPct = /\d+(?:\.\d+)?\s*%/.test(t) || !!extractPercentFromBar(el);
        const hasReset = RESET_RE.test(t);
        return { el, t, score: (hasPct ? 10 : 0) + (hasReset ? 5 : 0), len: t.length };
      })
      .sort((a, b) => b.score - a.score || a.len - b.len);

    if (!scored.length) return null;
    const best = scored[0];
    const pct = extractPercentFromText(best.t) || extractPercentFromBar(best.el);
    const resetMatch = best.t.match(RESET_RE);
    const firstLine = best.t.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || defaultLabel;
    const limitReached = LIMIT_REACHED_RE.test(best.t) || (pct && pct.used_percent >= 100);
    if (!pct && !resetMatch && !limitReached) return null;
    return {
      label: firstLine.slice(0, 60),
      used_percent: pct ? pct.used_percent : (limitReached ? 100 : null),
      used_text: pct ? `${pct.used_percent}%` : (limitReached ? "100%" : null),
      remaining_percent: pct ? pct.remaining_percent : (limitReached ? 0 : null),
      reset_text: resetMatch ? resetMatch[1].trim().slice(0, 120) : null,
      limit_reached: !!limitReached,
    };
  }

  function extractWindowFromLines(lines, targetRe, otherRe, defaultLabel) {
    const idx = lines.findIndex((l) => targetRe.test(l));
    if (idx === -1) return null;
    const chunk = [];
    for (let i = idx; i < Math.min(lines.length, idx + 5); i++) {
      if (i > idx && otherRe.test(lines[i])) break;
      chunk.push(lines[i]);
    }
    const joined = chunk.join("\n");
    const pct = extractPercentFromText(joined);
    const resetMatch = joined.match(RESET_RE);
    const limitReached = LIMIT_REACHED_RE.test(joined) || (pct && pct.used_percent >= 100);
    if (!pct && !resetMatch && !limitReached) return null;
    return {
      label: (chunk[0] || defaultLabel).slice(0, 60),
      used_percent: pct ? pct.used_percent : (limitReached ? 100 : null),
      used_text: pct ? `${pct.used_percent}%` : (limitReached ? "100%" : null),
      remaining_percent: pct ? pct.remaining_percent : (limitReached ? 0 : null),
      reset_text: resetMatch ? resetMatch[1].trim().slice(0, 120) : null,
      limit_reached: !!limitReached,
    };
  }

  try {
    let dialog = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis);
    const startHref = typeof location !== "undefined" ? location.href : "";

    if (!dialog) {
      const triggers = findSettingsTriggers();
      if (!triggers.length) {
        return {
          ok: false,
          error: "Không tìm thấy nút Cài đặt / Settings trên Muse.ai để đọc hạn mức",
        };
      }

      for (const trigger of triggers) {
        clickEl(trigger);
        const opened = await waitFor(() => {
          const d = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis);
          if (d) return { kind: "dialog", el: d };
          const curHref = typeof location !== "undefined" ? location.href : "";
          if (curHref !== startHref && /settings|usage|account|billing/i.test(curHref)) {
            return { kind: "route" };
          }
          const usageMenu = findMenuItem(USAGE_EXACT_RE, trigger);
          if (usageMenu) return { kind: "menu", el: usageMenu };
          const settingsMenu = findMenuItem(SETTINGS_EXACT_RE, trigger);
          if (settingsMenu) return { kind: "menu", el: settingsMenu };
          const looseUsageMenu = findMenuItem(USAGE_LOOSE_RE, trigger);
          if (looseUsageMenu) return { kind: "menu", el: looseUsageMenu };
          return null;
        }, 900, 100);

        if (opened && opened.kind === "dialog") {
          dialog = opened.el;
          break;
        }
        if (opened && opened.kind === "route") {
          break;
        }
        if (opened && opened.kind === "menu") {
          clickEl(opened.el);
          dialog = await waitFor(
            () => Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis),
            1800,
            100
          );
          if (dialog || (typeof location !== "undefined" && location.href !== startHref)) break;
        }
        // Close wrong menu popup before trying the next candidate trigger
        try {
          if (typeof KeyboardEvent === "function") {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          }
        } catch {}
        await sleep(120);
      }
    }

    const root = dialog || document.querySelector("main") || document.body;
    const clickableTabs = Array.from(
      root.querySelectorAll('[role="tab"], nav button, nav a, aside button, button, a')
    ).filter((e) => {
      if (!vis(e) || e.children.length > 4) return false;
      const t = txt(e);
      return t.length >= 2 && t.length <= 36 && !/@/.test(t);
    });
    const tabNames = Array.from(new Set(clickableTabs.map(txt))).slice(0, 12);

    const usageTab =
      clickableTabs.find((e) => USAGE_EXACT_RE.test(txt(e))) ||
      clickableTabs.find((e) => USAGE_LOOSE_RE.test(txt(e)));

    if (usageTab && usageTab.getAttribute("aria-selected") !== "true") {
      clickEl(usageTab);
      await waitFor(() => {
        const curRoot = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis) || document.body;
        const t = txt(curRoot);
        return FIVE_H_RE.test(t) || WEEKLY_RE.test(t) || /\d+(?:\.\d+)?\s*%/.test(t);
      }, 2200, 120);
    } else {
      await waitFor(() => {
        const curRoot = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis) || document.body;
        const t = txt(curRoot);
        return FIVE_H_RE.test(t) || WEEKLY_RE.test(t) || /\d+(?:\.\d+)?\s*%/.test(t);
      }, 1200, 120);
    }

    const activeRoot =
      Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find(vis) ||
      document.querySelector("main") ||
      document.body;
    const rawText = txt(activeRoot);
    const lines = rawText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

    let fiveHour =
      extractWindowFromDom(activeRoot, FIVE_H_RE, WEEKLY_RE, "Giới hạn 5 giờ") ||
      extractWindowFromLines(lines, FIVE_H_RE, WEEKLY_RE, "Giới hạn 5 giờ");

    let weekly =
      extractWindowFromDom(activeRoot, WEEKLY_RE, FIVE_H_RE, "Giới hạn hàng tuần") ||
      extractWindowFromLines(lines, WEEKLY_RE, FIVE_H_RE, "Giới hạn hàng tuần");

    let plan = null;
    const planLabelMatch = rawText.match(
      /(?:^|\n)(?:Current\s+plan|Your\s+plan|Gói\s*hiện\s*tại|Gói\s*của\s*bạn|Gói)[ \t]*[:\-]?[ \t]*(?:\n[ \t]*)?([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9 +_.-]{1,28})(?=$|\n)/im
    );
    if (planLabelMatch) {
      plan = planLabelMatch[1].trim();
    } else {
      const legacyPlan = rawText.match(/^([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9 +_.-]{1,24}\s+plan)$/im);
      if (legacyPlan) {
        plan = legacyPlan[1].trim();
      } else {
        const tierLine = lines.find((l) => /^(Free|Plus|Pro|Max|Team|Enterprise|Starter|Miễn phí|Nâng cao)(?:\s+Plan)?$/i.test(l));
        if (tierLine) plan = tierLine;
      }
    }

    const genericPct = extractPercentFromText(rawText);
    const globalLimitReached =
      LIMIT_REACHED_RE.test(rawText) ||
      !!(fiveHour && fiveHour.limit_reached) ||
      !!(weekly && weekly.limit_reached);

    const closeBtn = activeRoot.querySelector('button[aria-label="Close" i], button[aria-label="Đóng" i], [data-dismiss]');
    if (closeBtn && vis(closeBtn)) {
      closeBtn.click();
    } else if (dialog && typeof KeyboardEvent === "function") {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }

    if (!fiveHour && !weekly && !genericPct && !plan && !globalLimitReached) {
      const safePreview = lines
        .filter((l) => !/@/.test(l))
        .slice(0, 4)
        .join(" | ")
        .slice(0, 120);
      return {
        ok: false,
        error: `Không đọc được thông số hạn mức trên Muse.ai${tabNames.length ? ` (các mục: ${tabNames.join(", ")})` : ""}${safePreview ? ` [${safePreview}]` : ""}`,
        tab_names: tabNames,
      };
    }

    const primaryPercent =
      (fiveHour && fiveHour.used_text) ||
      (weekly && weekly.used_text) ||
      (genericPct ? `${genericPct.used_percent}%` : null);

    return {
      ok: true,
      plan: plan || null,
      used_percent: primaryPercent,
      five_hour: fiveHour,
      weekly: weekly,
      limit_reached: globalLimitReached,
      tab_names: tabNames,
      source: "muse_settings",
      checked_at: Math.floor(Date.now() / 1000),
    };
  } catch (err) {
    return {
      ok: false,
      error: (err && err.message) || String(err),
    };
  }
})()
