/* Fullscreen presenter: navigation, transitions, notes overlay. */
(function () {
  var idx = 0, active = false;
  var $ = function (id) { return document.getElementById(id); };

  function show() {
    var deck = PS.state.deck;
    var stage = $("presenterStage");
    stage.innerHTML = "";
    var node = PS.renderSlide(deck.slides[idx], deck, {
      animate: true, index: idx, total: deck.slides.length
    });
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

    $("presenterCounter").textContent = (idx + 1) + " / " + deck.slides.length;
    $("presenterProgressFill").style.width = ((idx + 1) / deck.slides.length * 100) + "%";
    var notes = deck.slides[idx].notes || "";
    $("presenterNotes").textContent = notes || "אין הערות דובר לשקף הזה.";
  }

  function go(delta) {
    var n = PS.state.deck.slides.length;
    var next = Math.max(0, Math.min(n - 1, idx + delta));
    if (next !== idx) { idx = next; show(); }
  }

  PS.startPresenter = function () {
    active = true;
    idx = PS.state.slideIndex;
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
    $("presenter").addEventListener("click", function (e) {
      if (e.target.id === "presenterNotes") return;
      go(e.clientX < window.innerWidth * 0.22 ? -1 : 1);
    });
    document.addEventListener("keydown", function (e) {
      if (!active) return;
      if (e.key === "Escape") PS.stopPresenter();
      else if (e.key === "ArrowLeft" || e.key === " " || e.key === "PageDown") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowRight" || e.key === "PageUp") { e.preventDefault(); go(-1); }
      else if (e.key === "Home") { idx = 0; show(); }
      else if (e.key === "End") { idx = PS.state.deck.slides.length - 1; show(); }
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
