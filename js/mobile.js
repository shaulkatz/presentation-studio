/* Phone app shell: bottom tab bar, compact top bar with the
 * connection status pill, a "more" sheet, and big presenter
 * controls. Everything here is inert on a wide screen: the
 * elements exist but app.css only shows them at <=860px, and
 * the tab attribute only drives panel visibility inside that
 * media query. Desktop behaviour is untouched.
 *
 * Hooks for other modules (js/remote.js):
 *   PS.setRemoteStatus(text, state)  state: "ok" | "warn" | "off";
 *                                    empty text hides the pill.
 *                                    Tapping the pill while pairing
 *                                    is needed opens PS.showRemotePairing;
 *                                    otherwise it calls
 *                                    PS.onRemoteStatusClick if set and
 *                                    fires "ps-remote-status-click".
 *   PS.setMobileTab(tab)             "slides" | "tools" | "ai"
 *   PS.getMobileTab()
 *   PS.openMobileMore() / PS.closeMobileMore()
 */
(function () {
  "use strict";
  window.PS = window.PS || {};
  if (PS.__mobileShell) return;
  PS.__mobileShell = true;

  var $ = function (id) { return document.getElementById(id); };
  var currentTab = "slides";
  var sheetOpen = false;
  var lastStatus = null; /* {text, state}, applied once built */
  var built = false;

  function isPhone() {
    return window.matchMedia("(max-width: 860px)").matches;
  }

  /* Small stroke icons, currentColor, no emoji in the chrome. */
  function icon(paths, filled) {
    return '<svg viewBox="0 0 24 24" fill="' +
      (filled ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true">' + paths + "</svg>";
  }
  var ICONS = {
    slides: icon('<rect x="3" y="4" width="18" height="13" rx="2"/>' +
      '<path d="M12 17v3M8 21h8"/>'),
    tools: icon('<path d="M4 7h8M18 7h2M4 12h2M12 12h8M4 17h10M20 17h0"/>' +
      '<circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="12" r="2.2"/>' +
      '<circle cx="17" cy="17" r="2.2"/>'),
    ai: icon('<path d="M12 3l1.9 5.7L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6' +
      'L4.5 10.5l5.6-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8' +
      '-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
    fresh: icon('<rect x="4" y="4" width="16" height="16" rx="4"/>' +
      '<path d="M12 9v6M9 12h6"/>'),
    more: icon('<circle cx="5" cy="12" r="1.7" stroke="none"/>' +
      '<circle cx="12" cy="12" r="1.7" stroke="none"/>' +
      '<circle cx="19" cy="12" r="1.7" stroke="none"/>', true),
    recent: icon('<path d="M4 5v5h5"/><path d="M4.5 10a8 8 0 1 1-.6 5"/>' +
      '<path d="M12 8v4l3 2"/>'),
    present: icon('<rect x="3" y="4" width="18" height="13" rx="2"/>' +
      '<path d="M10.5 8l4.5 2.5-4.5 2.5z" fill="currentColor" stroke="none"/>' +
      '<path d="M12 17v3M8 21h8"/>'),
    settings: icon('<circle cx="12" cy="12" r="3.2"/>' +
      '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1' +
      'M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
    export: icon('<path d="M12 15V4M8 7.5L12 3.5l4 4"/>' +
      '<path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
    undo: icon('<path d="M8 6L4.5 9.5 8 13"/>' +
      '<path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>'),
    redo: icon('<path d="M16 6l3.5 3.5L16 13"/>' +
      '<path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>'),
    chevDown: icon('<path d="M6 9l6 6 6-6"/>'),
    chevNext: icon('<path d="M14.5 5L8 12l6.5 7"/>'),
    chevPrev: icon('<path d="M9.5 5L16 12l-6.5 7"/>'),
    close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
    notes: icon('<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>')
  };

  /* ---- connection status pill in the top bar ---- */
  PS.setRemoteStatus = function (text, state) {
    lastStatus = { text: text || "", state: state || "off" };
    applyStatus();
  };
  function applyStatus() {
    var el = $("remoteStatus");
    if (!el || !lastStatus) return;
    var text = lastStatus.text;
    el.dataset.state = lastStatus.state;
    el.classList.toggle("hidden", !text);
    var label = el.querySelector(".remote-status-text");
    if (label) label.textContent = text;
    el.title = text;
    el.setAttribute("aria-label", "מצב חיבור: " + text);
  }

  /* ---- tabs ---- */
  function renderTabButtons() {
    var nav = $("mobileNav");
    if (!nav) return;
    nav.querySelectorAll("[data-mobile-tab-btn]").forEach(function (btn) {
      var key = btn.dataset.mobileTabBtn;
      var on = sheetOpen ? key === "more" : key === currentTab;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  PS.getMobileTab = function () { return currentTab; };
  PS.setMobileTab = function (tab) {
    if (["slides", "tools", "ai"].indexOf(tab) < 0) return;
    currentTab = tab;
    document.body.dataset.mobileTab = tab;
    closeSheet();
    renderTabButtons();
    if (!isPhone()) return;
    /* Landscape: panel width differs per tab, so the stage must
       refit. Portrait stage height is fixed by width; no refit,
       and no thumbs rebuild under the user's finger. */
    if (window.matchMedia("(orientation: landscape)").matches) {
      requestAnimationFrame(function () {
        window.dispatchEvent(new Event("resize"));
      });
    }
    if (tab === "ai") {
      var box = document.querySelector(".ai-edit-box");
      if (!box) {
        if (PS.toast) PS.toast("עריכת AI זמינה במצגת מאפס");
        return;
      }
      /* Scroll the AI box into view, but never focus the textarea:
         opening the keyboard unasked covers half the phone. The
         user taps the field when ready to type. */
      requestAnimationFrame(function () {
        box.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else if (tab === "slides") {
      requestAnimationFrame(function () {
        var active = document.querySelector("#thumbs .thumb.active");
        if (active) active.scrollIntoView({ block: "nearest" });
      });
    }
  };

  /* ---- "more" sheet ---- */
  function clickById(id) {
    var el = $(id);
    if (el) el.click();
  }
  function syncSheetState() {
    var sheet = $("mobileMoreSheet");
    if (!sheet) return;
    var undo = $("undoBtn"), redo = $("redoBtn");
    var undoItem = sheet.querySelector('[data-sheet="undo"]');
    var redoItem = sheet.querySelector('[data-sheet="redo"]');
    if (undoItem) undoItem.disabled = !!(undo && undo.disabled);
    if (redoItem) redoItem.disabled = !!(redo && redo.disabled);
    /* Export options mirror the real export menu, rebuilt on open
       so labels and actions always match the desktop menu. */
    var sub = sheet.querySelector(".mobile-sheet-sub");
    var menu = $("exportMenu");
    if (sub && menu) {
      sub.innerHTML = "";
      menu.querySelectorAll("[data-export]").forEach(function (item) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mobile-sheet-item mobile-sheet-subitem";
        btn.dataset.exportAction = item.dataset.export;
        btn.textContent = item.textContent.trim();
        sub.appendChild(btn);
      });
    }
  }
  function openSheet() {
    var sheet = $("mobileMoreSheet");
    if (!sheet) return;
    syncSheetState();
    var sub = sheet.querySelector(".mobile-sheet-sub");
    if (sub) sub.classList.add("hidden");
    sheet.classList.remove("hidden");
    sheetOpen = true;
    renderTabButtons();
  }
  function closeSheet() {
    var sheet = $("mobileMoreSheet");
    if (sheet) sheet.classList.add("hidden");
    if (sheetOpen) {
      sheetOpen = false;
      renderTabButtons();
    }
  }
  PS.openMobileMore = openSheet;
  PS.closeMobileMore = closeSheet;

  function onSheetClick(e) {
    var subItem = e.target.closest("[data-export-action]");
    if (subItem) {
      var target = document.querySelector(
        '#exportMenu [data-export="' + subItem.dataset.exportAction + '"]');
      closeSheet();
      if (target) target.click();
      return;
    }
    var item = e.target.closest("[data-sheet]");
    if (!item) {
      if (e.target.classList.contains("mobile-sheet-backdrop"))
        closeSheet();
      return;
    }
    var action = item.dataset.sheet;
    if (action === "export") {
      var sub = $("mobileMoreSheet").querySelector(".mobile-sheet-sub");
      if (sub) sub.classList.toggle("hidden");
      return;
    }
    if (action === "undo" || action === "redo") {
      /* Stay open: undo/redo are often tapped more than once. */
      clickById(action === "undo" ? "undoBtn" : "redoBtn");
      setTimeout(syncSheetState, 0);
      return;
    }
    closeSheet();
    if (action === "recent") clickById("recentBtn");
    else if (action === "present") clickById("presentBtn");
    else if (action === "settings") clickById("settingsBtn");
  }

  /* ---- presenter controls (phone) ----
     presenter.js owns navigation; these buttons only send it the
     same keys a keyboard would: ArrowLeft forward, ArrowRight
     back, Escape exits, N toggles speaker notes. */
  function presenterKey(key) {
    document.dispatchEvent(new KeyboardEvent("keydown", {
      key: key, bubbles: true, cancelable: true
    }));
  }

  function build() {
    if (built || !document.body) return;
    built = true;
    document.body.dataset.mobileTab = currentTab;

    /* Status pill: after the deck title, before the actions. */
    var topbar = $("topbar");
    if (topbar && !$("remoteStatus")) {
      var status = document.createElement("button");
      status.type = "button";
      status.id = "remoteStatus";
      status.dataset.state = "off";
      status.innerHTML = '<span class="remote-dot" aria-hidden="true">' +
        '</span><span class="remote-status-text"></span>';
      var title = $("deckTitle");
      if (title && title.parentNode === topbar)
        topbar.insertBefore(status, title.nextSibling);
      else topbar.appendChild(status);
      status.addEventListener("click", function () {
        if (PS.remoteNeedsPairing && PS.showRemotePairing &&
            (!lastStatus || lastStatus.state !== "ok")) {
          PS.showRemotePairing();
          return;
        }
        if (PS.onRemoteStatusClick) PS.onRemoteStatusClick();
        document.dispatchEvent(new CustomEvent("ps-remote-status-click"));
      });
    }
    if (!lastStatus) lastStatus = { text: "לא מחובר", state: "off" };
    applyStatus();

    /* Bottom tab bar. A body flex child, so it pins to the bottom
       and the workspace shrinks above it; no overlay padding. */
    if (!$("mobileNav")) {
      var nav = document.createElement("nav");
      nav.id = "mobileNav";
      nav.setAttribute("role", "tablist");
      nav.setAttribute("aria-label", "ניווט");
      nav.innerHTML =
        tabBtn("slides", "שקפים", ICONS.slides) +
        tabBtn("tools", "כלים", ICONS.tools) +
        tabBtn("ai", "עריכת AI", ICONS.ai) +
        tabBtn("new", "מצגת חדשה", ICONS.fresh) +
        tabBtn("more", "עוד", ICONS.more);
      document.body.appendChild(nav);
      nav.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-mobile-tab-btn]");
        if (!btn) return;
        var key = btn.dataset.mobileTabBtn;
        if (key === "more") {
          if (sheetOpen) closeSheet(); else openSheet();
        } else if (key === "new") {
          closeSheet();
          clickById("generatorBtn");
          /* generatorBtn focuses the title field, which throws the
             keyboard over the whole sheet. On the phone, let the
             user see the form first and tap a field to type. */
          if (isPhone()) setTimeout(function () {
            var modal = $("generatorModal");
            var active = document.activeElement;
            if (modal && active && modal.contains(active) &&
                active.blur) active.blur();
          }, 60);
        } else {
          PS.setMobileTab(key);
        }
      });
    }

    /* "More" sheet: the desktop top-bar actions, big touch rows,
       each firing the existing button. Export expands in place
       because the real export menu lives in the hidden top bar. */
    if (!$("mobileMoreSheet")) {
      var sheet = document.createElement("div");
      sheet.id = "mobileMoreSheet";
      sheet.className = "hidden";
      sheet.innerHTML =
        '<div class="mobile-sheet-backdrop"></div>' +
        '<div class="mobile-sheet" role="dialog" aria-modal="true" ' +
        'aria-label="עוד פעולות">' +
        '<div class="mobile-sheet-handle" aria-hidden="true"></div>' +
        '<div class="mobile-sheet-title">עוד פעולות</div>' +
        sheetItem("recent", "מצגות אחרונות", ICONS.recent) +
        sheetItem("present", "הצגה", ICONS.present) +
        sheetItem("settings", "הגדרות", ICONS.settings) +
        '<button type="button" class="mobile-sheet-item" ' +
        'data-sheet="export">' + ICONS.export +
        '<span>ייצוא</span><span class="mobile-sheet-chev">' +
        ICONS.chevDown + "</span></button>" +
        '<div class="mobile-sheet-sub hidden"></div>' +
        '<div class="mobile-sheet-pair">' +
        sheetItem("undo", "ביטול", ICONS.undo) +
        sheetItem("redo", "שחזור", ICONS.redo) +
        "</div>" +
        '<button type="button" class="mobile-sheet-item ' +
        'mobile-sheet-close" data-sheet="close">סגירה</button>' +
        "</div>";
      document.body.appendChild(sheet);
      sheet.addEventListener("click", onSheetClick);
    }

    /* Presenter: clear exit, notes, and big prev/next. Inside
       #presenter so it hides with it; CSS shows it only on phone. */
    var presenter = $("presenter");
    if (presenter && !$("mobilePresenterNav")) {
      var pnav = document.createElement("div");
      pnav.id = "mobilePresenterNav";
      pnav.innerHTML =
        '<button type="button" class="mpn-btn mpn-notes" ' +
        'aria-label="הערות דובר">' + ICONS.notes +
        "<span>הערות</span></button>" +
        '<button type="button" class="mpn-btn mpn-exit" ' +
        'aria-label="יציאה מההצגה">' + ICONS.close +
        "<span>יציאה</span></button>" +
        '<button type="button" class="mpn-btn mpn-prev" ' +
        'aria-label="השקף הקודם">' + ICONS.chevPrev +
        "<span>הקודם</span></button>" +
        '<button type="button" class="mpn-btn mpn-next" ' +
        'aria-label="השקף הבא">' + ICONS.chevNext +
        "<span>הבא</span></button>";
      presenter.appendChild(pnav);
      pnav.addEventListener("click", function (e) {
        /* Never let the tap reach the presenter's own click-to-
           advance handler, or next would jump two slides. */
        e.stopPropagation();
        var btn = e.target.closest(".mpn-btn");
        if (!btn) return;
        if (btn.classList.contains("mpn-next")) presenterKey("ArrowLeft");
        else if (btn.classList.contains("mpn-prev"))
          presenterKey("ArrowRight");
        else if (btn.classList.contains("mpn-exit"))
          presenterKey("Escape");
        else if (btn.classList.contains("mpn-notes"))
          presenterKey("n");
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sheetOpen) closeSheet();
    });

    renderTabButtons();
  }

  function tabBtn(key, label, svg) {
    return '<button type="button" class="mobile-tab" role="tab" ' +
      'data-mobile-tab-btn="' + key + '" aria-label="' + label + '">' +
      svg + "<span>" + label + "</span></button>";
  }
  function sheetItem(action, label, svg) {
    return '<button type="button" class="mobile-sheet-item" ' +
      'data-sheet="' + action + '">' + svg +
      "<span>" + label + "</span></button>";
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", build);
  else build();
})();
