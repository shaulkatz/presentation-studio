/* Deck generator: outline text -> designed slides.
   A real design system, not templates with text poured in:
   - 1280x720 stage, 96px margins, 8px spacing unit, one grid.
   - Type scale: cover 116 / section 84 / heading 66 / lead 40 /
     body 32 / small 24 / folio 15. Headlines are the heroes.
   - Every layout is a composition: chrome hairlines, ghost
     numerals, full-bleed panels, hairline rows, asymmetric zones.
   - Four art directions (see themes.js) change typography,
     decoration language and panel treatment per theme.
   Decorative shapes are real editable elements, not baked
   backgrounds, so the editor keeps working on everything. */
(function () {
  var M = 96;              /* side margin */
  var R = 1280 - M;        /* right content edge: 1184 */
  var CW = R - M;          /* content width: 1088 */
  var FOOT = 648;          /* footer hairline baseline */

  function T(slide, props) {
    var el = PS.newElement("text", props);
    el.z = slide.elements.length + 1;
    slide.elements.push(el);
    return el;
  }
  function S(slide, props) {
    var el = PS.newElement("shape", props);
    el.z = slide.elements.length + 1;
    slide.elements.push(el);
    return el;
  }
  /* Stage choreography: chrome settles first, headline rises,
     rule draws, then content cascades row by row. Elements carry
     explicit delays where it matters; stagger fills the rest. */
  function stagger(slide) {
    var d = 120;
    slide.elements.forEach(function (el) {
      if (el.anim && el.anim.delay) return;
      if (el.type === "shape" && (el.opacity < 0.6 || el.h <= 8)) {
        el.anim = { type: "fade", delay: 0, duration: 900 }; return;
      }
      el.anim.delay = d; d += 110;
      if (!el.anim.duration) el.anim.duration = 720;
    });
  }

  /* ---- text measurement estimates (Hebrew-first) ----
     One estimator drives every layout, the visual-story rail and
     the post-build layout audit, so "fits" means the same thing
     everywhere. Factor 0.53 is the average Hebrew glyph advance as
     a fraction of font size in the loaded families; bold display
     type runs wider, hence the weight adjustment. */
  function estLines(text, size, width, weight) {
    var factor = weight && weight >= 800 ? 0.57 : weight && weight >= 700 ? 0.55 : 0.53;
    var perLine = Math.max(6, Math.floor(width / (size * factor)));
    var lines = 0;
    String(text || "").split("\n").forEach(function (part) {
      var used = 0, partLines = 1;
      part.split(/\s+/).filter(Boolean).forEach(function (word) {
        var wlen = word.length + (used ? 1 : 0);
        if (used && used + wlen > perLine) {
          partLines++;
          /* a single word longer than the line wraps mid-word */
          used = word.length % perLine || perLine;
          if (word.length > perLine) partLines += Math.floor(word.length / perLine);
        } else used += wlen;
      });
      lines += partLines;
    });
    return Math.max(1, lines);
  }
  PS.estTextLines = estLines;
  PS.textBlockHeight = function (text, size, width, lineHeight, weight) {
    return Math.ceil(estLines(text, size, width, weight) * size * (lineHeight || 1.35));
  };
  /* Largest size at or below base that fits maxLines (and, when
     given, maxHeight). Never below min: unreadable type is worse
     than a tall block, and the audit reports what still overflows. */
  PS.fitFontSize = function (text, opts) {
    opts = opts || {};
    var size = opts.base || 32, min = opts.min || 18;
    var width = opts.width || 600, maxLines = opts.maxLines || 99;
    var lineHeight = opts.lineHeight || 1.35, weight = opts.weight;
    while (size > min &&
           (estLines(text, size, width, weight) > maxLines ||
            (opts.maxHeight &&
             estLines(text, size, width, weight) * size * lineHeight > opts.maxHeight)))
      size -= size > 48 ? 4 : 2;
    return Math.max(min, size);
  };
  function fitHeading(text, base, width, maxLines) {
    return PS.fitFontSize(text, { base: base, min: 34, width: width,
      maxLines: maxLines, weight: 900 });
  }
  PS.fitHeadingSize = fitHeading;

  /* ---- heading / body de-duplication ----
     A slide whose body repeats its headline says one thing twice.
     Drop bullets, step titles and captions that restate the heading
     (exact, contained, or near-identical after punctuation), keeping
     the first real point. Used by every generated layout. */
  function normText(v) {
    return String(v || "").toLowerCase()
      .replace(/[^\u0590-\u05FFa-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  }
  PS.isHeadingRepeat = function (heading, text) {
    var h = normText(heading), t = normText(text);
    if (!h || !t) return false;
    if (h === t) return true;
    var shorter = h.length < t.length ? h : t;
    var longer = h.length < t.length ? t : h;
    if (shorter.length >= 12 && longer.indexOf(shorter) >= 0 &&
        shorter.length / longer.length >= 0.72) return true;
    var hw = {}, common = 0, words = t.split(" ");
    h.split(" ").forEach(function (w) { hw[w] = true; });
    words.forEach(function (w) { if (hw[w]) common++; });
    return words.length >= 3 && common / words.length >= 0.85 &&
      common / Math.max(1, h.split(" ").length) >= 0.85;
  };
  PS.dedupeAgainstHeading = function (heading, items) {
    var seen = {};
    return (items || []).filter(function (item) {
      var key = normText(item);
      if (!key || seen[key]) return false;
      seen[key] = true;
      return !PS.isHeadingRepeat(heading, item);
    });
  };

  /* ---- chrome: the quiet furniture that makes it a system ---- */
  function chrome(slide, th, opts) {
    opts = opts || {};
    var art = th.art || {};
    /* top hairline with an accent segment anchored to the right margin */
    S(slide, { shape: "rect", x: M, y: 64, w: CW, h: 2, fill: th.hairline,
      anim: { type: "fade", delay: 0, duration: 800 } });
    S(slide, { shape: "rect", x: R - (art.ruleW || 84), y: 62, w: art.ruleW || 84, h: 6,
      fill: th.accent, radius: 3, anim: { type: "slide", delay: 60, duration: 650 } });
    if (art.decoStyle === "rules")
      S(slide, { shape: "rect", x: M, y: 72, w: CW, h: 1, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 800 } });
    if (art.decoStyle === "shapes")
      S(slide, { shape: "circle", x: M, y: 84, w: 22, h: 22, fill: th.accent2,
        anim: { type: "zoom", delay: 80, duration: 600 } });
    if (art.decoStyle === "grid")
      for (var gx = 0; gx < 5; gx++)
        S(slide, { shape: "rect", x: M + gx * 18, y: 82, w: 3, h: 18,
          fill: th.hairline, anim: { type: "fade", delay: 0, duration: 700 } });
    if (art.decoStyle === "band")
      S(slide, { shape: "rect", x: 0, y: 0, w: 1280, h: 14, fill: th.accent2,
        anim: { type: "fade", delay: 0, duration: 700 } });
    if (art.decoStyle === "frame") {
      S(slide, { shape: "rect", x: 34, y: 34, w: 1212, h: 2, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 700 } });
      S(slide, { shape: "rect", x: 34, y: 684, w: 1212, h: 2, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 700 } });
      S(slide, { shape: "rect", x: 34, y: 34, w: 2, h: 652, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 700 } });
      S(slide, { shape: "rect", x: 1244, y: 34, w: 2, h: 652, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 700 } });
    }
    if (!opts.noFooter)
      S(slide, { shape: "rect", x: M, y: FOOT, w: CW, h: 1, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 800 } });
  }
  function kicker(slide, th, text, y, x, w, align) {
    var color = PS.contrastInk ? PS.contrastInk(th.bgBase, [th.kicker], 4.5) : th.kicker;
    var width = w || CW;
    var size = PS.fitFontSize(text, { base: 20, min: 15, width: width,
      maxLines: 1, weight: 800 });
    T(slide, { text: text, role: "kicker", x: x == null ? M : x, y: y,
      w: width, h: 32, fontSize: size, fontWeight: 800, color: color,
      align: align || "right", fontFamily: th.bodyFont, lineHeight: 1.3,
      anim: { type: "fade", delay: 90, duration: 650 } });
  }
  /* Heading block anchored to the right margin. Returns bottom y. */
  function heading(slide, th, text, y, base, width) {
    var art = th.art || {};
    var w = width || CW;
    var size = fitHeading(text, Math.round((base || 66) * (art.headScale || 1)), w, 2);
    var lines = estLines(text, size, w);
    var h = Math.ceil(lines * size * 1.14);
    T(slide, { text: text, role: "heading", x: R - w, y: y, w: w, h: h + 8,
      fontSize: size, fontWeight: art.headWeight || 800, color: th.ink,
      align: "right", fontFamily: th.displayFont, lineHeight: 1.14,
      anim: { type: "rise", delay: 140, duration: 780 } });
    return y + h;
  }
  function ghostText(slide, th, text, x, y, size, color, opacity) {
    T(slide, { text: text, role: "ghost", x: x, y: y, w: size * 1.6, h: size * 1.2,
      fontSize: size, fontWeight: 900, color: color || th.ghost, align: "left",
      fontFamily: th.displayFont, lineHeight: 1, opacity: opacity == null ? 1 : opacity,
      anim: { type: "blur", delay: 0, duration: 1100 } });
  }

  /* Hairline row list: each point is its own row with a marker or
     number, separated by rules. This is the workhorse composition;
     it reads designed at any bullet count because rows, not a text
     block, carry the rhythm. */
  function rowList(slide, th, items, zone, opts) {
    opts = opts || {};
    var x = zone.x, right = zone.right, top = zone.top, bottom = zone.bottom;
    var numbered = !!opts.numbered;
    var gutter = numbered ? 116 : 44;
    var textW = right - x - gutter;
    var ink = opts.ink || th.ink;
    var sizes = opts.sizes || (items.length <= 3 ? [38, 36, 34, 32, 30, 28, 26, 24, 22, 20]
      : items.length === 4 ? [36, 34, 32, 30, 28, 26, 24, 22, 20]
      : [34, 32, 30, 28, 26, 24, 22, 20, 19]);
    var size = sizes[sizes.length - 1], rows = null, pad = 24;
    /* Shrink type, then row padding, until the rows truly fit the
       zone. The old ladder stopped at 22px and let long bullets
       spill past the footer; fitting is not optional. */
    function measure(candidate, candidatePad) {
      var hs = items.map(function (b) {
        return Math.ceil(estLines(b, candidate, textW) * candidate * 1.36);
      });
      return { hs: hs,
        total: hs.reduce(function (a, h) { return a + h + candidatePad; }, 0) };
    }
    var fitted = sizes.some(function (candidate) {
      var m = measure(candidate, 24);
      size = candidate; rows = m.hs;
      return m.total <= bottom - top;
    });
    if (!fitted) {
      [18, 15, 12].some(function (candidatePad) {
        var m = measure(size, candidatePad);
        rows = m.hs; pad = candidatePad;
        return m.total <= bottom - top;
      });
    }
    /* distribute the leftover zone as row padding, so three points
       fill the stage with the same rhythm as six */
    var textH = rows.reduce(function (a, h) { return a + h; }, 0);
    if (items.length && fitted)
      pad = Math.min(76, Math.max(24, Math.floor((bottom - top - textH) / items.length)));
    var totalH = textH + pad * items.length;
    var y = top + Math.max(0, Math.floor((bottom - top - totalH) / 2));
    items.forEach(function (b, i) {
      var rowY = y + pad / 2;
      if (numbered) {
        T(slide, { text: String(i + 1).padStart(2, "0"), role: "listNumber",
          x: right - 96, y: rowY - 4, w: 96, h: 56, fontSize: 40, fontWeight: 900,
          color: th.accent, align: "right", fontFamily: th.displayFont, lineHeight: 1,
          anim: { type: "fade", delay: 320 + i * 110, duration: 650 } });
      } else {
        S(slide, { shape: "rect", x: right - 11, y: rowY + size * 0.42, w: 11, h: 11,
          fill: th.accent, radius: 2,
          anim: { type: "zoom", delay: 320 + i * 110, duration: 550 } });
      }
      T(slide, { text: b, role: numbered ? "listText" : "rowText",
        x: x, y: rowY, w: textW, h: rows[i] + 6, fontSize: size, fontWeight: 500,
        color: ink, align: "right", fontFamily: th.bodyFont, lineHeight: 1.36,
        anim: { type: "rise", delay: 340 + i * 110, duration: 700 } });
      y += rows[i] + pad;
      if (i < items.length - 1)
        S(slide, { shape: "rect", x: x, y: y - 1, w: right - x, h: 1,
          fill: opts.lineColor || th.hairline,
          anim: { type: "fade", delay: 380 + i * 110, duration: 700 } });
    });
    return y;
  }

  var LAYOUTS = {
    cover: function (th, title, subtitle) {
      var s = PS.newSlide("cover");
      var art = th.art || {};
      /* Layered depth: an oversized ghost initial clipped by the
         left edge, behind everything. */
      var initial = (title || "מ").trim().charAt(0);
      ghostText(s, th, initial, -70, 150, 560);
      if (art.decoStyle === "shapes") {
        S(s, { shape: "circle", x: -150, y: 470, w: 380, h: 380, fill: th.deco2,
          anim: { type: "fade", delay: 0, duration: 1100 } });
        S(s, { shape: "circle", x: 1080, y: -90, w: 300, h: 300, fill: th.deco,
          anim: { type: "fade", delay: 0, duration: 1100 } });
      }
      if (art.decoStyle === "band") {
        S(s, { shape: "rect", x: 0, y: 560, w: 1280, h: 160, fill: th.accent2,
          opacity: 0.24, anim: { type: "fade", delay: 0, duration: 1100 } });
        S(s, { shape: "rect", x: 0, y: 548, w: 1280, h: 12, fill: th.accent,
          anim: { type: "slide", delay: 80, duration: 800 } });
      }
      if (art.decoStyle === "grid")
        for (var gi = 0; gi < 9; gi++)
          S(s, { shape: "rect", x: M + gi * 64, y: 120, w: 2, h: 300,
            fill: th.hairline, opacity: 0.55,
            anim: { type: "fade", delay: gi * 40, duration: 700 } });
      chrome(s, th, { noFooter: true });
      if (th.freeStyle) {
        S(s, { shape: "rect", role: "motif", x: 0, y: 0, w: 1280, h: 18,
          fill: th.accent, anim: { type: "fade", delay: 0, duration: 800 } });
        S(s, { shape: "circle", role: "motif", x: 1096, y: 84, w: 54, h: 54,
          fill: th.accent2, anim: { type: "zoom", delay: 120, duration: 700 } });
      }
      if (subtitle) kicker(s, th, subtitle, 96);
      var base = title.length <= 12 ? 196 : title.length <= 24 ? 158 : 130;
      var size = fitHeading(title, Math.round(base * (art.headScale || 1)), 1020, 3);
      /* the title block must clear the kicker zone above it */
      while (size > 56 && estLines(title, size, 1020) * size * 1.1 > 372) size -= 6;
      var lines = estLines(title, size, 1020);
      var titleH = Math.ceil(lines * size * 1.1);
      var titleY = 548 - titleH;
      S(s, { shape: "rect", x: R - (art.ruleW || 84), y: titleY - 44,
        w: art.ruleW || 84, h: 7, fill: th.accent, radius: 3,
        anim: { type: "slide", delay: 160, duration: 650 } });
      T(s, { text: title, role: "coverTitle", x: R - 1020, y: titleY, w: 1020,
        h: titleH + 10, fontSize: size, fontWeight: 900, color: th.ink,
        align: "right", fontFamily: th.displayFont, lineHeight: 1.1,
        anim: { type: "rise", delay: 220, duration: 900 } });
      S(s, { shape: "rect", x: M, y: FOOT, w: CW, h: 1, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 800 } });
      stagger(s); return s;
    },

    section: function (th, text, index) {
      var s = PS.newSlide("section");
      var art = th.art || {};
      ghostText(s, th, String(index).padStart(2, "0"), 30, 96, 360);
      if (art.decoStyle === "shapes")
        S(s, { shape: "circle", x: 1120, y: 500, w: 280, h: 280, fill: th.deco,
          anim: { type: "fade", delay: 0, duration: 1100 } });
      chrome(s, th);
      kicker(s, th, "חלק " + String(index).padStart(2, "0"), 252);
      var bottom = heading(s, th, text, 296, 84, 980);
      S(s, { shape: "rect", x: R - (art.ruleW || 84), y: bottom + 34,
        w: art.ruleW || 84, h: 7, fill: th.accent, radius: 3,
        anim: { type: "slide", delay: 420, duration: 650 } });
      stagger(s); return s;
    },

    /* Four compositions, rotated so adjacent slides never share a
       template: hairline rows, full-bleed panel, numbered rows,
       lead statement with a grid. */
    bullets: function (th, head, bullets, variant) {
      var s = PS.newSlide("bullets");
      var v = ((variant || 0) % 4 + 4) % 4;
      s.variant = v;
      bullets = PS.dedupeAgainstHeading(head, (bullets || []).filter(Boolean));
      if (v === 1) {
        /* Full-bleed panel on the left; a photo, when one arrives,
           takes the panel's place edge to edge. Text lives in the
           right zone on the same grid. */
        S(s, { shape: "rect", x: 0, y: 0, w: 400, h: 720, fill: th.panel,
          anim: { type: "fade", delay: 0, duration: 900 } });
        ghostText(s, th, (head || "מ").trim().charAt(0), 36, 430, 300, th.panelInk, 0.14);
        S(s, { shape: "rect", x: 64, y: 96, w: 64, h: 7, fill: th.accent, radius: 3,
          anim: { type: "slide", delay: 120, duration: 650 } });
        var zoneX = 496;
        var hBottom = heading(s, th, head, 104, th.freeStyle ? 72 : 60, R - zoneX);
        rowList(s, th, bullets,
          { x: zoneX, right: R, top: Math.max(300, hBottom + 56), bottom: 624 });
      } else if (v === 2) {
        chrome(s, th);
        var b2 = heading(s, th, head, 104, th.freeStyle ? 76 : 64);
        rowList(s, th, bullets,
          { x: M, right: R, top: Math.max(292, b2 + 52), bottom: 624 },
          { numbered: true });
      } else if (v === 3 && bullets.length >= 2) {
        /* Lead statement, then supporting points in a ruled grid. */
        chrome(s, th);
        var b3 = heading(s, th, head, 104, th.freeStyle ? 72 : 60);
        var lead = bullets[0], rest = bullets.slice(1, 5);
        var leadSize = fitHeading(lead, 42, 980, 2);
        var leadH = Math.ceil(estLines(lead, leadSize, 980) * leadSize * 1.3);
        var leadY = Math.max(284, b3 + 48);
        T(s, { text: lead, role: "lead", x: R - 980, y: leadY, w: 980, h: leadH + 8,
          fontSize: leadSize, fontWeight: 700, color: th.ink, align: "right",
          fontFamily: th.displayFont, lineHeight: 1.3,
          anim: { type: "rise", delay: 300, duration: 750 } });
        var gridTop = leadY + leadH + 48;
        var gridX = 496, colW = (R - gridX - 48) / 2;
        /* Measured rows, not a fixed 144px pitch: a long point gets
           a smaller size and a taller row, and the whole grid is
           scaled to end above the footer. */
        var gridBottom = 624, rowCount = Math.ceil(rest.length / 2);
        var cellSize = 28, rowHeights = [];
        while (cellSize > 19) {
          rowHeights = [];
          for (var r = 0; r < rowCount; r++) {
            var pair = rest.slice(r * 2, r * 2 + 2);
            rowHeights.push(Math.max.apply(null, pair.map(function (b) {
              return PS.textBlockHeight(b, cellSize, colW, 1.4);
            })) + 34);
          }
          if (gridTop + rowHeights.reduce(function (a, h) { return a + h; }, 0) <= gridBottom)
            break;
          cellSize -= 2;
        }
        var rowY = gridTop;
        rest.forEach(function (b, i) {
          var col = i % 2, row = Math.floor(i / 2);
          var cx = col === 0 ? R - colW : gridX;
          var cy = gridTop + rowHeights.slice(0, row)
            .reduce(function (a, h) { return a + h; }, 0);
          void rowY;
          S(s, { shape: "rect", x: cx, y: cy, w: colW, h: 2, fill: th.accent,
            anim: { type: "slide", delay: 420 + i * 110, duration: 600 } });
          T(s, { text: b, role: "rowText", x: cx, y: cy + 18, w: colW,
            h: rowHeights[row] - 26,
            fontSize: cellSize, fontWeight: 500, color: th.ink, align: "right",
            fontFamily: th.bodyFont, lineHeight: 1.4,
            anim: { type: "rise", delay: 460 + i * 110, duration: 700 } });
        });
      } else {
        chrome(s, th);
        var b0 = heading(s, th, head, 104, th.freeStyle ? 78 : 66);
        rowList(s, th, bullets,
          { x: M, right: R, top: Math.max(292, b0 + 52), bottom: 624 });
      }
      stagger(s); return s;
    },

    stat: function (th, big, caption, head) {
      var s = PS.newSlide("stat");
      chrome(s, th);
      if (head) kicker(s, th, head, 104);
      var size = fitHeading(big, 252, 860, 1);
      T(s, { text: big, role: "stat", x: R - 900, y: 196, w: 900, h: 300,
        fontSize: size, fontWeight: 900, color: th.accent, align: "right",
        fontFamily: th.displayFont, lineHeight: 1.02,
        anim: { type: "zoom", delay: 200, duration: 900 } });
      S(s, { shape: "rect", x: M, y: 528, w: CW, h: 1, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 800 } });
      if (caption) {
        var capSize = PS.fitFontSize(caption, { base: 30, min: 20, width: 760,
          maxHeight: 80, lineHeight: 1.42 });
        T(s, { text: caption, role: "caption", x: R - 760, y: 552, w: 760,
          h: 84, fontSize: capSize, fontWeight: 500, color: th.ink, align: "right",
          fontFamily: th.bodyFont, lineHeight: 1.42,
          anim: { type: "rise", delay: 480, duration: 750 } });
      }
      stagger(s); return s;
    },

    quote: function (th, text, attribution) {
      var s = PS.newSlide("quote");
      ghostText(s, th, "״", 880, -40, 420);
      chrome(s, th);
      var size = PS.fitFontSize(text, { base: 56, min: 30, width: 940,
        maxLines: 4, maxHeight: 300, lineHeight: 1.36, weight: 700 });
      var h = Math.ceil(estLines(text, size, 940, 700) * size * 1.36);
      var y = Math.max(196, Math.min(436 - h, 560 - h - (attribution ? 110 : 20)));
      T(s, { text: text, role: "quote", x: R - 940, y: y, w: 940, h: h + 10,
        fontSize: size, fontWeight: 700, color: th.ink, align: "right",
        fontFamily: th.displayFont, lineHeight: 1.36,
        anim: { type: "rise", delay: 220, duration: 850 } });
      if (attribution) {
        S(s, { shape: "rect", x: R - 64, y: y + h + 44, w: 64, h: 5,
          fill: th.accent, radius: 2, anim: { type: "slide", delay: 520, duration: 600 } });
        T(s, { text: attribution, role: "caption", x: R - 640, y: y + h + 66, w: 640,
          h: 44, fontSize: 24, fontWeight: 600, color: th.muted, align: "right",
          fontFamily: th.bodyFont, lineHeight: 1.4,
          anim: { type: "fade", delay: 580, duration: 700 } });
      }
      stagger(s); return s;
    },

    twoCol: function (th, head, left, right, variant) {
      var s = PS.newSlide("twoCol");
      s.variant = ((variant || 0) % 2 + 2) % 2;
      chrome(s, th);
      var b = heading(s, th, head, 104, 60);
      var top = Math.max(292, b + 52);
      /* Asymmetric columns; the dominant side sits on a full panel
         that bleeds to the footer, the other stays open. The wide
         side alternates so comparisons do not repeat a template. */
      var wideRight = s.variant === 0;
      var cols = wideRight
        ? [{ items: right, x: 560, w: R - 560, dominant: true },
           { items: left, x: M, w: 400, dominant: false }]
        : [{ items: right, x: 880, w: R - 880, dominant: false },
           { items: left, x: M, w: 720, dominant: true }];
      cols.forEach(function (col) {
        if (col.dominant) {
          S(s, { shape: "rect", x: col.x - 40, y: top - 36, w: col.w + 80,
            h: 720 - (top - 36), fill: th.panel,
            anim: { type: "fade", delay: 60, duration: 850 } });
          S(s, { shape: "rect", x: col.x + col.w - 64, y: top - 36, w: 64, h: 7,
            fill: th.accent, anim: { type: "slide", delay: 200, duration: 600 } });
        }
        rowList(s, th, col.items,
          { x: col.x, right: col.x + col.w, top: top, bottom: 624 },
          { sizes: [29, 27, 25, 23, 21],
            ink: col.dominant
              ? (PS.contrastInk ? PS.contrastInk(th.panel, [th.panelInk], 4.5) : th.panelInk)
              : th.ink,
            lineColor: col.dominant
              ? (PS.contrastRatio && PS.contrastRatio("#ffffff", th.panel) >= 3
                  ? "rgba(255,255,255,.25)" : "rgba(23,19,16,.28)")
              : th.hairline });
      });
      stagger(s); return s;
    },

    chart: function (th, head, chartData, chartType) {
      var s = PS.newSlide("chart");
      chrome(s, th);
      var b = heading(s, th, head, 104, 60);
      var top = Math.max(268, b + 40);
      s.elements.push(PS.newElement("chart", {
        chartType: chartType || "bar", chartTitle: "", chartData: chartData || [],
        color: th.ink, accent: th.accent,
        x: 176, y: top, w: 928, h: 640 - top, z: s.elements.length + 1,
        anim: { type: "rise", delay: 320, duration: 850 }
      }));
      stagger(s); return s;
    },

    closing: function (th, title, headingText, subText) {
      var s = PS.newSlide("closing");
      var art = th.art || {};
      ghostText(s, th, (headingText || title || "מ").trim().charAt(0), -60, 240, 520);
      if (art.decoStyle === "shapes")
        S(s, { shape: "circle", x: 1060, y: -120, w: 340, h: 340, fill: th.deco,
          anim: { type: "fade", delay: 0, duration: 1100 } });
      chrome(s, th, { noFooter: true });
      if (th.freeStyle)
        S(s, { shape: "rect", role: "motif", x: 0, y: 702, w: 1280, h: 18,
          fill: th.accent, anim: { type: "fade", delay: 0, duration: 800 } });
      var head = headingText || title || "דיון";
      var base = head.length <= 12 ? 164 : head.length <= 24 ? 136 : 112;
      var size = fitHeading(head, Math.round(base * (art.headScale || 1)), 1000, 3);
      var h = Math.ceil(estLines(head, size, 1000) * size * 1.12);
      var y = 500 - h;
      S(s, { shape: "rect", x: R - (art.ruleW || 84), y: y - 42,
        w: art.ruleW || 84, h: 7, fill: th.accent, radius: 3,
        anim: { type: "slide", delay: 160, duration: 650 } });
      T(s, { text: head, role: "coverTitle", x: R - 1000, y: y, w: 1000, h: h + 10,
        fontSize: size, fontWeight: 900, color: th.ink, align: "right",
        fontFamily: th.displayFont, lineHeight: 1.12,
        anim: { type: "rise", delay: 220, duration: 900 } });
      if (subText) {
        var subSize = PS.fitFontSize(subText, { base: 30, min: 20, width: 820,
          maxHeight: 96, lineHeight: 1.45 });
        T(s, { text: subText, role: "caption", x: R - 820, y: 528, w: 820,
          h: 100, fontSize: subSize, fontWeight: 500, color: th.muted, align: "right",
          fontFamily: th.bodyFont, lineHeight: 1.45,
          anim: { type: "fade", delay: 520, duration: 800 } });
      }
      S(s, { shape: "rect", x: M, y: FOOT, w: CW, h: 1, fill: th.hairline,
        anim: { type: "fade", delay: 0, duration: 800 } });
      stagger(s); return s;
    }
  };
  PS.LAYOUTS = LAYOUTS;
  PS.GRID = { M: M, R: R, CW: CW, FOOT: FOOT };

  /* ---- automatic layout audit + repair ----
     Generated slides are checked before they reach the user:
     estimated text height against its box, text boxes overlapping
     other text, and anything spilling off the stage. Repair is
     conservative and deterministic: shrink type to fit its box
     (never below a readable floor per role), grow a box into free
     space below it, clamp text back on stage, and nudge overlapping
     blocks apart when there is room. Ghost/decorative elements and
     deliberate full-bleed panels are exempt. User-edited decks are
     never repaired on load; this runs only on generation. */
  var ROLE_MIN_SIZE = { heading: 32, coverTitle: 40, quote: 28, stat: 60,
    lead: 26, kicker: 14, visualLabel: 16, stepTitle: 18, stepCaption: 15,
    caption: 18, credit: 12 };
  function textPad(el) { return el.role === "visualLabel" ? 34 : 4; }
  function neededHeight(el) {
    return PS.textBlockHeight(el.text, el.fontSize || 24,
      Math.max(40, el.w - textPad(el)), el.lineHeight || 1.35, el.fontWeight);
  }
  function isExempt(el) {
    return el.role === "ghost" || el.opacity != null && el.opacity < 0.35;
  }
  PS.auditSlideLayout = function (slide) {
    var issues = [];
    var texts = (slide.elements || []).filter(function (el) {
      return el.type === "text" && el.text && !isExempt(el);
    });
    texts.forEach(function (el) {
      var need = neededHeight(el);
      if (need > el.h + 6)
        issues.push({ kind: "text-overflow", role: el.role || "text",
          text: String(el.text).slice(0, 40), need: need, have: el.h });
      if (el.x < -2 || el.y < -2 || el.x + el.w > 1282 || el.y + el.h > 722)
        issues.push({ kind: "off-stage", role: el.role || "text",
          text: String(el.text).slice(0, 40) });
    });
    for (var i = 0; i < texts.length; i++)
      for (var j = i + 1; j < texts.length; j++) {
        var a = texts[i], b = texts[j];
        if (typeof a.revealStep === "number" && typeof b.revealStep === "number" &&
            a.revealStep !== b.revealStep) continue;
        var ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        var oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 24 && oy > 10)
          issues.push({ kind: "text-overlap",
            role: (a.role || "text") + "/" + (b.role || "text"),
            text: String(a.text).slice(0, 24) + " <> " + String(b.text).slice(0, 24) });
      }
    return issues;
  };
  PS.repairSlideLayout = function (slide) {
    var texts = (slide.elements || []).filter(function (el) {
      return el.type === "text" && el.text && !isExempt(el);
    });
    texts.forEach(function (el) {
      /* clamp on stage */
      if (el.w <= 1264) el.x = Math.max(8, Math.min(1272 - el.w, el.x));
      if (el.h <= 704) el.y = Math.max(8, Math.min(712 - el.h, el.y));
      var need = neededHeight(el);
      if (need <= el.h + 4) return;
      /* grow into free space below before shrinking type */
      var limit = 712;
      texts.forEach(function (other) {
        if (other === el) return;
        var ox = Math.min(el.x + el.w, other.x + other.w) - Math.max(el.x, other.x);
        if (ox > 24 && other.y >= el.y + el.h - 4)
          limit = Math.min(limit, other.y - 6);
      });
      if (el.y + need <= limit) { el.h = need + 4; return; }
      var min = ROLE_MIN_SIZE[el.role] || 18;
      el.fontSize = PS.fitFontSize(el.text, {
        base: el.fontSize || 24, min: min, width: Math.max(40, el.w - textPad(el)),
        maxHeight: Math.max(24, Math.min(el.h, limit - el.y)),
        lineHeight: el.lineHeight || 1.35, weight: el.fontWeight });
      el.h = Math.max(el.h, Math.min(neededHeight(el) + 4, limit - el.y));
    });
    /* de-overlap: push the lower block down when the stage allows */
    var sorted = texts.slice().sort(function (a, b) { return a.y - b.y; });
    for (var i = 0; i < sorted.length; i++)
      for (var j = i + 1; j < sorted.length; j++) {
        var a = sorted[i], b = sorted[j];
        if (typeof a.revealStep === "number" && typeof b.revealStep === "number" &&
            a.revealStep !== b.revealStep) continue;
        var ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        var oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 24 && oy > 10 && b.y + oy + 8 + b.h <= 712) b.y += oy + 8;
      }
    return slide;
  };
  PS.repairDeckLayout = function (deck) {
    (deck.slides || []).forEach(function (slide) { PS.repairSlideLayout(slide); });
    return deck;
  };

  function isStatLine(line) {
    return /^[\d][\d,\.]*\s*(%|אחוז|x|×|₪|\$|מיליון|מיליארד|אלף)?$/.test(line.trim()) ||
           /^\d+\s*(%|אחוז)/.test(line.trim());
  }

  /* Free-form paragraph (no bullets / blank-line structure):
     split into sentences, then clauses, so it becomes readable
     content slides instead of one giant section slide. */
  function splitFreeText(text) {
    var clean = text.replace(/\s+/g, " ").trim();
    var sentences = clean.match(/[^.!?׃]+[.!?׃]?/g) || [clean];
    var parts = [];
    sentences.forEach(function (sentence) {
      sentence = sentence.trim();
      if (!sentence) return;
      if (sentence.length <= 110) { parts.push(sentence); return; }
      sentence.split(/[,;]/).forEach(function (clause) {
        clause = clause.trim();
        if (clause) parts.push(clause);
      });
    });
    return parts.filter(Boolean);
  }

  function isFreeTextOutline(outline) {
    var text = (outline || "").trim();
    if (!text) return false;
    if (/\n\s*\n/.test(text)) return false;
    var lines = text.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var hasBullets = lines.some(function (l) { return /^[-•*]\s+/.test(l) || /^\d+[.)]\s+/.test(l); });
    if (hasBullets) return false;
    if (/^[״"“]/.test(text) || isStatLine(lines[0])) return false;
    if (/^(תודה|שאלות|thank)/i.test(text)) return false;
    var sentences = splitFreeText(text);
    return sentences.length >= 2 || text.length > 140;
  }

  PS.generateDeck = function (title, subtitle, outline, themeKey) {
    var th = PS.THEMES[themeKey] || PS.THEMES.cinematic;
    var deck = PS.newDeck(title || "מצגת חדשה", themeKey);
    deck.slides.push(LAYOUTS.cover(th, title || "מצגת חדשה", subtitle));

    if (isFreeTextOutline(outline)) {
      var parts = splitFreeText(outline);
      var perSlide = 3;
      var chunks = Math.ceil(parts.length / perSlide);
      for (var ci = 0; ci < chunks; ci++) {
        var head = chunks > 1
          ? (title || "המשך") + ", חלק " + (ci + 1)
          : (title || "המשך");
        deck.slides.push(LAYOUTS.bullets(th, head, parts.slice(ci * perSlide, (ci + 1) * perSlide), ci));
      }
      deck.slides.push(LAYOUTS.closing(th, title));
      if (PS.repairDeckLayout) PS.repairDeckLayout(deck);
      return deck;
    }

    var blocks = (outline || "").split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean);
    var sectionIdx = 0, variant = 0;
    var sawClosing = false;

    blocks.forEach(function (block, bi) {
      var lines = block.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      var bullets = [], head = null;
      lines.forEach(function (line) {
        var m = line.match(/^[-•*]\s+(.*)$/) || line.match(/^\d+[.)]\s+(.*)$/);
        if (m) bullets.push(m[1]);
        else if (head === null) head = line;
        else bullets.push(line);
      });
      var isLast = bi === blocks.length - 1;

      if (head && /^(תודה|שאלות|thank)/i.test(head) && bullets.length === 0) {
        deck.slides.push(LAYOUTS.closing(th, title, head, title)); sawClosing = true; return;
      }
      if (head && /^[״"“]/.test(head)) {
        var attr = bullets.length ? bullets[bullets.length - 1] : "";
        var q = head.replace(/^[״"“]\s*/, "").replace(/[״"”]\s*$/, "");
        deck.slides.push(LAYOUTS.quote(th, q, attr)); return;
      }
      if (head && isStatLine(head) && bullets.length <= 2) {
        deck.slides.push(LAYOUTS.stat(th, head, bullets.join("\n"), "")); return;
      }
      if (bullets.length === 1 && isStatLine(bullets[0])) {
        deck.slides.push(LAYOUTS.stat(th, bullets[0], "", head)); return;
      }
      if (bullets.length === 0 && head) {
        sectionIdx++;
        deck.slides.push(LAYOUTS.section(th, head, sectionIdx)); return;
      }
      if (!head) { head = title || "המשך"; }
      var totalChars = bullets.join("").length;
      if (bullets.length >= 5 || totalChars > 430) {
        var mid = Math.ceil(bullets.length / 2);
        deck.slides.push(LAYOUTS.twoCol(th, head, bullets.slice(mid), bullets.slice(0, mid), variant++));
      } else {
        deck.slides.push(LAYOUTS.bullets(th, head, bullets, variant++));
      }
      void isLast;
    });

    if (!sawClosing) deck.slides.push(LAYOUTS.closing(th, title));
    if (PS.repairDeckLayout) PS.repairDeckLayout(deck);
    return deck;
  };
})();
