/* Fullscreen presenter: navigation, transitions, notes overlay. */
(function () {
  var idx = 0, step = 0, active = false;
  /* html decks: step = revealed step groups on the current slide,
     htmlSteps = total step groups there, both reported by the
     bridge inside the deck (ps-state) */
  var htmlSteps = 1;
  var slideNode = null;
  var htmlFrame = null;
  var htmlHolder = null, htmlDeckRef = null;
  /* One Escape from fullscreen straight back to the editor:
     the browser eats the first Escape to leave fullscreen and
     the page may never see that keydown, so leaving fullscreen
     while presenting ends the presentation too, unless we are
     the ones leaving it (stopPresenter). */
  var enteredFullscreen = false, stoppingPresenter = false;
  var hudTimer = null;
  function showHud() {
    var hud = $("presenterHud");
    if (!hud) return;
    hud.classList.remove("hud-hidden");
    clearTimeout(hudTimer);
    hudTimer = setTimeout(function () {
      hud.classList.add("hud-hidden");
    }, 2600);
  }
  function isHtml() {
    return PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck);
  }
  var $ = function (id) { return document.getElementById(id); };

  /* Every slide opens complete; a staged sequence only for a
     visual mechanism/structure plan (layered build, exploded
     view, process, annotated diagram). Text slides and the
     opening slide are complete on entry, light motion only. */
  function stagedSlide() {
    if (idx === 0 || isHtml()) return false;
    var slide = PS.state.deck.slides[idx];
    var visual = PS.slideVisualElement &&
      PS.slideVisualElement(slide);
    return !!(visual && visual.plan &&
      /layered-build|exploded-view|process-flow|annotated-diagram/
        .test(visual.plan.type || ""));
  }
  function stepCount() {
    if (isHtml()) return htmlSteps;
    return PS.slideStepCount ? PS.slideStepCount(PS.state.deck.slides[idx]) : 1;
  }
  function show() {
    var deck = PS.state.deck;
    var stage = $("presenterStage");
    if (isHtml() && htmlFrame && htmlDeckRef === deck &&
        htmlHolder && htmlHolder.parentNode === stage) {
      /* Resize / fullscreen change: only rescale. Rebuilding the
         iframe srcdoc here restarted the deck mid-presentation,
         lost its animation state, recomputed reveal groups at a
         new load timing (different order each run) and flashed
         white while the new document painted. */
      var sc = Math.min(window.innerWidth / PS.W,
        window.innerHeight / PS.H);
      htmlHolder.style.width = PS.W * sc + "px";
      htmlHolder.style.height = PS.H * sc + "px";
      htmlFrame.style.transform = "scale(" + sc + ")";
      showCounterOnly();
      return;
    }
    stage.innerHTML = "";
    if (isHtml()) {
      /* Same anchoring as the editor stage: the iframe is exactly
         1280x720, absolute left:0/top:0 inside a holder sized to the
         scaled slide, and the holder is centered by the presenter
         grid. A 100vw/100vh absolute iframe inside the shrink-to-fit
         stage starts at screen center (the stage collapses to 0x0
         around an absolutely positioned child), leaving the deck
         small in the bottom-right corner on black. Scaling a fixed
         1280x720 viewport also guarantees the slide fills the screen
         at the right ratio whatever scaling the deck does itself. */
      var scale = Math.min(window.innerWidth / PS.W,
        window.innerHeight / PS.H);
      var holder = document.createElement("div");
      holder.style.width = PS.W * scale + "px";
      holder.style.height = PS.H * scale + "px";
      holder.style.position = "relative";
      holder.style.overflow = "hidden";
      htmlFrame = document.createElement("iframe");
      htmlFrame.className = "scratch-frame presenter-frame";
      if (PS.scratchDeckBackground)
        htmlFrame.style.background = PS.scratchDeckBackground(deck.html);
      htmlFrame.setAttribute("sandbox", "allow-scripts");
      htmlFrame.setAttribute("title", deck.title || "מצגת מאפס");
      htmlFrame.srcdoc = PS.scratchDisplayHtml(deck, idx,
        { presenter: true, startStep: step });
      htmlFrame.style.width = PS.W + "px";
      htmlFrame.style.height = PS.H + "px";
      htmlFrame.style.transform = "scale(" + scale + ")";
      holder.appendChild(htmlFrame);
      stage.appendChild(holder);
      htmlHolder = holder;
      htmlDeckRef = deck;
      showCounterOnly();
      $("presenterProgressFill").style.width =
        ((idx + 1) / deck.slides.length * 100) + "%";
      var notes = deck.slides[idx] ? deck.slides[idx].notes || "" : "";
      $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
      return;
    }
    htmlFrame = null; htmlHolder = null; htmlDeckRef = null;
    step = Math.max(0, Math.min(stepCount() - 1, step));
    if (!stagedSlide()) step = stepCount() - 1;
    var node = PS.renderSlide(deck.slides[idx], deck, {
      animate: true, index: idx, total: deck.slides.length,
      revealStep: step
    });
    slideNode = node;
    var scale = Math.min(window.innerWidth / PS.W, window.innerHeight / PS.H);
    node.style.transform = "scale(" + scale + ")";
    node.style.transformOrigin = "top left";
    var holder = document.createElement("div");
    holder.style.width = PS.W * scale + "px";
    holder.style.height = PS.H * scale + "px";
    holder.style.position = "relative";
    holder.style.overflow = "hidden";
    var tr = deck.transition || "fade";
    if (tr !== "none") holder.classList.add("tr-" + tr);
    holder.appendChild(node);
    stage.appendChild(holder);

    $("presenterCounter").textContent = (idx + 1) + " / " + deck.slides.length +
      (stepCount() > 1 ? " · שלב " + (step + 1) + "/" + stepCount() : "");
    $("presenterProgressFill").style.width = ((idx + 1) / deck.slides.length * 100) + "%";
    var notes = PS.slideNotesWithCredits
      ? PS.slideNotesWithCredits(deck.slides[idx])
      : deck.slides[idx].notes || "";
    $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
  }

  /* Forward first reveals the next visual step on this slide;
     only after the last step does it move to the next slide.
     Backward mirrors that, landing on the previous slide's
     final, fully built state. */
  function go(delta) {
    showHud();
    var n = PS.state.deck.slides.length;
    if (isHtml()) {
      /* Staged reveal first: the bridge inside the deck reveals
         the next step group on this slide and only moves to the
         next slide when nothing is left (backward mirrors it).
         The presenter never jumps slides itself here; it syncs
         idx/step from the bridge's ps-state messages. */
      if (htmlFrame && htmlFrame.contentWindow)
        htmlFrame.contentWindow.postMessage(
          { type: delta > 0 ? "ps-next" : "ps-prev" }, "*");
      return;
    }
    if (delta > 0) {
      if (stagedSlide() && step < stepCount() - 1) {
        step++;
        if (slideNode && PS.applyRevealStep)
          PS.applyRevealStep(slideNode, step, PS.state.deck.slides[idx]);
        showCounterOnly();
        return;
      }
      if (idx < n - 1) { idx++; step = 0; show(); }
    } else {
      if (idx === 0) return;
      if (stagedSlide() && step > 0) {
        step--;
        if (slideNode && PS.applyRevealStep)
          PS.applyRevealStep(slideNode, step, PS.state.deck.slides[idx]);
        showCounterOnly();
        return;
      }
      if (idx > 0) {
        idx--;
        step = stepCount() - 1;
        show();
      }
    }
  }
  function showCounterOnly() {
    var deck = PS.state.deck;
    $("presenterCounter").textContent = (idx + 1) + " / " + deck.slides.length +
      ((isHtml() ? stepCount() > 0 : stepCount() > 1)
        ? " · שלב " + (isHtml() ? step : step + 1) + "/" + stepCount()
        : "");
  }

  PS.startPresenter = function () {
    active = true;
    /* a focused toolbar button would turn Space/Enter into a
       button click instead of a reveal step */
    if (document.activeElement && document.activeElement.blur)
      document.activeElement.blur();
    idx = PS.state.slideIndex;
    step = 0;
    htmlSteps = 1;
    htmlFrame = null; htmlHolder = null; htmlDeckRef = null;
    enteredFullscreen = false; stoppingPresenter = false;
    $("presenter").classList.remove("hidden");
    $("presenterNotes").classList.add("hidden");
    show();
    showHud();
    var el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(function () { /* overlay still works */ });
  };

  PS.stopPresenter = function () {
    if (!active) return;
    stoppingPresenter = true;
    active = false;
    htmlFrame = null; htmlHolder = null; htmlDeckRef = null;
    $("presenter").classList.add("hidden");
    PS.state.slideIndex = idx;
    PS.renderAll();
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
  };

  PS.initPresenter = function () {
    window.addEventListener("message", function (e) {
      if (!active || !htmlFrame || e.source !== htmlFrame.contentWindow) return;
      var d = e.data || {};
      if ((d.type === "ps-state" || d.type === "ps-slide") &&
          typeof d.index === "number") {
        idx = Math.max(0, Math.min(PS.state.deck.slides.length - 1, d.index));
        if (d.type === "ps-state") {
          if (typeof d.step === "number") step = d.step;
          if (typeof d.steps === "number") htmlSteps = d.steps;
        }
        showCounterOnly();
        $("presenterProgressFill").style.width =
          ((idx + 1) / PS.state.deck.slides.length * 100) + "%";
        var notes = PS.state.deck.slides[idx]
          ? PS.state.deck.slides[idx].notes || "" : "";
        $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
      } else if (d.type === "ps-escape") PS.stopPresenter();
      else if (d.type === "ps-notes") $("presenterNotes").classList.toggle("hidden");
    });
    $("presenter").addEventListener("mousemove", function () {
      if (active) showHud();
    });
    $("presenter").addEventListener("click", function (e) {
      if (e.target.id === "presenterNotes") return;
      /* Back zone mirrors deck direction, same as the bridge
         inside the deck: right edge for a Hebrew RTL html deck,
         left edge otherwise; every other click goes forward.
         Arrows never change: ArrowRight back, ArrowLeft forward,
         and neither end wraps around. */
      var deck = PS.state.deck;
      var rtl = isHtml() && /dir\s*=\s*["']?rtl|lang\s*=\s*["']?(he|ar|fa|ur)\b/i
        .test(deck.html || "");
      var backZone = rtl ? e.clientX > window.innerWidth * 0.88
        : e.clientX < window.innerWidth * 0.12;
      go(backZone ? -1 : 1);
    });
    /* Mouse wheel over the presenter (outside the iframe, whose
       bridge handles its own wheel) advances one reveal step at
       a time, throttled so one scroll gesture is one step. */
    var wheelAt = 0, wheelAcc = 0;
    $("presenter").addEventListener("wheel", function (e) {
      if (!active) return;
      e.preventDefault();
      var now = Date.now();
      if (now - wheelAt < 420) return;
      wheelAcc += e.deltaY || 0;
      if (Math.abs(wheelAcc) < 24) return;
      wheelAt = now;
      var dir = wheelAcc > 0 ? 1 : -1;
      wheelAcc = 0;
      go(dir);
    }, { passive: false });
    document.addEventListener("keydown", function (e) {
      if (!active) return;
      if (e.key === "Escape") PS.stopPresenter();
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown" ||
               e.key === " " || e.key === "Spacebar" ||
               e.key === "Enter" || e.key === "PageDown") {
        e.preventDefault(); go(1);
      }
      else if (e.key === "ArrowRight" || e.key === "ArrowUp" ||
               e.key === "PageUp") { e.preventDefault(); go(-1); }
      else if (e.key === "Home") {
        idx = 0; step = 0;
        if (isHtml() && htmlFrame && htmlFrame.contentWindow)
          htmlFrame.contentWindow.postMessage(
            { type: "ps-goto", index: 0 }, "*");
        else show();
      }
      else if (e.key === "End") {
        idx = PS.state.deck.slides.length - 1;
        if (isHtml() && htmlFrame && htmlFrame.contentWindow)
          htmlFrame.contentWindow.postMessage(
            { type: "ps-goto", index: idx, step: "end" }, "*");
        else { step = stepCount() - 1; show(); }
      }
      else if (e.key.toLowerCase() === "n") $("presenterNotes").classList.toggle("hidden");
    });
    document.addEventListener("fullscreenchange", function () {
      if (document.fullscreenElement) {
        enteredFullscreen = true;
        if (active) show();
        return;
      }
      /* Left fullscreen. One Escape goes straight back to the
         editor: the browser consumed that Escape itself, so
         waiting for a second one in the overlay was the bug.
         Only a programmatic stop keeps its own exit path. */
      if (active && enteredFullscreen && !stoppingPresenter) {
        enteredFullscreen = false;
        PS.stopPresenter();
        return;
      }
      enteredFullscreen = false;
      if (active) show();
    });
    window.addEventListener("resize", function () { if (active) show(); });
  };
})();
