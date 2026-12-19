/* Fullscreen presenter: navigation, transitions, notes overlay. */
(function () {
  var idx = 0, step = 0, active = false;
  var slideNode = null;
  var htmlFrame = null;
  function isHtml() {
    return PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck);
  }
  var $ = function (id) { return document.getElementById(id); };

  function stepCount() {
    if (isHtml()) return 1;
    return PS.slideStepCount ? PS.slideStepCount(PS.state.deck.slides[idx]) : 1;
  }
  function show() {
    var deck = PS.state.deck;
    var stage = $("presenterStage");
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
      htmlFrame.setAttribute("sandbox", "allow-scripts");
      htmlFrame.setAttribute("title", deck.title || "מצגת מאפס");
      htmlFrame.srcdoc = PS.scratchDisplayHtml(deck, idx);
      htmlFrame.style.width = PS.W + "px";
      htmlFrame.style.height = PS.H + "px";
      htmlFrame.style.transform = "scale(" + scale + ")";
      holder.appendChild(htmlFrame);
      stage.appendChild(holder);
      showCounterOnly();
      $("presenterProgressFill").style.width =
        ((idx + 1) / deck.slides.length * 100) + "%";
      var notes = deck.slides[idx] ? deck.slides[idx].notes || "" : "";
      $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
      return;
    }
    htmlFrame = null;
    step = Math.max(0, Math.min(stepCount() - 1, step));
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
    var notes = deck.slides[idx].notes || "";
    $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
  }

  /* Forward first reveals the next visual step on this slide;
     only after the last step does it move to the next slide.
     Backward mirrors that, landing on the previous slide's
     final, fully built state. */
  function go(delta) {
    var n = PS.state.deck.slides.length;
    if (isHtml()) {
      /* staged reveal lives inside the deck itself; the presenter
         asks it to move and syncs from its ps-slide messages */
      var target = Math.max(0, Math.min(n - 1, idx + delta));
      if (htmlFrame && htmlFrame.contentWindow)
        htmlFrame.contentWindow.postMessage(
          { type: "ps-goto", index: target }, "*");
      idx = target;
      showCounterOnly();
      $("presenterProgressFill").style.width =
        ((idx + 1) / n * 100) + "%";
      var notes = PS.state.deck.slides[idx]
        ? PS.state.deck.slides[idx].notes || "" : "";
      $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
      return;
    }
    if (delta > 0) {
      if (step < stepCount() - 1) {
        step++;
        if (slideNode && PS.applyRevealStep)
          PS.applyRevealStep(slideNode, step, PS.state.deck.slides[idx]);
        showCounterOnly();
        return;
      }
      if (idx < n - 1) { idx++; step = 0; show(); }
    } else {
      if (step > 0) {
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
      (stepCount() > 1 ? " · שלב " + (step + 1) + "/" + stepCount() : "");
  }

  PS.startPresenter = function () {
    active = true;
    idx = PS.state.slideIndex;
    step = 0;
    $("presenter").classList.remove("hidden");
    $("presenterNotes").classList.add("hidden");
    show();
    var el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(function () { /* overlay still works */ });
  };

  PS.stopPresenter = function () {
    if (!active) return;
    active = false;
    $("presenter").classList.add("hidden");
    PS.state.slideIndex = idx;
    PS.renderAll();
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
  };

  PS.initPresenter = function () {
    window.addEventListener("message", function (e) {
      if (!active || !htmlFrame || e.source !== htmlFrame.contentWindow) return;
      var d = e.data || {};
      if (d.type === "ps-slide" && typeof d.index === "number") {
        idx = Math.max(0, Math.min(PS.state.deck.slides.length - 1, d.index));
        showCounterOnly();
        $("presenterProgressFill").style.width =
          ((idx + 1) / PS.state.deck.slides.length * 100) + "%";
        var notes = PS.state.deck.slides[idx]
          ? PS.state.deck.slides[idx].notes || "" : "";
        $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
      } else if (d.type === "ps-escape") PS.stopPresenter();
      else if (d.type === "ps-notes") $("presenterNotes").classList.toggle("hidden");
    });
    $("presenter").addEventListener("click", function (e) {
      if (e.target.id === "presenterNotes") return;
      go(e.clientX < window.innerWidth * 0.22 ? -1 : 1);
    });
    document.addEventListener("keydown", function (e) {
      if (!active) return;
      if (e.key === "Escape") PS.stopPresenter();
      else if (e.key === "ArrowLeft" || e.key === " " || e.key === "PageDown") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowRight" || e.key === "PageUp") { e.preventDefault(); go(-1); }
      else if (e.key === "Home") { idx = 0; step = 0; show(); }
      else if (e.key === "End") { idx = PS.state.deck.slides.length - 1; step = stepCount() - 1; show(); }
      else if (e.key.toLowerCase() === "n") $("presenterNotes").classList.toggle("hidden");
    });
    document.addEventListener("fullscreenchange", function () {
      if (active && !document.fullscreenElement) {
        /* user pressed ESC in fullscreen: keep overlay until explicit exit,
           unless the overlay was already hidden */
      }
      if (active) show();
    });
    window.addEventListener("resize", function () { if (active) show(); });
  };
})();
