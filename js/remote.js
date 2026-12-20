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
  function setStatus(text, state) {
    if (PS.setRemoteStatus) PS.setRemoteStatus(text, state);
  }
  PS.remoteHealth = function () { return lastHealth; };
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
        if (health.pairingRequired) {
          setStatus("צריך צימוד למחשב", "warn");
          showPairing();
        } else if (health.codex && (health.codex.ready ||
            health.codex.planningReady)) {
          setStatus("המחשב מחובר", "ok");
        } else {
          setStatus("המחשב מחובר, Codex לא מוכן", "warn");
        }
        renderSettingsBox();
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

  /* ---- settings: how to reach this PC from the phone ---- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
    var health = lastHealth;
    var html = "<b>שלט מהטלפון</b>";
    if (!health) {
      html += "<p>השרת המקומי לא ענה. הריצו " +
        "<span dir=\"ltr\">companion/start-companion.bat</span> " +
        "והשאירו את החלון פתוח, ואז בדקו שוב.</p>";
    } else if (!health.capabilities || !health.capabilities.remote) {
      html += "<p>השרת המקומי הוא גרסה ישנה בלי שלט מהטלפון. " +
        "הריצו <span dir=\"ltr\">update-companion.bat</span> " +
        "בתיקיית companion כדי לעדכן לגרסה 11.</p>";
    } else if (health.remote && health.remote.addresses &&
        health.remote.addresses.length) {
      html += "<p>פתחו בטלפון את אחת הכתובות, הקלידו את קוד " +
        "הצימוד פעם אחת, ואז שיתוף ← הוספה למסך הבית. " +
        "המחשב מריץ את Codex, הטלפון שולט, והספרייה משותפת. " +
        "מחוץ לבית: התקינו Tailscale במחשב ובטלפון והשתמשו " +
        "בכתובת ה־Tailscale.</p>";
      health.remote.addresses.forEach(function (a) {
        var url = typeof a === "string" ? a : a.url;
        var label = typeof a === "string" ? "" :
          (a.tailscale ? " (Tailscale, גם מחוץ לבית)" : " (רשת הבית)");
        html += '<p dir="ltr" class="remote-address">' + esc(url) +
          "</p>" + (label ? "<p>" + esc(label) + "</p>" : "");
      });
      if (health.remote.pairingCode)
        html += "<p>קוד צימוד: <b dir=\"ltr\" " +
          "class=\"remote-pairing-code\">" +
          esc(health.remote.pairingCode) + "</b></p>";
    } else if (PS.remoteNeedsPairing && health.pairingRequired) {
      html += "<p>הטלפון עוד לא צומד למחשב. הקוד מופיע בחלון " +
        "השרת על המחשב.</p>";
    } else {
      html += "<p>הטלפון מחובר למחשב. הספרייה מסונכרנת, " +
        "והבנייה רצה על המחשב.</p>";
    }
    html += '<button type="button" class="btn btn-ghost" ' +
      'id="remoteProbeBtn">בדוק חיבור למחשב</button>';
    if (box.innerHTML !== html) {
      box.innerHTML = html;
      var btn = box.querySelector("#remoteProbeBtn");
      if (btn) btn.addEventListener("click", function () { probe(); });
    }
  }
  PS.renderRemoteSettings = renderSettingsBox;

  function start() {
    renderSettingsBox();
    probe().then(function (health) {
      if (health && !health.pairingRequired) syncLibraryFromRemote();
    });
    setInterval(function () {
      if (typeof document === "undefined" || !document.hidden) probe();
    }, 30000);
    if (typeof document !== "undefined" && document.addEventListener)
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) probe();
      });
  }
  if (typeof document !== "undefined" &&
      document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
