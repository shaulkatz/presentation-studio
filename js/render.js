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

  /* Labels and leader lines live INSIDE the image canvas, in the
     image's own coordinate system: chip center and anchor dot are
     fractions of the displayed image rect, and the reveal transform
     is applied to the canvas as a whole. Picture, chips, lines and
     dots therefore move together at every step and a label can
     never detach from its part. */
  function labelNodes(el, labels, currentStep) {
    var frag = document.createDocumentFragment();
    if (!labels.length) return frag;
    var svgNS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "visual-leaders");
    svg.setAttribute("viewBox", "0 0 " + el.w + " " + el.h);
    svg.setAttribute("preserveAspectRatio", "none");
    labels.forEach(function (label) {
      var g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "visual-leader reveal-item " +
        revealClass(label.revealStep, currentStep));
      g.dataset.revealStep = label.revealStep;
      var line = document.createElementNS(svgNS, "line");
      line.setAttribute("class", "visual-leader-line");
      line.dataset.labelId = label.id;
      var halo = document.createElementNS(svgNS, "circle");
      halo.setAttribute("class", "visual-leader-halo");
      halo.dataset.labelId = label.id;
      var dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("class", "visual-leader-dot");
      dot.dataset.labelId = label.id;
      g.appendChild(line);
      g.appendChild(halo);
      g.appendChild(dot);
      svg.appendChild(g);
    });
    frag.appendChild(svg);
    labels.forEach(function (label) {
      var chip = document.createElement("div");
      chip.className = "visual-label-chip reveal-item " +
        revealClass(label.revealStep, currentStep);
      chip.dataset.revealStep = label.revealStep;
      chip.dataset.labelId = label.id;
      chip.dataset.role = "visualLabel";
      chip.textContent = label.text || "";
      chip.setAttribute("dir", PS.textDir(label.text));
      chip.style.left = (label.visualRelX * 100) + "%";
      chip.style.top = (label.visualRelY * 100) + "%";
      chip.style.width = label.w + "px";
      chip.style.minHeight = label.h + "px";
      chip.style.fontSize = (label.fontSize || 24) + "px";
      chip.style.fontWeight = label.fontWeight || 800;
      chip.style.fontFamily = label.fontFamily || "";
      chip.style.color = label.color || el.labelInk || "#fff";
      chip.style.background = label.fill || el.labelFill || "#1b2130";
      chip.style.borderRadius = (label.radius || 10) + "px";
      frag.appendChild(chip);
    });
    return frag;
  }
  function revealClass(step, currentStep) {
    if (typeof step !== "number") return "reveal-active";
    return step > currentStep ? "reveal-hidden"
      : step === currentStep ? "reveal-active" : "reveal-past";
  }
  /* Position leader geometry in canvas pixels. Called once with the
     frame size, and again when the first layer loads and the canvas
     shrinks to the displayed (uncropped) image rect. */
  function layoutLeaders(canvas, el, labels, canvasW, canvasH) {
    labels.forEach(function (label) {
      var ax = label.anchorX * canvasW, ay = label.anchorY * canvasH;
      var cx = label.visualRelX * canvasW, cy = label.visualRelY * canvasH;
      /* line starts at the chip edge facing the anchor, not under it */
      var edgeX = cx + (ax >= cx ? label.w / 2 : -label.w / 2);
      canvas.querySelectorAll('[data-label-id="' + label.id + '"]')
        .forEach(function (node) {
          if (node.tagName === "line") {
            node.setAttribute("x1", edgeX); node.setAttribute("y1", cy);
            node.setAttribute("x2", ax); node.setAttribute("y2", ay);
          } else if (node.tagName === "circle") {
            node.setAttribute("cx", ax); node.setAttribute("cy", ay);
            node.setAttribute("r", node.classList.contains("visual-leader-halo") ? 13 : 7);
          }
        });
    });
    var svg = canvas.querySelector(".visual-leaders");
    if (svg) svg.setAttribute("viewBox", "0 0 " + canvasW + " " + canvasH);
  }

  function visualInner(el, currentStep, labels) {
    var plan = el.plan || { type: "hero-image", steps: [] };
    labels = labels || [];
    var wrap = document.createElement("div");
    wrap.className = "el-visual visual-" + plan.type;
    wrap.style.borderRadius = (el.radius || 0) + "px";
    if (el.bg) wrap.style.background = el.bg;
    if (el.shadow) wrap.style.boxShadow = "0 24px 48px -18px rgba(0,0,0,.42)";

    if (plan.type === "data-story") {
      var chart = document.createElement("div");
      chart.className = "visual-chart";
      chart.innerHTML = PS.chartSvg(el, currentStep + 1);
      wrap.appendChild(chart);
      return wrap;
    }
    var canvas = document.createElement("div");
    canvas.className = "visual-canvas";
    canvas.dataset.step = currentStep;
    var scale = PS.visualStepScale ? PS.visualStepScale(plan, currentStep) : 1;
    canvas.style.transform = "scale(" + scale + ")";
    wrap.appendChild(canvas);

    var layers = (el.layers && el.layers.length) ? el.layers
      : (el.src ? [el.src] : []);
    if (!layers.length) {
      var empty = document.createElement("div");
      empty.className = "visual-empty";
      empty.innerHTML = PS.iconSvg(el.icon || "gear", el.accent || undefined);
      canvas.appendChild(empty);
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
      if (i === 0) {
        /* Fit the canvas to the displayed image rect (contain):
           from here on, label fractions are image fractions. */
        var fit = function () {
          if (!img.naturalWidth) return;
          var rect = PS.visualCanvasRect
            ? PS.visualCanvasRect(el.w, el.h, img.naturalWidth, img.naturalHeight)
            : { x: 0, y: 0, w: el.w, h: el.h };
          canvas.style.left = rect.x + "px";
          canvas.style.top = rect.y + "px";
          canvas.style.width = rect.w + "px";
          canvas.style.height = rect.h + "px";
          layoutLeaders(canvas, el, labels, rect.w, rect.h);
        };
        if (img.complete && img.naturalWidth) fit();
        else img.addEventListener("load", fit);
      }
      canvas.appendChild(img);
    });
    if (plan.type === "comparison" && layers.length > 1) {
      var seam = document.createElement("div");
      seam.className = "visual-seam" + (currentStep >= 1 ? " is-visible" : "");
      canvas.appendChild(seam);
    }
    canvas.appendChild(labelNodes(el, labels, currentStep));
    layoutLeaders(canvas, el, labels, el.w, el.h);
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

    var theme = PS.THEMES[deck.theme];
    if (theme && theme.freeStyle && PS.freeThemeCssVars) {
      var vars = PS.freeThemeCssVars(theme);
      Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    }
    var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
    var labels = visual ? slide.elements.filter(function (el) {
      return el.role === "visualLabel" && typeof el.anchorX === "number";
    }) : [];
    /* Keep label element geometry synced for the editor selection
       box; the chip itself renders inside the image canvas. */
    if (visual) labels.forEach(function (el) {
      el.x = Math.round(visual.x + el.visualRelX * visual.w - el.w / 2);
      el.y = Math.round(visual.y + el.visualRelY * visual.h - el.h / 2);
    });
    var els = slide.elements.slice().sort(function (a, b) { return a.z - b.z; });
    els.forEach(function (el) {
      if (el.role === "visualLabel" && visual) return; /* drawn in canvas */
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
      } else if (el.type === "media") {
        inner.classList.add("el-media");
        inner.style.borderRadius = (el.radius || 0) + "px";
        inner.style.overflow = "hidden";
        var media = document.createElement(el.kind === "audio" ? "audio" : "video");
        media.src = el.src;
        media.controls = true;
        media.style.width = "100%"; media.style.height = "100%";
        media.style.objectFit = "contain"; media.style.background = "#000";
        inner.appendChild(media);
      } else if (el.type === "icon") {
        inner.classList.add("el-icon");
        inner.innerHTML = PS.iconSvg(el.icon, el.color || undefined);
      } else if (el.type === "chart") {
        inner.classList.add("el-chart");
        inner.innerHTML = PS.chartSvg(el);
      } else if (el.type === "visual") {
        inner.appendChild(visualInner(el,
          currentStep === Infinity
            ? PS.visualPlanStepCount(el.plan) - 1 : currentStep, labels));
      }
      node.appendChild(inner);
      root.appendChild(node);
    });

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
    var canvas = root.querySelector(".visual-canvas");
    if (canvas && slide && PS.slideVisualElement) {
      var vis = PS.slideVisualElement(slide);
      if (vis) {
        canvas.dataset.step = step;
        canvas.style.transform = "scale(" +
          (PS.visualStepScale ? PS.visualStepScale(vis.plan, step) : 1) + ")";
      }
    }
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
