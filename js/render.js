/* Slide rendering — shared by editor canvas, thumbnails, presenter, print.
   Visual-story slides carry reveal steps: renderSlide shows the state
   at opts.revealStep (default: everything, for editor/print), and
   PS.applyRevealStep animates between steps in place so presenter
   clicks build the structure layer over layer with transitions. */
(function () {
  function layerStep(plan, layerIndex) {
    if (!plan) return layerIndex;
    if (plan.type === "annotated-diagram" || plan.type === "hero-image") return 0;
    return layerIndex;
  }

  function visualInner(el, currentStep) {
    var plan = el.plan || { type: "hero-image", steps: [] };
    var wrap = document.createElement("div");
    wrap.className = "el-visual visual-" + plan.type;
    wrap.style.borderRadius = (el.radius || 0) + "px";
    if (el.shadow) wrap.style.boxShadow = "0 24px 48px -18px rgba(0,0,0,.42)";

    if (plan.type === "data-story") {
      var chart = document.createElement("div");
      chart.className = "visual-chart";
      chart.innerHTML = PS.chartSvg(el, currentStep + 1);
      wrap.appendChild(chart);
      return wrap;
    }
    var layers = (el.layers && el.layers.length) ? el.layers
      : (el.src ? [el.src] : []);
    if (!layers.length) {
      var empty = document.createElement("div");
      empty.className = "visual-empty";
      empty.innerHTML = PS.iconSvg(el.icon || "gear", el.accent || undefined);
      wrap.appendChild(empty);
      return wrap;
    }
    layers.forEach(function (src, i) {
      var step = layerStep(plan, i);
      var img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.draggable = false;
      img.className = "visual-layer";
      img.dataset.layerStep = step;
      img.dataset.layerIndex = i;
      if (step <= currentStep) img.classList.add("is-visible");
      if (step === currentStep) img.classList.add("is-active");
      if (step < currentStep) img.classList.add("is-past");
      wrap.appendChild(img);
    });
    if (plan.type === "comparison" && layers.length > 1) {
      var seam = document.createElement("div");
      seam.className = "visual-seam" + (currentStep >= 1 ? " is-visible" : "");
      wrap.appendChild(seam);
    }
    if (el.credit) {
      var credit = document.createElement("div");
      credit.className = "visual-credit";
      credit.textContent = el.credit;
      wrap.appendChild(credit);
    }
    return wrap;
  }

  PS.renderSlide = function (slide, deck, opts) {
    opts = opts || {};
    var currentStep = typeof opts.revealStep === "number"
      ? opts.revealStep : Infinity;
    var root = document.createElement("div");
    root.className = "slide theme-" + (deck.theme || "cinematic") + (opts.animate ? " animating" : "");
    root.setAttribute("dir", "rtl");
    root.dataset.currentStep = currentStep === Infinity ? "all" : currentStep;

    var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
    var els = slide.elements.slice().sort(function (a, b) { return a.z - b.z; });
    els.forEach(function (el) {
      /* Labels ride with the visual frame when it moves/resizes. */
      if (el.role === "visualLabel" && visual &&
          typeof el.visualRelX === "number") {
        el.x = Math.round(visual.x + el.visualRelX * visual.w - el.w / 2);
        el.y = Math.round(visual.y + el.visualRelY * visual.h - el.h / 2);
      }
      var node = document.createElement("div");
      node.className = "el el-" + el.type;
      node.dataset.id = el.id;
      node.dataset.anim = (el.anim && el.anim.type) || "none";
      if (el.role) node.dataset.role = el.role;
      if (typeof el.revealStep === "number") {
        node.dataset.revealStep = el.revealStep;
        node.classList.add("reveal-item");
        if (el.revealStep > currentStep) node.classList.add("reveal-hidden");
        else if (el.revealStep === currentStep) node.classList.add("reveal-active");
        else node.classList.add("reveal-past");
      }
      node.style.left = el.x + "px";
      node.style.top = el.y + "px";
      node.style.width = el.w + "px";
      node.style.height = el.h + "px";
      node.style.zIndex = el.z;
      if (opts.animate && el.anim && el.anim.type !== "none" &&
          typeof el.revealStep !== "number") {
        node.style.animationDelay = (el.anim.delay || 0) + "ms";
        node.style.animationDuration = (el.anim.duration || 700) + "ms";
      }

      var inner = document.createElement("div");
      inner.className = "el-inner";
      inner.style.transform = "rotate(" + (el.rotation || 0) + "deg)";
      inner.style.opacity = el.opacity == null ? 1 : el.opacity;

      if (el.type === "text") {
        inner.classList.add("el-text");
        if (el.role) inner.dataset.role = el.role;
        inner.textContent = el.text || "";
        inner.setAttribute("dir", PS.textDir(el.text));
        inner.style.fontSize = el.fontSize + "px";
        inner.style.fontWeight = el.fontWeight;
        inner.style.lineHeight = el.lineHeight;
        inner.style.textAlign = el.align;
        if (el.color) inner.style.color = el.color;
        if (el.fontFamily) inner.style.fontFamily = el.fontFamily;
        if (el.role === "visualLabel") {
          inner.classList.add("visual-label-chip");
          if (el.fill) inner.style.background = el.fill;
        }
      } else if (el.type === "shape") {
        inner.classList.add("el-shape");
        inner.style.background = el.fill || "#d4a94e";
        if (el.shape === "circle") inner.style.borderRadius = "50%";
        else if (el.shape === "line") inner.style.borderRadius = "999px";
        else inner.style.borderRadius = (el.radius || 0) + "px";
      } else if (el.type === "image") {
        inner.classList.add("el-image");
        inner.style.borderRadius = (el.radius || 0) + "px";
        inner.style.overflow = "hidden";
        if (el.shadow) inner.style.boxShadow = "0 24px 48px -18px rgba(0,0,0,.42)";
        var img = document.createElement("img");
        img.src = el.src;
        img.alt = "";
        img.draggable = false;
        img.style.objectFit = el.fit === "contain" ? "contain" : "cover";
        inner.appendChild(img);
      } else if (el.type === "icon") {
        inner.classList.add("el-icon");
        inner.innerHTML = PS.iconSvg(el.icon, el.color || undefined);
      } else if (el.type === "chart") {
        inner.classList.add("el-chart");
        inner.innerHTML = PS.chartSvg(el);
      } else if (el.type === "visual") {
        inner.appendChild(visualInner(el,
          currentStep === Infinity
            ? PS.visualPlanStepCount(el.plan) - 1 : currentStep));
      }
      node.appendChild(inner);
      root.appendChild(node);
    });

    /* Leader lines from label chips to their anchor points. */
    if (visual) {
      var labels = slide.elements.filter(function (el) {
        return el.role === "visualLabel" && typeof el.anchorX === "number";
      });
      if (labels.length) {
        var svgNS = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(svgNS, "svg");
        svg.setAttribute("class", "visual-leaders");
        svg.setAttribute("viewBox", "0 0 1280 720");
        svg.style.zIndex = 900;
        labels.forEach(function (el) {
          var ax = visual.x + el.anchorX * visual.w;
          var ay = visual.y + el.anchorY * visual.h;
          var cx = el.x + el.w / 2, cy = el.y + el.h / 2;
          var g = document.createElementNS(svgNS, "g");
          g.setAttribute("class", "visual-leader reveal-item" +
            (el.revealStep > currentStep ? " reveal-hidden"
              : el.revealStep === currentStep ? " reveal-active" : " reveal-past"));
          g.dataset.revealStep = el.revealStep;
          var line = document.createElementNS(svgNS, "line");
          line.setAttribute("x1", cx); line.setAttribute("y1", cy);
          line.setAttribute("x2", ax); line.setAttribute("y2", ay);
          line.setAttribute("class", "visual-leader-line");
          var dot = document.createElementNS(svgNS, "circle");
          dot.setAttribute("cx", ax); dot.setAttribute("cy", ay);
          dot.setAttribute("r", 7);
          dot.setAttribute("class", "visual-leader-dot");
          g.appendChild(line);
          g.appendChild(dot);
          svg.appendChild(g);
        });
        root.appendChild(svg);
      }
    }

    if (opts.index != null && opts.total) {
      var num = document.createElement("div");
      num.className = "slide-num";
      num.textContent = (opts.index + 1) + " / " + opts.total;
      root.appendChild(num);
      var prog = document.createElement("div");
      prog.className = "slide-progress";
      prog.style.width = ((opts.index + 1) / opts.total * 100) + "%";
      root.appendChild(prog);
    }
    return root;
  };

  /* Animate an already-rendered slide to a reveal step, in place.
     CSS transitions do the work: layers crossfade under a moving
     mask with a slow push-in, labels pop, leader lines draw. */
  PS.applyRevealStep = function (root, step, slide) {
    if (!root) return;
    root.dataset.currentStep = step;
    root.querySelectorAll("[data-reveal-step]").forEach(function (node) {
      var s = parseInt(node.dataset.revealStep, 10);
      node.classList.toggle("reveal-hidden", s > step);
      node.classList.toggle("reveal-active", s === step);
      node.classList.toggle("reveal-past", s < step);
    });
    root.querySelectorAll(".visual-layer").forEach(function (img) {
      var s = parseInt(img.dataset.layerStep, 10);
      img.classList.toggle("is-visible", s <= step);
      img.classList.toggle("is-active", s === step);
      img.classList.toggle("is-past", s < step);
    });
    var seam = root.querySelector(".visual-seam");
    if (seam) seam.classList.toggle("is-visible", step >= 1);
    var visual = slide && PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
    if (visual && visual.plan && visual.plan.type === "data-story") {
      var chart = root.querySelector(".visual-chart");
      if (chart) chart.innerHTML = PS.chartSvg(visual, step + 1);
    }
  };

  /* Scale a 1280x720 slide node to fit a box; returns scale used. */
  PS.fitSlide = function (slideNode, boxW, boxH) {
    var scale = Math.min(boxW / PS.W, boxH / PS.H);
    slideNode.style.transform = "scale(" + scale + ")";
    slideNode.style.transformOrigin = "top left";
    return scale;
  };
})();
