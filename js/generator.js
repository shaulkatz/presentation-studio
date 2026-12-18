/* Deck generator: outline text -> designed slides with varied layouts.
   Decorative shapes are real editable elements, not baked backgrounds. */
(function () {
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
  function stagger(slide) {
    var d = 0;
    slide.elements.forEach(function (el) {
      if (el.type === "shape" && el.opacity < 0.5) { el.anim = { type: "fade", delay: 0, duration: 900 }; return; }
      el.anim.delay = d; d += 130;
      if (!el.anim.duration) el.anim.duration = 700;
    });
  }
  /* Decoration varies by slide instead of the same two corner blobs
     on every slide: alternate corner, size, and sometimes nothing
     but whitespace. One quiet shape at most. */
  var decoVariant = 0;
  function decoCorners(slide, th) {
    var v = decoVariant++ % 4;
    if (v === 0)
      S(slide, { shape: "circle", x: -210, y: -260, w: 460, h: 460, fill: th.deco, opacity: 1, anim: { type: "fade" } });
    else if (v === 1)
      S(slide, { shape: "circle", x: 1150, y: 540, w: 320, h: 320, fill: th.deco2, opacity: 1, anim: { type: "fade" } });
    else if (v === 2)
      S(slide, { shape: "rect", x: 0, y: 706, w: 1280, h: 14, fill: th.deco, opacity: 1, anim: { type: "fade" } });
    /* v === 3: clean slide, whitespace only */
  }
  function kicker(slide, th, text, x, y, align) {
    T(slide, { text: text, x: x, y: y, w: 700, h: 34, fontSize: 19, fontWeight: 800,
      color: th.kicker, align: align || "right", fontFamily: th.bodyFont, lineHeight: 1.2 });
  }
  function heading(slide, th, text, y, size, withBar) {
    var sz = size || 58;
    if (text && text.length > 52) sz = Math.min(sz, 46);
    T(slide, { text: text, x: 90, y: y, w: 1100, h: 140, fontSize: sz, fontWeight: 800,
      color: th.ink, align: "right", fontFamily: th.displayFont, lineHeight: 1.12,
      anim: { type: "rise", duration: 750 } });
    if (withBar !== false)
      S(slide, { shape: "rect", x: 1106, y: y + sz + 30, w: 84, h: 6, fill: th.accent, radius: 3,
        anim: { type: "slide", duration: 600 } });
  }

  var LAYOUTS = {
    cover: function (th, title, subtitle) {
      var s = PS.newSlide("cover");
      S(s, { shape: "circle", x: -260, y: -300, w: 640, h: 640, fill: th.deco, anim: { type: "fade", duration: 1100 } });
      S(s, { shape: "rect", x: 90, y: 640, w: 1100, h: 3, fill: th.accent, opacity: .85, anim: { type: "slide" } });
      T(s, { text: title, x: 110, y: 212, w: 1060, h: 240, fontSize: 86, fontWeight: 900,
        color: th.ink, align: "right", fontFamily: th.displayFont, lineHeight: 1.12,
        anim: { type: "rise", duration: 900 } });
      if (subtitle) T(s, { text: subtitle, x: 210, y: 486, w: 960, h: 90, fontSize: 31, fontWeight: 400,
        color: th.muted, align: "right", fontFamily: th.bodyFont, lineHeight: 1.5,
        anim: { type: "fade", duration: 900 } });
      stagger(s); return s;
    },

    section: function (th, text, index) {
      var s = PS.newSlide("section");
      decoCorners(s, th);
      T(s, { text: String(index).padStart(2, "0"), x: 60, y: 120, w: 520, h: 300, fontSize: 240,
        fontWeight: 900, color: th.deco, align: "left", fontFamily: th.displayFont, lineHeight: 1,
        anim: { type: "blur", duration: 1000 } });
      S(s, { shape: "rect", x: 1106, y: 330, w: 84, h: 6, fill: th.accent, radius: 3 });
      T(s, { text: text, x: 140, y: 356, w: 1050, h: 170, fontSize: 68, fontWeight: 800,
        color: th.ink, align: "right", fontFamily: th.displayFont, lineHeight: 1.18,
        anim: { type: "rise", duration: 800 } });
      stagger(s); return s;
    },

    /* Four genuinely different compositions, rotated so adjacent
       slides never share a template: open editorial, side panel,
       numbered list, quiet card. variant comes from the caller. */
    bullets: function (th, head, bullets, variant) {
      var s = PS.newSlide("bullets");
      var v = ((variant || 0) % 4 + 4) % 4;
      var fs = bullets.length > 5 ? 27 : bullets.length <= 2 ? 36 : 31;
      var lh = bullets.length > 5 ? 1.7 : 1.9;
      if (v === 0) {
        /* open: no card, big heading high, text low-right, whitespace */
        heading(s, th, head, 84, 62, false);
        T(s, { text: bullets.map(function (b) { return "•  " + b; }).join("\n"),
          x: 240, y: 300, w: 950, h: 340, fontSize: fs, fontWeight: 500,
          color: th.ink, align: "right", fontFamily: th.bodyFont, lineHeight: lh,
          anim: { type: "rise" } });
      } else if (v === 1) {
        /* asymmetric accent panel on the left, heading + text right */
        S(s, { shape: "rect", x: 0, y: 0, w: 300, h: 720, fill: th.deco, anim: { type: "fade" } });
        T(s, { text: head, x: 360, y: 110, w: 830, h: 170, fontSize: head.length > 40 ? 46 : 58,
          fontWeight: 800, color: th.ink, align: "right", fontFamily: th.displayFont,
          lineHeight: 1.14, anim: { type: "rise", duration: 750 } });
        T(s, { text: bullets.map(function (b) { return "•  " + b; }).join("\n"),
          x: 360, y: 330, w: 830, h: 320, fontSize: fs, fontWeight: 500,
          color: th.ink, align: "right", fontFamily: th.bodyFont, lineHeight: lh,
          anim: { type: "rise" } });
      } else if (v === 2) {
        /* Numbered editorial list. The number owns a fixed column on
           the right (1112-1190) and the text box always ends 40px
           before it, so wrapped lines can never run under the number
           in RTL or LTR. Row heights follow the estimated wrap, and
           the estimate assumes the narrower text width left after a
           photo panel is added beside the list. */
        heading(s, th, head, 76, 56, true);
        var NUM_X = 1112, NUM_W = 78, TEXT_X = 150, TEXT_RIGHT = NUM_X - 40;
        var TOP = 258, AVAILABLE = 402, GAP = bullets.length <= 3 ? 26 : 18;
        function estLines(text, size) {
          var perLine = Math.max(12, Math.floor(600 / (size * 0.52)));
          var lines = 1, used = 0;
          String(text).split(/\s+/).forEach(function (word) {
            var wlen = word.length + (used ? 1 : 0);
            if (used && used + wlen > perLine) { lines++; used = word.length; }
            else used += wlen;
          });
          return lines;
        }
        var size = 18, rows = null;
        [30, 28, 26, 24, 22, 20, 18].some(function (candidate) {
          var hs = bullets.map(function (b) {
            return estLines(b, candidate) * candidate * 1.45;
          });
          var total = hs.reduce(function (a, h) { return a + h; }, 0) +
            GAP * Math.max(0, bullets.length - 1);
          size = candidate; rows = hs;
          return total <= AVAILABLE;
        });
        var y = TOP;
        bullets.forEach(function (b, i) {
          T(s, { text: String(i + 1), role: "listNumber",
            x: NUM_X, y: y - 2, w: NUM_W, h: 54, fontSize: 42,
            fontWeight: 900, color: th.accent, align: "center",
            fontFamily: th.displayFont, lineHeight: 1, anim: { type: "fade" } });
          T(s, { text: b, role: "listText",
            x: TEXT_X, y: y + 3, w: TEXT_RIGHT - TEXT_X, h: rows[i],
            fontSize: size, fontWeight: 500, color: th.ink, align: "right",
            fontFamily: th.bodyFont, lineHeight: 1.45, anim: { type: "rise" } });
          y += rows[i] + GAP;
        });
      } else {
        /* quiet card, heading without accent bar */
        decoCorners(s, th);
        heading(s, th, head, 88, 54, false);
        S(s, { shape: "rect", x: 140, y: 262, w: 1000, h: 372, fill: th.card, radius: 18, anim: { type: "fade" } });
        T(s, { text: bullets.map(function (b) { return "•  " + b; }).join("\n"),
          x: 200, y: 296, w: 880, h: 310, fontSize: fs, fontWeight: 500,
          color: th.ink, align: "right", fontFamily: th.bodyFont, lineHeight: lh,
          anim: { type: "rise" } });
      }
      stagger(s); return s;
    },

    stat: function (th, big, caption, head) {
      var s = PS.newSlide("stat");
      decoCorners(s, th);
      if (head) kicker(s, th, head, 290, 96, "center");
      T(s, { text: big, x: 140, y: 168, w: 1000, h: 280, fontSize: 196, fontWeight: 900,
        color: th.accent, align: "center", fontFamily: th.displayFont, lineHeight: 1.05,
        anim: { type: "zoom", duration: 900 } });
      S(s, { shape: "rect", x: 598, y: 470, w: 84, h: 6, fill: th.accent, radius: 3 });
      if (caption) T(s, { text: caption, x: 240, y: 502, w: 800, h: 130, fontSize: 33, fontWeight: 500,
        color: th.ink, align: "center", fontFamily: th.bodyFont, lineHeight: 1.5,
        anim: { type: "fade", duration: 850 } });
      stagger(s); return s;
    },

    quote: function (th, text, attribution) {
      var s = PS.newSlide("quote");
      decoCorners(s, th);
      T(s, { text: "״", x: 1010, y: 40, w: 200, h: 200, fontSize: 190, fontWeight: 900,
        color: th.accent, align: "center", fontFamily: th.displayFont, lineHeight: 1,
        anim: { type: "blur", duration: 900 } });
      T(s, { text: text, x: 170, y: 238, w: 940, h: 240, fontSize: 47, fontWeight: 700,
        color: th.ink, align: "center", fontFamily: th.displayFont, lineHeight: 1.45,
        anim: { type: "rise", duration: 850 } });
      if (attribution) T(s, { text: attribution, x: 340, y: 520, w: 600, h: 50, fontSize: 24,
        fontWeight: 600, color: th.muted, align: "center", fontFamily: th.bodyFont,
        anim: { type: "fade" } });
      stagger(s); return s;
    },

    twoCol: function (th, head, left, right, variant) {
      var s = PS.newSlide("twoCol");
      heading(s, th, head, 80, 54, variant % 2 === 0);
      /* asymmetric columns; the wide side alternates by variant */
      var wideRight = (variant || 0) % 2 === 0;
      var cols = wideRight
        ? [[right, 520, 670, true], [left, 90, 390, false]]
        : [[right, 820, 370, false], [left, 90, 690, true]];
      cols.forEach(function (col) {
        var items = col[0], x = col[1], w = col[2], dominant = col[3];
        if (dominant)
          S(s, { shape: "rect", x: x, y: 246, w: w, h: 398, fill: th.card, radius: 18, anim: { type: "fade" } });
        T(s, { text: items.map(function (b) { return "•  " + b; }).join("\n"),
          x: x + 34, y: dominant ? 282 : 300, w: w - 68, h: 330, fontSize: 27, fontWeight: 500,
          color: th.ink, align: "right", fontFamily: th.bodyFont, lineHeight: 1.85,
          anim: { type: "rise" } });
      });
      stagger(s); return s;
    },

    closing: function (th, title, headingText, subText) {
      var s = PS.newSlide("closing");
      S(s, { shape: "circle", x: -220, y: 460, w: 420, h: 420, fill: th.deco, anim: { type: "fade", duration: 1100 } });
      var head = headingText || title || "דיון";
      T(s, { text: head, x: 110, y: 240, w: 1020, h: 200, fontSize: head.length > 34 ? 58 : 84,
        fontWeight: 900, color: th.ink, align: "right", fontFamily: th.displayFont,
        lineHeight: 1.15, anim: { type: "rise", duration: 900 } });
      S(s, { shape: "rect", x: 1106, y: 466, w: 84, h: 6, fill: th.accent, radius: 3 });
      if (subText) T(s, { text: subText, x: 210, y: 500, w: 920, h: 90,
        fontSize: 30, fontWeight: 500, color: th.muted, align: "right",
        fontFamily: th.bodyFont, lineHeight: 1.5, anim: { type: "fade" } });
      stagger(s); return s;
    }
  };
  PS.LAYOUTS = LAYOUTS;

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
    return deck;
  };
})();
