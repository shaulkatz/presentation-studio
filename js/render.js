/* Slide rendering — shared by editor canvas, thumbnails, presenter, print. */
(function () {
  PS.renderSlide = function (slide, deck, opts) {
    opts = opts || {};
    var root = document.createElement("div");
    root.className = "slide theme-" + (deck.theme || "cinematic") + (opts.animate ? " animating" : "");
    root.setAttribute("dir", "rtl");

    var els = slide.elements.slice().sort(function (a, b) { return a.z - b.z; });
    els.forEach(function (el) {
      var node = document.createElement("div");
      node.className = "el el-" + el.type;
      node.dataset.id = el.id;
      node.dataset.anim = (el.anim && el.anim.type) || "none";
      node.style.left = el.x + "px";
      node.style.top = el.y + "px";
      node.style.width = el.w + "px";
      node.style.height = el.h + "px";
      node.style.zIndex = el.z;
      if (opts.animate && el.anim && el.anim.type !== "none") {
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

  /* Scale a 1280x720 slide node to fit a box; returns scale used. */
  PS.fitSlide = function (slideNode, boxW, boxH) {
    var scale = Math.min(boxW / PS.W, boxH / PS.H);
    slideNode.style.transform = "scale(" + scale + ")";
    slideNode.style.transformOrigin = "top left";
    return scale;
  };
})();
