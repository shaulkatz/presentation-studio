/* Phone remote control: the PC runs Codex, the phone drives.
 *
 * Two ways in, same studio:
 *  - On the PC (GitHub Pages or file): companion is loopback, no
 *    pairing, exactly as before.
 *  - On the phone: the companion itself serves the studio over the
 *    home network or Tailscale (http://<pc>:17321). A one-time
 *    6-digit pairing code from the companion window exchanges for a
 *    device token kept in this browser; every companion call then
 *    carries it. The deck library syncs through the companion, so a
 *    deck built on the phone is in the library on the PC and the
 *    other way round.
 * Settings carry a control center for the PC itself: addresses
 * and pairing code, Codex/autostart state, companion update and
 * dev tasks, all from the phone (see the settings section).
 */
(function () {
  var TOKEN_KEY = "presentation-studio-remote-token";
  var loc = (typeof location !== "undefined") ? location : null;
  var servedByCompanion = !!(loc && loc.port === "17321" &&
    /^https?:$/.test(loc.protocol));
  var onLoopback = !!(loc &&
    (loc.hostname === "127.0.0.1" || loc.hostname === "localhost" ||
     loc.hostname === "::1"));
  if (servedByCompanion) PS.COMPANION_URL = loc.origin;
  PS.remoteServedByCompanion = servedByCompanion;
  PS.remoteNeedsPairing = servedByCompanion && !onLoopback;

  PS.remoteToken = function () {
    try { return localStorage.getItem(TOKEN_KEY) || ""; }
    catch (e) { return ""; }
  };
  function saveToken(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  function companionBase() {
    return String(PS.COMPANION_URL || "http://127.0.0.1:17321")
      .replace(/\/$/, "");
  }
  function remoteFetch(pathname, options, timeoutMs) {
    options = options || {};
    options.headers = Object.assign({}, options.headers || {});
    var token = PS.remoteToken();
    if (token) options.headers["x-ps-remote-token"] = token;
    if (PS.STUDIO_PAGE_VERSION)
      options.headers["x-ps-studio-version"] =
        PS.STUDIO_PAGE_VERSION;
    if (options.body && !options.headers["Content-Type"])
      options.headers["Content-Type"] = "application/json";
    var controller = (typeof AbortController !== "undefined")
      ? new AbortController() : null;
    var timer = null;
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); },
        timeoutMs || 4000);
    }
    return fetch(companionBase() + pathname, options).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }
  PS.remoteFetch = remoteFetch;

  /* ---- connection status (pill in the phone top bar) ---- */
  var lastHealth = null;
  var lastLibrarySyncAt = 0;
  function setStatus(text, state) {
    if (PS.setRemoteStatus) PS.setRemoteStatus(text, state);
  }
  PS.remoteHealth = function () { return lastHealth; };

  /* A phone page left open across a self-update keeps running
     the old studio JS. That old code orchestrates builds in the
     phone browser, so locking the phone kills the build with
     "local server unavailable" even though the computer is up.
     When health/status report a different studio version than
     this page, save the build draft and reload once into the
     current studio, where builds run on the computer. */
  var DRAFT_KEY = "presentation-studio-build-draft";
  var reloadingForVersion = "";
  function saveBuildDraft() {
    if (typeof document === "undefined") return;
    function val(id) {
      var el = document.getElementById(id);
      return el ? el.value : "";
    }
    var modal = document.getElementById("generatorModal");
    var draft = {
      request: val("aiRequest"), slideCount: val("aiSlideCount"),
      audience: val("aiAudience"),
      styleGuidance: val("styleGuidance"),
      modalOpen: !!(modal && !modal.classList.contains("hidden"))
    };
    try {
      if (draft.request || draft.modalOpen)
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch (e) {}
  }
  function restoreBuildDraft() {
    if (typeof document === "undefined") return;
    var draft = null;
    try {
      draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (draft) localStorage.removeItem(DRAFT_KEY);
    } catch (e) {}
    if (!draft) return;
    function set(id, value) {
      var el = document.getElementById(id);
      if (el && value) el.value = value;
    }
    set("aiRequest", draft.request);
    set("aiSlideCount", draft.slideCount);
    set("aiAudience", draft.audience);
    set("styleGuidance", draft.styleGuidance);
    if (draft.modalOpen) {
      var modal = document.getElementById("generatorModal");
      if (modal) modal.classList.remove("hidden");
    }
    if (draft.request && PS.toast)
      PS.toast("הסטודיו עודכן והדף נטען מחדש. הבקשה נשמרה, " +
        "אפשר לבנות עכשיו; הבנייה תרוץ על המחשב.", 7000);
  }
  function maybeReloadForNewStudio(serverVersion) {
    if (!servedByCompanion || !serverVersion ||
        !PS.STUDIO_PAGE_VERSION ||
        serverVersion === PS.STUDIO_PAGE_VERSION ||
        reloadingForVersion === serverVersion)
      return false;
    try {
      if (sessionStorage.getItem("ps-reloaded-for") ===
          serverVersion) return false;
      sessionStorage.setItem("ps-reloaded-for", serverVersion);
    } catch (e) {}
    reloadingForVersion = serverVersion;
    saveBuildDraft();
    if (PS.toast) PS.toast("המחשב עודכן לגרסה חדשה של הסטודיו. " +
      "טוען את הדף מחדש כדי שהבנייה תרוץ על המחשב…", 5000);
    var url = new URL(loc.href);
    url.searchParams.set("v", serverVersion);
    setTimeout(function () { loc.replace(url.toString()); }, 350);
    return true;
  }
  PS.maybeReloadForNewStudio = maybeReloadForNewStudio;
  function probe() {
    return remoteFetch("/health", { method: "GET" }, 3500)
      .then(function (res) {
        return res.json().catch(function () { return null; });
      })
      .then(function (health) {
        if (!health || health.service !== "presentation-studio-companion") {
          lastHealth = null;
          setStatus("המחשב לא מחובר", "off");
          return null;
        }
        lastHealth = health;
        if (maybeReloadForNewStudio(health.studioVersion))
          return health;
        if (health.pairingRequired) {
          setStatus("צריך צימוד למחשב", "warn");
          showPairing();
        } else if (health.codex && (health.codex.ready ||
            health.codex.planningReady)) {
          setStatus("המחשב מחובר", "ok");
        } else {
          setStatus("המחשב מחובר, Codex לא מוכן", "warn");
        }
        if (!health.pairingRequired) hidePairing();
        renderSettingsBox();
        maybeFetchStatus();
        /* Shared library, both ways: a deck built or edited on
           the computer appears here, and the other way round,
           without reopening the studio. Throttled; the library
           list itself also merges remote metadata on open. */
        if (!health.pairingRequired &&
            Date.now() - lastLibrarySyncAt > 60000) {
          lastLibrarySyncAt = Date.now();
          syncLibraryFromRemote();
        }
        return health;
      })
      .catch(function () {
        lastHealth = null;
        setStatus("המחשב לא מחובר", "off");
        renderSettingsBox();
        return null;
      });
  }
  PS.probeRemote = probe;

  /* ---- pairing overlay (phone, first time) ---- */
  var pairingShown = false;
  function hidePairing() {
    if (!pairingShown || typeof document === "undefined") return;
    var overlay = document.querySelector(".remote-pair-overlay");
    if (overlay) overlay.remove();
    pairingShown = false;
  }
  function showPairing() {
    if (pairingShown || typeof document === "undefined") return;
    pairingShown = true;
    var overlay = document.createElement("div");
    overlay.className = "remote-pair-overlay";
    overlay.innerHTML =
      '<div class="remote-pair-card">' +
      "<h2>צימוד למחשב</h2>" +
      "<p>בחלון השרת על המחשב מופיע קוד צימוד בן 6 ספרות. " +
      "הקלידו אותו כאן פעם אחת, והטלפון יישאר מצומד. " +
      "המחשב הוא זה שמריץ את Codex, הטלפון רק שולט.</p>" +
      '<input class="remote-pair-code" inputmode="numeric" ' +
      'autocomplete="one-time-code" maxlength="6" dir="ltr" ' +
      'placeholder="000000" aria-label="קוד צימוד">' +
      '<p class="remote-pair-error hidden"></p>' +
      '<button type="button" class="btn btn-primary remote-pair-go">' +
      "צמד למחשב</button>" +
      "<p class=\"remote-pair-hint\">אחרי הצימוד: שיתוף ← " +
      "הוספה למסך הבית, וזה ייפתח כמו אפליקציה במסך מלא.</p>" +
      "</div>";
    document.body.appendChild(overlay);
    var input = overlay.querySelector(".remote-pair-code");
    var error = overlay.querySelector(".remote-pair-error");
    var go = overlay.querySelector(".remote-pair-go");
    function submit() {
      var code = String(input.value || "").replace(/\D/g, "");
      if (code.length !== 6) {
        error.textContent = "הקוד הוא 6 ספרות, כמו בחלון השרת על המחשב.";
        error.classList.remove("hidden");
        return;
      }
      go.disabled = true;
      go.textContent = "מצמד…";
      remoteFetch("/remote/pair", {
        method: "POST", body: JSON.stringify({ code: code })
      }, 8000).then(function (res) {
        return res.json().catch(function () { return null; })
          .then(function (data) { return { res: res, data: data }; });
      }).then(function (out) {
        if (out.res.ok && out.data && out.data.token) {
          saveToken(out.data.token);
          overlay.remove();
          pairingShown = false;
          if (PS.toast) PS.toast("הטלפון צומד למחשב. אפשר לבנות מצגת.");
          probe().then(function () { syncLibraryFromRemote(); });
          return;
        }
        go.disabled = false;
        go.textContent = "צמד למחשב";
        error.textContent = (out.data && out.data.error) ||
          "הצימוד נכשל. בדקו את הקוד בחלון השרת ונסו שוב.";
        error.classList.remove("hidden");
      }).catch(function () {
        go.disabled = false;
        go.textContent = "צמד למחשב";
        error.textContent = "המחשב לא ענה. ודאו שחלון השרת פתוח " +
          "ושהטלפון והמחשב על אותה רשת, או ש־Tailscale פעיל בשניהם.";
        error.classList.remove("hidden");
      });
    }
    go.addEventListener("click", submit);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") submit();
    });
    setTimeout(function () { input.focus(); }, 60);
  }
  PS.showRemotePairing = showPairing;

  /* ---- shared deck library through the companion ---- */
  var remoteMetaCache = null;
  var remoteMetaAt = 0;
  function fetchRemoteMeta() {
    if (remoteMetaCache && Date.now() - remoteMetaAt < 15000)
      return Promise.resolve(remoteMetaCache);
    return remoteFetch("/remote/decks", { method: "GET" }, 3000)
      .then(function (res) {
        if (!res.ok) throw new Error("remote decks " + res.status);
        return res.json();
      })
      .then(function (data) {
        remoteMetaCache = (data && data.decks) || [];
        remoteMetaAt = Date.now();
        return remoteMetaCache;
      })
      .catch(function () { return null; });
  }
  function syncLibraryFromRemote() {
    /* Pull anything newer than the local copy into the local
       library, so the newest deck overall is what opens. */
    return fetchRemoteMeta().then(function (meta) {
      if (!meta || !meta.length || !origList) return;
      return origList().then(function (local) {
        var byId = {};
        local.forEach(function (r) { byId[r.id] = r; });
        var jobs = meta.filter(function (r) {
          return !byId[r.id] ||
            (r.updatedAt || 0) > (byId[r.id].updatedAt || 0);
        }).slice(0, 5).map(function (r) {
          return fetchRemoteDeck(r.id).then(function (deck) {
            if (deck && origSave) return origSave(deck).catch(function () {});
          });
        });
        return Promise.all(jobs);
      });
    }).catch(function () {});
  }
  PS.syncLibraryFromRemote = syncLibraryFromRemote;

  function fetchRemoteDeck(id) {
    return remoteFetch("/remote/decks/" + encodeURIComponent(id),
      { method: "GET" }, 20000)
      .then(function (res) {
        if (!res.ok) return null;
        return res.json().catch(function () { return null; });
      })
      .then(function (data) {
        var record = data && (data.record || data);
        return record && record.deck
          ? PS.normalizeDeck(record.deck) : null;
      })
      .catch(function () { return null; });
  }

  var pushTimer = null;
  var pendingPush = null;
  var lastPushedAt = {};
  function schedulePush(deck) {
    if (!deck || !deck.id) return;
    if (lastPushedAt[deck.id] === deck.updatedAt) return;
    pendingPush = deck;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      var toPush = pendingPush;
      pendingPush = null;
      if (!toPush) return;
      var record = {
        id: toPush.id, title: toPush.title || "מצגת",
        updatedAt: toPush.updatedAt || Date.now(),
        slideCount: (toPush.slides || []).length,
        kind: toPush.kind || "template", deck: toPush
      };
      remoteFetch("/remote/decks/" + encodeURIComponent(toPush.id), {
        method: "PUT", body: JSON.stringify(record)
      }, 30000).then(function (res) {
        if (res.ok) {
          lastPushedAt[toPush.id] = record.updatedAt;
          remoteMetaCache = null;
        }
      }).catch(function () { /* companion off: local save stands */ });
    }, 1200);
  }

  var origSave = PS.saveDeckNow || null;
  var origList = PS.listRecentDecks || null;
  var origLoad = PS.loadDeckById || null;
  var origDelete = PS.deleteRecentDeck || null;
  if (origSave) {
    PS.saveDeckNow = function (deck) {
      return origSave(deck).then(function (ok) {
        schedulePush(deck || PS.state.deck);
        return ok;
      });
    };
  }
  if (origList) {
    PS.listRecentDecks = function () {
      return Promise.all([origList(), fetchRemoteMeta()])
        .then(function (pair) {
          var byId = {};
          pair[0].forEach(function (r) { byId[r.id] = r; });
          (pair[1] || []).forEach(function (r) {
            if (!byId[r.id] ||
                (r.updatedAt || 0) > (byId[r.id].updatedAt || 0))
              byId[r.id] = r;
          });
          return Object.keys(byId).map(function (k) { return byId[k]; })
            .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
        });
    };
  }
  if (origLoad) {
    PS.loadDeckById = function (id) {
      return Promise.all([origLoad(id), fetchRemoteMeta()])
        .then(function (pair) {
          var local = pair[0];
          var meta = (pair[1] || []).filter(function (r) {
            return r.id === id;
          })[0];
          var remoteNewer = meta && (!local ||
            (meta.updatedAt || 0) > (local.updatedAt || 0));
          if (!remoteNewer) return local;
          return fetchRemoteDeck(id).then(function (deck) {
            if (!deck) return local;
            lastPushedAt[deck.id] = deck.updatedAt;
            if (origSave) origSave(deck).catch(function () {});
            return deck;
          });
        });
    };
  }
  if (origDelete) {
    PS.deleteRecentDeck = function (id) {
      remoteMetaCache = null;
      remoteFetch("/remote/decks/" + encodeURIComponent(id),
        { method: "DELETE" }, 5000).catch(function () {});
      return origDelete(id);
    };
  }

  /* ---- build-outcome notifications ----
     A build takes minutes and the user walks away, so its end
     (done or failed) must announce itself. Layers, best first:
     1. System notification, when the platform allows it:
        secure context (https or localhost) + permission. Shown
        through the service worker (sw.js) so a click refocuses
        the studio; plain Notification constructor as fallback.
     2. In-app banner + sound + vibration + title flash + app
        badge, which work everywhere the page is alive.
     Honest limit: on the plain-http home-network address
     (http://192.168.x.x:17321) iOS allows no system
     notification and no service worker, and a locked or closed
     app runs no JS. The build still finishes on the computer;
     the notice then fires the moment the app is reopened and
     reattaches to the job (resumeBuildJob). The settings box
     says exactly this instead of promising a lock-screen push
     this address cannot deliver. */
  var NOTIFIED_KEY = "presentation-studio-notified-builds";
  var notifyAudio = null;
  var swRegistration = null;
  var baseTitle = (typeof document !== "undefined" && document.title) ||
    "סטודיו מצגות";

  function notificationSupported() {
    return typeof window !== "undefined" &&
      "Notification" in window && !!window.isSecureContext;
  }
  PS.buildNotificationState = function () {
    var secure = typeof window !== "undefined" &&
      !!window.isSecureContext;
    var supported = notificationSupported();
    return {
      secure: secure,
      supported: supported,
      permission: supported ? Notification.permission : "unsupported",
      standalone: !!(typeof navigator !== "undefined" &&
        (navigator.standalone ||
         (typeof window !== "undefined" && window.matchMedia &&
          window.matchMedia("(display-mode: standalone)").matches)))
    };
  };
  function unlockNotifyAudio() {
    /* Must be created/resumed inside a user gesture (build
       click, settings button); later, at build end, it can
       only play if this already happened. */
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!notifyAudio) notifyAudio = new Ctx();
      if (notifyAudio.state === "suspended") notifyAudio.resume();
    } catch (e) {}
  }
  function registerServiceWorker() {
    if (swRegistration) return Promise.resolve(swRegistration);
    if (typeof navigator === "undefined" ||
        !("serviceWorker" in navigator) ||
        !window.isSecureContext ||
        !/^https?:$/.test(loc ? loc.protocol : ""))
      return Promise.resolve(null);
    return navigator.serviceWorker.register("sw.js")
      .then(function (reg) { swRegistration = reg; return reg; })
      .catch(function () { return null; });
  }
  /* Call from a user gesture: the build button, or the
     settings enable button. Never blocks the build. */
  PS.requestBuildNotifications = function () {
    unlockNotifyAudio();
    if (!notificationSupported())
      return Promise.resolve(PS.buildNotificationState());
    registerServiceWorker();
    if (Notification.permission !== "default")
      return Promise.resolve(PS.buildNotificationState());
    try {
      return Promise.resolve(Notification.requestPermission())
        .then(function () {
          renderSettingsBox();
          return PS.buildNotificationState();
        })
        .catch(function () { return PS.buildNotificationState(); });
    } catch (e) {
      return Promise.resolve(PS.buildNotificationState());
    }
  };
  function alreadyNotified(tag) {
    if (!tag) return false;
    try {
      var seen = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || "[]");
      if (seen.indexOf(tag) >= 0) return true;
      seen.push(tag);
      localStorage.setItem(NOTIFIED_KEY,
        JSON.stringify(seen.slice(-20)));
    } catch (e) {}
    return false;
  }
  function notifyBeep(ok) {
    try {
      if (!notifyAudio || notifyAudio.state !== "running") return;
      var notes = ok ? [880, 1318.5] : [392, 261.6];
      notes.forEach(function (freq, i) {
        var osc = notifyAudio.createOscillator();
        var gain = notifyAudio.createGain();
        var at = notifyAudio.currentTime + i * 0.18;
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
        osc.connect(gain);
        gain.connect(notifyAudio.destination);
        osc.start(at);
        osc.stop(at + 0.36);
      });
    } catch (e) {}
  }
  function showOutcomeBanner(ok, title, body) {
    if (typeof document === "undefined" || !document.body) return;
    var old = document.querySelector(".build-outcome-banner");
    if (old) old.remove();
    var banner = document.createElement("div");
    banner.className = "build-outcome-banner";
    banner.dataset.kind = ok ? "ok" : "error";
    banner.setAttribute("role", "status");
    var text = document.createElement("div");
    var head = document.createElement("b");
    head.textContent = title;
    text.appendChild(head);
    if (body) {
      var line = document.createElement("span");
      line.textContent = body;
      text.appendChild(line);
    }
    var close = document.createElement("button");
    close.type = "button";
    close.className = "build-outcome-close";
    close.setAttribute("aria-label", "סגירת ההתראה");
    close.textContent = "✕";
    close.addEventListener("click", function () { banner.remove(); });
    banner.appendChild(text);
    banner.appendChild(close);
    document.body.appendChild(banner);
    setTimeout(function () {
      if (banner.parentNode) banner.remove();
    }, 20000);
  }
  function flashTitle(ok) {
    if (typeof document === "undefined" || !document.hidden) return;
    document.title = (ok ? "✓ המצגת מוכנה — " : "✕ הבנייה נכשלה — ") +
      baseTitle;
  }
  function clearOutcomeMarks() {
    if (typeof document !== "undefined" &&
        document.title !== baseTitle)
      document.title = baseTitle;
    try {
      if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch (e) {}
  }
  /* One call per build outcome, deduped by tag across reloads
     and reattachments, so the same finished job never
     announces itself twice. */
  PS.notifyBuildOutcome = function (outcome) {
    outcome = outcome || {};
    var ok = !!outcome.ok;
    var title = outcome.title ||
      (ok ? "המצגת מוכנה" : "הבנייה נכשלה");
    var body = String(outcome.body || "").slice(0, 220);
    if (alreadyNotified(outcome.tag)) return false;
    showOutcomeBanner(ok, title, body);
    notifyBeep(ok);
    try {
      if (navigator.vibrate)
        navigator.vibrate(ok ? [180, 90, 180] : [320, 120, 320]);
    } catch (e) {}
    flashTitle(ok);
    try {
      if (navigator.setAppBadge) navigator.setAppBadge(1);
    } catch (e) {}
    if (notificationSupported() &&
        Notification.permission === "granted") {
      var options = {
        body: body,
        tag: outcome.tag || "presentation-studio-build",
        icon: "icon.svg",
        badge: "icon.svg",
        dir: "rtl",
        lang: "he",
        data: { url: loc ? loc.href : "./" }
      };
      registerServiceWorker().then(function (reg) {
        if (reg && reg.showNotification)
          return reg.showNotification(title, options);
        var note = new Notification(title, options);
        note.onclick = function () {
          try { window.focus(); } catch (e) {}
          note.close();
        };
        return null;
      }).catch(function () {
        try { new Notification(title, options); } catch (e) {}
      });
    }
    return true;
  };

  /* ---- server-side build (companion v14) ----
     The phone submits the brief once; the computer runs the
     whole staged build detached and saves the deck into the
     shared library. This side only polls short status
     requests. A disconnect, screen lock or app switch is a
     reconnect, never a failed build: polling keeps going, and
     if the app was closed entirely, start() reattaches to the
     stored job and reports the finished deck. */
  var BUILD_JOB_KEY = "presentation-studio-build-job";
  function storeBuildJob(id) {
    try {
      if (id) localStorage.setItem(BUILD_JOB_KEY, id);
      else localStorage.removeItem(BUILD_JOB_KEY);
    } catch (e) {}
  }
  function storedBuildJob() {
    try { return localStorage.getItem(BUILD_JOB_KEY) || ""; }
    catch (e) { return ""; }
  }
  /* An older companion could store a raw runtime message as the
     job error ("fetch failed" from a five-minute socket cut).
     The phone never shows that: network wording becomes an
     actionable Hebrew sentence, Hebrew passes through. */
  function friendlyBuildError(message) {
    var text = String(message || "").trim();
    if (!text || /fetch failed|failed to fetch|networkerror|load failed/i.test(text))
      return "החיבור לשרת המקומי על המחשב נקטע באמצע הבנייה. " +
        "ודאו שהמחשב דולק ולא במצב שינה וחלון השרת פתוח, " +
        "עדכנו את המחשב מהטלפון (הגדרות ← שלט מהטלפון) ונסו " +
        "לבנות שוב. הבקשה נשמרה במסך.";
    return text;
  }
  function pollBuildJob(id, onStatus) {
    var reconnecting = false;
    function poll() {
      return remoteFetch("/remote/build/" + encodeURIComponent(id),
        { method: "GET" }, 8000)
        .then(function (res) {
          return res.json().catch(function () { return null; })
            .then(function (data) { return { res: res, data: data }; });
        })
        .then(function (out) {
          if (out.res.status === 404) {
            storeBuildJob("");
            PS.notifyBuildOutcome({
              ok: false, tag: "build-" + id + "-gone",
              title: "הבנייה נכשלה",
              body: (out.data && out.data.error) ||
                "משימת הבנייה לא נמצאה על המחשב."
            });
            var gone = new Error((out.data && out.data.error) ||
              "משימת הבנייה לא נמצאה על המחשב.");
            gone.code = "BUILD_JOB_NOT_FOUND";
            gone.terminal = true;
            throw gone;
          }
          if (!out.res.ok || !out.data || !out.data.job)
            throw new Error("build status " + out.res.status);
          reconnecting = false;
          var job = out.data.job;
          if (job.state === "done") {
            storeBuildJob("");
            if (onStatus) onStatus("המצגת נבנתה על המחשב, טוען אותה מהספרייה המשותפת…");
            return syncLibraryFromRemote().then(function () {
              return PS.loadDeckById(job.deckId);
            }).then(function (deck) {
              if (!deck) {
                PS.notifyBuildOutcome({
                  ok: false, tag: "build-" + id + "-load-failed",
                  title: "המצגת נבנתה, אבל לא נטענה כאן",
                  body: "היא נשמרה בספרייה המשותפת על המחשב. " +
                    "פתחו אותה מהספרייה (מצגות אחרונות)."
                });
                var loadErr = new Error("המצגת נבנתה על המחשב ונשמרה " +
                  "בספרייה המשותפת, אבל לא הצלחתי לטעון אותה כאן. " +
                  "פתחו אותה מהספרייה (מצגות אחרונות).");
                loadErr.terminal = true;
                throw loadErr;
              }
              PS.notifyBuildOutcome({
                ok: true, tag: "build-" + id + "-done",
                title: "המצגת מוכנה",
                body: (deck.title || "מצגת") + " (" +
                  (deck.slides ? deck.slides.length : 0) +
                  " שקופיות), נבנתה על המחשב ונשמרה בספרייה."
              });
              if (job.planner && !deck.planner) deck.planner = job.planner;
              if (job.needsCompletion) {
                deck.needsCompletion = true;
                deck.requestedSlideCount = job.requestedSlideCount;
              }
              return deck;
            });
          }
          if (job.state === "failed") {
            storeBuildJob("");
            PS.notifyBuildOutcome({
              ok: false, tag: "build-" + id + "-failed",
              title: "הבנייה נכשלה",
              body: friendlyBuildError(job.error)
            });
            var failed = new Error(friendlyBuildError(job.error));
            failed.terminal = true;
            failed.needsCompletion = !!job.needsCompletion;
            failed.requestedSlideCount = job.requestedSlideCount;
            throw failed;
          }
          if (onStatus && job.statusText) onStatus(job.statusText);
          return new Promise(function (resolve) {
            setTimeout(resolve, 2500);
          }).then(poll);
        })
        .catch(function (err) {
          /* Terminal outcomes (done-but-unloadable, failed,
             job gone) end the poll; only transport failures
             reconnect. */
          if (err && err.terminal) throw err;
          /* Network drop / server restarting / phone locked:
             the build keeps running on the computer. Keep
             polling and say so, instead of dying with
             "local server unavailable". */
          if (!reconnecting) {
            reconnecting = true;
            if (onStatus) onStatus("החיבור למחשב נקטע לרגע. הבנייה " +
              "ממשיכה על המחשב עד הסוף, מתחבר מחדש…");
          }
          return new Promise(function (resolve) {
            setTimeout(resolve, 4000);
          }).then(poll);
        });
    }
    return poll();
  }
  PS.buildDeckOnComputer = function (opts, onStatus) {
    var serializable = {};
    Object.keys(opts || {}).forEach(function (key) {
      if (typeof opts[key] !== "function") serializable[key] = opts[key];
    });
    /* One client id for this submission: if the response is lost
       (server restarting after an update, phone network blip)
       and we resubmit, the computer hands back the same job
       instead of building twice. */
    if (!serializable.clientBuildId)
      serializable.clientBuildId = "phone-" + Date.now().toString(36) +
        "-" + Math.random().toString(36).slice(2, 10);
    if (onStatus) onStatus("שולח את הבנייה למחשב. היא תרוץ שם עד " +
      "הסוף גם אם הטלפון יתנתק…");
    function submit(attempt) {
      return remoteFetch("/remote/build", {
        method: "POST", body: JSON.stringify({ opts: serializable })
      }, 30000).then(function (res) {
        return res.json().catch(function () { return null; })
          .then(function (data) { return { res: res, data: data }; });
      }).then(function (out) {
        if (out.res.status === 404) {
          var old = new Error("השרת על המחשב הוא גרסה ישנה בלי בנייה " +
            "על המחשב. עדכנו אותו מהטלפון: הגדרות ← שלט מהטלפון ← " +
            "עדכן את המחשב עכשיו, ואז רעננו את הדף בטלפון.");
          old.code = "SERVER_BUILD_UNSUPPORTED";
          throw old;
        }
        if (out.res.status === 401) {
          showPairing();
          var unpaired = new Error("הטלפון לא מצומד למחשב. " +
            "הקלידו את קוד הצימוד מחלון השרת, ואז בנו שוב. " +
            "הבקשה נשמרה במסך.");
          unpaired.terminal = true;
          throw unpaired;
        }
        if (!out.res.ok || !out.data || !out.data.job)
          throw new Error((out.data && out.data.error) ||
            "המחשב סירב לקבל את הבנייה (שגיאה " + out.res.status + ").");
        storeBuildJob(out.data.job.id);
        return pollBuildJob(out.data.job.id, onStatus);
      }).catch(function (err) {
        if (err && (err.code === "SERVER_BUILD_UNSUPPORTED" ||
            err.terminal)) throw err;
        if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || ""))))) {
          /* The computer may be restarting after an update, or
             the submit landed and only the response was lost.
             Wait for health, then resubmit with the same client
             id; the server dedupes. Never die here with a bare
             "local server unavailable" while the computer is
             visibly serving this page. */
          if (attempt < 6) {
            if (onStatus) onStatus("המחשב לא ענה לרגע, אולי הוא " +
              "מתאתחל אחרי עדכון. מחכה לו ושולח שוב…");
            return new Promise(function (resolve) {
              setTimeout(resolve, 5000);
            }).then(function () { return probe(); })
              .then(function () { return submit(attempt + 1); });
          }
          PS.notifyBuildOutcome({
            ok: false,
            tag: "build-" + serializable.clientBuildId + "-submit-failed",
            title: "הבנייה לא התחילה",
            body: "המחשב לא ענה לשליחת הבנייה. הבקשה נשמרה במסך."
          });
          throw new Error("המחשב לא ענה לשליחת הבנייה גם אחרי " +
            "כמה ניסיונות. ודאו שהוא דולק, לא במצב שינה, ושהטלפון " +
            "על רשת הבית או ש־Tailscale פעיל בשני המכשירים, ונסו " +
            "שוב. הבקשה נשמרה במסך.");
        }
        PS.notifyBuildOutcome({
          ok: false,
          tag: "build-" + serializable.clientBuildId + "-submit-failed",
          title: "הבנייה נכשלה",
          body: (err && err.message) || "המחשב סירב לקבל את הבנייה."
        });
        throw err;
      });
    }
    /* Preflight: pairing and page freshness, so a stale page or
       an unpaired phone gets a clear next step before any long
       work starts, not a network error minutes in. */
    return probe().then(function (health) {
      if (health && health.pairingRequired) {
        showPairing();
        var unpaired = new Error("הטלפון לא מצומד למחשב. " +
          "הקלידו את קוד הצימוד מחלון השרת, ואז בנו שוב. " +
          "הבקשה נשמרה במסך.");
        unpaired.terminal = true;
        throw unpaired;
      }
      if (health && health.studioVersion &&
          PS.STUDIO_PAGE_VERSION &&
          health.studioVersion !== PS.STUDIO_PAGE_VERSION) {
        saveBuildDraft();
        var stale = new Error("הדף בטלפון הוא גרסה ישנה של " +
          "הסטודיו, מלפני העדכון. הדף ייטען מחדש והבקשה נשמרה; " +
          "אחרי הטעינה בנו שוב והבנייה תרוץ על המחשב.");
        stale.terminal = true;
        maybeReloadForNewStudio(health.studioVersion);
        throw stale;
      }
      return submit(0);
    });
  };
  /* Reattach after the app was closed mid-build: the deck is
     built on the computer either way and saved to the shared
     library; here we only report it and pull it in. */
  function resumeBuildJob() {
    var id = storedBuildJob();
    if (!id) return;
    pollBuildJob(id, null).then(function (deck) {
      if (PS.toast) PS.toast("המצגת שנבנתה על המחשב מוכנה בספרייה: " +
        (deck.title || "מצגת") + " (" +
        (deck.slides ? deck.slides.length : 0) + " שקופיות).", 7000);
    }).catch(function (err) {
      if (err && err.code !== "BUILD_JOB_NOT_FOUND" && PS.toast)
        PS.toast(err.message || "הבנייה על המחשב נכשלה.", 7000);
    });
  }

  /* ---- settings: phone control center for the PC ----
   * Inside the existing settings box: the addresses and pairing
   * code (visible on a paired phone too, so another device can
   * be paired away from the PC), Codex and autostart state, a
   * one-tap companion update, and dev tasks that run on the PC
   * with Codex. Server contract (companion v12, token or
   * loopback only):
   *   GET  /remote/status        -> {ok, version, pairingCode,
   *     addresses:[{url,tailscale}], codex:{ready,message},
   *     update:{state,message,startedAt,finishedAt,fromVersion,
   *     toVersion}, devJobs:[{id,prompt,state,createdAt,
   *     startedAt,finishedAt,result,error}],
   *     autostart:{installed,message}}
   *   POST /remote/update        -> 202 {ok, update}
   *   POST /remote/dev {prompt}  -> 202 {ok, job}
   *   POST /remote/dev/:id/cancel -> {ok, job}
   * The box skeleton is built once and only the dynamic regions
   * are repainted, so polling and re-renders never wipe the dev
   * textarea draft or steal its focus. */
  var DEV_DRAFT_KEY = "presentation-studio-dev-draft";
  var POLL_MS = 3000;
  var UPDATE_GIVE_UP_MS = 4 * 60 * 1000;
  var DOWN_GIVE_UP_MS = 3 * 60 * 1000;
  var ctl = {
    el: null,
    status: null,          /* last /remote/status payload */
    statusAt: 0,
    fetchAttemptAt: 0,
    fetching: false,
    pollTimer: null,
    statusUnsupported: false, /* old server: no /remote/status */
    downSince: null,       /* first failed poll while work runs */
    updateWatch: null,     /* {startedAt, fromVersion, sawDown} */
    confirmingUpdate: false,
    confirmTimer: null,
    updateError: "",
    sendingDev: false,
    devError: "",
    cancelling: {},
    notice: null,          /* {text, kind} until next good fetch */
    seenJobStates: null,   /* id -> state, for done/failed toasts */
    prevUpdateState: null,
    pollStopped: false /* gave up waiting; probe revives */
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function setHtml(el, html) {
    if (el && el._sig !== html) { el._sig = html; el.innerHTML = html; }
  }
  function toast(msg, ms) { if (PS.toast) PS.toast(msg, ms); }
  function whenMs(v) {
    if (v == null || v === "") return null;
    var t = (typeof v === "number") ? v : Date.parse(v);
    return isFinite(t) ? t : null;
  }
  function timeText(v) {
    var t = whenMs(v);
    if (t == null) return "";
    var d = new Date(t);
    var hh = ("0" + d.getHours()).slice(-2);
    var mm = ("0" + d.getMinutes()).slice(-2);
    var today = new Date();
    var sameDay = d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear();
    return sameDay ? hh + ":" + mm
      : d.getDate() + "." + (d.getMonth() + 1) + " " + hh + ":" + mm;
  }
  function elapsedText(fromV) {
    var t = whenMs(fromV);
    if (t == null) return "";
    var mins = Math.floor((Date.now() - t) / 60000);
    if (mins < 1) return "פחות מדקה";
    if (mins === 1) return "דקה";
    if (mins < 60) return mins + " דקות";
    var h = Math.floor(mins / 60);
    return h === 1 ? "שעה" : h + " שעות";
  }
  function capabilities() {
    return (lastHealth && lastHealth.capabilities) || {};
  }
  function controlCapable() {
    var caps = capabilities();
    return !!(caps.remoteUpdate && caps.devTasks) &&
      !ctl.statusUnsupported;
  }
  function updateState() {
    return (ctl.status && ctl.status.update &&
      ctl.status.update.state) || "idle";
  }
  function activeJobs() {
    return ((ctl.status && ctl.status.devJobs) || []).filter(
      function (j) {
        return j.state === "queued" || j.state === "running";
      });
  }
  function workActive() {
    return !!ctl.updateWatch || updateState() === "running" ||
      activeJobs().length > 0;
  }

  /* ---- status polling ----
   * Fast polling only while something is actually running (an
   * update or a dev job). A companion update restarts the
   * server, so failed polls during a watch are expected: keep
   * checking quietly and only give up after a few minutes. */
  function schedulePoll() {
    if (ctl.pollTimer || ctl.pollStopped || !workActive()) return;
    ctl.pollTimer = setTimeout(function () {
      ctl.pollTimer = null;
      fetchStatus();
    }, POLL_MS);
  }
  function maybeFetchStatus() {
    if (!lastHealth || lastHealth.pairingRequired) return;
    if (!controlCapable()) return;
    if (ctl.fetching) return;
    if (ctl.status && Date.now() - ctl.statusAt < 10000 &&
        !workActive()) return;
    if (Date.now() - ctl.fetchAttemptAt < 4000) return;
    fetchStatus();
  }
  function fetchStatus() {
    if (ctl.fetching) return Promise.resolve(null);
    ctl.fetching = true;
    ctl.fetchAttemptAt = Date.now();
    return remoteFetch("/remote/status", { method: "GET" }, 4000)
      .then(function (res) {
        return res.json().catch(function () { return null; })
          .then(function (data) { return { res: res, data: data }; });
      })
      .then(function (out) {
        ctl.fetching = false;
        if (out.res.status === 404 || out.res.status === 501) {
          /* Capabilities said yes but the route is not there:
             an in-between server. Same answer as an old one. */
          ctl.statusUnsupported = true;
          renderSettingsBox();
          return null;
        }
        if (out.res.status === 401 || out.res.status === 403) {
          renderSettingsBox();
          probe();
          return null;
        }
        if (!out.res.ok || !out.data || out.data.ok === false)
          throw new Error("remote status " + out.res.status);
        onStatus(out.data);
        return out.data;
      })
      .catch(function () {
        ctl.fetching = false;
        onStatusDown();
        return null;
      });
  }
  function onStatus(data) {
    if (maybeReloadForNewStudio(data && data.studioVersion)) return;
    var first = !ctl.status;
    ctl.status = data;
    ctl.statusAt = Date.now();
    ctl.downSince = null;
    ctl.pollStopped = false;
    if (!ctl.notice || !ctl.notice.keep) ctl.notice = null;
    /* Toasts for work that finished while the box was closed. */
    var jobs = data.devJobs || [];
    if (!first && ctl.seenJobStates) {
      jobs.forEach(function (j) {
        var prev = ctl.seenJobStates[j.id];
        if ((prev === "queued" || prev === "running") &&
            j.state !== prev) {
          if (j.state === "done")
            toast("משימת הפיתוח הסתיימה. התוצאה בהגדרות, במרכז השליטה.", 5000);
          else if (j.state === "failed")
            toast("משימת הפיתוח נכשלה. הפרטים בהגדרות, במרכז השליטה.", 5000);
        }
      });
    }
    ctl.seenJobStates = {};
    jobs.forEach(function (j) { ctl.seenJobStates[j.id] = j.state; });
    var upd = data.update || {};
    if (ctl.updateWatch) {
      var watch = ctl.updateWatch;
      if (upd.state === "done" || upd.state === "failed") {
        ctl.updateWatch = null;
        toast(upd.state === "done"
          ? "המחשב עודכן" + (data.version
              ? " לגרסה " + data.version : "") + "."
          : "העדכון נכשל. הפרטים בהגדרות, במרכז השליטה.", 6000);
      } else if (upd.state === "running" &&
          Date.now() - watch.startedAt > UPDATE_GIVE_UP_MS) {
        /* Server answers but the update never lands: stop
           watching it as a restart; the running state stays
           on screen and a later finish still toasts. */
        ctl.updateWatch = null;
        ctl.notice = {
          kind: "warn",
          keep: true,
          text: "העדכון רץ כבר כמה דקות, יותר מהרגיל. אפשר " +
            "להשאיר את המסך פתוח, או לבדוק במחשב מה קורה שם."
        };
      } else if (watch.sawDown && upd.state !== "running") {
        /* The server went away and came back: the restart is
           the update landing, even if the new process reports
           an idle update state. */
        ctl.updateWatch = null;
        toast("המחשב חזר אחרי העדכון" + (data.version
          ? ", גרסה " + data.version : "") + ".", 6000);
      }
    } else if (!first && ctl.prevUpdateState === "running" &&
        upd.state === "done") {
      toast("המחשב עודכן" + (data.version
        ? " לגרסה " + data.version : "") + ".", 6000);
    }
    if ((upd.state === "done" || upd.state === "failed") &&
        ctl.notice && ctl.notice.keep)
      ctl.notice = null;
    ctl.prevUpdateState = upd.state || "idle";
    renderSettingsBox();
    schedulePoll();
  }
  function onStatusDown() {
    if (!workActive()) {
      /* Nothing running: the 30s health probe owns the
         disconnected message, no fast retry loop here. */
      renderSettingsBox();
      return;
    }
    if (!ctl.downSince) ctl.downSince = Date.now();
    if (ctl.updateWatch) ctl.updateWatch.sawDown = true;
    var limit = ctl.updateWatch
      ? Math.max(0, ctl.updateWatch.startedAt + UPDATE_GIVE_UP_MS -
          Date.now())
      : DOWN_GIVE_UP_MS - (Date.now() - ctl.downSince);
    if (limit <= 0) {
      var wasUpdate = !!ctl.updateWatch;
      ctl.updateWatch = null;
      ctl.downSince = null;
      ctl.pollStopped = true;
      ctl.notice = {
        kind: "error",
        text: wasUpdate
          ? "השרת לא חזר כמה דקות אחרי העדכון. בדקו שהמחשב דולק " +
            "ושהטלפון על רשת הבית או ש־Tailscale פעיל. אם צריך, " +
            "הפעילו במחשב את start-companion.bat."
          : "החיבור למחשב נקטע ולא חזר כמה דקות. המשימה אולי " +
            "עדיין רצה על המחשב. בדקו שהמחשב דולק ושהטלפון על " +
            "רשת הבית או ש־Tailscale פעיל."
      };
      toast("המחשב לא עונה. הפרטים בהגדרות, במרכז השליטה.", 6000);
      renderSettingsBox();
      return;
    }
    renderSettingsBox();
    schedulePoll();
  }

  /* ---- actions ---- */
  function startUpdate() {
    ctl.pollStopped = false;
    ctl.confirmingUpdate = false;
    ctl.updateError = "";
    renderSettingsBox();
    remoteFetch("/remote/update", {
      method: "POST", body: JSON.stringify({})
    }, 10000).then(function (res) {
      return res.json().catch(function () { return null; })
        .then(function (data) { return { res: res, data: data }; });
    }).then(function (out) {
      if (out.res.ok || out.res.status === 202 ||
          out.res.status === 409) {
        /* 409: an update is already running; watch that one. */
        ctl.updateWatch = {
          startedAt: Date.now(),
          fromVersion: (ctl.status && ctl.status.version) ||
            (lastHealth && lastHealth.version) || null,
          sawDown: false
        };
        if (out.data && out.data.update && ctl.status)
          ctl.status.update = out.data.update;
        toast("העדכון התחיל על המחשב. השרת יתאתחל באמצע, " +
          "החיבור יחזור מעצמו.", 5000);
        renderSettingsBox();
        fetchStatus();
        schedulePoll();
        return;
      }
      ctl.updateError = (out.data && out.data.error) ||
        "המחשב סירב להתחיל עדכון (שגיאה " + out.res.status + ").";
      renderSettingsBox();
    }).catch(function () {
      /* No answer at all: the request may still have landed
         and the server may already be restarting. Watch and
         let polling tell the truth instead of crying failure. */
      ctl.updateWatch = {
        startedAt: Date.now(),
        fromVersion: (ctl.status && ctl.status.version) ||
          (lastHealth && lastHealth.version) || null,
        sawDown: true
      };
      toast("בקשת העדכון נשלחה. בודק מה מצב המחשב…", 5000);
      renderSettingsBox();
      schedulePoll();
    });
  }
  function onUpdateClick() {
    if (ctl.updateWatch || updateState() === "running") return;
    if (!ctl.confirmingUpdate) {
      ctl.confirmingUpdate = true;
      renderSettingsBox();
      clearTimeout(ctl.confirmTimer);
      ctl.confirmTimer = setTimeout(function () {
        ctl.confirmingUpdate = false;
        renderSettingsBox();
      }, 8000);
      return;
    }
    clearTimeout(ctl.confirmTimer);
    startUpdate();
  }
  function saveDraft(text) {
    try {
      if (text) localStorage.setItem(DEV_DRAFT_KEY, text);
      else localStorage.removeItem(DEV_DRAFT_KEY);
    } catch (e) {}
  }
  function loadDraft() {
    try { return localStorage.getItem(DEV_DRAFT_KEY) || ""; }
    catch (e) { return ""; }
  }
  function sendDev() {
    ctl.pollStopped = false;
    if (ctl.sendingDev || !ctl.el) return;
    var prompt = String(ctl.el.prompt.value || "").trim();
    if (!prompt) {
      ctl.devError = "כתבו קודם מה המשימה, ואז שלחו למחשב.";
      renderSettingsBox();
      ctl.el.prompt.focus();
      return;
    }
    ctl.sendingDev = true;
    ctl.devError = "";
    renderSettingsBox();
    remoteFetch("/remote/dev", {
      method: "POST", body: JSON.stringify({ prompt: prompt })
    }, 10000).then(function (res) {
      return res.json().catch(function () { return null; })
        .then(function (data) { return { res: res, data: data }; });
    }).then(function (out) {
      ctl.sendingDev = false;
      if (out.res.ok || out.res.status === 202) {
        ctl.el.prompt.value = "";
        saveDraft("");
        toast("המשימה נשלחה למחשב. אפשר לסגור את ההגדרות, " +
          "אודיע כשתסתיים.", 5000);
        renderSettingsBox();
        fetchStatus();
        return;
      }
      ctl.devError = (out.data && out.data.error) ||
        "המחשב סירב לקבל את המשימה (שגיאה " + out.res.status +
        "). הטיוטה נשמרה.";
      renderSettingsBox();
    }).catch(function () {
      ctl.sendingDev = false;
      ctl.devError = "המחשב לא ענה, המשימה לא נשלחה. הטיוטה " +
        "נשמרה, אפשר לנסות שוב כשהחיבור יחזור.";
      renderSettingsBox();
    });
  }
  function cancelJob(id) {
    ctl.pollStopped = false;
    if (!id || ctl.cancelling[id]) return;
    ctl.cancelling[id] = true;
    renderSettingsBox();
    remoteFetch("/remote/dev/" + encodeURIComponent(id) + "/cancel", {
      method: "POST", body: JSON.stringify({})
    }, 10000).then(function (res) {
      return res.json().catch(function () { return null; })
        .then(function (data) { return { res: res, data: data }; });
    }).then(function (out) {
      delete ctl.cancelling[id];
      if (!out.res.ok)
        toast((out.data && out.data.error) ||
          "לא הצלחתי לבטל את המשימה.", 5000);
      fetchStatus();
    }).catch(function () {
      delete ctl.cancelling[id];
      toast("המחשב לא ענה, הביטול לא נשלח.", 5000);
      renderSettingsBox();
    });
  }
  function copyPairingCode() {
    var code = pairingCode();
    if (!code) return;
    function done() { toast("קוד הצימוד הועתק."); }
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = code;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        ta.remove();
        if (ok) { done(); return; }
      } catch (e) {}
      toast("לא הצלחתי להעתיק. אפשר לסמן את הקוד ולהעתיק ידנית.", 4000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(code).then(done, fallback);
    else fallback();
  }
  function pairingCode() {
    if (ctl.status && ctl.status.pairingCode)
      return String(ctl.status.pairingCode);
    if (lastHealth && lastHealth.remote &&
        lastHealth.remote.pairingCode)
      return String(lastHealth.remote.pairingCode);
    return "";
  }
  function addressList() {
    if (ctl.status && ctl.status.addresses &&
        ctl.status.addresses.length)
      return ctl.status.addresses;
    if (lastHealth && lastHealth.remote &&
        lastHealth.remote.addresses)
      return lastHealth.remote.addresses;
    return [];
  }

  /* ---- rendering ---- */
  function buildBox(box) {
    box.innerHTML =
      "<b>מרכז שליטה במחשב</b>" +
      '<p class="remote-ctl-lead">מהטלפון אפשר לעדכן את המחשב ' +
      "ולשלוח לו משימת פיתוח, בלי להיות לידו. המחשב מריץ את " +
      "Codex, הטלפון שולט.</p>" +
      '<div class="remote-ctl-note hidden" role="status"></div>' +
      '<div class="remote-ctl-block remote-notify-block">' +
        "<h3>התראות סיום בנייה</h3>" +
        '<p class="remote-notify-state" role="status"></p>' +
        '<div class="remote-ctl-actions">' +
          '<button type="button" class="btn btn-primary ' +
            'remote-notify-btn">אפשר התראות</button>' +
        "</div>" +
      "</div>" +
      '<div class="remote-ctl-main hidden">' +
        '<div class="remote-ctl-block">' +
          "<h3>כתובת וקוד צימוד</h3>" +
          '<div class="remote-ctl-addresses"></div>' +
          '<div class="remote-ctl-pairrow">' +
            "<span>קוד צימוד</span>" +
            '<b dir="ltr" class="remote-pairing-code"></b>' +
            '<button type="button" class="btn btn-ghost ' +
              'remote-copy-code">העתק קוד</button>' +
          "</div>" +
          '<p class="remote-ctl-hint">במכשיר חדש פותחים את ' +
          "הכתובת ומקלידים את הקוד פעם אחת. בבית משתמשים בכתובת " +
          "רשת הבית, מחוץ לבית בכתובת Tailscale.</p>" +
        "</div>" +
        '<div class="remote-ctl-facts"></div>' +
        '<div class="remote-ctl-block">' +
          "<h3>עדכון המחשב</h3>" +
          '<p class="remote-ctl-update-state" role="status"></p>' +
          '<div class="remote-ctl-actions">' +
            '<button type="button" class="btn btn-primary ' +
              'remote-update-btn">עדכן את המחשב עכשיו</button>' +
            '<button type="button" class="btn btn-ghost ' +
              'remote-update-cancel hidden">לא עכשיו</button>' +
          "</div>" +
        "</div>" +
        '<div class="remote-ctl-block">' +
          "<h3>משימת פיתוח למחשב</h3>" +
          '<p class="remote-ctl-hint">כתבו מה לפתח, לתקן או ' +
          "לשפר בסטודיו. המשימה רצה על המחשב עם Codex, אפשר " +
          "לסגור את המסך ולחזור לתוצאה.</p>" +
          '<label class="remote-dev-label" for="remoteDevPrompt">' +
            "מה לעשות?</label>" +
          '<textarea id="remoteDevPrompt" class="remote-dev-prompt" ' +
            'rows="4" placeholder="למשל: תקן את החפיפה בשקף ' +
            'הפתיחה, או הוסף ייצוא ל־PDF"></textarea>' +
          '<div class="remote-ctl-actions">' +
            '<button type="button" class="btn btn-primary ' +
              'remote-dev-send">שלח למחשב</button>' +
          "</div>" +
          '<p class="remote-dev-error hidden" role="alert"></p>' +
          '<div class="remote-dev-jobs"></div>' +
        "</div>" +
      "</div>" +
      '<button type="button" class="btn btn-ghost remote-probe-btn">' +
        "בדוק חיבור למחשב</button>";
    ctl.el = {
      box: box,
      note: box.querySelector(".remote-ctl-note"),
      notifyState: box.querySelector(".remote-notify-state"),
      notifyBtn: box.querySelector(".remote-notify-btn"),
      main: box.querySelector(".remote-ctl-main"),
      addresses: box.querySelector(".remote-ctl-addresses"),
      pairRow: box.querySelector(".remote-ctl-pairrow"),
      pairCode: box.querySelector(".remote-pairing-code"),
      facts: box.querySelector(".remote-ctl-facts"),
      updateState: box.querySelector(".remote-ctl-update-state"),
      updateBtn: box.querySelector(".remote-update-btn"),
      updateCancel: box.querySelector(".remote-update-cancel"),
      prompt: box.querySelector(".remote-dev-prompt"),
      sendBtn: box.querySelector(".remote-dev-send"),
      devError: box.querySelector(".remote-dev-error"),
      jobs: box.querySelector(".remote-dev-jobs")
    };
    ctl.el.prompt.value = loadDraft();
    ctl.el.prompt.addEventListener("input", function () {
      saveDraft(ctl.el.prompt.value);
      if (ctl.devError) { ctl.devError = ""; renderSettingsBox(); }
    });
    ctl.el.updateBtn.addEventListener("click", onUpdateClick);
    ctl.el.updateCancel.addEventListener("click", function () {
      clearTimeout(ctl.confirmTimer);
      ctl.confirmingUpdate = false;
      renderSettingsBox();
    });
    ctl.el.sendBtn.addEventListener("click", sendDev);
    box.querySelector(".remote-copy-code")
      .addEventListener("click", copyPairingCode);
    box.querySelector(".remote-probe-btn")
      .addEventListener("click", function () {
        probe().then(function () { fetchStatus(); });
      });
    ctl.el.notifyBtn.addEventListener("click", function () {
      PS.requestBuildNotifications().then(function (state) {
        renderSettingsBox();
        if (state.permission === "denied") {
          toast("ההתראות חסומות. אפשר לאשר אותן בהגדרות " +
            "הדפדפן או האפליקציה, ואז לחזור לכאן.", 7000);
          return;
        }
        PS.notifyBuildOutcome({
          ok: true, tag: "notify-test-" + Date.now(),
          title: "התראת בדיקה",
          body: "כך תיראה ההתראה כשהמצגת מוכנה, וכך גם אם " +
            "הבנייה תיכשל."
        });
      });
    });
    ctl.el.jobs.addEventListener("click", function (e) {
      var btn = e.target.closest
        ? e.target.closest("[data-cancel-job]") : null;
      if (btn) cancelJob(btn.getAttribute("data-cancel-job"));
    });
  }

  function factRow(state, label, message) {
    return '<div class="remote-ctl-fact">' +
      '<span class="remote-ctl-dot" data-state="' + esc(state) +
        '"></span><div><b>' + esc(label) + "</b>" +
      (message ? "<p>" + esc(message) + "</p>" : "") +
      "</div></div>";
  }
  function renderFacts() {
    var st = ctl.status || {};
    var codex = st.codex ||
      (lastHealth && lastHealth.codex) || null;
    var html = "";
    if (codex) {
      var ready = !!(codex.ready || codex.planningReady);
      html += factRow(ready ? "ok" : "warn",
        ready ? "Codex מוכן על המחשב" : "Codex לא מוכן על המחשב",
        codex.message || "");
    }
    if (st.autostart) {
      html += factRow(st.autostart.installed ? "ok" : "warn",
        st.autostart.installed
          ? "הפעלה אוטומטית מותקנת"
          : "הפעלה אוטומטית לא מותקנת",
        st.autostart.message ||
          (st.autostart.installed
            ? "השרת עולה לבד כשהמחשב נדלק."
            : "אחרי כיבוי של המחשב צריך להפעיל את השרת ידנית."));
    }
    var version = st.version ||
      (lastHealth && lastHealth.version);
    if (version)
      html += factRow("ok", "גרסת שרת " + version, "");
    setHtml(ctl.el.facts, html);
  }
  function renderAddresses() {
    var html = addressList().map(function (a) {
      var url = typeof a === "string" ? a : (a && a.url) || "";
      if (!url) return "";
      var label = (a && a.tailscale)
        ? "Tailscale, גם מחוץ לבית" : "רשת הבית";
      var link = /^https?:\/\//.test(url)
        ? '<a class="remote-address" dir="ltr" href="' + esc(url) +
          '" target="_blank" rel="noopener">' + esc(url) + "</a>"
        : '<span class="remote-address" dir="ltr">' + esc(url) +
          "</span>";
      return '<div class="remote-ctl-address"><span>' + esc(label) +
        "</span>" + link + "</div>";
    }).join("");
    if (!html)
      html = '<p class="remote-ctl-hint">השרת לא דיווח על ' +
        "כתובות רשת. בדקו שהמחשב מחובר לרשת הבית או ל־Tailscale.</p>";
    setHtml(ctl.el.addresses, html);
    var code = pairingCode();
    ctl.el.pairCode.textContent = code;
    ctl.el.pairRow.classList.toggle("hidden", !code);
  }
  function renderUpdate() {
    var upd = (ctl.status && ctl.status.update) || {};
    var state = upd.state || "idle";
    var running = state === "running" || !!ctl.updateWatch;
    var text = "";
    var kind = "";
    if (ctl.updateError) {
      text = ctl.updateError;
      kind = "error";
    } else if (running && ctl.downSince) {
      text = "השרת מתאתחל כחלק מהעדכון והחיבור נקטע לרגע. " +
        "זה צפוי, ממשיך לבדוק עד שהמחשב חוזר…";
      kind = "running";
    } else if (running) {
      text = "מעדכן את המחשב" +
        (upd.startedAt
          ? ", התחיל ב־" + timeText(upd.startedAt) +
            " (" + elapsedText(upd.startedAt) + ")"
          : "") +
        ". השרת יתאתחל באמצע והחיבור יחזור מעצמו." +
        (upd.message ? " " + upd.message : "");
      kind = "running";
    } else if (state === "done") {
      text = "העדכון האחרון הסתיים" +
        (upd.fromVersion && upd.toVersion
          ? ", מגרסה " + upd.fromVersion + " לגרסה " + upd.toVersion
          : upd.toVersion ? ", גרסה " + upd.toVersion : "") +
        (upd.finishedAt ? ", ב־" + timeText(upd.finishedAt) : "") +
        "." + (upd.message ? " " + upd.message : "");
      kind = "ok";
    } else if (state === "failed") {
      text = "העדכון האחרון נכשל" +
        (upd.finishedAt ? " ב־" + timeText(upd.finishedAt) : "") +
        ". אפשר לנסות שוב מכאן." +
        (upd.message ? " " + upd.message : "");
      kind = "error";
    } else {
      text = upd.message ||
        "עדכון מוריד את הגרסה האחרונה למחשב ומפעיל את השרת מחדש. " +
        "אפשר לעשות את זה מכאן, בלי לגשת למחשב.";
    }
    ctl.el.updateState.textContent = text;
    ctl.el.updateState.dataset.kind = kind;
    ctl.el.updateBtn.disabled = running;
    ctl.el.updateBtn.textContent = running
      ? "העדכון רץ על המחשב…"
      : ctl.confirmingUpdate
        ? "בטוח? לחצו שוב כדי לעדכן"
        : "עדכן את המחשב עכשיו";
    ctl.el.updateBtn.classList.toggle("remote-confirming",
      ctl.confirmingUpdate && !running);
    ctl.el.updateCancel.classList.toggle("hidden",
      !ctl.confirmingUpdate || running);
  }
  var JOB_STATE_TEXT = {
    queued: "ממתינה בתור",
    running: "רצה עכשיו על המחשב",
    done: "הסתיימה",
    failed: "נכשלה",
    cancelled: "בוטלה"
  };
  function jobOutput(label, text, kind) {
    if (!text) return "";
    text = String(text);
    if (text.length <= 160)
      return '<p class="remote-job-output" data-kind="' + kind +
        '"><b>' + label + ":</b> " + esc(text) + "</p>";
    return '<details class="remote-job-details" data-kind="' +
      kind + '"><summary>' + label + "</summary>" +
      '<pre dir="auto">' + esc(text) + "</pre></details>";
  }
  function renderJobs() {
    var jobs = ((ctl.status && ctl.status.devJobs) || []).slice()
      .sort(function (a, b) {
        return (whenMs(b.createdAt) || 0) -
          (whenMs(a.createdAt) || 0);
      }).slice(0, 8);
    if (!jobs.length) {
      setHtml(ctl.el.jobs,
        '<p class="remote-ctl-hint remote-jobs-empty">עוד לא ' +
        "נשלחו משימות פיתוח מהטלפון.</p>");
      return;
    }
    var html = jobs.map(function (j) {
      var state = j.state || "queued";
      var meta = JOB_STATE_TEXT[state] || state;
      if (state === "running" && j.startedAt)
        meta += ", כבר " + elapsedText(j.startedAt);
      else if (j.createdAt)
        meta += ", נשלחה ב־" + timeText(j.createdAt);
      if ((state === "done" || state === "failed" ||
          state === "cancelled") && j.finishedAt)
        meta += ", הסתיימה ב־" + timeText(j.finishedAt);
      var canCancel = state === "queued" || state === "running";
      var cancelling = !!ctl.cancelling[j.id];
      return '<div class="remote-job" data-state="' + esc(state) +
        '">' +
        '<div class="remote-job-head">' +
          '<span class="remote-ctl-dot" data-state="' +
            (state === "done" ? "ok"
              : state === "failed" ? "error"
              : state === "cancelled" ? "off" : "running") +
            '"></span>' +
          '<span class="remote-job-meta">' + esc(meta) + "</span>" +
          (canCancel
            ? '<button type="button" class="btn btn-ghost ' +
              'remote-job-cancel" data-cancel-job="' + esc(j.id) +
              '"' + (cancelling ? " disabled" : "") + ">" +
              (cancelling ? "מבטל…" : "בטל משימה") + "</button>"
            : "") +
        "</div>" +
        '<p class="remote-job-prompt">' + esc(j.prompt || "") +
          "</p>" +
        jobOutput("תוצאה", j.result, "result") +
        jobOutput("שגיאה", j.error, "error") +
        "</div>";
    }).join("");
    setHtml(ctl.el.jobs, html);
  }
  function renderNotify() {
    if (!ctl.el || !ctl.el.notifyState) return;
    var state = PS.buildNotificationState();
    var text;
    if (state.permission === "granted") {
      text = "התראות מערכת פעילות. כשהבנייה תסתיים או תיכשל " +
        "תופיע התראה, גם אם עברתם לאפליקציה אחרת והסטודיו " +
        "עדיין פתוח ברקע.";
      ctl.el.notifyBtn.textContent = "שלח התראת בדיקה";
    } else if (state.permission === "denied") {
      text = "התראות המערכת חסומות במכשיר הזה. בינתיים תופיע " +
        "הודעה בולטת בתוך הסטודיו, עם צליל ורטט היכן שנתמך. " +
        "אפשר לאשר התראות בהגדרות הדפדפן או האפליקציה.";
      ctl.el.notifyBtn.textContent = "בדוק שוב";
    } else if (state.supported) {
      text = "אפשר לאשר התראות מערכת, כדי לדעת שהמצגת מוכנה " +
        "או שהבנייה נכשלה בלי לחכות מול המסך. האישור יתבקש גם " +
        "בלחיצה על כפתור הבנייה.";
      ctl.el.notifyBtn.textContent = "אפשר התראות";
    } else {
      /* The phone's home-network address is plain http, where
         iOS allows no system notification. Say so plainly and
         describe what does happen, instead of a dead button. */
      text = "בכתובת רשת הבית הנוכחית (http) האייפון לא מאפשר " +
        "התראות מערכת. כשהבנייה תסתיים או תיכשל תופיע הודעה " +
        "בולטת בסטודיו עם צליל, ואם הטלפון היה נעול או " +
        "האפליקציה סגורה, ההודעה תופיע מיד בפתיחה מחדש. " +
        "הבנייה עצמה ממשיכה על המחשב עד הסוף בכל מקרה.";
      ctl.el.notifyBtn.textContent = "שלח התראת בדיקה";
    }
    ctl.el.notifyState.textContent = text;
  }
  function renderSettingsBox() {
    if (typeof document === "undefined") return;
    var modal = document.getElementById("settingsModal");
    if (!modal) return;
    var body = modal.querySelector(".modal-body");
    if (!body) return;
    var box = document.getElementById("remoteSettingsBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "remoteSettingsBox";
      box.className = "remote-settings-box";
      body.insertBefore(box, body.firstChild);
    }
    if (!ctl.el || ctl.el.box !== box) buildBox(box);
    var health = lastHealth;
    var pairing = !!(health && health.pairingRequired);
    var capable = controlCapable();
    /* During an update restart (or a momentary drop while a
       dev job runs) health goes null: keep the controls and
       the last known state on screen instead of flipping to
       "disconnected". */
    var showMain = !pairing &&
      ((capable && !!health) ||
        (!health && !!ctl.status && workActive()));
    var note = "";
    var noteKind = "";
    if (ctl.notice) {
      note = ctl.notice.text;
      noteKind = ctl.notice.kind;
    } else if (pairing) {
      note = "הטלפון עוד לא צומד למחשב. הקלידו את קוד הצימוד " +
        "מחלון השרת על המחשב, ואז מרכז השליטה ייפתח כאן.";
      noteKind = "warn";
    } else if (!health && ctl.updateWatch) {
      note = "המחשב מתעדכן ומתאתחל. החיבור יחזור מעצמו, " +
        "ממשיך לבדוק כל כמה שניות…";
      noteKind = "running";
    } else if (!health && workActive()) {
      note = "החיבור למחשב נקטע לרגע. ממשיך לבדוק כל כמה " +
        "שניות, המשימה ממשיכה על המחשב.";
      noteKind = "running";
    } else if (!health) {
      note = "המחשב לא עונה. ודאו שהוא דולק, שהשרת פועל " +
        "(חלון השרת פתוח, או הפעלה אוטומטית מותקנת), ושהטלפון " +
        "על רשת הבית או ש־Tailscale פעיל בשני המכשירים.";
      noteKind = "error";
    } else if (!capable) {
      note = "השרת על המחשב הוא גרסה ישנה" +
        (health.version ? " (גרסה " + health.version + ")" : "") +
        " בלי שליטה מהטלפון. צריך עדכון אחרון ידני במחשב: " +
        "הריצו update-companion.bat בתיקיית companion כדי לעבור " +
        "לגרסה 17. אחרי העדכון הזה, עדכונים, משימות פיתוח ובנייה " +
        "על המחשב " +
        "ייעשו מכאן, מהטלפון.";
      noteKind = "warn";
    } else if (ctl.downSince) {
      note = "החיבור למחשב נקטע לרגע. ממשיך לבדוק…";
      noteKind = "running";
    }
    ctl.el.note.textContent = note;
    ctl.el.note.dataset.kind = noteKind;
    ctl.el.note.classList.toggle("hidden", !note);
    renderNotify();
    ctl.el.main.classList.toggle("hidden", !showMain);
    if (showMain) {
      renderAddresses();
      renderFacts();
      renderUpdate();
      renderJobs();
      ctl.el.sendBtn.disabled = ctl.sendingDev;
      ctl.el.sendBtn.textContent = ctl.sendingDev
        ? "שולח למחשב…" : "שלח למחשב";
      ctl.el.devError.textContent = ctl.devError;
      ctl.el.devError.classList.toggle("hidden", !ctl.devError);
    }
    /* First capable sighting (or a stale one): pull the full
       status. Guarded inside, so render never loops. */
    maybeFetchStatus();
  }
  PS.renderRemoteSettings = renderSettingsBox;

  function start() {
    /* Served by the companion to a phone with no token: the
       pairing screen is the first thing seen, immediately,
       not only after a health probe round-trip. The probe
       below removes it if pairing turns out not to be needed. */
    if (PS.remoteNeedsPairing && !PS.remoteToken()) showPairing();
    restoreBuildDraft();
    registerServiceWorker();
    renderSettingsBox();
    probe().then(function (health) {
      if (health && !health.pairingRequired) {
        syncLibraryFromRemote();
        resumeBuildJob();
      }
    });
    setInterval(function () {
      if (typeof document === "undefined" || !document.hidden) probe();
    }, 30000);
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) { clearOutcomeMarks(); probe(); }
      });
      window.addEventListener("focus", clearOutcomeMarks);
      /* Opening settings is when the control center must be
         fresh, not up to 30s stale. The mobile "more" sheet
         clicks this same button, so one listener covers both. */
      var settingsBtn = document.getElementById("settingsBtn");
      if (settingsBtn)
        settingsBtn.addEventListener("click", function () {
          renderSettingsBox();
          probe();
        });
    }
  }
  if (typeof document !== "undefined" &&
      document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
