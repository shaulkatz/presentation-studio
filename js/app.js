/* App wiring: top bar, generator modal, export menu, boot. */
(function () {
  var $ = function (id) { return document.getElementById(id); };

  PS.toast = function (msg, ms) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(PS.toast._timer);
    PS.toast._timer = setTimeout(function () { t.classList.add("hidden"); }, ms || 2600);
  };

  var fixedThemeUnlocked = false;
  function deckIsFreeHand(deck) {
    return !!(deck && (deck.styleMode === "free" || deck.styleBrief ||
      (PS.isFreeThemeKey && PS.isFreeThemeKey(deck.theme))));
  }
  PS.deckIsFreeHand = deckIsFreeHand;
  function fillThemeSelects() {
    var fixed = Object.keys(PS.THEMES).filter(function (key) {
      return !PS.THEMES[key].freeStyle;
    });
    var opts = fixed.map(function (key) {
      return '<option value="' + key + '">' + PS.THEMES[key].name + "</option>";
    }).join("");
    var deck = PS.state.deck;
    var select = $("themeSelect");
    if (PS.isHtmlDeck && PS.isHtmlDeck(deck)) {
      select.innerHTML = '<option value="' + deck.theme + '">מאפס: עיצוב שהמודל כתב</option>';
      select.value = deck.theme;
      select.title = "מצגת מאפס אינה משתמשת בערכות העיצוב של המערכת";
    } else if (deckIsFreeHand(deck) && !fixedThemeUnlocked) {
      /* A free-hand style is not one of the fixed themes and is not
         mapped onto them: the editor shows only the invented style.
         The fixed list appears only after a deliberate unlock. */
      var name = (deck.styleBrief && deck.styleBrief.name) ||
        (PS.THEMES[deck.theme] && PS.THEMES[deck.theme].name) || "סגנון שהומצא למצגת";
      select.innerHTML = '<option value="' + deck.theme + '">יד חופשית: ' +
        name + '</option><option value="__unlock_fixed__">' +
        "החלפה מכוונת לערכה קבועה…</option>";
      select.value = deck.theme;
      select.title = "הסגנון החופשי עומד בפני עצמו ואינו אחת הערכות הקבועות";
    } else {
      select.innerHTML = opts;
      select.title = "";
      if (deck && PS.THEMES[deck.theme] && !PS.THEMES[deck.theme].freeStyle)
        select.value = deck.theme;
    }
    $("genTheme").innerHTML = opts;
  }
  PS.fillThemeSelects = fillThemeSelects;

  /* Re-color generated-style elements when the theme changes:
     elements whose color matches the old palette move to the new one. */
  function recolorDeck(oldKey, newKey) {
    var oldT = PS.THEMES[oldKey], newT = PS.THEMES[newKey];
    if (!oldT || !newT) return;
    var map = {};
    ["ink", "muted", "accent", "accent2", "deco", "deco2", "card", "kicker"].forEach(function (k) {
      map[oldT[k]] = newT[k];
    });
    PS.state.deck.slides.forEach(function (slide) {
      slide.elements.forEach(function (el) {
        if (el.color && map[el.color]) el.color = map[el.color];
        if (el.fill && map[el.fill]) el.fill = map[el.fill];
        if (el.fontFamily === oldT.displayFont) el.fontFamily = newT.displayFont;
        if (el.fontFamily === oldT.bodyFont) el.fontFamily = newT.bodyFont;
      });
    });
  }

  function init() {
    fillThemeSelects();
    PS.onSaveError = function (err) { PS.toast(err.message, 6000); };
    /* Placeholder until the newest saved deck loads from
       IndexedDB; renderAll happens after the real deck arrives,
       so an old deck can never flash in place of the latest. */
    PS.state.deck = PS.sampleDeck();
    PS.initEditor();
    PS.initMedia();
    PS.initPresenter();
    PS.renderAll();
    PS.refreshHistoryButtons();
    requestAnimationFrame(function () { PS.renderStage(); PS.renderThumbs(); });
    if (PS.loadLatestDeck) {
      PS.loadLatestDeck().then(function (deck) {
        if (deck) {
          PS.state.deck = deck;
          PS.state.slideIndex = 0;
          PS.state.selectedId = null;
          fillThemeSelects();
          PS.renderAll();
          PS.toast("נטענה המצגת האחרונה: " + deck.title +
            " (" + deck.slides.length + " שקופיות)");
        }
      }).catch(function () {});
    }
    if ($("recentBtn")) $("recentBtn").addEventListener("click", function () {
      var list = $("recentList");
      list.innerHTML = "טוען…";
      $("recentModal").classList.remove("hidden");
      PS.listRecentDecks().then(function (decks) {
        if (!decks.length) {
          list.innerHTML = '<p class="modal-hint">אין עדיין מצגות שמורות. מצגת שתיבנה תופיע כאן אוטומטית.</p>';
          return;
        }
        list.innerHTML = "";
        decks.forEach(function (d) {
          var row = document.createElement("div");
          row.className = "recent-row";
          var when = new Date(d.updatedAt).toLocaleString("he-IL");
          row.innerHTML = '<div class="recent-meta"><b></b><span>' + when +
            " · " + d.slideCount + " שקופיות" +
            (d.kind === "html" ? " · מאפס" : "") + "</span></div>";
          row.querySelector("b").textContent = d.title || "מצגת";
          var open = document.createElement("button");
          open.className = "btn btn-primary";
          open.textContent = d.id === PS.state.deck.id ? "פתוחה עכשיו" : "פתח";
          open.disabled = d.id === PS.state.deck.id;
          open.addEventListener("click", function () {
            PS.loadDeckById(d.id).then(function (deck) {
              if (!deck) { PS.toast("המצגת לא נמצאה באחסון"); return; }
              PS.pushHistory();
              PS.state.deck = deck;
              PS.state.slideIndex = 0;
              PS.state.selectedId = null;
              $("recentModal").classList.add("hidden");
              fillThemeSelects();
              PS.renderAll();
              PS.flushAutosave();
              PS.toast("נפתחה: " + deck.title);
            });
          });
          var del = document.createElement("button");
          del.className = "btn btn-ghost";
          del.textContent = "מחק מהספרייה";
          del.addEventListener("click", function () {
            PS.deleteRecentDeck(d.id).then(function () {
              row.remove();
              PS.toast("נמחקה מהספרייה: " + d.title);
            });
          });
          row.appendChild(open);
          row.appendChild(del);
          list.appendChild(row);
        });
      });
    });

    $("deckTitle").addEventListener("input", function (e) {
      PS.state.deck.title = e.target.value;
      PS.autosave();
    });
    $("themeSelect").addEventListener("change", function (e) {
      if (e.target.value === "__unlock_fixed__") {
        fixedThemeUnlocked = true;
        fillThemeSelects();
        PS.toast("בחרו ערכה קבועה. הסגנון החופשי יוחלף רק כשתבחרו אחת.");
        return;
      }
      fixedThemeUnlocked = false;
      PS.pushHistory();
      recolorDeck(PS.state.deck.theme, e.target.value);
      PS.state.deck.theme = e.target.value;
      if (!PS.isFreeThemeKey || !PS.isFreeThemeKey(e.target.value)) {
        PS.state.deck.styleMode = "fixed";
        delete PS.state.deck.styleBrief;
      }
      fillThemeSelects();
      PS.renderAll(); PS.autosave();
      PS.toast("ערכת העיצוב הוחלפה: " + PS.THEMES[e.target.value].name);
    });
    $("transitionSelect").addEventListener("change", function (e) {
      PS.state.deck.transition = e.target.value;
      PS.autosave();
    });
    document.querySelectorAll(".undo-btn").forEach(function (b) {
      b.addEventListener("click", PS.undo);
    });
    document.querySelectorAll(".redo-btn").forEach(function (b) {
      b.addEventListener("click", PS.redo);
    });
    PS.refreshHistoryButtons();
    $("presentBtn").addEventListener("click", PS.startPresenter);

    /* Generator modal */
    $("generatorBtn").addEventListener("click", function () {
      if (PS.THEMES[PS.state.deck.theme] && !PS.THEMES[PS.state.deck.theme].freeStyle)
        $("genTheme").value = PS.state.deck.theme;
      $("generatorModal").classList.remove("hidden");
      $("genTitle").focus();
    });
    if ($("settingsBtn")) $("settingsBtn").addEventListener("click", function () {
      $("settingsModal").classList.remove("hidden");
      refreshAiKeyHelp();
    });
    if ($("settingsModal")) $("settingsModal").addEventListener("click", function (e) {
      if (e.target === this) this.classList.add("hidden");
    });
    document.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $(btn.dataset.close).classList.add("hidden");
      });
    });
    $("generatorModal").addEventListener("click", function (e) {
      if (e.target === this) this.classList.add("hidden");
    });
    /* Generator modes: outline vs smart build (AI) */
    var genMode = "outline";
    function setGenMode(mode) {
      genMode = mode;
      $("modeOutlineBtn").classList.toggle("on", mode === "outline");
      $("modeAiBtn").classList.toggle("on", mode === "ai");
      $("outlineMode").classList.toggle("hidden", mode !== "outline");
      $("aiMode").classList.toggle("hidden", mode !== "ai");
      $("genCreateBtn").textContent = mode === "ai" ? "✨ בנה מצגת עם AI" : "צור מצגת מעוצבת";
      if (mode === "ai") refreshAiKeyHelp();
      if (typeof refreshStyleMode === "function") refreshStyleMode();
    }
    function selectedAiModel() {
      var select = $("aiModelSelect");
      if (!select) return "";
      return select.value === "__custom"
        ? $("aiModelCustom").value.trim()
        : select.value;
    }
    function selectedCodexModel() {
      var select = $("codexModelSelect");
      if (!select)
        return PS.loadCodexSettings
          ? PS.loadCodexSettings().codexModel : "gpt-6.3-astra";
      if (select.value === "__custom")
        return $("codexModelCustom").value.trim();
      if (select.value === "__codex_default") return "";
      return select.value;
    }
    function selectedCodexEffort() {
      var select = $("codexEffortSelect");
      return PS.normalizeCodexEffort
        ? PS.normalizeCodexEffort(select ? select.value : "high")
        : "high";
    }
    function refreshCodexSettings() {
      var settings = PS.loadCodexSettings
        ? PS.loadCodexSettings()
        : { codexModel: "gpt-6.3-astra", codexEffort: "high" };
      var select = $("codexModelSelect");
      if (select) {
        var known = ["gpt-6.3-astra", "gpt-6.2-astra"]
          .indexOf(settings.codexModel) >= 0;
        select.value = settings.codexModel === ""
          ? "__codex_default"
          : known ? settings.codexModel : "__custom";
        if ($("codexModelCustom"))
          $("codexModelCustom").value = known || !settings.codexModel
            ? "" : settings.codexModel;
        if ($("codexModelCustomField"))
          $("codexModelCustomField").classList.toggle("hidden",
            select.value !== "__custom");
      }
      if ($("codexEffortSelect"))
        $("codexEffortSelect").value = settings.codexEffort;
    }
    function saveCodexSettingsFromUi() {
      if ($("codexModelCustomField") && $("codexModelSelect"))
        $("codexModelCustomField").classList.toggle("hidden",
          $("codexModelSelect").value !== "__custom");
      if (PS.saveCodexSettings)
        PS.saveCodexSettings({
          codexModel: selectedCodexModel(),
          codexEffort: selectedCodexEffort()
        });
    }
    function refreshAiModelHelp() {
      var provider = $("aiProvider").value;
      var info = PS.AI_PROVIDERS[provider];
      var select = $("aiModelSelect");
      var custom = select.value === "__custom";
      $("aiModelCustomField").classList.toggle("hidden", !custom);
      var chosen = (info.models || []).filter(function (m) {
        return m.id === select.value;
      })[0];
      $("aiModelHelp").textContent = custom
        ? "אפשר להקליד כל שם מודל שהספק תומך בו. הבחירה נשמרת בדפדפן הזה."
        : (chosen ? chosen.description : "");
    }
    function refreshAiModelOptions() {
      var provider = $("aiProvider").value;
      var info = PS.AI_PROVIDERS[provider];
      var saved = PS.aiLoadModel(provider);
      var select = $("aiModelSelect");
      select.innerHTML = "";
      (info.models || []).forEach(function (m) {
        var option = document.createElement("option");
        option.value = m.id;
        option.textContent = m.label;
        select.appendChild(option);
      });
      var customOption = document.createElement("option");
      customOption.value = "__custom";
      customOption.textContent = "מודל אחר…";
      select.appendChild(customOption);
      var known = (info.models || []).some(function (m) { return m.id === saved; });
      select.value = known ? saved : "__custom";
      $("aiModelCustom").value = known ? "" : saved;
      $("aiModelCustom").placeholder = info.model;
      refreshAiModelHelp();
    }
    function refreshAiKeyHelp() {
      var provider = $("aiProvider").value;
      var info = PS.AI_PROVIDERS[provider];
      $("aiApiKey").value = PS.aiLoadKey(provider);
      refreshAiModelOptions();
      $("aiKeyHelp").innerHTML = PS.aiLoadKey(provider)
        ? "המפתח שמור בדפדפן הזה. אפשר להחליף אותו בכל רגע."
        : info.keyHelp + ' <a href="' + info.keyUrl + '" target="_blank" rel="noopener">להוצאת מפתח</a>';
    }
    $("modeOutlineBtn").addEventListener("click", function () { setGenMode("outline"); });
    $("modeAiBtn").addEventListener("click", function () { setGenMode("ai"); });
    /* Audience chips fill the audience field; typing overrides. */
    document.querySelectorAll("#audienceChips .chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        document.querySelectorAll("#audienceChips .chip").forEach(function (c) {
          c.classList.toggle("on", c === chip); });
        $("aiAudience").value = chip.dataset.audience || "";
        if (!chip.dataset.audience) $("aiAudience").focus();
      });
    });
    /* Source files: extracted in the browser, listed, removable.
       Extraction runs one file at a time with a progress row and a
       cancel button, so a heavy article never freezes the page or
       leaves the user staring at an unresponsive modal. */
    var deckSources = [], sourceScope = "beyond";
    /* Build checkpoint: completed thinking stages / HTML from a
       failed attempt at the same brief, so "retry" continues
       instead of restarting a half-hour build from zero. On the
       phone the computer keeps its own checkpoint too; this copy
       covers local builds and page reloads (best effort: a huge
       HTML checkpoint may not fit localStorage, the stages do). */
    var BUILD_CHECKPOINT_KEY = "presentation-studio-build-checkpoint";
    var lastBuildCheckpoint = null;
    try {
      lastBuildCheckpoint = JSON.parse(
        localStorage.getItem(BUILD_CHECKPOINT_KEY) || "null");
    } catch (e) { lastBuildCheckpoint = null; }
    function saveBuildCheckpoint(cp) {
      lastBuildCheckpoint = cp || null;
      try {
        if (!cp) localStorage.removeItem(BUILD_CHECKPOINT_KEY);
        else localStorage.setItem(BUILD_CHECKPOINT_KEY,
          JSON.stringify(cp));
      } catch (e) {
        /* quota: keep at least the completed stages */
        try {
          if (cp) localStorage.setItem(BUILD_CHECKPOINT_KEY,
            JSON.stringify(Object.assign({}, cp, { html: "" })));
        } catch (e2) {}
      }
    }
    function checkpointFor(request, slideCount) {
      var cp = lastBuildCheckpoint;
      return cp && String(cp.request || "").trim() ===
          String(request || "").trim() &&
        Number(cp.slideCount) === Number(slideCount) ? cp : null;
    }
    var pendingSources = [], sourceQueueRunning = false;
    function renderSources() {
      var list = $("sourceList"); if (!list) return;
      list.innerHTML = "";
      deckSources.forEach(function (src, i) {
        var row = document.createElement("div"); row.className = "source-row";
        var label = document.createElement("span");
        var rel = PS.assessSourceReliability
          ? PS.assessSourceReliability(src) : null;
        label.textContent = "📄 [" + (PS.sourceId ? PS.sourceId(i) : i + 1) +
          "] " + src.name + " · " +
          Math.round(src.chars / 100) / 10 + " אלף תווים" +
          (src.truncated ? " (נחתך)" : "") +
          (rel ? " · " + rel.label : "");
        if (rel) label.title = rel.label +
          (rel.reasons.length ? ": " + rel.reasons.join(", ") : "");
        var del = document.createElement("button");
        del.type = "button"; del.className = "mini-btn"; del.textContent = "✕";
        del.title = "הסרת המקור";
        del.addEventListener("click", function () {
          deckSources.splice(i, 1); renderSources(); });
        row.appendChild(label); row.appendChild(del); list.appendChild(row);
      });
      pendingSources.forEach(function (job) {
        var row = document.createElement("div");
        row.className = "source-row source-pending";
        var main = document.createElement("div");
        main.className = "source-pending-main";
        var label = document.createElement("span");
        label.textContent = "⏳ " + job.file.name + " · " +
          (job.message || "מחכה בתור") +
          (job.percent != null ? " · " + job.percent + "%" : "");
        var track = document.createElement("div");
        track.className = "source-progress";
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", "התקדמות קריאת המקור " + job.file.name);
        if (job.percent != null)
          track.setAttribute("aria-valuenow", String(job.percent));
        var bar = document.createElement("div");
        bar.className = "source-progress-bar" +
          (job.percent == null ? " indeterminate" : "");
        if (job.percent != null) bar.style.width = job.percent + "%";
        track.appendChild(bar);
        main.appendChild(label); main.appendChild(track);
        var cancel = document.createElement("button");
        cancel.type = "button"; cancel.className = "mini-btn";
        cancel.textContent = "בטל";
        cancel.title = "ביטול קריאת המקור";
        cancel.addEventListener("click", function () {
          if (job.running) {
            if (job.controller) job.controller.abort();
          } else {
            var at = pendingSources.indexOf(job);
            if (at >= 0) pendingSources.splice(at, 1);
            PS.toast("קריאת המקור " + job.file.name + " בוטלה", 5000);
            renderSources();
          }
        });
        row.appendChild(main); row.appendChild(cancel);
        list.appendChild(row);
      });
      if ($("sourceScopeToggle"))
        $("sourceScopeToggle").classList.toggle("hidden", !deckSources.length);
    }
    function processSourceQueue() {
      if (sourceQueueRunning) return;
      var job = pendingSources[0];
      if (!job) return;
      sourceQueueRunning = true;
      job.running = true;
      job.controller = typeof AbortController !== "undefined"
        ? new AbortController() : null;
      job.message = "מתחיל לקרוא";
      renderSources();
      PS.extractSourceText(job.file, {
        signal: job.controller ? job.controller.signal : null,
        onProgress: function (p) {
          var changed = p.percent == null || job.percent == null ||
            Math.abs(p.percent - job.percent) >= 2 ||
            p.message !== job.message;
          job.percent = p.percent;
          if (p.message) job.message = p.message;
          if (changed) renderSources();
        }
      }).then(function (src) {
        deckSources.push(src);
        var rel2 = PS.assessSourceReliability
          ? PS.assessSourceReliability(src) : null;
        PS.toast("המקור נוסף: " + src.name +
          (rel2 ? " (" + rel2.label + ")" : "") +
          (rel2 && (rel2.level === "low" || rel2.level === "unknown")
            ? ". טענה שתישען רק עליו תסומן כלא מאומתת." : ""), 7000);
      }).catch(function (err) {
        if (err && (err.name === "AbortError" ||
            err.code === "source-cancelled"))
          PS.toast("קריאת המקור " + job.file.name + " בוטלה", 5000);
        else PS.toast(err && err.message ? err.message : "קריאת המקור נכשלה", 8000);
      }).then(function () {
        var at = pendingSources.indexOf(job);
        if (at >= 0) pendingSources.splice(at, 1);
        sourceQueueRunning = false;
        renderSources();
        processSourceQueue();
      });
    }
    function addSourceFiles(files) {
      var picked = Array.prototype.slice.call(files || []);
      if (!picked.length) return;
      picked.forEach(function (file) {
        pendingSources.push({ file: file, controller: null,
          percent: null, message: "מחכה בתור" });
      });
      renderSources();
      processSourceQueue();
    }
    /* Source upload. Opening the picker is native: #sourceDrop is
       a <label for="sourceFiles">, so a click opens it even if
       this file is stale in cache or init died earlier. JS here
       only queues picked/dropped files and handles the keyboard.
       The wired flag feeds the stale-JS watchdog in index.html. */
    PS.addSourceFiles = addSourceFiles;
    (function wireSourceUpload() {
      var drop = $("sourceDrop"), input = $("sourceFiles");
      if (!input) return;
      window.__psSourceUploadWired = "20261219-26";
      function openPicker() { input.click(); }
      input.addEventListener("change", function () {
        addSourceFiles(input.files);
        /* Reset so picking the same file again still fires. */
        input.value = "";
      });
      if (!drop) return;
      drop.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
          e.preventDefault();
          openPicker();
        }
      });
      ["dragenter", "dragover"].forEach(function (type) {
        drop.addEventListener(type, function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
          drop.classList.add("drag-over");
        });
      });
      drop.addEventListener("dragleave", function (e) {
        if (e.relatedTarget && drop.contains(e.relatedTarget)) return;
        drop.classList.remove("drag-over");
      });
      drop.addEventListener("drop", function (e) {
        e.preventDefault();
        e.stopPropagation();
        drop.classList.remove("drag-over");
        var files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) addSourceFiles(files);
        else PS.toast("לא נמצאו קבצים בגרירה, נסו את כפתור ההעלאה", 5000);
      });
      /* A file dropped just outside the area must not replace the
         studio page with the file. Only while the generator is
         open, so editor drags elsewhere stay untouched. */
      ["dragover", "drop"].forEach(function (type) {
        document.addEventListener(type, function (e) {
          var modal = $("generatorModal");
          if (modal && !modal.classList.contains("hidden") &&
              e.dataTransfer &&
              Array.prototype.indexOf.call(e.dataTransfer.types || [],
                "Files") >= 0)
            e.preventDefault();
        });
      });
    })();
    function setSourceScope(scope) {
      sourceScope = scope === "only" ? "only" : "beyond";
      if ($("sourceOnlyBtn")) $("sourceOnlyBtn").classList.toggle("on", sourceScope === "only");
      if ($("sourceBeyondBtn")) $("sourceBeyondBtn").classList.toggle("on", sourceScope === "beyond");
    }
    if ($("sourceOnlyBtn")) $("sourceOnlyBtn").addEventListener("click", function () { setSourceScope("only"); });
    if ($("sourceBeyondBtn")) $("sourceBeyondBtn").addEventListener("click", function () { setSourceScope("beyond"); });
    /* Style: free guidance vs the style library. Both build from
       scratch; a library style is direction only, never a template. */
    var styleChoice = "free", libraryStyleId = "";
    try {
      styleChoice = localStorage.getItem("presentation-studio-style-choice") === "library"
        ? "library" : "free";
      libraryStyleId = localStorage.getItem("presentation-studio-library-style") || "";
      if ($("styleGuidance"))
        $("styleGuidance").value = localStorage.getItem("presentation-studio-style-guidance") || "";
    } catch (e) { /* storage unavailable */ }
    function renderStyleLibrary() {
      var grid = $("styleLibraryGrid"); if (!grid || !PS.STYLE_LIBRARY) return;
      grid.innerHTML = "";
      PS.STYLE_LIBRARY.forEach(function (style) {
        var card = document.createElement("button");
        card.type = "button";
        card.className = "style-card" + (style.id === libraryStyleId ? " on" : "");
        card.innerHTML = '<span class="style-swatch"></span><b></b><span class="style-blurb"></span>';
        card.querySelector(".style-swatch").style.background = style.swatch;
        card.querySelector("b").textContent = style.name;
        card.querySelector(".style-blurb").textContent = style.blurb;
        card.addEventListener("click", function () {
          libraryStyleId = style.id;
          try { localStorage.setItem("presentation-studio-library-style", libraryStyleId); } catch (e) {}
          renderStyleLibrary();
        });
        grid.appendChild(card);
      });
    }
    function refreshStyleChoice() {
      var library = styleChoice === "library";
      if ($("styleFreeBtn")) $("styleFreeBtn").classList.toggle("on", !library);
      if ($("styleLibraryBtn")) $("styleLibraryBtn").classList.toggle("on", library);
      if ($("styleGuidanceField")) $("styleGuidanceField").classList.toggle("hidden", library);
      if ($("styleLibraryGrid")) $("styleLibraryGrid").classList.toggle("hidden", !library);
      if (library) renderStyleLibrary();
    }
    function setStyleChoice(choice) {
      styleChoice = choice === "library" ? "library" : "free";
      try { localStorage.setItem("presentation-studio-style-choice", styleChoice); } catch (e) {}
      setStyleMode("free");
      refreshStyleChoice();
    }
    if ($("styleLibraryBtn")) $("styleLibraryBtn").addEventListener("click", function () { setStyleChoice("library"); });
    if ($("styleGuidance")) $("styleGuidance").addEventListener("change", function () {
      try { localStorage.setItem("presentation-studio-style-guidance", $("styleGuidance").value.trim()); } catch (e) {}
    });
    /* Style mode: free hand (default) vs a fixed theme. Persisted,
       and the fixed-theme picker disables itself in free mode so
       the choice on screen is the choice that builds. */
    var styleMode = "free";
    try {
      styleMode = PS.normalizeStyleMode
        ? PS.normalizeStyleMode(localStorage.getItem("presentation-studio-style-mode"))
        : "free";
      var savedReview = localStorage.getItem("presentation-studio-self-review");
      if (savedReview != null && $("aiSelfReview"))
        $("aiSelfReview").checked = savedReview !== "0";
    } catch (e) { /* storage unavailable */ }
    function refreshStyleMode() {
      var free = styleMode === "free";
      if ($("styleFreeSettingsBtn")) $("styleFreeSettingsBtn").classList.toggle("on", free);
      if ($("styleFixedBtn")) $("styleFixedBtn").classList.toggle("on", !free);
      var mode = (PS.STYLE_MODES || []).filter(function (m) {
        return m.value === styleMode;
      })[0];
      if ($("styleSettingsHelp")) $("styleSettingsHelp").textContent = mode ? mode.description : "";
      var themeDisabled = free && genMode === "ai";
      if ($("genTheme")) $("genTheme").disabled = themeDisabled;
      if ($("genThemeField"))
        $("genThemeField").classList.toggle("disabled", themeDisabled);
      if ($("genThemeFreeHint"))
        $("genThemeFreeHint").classList.toggle("hidden", !themeDisabled);
    }
    function setStyleMode(mode) {
      styleMode = PS.normalizeStyleMode ? PS.normalizeStyleMode(mode) : mode;
      try { localStorage.setItem("presentation-studio-style-mode", styleMode); }
      catch (e) { /* storage unavailable */ }
      refreshStyleMode();
    }
    if ($("styleFreeBtn")) $("styleFreeBtn").addEventListener("click", function () {
      setStyleChoice("free");
    });
    if ($("styleFreeSettingsBtn")) $("styleFreeSettingsBtn").addEventListener("click", function () {
      setStyleMode("free");
    });
    refreshStyleChoice();
    if ($("styleFixedBtn")) $("styleFixedBtn").addEventListener("click", function () {
      setStyleMode("fixed");
    });
    if ($("aiSelfReview")) $("aiSelfReview").addEventListener("change", function () {
      try {
        localStorage.setItem("presentation-studio-self-review",
          $("aiSelfReview").checked ? "1" : "0");
      } catch (e) { /* storage unavailable */ }
    });
    refreshStyleMode();
    /* Build mode: from-scratch HTML is the default; the template
       renderer is an explicit backup choice. Persisted. */
    var buildMode = "scratch";
    try {
      buildMode = PS.normalizeBuildMode
        ? PS.normalizeBuildMode(localStorage.getItem("presentation-studio-build-mode"))
        : "scratch";
    } catch (e) { /* storage unavailable */ }
    function refreshBuildMode() {
      var scratch = buildMode === "scratch";
      if ($("buildScratchBtn")) $("buildScratchBtn").classList.toggle("on", scratch);
      if ($("buildTemplateBtn")) $("buildTemplateBtn").classList.toggle("on", !scratch);
      var mode = (PS.BUILD_MODES || []).filter(function (m) {
        return m.value === buildMode;
      })[0];
      if ($("buildModeHelp")) $("buildModeHelp").textContent = mode ? mode.description : "";
    }
    function setBuildMode(mode) {
      buildMode = PS.normalizeBuildMode ? PS.normalizeBuildMode(mode) : mode;
      try { localStorage.setItem("presentation-studio-build-mode", buildMode); }
      catch (e) { /* storage unavailable */ }
      refreshBuildMode();
    }
    if ($("buildScratchBtn")) $("buildScratchBtn").addEventListener("click", function () {
      setBuildMode("scratch");
    });
    if ($("buildTemplateBtn")) $("buildTemplateBtn").addEventListener("click", function () {
      setBuildMode("template");
    });
    refreshBuildMode();
    $("aiProvider").addEventListener("change", refreshAiKeyHelp);
    $("aiModelSelect").addEventListener("change", function () {
      refreshAiModelHelp();
      PS.aiSaveModel($("aiProvider").value, selectedAiModel());
      if ($("aiModelSelect").value === "__custom") $("aiModelCustom").focus();
    });
    $("aiModelCustom").addEventListener("change", function () {
      PS.aiSaveModel($("aiProvider").value, selectedAiModel());
    });
    function currentFreeIllustrationSettings() {
      return {
        cloudflareAccountId: $("cloudflareAccountId") ? $("cloudflareAccountId").value.trim() : "",
        cloudflareToken: $("cloudflareToken") ? $("cloudflareToken").value.trim() : "",
        cloudflareModel: $("cloudflareModel") ? $("cloudflareModel").value : PS.DEFAULT_CLOUDFLARE_MODEL,
        cloudflareWorkerUrl: $("cloudflareWorkerUrl") ? $("cloudflareWorkerUrl").value.trim() : ""
      };
    }
    function refreshVisualSettings() {
      var mode = $("aiVisualMode") ? $("aiVisualMode").value : "free-ai";
      if ($("freeAiSettings")) $("freeAiSettings").classList.toggle("hidden", mode !== "free-ai");
      if ($("paidAiSettings")) $("paidAiSettings").classList.toggle("hidden", mode !== "ai");
    }
    if ($("cloudflareModel") && PS.CLOUDFLARE_MODELS) {
      $("cloudflareModel").innerHTML = PS.CLOUDFLARE_MODELS.map(function (m) {
        return '<option value="' + m.id + '">' + m.label + "</option>";
      }).join("");
    }
    if (PS.loadFreeIllustrationSettings) {
      var freeSettings = PS.loadFreeIllustrationSettings();
      if ($("cloudflareAccountId")) $("cloudflareAccountId").value = freeSettings.cloudflareAccountId;
      if ($("cloudflareToken")) $("cloudflareToken").value = freeSettings.cloudflareToken;
      if ($("cloudflareModel")) $("cloudflareModel").value = freeSettings.cloudflareModel;
      if ($("cloudflareWorkerUrl")) $("cloudflareWorkerUrl").value = freeSettings.cloudflareWorkerUrl;
    }
    ["cloudflareAccountId", "cloudflareToken", "cloudflareModel", "cloudflareWorkerUrl"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("change", function () {
        if (PS.saveFreeIllustrationSettings)
          PS.saveFreeIllustrationSettings(currentFreeIllustrationSettings());
      });
    });
    if ($("companionCheckBtn")) $("companionCheckBtn").addEventListener("click", function () {
      var status = $("companionStatus");
      if (status) status.textContent = "בודק את השרת המקומי…";
      PS.checkCompanion().then(function (health) {
        if (!status) return;
        if (health && health.pairingRequired && PS.showRemotePairing)
          PS.showRemotePairing();
        if (PS.renderRemoteSettings) PS.renderRemoteSettings();
        status.textContent = !health
          ? "השרת המקומי לא פועל. הריצו companion/start-companion.bat והשאירו את החלון פתוח."
          : health.pairingRequired
            ? "הטלפון עוד לא צומד למחשב. הקלידו את קוד הצימוד מחלון השרת."
          : (PS.companionStagedBuildReady &&
             !PS.companionStagedBuildReady(health) &&
             health.codex && (health.codex.planningReady || health.codex.ready))
            ? PS.COMPANION_STAGED_UPDATE_HINT
            : (PS.companionScratchReady && !PS.companionScratchReady(health) &&
               health.codex && (health.codex.planningReady || health.codex.ready))
              ? PS.COMPANION_SCRATCH_UPDATE_HINT
            : (PS.companionNeedsUpdate && PS.companionNeedsUpdate(health))
              ? PS.COMPANION_UPDATE_HINT
              : health.codex.message;
      });
    });
    try {
      var savedMode = localStorage.getItem("presentation-studio-visual-mode");
      /* One-time migration: the old paid Gemini default becomes the
         free Codex -> Cloudflare chain. Later explicit choices stick. */
      if (!localStorage.getItem("presentation-studio-visual-mode-v2")) {
        if (!savedMode || savedMode === "ai") savedMode = "free-ai";
        localStorage.setItem("presentation-studio-visual-mode", savedMode);
        localStorage.setItem("presentation-studio-visual-mode-v2", "1");
      }
      if (savedMode && $("aiVisualMode")) $("aiVisualMode").value = savedMode;
      var savedImgModel = localStorage.getItem("presentation-studio-illustration-model");
      /* migrate the old default saved in the browser to the current model */
      if (savedImgModel === PS.OLD_IMAGE_MODEL) {
        savedImgModel = PS.DEFAULT_IMAGE_MODEL;
        localStorage.setItem("presentation-studio-illustration-model", savedImgModel);
      }
      if (savedImgModel && $("aiIllustrationModel")) $("aiIllustrationModel").value = savedImgModel;
    } catch (e) { /* storage unavailable */ }
    if ($("aiVisualMode")) $("aiVisualMode").addEventListener("change", function () {
      try { localStorage.setItem("presentation-studio-visual-mode", $("aiVisualMode").value); } catch (e) {}
      refreshVisualSettings();
    });
    refreshVisualSettings();
    if ($("aiIllustrationModel")) $("aiIllustrationModel").addEventListener("change", function () {
      try { localStorage.setItem("presentation-studio-illustration-model", $("aiIllustrationModel").value.trim()); } catch (e) {}
    });
    function refreshVisualCost() {
      var el = $("aiVisualCost");
      if (!el) return;
      var count = Math.max(4, Math.min(40, parseInt($("aiSlideCount").value, 10) || 12));
      var illustrations = Math.max(1, count - 2);
      var cost = (illustrations * (PS.IMAGE_PRICE_USD || 0.034)).toFixed(2);
      el.textContent = "למצגת של " + count + " שקופיות ייווצרו " + illustrations +
        " איורים, בעלות משוערת של כ־" + cost + " דולר.";
    }
    if ($("aiSlideCount")) $("aiSlideCount").addEventListener("input", refreshVisualCost);
    if ($("aiVisualMode")) $("aiVisualMode").addEventListener("change", refreshVisualCost);
    refreshVisualCost();
    $("aiApiKey").addEventListener("change", function () {
      PS.aiSaveKey($("aiProvider").value, $("aiApiKey").value.trim());
      refreshAiKeyHelp();
    });
    var planner = "codex";
    try {
      planner = localStorage.getItem("presentation-studio-planner") === "api"
        ? "api" : "codex";
    } catch (e) { /* storage unavailable */ }
    if ($("aiPlanner")) {
      $("aiPlanner").value = planner;
      $("aiPlanner").addEventListener("change", function () {
        planner = $("aiPlanner").value === "api" ? "api" : "codex";
        try { localStorage.setItem("presentation-studio-planner", planner); }
        catch (e) { /* storage unavailable */ }
      });
    }
    refreshCodexSettings();
    ["codexModelSelect", "codexModelCustom", "codexEffortSelect"]
      .forEach(function (id) {
        if ($(id)) $(id).addEventListener("change", function () {
          saveCodexSettingsFromUi();
          if (id === "codexModelSelect" &&
              $("codexModelSelect").value === "__custom" &&
              $("codexModelCustom"))
            $("codexModelCustom").focus();
        });
      });

    function aiCreate() {
      /* Inside the click gesture: ask for build-outcome
         notifications (secure contexts only) and unlock the
         completion sound, so the end of a minutes-long build
         announces itself even if the user walked away. */
      if (PS.requestBuildNotifications) PS.requestBuildNotifications();
      if (pendingSources.length) {
        PS.toast("המקור עדיין נקרא. חכו שיסיים, או בטלו את הקריאה " +
          "בשורת המקור, ואז בנו את המצגת.", 7000);
        return;
      }
      var provider = $("aiProvider").value;
      var key = $("aiApiKey").value.trim();
      var errBox = $("aiError");
      errBox.classList.add("hidden");
      if (!key && planner !== "codex") {
        errBox.textContent = "כדי שהמערכת תבנה לבד צריך מפתח API חד־פעמי. " +
          PS.AI_PROVIDERS[provider].keyHelp;
        errBox.classList.remove("hidden");
        errBox.textContent += " המפתח נמצא בהגדרות (⚙ למעלה).";
        return;
      }
      PS.aiSaveKey(provider, key);
      PS.aiSaveModel(provider, selectedAiModel());
      saveCodexSettingsFromUi();
      var btn = $("genCreateBtn");
      if ($("completeSlidesBtn")) $("completeSlidesBtn").classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "⏳ בונה את המצגת…";
      var visualMode = $("aiVisualMode") ? $("aiVisualMode").value : "free-ai";
      if (PS.saveFreeIllustrationSettings)
        PS.saveFreeIllustrationSettings(currentFreeIllustrationSettings());
      var progress = $("aiProgress");
      /* An explicit count in the request ("15 שקופיות") wins over
         a stale field, and the field is synced so what the user
         sees is what the build enforces. */
      var chosenCount = PS.resolveSlideCount
        ? PS.resolveSlideCount($("aiRequest").value, $("aiSlideCount").value)
        : Math.max(4, Math.min(40, parseInt($("aiSlideCount").value, 10) || 12));
      $("aiSlideCount").value = chosenCount;
      if (progress) {
        progress.textContent = "בונה מצגת של " + chosenCount + " שקופיות…";
        progress.classList.remove("hidden");
      }
      btn.textContent = "⏳ בונה " + chosenCount + " שקופיות…";
      /* Design memory: fingerprints of the recent decks, so the
         new build is a new work and not a clone of the last one.
         Bounded and failure-proof inside the helper. */
      (PS.recentDesignFingerprints
        ? PS.recentDesignFingerprints(4) : Promise.resolve([]))
      .catch(function () { return []; })
      .then(function (previousDesigns) {
        var buildOpts = {
        previousDesigns: previousDesigns,
        buildMode: buildMode,
        planner: planner,
        provider: provider,
        apiKey: key,
        request: $("aiRequest").value,
        slideCount: chosenCount,
        model: selectedAiModel(),
        codexModel: selectedCodexModel(),
        codexEffort: selectedCodexEffort(),
        themeKey: $("genTheme").value,
        styleMode: styleMode,
        audience: $("aiAudience") ? $("aiAudience").value.trim() : "",
        sources: deckSources,
        sourceScope: sourceScope,
        styleGuidance: styleChoice === "free" && $("styleGuidance")
          ? $("styleGuidance").value.trim() : "",
        libraryStyleId: styleChoice === "library" ? libraryStyleId : "",
        selfReview: $("aiSelfReview") ? $("aiSelfReview").checked : true,
        visualMode: visualMode,
        imageModel: $("aiIllustrationModel") ? $("aiIllustrationModel").value : "",
        imageApiKey: provider === "gemini" ? key : PS.aiLoadKey("gemini"),
        freeIllustration: currentFreeIllustrationSettings(),
        resumeCheckpoint: checkpointFor($("aiRequest").value,
          chosenCount),
        onCheckpoint: saveBuildCheckpoint,
        onStatus: function (text) {
          btn.textContent = "⏳ " + text;
          if (progress) {
            progress.textContent = text;
            progress.classList.remove("hidden");
          }
        },
        onProgress: function (done, total) {
          btn.textContent = "⏳ יוצר שכבת איור " + done + " מתוך " + total + "…";
          if (progress) {
            progress.textContent = "שכבת איור " + done + " מתוך " + total + " (סיפור ויזואלי שכבה על שכבה)";
            progress.classList.remove("hidden");
          }
        }
        };
        /* Served by the paired computer: the build runs ON the
           computer to completion, detached from this phone, and
           the deck lands in the shared library. A disconnect,
           screen lock or app switch no longer kills it. An old
           companion without the route is an update instruction,
           never a silent fallback to building in this browser. */
        if (PS.remoteServedByCompanion && PS.buildDeckOnComputer)
          return PS.buildDeckOnComputer(buildOpts, buildOpts.onStatus)
            .catch(function (err) {
              /* Never fall back to orchestrating the build in
                 the phone browser: that is exactly the build
                 that dies on lock/disconnect as "local server
                 unavailable". An old server gets a clear update
                 instruction and the request stays on screen. */
              throw err;
            });
        return PS.aiBuildDeck(buildOpts);
      }).then(function (deck) {
        saveBuildCheckpoint(null);
        PS.pushHistory();
        PS.state.deck = deck;
        PS.state.slideIndex = 0;
        PS.state.selectedId = null;
        $("generatorModal").classList.add("hidden");
        fillThemeSelects();
        PS.renderAll();
        /* Save NOW, not on the debounce: a big from-scratch deck
           must be in IndexedDB before anything else can happen. */
        PS.flushAutosave();
        var report = [];
        if (deck.slideCountWarning) report.push(deck.slideCountWarning);
        var completeBtn = $("completeSlidesBtn");
        if (completeBtn) {
          if (deck.needsCompletion) {
            completeBtn.textContent = "השלם מהמודל: בנה שוב ל־" +
              (deck.requestedSlideCount || chosenCount) + " שקופיות";
            completeBtn.classList.remove("hidden");
          } else completeBtn.classList.add("hidden");
        }
        if (deck.planner) report.push((deck.kind === "html" ? "בונה מאפס: " : "מתכנן: ") + deck.planner + ".");
        if (deck.styleBrief)
          report.push("סגנון יד חופשית: " + deck.styleBrief.name);
        if (deck.visualSummary || deck.visualWarning)
          report.push(deck.visualSummary || deck.visualWarning);
        if (deck.reviewSummary) report.push(deck.reviewSummary);
        /* No technical build report over the deck: it covered
           the slides in the editor for seconds while the user
           was already browsing them. The report stays on the
           deck object and in the generator progress line; the
           finished deck opening in the editor is the signal. */
        deck.buildReport = report.join(" ");
        /* Remote builds already announced themselves in
           js/remote.js (deduped by job id); local builds
           announce here. */
        if (!PS.remoteServedByCompanion && PS.notifyBuildOutcome)
          PS.notifyBuildOutcome({
            ok: true, tag: "local-build-" + Date.now(),
            title: "המצגת מוכנה",
            body: (deck.title || "מצגת") + " (" +
              deck.slides.length + " שקופיות)."
          });
        if (progress) {
          progress.textContent = "המצגת נבנתה: " +
            deck.slides.length + " שקופיות.";
          progress.classList.remove("hidden");
        }
      }).catch(function (err) {
        if (err && err.buildCheckpoint)
          saveBuildCheckpoint(err.buildCheckpoint);
        if (!PS.remoteServedByCompanion && PS.notifyBuildOutcome)
          PS.notifyBuildOutcome({
            ok: false, tag: "local-build-failed-" + Date.now(),
            title: "הבנייה נכשלה",
            body: err && err.message ? err.message :
              "משהו השתבש בבנייה. הבקשה נשמרה במסך."
          });
        /* Clear retry path: the request and settings stay filled,
           the button itself becomes the retry action. */
        errBox.textContent = err && err.message &&
          !/fetch failed|failed to fetch|networkerror|load failed/i.test(err.message)
          ? err.message
          : "החיבור לשרת המקומי על המחשב נקטע באמצע הבנייה. " +
            "ודאו שהמחשב דולק ולא במצב שינה וחלון השרת פתוח, ונסו " +
            "לבנות שוב. הבקשה נשמרה במסך.";
        errBox.classList.remove("hidden");
        if (progress) {
          progress.textContent = "הבנייה נעצרה. הבקשה וההגדרות נשמרו, אפשר ללחוץ שוב על הכפתור כדי לנסות שוב.";
          progress.classList.remove("hidden");
        }
        btn.dataset.retry = "1";
        /* Slide-count failure: explicit completion button, never a
           silent short deck. */
        var completeBtn = $("completeSlidesBtn");
        if (completeBtn && err && err.needsCompletion) {
          completeBtn.textContent = "השלם מהמודל: בנה שוב ל־" +
            (err.requestedSlideCount || chosenCount) + " שקופיות";
          completeBtn.classList.remove("hidden");
        }
      }).then(function () {
        btn.disabled = false;
        btn.textContent = btn.dataset.retry
          ? "🔁 נסה שוב לבנות מצגת" : "✨ בנה מצגת עם AI";
        delete btn.dataset.retry;
      });
    }

    $("genCreateBtn").addEventListener("click", function () {
      if (genMode === "ai") { aiCreate(); return; }
      var title = $("genTitle").value.trim();
      var outline = $("genOutline").value.trim();
      if (!title && !outline) { PS.toast("כתבו כותרת או מתווה כדי ליצור מצגת"); return; }
      PS.pushHistory();
      PS.state.deck = PS.generateDeck(
        title || "מצגת חדשה",
        $("genSubtitle").value.trim(),
        outline,
        $("genTheme").value
      );
      PS.state.slideIndex = 0;
      PS.state.selectedId = null;
      $("generatorModal").classList.add("hidden");
      PS.renderAll(); PS.autosave();
      PS.toast("המצגת נוצרה — אפשר לערוך כל אובייקט בלחיצה");
    });

    if ($("completeSlidesBtn")) $("completeSlidesBtn").addEventListener("click", function () {
      /* The request and settings are still filled in the modal;
         rebuild from the model to the exact requested count. */
      $("completeSlidesBtn").classList.add("hidden");
      setGenMode("ai");
      $("generatorModal").classList.remove("hidden");
      aiCreate();
    });

    /* Export menu */
    $("exportBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      $("exportMenu").classList.toggle("hidden");
    });
    document.addEventListener("click", function () {
      $("exportMenu").classList.add("hidden");
    });
    $("exportMenu").addEventListener("click", function (e) {
      var action = e.target.dataset && e.target.dataset.export;
      if (!action) return;
      $("exportMenu").classList.add("hidden");
      if (action === "html") PS.exportStandalone();
      else if (action === "json") PS.exportJSON();
      else if (action === "import") $("importFile").click();
      else if (action === "print") PS.printDeck();
      else if (action === "new") {
        PS.pushHistory();
        var deck = PS.newDeck("מצגת חדשה", PS.state.deck.theme);
        deck.slides.push(PS.LAYOUTS.cover(PS.THEMES[deck.theme], "כותרת המצגת", "כותרת משנה"));
        deck.slides.push(PS.LAYOUTS.closing(PS.THEMES[deck.theme], ""));
        PS.state.deck = deck;
        PS.state.slideIndex = 0; PS.state.selectedId = null;
        PS.renderAll(); PS.autosave();
      } else if (action === "sample") {
        PS.pushHistory();
        PS.state.deck = PS.sampleDeck();
        PS.state.slideIndex = 0; PS.state.selectedId = null;
        PS.renderAll(); PS.autosave();
        PS.toast("מצגת הדוגמה נטענה");
      }
    });
    $("importFile").addEventListener("change", function (e) {
      if (e.target.files[0]) PS.importJSON(e.target.files[0]);
      e.target.value = "";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
