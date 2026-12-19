/* Visual editor: thumbnails, canvas, drag/resize, inline text editing,
   properties panel, slide operations, keyboard shortcuts, snap guides. */
(function () {
  var stageScale = 1;
  var $ = function (id) { return document.getElementById(id); };
  /* From-scratch stage iframe is reused across renders (goto via
     postMessage) so text editing and step state are not reset by
     every renderAll; thumbnails are reused the same way. */
  var stageFrame = null, stageFrameHtml = null, scratchSelected = false;
  /* Presenter-identical preview: the editor stage normally shows
     the slide's final state frozen (every step visible, every
     animation at its end) so all of it can be selected and
     edited. That is not how the slide opens in presentation,
     and the animation-preview button did nothing at all on a
     from-scratch deck. Preview mode loads the exact presenter
     display HTML in the stage, same 1280x720, same opening
     state, same reveal steps, so what is checked here is what
     presenting shows. Toggling back returns to editing. */
  var stagePreview = false, stageFrameMode = null, stageFrameIndex = -1;
  PS.stagePreviewMode = function () { return stagePreview; };
  /* Element selected inside the scratch iframe (address +
     descriptor from the edit bridge). AI edit sends only this
     element; without a selection it edits one slide, and only an
     explicitly deck-wide request touches the whole deck. */
  var scratchAiSelection = null;
  function aiEditScopeText() {
    if (scratchAiSelection && scratchAiSelection.descriptor) {
      var d = scratchAiSelection.descriptor;
      var name = d.name || d.alt || d.label || d.id ||
        (d.className ? d.className.split(/\s+/)[0] : "") ||
        (d.text ? d.text.slice(0, 32) : "");
      return "העריכה תתמקד באלמנט הנבחר בלבד: " +
        String(d.tag || "element").toLowerCase() +
        (name ? " (" + name + ")" : "") + ", שקופית " +
        (scratchAiSelection.slideIndex + 1) +
        ". שאר המצגת לא תישלח ולא תשתנה.";
    }
    return "בלי בחירת אלמנט, העריכה מתמקדת בשקופית הנוכחית או באלמנט " +
      "שהבקשה מזכירה. לחצו על אלמנט כדי לערוך רק אותו.";
  }
  function updateAiEditScopeHint() {
    var el = $("aiEditScope");
    if (el) el.textContent = aiEditScopeText();
  }
  /* Layers panel, Canva/Photoshop style: the bridge enumerates
     the current slide's layers topmost first (the parent cannot
     read the sandboxed iframe DOM). The list reads like the
     slide stack itself: the top row is in front of everything,
     the bottom row behind everything, with front/back markers
     at both ends. Clicking a row selects that exact element in
     the stage (frame and handles around it only) and marks the
     row selected; hovering highlights it. Rows drag by their
     handle (or anywhere with the mouse) to a new place in the
     stack with a drop line showing exactly where the layer
     will land, and the arrange buttons / Alt+arrows move the
     selected layer one step or all the way to front/back. */
  var scratchLayers = null; /* {slideIndex, html, layers} */
  var layerDragEndedAt = 0;
  var layerDragActive = false;
  function layerRowName(layer) {
    var d = layer.descriptor || {};
    return d.name || d.alt || d.label || d.id ||
      (d.text ? d.text.slice(0, 40) : "") ||
      (d.className ? d.className.split(/\s+/)[0] : "") ||
      String(d.tag || "element").toLowerCase();
  }
  function layerKindIcon(kind) {
    return { "טקסט": "T", "תמונה": "▣", "תרשים": "◇",
      "חלק תרשים": "◆", "טבלה": "▦", "מדיה": "▶" }[kind] || "▭";
  }
  function sameAddress(a, b) {
    return !!a && !!b && a.slideIndex === b.slideIndex &&
      JSON.stringify(a.path || []) === JSON.stringify(b.path || []);
  }
  function postToStage(msg) {
    if (stageFrame && stageFrame.contentWindow)
      stageFrame.contentWindow.postMessage(msg, "*");
  }
  function requestScratchLayers() {
    if (!isHtml()) return;
    postToStage({ type: "ps-layers-request",
      slideIndex: PS.state.slideIndex });
  }
  function requestLayerReorder(layers, fromIndex, toIndex, placement) {
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex ||
        !layers[fromIndex] || !layers[toIndex]) return;
    postToStage({ type: "ps-highlight-layer", address: null });
    postToStage({ type: "ps-reorder-layer",
      from: layers[fromIndex].address,
      to: layers[toIndex].address, placement: placement });
  }
  function renderScratchLayers() {
    /* Never rebuild the list mid-drag: selecting the row at
       drag start makes the bridge reply ps-selection, and a
       re-render here would destroy the dragged row and its
       pointer capture. The drop re-renders with the new order. */
    if (layerDragActive) return;
    var wrap = $("scratchLayers");
    if (!wrap) return;
    wrap.innerHTML = "";
    var current = scratchLayers &&
      scratchLayers.slideIndex === PS.state.slideIndex &&
      PS.state.deck && scratchLayers.html === PS.state.deck.html
      ? scratchLayers.layers : null;
    if (!current) {
      var loading = document.createElement("p");
      loading.className = "modal-hint";
      loading.textContent = "טוען שכבות…";
      wrap.appendChild(loading);
      requestScratchLayers();
      return;
    }
    if (!current.length) {
      var empty = document.createElement("p");
      empty.className = "modal-hint";
      empty.textContent = "אין שכבות בשקף הזה.";
      wrap.appendChild(empty);
      return;
    }
    var selectedIndex = -1;
    current.forEach(function (layer, i) {
      if (sameAddress(layer.address, scratchAiSelection))
        selectedIndex = i;
    });
    function edgeMarker(text, cls) {
      var edge = document.createElement("div");
      edge.className = "layer-edge " + cls;
      edge.textContent = text;
      return edge;
    }
    wrap.appendChild(edgeMarker("▲ קדמת השקף, מעל הכול", "layer-edge-front"));
    var rows = [];
    current.forEach(function (layer, index) {
      var isSelected = index === selectedIndex;
      var row = document.createElement("div");
      row.className = "layer-row" + (isSelected ? " layer-selected" : "");
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.tabIndex = 0;
      row.title = layerRowName(layer) +
        " — לחיצה לבחירה, גרירה לשינוי סדר";
      row.style.paddingInlineStart =
        (6 + Math.min(4, layer.depth || 0) * 12) + "px";
      var handle = document.createElement("span");
      handle.className = "layer-handle";
      handle.textContent = "⠿";
      handle.title = "גררו לשינוי סדר השכבה";
      var icon = document.createElement("span");
      icon.className = "layer-icon";
      icon.textContent = layerKindIcon(layer.kind);
      icon.title = layer.kind || "";
      var main = document.createElement("span");
      main.className = "layer-main";
      var name = document.createElement("span");
      name.className = "layer-name";
      name.textContent = layerRowName(layer);
      var meta = document.createElement("span");
      meta.className = "layer-meta";
      meta.textContent = (layer.kind || "") +
        (layer.width ? " · " + layer.width + "×" + layer.height : "");
      main.appendChild(name);
      main.appendChild(meta);
      row.appendChild(handle);
      row.appendChild(icon);
      row.appendChild(main);
      if (index === 0 || index === current.length - 1 || isSelected) {
        var badge = document.createElement("span");
        badge.className = "layer-badge" +
          (isSelected ? " layer-badge-selected" : "");
        badge.textContent = isSelected ? "✓ נבחר"
          : index === 0 ? "הכי קדימה" : "הכי אחורה";
        row.appendChild(badge);
      }
      function selectRow() {
        rows.forEach(function (r) {
          r.classList.remove("layer-selected");
          r.setAttribute("aria-selected", "false");
        });
        row.classList.add("layer-selected");
        row.setAttribute("aria-selected", "true");
        postToStage({ type: "ps-select-layer", address: layer.address });
      }
      row.addEventListener("click", function () {
        if (Date.now() - layerDragEndedAt < 250) return;
        selectRow();
      });
      row.addEventListener("mouseenter", function () {
        postToStage({ type: "ps-highlight-layer",
          address: layer.address });
      });
      row.addEventListener("mouseleave", function () {
        postToStage({ type: "ps-highlight-layer", address: null });
      });
      row.addEventListener("keydown", function (e) {
        if (e.altKey && e.key === "ArrowUp") {
          e.preventDefault();
          requestLayerReorder(current, index, index - 1, "front");
        } else if (e.altKey && e.key === "ArrowDown") {
          e.preventDefault();
          requestLayerReorder(current, index, index + 1, "behind");
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectRow();
        }
      });
      /* Drag the row to a new place in the stack. Pointer-based
         (HTML5 drag is unreliable in RTL lists and on touch):
         the row follows the pointer, a line marks the exact
         insertion point, and release reorders there. A plain
         click still just selects; touch drags by the handle so
         the list itself stays scrollable. */
      row.addEventListener("pointerdown", function (e) {
        if (e.button != null && e.button !== 0) return;
        var onHandle = e.target === handle;
        if (e.pointerType === "touch" && !onHandle) return;
        var startY = e.clientY, dragging = false, insertAt = index;
        var lastY = e.clientY, scrollTimer = null;
        try { row.setPointerCapture(e.pointerId); } catch (err) {}
        function clearDropMarks() {
          rows.forEach(function (r) {
            r.classList.remove("layer-drop-before", "layer-drop-after");
          });
        }
        function updateDrop(clientY) {
          /* The dragged row itself is excluded from the scan: it
             follows the pointer via transform, so its own
             midpoint sits under the pointer and used to stop the
             scan at the row's old place, making it impossible to
             drag further back (or forward, depending where the
             row was grabbed). The other rows are static, so
             their midpoints give the exact insertion point, all
             the way to either end of the stack. */
          insertAt = rows.length;
          for (var i = 0; i < rows.length; i++) {
            if (i === index) continue;
            var r = rows[i].getBoundingClientRect();
            if (clientY < r.top + r.height / 2) { insertAt = i; break; }
          }
          clearDropMarks();
          if (insertAt < rows.length)
            rows[insertAt].classList.add("layer-drop-before");
          else if (rows.length)
            rows[rows.length - 1].classList.add("layer-drop-after");
        }
        function stopAutoScroll() {
          if (scrollTimer) { clearInterval(scrollTimer); scrollTimer = null; }
        }
        function onMove(ev) {
          var dy = ev.clientY - startY;
          if (!dragging && Math.abs(dy) < 5) return;
          if (!dragging) {
            dragging = true;
            layerDragActive = true;
            row.classList.add("layer-dragging");
            selectRow();
          }
          ev.preventDefault();
          lastY = ev.clientY;
          row.style.transform = "translateY(" + dy + "px)";
          updateDrop(lastY);
          /* Holding the pointer at either edge of the list keeps
             scrolling it (a timer, not only pointermove events),
             so the first and last rows are reachable even when
             the stack is taller than the panel. */
          var wrapRect = wrap.getBoundingClientRect();
          var edge = lastY < wrapRect.top + 28 ? -1
            : lastY > wrapRect.bottom - 28 ? 1 : 0;
          if (!edge) stopAutoScroll();
          else if (!scrollTimer) {
            scrollTimer = setInterval(function () {
              var before = wrap.scrollTop;
              wrap.scrollTop += edge * 10;
              if (wrap.scrollTop === before) { stopAutoScroll(); return; }
              updateDrop(lastY);
            }, 50);
          }
        }
        function onUp() {
          stopAutoScroll();
          row.removeEventListener("pointermove", onMove);
          row.removeEventListener("pointerup", onUp);
          row.removeEventListener("pointercancel", onUp);
          row.style.transform = "";
          row.classList.remove("layer-dragging");
          clearDropMarks();
          if (!dragging) return;
          dragging = false;
          layerDragActive = false;
          layerDragEndedAt = Date.now();
          if (insertAt === index || insertAt === index + 1) {
            renderScratchLayers();
            return;
          }
          if (insertAt < index)
            requestLayerReorder(current, index, insertAt, "front");
          else
            requestLayerReorder(current, index, insertAt - 1, "behind");
        }
        row.addEventListener("pointermove", onMove);
        row.addEventListener("pointerup", onUp);
        row.addEventListener("pointercancel", onUp);
      });
      rows.push(row);
      wrap.appendChild(row);
    });
    wrap.appendChild(edgeMarker("▼ רקע השקף, מאחורי הכול", "layer-edge-back"));
    /* Arrange buttons for the selected layer, like Photoshop's
       Bring to Front / Send to Back: no dragging required. */
    var actions = document.createElement("div");
    actions.className = "layer-actions";
    [
      { label: "⤒ לקדמה", title: "הבא את השכבה הנבחרת לקדמת השקף",
        disabled: selectedIndex <= 0,
        run: function () {
          requestLayerReorder(current, selectedIndex, 0, "front"); } },
      { label: "▲ שכבה קדימה", title: "הזז את השכבה הנבחרת מקום אחד קדימה",
        disabled: selectedIndex <= 0,
        run: function () {
          requestLayerReorder(current, selectedIndex,
            selectedIndex - 1, "front"); } },
      { label: "▼ שכבה אחורה", title: "הזז את השכבה הנבחרת מקום אחד אחורה",
        disabled: selectedIndex < 0 ||
          selectedIndex >= current.length - 1,
        run: function () {
          requestLayerReorder(current, selectedIndex,
            selectedIndex + 1, "behind"); } },
      { label: "⤓ לאחורה", title: "שלח את השכבה הנבחרת לרקע השקף",
        disabled: selectedIndex < 0 ||
          selectedIndex >= current.length - 1,
        run: function () {
          requestLayerReorder(current, selectedIndex,
            current.length - 1, "behind"); } }
    ].forEach(function (spec) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "layer-action-btn";
      btn.textContent = spec.label;
      btn.title = spec.title;
      btn.disabled = spec.disabled;
      btn.addEventListener("click", spec.run);
      actions.appendChild(btn);
    });
    wrap.appendChild(actions);
    if (selectedIndex < 0) {
      var hint = document.createElement("p");
      hint.className = "modal-hint layer-actions-hint";
      hint.textContent = "בחרו שכבה כדי לסדר אותה, או גררו שורה למקום חדש.";
      wrap.appendChild(hint);
    }
  }
  /* AI edit state lives outside the properties panel: renderProps
     rebuilds that panel on every slide change, so a status kept
     only in the DOM vanished when the user moved to another
     slide mid-edit and never came back. The job (instruction,
     origin slide, status, elapsed clock, cancel flag) survives
     renderAll; syncAiEditBox repaints whatever panel exists now.
     The draft request is kept too, so navigating away and back
     does not wipe what was typed. */
  var aiEditJob = null;
  var aiEditDraft = "", aiEditDraftDeckId = null;
  function aiEditJobForCurrentDeck() {
    return aiEditJob && PS.state.deck &&
      aiEditJob.deckId === PS.state.deck.id ? aiEditJob : null;
  }
  function syncAiEditBox() {
    var btn = $("aiEditBtn"), cancel = $("aiEditCancel"),
      status = $("aiEditStatus"), text = $("aiEditRequest");
    if (!btn && !text && !status) return;
    var job = aiEditJobForCurrentDeck();
    if (text) {
      var draft = aiEditDraftDeckId === (PS.state.deck && PS.state.deck.id)
        ? aiEditDraft : "";
      if (document.activeElement !== text && text.value !== draft)
        text.value = draft;
      text.disabled = !!(job && job.running);
    }
    if (btn) btn.disabled = !!(job && job.running);
    if (cancel)
      cancel.classList.toggle("hidden", !(job && job.running && !job.cancelled));
    if (status) {
      if (job && job.status) {
        status.classList.remove("hidden");
        var secs = Math.round((Date.now() - job.started) / 1000);
        status.textContent = job.status +
          (job.running && !job.cancelled ? " (" + secs + " שניות)" : "");
      } else {
        status.classList.add("hidden");
        status.textContent = "";
      }
    }
  }
  function setAiEditStatus(job, text) {
    job.status = text;
    if (aiEditJob === job) syncAiEditBox();
  }
  var pendingStageFrame = null;
  /* Undo/redo replaces the deck: force the stage iframe to reload
     from the restored HTML even when the string compares equal
     to what the stage last showed (e.g. a drag the model could
     not persist), otherwise the moved element stays on screen
     and undo looks like it did nothing. */
  PS.invalidateScratchStage = function () { stageFrameHtml = null; };
  /* Identity, not a hash: hashing MBs of deck HTML on every save
     was main-thread work right when the next arrow press lands.
     The html string is immutable, so === is an exact change test
     for every path that replaces it. */
  var thumbHtmlRef = null;
  var thumbRefreshTimer = null, thumbRefreshSlides = {}, thumbRefreshHtml = null;
  var scratchNudging = false;
  var thumbAckTimers = {}, thumbAckSeq = 0;
  var thumbRebuildGen = 0, thumbRebuildHtml = null;
  var thumbLoadQueue = [], thumbLoadGen = 0, thumbLoading = false;
  function isHtml() {
    return PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck);
  }

  /* Seamless thumbnail refresh for in-place edits (arrow nudge,
     drag, text edit, undo): rebuilding the whole rail on every
     press made the side panel vanish and come back. Instead only
     the affected slide's preview is refreshed, debounced until
     the movement stops, double-buffered: the new iframe loads
     hidden on top of the old one and swaps in only once painted,
     so nothing flickers and the panel is never re-rendered. */

  /* Thumbnail iframes load one at a time, current slide first,
     after the stage has had its turn. Creating fifteen preview
     iframes in the same frame as the stage starved the stage
     itself, which could sit dark and empty. */
  /* One place owns thumbnail geometry: the 1280x720 preview is
     anchored at the frame's physical top-left and scaled by the
     frame's real size (both axes). Inline, not only CSS, so an
     RTL rail or a stale stylesheet can never leave it offset,
     and re-applied after load and on every render/resize, so a
     frame measured before layout cannot keep a wrong scale. */
  function scaleThumbFrame(frameEl, node) {
    if (!frameEl || !node) return;
    var w = frameEl.clientWidth, h = frameEl.clientHeight;
    if (!w) return;
    var scale = Math.min(w / PS.W, (h || w * PS.H / PS.W) / PS.H);
    node.style.position = "absolute";
    node.style.left = "0";
    node.style.top = "0";
    node.style.transformOrigin = "top left";
    node.style.transform = "scale(" + scale + ")";
  }
  function scheduleThumbLoads() {
    if (thumbLoading || !thumbLoadQueue.length) return;
    thumbLoading = true;
    var gen = thumbLoadGen;
    var run = function () {
      /* A rebuild (add/duplicate/delete) replaced the queue
         while previews were still loading: scheduleThumbLoads
         saw thumbLoading and returned, and this stale run then
         stopped without restarting, so the new rail's previews
         never loaded and the side kept showing the old order. */
      if (gen !== thumbLoadGen) {
        thumbLoading = false; scheduleThumbLoads(); return;
      }
      var item = thumbLoadQueue.shift();
      if (!item) { thumbLoading = false; return; }
      if (!item.node.parentNode) { run(); return; }
      var done = false;
      var next = function () {
        if (done) return;
        done = true;
        setTimeout(run, 40);
      };
      var htmlAtLoad = PS.state.deck && PS.state.deck.html;
      item.node.onload = function () {
        scaleThumbFrame(item.frame, item.node);
        /* deck changed while this preview loaded: it is already
           stale, refresh it from the current HTML */
        if (PS.state.deck && PS.state.deck.html !== htmlAtLoad)
          scheduleThumbRefresh([item.index]);
        next();
      };
      setTimeout(next, 3000);
      /* generate at load time, not queue time: a queued preview
         used to load the HTML captured when it was queued, so
         an edit landing before its turn left a stale thumbnail
         that nothing ever refreshed */
      item.node.srcdoc = isHtml()
        ? PS.scratchDisplayHtml(PS.state.deck, item.index, { thumb: true })
        : item.html;
    };
    if (window.requestIdleCallback)
      requestIdleCallback(run, { timeout: 700 });
    else setTimeout(run, 250);
  }
  function markThumbsCurrent() { thumbHtmlRef = PS.state.deck.html; }
  function refreshThumbSeamless(i, done) {
    var wrap = $("thumbs");
    var thumb = wrap && wrap.children[i];
    if (!thumb || !isHtml()) { if (done) done(false); return; }
    var frame = thumb.querySelector(".thumb-frame");
    var old = frame && frame.querySelector(".thumb-scratch-frame");
    if (!frame) { if (done) done(false); return; }
    var htmlAtStart = PS.state.deck.html;
    var node = document.createElement("iframe");
    node.className = "scratch-frame thumb-scratch-frame";
    if (PS.scratchDeckBackground)
      node.style.background = PS.scratchDeckBackground(PS.state.deck.html);
    node.setAttribute("sandbox", "allow-scripts");
    node.setAttribute("tabindex", "-1");
    node.setAttribute("aria-hidden", "true");
    node.srcdoc = PS.scratchDisplayHtml(PS.state.deck, i, { thumb: true });
    node.style.width = PS.W + "px";
    node.style.height = PS.H + "px";
    scaleThumbFrame(frame, node);
    if (!node.style.transform && old)
      node.style.transform = old.style.transform;
    if (old) node.style.visibility = "hidden";
    var swapped = false;
    var swap = function () {
      if (swapped) return;
      swapped = true;
      if (node.parentNode !== frame) { if (done) done(false); return; }
      requestAnimationFrame(function () {
        scaleThumbFrame(frame, node);
        node.style.visibility = "";
        if (old && old.parentNode === frame) frame.removeChild(old);
        if (PS.state.deck.html !== htmlAtStart)
          scheduleThumbRefresh([i]);
        if (done) done(true);
      });
    };
    node.onload = swap;
    frame.appendChild(node);
    /* a lost onload must not discard the fresh preview and keep
       the stale one forever (the rail was already marked
       current): swap anyway, like the stage does */
    setTimeout(swap, 6000);
  }
  /* Undo/redo: thumbnails must be rebuilt from the restored
     HTML, never reused from the pre-undo deck. Clearing the
     identity ref makes renderThumbs rebuild the whole rail;
     pending refreshes for the old HTML are dropped. */
  PS.invalidateScratchThumbs = function () {
    thumbHtmlRef = null;
    thumbRebuildHtml = null;
    thumbRebuildGen++;
    thumbRefreshSlides = {};
    thumbRefreshHtml = null;
    if (thumbRefreshTimer) {
      clearTimeout(thumbRefreshTimer); thumbRefreshTimer = null;
    }
    Object.keys(thumbAckTimers).forEach(function (k) {
      clearTimeout(thumbAckTimers[k].timer);
    });
    thumbAckTimers = {};
  };
  /* Full-preview refresh (text edit) runs immediately, double-
     buffered by refreshThumbSeamless so nothing flickers. It
     used to defer 2.5s + idle, which left the thumbnail visibly
     different from the slide after every edit. Only an active
     arrow hold postpones it, and then only until the hold ends. */
  function scheduleThumbRefresh(indexes) {
    if (!isHtml()) return;
    thumbRefreshHtml = PS.state.deck.html;
    (indexes || []).forEach(function (i) {
      if (typeof i === "number" && i >= 0) thumbRefreshSlides[i] = true;
    });
    if (thumbRefreshTimer) clearTimeout(thumbRefreshTimer);
    thumbRefreshTimer = setTimeout(function () {
      thumbRefreshTimer = null;
      if (scratchNudging) { scheduleThumbRefresh([]); return; }
      var slides = Object.keys(thumbRefreshSlides);
      thumbRefreshSlides = {};
      if (thumbRefreshHtml !== PS.state.deck.html) {
        /* deck changed again meanwhile: refresh for the new html */
        slides.forEach(function (i) { thumbRefreshSlides[i] = true; });
        scheduleThumbRefresh([]);
        return;
      }
      /* marked current only once every preview actually
         swapped: marking first meant a failed refresh left a
         stale thumbnail that no later render ever retried */
      var pending = slides.length, failed = [];
      if (!pending) { markThumbsCurrent(); return; }
      slides.forEach(function (i) {
        refreshThumbSeamless(+i, function (ok) {
          if (!ok) failed.push(+i);
          if (--pending > 0) return;
          if (thumbRefreshHtml !== PS.state.deck.html) return;
          if (failed.length) {
            failed.forEach(function (f) { thumbRefreshSlides[f] = true; });
            setTimeout(function () { scheduleThumbRefresh([]); }, 800);
          } else markThumbsCurrent();
        });
      });
    }, scratchNudging ? 300 : 0);
  }
  function cancelThumbRefresh() {
    if (thumbRefreshTimer) { clearTimeout(thumbRefreshTimer); thumbRefreshTimer = null; }
  }
  /* Nudge/drag save: move the one element inside the existing
     thumbnail iframe. No srcdoc reload, no rail rebuild, no
     panel render, nothing on the main thread but a postMessage. */
  function patchThumbTransform(d) {
    var wrap = $("thumbs");
    var thumb = wrap && wrap.children[d.slideIndex || 0];
    var frame = thumb && thumb.querySelector(".thumb-scratch-frame");
    if (!frame || !frame.contentWindow) {
      scheduleThumbRefresh([d.slideIndex || 0]);
      return;
    }
    /* The transform patch is only trusted once the thumbnail
       bridge acks that it found and moved the element. It used
       to fail silently (element not located) while the rail was
       already marked current, leaving thumbnail != slide.
       No ack, or a negative ack, falls back to a seamless full
       refresh of that one preview from the saved HTML. */
    var token = ++thumbAckSeq;
    var htmlAtSend = PS.state.deck.html;
    thumbAckTimers[token] = {
      slideIndex: d.slideIndex || 0, html: htmlAtSend,
      timer: setTimeout(function () {
        delete thumbAckTimers[token];
        if (PS.state.deck && PS.state.deck.html === htmlAtSend)
          scheduleThumbRefresh([d.slideIndex || 0]);
      }, 900)
    };
    frame.contentWindow.postMessage({
      type: "ps-thumb-transform", token: token,
      slideIndex: d.slideIndex || 0,
      path: d.path, tag: d.tag, occurrence: d.occurrence,
      transform: d.transform || "", width: d.width || "",
      height: d.height || "", freeze: d.freeze || []
    }, "*");
  }
  function onThumbAck(d) {
    var rec = thumbAckTimers[d.token];
    if (!rec) return;
    clearTimeout(rec.timer);
    delete thumbAckTimers[d.token];
    if (d.ok) {
      if (PS.state.deck && PS.state.deck.html === rec.html)
        markThumbsCurrent();
    } else if (PS.state.deck && PS.state.deck.html === rec.html) {
      scheduleThumbRefresh([rec.slideIndex]);
    }
  }

  /* ---------- rendering ---------- */
  PS.renderAll = function () {
    var deck = PS.state.deck;
    $("deckTitle").value = deck.title;
    if (PS.fillThemeSelects) PS.fillThemeSelects();
    $("themeSelect").value = deck.theme;
    $("transitionSelect").value = deck.transition || "fade";
    /* Stage first: on undo the restored slide must load and swap
       in as fast as possible; thumbnail reloads are deferred
       behind it instead of competing for the main thread. */
    PS.renderStage();
    PS.renderThumbs();
    PS.renderProps();
    var s = PS.currentSlide();
    $("notesInput").value = s ? s.notes || "" : "";
  };

  PS.renderThumbs = function () {
    var wrap = $("thumbs");
    if (isHtml()) {
      if (thumbHtmlRef === PS.state.deck.html &&
          wrap.children.length === PS.state.deck.slides.length) {
        /* same deck: only move the active ring and rescale previews,
           never reload the thumbnail iframes */
        Array.prototype.forEach.call(wrap.children, function (thumb, i) {
          thumb.classList.toggle("active", i === PS.state.slideIndex);
          scaleThumbFrame(thumb.querySelector(".thumb-frame"),
            thumb.querySelector(".thumb-scratch-frame"));
        });
        return;
      }
      if (wrap.children.length === PS.state.deck.slides.length &&
          wrap.children.length &&
          Array.prototype.every.call(wrap.children, function (thumb) {
            return thumb.querySelector(".thumb-scratch-frame");
          })) {
        /* Undo/redo / deck replace with the same slide count:
           refresh each preview double-buffered behind the old
           one instead of blanking the whole rail. Deferred and
           staggered (current slide first, then one per idle
           slice): reloading every thumbnail iframe at once --
           each a full copy of the deck -- starved the stage
           reload and made undo feel like long thinking before
           the swap. The stage swaps first; previews follow. */
        Array.prototype.forEach.call(wrap.children, function (thumb, i) {
          thumb.classList.toggle("active", i === PS.state.slideIndex);
        });
        /* a rebuild for this exact HTML is already in flight:
           do not restart it on every render, and do not mark
           the rail current until every preview has swapped */
        if (thumbRebuildHtml === PS.state.deck.html) return;
        thumbRebuildHtml = PS.state.deck.html;
        var gen = ++thumbRebuildGen;
        var order = [PS.state.slideIndex];
        for (var oi = 0; oi < wrap.children.length; oi++)
          if (oi !== PS.state.slideIndex) order.push(oi);
        var htmlAtRebuild = PS.state.deck.html;
        var pending = order.length, failed = [];
        order.forEach(function (i, k) {
          var run = function () {
            if (gen !== thumbRebuildGen ||
                !PS.state.deck || PS.state.deck.html !== htmlAtRebuild)
              return;
            refreshThumbSeamless(i, function (ok) {
              if (!ok) failed.push(i);
              if (--pending > 0) return;
              if (thumbRebuildHtml === htmlAtRebuild)
                thumbRebuildHtml = null;
              if (!PS.state.deck ||
                  PS.state.deck.html !== htmlAtRebuild) return;
              if (failed.length) scheduleThumbRefresh(failed);
              else markThumbsCurrent();
            });
          };
          if (window.requestIdleCallback)
            requestIdleCallback(run, { timeout: 400 + k * 250 });
          else setTimeout(run, 60 + k * 120);
        });
        return;
      }
      markThumbsCurrent();
    } else thumbHtmlRef = null;
    thumbLoadGen++;
    thumbLoadQueue = [];
    thumbLoading = false;
    wrap.innerHTML = "";
    PS.state.deck.slides.forEach(function (slide, i) {
      var thumb = document.createElement("div");
      thumb.className = "thumb" + (i === PS.state.slideIndex ? " active" : "");
      thumb.draggable = !(PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck));
      thumb.dataset.index = i;

      var frame = document.createElement("div");
      frame.className = "thumb-frame";
      var node;
      if (isHtml()) {
        /* real preview: the actual slide, scaled into the frame.
           Absolute left:0 is essential in the RTL rail, otherwise
           the 1280px iframe is pushed out of the frame (black). */
        node = document.createElement("iframe");
        node.className = "scratch-frame thumb-scratch-frame";
        if (PS.scratchDeckBackground)
          node.style.background =
            PS.scratchDeckBackground(PS.state.deck.html);
        node.setAttribute("sandbox", "allow-scripts");
        node.setAttribute("loading", "lazy");
        node.setAttribute("tabindex", "-1");
        node.setAttribute("aria-hidden", "true");
        node.setAttribute("title", slide.heading || ("שקופית " + (i + 1)));
        thumbLoadQueue.push({ node: node, frame: frame, index: i,
          html: PS.scratchDisplayHtml(PS.state.deck, i, { thumb: true }) });
        node.style.width = PS.W + "px";
        node.style.height = PS.H + "px";
        frame.appendChild(node);
      } else {
        node = PS.renderSlide(slide, PS.state.deck, {});
        frame.appendChild(node);
      }
      thumb.appendChild(frame);

      var num = document.createElement("div");
      num.className = "thumb-num";
      num.textContent = i + 1;
      thumb.appendChild(num);

      var actions = document.createElement("div");
      actions.className = "thumb-actions";
      actions.innerHTML = isHtml()
        ? '<button data-act="dup" title="שכפול שקופית">⧉</button>' +
          '<button data-act="del" title="מחיקת שקופית">✕</button>'
        : '<button data-act="up" title="הזזה למעלה">↑</button>' +
          '<button data-act="down" title="הזזה למטה">↓</button>' +
          '<button data-act="dup" title="שכפול שקף">⧉</button>' +
          '<button data-act="del" title="מחיקת שקף">✕</button>';
      thumb.appendChild(actions);

      thumb.addEventListener("click", function (e) {
        var act = e.target.dataset && e.target.dataset.act;
        if (act) { e.stopPropagation(); slideAction(act, i); return; }
        PS.state.slideIndex = i;
        PS.state.selectedId = null;
        PS.renderAll();
      });
      thumb.addEventListener("dragstart", function (e) {
        e.dataTransfer.setData("text/plain", String(i));
      });
      thumb.addEventListener("dragover", function (e) {
        e.preventDefault(); thumb.classList.add("drag-over");
      });
      thumb.addEventListener("dragleave", function () { thumb.classList.remove("drag-over"); });
      thumb.addEventListener("drop", function (e) {
        e.preventDefault(); thumb.classList.remove("drag-over");
        var from = parseInt(e.dataTransfer.getData("text/plain"), 10);
        if (isNaN(from) || from === i) return;
        PS.pushHistory();
        var moved = PS.state.deck.slides.splice(from, 1)[0];
        PS.state.deck.slides.splice(i, 0, moved);
        PS.state.slideIndex = i;
        PS.renderAll(); PS.autosave();
      });

      wrap.appendChild(thumb);
      scaleThumbFrame(frame, node);
      requestAnimationFrame(function () {
        scaleThumbFrame(frame, node);
      });
    });
    thumbLoadQueue.sort(function (a, b) {
      var cur = PS.state.slideIndex;
      return (a.index === cur ? 0 : 1) - (b.index === cur ? 0 : 1) ||
        a.index - b.index;
    });
    scheduleThumbLoads();
  };

  /* From-scratch deck: add/duplicate/delete operate on the
     deck HTML itself (a real section.slide), then the slide
     list is re-read from the HTML so stage, thumbnails,
     presenter and export all agree on the count. Undoable. */
  function syncScratchSlides(html, index) {
    var deck = PS.state.deck;
    deck.html = html;
    var infos = PS.scratchSlideInfo ? PS.scratchSlideInfo(html) : [];
    deck.slides = infos.map(function (info, k) {
      var old = deck.slides[k];
      var sl = old && old.id ? old : PS.newSlide("html");
      sl.notes = info.notes || "";
      sl.heading = info.heading || "";
      sl.elements = [];
      return sl;
    });
    if (!deck.slides.length) {
      var s0 = PS.newSlide("html"); s0.elements = [];
      deck.slides = [s0];
    }
    deck.requestedSlideCount = deck.slides.length;
    PS.state.slideIndex = Math.max(0,
      Math.min(deck.slides.length - 1, index));
    PS.state.selectedId = null;
    scratchSelected = false;
    scratchAiSelection = null;
    if (PS.invalidateScratchThumbs) PS.invalidateScratchThumbs();
    PS.renderAll(); PS.autosave();
    scrollActiveThumb();
  }
  /* The rail must show where the stage stands: after adding a
     slide the active ring moved but could sit off-screen in a
     long rail, so the side looked unchanged while the stage
     was already on the new slide. */
  function scrollActiveThumb() {
    var wrap = $("thumbs");
    var thumb = wrap && wrap.children[PS.state.slideIndex];
    if (thumb && thumb.scrollIntoView)
      thumb.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function scratchSlideAction(act, i) {
    var deck = PS.state.deck;
    if (act === "del" && deck.slides.length <= 1) {
      PS.toast("חייב להישאר לפחות שקף אחד"); return;
    }
    var html = act === "dup" && PS.duplicateScratchSlide
      ? PS.duplicateScratchSlide(deck.html, i)
      : act === "del" && PS.deleteScratchSlide
        ? PS.deleteScratchSlide(deck.html, i) : null;
    if (!html || html === deck.html) {
      PS.toast("לא הצלחתי לשנות את השקופיות במצגת"); return;
    }
    PS.pushHistory();
    syncScratchSlides(html,
      act === "dup" ? i + 1 : Math.min(i, deck.slides.length - 2));
    PS.toast(act === "dup"
      ? "השקופית שוכפלה. Ctrl+Z לביטול"
      : "השקופית נמחקה. Ctrl+Z לביטול");
  }
  function slideAction(act, i) {
    if (isHtml()) { scratchSlideAction(act, i); return; }
    var slides = PS.state.deck.slides;
    if (act === "del" && slides.length <= 1) { PS.toast("חייב להישאר לפחות שקף אחד"); return; }
    PS.pushHistory();
    if (act === "dup") {
      var copy = PS.clone(slides[i]);
      copy.id = PS.uid("slide");
      copy.elements.forEach(function (el) { el.id = PS.uid("el"); });
      slides.splice(i + 1, 0, copy);
      PS.state.slideIndex = i + 1;
    } else if (act === "del") {
      slides.splice(i, 1);
      PS.state.slideIndex = Math.min(PS.state.slideIndex, slides.length - 1);
    } else if (act === "up" && i > 0) {
      var a = slides[i - 1]; slides[i - 1] = slides[i]; slides[i] = a;
      PS.state.slideIndex = i - 1;
    } else if (act === "down" && i < slides.length - 1) {
      var b = slides[i + 1]; slides[i + 1] = slides[i]; slides[i] = b;
      PS.state.slideIndex = i + 1;
    }
    PS.state.selectedId = null;
    PS.renderAll(); PS.autosave();
  }

  PS.addSlide = function () {
    if (isHtml()) {
      var deck = PS.state.deck;
      var html = PS.addScratchSlide
        ? PS.addScratchSlide(deck.html, PS.state.slideIndex) : null;
      if (!html || html === deck.html) {
        PS.toast("לא הצלחתי להוסיף שקופית למצגת"); return;
      }
      PS.pushHistory();
      syncScratchSlides(html, PS.state.slideIndex + 1);
      PS.toast("נוספה שקופית חדשה אחרי הנוכחית. Ctrl+Z לביטול");
      return;
    }
    PS.pushHistory();
    var th = PS.THEMES[PS.state.deck.theme];
    var s = PS.newSlide("blank");
    s.elements.push(PS.newElement("text", {
      text: "כותרת חדשה", x: 190, y: 120, w: 900, h: 110, fontSize: 54, fontWeight: 800,
      color: th.ink, align: "right", fontFamily: th.displayFont, z: 2
    }));
    s.elements.push(PS.newElement("text", {
      text: "•  נקודה ראשונה\n•  נקודה שנייה", x: 290, y: 280, w: 800, h: 220,
      fontSize: 32, fontWeight: 500, color: th.ink, align: "right",
      fontFamily: th.bodyFont, lineHeight: 1.9, z: 3
    }));
    s.elements.push(PS.newElement("shape", {
      shape: "rect", x: 1106, y: 248, w: 84, h: 6, fill: th.accent, radius: 3, z: 1
    }));
    PS.state.deck.slides.splice(PS.state.slideIndex + 1, 0, s);
    PS.state.slideIndex++;
    PS.state.selectedId = null;
    PS.renderAll(); PS.autosave();
  };

  PS.renderStage = function (animate) {
    var wrap = $("stageWrap"), scaler = $("stageScaler"), stage = $("stage");
    var availW = wrap.clientWidth - 8, availH = wrap.clientHeight - 8;
    if (availW < 50 || availH < 50) return;
    stageScale = Math.min(availW / PS.W, availH / PS.H);
    scaler.style.width = PS.W * stageScale + "px";
    scaler.style.height = PS.H * stageScale + "px";

    var slide = PS.currentSlide();
    if (isHtml()) {
      var frameMode = stagePreview ? "presenter" : "editable";
      /* The iframe is 1280x720 and scaled to the frame, anchored
         absolute left:0/top:0 (see .scratch-frame): in this RTL
         layout a static 1280px iframe inside the smaller stage is
         pushed left out of view, which was the black canvas. */
      if (!stageFrame || stageFrameHtml !== PS.state.deck.html ||
          stageFrameMode !== frameMode ||
          stageFrame.parentNode !== stage) {
        /* Double-buffered reload (undo/redo, AI edit): the new
           iframe loads hidden BEHIND the current view and swaps
           in only once loaded and painted, so there is never a
           blank/white stage in between. The old frame stays
           visible and untouched until the swap. */
        var oldFrame = (stageFrame && stageFrame.parentNode === stage)
          ? stageFrame : null;
        if (pendingStageFrame && pendingStageFrame !== oldFrame &&
            pendingStageFrame.parentNode === stage)
          stage.removeChild(pendingStageFrame);
        var newFrame = document.createElement("iframe");
        newFrame.className = "scratch-frame";
        if (PS.scratchDeckBackground)
          newFrame.style.background =
            PS.scratchDeckBackground(PS.state.deck.html);
        newFrame.setAttribute("sandbox", "allow-scripts");
        newFrame.setAttribute("title", PS.state.deck.title || "מצגת מאפס");
        newFrame.srcdoc = PS.scratchDisplayHtml(
          PS.state.deck, PS.state.slideIndex,
          frameMode === "presenter"
            ? { presenter: true, startStep: 0 }
            : { editable: true });
        newFrame.style.width = PS.W + "px";
        newFrame.style.height = PS.H + "px";
        newFrame.style.transform = "scale(" + stageScale + ")";
        if (oldFrame) newFrame.style.visibility = "hidden";
        stage.appendChild(newFrame);
        stageFrame = newFrame;
        pendingStageFrame = oldFrame ? newFrame : null;
        stageFrameHtml = PS.state.deck.html;
        stageFrameMode = frameMode;
        stageFrameIndex = PS.state.slideIndex;
        /* No ps-goto on load: the srcdoc already starts at the
           editor's slide (__PS_START__), exactly like a thumbnail
           loads at its slide. Re-sending goto re-ran the deck's
           slide transition on the stage alone, and the geometry
           enforcement then pinned the slide mid-transition,
           which is how the stage diverged from the thumbnail. */
        (function (frame, old, idx) {
          var swapped = false;
          function swap() {
            if (swapped) return;
            swapped = true;
            if (pendingStageFrame === frame) pendingStageFrame = null;
            if (frame.parentNode !== stage) return;
            frame.style.visibility = "";
            if (old && old.parentNode === stage) stage.removeChild(old);
          }
          frame.onload = function () {
            /* one frame: the restored slide has painted behind
               the old view before it becomes visible */
            requestAnimationFrame(swap);
          };
          /* never leave the new deck hidden if onload is lost */
          setTimeout(swap, 1200);
        })(newFrame, oldFrame, PS.state.slideIndex);
        if (oldFrame)
          oldFrame.style.transform = "scale(" + stageScale + ")";
      } else if (stageFrame.contentWindow &&
          PS.state.slideIndex !== stageFrameIndex) {
        /* goto only on a real slide change: re-sending it on
           every render reset reveal steps and animations, which
           is exactly the editor/presenter mismatch */
        stageFrameIndex = PS.state.slideIndex;
        stageFrame.contentWindow.postMessage(
          { type: "ps-goto", index: PS.state.slideIndex }, "*");
      }
      stageFrame.style.transform = "scale(" + stageScale + ")";
      stage.style.width = PS.W * stageScale + "px";
      stage.style.height = PS.H * stageScale + "px";
      $("selectionLayer").innerHTML = "";
      return;
    }
    stageFrame = null; stageFrameHtml = null;
    stage.innerHTML = "";
    var node = PS.renderSlide(slide, PS.state.deck, {
      animate: !!animate,
      index: PS.state.slideIndex,
      total: PS.state.deck.slides.length,
      revealStep: typeof PS.state.previewStep === "number"
        ? PS.state.previewStep : undefined
    });
    node.style.transform = "scale(" + stageScale + ")";
    node.style.transformOrigin = "top left";
    stage.appendChild(node);
    stage.style.width = PS.W * stageScale + "px";
    stage.style.height = PS.H * stageScale + "px";
    drawSelection();
  };

  function drawSelection() {
    var layer = $("selectionLayer");
    layer.innerHTML = "";
    var el = PS.selectedElement();
    if (!el) return;
    var box = document.createElement("div");
    box.className = "sel-box";
    box.style.left = el.x * stageScale + "px";
    box.style.top = el.y * stageScale + "px";
    box.style.width = el.w * stageScale + "px";
    box.style.height = el.h * stageScale + "px";
    box.style.transform = "rotate(" + (el.rotation || 0) + "deg)";
    layer.appendChild(box);

    var dirs = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
    var cursors = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
                    n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
    dirs.forEach(function (dir) {
      var h = document.createElement("div");
      h.className = "sel-handle";
      h.dataset.dir = dir;
      var hx = dir.indexOf("w") >= 0 ? 0 : dir.indexOf("e") >= 0 ? 1 : 0.5;
      var hy = dir.indexOf("n") >= 0 ? 0 : dir.indexOf("s") >= 0 ? 1 : 0.5;
      h.style.left = ((el.x + el.w * hx) * stageScale - 5.5) + "px";
      h.style.top = ((el.y + el.h * hy) * stageScale - 5.5) + "px";
      h.style.cursor = cursors[dir];
      layer.appendChild(h);
    });
  }
  PS.drawSelection = drawSelection;

  /* ---------- pointer interaction ---------- */
  var drag = null;

  function elFromEvent(e) {
    var slide = PS.currentSlide();
    /* Label chips render inside the image canvas; they are still
       their own editable elements. */
    var chip = e.target.closest ? e.target.closest(".visual-label-chip") : null;
    if (chip && chip.dataset.labelId) {
      for (var j = 0; j < slide.elements.length; j++)
        if (slide.elements[j].id === chip.dataset.labelId) return slide.elements[j];
    }
    var node = e.target.closest ? e.target.closest(".el") : null;
    if (!node) return null;
    for (var i = 0; i < slide.elements.length; i++)
      if (slide.elements[i].id === node.dataset.id) return slide.elements[i];
    return null;
  }

  function onPointerDown(e) {
    if (e.target.closest && e.target.closest("[contenteditable='true']")) return;
    var handle = e.target.classList && e.target.classList.contains("sel-handle") ? e.target : null;
    var el = handle ? PS.selectedElement() : elFromEvent(e);

    if (!el) {
      if (PS.state.selectedId) { PS.state.selectedId = null; drawSelection(); PS.renderProps(); }
      return;
    }
    if (PS.state.selectedId !== el.id) {
      PS.state.selectedId = el.id;
      drawSelection(); PS.renderProps();
    }
    drag = {
      mode: handle ? "resize" : "move",
      dir: handle ? handle.dataset.dir : null,
      el: el,
      startX: e.clientX, startY: e.clientY,
      orig: { x: el.x, y: el.y, w: el.w, h: el.h,
              relX: el.visualRelX, relY: el.visualRelY },
      moved: false
    };
    e.preventDefault();
  }

  function snap(el) {
    var guideV = $("snapV"), guideH = $("snapH");
    guideV.classList.add("hidden"); guideH.classList.add("hidden");
    var threshold = 9;
    var vTargets = [90, 640, 1190];
    var hTargets = [70, 360, 650];
    var cx = el.x + el.w / 2, cy = el.y + el.h / 2;
    vTargets.forEach(function (t) {
      if (Math.abs(cx - t) < threshold) {
        el.x += t - cx;
        guideV.style.left = t * stageScale + "px";
        guideV.classList.remove("hidden");
      } else if (Math.abs(el.x - t) < threshold) {
        el.x = t;
        guideV.style.left = t * stageScale + "px";
        guideV.classList.remove("hidden");
      }
    });
    hTargets.forEach(function (t) {
      if (Math.abs(cy - t) < threshold) {
        el.y += t - cy;
        guideH.style.top = t * stageScale + "px";
        guideH.classList.remove("hidden");
      } else if (Math.abs(el.y - t) < threshold) {
        el.y = t;
        guideH.style.top = t * stageScale + "px";
        guideH.classList.remove("hidden");
      }
    });
  }

  function onPointerMove(e) {
    if (!drag) return;
    var dx = (e.clientX - drag.startX) / stageScale;
    var dy = (e.clientY - drag.startY) / stageScale;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 1.5) {
      drag.moved = true;
      PS.pushHistory();
    }
    if (!drag.moved) return;
    var el = drag.el, o = drag.orig;
    if (drag.mode === "move" && el.role === "visualLabel" &&
        PS.slideVisualElement) {
      /* Drag in image coordinates: the chip stays anchored to the
         picture, clamped inside its margins. */
      var frame = PS.slideVisualElement(PS.currentSlide());
      if (frame) {
        var halfW = (el.w / 2 + 10) / frame.w, halfH = (el.h / 2 + 8) / frame.h;
        el.visualRelX = Math.max(halfW, Math.min(1 - halfW, o.relX + dx / frame.w));
        el.visualRelY = Math.max(halfH, Math.min(1 - halfH, o.relY + dy / frame.h));
        el.x = Math.round(frame.x + el.visualRelX * frame.w - el.w / 2);
        el.y = Math.round(frame.y + el.visualRelY * frame.h - el.h / 2);
      }
    } else if (drag.mode === "move") {
      el.x = Math.round(o.x + dx);
      el.y = Math.round(o.y + dy);
      snap(el);
    } else {
      var d = drag.dir;
      if (d.indexOf("e") >= 0) el.w = Math.max(24, Math.round(o.w + dx));
      if (d.indexOf("s") >= 0) el.h = Math.max(18, Math.round(o.h + dy));
      if (d.indexOf("w") >= 0) {
        var nw = Math.max(24, Math.round(o.w - dx));
        el.x = o.x + (o.w - nw); el.w = nw;
      }
      if (d.indexOf("n") >= 0) {
        var nh = Math.max(18, Math.round(o.h - dy));
        el.y = o.y + (o.h - nh); el.h = nh;
      }
    }
    PS.renderStage();
    syncPropNumbers(el);
  }

  function onPointerUp() {
    if (!drag) return;
    $("snapV").classList.add("hidden");
    $("snapH").classList.add("hidden");
    if (drag.moved) { PS.renderThumbs(); PS.autosave(); }
    drag = null;
  }

  function onDblClick(e) {
    var el = elFromEvent(e);
    if (!el || el.type !== "text") return;
    var chip = e.target.closest ? e.target.closest(".visual-label-chip") : null;
    var node = e.target.closest(".el");
    var inner = chip || node.querySelector(".el-inner");
    PS.pushHistory();
    inner.contentEditable = "true";
    inner.focus();
    document.execCommand("selectAll", false, null);
    function commit() {
      inner.contentEditable = "false";
      el.text = inner.innerText.replace(/\n{3,}/g, "\n\n").trim();
      if (el.role === "visualLabel" && PS.syncVisualLabel)
        PS.syncVisualLabel(PS.currentSlide(), el);
      inner.removeEventListener("blur", commit);
      PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
    }
    inner.addEventListener("blur", commit);
    inner.addEventListener("keydown", function (ev) {
      ev.stopPropagation();
      if (ev.key === "Escape") inner.blur();
    });
  }

  /* ---------- properties panel ---------- */
  function row(label, controlHtml, valHtml) {
    return '<div class="prop-row"><label>' + label + "</label>" + controlHtml +
      (valHtml ? '<span class="prop-val">' + valHtml + "</span>" : "") + "</div>";
  }
  function colorValue(c, fallback) {
    if (!c) return fallback;
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    var m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return fallback;
    return "#" + [m[1], m[2], m[3]].map(function (n) {
      return parseInt(n, 10).toString(16).padStart(2, "0");
    }).join("");
  }

  PS.renderProps = function () {
    var body = $("propsBody");
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      body.innerHTML = '<div class="props-empty">' +
        "<b>עריכה</b><br>לחצו על כל אלמנט כדי לבחור, גררו להזזה, " +
        "ידיות לשינוי גודל, לחיצה על טקסט עורכת אותו במקום. " +
        "הכלים בצד מוסיפים טקסט, צורות ותמונות, כולל תמונת AI מ־Codex.<br><br>" +
        '<div class="layers-panel"><b>שכבות השקף</b>' +
        '<p class="modal-hint">השורה העליונה בקדמת השקף, התחתונה מאחור. ' +
        'לחיצה בוחרת שכבה על השקף, גרירת שורה למעלה או למטה משנה ' +
        'את סדר השכבות, והכפתורים מתחת לרשימה מביאים את השכבה ' +
        'הנבחרת לקדמה או שולחים אותה לאחורה. השכבה הנבחרת מסומנת ' +
        'כאן וממקדת את עריכת ה־AI.</p>' +
        '<div id="scratchLayers" class="layers-list"></div></div>' +
        '<div class="ai-edit-box"><b>עריכה עם AI</b>' +
        '<p class="modal-hint" id="aiEditScope"></p>' +
        '<textarea id="aiEditRequest" rows="3" dir="auto" ' +
        'placeholder="למשל: בשקף הזה הגדל את התרשים, החלף את הכותרת, והוסף דוגמה מהחיים"></textarea>' +
        '<button type="button" id="aiEditBtn" class="btn btn-primary">יישם שינוי עם AI</button> ' +
        '<button type="button" id="aiEditCancel" class="btn btn-ghost hidden">בטל עריכה</button>' +
        '<p class="modal-hint hidden" id="aiEditStatus" role="status" aria-live="polite"></p></div>' +
        '<button type="button" id="scratchCodeBtn" class="btn btn-ghost">עריכת קוד HTML</button>' +
        '<div id="scratchCodeWrap" class="hidden">' +
        '<textarea id="scratchCode" dir="ltr" rows="18" spellcheck="false"></textarea>' +
        '<button type="button" id="scratchCodeSave" class="btn btn-primary">שמור קוד</button>' +
        "</div></div>";
      var codeBtn = $("scratchCodeBtn"), codeWrap = $("scratchCodeWrap");
      if (codeBtn) codeBtn.addEventListener("click", function () {
        codeWrap.classList.toggle("hidden");
        $("scratchCode").value = PS.state.deck.html;
      });
      var saveBtn = $("scratchCodeSave");
      if (saveBtn) saveBtn.addEventListener("click", function () {
        var raw = $("scratchCode").value;
        var clean = PS.sanitizeScratchHtml
          ? PS.sanitizeScratchHtml(PS.extractHtmlDocument(raw) || raw).html : raw;
        if (!clean || PS.countScratchSlides(clean) < 1) {
          PS.toast("הקוד לא מכיל שקופיות section.slide תקינות, לא נשמר");
          return;
        }
        PS.pushHistory();
        var deck = PS.scratchDeckFromHtml(PS.finalizeScratchHtml(clean), {
          planner: PS.state.deck.planner,
          slideCount: PS.countScratchSlides(clean),
          themeKey: PS.state.deck.theme,
          reviewSummary: PS.state.deck.reviewSummary,
          visualSummary: PS.state.deck.visualSummary });
        deck.id = PS.state.deck.id;
        PS.state.deck = deck;
        PS.state.slideIndex = Math.min(PS.state.slideIndex, deck.slides.length - 1);
        PS.renderAll(); PS.autosave();
        PS.toast("הקוד נשמר: " + deck.slides.length + " שקופיות");
      });
      var aiBtn = $("aiEditBtn"), aiCancel = $("aiEditCancel"),
        aiText = $("aiEditRequest");
      updateAiEditScopeHint();
      renderScratchLayers();
      if (aiText) aiText.addEventListener("input", function () {
        aiEditDraft = aiText.value;
        aiEditDraftDeckId = PS.state.deck.id;
      });
      if (aiCancel) aiCancel.addEventListener("click", function () {
        var job = aiEditJobForCurrentDeck();
        if (!job || !job.running || job.cancelled) return;
        /* Final state immediately: the model request itself
           cannot be aborted mid-flight, but its result will be
           discarded, so from the user's side the edit is over
           NOW. The old code left running=true until the request
           settled, so the clock kept counting for minutes and
           it was unclear whether the cancel had worked. */
        job.cancelled = true;
        job.running = false;
        /* Abort the actual request, not just the UI: the fetch
           closes, the companion kills the Codex child, and the
           queue frees for the next job instead of a cancelled
           edit blocking illustrations for minutes. */
        if (job.controller) job.controller.abort();
        if (job.heartbeat) clearInterval(job.heartbeat);
        setAiEditStatus(job, "העריכה בוטלה. המצגת לא שונתה.");
        syncAiEditBox();
      });
      /* Restore a running (or just-finished) edit into the freshly
         rebuilt panel: instruction, disabled button, cancel and
         live status with its elapsed clock. */
      syncAiEditBox();
      if (aiBtn) aiBtn.addEventListener("click", function () {
        if (aiEditJob && aiEditJob.running) return;
        var instruction = aiText.value.trim();
        if (!instruction) { PS.toast("כתבו מה לשנות במצגת"); aiText.focus(); return; }
        /* Snapshot everything the edit targets NOW: origin slide
           and element selection must not drift if the user moves
           to another slide while the model works. */
        var job = {
          deckId: PS.state.deck.id,
          deckHtml: PS.state.deck.html,
          slideIndex: PS.state.slideIndex,
          instruction: instruction,
          status: "",
          started: Date.now(),
          cancelled: false,
          running: true,
          heartbeat: null,
          controller: (typeof AbortController !== "undefined")
            ? new AbortController() : null
        };
        aiEditJob = job;
        aiEditDraft = aiText.value;
        aiEditDraftDeckId = job.deckId;
        job.heartbeat = setInterval(syncAiEditBox, 1000);
        var providerEl = $("aiProvider");
        var provider = providerEl ? providerEl.value : "gemini";
        /* AI edit always tries local Codex first when it is
           available; the generator's stored planner preference
           must not route a small edit to a busy Gemini. */
        var planner = "codex";
        setAiEditStatus(job, "מתחיל עריכת AI בשקופית " +
          (job.slideIndex + 1) + "…");
        PS.aiEditScratchDeck({
          deck: PS.state.deck,
          instruction: instruction,
          slideIndex: job.slideIndex,
          elementAddress: scratchAiSelection
            ? JSON.parse(JSON.stringify(scratchAiSelection)) : null,
          planner: planner,
          provider: provider,
          apiKey: PS.aiLoadKey ? PS.aiLoadKey(provider) : "",
          model: PS.aiLoadModel ? PS.aiLoadModel(provider) : "",
          codexModel: PS.loadCodexSettings
            ? PS.loadCodexSettings().codexModel : "gpt-6.3-astra",
          visualMode: "free-ai",
          isCancelled: function () { return job.cancelled; },
          signal: job.controller ? job.controller.signal : null,
          onStatus: function (text) { setAiEditStatus(job, text); }
        }).then(function (edited) {
          if (job.cancelled)
            throw Object.assign(new Error("בוטל"), { cancelled: true });
          if (!PS.state.deck || PS.state.deck.id !== job.deckId ||
              PS.state.deck.html !== job.deckHtml)
            throw Object.assign(new Error(
              "המצגת השתנתה בזמן העריכה, אז התוצאה לא הוחלה כדי לא " +
              "לדרוס את השינויים החדשים. הריצו את העריכה שוב."),
              { conflict: true });
          PS.pushHistory();
          PS.state.deck = edited;
          /* Stay on the slide the user is looking at now; the edit
             itself was scoped to the origin slide at send time. */
          PS.state.slideIndex = Math.min(PS.state.slideIndex,
            edited.slides.length - 1);
          job.running = false;
          setAiEditStatus(job, "השינוי יושם בשקופית " +
            (job.slideIndex + 1) + " ונשמר.");
          PS.renderAll();
          return PS.flushAutosave().then(function () {
            PS.toast("השינוי יושם בשקופית " + (job.slideIndex + 1) +
              " ונשמר: " + edited.slides.length + " שקופיות");
          });
        }).catch(function (err) {
          job.running = false;
          setAiEditStatus(job, err && err.message
            ? err.message : "העריכה נכשלה, המצגת לא שונתה.");
          if (!(err && err.cancelled))
            PS.toast("עריכת ה־AI נכשלה, המצגת נשארה כמו שהייתה");
        }).then(function () {
          clearInterval(job.heartbeat);
          job.running = false;
          syncAiEditBox();
        });
      });
      return;
    }
    var el = PS.selectedElement();
    if (!el) {
      body.innerHTML = '<div class="props-empty">בחרו אובייקט על השקף כדי לערוך אותו — טקסט, צורה או תמונה.<br><br>' +
        "• גרירה — הזזה<br>• ידיות — שינוי גודל<br>• לחיצה כפולה — עריכת טקסט<br>• חצים — כוונון עדין</div>";
      return;
    }
    var th = PS.THEMES[PS.state.deck.theme];
    var html = "";

    if (el.type === "text") {
      html += '<div class="prop-group"><h4>טקסט</h4>' +
        '<textarea id="propText" rows="4" dir="auto"></textarea></div>';
      html += '<div class="prop-group"><h4>טיפוגרפיה</h4>' +
        row("גודל", '<input type="range" id="pFontSize" min="12" max="160" value="' + el.fontSize + '">', el.fontSize) +
        row("משקל", '<select id="pWeight">' +
          [300, 400, 500, 600, 700, 800, 900].map(function (w) {
            return '<option value="' + w + '"' + (w === el.fontWeight ? " selected" : "") + ">" + w + "</option>";
          }).join("") + "</select>") +
        row("צבע", '<input type="color" id="pColor" value="' + colorValue(el.color, th.ink) + '">') +
        row("יישור", '<div class="seg" id="pAlign">' +
          [["right", "ימין"], ["center", "מרכז"], ["left", "שמאל"]].map(function (a) {
            return '<button data-v="' + a[0] + '" class="' + (el.align === a[0] ? "on" : "") + '">' + a[1] + "</button>";
          }).join("") + "</div>") +
        row("גובה שורה", '<input type="range" id="pLineHeight" min="1" max="2.4" step="0.05" value="' + el.lineHeight + '">', el.lineHeight) +
        "</div>";
    }
    if (el.type === "shape") {
      html += '<div class="prop-group"><h4>צורה</h4>' +
        row("מילוי", '<input type="color" id="pFill" value="' + colorValue(el.fill, th.accent) + '">') +
        row("עיגול פינות", '<input type="range" id="pRadius" min="0" max="80" value="' + (el.radius || 0) + '">', el.radius || 0) +
        "</div>";
    }
    if (el.type === "image") {
      html += '<div class="prop-group"><h4>תמונה</h4>' +
        row("כתובת URL", '<input type="text" id="pSrc" placeholder="https://…">') +
        row("מילוי מסגרת", '<select id="pFit">' +
          [["cover", "מילוי וחיתוך"], ["contain", "הצגת כולה"]].map(function (a) {
            return '<option value="' + a[0] + '"' + ((el.fit || "cover") === a[0] ? " selected" : "") + ">" + a[1] + "</option>";
          }).join("") + "</select>") +
        row("עיגול פינות", '<input type="range" id="pRadius" min="0" max="80" value="' + (el.radius || 0) + '">', el.radius || 0) +
        row("צל", '<input type="checkbox" id="pShadow"' + (el.shadow ? " checked" : "") + ">") +
        (el.credit ? '<div class="prop-note">מקור: ' + PS._esc(el.credit) + "</div>" : "") +
        "</div>";
    }
    if (el.type === "icon") {
      html += '<div class="prop-group"><h4>אייקון / איור</h4>' +
        row("אייקון", '<select id="pIcon">' + PS.ICON_NAMES.map(function (n) {
          return '<option value="' + n + '"' + (el.icon === n ? " selected" : "") + ">" +
            PS.ICONS[n][0] + "</option>";
        }).join("") + "</select>") +
        row("צבע", '<input type="color" id="pColor" value="' + colorValue(el.color, th.accent) + '">') +
        "</div>";
    }
    if (el.type === "chart") {
      html += '<div class="prop-group"><h4>גרף</h4>' +
        row("סוג", '<select id="pChartType">' +
          [["bar", "עמודות"], ["line", "קו"], ["pie", "עוגה"]].map(function (a) {
            return '<option value="' + a[0] + '"' + (el.chartType === a[0] ? " selected" : "") + ">" + a[1] + "</option>";
          }).join("") + "</select>") +
        '<label class="prop-label">כותרת הגרף<input type="text" id="pChartTitle" dir="auto"></label>' +
        '<label class="prop-label">נתונים — שורה לכל ערך: תווית: מספר' +
        '<textarea id="pChartData" rows="6" dir="auto"></textarea></label>' +
        row("צבע טקסט", '<input type="color" id="pColor" value="' + colorValue(el.color, th.ink) + '">') +
        "</div>";
    }

    if (el.type === "visual" && el.plan) {
      var plan = el.plan;
      html += '<div class="prop-group"><h4>סיפור ויזואלי: ' +
        PS._esc((PS.VISUAL_PLAN_LABELS || {})[plan.type] || plan.type) + "</h4>" +
        '<div class="prop-note">בהצגה, כל לחיצה חושפת את השלב הבא. כאן אפשר לערוך כותרות וכיתובים, לשנות סדר, ולראות כל שלב. לחצו על תווית בתמונה כדי לערוך אותה ולכוון את נקודת ההצבעה שלה.</div>' +
        '<div class="prop-actions" id="pStepPreview">' +
        plan.steps.map(function (step, i) {
          return '<button data-step="' + i + '">שלב ' + (i + 1) + "</button>";
        }).join("") +
        '<button data-step="all">הכול</button></div>' +
        plan.steps.map(function (step, i) {
          return '<div class="visual-step-edit">' +
            '<label class="prop-label">שלב ' + (i + 1) + " — כותרת" +
            '<input type="text" class="pStepTitle" data-i="' + i + '" dir="auto"></label>' +
            '<label class="prop-label">כיתוב' +
            '<input type="text" class="pStepCaption" data-i="' + i + '" dir="auto"></label>' +
            '<div class="prop-actions">' +
            '<button class="pStepUp" data-i="' + i + '">⬆ קדם שלב</button>' +
            '<button class="pStepDown" data-i="' + i + '">⬇ אחר שלב</button>' +
            "</div></div>";
        }).join("") + "</div>";
    }
    if (el.role === "visualLabel") {
      html += '<div class="prop-group"><h4>תווית חלק</h4>' +
        '<div class="prop-note">התווית מעוגנת לתמונה וזזה איתה בכל שלב. גררו אותה לשוליים, וכוונו כאן את נקודת ההצבעה על החלק עצמו.</div>' +
        row("נקודת הצבעה X", '<input type="range" id="pAnchorX" min="2" max="98" value="' +
          Math.round((el.anchorX || 0.5) * 100) + '">', Math.round((el.anchorX || 0.5) * 100) + "%") +
        row("נקודת הצבעה Y", '<input type="range" id="pAnchorY" min="2" max="98" value="' +
          Math.round((el.anchorY || 0.5) * 100) + '">', Math.round((el.anchorY || 0.5) * 100) + "%") +
        "</div>";
    }

    html += '<div class="prop-group"><h4>מיקום וגודל</h4>' +
      row("X / Y", '<input type="number" id="pX" value="' + Math.round(el.x) + '"><input type="number" id="pY" value="' + Math.round(el.y) + '">') +
      row("רוחב / גובה", '<input type="number" id="pW" value="' + Math.round(el.w) + '"><input type="number" id="pH" value="' + Math.round(el.h) + '">') +
      row("סיבוב °", '<input type="range" id="pRotation" min="-180" max="180" value="' + (el.rotation || 0) + '">', (el.rotation || 0) + "°") +
      row("שקיפות", '<input type="range" id="pOpacity" min="0.05" max="1" step="0.05" value="' + el.opacity + '">', Math.round(el.opacity * 100) + "%") +
      "</div>";

    html += '<div class="prop-group"><h4>אנימציית כניסה</h4>' +
      row("סוג", '<select id="pAnim">' + PS.ANIMATIONS.map(function (a) {
        return '<option value="' + a.value + '"' + (el.anim.type === a.value ? " selected" : "") + ">" + a.label + "</option>";
      }).join("") + "</select>") +
      row("השהיה", '<input type="range" id="pAnimDelay" min="0" max="3000" step="50" value="' + el.anim.delay + '">', el.anim.delay + "ms") +
      row("משך", '<input type="range" id="pAnimDur" min="150" max="2500" step="50" value="' + el.anim.duration + '">', el.anim.duration + "ms") +
      "</div>";

    html += '<div class="prop-group"><h4>פעולות</h4><div class="prop-actions">' +
      '<button id="pDup">⧉ שכפול</button>' +
      '<button id="pDel" class="danger">✕ מחיקה</button>' +
      '<button id="pUp">⬆ שכבה קדימה</button>' +
      '<button id="pDown">⬇ שכבה אחורה</button>' +
      "</div></div>";

    body.innerHTML = html;
    bindProps(el);
  };

  function syncPropNumbers(el) {
    [["pX", el.x], ["pY", el.y], ["pW", el.w], ["pH", el.h]].forEach(function (pair) {
      var input = $(pair[0]);
      if (input && document.activeElement !== input) input.value = Math.round(pair[1]);
    });
  }

  function bindProps(el) {
    function live(id, fn, commitOnChange) {
      var input = $(id);
      if (!input) return;
      var pushed = false;
      input.addEventListener("input", function () {
        if (!pushed) { PS.pushHistory(); pushed = true; }
        fn(input);
        PS.renderStage();
        var val = input.parentElement.querySelector(".prop-val");
        if (val) val.textContent = input.dataset.suffix ? input.value + input.dataset.suffix : input.value;
        PS.autosave();
      });
      input.addEventListener("change", function () {
        pushed = false;
        if (commitOnChange) commitOnChange(input);
        PS.renderThumbs();
      });
    }
    var text = $("propText");
    if (text) {
      text.value = el.text;
      var pushedT = false;
      text.addEventListener("input", function () {
        if (!pushedT) { PS.pushHistory(); pushedT = true; }
        el.text = text.value;
        if (el.role === "visualLabel" && PS.syncVisualLabel)
          PS.syncVisualLabel(PS.currentSlide(), el);
        PS.renderStage(); PS.autosave();
      });
      text.addEventListener("change", function () { pushedT = false; PS.renderThumbs(); });
    }
    live("pFontSize", function (i) { el.fontSize = +i.value; });
    live("pWeight", function (i) { el.fontWeight = +i.value; });
    live("pColor", function (i) { el.color = i.value; });
    live("pFill", function (i) { el.fill = i.value; });
    live("pRadius", function (i) { el.radius = +i.value; });
    live("pLineHeight", function (i) { el.lineHeight = +i.value; });
    live("pRotation", function (i) { el.rotation = +i.value; i.dataset.suffix = "°"; });
    live("pOpacity", function (i) { el.opacity = +i.value; });
    live("pAnim", function (i) { el.anim.type = i.value; });
    live("pAnimDelay", function (i) { el.anim.delay = +i.value; i.dataset.suffix = "ms"; });
    live("pAnimDur", function (i) { el.anim.duration = +i.value; i.dataset.suffix = "ms"; });
    ["pX", "pY", "pW", "pH"].forEach(function (id) {
      live(id, function (i) {
        var key = { pX: "x", pY: "y", pW: "w", pH: "h" }[id];
        el[key] = Math.max(key === "w" || key === "h" ? 16 : -2000, +i.value || 0);
      });
    });
    live("pFit", function (i) { el.fit = i.value; });
    live("pIcon", function (i) { el.icon = i.value; });
    live("pChartType", function (i) { el.chartType = i.value; });
    var shadow = $("pShadow");
    if (shadow) shadow.addEventListener("change", function () {
      PS.pushHistory(); el.shadow = shadow.checked;
      PS.renderStage(); PS.renderThumbs(); PS.autosave();
    });
    var chartTitle = $("pChartTitle");
    if (chartTitle) {
      chartTitle.value = el.chartTitle || "";
      var pushedCT = false;
      chartTitle.addEventListener("input", function () {
        if (!pushedCT) { PS.pushHistory(); pushedCT = true; }
        el.chartTitle = chartTitle.value;
        PS.renderStage(); PS.autosave();
      });
      chartTitle.addEventListener("change", function () { pushedCT = false; PS.renderThumbs(); });
    }
    var chartData = $("pChartData");
    if (chartData) {
      chartData.value = PS.chartDataText(el.chartData);
      var pushedCD = false;
      chartData.addEventListener("input", function () {
        if (!pushedCD) { PS.pushHistory(); pushedCD = true; }
        var parsed = PS.parseChartData(chartData.value);
        if (parsed.length) el.chartData = parsed;
        PS.renderStage(); PS.autosave();
      });
      chartData.addEventListener("change", function () {
        pushedCD = false;
        chartData.value = PS.chartDataText(el.chartData);
        PS.renderThumbs();
      });
    }
    var src = $("pSrc");
    if (src) {
      src.value = el.src && el.src.indexOf("data:") !== 0 ? el.src : "";
      src.addEventListener("change", function () {
        if (!src.value.trim()) return;
        PS.pushHistory(); el.src = src.value.trim();
        PS.renderStage(); PS.renderThumbs(); PS.autosave();
      });
    }
    var align = $("pAlign");
    if (align) align.addEventListener("click", function (e) {
      var v = e.target.dataset && e.target.dataset.v;
      if (!v) return;
      PS.pushHistory(); el.align = v;
      PS.renderStage(); PS.renderProps(); PS.autosave();
    });
    if (el.type === "visual" && el.plan) {
      document.querySelectorAll(".pStepTitle").forEach(function (input) {
        var i = +input.dataset.i;
        input.value = el.plan.steps[i].title || "";
        input.addEventListener("input", function () {
          el.plan.steps[i].title = input.value;
          var slide = PS.currentSlide();
          slide.elements.forEach(function (e) {
            if (e.role === "stepTitle" && e.revealStep === i) e.text = input.value;
          });
          PS.renderStage(); PS.autosave();
        });
        input.addEventListener("change", function () { PS.renderThumbs(); });
      });
      document.querySelectorAll(".pStepCaption").forEach(function (input) {
        var i = +input.dataset.i;
        input.value = el.plan.steps[i].caption || "";
        input.addEventListener("input", function () {
          el.plan.steps[i].caption = input.value;
          var slide = PS.currentSlide();
          slide.elements.forEach(function (e) {
            if (e.role === "stepCaption" && e.revealStep === i) e.text = input.value;
          });
          PS.renderStage(); PS.autosave();
        });
        input.addEventListener("change", function () { PS.renderThumbs(); });
      });
      document.querySelectorAll(".pStepUp, .pStepDown").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var i = +btn.dataset.i;
          var to = btn.classList.contains("pStepUp") ? i - 1 : i + 1;
          PS.pushHistory();
          if (PS.moveVisualStep(PS.currentSlide(), i, to)) {
            PS.state.previewStep = to;
            PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
          }
        });
      });
      var preview = $("pStepPreview");
      if (preview) preview.addEventListener("click", function (e) {
        var v = e.target.dataset && e.target.dataset.step;
        if (v == null) return;
        PS.state.previewStep = v === "all" ? null : +v;
        PS.renderStage();
      });
    }
    live("pAnchorX", function (i) { el.anchorX = +i.value / 100; i.dataset.suffix = "%";
      if (PS.syncVisualLabel) PS.syncVisualLabel(PS.currentSlide(), el); });
    live("pAnchorY", function (i) { el.anchorY = +i.value / 100; i.dataset.suffix = "%";
      if (PS.syncVisualLabel) PS.syncVisualLabel(PS.currentSlide(), el); });
    $("pDup").addEventListener("click", function () { PS.duplicateElement(el); });
    $("pDel").addEventListener("click", function () { PS.deleteElement(el); });
    $("pUp").addEventListener("click", function () { PS.moveLayer(el, 1); });
    $("pDown").addEventListener("click", function () { PS.moveLayer(el, -1); });
  }

  PS.duplicateElement = function (el) {
    PS.pushHistory();
    var copy = PS.clone(el);
    copy.id = PS.uid("el");
    copy.x += 28; copy.y += 28;
    copy.z = Math.max.apply(null, PS.currentSlide().elements.map(function (e) { return e.z; }).concat([0])) + 1;
    PS.currentSlide().elements.push(copy);
    PS.state.selectedId = copy.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
  };
  PS.deleteElement = function (el) {
    PS.pushHistory();
    var s = PS.currentSlide();
    s.elements = s.elements.filter(function (e) { return e.id !== el.id; });
    PS.state.selectedId = null;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
  };
  PS.moveLayer = function (el, dir) {
    var els = PS.currentSlide().elements.slice().sort(function (a, b) { return a.z - b.z; });
    var idx = els.indexOf(el);
    var swap = els[idx + dir];
    if (!swap) return;
    PS.pushHistory();
    var z = el.z; el.z = swap.z; swap.z = z;
    if (el.z === swap.z) el.z += dir;
    PS.renderStage(); PS.renderThumbs(); PS.autosave();
  };


  /* From-scratch decks accept inserted elements too: the snippet
     lands in the current slide, everything else untouched. */
  function insertScratchSnippet(snippet, toastMsg) {
    if (!PS.insertIntoScratchSlide) return null;
    PS.pushHistory();
    PS.state.deck.html = PS.insertIntoScratchSlide(
      PS.state.deck.html, PS.state.slideIndex, snippet);
    if (PS.scratchDeckFromHtml) {
      var deck = PS.scratchDeckFromHtml(
        PS.finalizeScratchHtml(PS.state.deck.html), {
          planner: PS.state.deck.planner,
          slideCount: PS.countScratchSlides(PS.state.deck.html),
          themeKey: PS.state.deck.theme });
      deck.id = PS.state.deck.id;
      PS.state.deck = deck;
    }
    PS.renderAll(); PS.flushAutosave ? PS.flushAutosave() : PS.autosave();
    if (toastMsg) PS.toast(toastMsg);
    return true;
  }
  PS.insertScratchSnippet = insertScratchSnippet;

  /* ---------- add elements ---------- */
  PS.addElement = function (kind) {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      var snippets = {
        text: '<div class="ps-added-text" style="position:absolute;left:440px;top:310px;width:400px;font-size:40px;font-weight:700;text-align:center;z-index:50">טקסט חדש</div>',
        rect: '<div class="ps-added-shape" style="position:absolute;left:490px;top:270px;width:300px;height:180px;border-radius:18px;background:#d4a94e;z-index:50"></div>',
        circle: '<div class="ps-added-shape" style="position:absolute;left:540px;top:260px;width:200px;height:200px;border-radius:50%;background:#5b8e7d;z-index:50"></div>',
        line: '<div class="ps-added-shape" style="position:absolute;left:440px;top:356px;width:400px;height:6px;background:#d4a94e;z-index:50"></div>'
      };
      return insertScratchSnippet(snippets[kind] || snippets.text,
        "האלמנט נוסף לשקף, אפשר לגרור ולערוך אותו");
    }
    var th = PS.THEMES[PS.state.deck.theme];
    var s = PS.currentSlide();
    var maxZ = Math.max.apply(null, s.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    var el = null;
    if (kind === "text") {
      el = PS.newElement("text", { text: "טקסט חדש", x: 440, y: 310, w: 400, h: 80,
        fontSize: 40, fontWeight: 700, color: th.ink, align: "center", fontFamily: th.bodyFont, z: maxZ });
    } else if (kind === "rect") {
      el = PS.newElement("shape", { shape: "rect", x: 490, y: 270, w: 300, h: 180,
        fill: th.accent, radius: 18, z: maxZ });
    } else if (kind === "circle") {
      el = PS.newElement("shape", { shape: "circle", x: 540, y: 260, w: 200, h: 200,
        fill: th.accent2, z: maxZ });
    } else if (kind === "line") {
      el = PS.newElement("shape", { shape: "line", x: 440, y: 356, w: 400, h: 6,
        fill: th.accent, z: maxZ });
    }
    if (!el) return;
    PS.pushHistory();
    s.elements.push(el);
    PS.state.selectedId = el.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
  };

  PS.addImage = function (src, credit) {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      var safeSrc = String(src || "").replace(/"/g, "&quot;");
      return insertScratchSnippet(
        '<img class="ps-added-image" data-ps-filled="editor" src="' + safeSrc +
        '" alt="' + String(credit || "תמונה").replace(/"/g, "&quot;") +
        '" style="position:absolute;left:390px;top:170px;width:500px;height:340px;object-fit:cover;border-radius:18px;z-index:50">',
        "התמונה נוספה לשקף, אפשר לגרור ולשנות גודל");
    }
    var s = PS.currentSlide();
    var maxZ = Math.max.apply(null, s.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    PS.pushHistory();
    var el = PS.newElement("image", { src: src, credit: credit || "",
      x: 390, y: 170, w: 500, h: 340, radius: 18, shadow: true, z: maxZ });
    s.elements.push(el);
    PS.state.selectedId = el.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
    return el;
  };

  PS.addMedia = function (src, kind, name) {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      return insertScratchSnippet(kind === "audio"
        ? '<audio controls src="' + src + '" style="position:absolute;left:390px;bottom:90px;width:500px;z-index:50"></audio>'
        : '<video controls src="' + src + '" style="position:absolute;left:340px;top:170px;width:600px;height:340px;border-radius:18px;z-index:50;background:#000"></video>',
        (kind === "audio" ? "הקול" : "הסרטון") + " נוסף לשקף");
    }
    var slide = PS.currentSlide();
    var maxZ = Math.max.apply(null, slide.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    PS.pushHistory();
    var el = PS.newElement("media", { src: src, kind: kind, credit: name || "",
      x: 340, y: kind === "audio" ? 560 : 170, w: 600,
      h: kind === "audio" ? 60 : 340, radius: 18, z: maxZ });
    slide.elements.push(el);
    PS.state.selectedId = el.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
    return el;
  };

  PS.addIcon = function (name) {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      return insertScratchSnippet(
        '<div class="ps-added-icon" style="position:absolute;left:560px;top:270px;width:160px;height:160px;color:#d4a94e;z-index:50">' + PS.iconSvg(name || "star", "#d4a94e") + '</div>',
        "נוסף לשקף, אפשר לגרור ולשנות גודל");
    }
    var th = PS.THEMES[PS.state.deck.theme];
    var s = PS.currentSlide();
    var maxZ = Math.max.apply(null, s.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    PS.pushHistory();
    var el = PS.newElement("icon", { icon: name || "star", color: th.accent,
      x: 560, y: 270, w: 160, h: 160, z: maxZ,
      anim: { type: "zoom", delay: 0, duration: 700 } });
    s.elements.push(el);
    PS.state.selectedId = el.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
    return el;
  };

  PS.addChart = function (chartType) {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      return insertScratchSnippet(
        '<div class="ps-added-chart" style="position:absolute;left:340px;top:170px;width:600px;height:390px;z-index:50">' + PS.chartSvg({chartType: chartType || "bar", chartTitle: "כותרת הגרף", color: "#e8eaf2", accent: "#d4a94e", chartData: [{label:"ראשון",value:42},{label:"שני",value:68},{label:"שלישי",value:35},{label:"רביעי",value:84}]}, 4) + '</div>',
        "נוסף לשקף, אפשר לגרור ולשנות גודל");
    }
    var th = PS.THEMES[PS.state.deck.theme];
    var s = PS.currentSlide();
    var maxZ = Math.max.apply(null, s.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    PS.pushHistory();
    var el = PS.newElement("chart", {
      chartType: chartType || "bar", chartTitle: "כותרת הגרף", color: th.ink, accent: th.accent,
      chartData: [
        { label: "ראשון", value: 42 }, { label: "שני", value: 68 },
        { label: "שלישי", value: 35 }, { label: "רביעי", value: 84 }
      ],
      x: 340, y: 170, w: 600, h: 390, z: maxZ,
      anim: { type: "rise", delay: 0, duration: 800 } });
    s.elements.push(el);
    PS.state.selectedId = el.id;
    PS.renderStage(); PS.renderThumbs(); PS.renderProps(); PS.autosave();
    return el;
  };

  /* ---------- keyboard ---------- */
  function onKeyDown(e) {
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea" || tag === "select" ||
                 e.target.isContentEditable;
    /* Physical key via e.code: on a Hebrew layout Ctrl+Z reports
       e.key "ז", not "z", so matching e.key alone makes undo
       silently dead for Hebrew keyboard users. */
    var hk = e.code === "KeyZ" ? "z" : e.code === "KeyY" ? "y" :
      (/^[zy]$/i.test(e.key || "") ? e.key.toLowerCase() : "");
    if ((e.ctrlKey || e.metaKey) && hk === "z" && !e.shiftKey) {
      if (!typing) { e.preventDefault(); PS.undo(); } return;
    }
    if ((e.ctrlKey || e.metaKey) && (hk === "y" ||
        (hk === "z" && e.shiftKey))) {
      if (!typing) { e.preventDefault(); PS.redo(); } return;
    }
    if (typing) return;
    /* From-scratch deck with an element selected inside the
       iframe: arrows nudge that element, never change slide,
       even when keyboard focus is back in the parent editor. */
    if (isHtml() && scratchSelected && /^Arrow/.test(e.key) &&
        !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      scratchNudging = true;
      cancelThumbRefresh();
      if (stageFrame && stageFrame.contentWindow)
        stageFrame.contentWindow.postMessage(
          { type: "ps-nudge", key: e.key, shift: !!e.shiftKey,
            repeat: !!e.repeat }, "*");
      return;
    }
    var el = PS.selectedElement();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && el) {
      e.preventDefault(); PS.duplicateElement(el); return;
    }
    if (!el) {
      if (e.key === "ArrowLeft" || e.key === "PageDown") PS.gotoSlide(PS.state.slideIndex + 1);
      if (e.key === "ArrowRight" || e.key === "PageUp") PS.gotoSlide(PS.state.slideIndex - 1);
      return;
    }
    var step = e.shiftKey ? 10 : 1;
    var handled = true;
    if (e.key === "ArrowLeft") el.x -= step;
    else if (e.key === "ArrowRight") el.x += step;
    else if (e.key === "ArrowUp") el.y -= step;
    else if (e.key === "ArrowDown") el.y += step;
    else if (e.key === "Delete" || e.key === "Backspace") { PS.deleteElement(el); return; }
    else if (e.key === "Escape") { PS.state.selectedId = null; drawSelection(); PS.renderProps(); return; }
    else handled = false;
    if (handled) {
      e.preventDefault();
      if (!onKeyDown._pushed) { PS.pushHistory(); onKeyDown._pushed = true; }
      PS.renderStage(); syncPropNumbers(el); PS.autosave();
    }
  }

  PS.gotoSlide = function (i) {
    scratchSelected = false;
    scratchAiSelection = null;
    var n = PS.state.deck.slides.length;
    PS.state.slideIndex = Math.max(0, Math.min(n - 1, i));
    PS.state.previewStep = null;
    PS.state.selectedId = null;
    PS.renderAll();
    scrollActiveThumb();
  };

  function onScratchMessage(e) {
    var d = e.data || {};
    if (d.type === "ps-thumb-transform-done") {
      /* only acks from an actual thumbnail iframe count */
      var wrap = $("thumbs");
      var fromThumb = wrap && Array.prototype.some.call(
        wrap.querySelectorAll(".thumb-scratch-frame"),
        function (f) { return f.contentWindow === e.source; });
      if (fromThumb) onThumbAck(d);
      return;
    }
    if (!stageFrame || e.source !== stageFrame.contentWindow) return;
    if ((d.type === "ps-state" || d.type === "ps-slide") &&
        typeof d.index === "number") {
      /* the stage navigated itself (presenter preview clicks, or
         arrows in the editor): keep editor state on the same
         slide the stage shows, without re-sending goto */
      stageFrameIndex = d.index;
      if (d.index !== PS.state.slideIndex) {
        PS.state.slideIndex = Math.max(0, Math.min(
          PS.state.deck.slides.length - 1, d.index));
        scratchSelected = false;
        scratchAiSelection = null;
        PS.renderThumbs();
        PS.renderProps();
        var s = PS.currentSlide();
        if ($("notesInput")) $("notesInput").value = s ? s.notes || "" : "";
      }
      return;
    }
    if (d.type === "ps-layers") {
      scratchLayers = { slideIndex: d.slideIndex || 0,
        html: PS.state.deck ? PS.state.deck.html : null,
        layers: Array.isArray(d.layers) ? d.layers : [] };
      renderScratchLayers();
      return;
    }
    if (d.type === "ps-selection") {
      /* drag selection also arms arrow nudging; a text selection
         only scopes AI edit, arrows stay with the caret/slides */
      scratchSelected = !!d.selected && d.kind !== "text";
      scratchAiSelection = d.selected && d.address
        ? Object.assign({}, d.address, { descriptor: d.descriptor || null })
        : null;
      updateAiEditScopeHint();
      renderScratchLayers();
      return;
    }
    if (d.type === "ps-layer-reorder-failed") {
      PS.toast("סדר השכבות לא שונה: השכבה לא נמצאה בשקף");
      return;
    }
    if (d.type === "ps-layer-reordered" && isHtml()) {
      var reordered = PS.applyScratchLayerReorder
        ? PS.applyScratchLayerReorder(PS.state.deck.html, d) : null;
      if (!reordered || reordered === PS.state.deck.html ||
          PS.countScratchSlides(reordered) !== PS.state.deck.slides.length) {
        /* The bridge already moved it on stage; if the saved
           HTML cannot take the same instruction, reload the
           stage so what is shown is what is saved. */
        PS.toast("סדר השכבות לא נשמר במצגת");
        if (PS.invalidateScratchStage) PS.invalidateScratchStage();
        PS.renderStage();
        requestScratchLayers();
        return;
      }
      PS.pushHistory();
      PS.state.deck.html = reordered;
      stageFrameHtml = reordered;
      if (scratchLayers) scratchLayers.html = reordered;
      scheduleThumbRefresh([d.slideIndex || 0]);
      PS.autosave();
      PS.toast("סדר השכבות עודכן ונשמר. Ctrl+Z לביטול");
      return;
    }
    if (d.type === "ps-nudge-active") {
      scratchNudging = !!d.active;
      /* Nothing renders while an arrow is held: a pending
         thumbnail refresh is cancelled, not just postponed. */
      if (scratchNudging) cancelThumbRefresh();
      return;
    }
    if (d.type === "ps-history") {
      scratchSelected = false;
      scratchAiSelection = null;
      if (d.redo) PS.redo(); else PS.undo();
      return;
    }
    if (d.type === "ps-element-transform" && isHtml()) {
      var moved = PS.applyScratchElementTransform
        ? PS.applyScratchElementTransform(PS.state.deck.html, d) : null;
      if (!moved || moved === PS.state.deck.html ||
          PS.countScratchSlides(moved) !== PS.state.deck.slides.length) {
        /* No change persisted: pushing history here made undo
           restore the identical deck and look dead. Reload the
           stage so the visual move reverts too. */
        PS.toast("ההזזה לא נשמרה: האלמנט לא נמצא בקוד המצגת");
        if (PS.invalidateScratchStage) PS.invalidateScratchStage();
        PS.renderStage();
        return;
      }
      PS.pushHistory();
      PS.state.deck.html = moved;
      stageFrameHtml = moved;
      if (scratchLayers) scratchLayers.html = moved;
      /* Preview moves in place (transform-only postMessage);
         the rail and panel are never re-rendered for a nudge.
         One debounced save for the whole hold/burst instead of
         an immediate IndexedDB write of the full deck. */
      patchThumbTransform(d);
      PS.autosave();
      if (!d.nudge) PS.toast("המיקום והגודל נשמרו במצגת. Ctrl+Z לביטול");
      return;
    }
    if (d.type !== "ps-text-edit" || !isHtml()) return;
    var updated = PS.applyScratchTextEdit
      ? PS.applyScratchTextEdit(PS.state.deck.html, d) : null;
    if (!updated || updated === PS.state.deck.html ||
        PS.countScratchSlides(updated) !== PS.state.deck.slides.length) {
      PS.toast("העריכה לא נשמרה: לא נמצא הטקסט המקורי בקוד המצגת");
      if (PS.invalidateScratchStage) PS.invalidateScratchStage();
      PS.renderStage();
      return;
    }
    PS.pushHistory();
    PS.state.deck.html = updated;
    if (scratchLayers) scratchLayers.html = updated;
    /* the stage already shows the edit; keep its iframe alive */
    stageFrameHtml = updated;
    var infos = PS.scratchSlideInfo ? PS.scratchSlideInfo(updated) : [];
    infos.forEach(function (info, i) {
      if (PS.state.deck.slides[i]) PS.state.deck.slides[i].heading = info.heading;
    });
    scheduleThumbRefresh([d.slideIndex || 0]);
    PS.autosave();
    PS.toast("הטקסט נשמר במצגת");
  }

  PS.initEditor = function () {
    window.addEventListener("message", onScratchMessage);
    var stage = $("stage");
    stage.addEventListener("pointerdown", onPointerDown);
    $("selectionLayer").addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("dblclick", onDblClick);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", function (e) {
      /* Release of a held arrow ends the glide in the stage
         iframe and saves the whole hold once. */
      if (isHtml() && scratchSelected && /^Arrow/.test(e.key) &&
          stageFrame && stageFrame.contentWindow)
        stageFrame.contentWindow.postMessage(
          { type: "ps-nudge-end", key: e.key }, "*");
      if (onKeyDown._pushed) { onKeyDown._pushed = false; PS.renderThumbs(); }
    });
    window.addEventListener("blur", function () {
      if (isHtml() && stageFrame && stageFrame.contentWindow)
        stageFrame.contentWindow.postMessage({ type: "ps-nudge-end" }, "*");
    });
    window.addEventListener("resize", function () { PS.renderStage(); PS.renderThumbs(); });
    $("addSlideBtn").addEventListener("click", PS.addSlide);
    function railClick(id, fn) { if ($(id)) $(id).addEventListener("click", fn); }
    railClick("railAiImageBtn", function () { $("aiImageBtn").click(); });
    railClick("railIconBtn", function () { $("iconBtn").click(); });
    railClick("railChartBtn", function () { $("chartBtn").click(); });
    railClick("railSearchBtn", function () { $("imageSearchBtn").click(); });
    railClick("railAnimBtn", function () { $("previewAnimBtn").click(); });
    railClick("railVideoBtn", function () { $("videoFile").click(); });
    railClick("railAudioBtn", function () { $("audioFile").click(); });
    [["videoFile", "video"], ["audioFile", "audio"]].forEach(function (pair) {
      if (!$(pair[0])) return;
      $(pair[0]).addEventListener("change", function (e) {
        var file = e.target.files[0]; e.target.value = "";
        if (!file) return;
        if (file.size > 12 * 1024 * 1024) {
          PS.toast("הקובץ גדול מ־12MB, כדאי גרסה קטנה יותר למצגת עצמאית", 8000);
          return;
        }
        var reader = new FileReader();
        reader.onload = function () { PS.addMedia(reader.result, pair[1], file.name); };
        reader.readAsDataURL(file);
      });
    });
    railClick("railLayersBtn", function () {
      var el = document.querySelector(".layers-panel");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else PS.toast("שכבות זמינות במצגת מאפס");
    });
    railClick("railAiEditBtn", function () {
      var el = $("aiEditRequest");
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); }
      else PS.toast("עריכת AI זמינה במצגת מאפס");
    });
    $("previewAnimBtn").addEventListener("click", function () {
      if (!isHtml()) {
        PS.renderStage(true);
        setTimeout(function () { PS.renderStage(false); }, 3400);
        return;
      }
      /* Toggle presenter-identical preview in the stage: same
         display HTML, opening state and reveal steps as
         presenting, click/space/arrows advance inside it.
         Toggling off returns to the frozen final-state editor
         where every element is selectable. */
      stagePreview = !stagePreview;
      scratchSelected = false;
      scratchAiSelection = null;
      var btn = $("previewAnimBtn");
      btn.textContent = stagePreview
        ? "✎ חזרה לעריכה" : "✨ כמו בהצגה";
      btn.title = stagePreview
        ? "חזרה למצב עריכה, כל האלמנטים גלויים וניתנים לבחירה"
        : "השקף בדיוק כמו בהצגה: מצב פתיחה, אנימציות וחשיפה";
      btn.classList.toggle("on", stagePreview);
      var rail = $("railAnimBtn");
      if (rail) rail.classList.toggle("on", stagePreview);
      PS.renderStage();
      PS.toast(stagePreview
        ? "תצוגה כמו בהצגה: לחיצה או חצים מתקדמים בשלבים"
        : "מצב עריכה: כל האלמנטים גלויים במצב הסופי");
    });
    document.querySelectorAll("[data-add]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var kind = btn.dataset.add;
        if (kind === "image") $("imageFile").click();
        else PS.addElement(kind);
      });
    });
    $("imageFile").addEventListener("change", function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { PS.addImage(reader.result); };
      reader.readAsDataURL(file);
      e.target.value = "";
    });
    $("notesInput").addEventListener("input", function (e) {
      var s = PS.currentSlide();
      if (s) { s.notes = e.target.value; PS.autosave(); }
    });
  };
})();
