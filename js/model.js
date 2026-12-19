/* Deck data model, element factory, history, persistence. */
(function () {
  var uid = 1;
  PS.uid = function (p) { return (p || "id") + "-" + Date.now().toString(36) + "-" + (uid++); };
  PS.W = 1280; PS.H = 720;

  PS.newElement = function (type, props) {
    var el = {
      id: PS.uid("el"),
      type: type,               // text | shape | image | icon | chart
      shape: "rect",            // rect | circle | line
      x: 440, y: 300, w: 400, h: 90,
      rotation: 0, opacity: 1, z: 1,
      text: "", src: "",
      fontSize: 34, fontWeight: 500, fontFamily: "",
      color: "", fill: "", align: "right", lineHeight: 1.45,
      radius: 0,
      icon: "star",            // icon library name
      chartType: "bar",        // bar | line | pie
      chartTitle: "", chartData: [],
      fit: "cover",            // image: cover | contain
      shadow: false, credit: "",
      anim: { type: "rise", delay: 0, duration: 700 }
    };
    if (props) for (var k in props) {
      if (k === "anim") { for (var a in props.anim) el.anim[a] = props.anim[a]; }
      else el[k] = props[k];
    }
    return el;
  };

  PS.newSlide = function (layout) {
    return { id: PS.uid("slide"), layout: layout || "blank", notes: "", elements: [] };
  };

  PS.newDeck = function (title, theme) {
    return {
      id: PS.uid("deck"),
      title: title || "מצגת חדשה",
      theme: theme || "cinematic",
      transition: "fade",
      slides: []
    };
  };

  /* ---- app state ---- */
  PS.state = {
    deck: null,
    slideIndex: 0,
    selectedId: null,
    previewStep: null,
    history: [],
    future: []
  };

  PS.currentSlide = function () {
    return PS.state.deck.slides[PS.state.slideIndex] || null;
  };
  PS.selectedElement = function () {
    var s = PS.currentSlide();
    if (!s || !PS.state.selectedId) return null;
    for (var i = 0; i < s.elements.length; i++)
      if (s.elements[i].id === PS.state.selectedId) return s.elements[i];
    return null;
  };

  /* ---- history (snapshot based) ---- */
  var HISTORY_CAP = 70;
  /* Snapshot without serializing MBs of embedded illustrations
     on every nudge release: for an html deck the html string is
     immutable, so the snapshot keeps the reference and only the
     small slide metadata is copied. Template decks keep the
     JSON snapshot (their elements mutate in place). */
  function snapshotDeck() {
    var deck = PS.state.deck;
    if (deck && deck.kind === "html" && typeof deck.html === "string") {
      var copy = {};
      for (var k in deck) copy[k] = deck[k];
      copy.slides = JSON.parse(JSON.stringify(deck.slides || []));
      return { __psSnap: 1, deck: copy };
    }
    return JSON.stringify(deck);
  }
  function restoreDeck(entry) {
    if (entry && entry.__psSnap) {
      var copy = {};
      for (var k in entry.deck) copy[k] = entry.deck[k];
      copy.slides = JSON.parse(JSON.stringify(entry.deck.slides || []));
      return copy;
    }
    return JSON.parse(entry);
  }
  PS.pushHistory = function () {
    PS.state.history.push(snapshotDeck());
    if (PS.state.history.length > HISTORY_CAP) PS.state.history.shift();
    PS.state.future = [];
    PS.refreshHistoryButtons();
  };
  PS.undo = function () {
    if (!PS.state.history.length) {
      if (PS.toast) PS.toast("אין מה לבטל: ההיסטוריה ריקה");
      PS.refreshHistoryButtons();
      return false;
    }
    PS.state.future.push(snapshotDeck());
    var prevUndo = PS.state.deck;
    PS.state.deck = restoreDeck(PS.state.history.pop());
    PS.afterDeckReplace(prevUndo);
    if (PS.toast) PS.toast("בוטל. Ctrl+Y או כפתור שחזור מחזירים");
    return true;
  };
  PS.redo = function () {
    if (!PS.state.future.length) {
      if (PS.toast) PS.toast("אין מה לשחזר");
      PS.refreshHistoryButtons();
      return false;
    }
    PS.state.history.push(snapshotDeck());
    var prevRedo = PS.state.deck;
    PS.state.deck = restoreDeck(PS.state.future.pop());
    PS.afterDeckReplace(prevRedo);
    if (PS.toast) PS.toast("שוחזר");
    return true;
  };
  PS.afterDeckReplace = function (prevDeck) {
    var n = PS.state.deck.slides.length;
    PS.state.slideIndex = Math.min(PS.state.slideIndex, Math.max(0, n - 1));
    PS.state.selectedId = null;
    PS.refreshHistoryButtons();
    /* Undo/redo ALWAYS reloads the stage iframe from the restored
       HTML, staying on the same slide (slideIndex above is only
       clamped, never moved). The earlier in-place DOM patch was
       unreliable in real decks: runtime nodes/classes the deck
       added made its three-tree comparison replace subtrees,
       invent elements and jump slides. Correctness beats the
       flicker saving. Thumbnails are invalidated too, so the
       rail is rebuilt from the restored HTML and can never show
       the pre-undo slide. */
    if (PS.invalidateScratchStage) PS.invalidateScratchStage();
    if (PS.invalidateScratchThumbs) PS.invalidateScratchThumbs();
    PS.renderAll();
    PS.autosave();
  };
  PS.refreshHistoryButtons = function () {
    /* Labeled undo/redo buttons live in the top bar and in the
       editor toolbar: a visible path that always works, even
       when keyboard focus is somewhere Ctrl+Z cannot reach. */
    if (!document.querySelectorAll) return;
    document.querySelectorAll(".undo-btn, #undoBtn").forEach(function (b) {
      b.disabled = !PS.state.history.length;
    });
    document.querySelectorAll(".redo-btn, #redoBtn").forEach(function (b) {
      b.disabled = !PS.state.future.length;
    });
  };

  /* ---- persistence ----
     Root cause of "the good deck vanished, an old one loaded":
     autosave was one localStorage key, debounced, with quota
     errors swallowed. A from-scratch deck with base64
     illustrations easily exceeds the ~5MB localStorage quota, so
     setItem threw, nothing was saved, and the previous smaller
     deck stayed in storage and loaded next time.
     Now: IndexedDB is primary (hundreds of MB), every deck is a
     record in a recent-decks library, the newest updatedAt wins
     on load, localStorage is only a fallback/migration source,
     and save failures are reported, never swallowed. */
  var LS_KEY = "presentation-studio-deck-v1";
  var LS_LIBRARY_KEY = "presentation-studio-library-v1";
  var RECENT_CAP = 20;
  var saveTimer = null;
  var idbPromise = null;

  function idb() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (!idbPromise) {
      idbPromise = new Promise(function (resolve) {
        var req;
        try { req = indexedDB.open("presentation-studio", 1); }
        catch (e) { resolve(null); return; }
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("decks"))
            db.createObjectStore("decks", { keyPath: "id" });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      });
    }
    return idbPromise;
  }
  function idbTx(mode, fn) {
    return idb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("decks", mode);
        var store = tx.objectStore("decks");
        var out;
        try { out = fn(store); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(out && out._value); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
        if (out && out.addEventListener) {
          out.addEventListener("success", function () { out._value = out.result; });
        }
      });
    });
  }
  function recordOf(deck) {
    return { id: deck.id, title: deck.title || "מצגת",
      updatedAt: deck.updatedAt || Date.now(),
      slideCount: (deck.slides || []).length,
      kind: deck.kind || "template", deck: deck };
  }
  function lsLibrary() {
    try {
      var raw = localStorage.getItem(LS_LIBRARY_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function lsSaveLibrary(list) {
    localStorage.setItem(LS_LIBRARY_KEY, JSON.stringify(list.slice(0, RECENT_CAP)));
  }

  PS.saveDeckNow = function (deck) {
    deck = deck || PS.state.deck;
    if (!deck || !PS.isValidDeck(deck)) return Promise.resolve(false);
    if (!deck.id) deck.id = PS.uid("deck");
    deck.updatedAt = Date.now();
    var record = recordOf(deck);
    return idbTx("readwrite", function (store) { store.put(record); })
      .then(function (v) {
        if (v === null && typeof indexedDB === "undefined") throw new Error("no-idb");
        /* Prune only when over the cap: listRecentDecks() reads
           every stored deck (MBs of illustrations each) and that
           ran on EVERY autosave, right after each arrow hold. */
        return idbTx("readonly", function (store) { return store.count(); })
          .then(function (count) {
            if (typeof count === "number" && count <= RECENT_CAP) return true;
            return PS.listRecentDecks().then(function (list) {
              var extra = list.slice(RECENT_CAP);
              if (!extra.length) return true;
              return idbTx("readwrite", function (store) {
                extra.forEach(function (r) { store.delete(r.id); });
              }).then(function () { return true; });
            });
          });
      })
      .catch(function (idbErr) {
        /* Fallback: localStorage library. Quota errors surface. */
        try {
          var list = lsLibrary().filter(function (r) { return r.id !== record.id; });
          list.unshift(record);
          lsSaveLibrary(list);
          try { localStorage.setItem(LS_KEY, JSON.stringify(deck)); } catch (e) {}
          return true;
        } catch (e) {
          var err = new Error("השמירה נכשלה: אין מקום באחסון הדפדפן. " +
            "ייצאו את המצגת כ־HTML או JSON כדי לא לאבד אותה.");
          err.cause = idbErr || e;
          if (typeof PS.onSaveError === "function") PS.onSaveError(err);
          throw err;
        }
      });
  };

  PS.listRecentDecks = function () {
    function meta(r) {
      return { id: r.id, title: r.title, updatedAt: r.updatedAt,
        slideCount: r.slideCount, kind: r.kind };
    }
    return idbTx("readonly", function (store) { return store.getAll(); })
      .then(function (records) {
        var byId = {};
        (Array.isArray(records) ? records : []).forEach(function (r) {
          byId[r.id] = meta(r);
        });
        lsLibrary().forEach(function (r) {
          if (!byId[r.id] || (r.updatedAt || 0) > (byId[r.id].updatedAt || 0))
            byId[r.id] = meta(r);
        });
        return Object.keys(byId).map(function (k) { return byId[k]; })
          .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
      })
      .catch(function () {
        return lsLibrary().map(meta)
          .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
      });
  };

  PS.loadDeckById = function (id) {
    return idbTx("readonly", function (store) { return store.get(id); })
      .then(function (record) {
        if (record && record.deck) return PS.normalizeDeck(record.deck);
        throw new Error("not-in-idb");
      })
      .catch(function () {
        var found = lsLibrary().filter(function (r) { return r.id === id; })[0];
        return found ? PS.normalizeDeck(found.deck) : null;
      });
  };

  PS.deleteRecentDeck = function (id) {
    return idbTx("readwrite", function (store) { store.delete(id); })
      .catch(function () {})
      .then(function () {
        try { lsSaveLibrary(lsLibrary().filter(function (r) { return r.id !== id; })); }
        catch (e) {}
        return true;
      });
  };

  PS.flushAutosave = function () {
    clearTimeout(saveTimer);
    return PS.saveDeckNow(PS.state.deck).catch(function () { return false; });
  };
  PS.autosave = function () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { PS.flushAutosave(); }, 250);
  };
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("beforeunload", function () {
      /* best effort synchronous fallback so a just-built deck is
         not lost to the debounce if the tab closes immediately */
      try {
        if (PS.state.deck && PS.isValidDeck(PS.state.deck))
          localStorage.setItem(LS_KEY, JSON.stringify(PS.state.deck));
      } catch (e) { /* IDB save already ran on build/flush */ }
    });
  }

  PS.isValidDeck = function (deck) {
    if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) return false;
    if (deck.kind === "html")
      return typeof deck.html === "string" && deck.html.length > 200;
    var hasContent = false;
    for (var i = 0; i < deck.slides.length; i++) {
      var slide = deck.slides[i];
      if (!slide || !Array.isArray(slide.elements)) return false;
      if (slide.elements.length) hasContent = true;
    }
    return hasContent;
  };

  PS.normalizeDeck = function (deck) {
    if (!deck || !PS.isValidDeck(deck)) return null;
    if (deck.styleBrief && PS.registerFreeTheme) {
      deck.theme = PS.registerFreeTheme(deck.styleBrief, deck).key;
      deck.styleMode = "free";
    }
    if (PS.THEMES && !PS.THEMES[deck.theme]) deck.theme = "cinematic";
    if (!deck.transition) deck.transition = "fade";
    if (!deck.title) deck.title = "מצגת חדשה";
    if (!deck.id) deck.id = PS.uid("deck");
    deck.slides.forEach(function (slide) {
      if (typeof slide.notes !== "string") slide.notes = "";
      if (!Array.isArray(slide.elements)) slide.elements = [];
      slide.elements = slide.elements.filter(function (el) {
        return el && typeof el.x === "number" && typeof el.y === "number";
      });
    });
    return PS.isValidDeck(deck) ? deck : null;
  };

  function loadLegacyLocalStorage() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      return PS.normalizeDeck(JSON.parse(raw));
    } catch (e) { return null; }
  }
  PS.loadSaved = loadLegacyLocalStorage;

  /* The deck that loads is the newest one ever saved, from
     IndexedDB or the legacy localStorage key, whichever is newer.
     A legacy deck is migrated into the library on first load. */
  PS.loadLatestDeck = function () {
    var legacy = loadLegacyLocalStorage();
    return PS.listRecentDecks().then(function (list) {
      if (!list.length) {
        if (legacy) return PS.saveDeckNow(legacy).catch(function () {})
          .then(function () { return legacy; });
        return null;
      }
      var newest = list[0];
      if (legacy && (legacy.updatedAt || 0) > (newest.updatedAt || 0) &&
          legacy.id !== newest.id) {
        return PS.saveDeckNow(legacy).catch(function () {})
          .then(function () { return legacy; });
      }
      return PS.loadDeckById(newest.id).then(function (deck) {
        return deck || legacy;
      });
    }).catch(function () { return legacy; });
  };

  PS.clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  /* Direction helper: Hebrew/Arabic -> rtl */
  PS.textDir = function (text) {
    return /[\u0590-\u05FF\u0600-\u06FF]/.test(text || "") ? "rtl" : "ltr";
  };
})();
