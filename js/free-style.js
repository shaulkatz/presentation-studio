/* Free-hand art direction.
 *
 * In "יד חופשית" mode the outline model invents a one-off visual
 * identity for this specific deck (palette, typography, material,
 * composition, illustration medium, recurring motif) from the topic
 * and audience, and returns it as a structured styleBrief. The brief
 * is normalized here into a real theme object with the same shape as
 * the fixed themes in themes.js, so every layout, label and
 * illustration prompt downstream consumes it without special cases.
 * Contrast is enforced mechanically: a beautiful palette that cannot
 * be read is corrected, not shipped.
 *
 * The brief is stored on the deck (deck.styleBrief) and re-registered
 * as a theme on load, so a free-hand deck keeps its identity across
 * autosave, JSON export and the standalone HTML export. */
(function () {
  PS.STYLE_MODES = [
    { value: "free", label: "יד חופשית",
      description: "המערכת ממציאה כיוון אמנותי ייחודי למצגת הזו לפי הנושא והקהל: פלטה, טיפוגרפיה, חומריות וסגנון איור משלה. בלי ערכה קבועה מראש." },
    { value: "fixed", label: "סגנון קבוע",
      description: "בוחרים אחת מערכות העיצוב הקיימות, והמצגת נבנית בדיוק בשפה שלה." }
  ];
  PS.DEFAULT_STYLE_MODE = "free";
  PS.normalizeStyleMode = function (value) {
    return value === "fixed" ? "fixed" : "free";
  };

  /* Typography choices the model may pick. Only families already
     loaded by index.html, so a brief can never name a font that
     silently falls back to a default. */
  var DISPLAY_FONTS = {
    serif: "'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif",
    editorial: "'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif",
    grotesque: "'Rubik','Heebo','Noto Sans Hebrew',sans-serif",
    humanist: "'Heebo','Assistant','Noto Sans Hebrew',sans-serif",
    rounded: "'Rubik','Assistant','Noto Sans Hebrew',sans-serif"
  };
  var BODY_FONTS = {
    humanist: "'Heebo','Assistant','Noto Sans Hebrew',sans-serif",
    grotesque: "'Rubik','Heebo','Noto Sans Hebrew',sans-serif",
    editorial: "'Assistant','Heebo','Noto Sans Hebrew',sans-serif",
    serif: "'Assistant','Heebo','Noto Sans Hebrew',sans-serif",
    rounded: "'Assistant','Rubik','Noto Sans Hebrew',sans-serif"
  };
  PS.FREE_STYLE_FONT_CHOICES = Object.keys(DISPLAY_FONTS);

  function clean(v, max) {
    var s = PS.cleanAiText ? PS.cleanAiText(v) : String(v == null ? "" : v).trim();
    return max ? s.slice(0, max) : s;
  }
  function hex(v) {
    var m = String(v == null ? "" : v).trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return "";
    var h = m[1].toLowerCase();
    if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
    return "#" + h;
  }
  function rgbOf(color) {
    var h = hex(color);
    if (!h) return null;
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16),
            parseInt(h.slice(5, 7), 16)];
  }
  function rgba(color, alpha) {
    var rgb = rgbOf(color);
    if (!rgb) return color;
    return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + alpha + ")";
  }
  PS.hexToRgba = rgba;
  function isLight(color) {
    var rgb = rgbOf(color);
    if (!rgb) return false;
    return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.58;
  }
  function clamp(n, lo, hi, fallback) {
    n = parseFloat(n);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }
  function pick(value, allowed, fallback) {
    value = String(value || "").trim().toLowerCase();
    return allowed.indexOf(value) >= 0 ? value : fallback;
  }

  /* A brief the model failed to return (compact recovery, weak
     output) still produces a coherent, visibly distinct deck.
     The old fallback was a near-clone of the cinematic fixed theme
     (dark navy, gold, serif), so a free-hand deck whose brief was
     missing or copied looked exactly like the fixed theme and the
     user rightly said there was no free style. Now the fallback
     identity is picked deterministically from the deck's own title
     and visual style, from identities that differ in lightness,
     hue, typography and decoration. */
  function seedHash(text) {
    var h = 5381, str = String(text || "");
    for (var i = 0; i < str.length; i++)
      h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h;
  }
  PS.styleSeedHash = seedHash;
  var FALLBACK_IDENTITIES = [
    { name: "נייר חם ודיו", display: "editorial", body: "editorial",
      palette: { background: "#f4ead8", surface: "#e9dcc2", ink: "#2a1e12",
                 muted: "#6b5636", accent: "#47624f", accent2: "#b4502a" },
      material: "warm laid paper, letterpress ink, one rust-red stamp",
      composition: "editorial columns with ruled margins and folios",
      illustrationStyle: "woodcut-inspired editorial illustration, warm paper tones" },
    { name: "מעבדה בהירה", display: "grotesque", body: "humanist",
      palette: { background: "#eef4f1", surface: "#dbe8e0", ink: "#12312a",
                 muted: "#46645a", accent: "#274690", accent2: "#d97b2f" },
      material: "frosted glass, brushed aluminium, measured grid paper",
      composition: "technical grid, measured diagrams, generous white space",
      illustrationStyle: "precise technical illustration on pale green-grey" },
    { name: "לילה ירוק", display: "grotesque", body: "humanist",
      palette: { background: "#10231c", surface: "#1a362b", ink: "#eef3df",
                 muted: "#a9bfa4", accent: "#e2703a", accent2: "#5fae8d" },
      material: "deep green enamel, brass fittings, chalk marks",
      composition: "bold poster blocks, one dominant shape per slide",
      illustrationStyle: "poster-like illustration, deep green and brass" },
    { name: "חול וים", display: "humanist", body: "humanist",
      palette: { background: "#f2ede2", surface: "#e2d8c4", ink: "#1d2f38",
                 muted: "#5d6d72", accent: "#7a4a21", accent2: "#16697a" },
      material: "sand, weathered wood, sea-glass blue",
      composition: "open horizon composition, calm bands of colour",
      illustrationStyle: "soft gouache illustration, sand and sea palette" },
    { name: "פחם וכתום", display: "grotesque", body: "grotesque",
      palette: { background: "#1c1a17", surface: "#2b2721", ink: "#f7f1e3",
                 muted: "#c4b9a4", accent: "#e2703a", accent2: "#8fae94" },
      material: "charcoal, burnt orange enamel, rough concrete",
      composition: "industrial poster, heavy blocks, sharp angles",
      illustrationStyle: "bold screen-print illustration, charcoal and orange" },
    { name: "שזיף ושמנת", display: "serif", body: "humanist",
      palette: { background: "#f7f0e6", surface: "#ead9c8", ink: "#38202e",
                 muted: "#75586a", accent: "#7d2e4f", accent2: "#b07d2b" },
      material: "cream linen, plum ink, gilt edge",
      composition: "quiet editorial spread, centred titles, fine rules",
      illustrationStyle: "elegant ink and wash illustration, plum and cream" }
  ];
  function fallbackBrief(data) {
    var style = String((data && data.visualStyle) || "").trim();
    var seed = seedHash(((data && data.title) || "") + "|" + style + "|" +
      ((data && data.subtitle) || ""));
    var id = FALLBACK_IDENTITIES[seed % FALLBACK_IDENTITIES.length];
    return {
      name: id.name,
      concept: "שפה חזותית שנבנתה לנושא המצגת, עם פלטה אחת עקבית ואיורים באותו חומר.",
      palette: { background: id.palette.background, surface: id.palette.surface,
                 ink: id.palette.ink, muted: id.palette.muted,
                 accent: id.palette.accent, accent2: id.palette.accent2 },
      typography: { display: id.display, body: id.body, headlineWeight: 900,
                    headlineScale: 1.22, tracking: "tight" },
      material: id.material,
      composition: id.composition,
      illustrationStyle: style || id.illustrationStyle,
      motif: "one recurring subject-derived shape, used sparingly",
      layoutEnergy: "poster",
      avoid: ["purple-indigo gradients", "glass panels", "pill labels",
              "generic geometric blobs", "sparkles"]
    };
  }

  /* Normalize whatever the model returned into a complete, safe
     brief. Every field is validated; colors must be hex, fonts must
     be from the loaded set, scales are clamped. */
  PS.normalizeStyleBrief = function (raw, data) {
    var fb = fallbackBrief(data || {});
    raw = (raw && typeof raw === "object") ? raw : {};
    var p = (raw.palette && typeof raw.palette === "object") ? raw.palette : {};
    var t = (raw.typography && typeof raw.typography === "object") ? raw.typography : {};
    var brief = {
      name: clean(raw.name, 48) || fb.name,
      concept: clean(raw.concept, 320) || fb.concept,
      palette: {
        background: hex(p.background) || fb.palette.background,
        surface: hex(p.surface) || fb.palette.surface,
        ink: hex(p.ink) || fb.palette.ink,
        muted: hex(p.muted) || fb.palette.muted,
        accent: hex(p.accent) || fb.palette.accent,
        accent2: hex(p.accent2) || fb.palette.accent2
      },
      typography: {
        display: pick(t.display, PS.FREE_STYLE_FONT_CHOICES, fb.typography.display),
        body: pick(t.body, PS.FREE_STYLE_FONT_CHOICES, fb.typography.body),
        headlineWeight: Math.round(clamp(t.headlineWeight, 700, 900, 900) / 100) * 100,
        headlineScale: clamp(t.headlineScale, 0.95, 1.5, 1.22),
        tracking: pick(t.tracking, ["tight", "normal", "wide"], "tight")
      },
      material: clean(raw.material, 240) || fb.material,
      composition: clean(raw.composition, 240) || fb.composition,
      illustrationStyle: clean(raw.illustrationStyle, 320) || fb.illustrationStyle,
      motif: clean(raw.motif, 200) || fb.motif,
      layoutEnergy: pick(raw.layoutEnergy,
        ["poster", "bleed", "editorial", "technical"], fb.layoutEnergy || "poster"),
      avoid: (Array.isArray(raw.avoid) ? raw.avoid : fb.avoid)
        .map(function (a) { return clean(a, 80); }).filter(Boolean).slice(0, 8)
    };
    if (!brief.avoid.length) brief.avoid = fb.avoid;
    return brief;
  };

  function decoStyleFor(brief) {
    var text = (brief.composition + " " + brief.material + " " +
      brief.concept).toLowerCase();
    if (/grid|blueprint|technical|measured|diagram|laboratory|lab\b/.test(text)) return "grid";
    if (/band|stripe|horizon|layered bands|colour blocks|color blocks/.test(text)) return "band";
    if (/frame|border|poster frame|gallery/.test(text)) return "frame";
    if (/rule|column|newspaper|magazine|editorial|print|paper|linen/.test(text)) return "rules";
    if (/shape|circle|bold block|poster|playful|enamel|screen-print/.test(text)) return "shapes";
    return "ghost";
  }
  function panelStyleFor(brief) {
    var text = (brief.material + " " + brief.composition).toLowerCase();
    if (/ink|letterpress|stamp|plum|editorial/.test(text)) return "ink";
    if (/poster|enamel|block|bold|screen-print|industrial/.test(text)) return "block";
    return "deep";
  }
  function radiusFor(brief) {
    var text = (brief.material + " " + brief.composition).toLowerCase();
    if (/sharp|cut|angular|steel|stone|concrete|technical/.test(text)) return 3;
    if (/soft|rounded|clay|felt|warm|organic/.test(text)) return 18;
    return 9;
  }

  /* ---------- visible distinctness from the fixed themes ----------
     A free-hand brief that lands on (or copies) a fixed theme's
     palette is not a free style, whatever the brief text says.
     Models copy example palettes and default to dark-navy-plus-gold,
     so distinctness is enforced mechanically here: measure the
     palette against every fixed theme, and when it is a near-clone,
     rotate the hues by a deterministic angle derived from the
     brief itself. Lightness and contrast survive the rotation;
     the identity becomes visibly its own. */
  function rgbDist(a, b) {
    var ra = rgbOf(a), rb = rgbOf(b);
    if (!ra || !rb) return 999;
    return Math.sqrt(Math.pow(ra[0] - rb[0], 2) +
      Math.pow(ra[1] - rb[1], 2) + Math.pow(ra[2] - rb[2], 2));
  }
  function hslOf(color) {
    var rgb = rgbOf(color);
    if (!rgb) return [0, 0, 0];
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2, h = 0, sat = 0;
    if (max !== min) {
      var d = max - min;
      sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return [h, sat, l];
  }
  function hexOfHsl(h, sat, l) {
    h = ((h % 360) + 360) % 360;
    var c = (1 - Math.abs(2 * l - 1)) * sat;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    function part(v) {
      var n = Math.round((v + m) * 255).toString(16);
      return n.length === 1 ? "0" + n : n;
    }
    return "#" + part(r) + part(g) + part(b);
  }
  function rotateHue(color, degrees, satBoost) {
    var hsl = hslOf(color);
    if (hsl[1] < 0.04) return color; /* near-grey: nothing to rotate */
    return hexOfHsl(hsl[0] + degrees,
      Math.min(0.45, hsl[1] * (satBoost || 1)), hsl[2]);
  }
  /* How close is this palette to the nearest fixed theme? A clone
     needs BOTH background and accent close; sharing only a dark
     background with a different accent already reads different. */
  PS.freeStyleDistinctness = function (palette) {
    var best = { distinct: true, nearest: "", bgDist: 999, accentDist: 999 };
    Object.keys(PS.THEMES || {}).forEach(function (key) {
      var th = PS.THEMES[key];
      if (!th || th.freeStyle) return;
      var bgD = rgbDist(palette.background, th.bgBase);
      var acD = rgbDist(palette.accent, th.accent);
      if (bgD + acD < best.bgDist + best.accentDist)
        best = { distinct: !(bgD < 30 && acD < 45), nearest: key,
                 bgDist: Math.round(bgD), accentDist: Math.round(acD) };
    });
    return best;
  };
  function ensureDistinctPalette(brief) {
    var check = PS.freeStyleDistinctness(brief.palette);
    if (check.distinct) return brief;
    var seed = seedHash(brief.name + "|" + brief.concept + "|" +
      brief.material + "|" + brief.motif);
    var original = {};
    Object.keys(brief.palette).forEach(function (k) {
      original[k] = brief.palette[k];
    });
    /* Try rotations (seeded order) and keep the first that is
       distinct, else the one furthest from every fixed theme.
       Light palettes need this: all pale backgrounds are close to
       each other, so the accent has to move far enough. */
    var best = null;
    for (var t = 0; t < 12; t++) {
      /* smallest rotation that escapes the clone first: a tasteful
         shift, not the furthest possible hue */
      var angle = (40 + (seed % 3) * 15 + t * 35) % 360;
      var candidate = {};
      Object.keys(original).forEach(function (k) {
        candidate[k] = rotateHue(original[k], angle, 1.15);
      });
      var c = PS.freeStyleDistinctness(candidate);
      var score = Math.min(c.bgDist, 120) + Math.min(c.accentDist, 160);
      if (!best || score > best.score)
        best = { palette: candidate, angle: angle, score: score, check: c };
      if (c.distinct) break;
    }
    brief.palette = best.palette;
    brief.distinctnessFix = { from: check.nearest, angle: best.angle };
    return brief;
  }

  /* Brief -> theme object with exactly the shape layouts consume.
     Contrast guards run here, once, so no layout has to re-check:
     body ink clears 4.5:1 on the background, accents clear 3:1 for
     large elements, panel ink clears 4.5:1 on the surface. */
  PS.themeFromStyleBrief = function (rawBrief, data) {
    var brief = ensureDistinctPalette(PS.normalizeStyleBrief(rawBrief, data));
    var p = brief.palette;
    var bg = p.background;
    var ink = PS.contrastInk ? PS.contrastInk(bg, [p.ink], 4.5) : p.ink;
    var accent = PS.contrastInk ? PS.contrastInk(bg, [p.accent, p.accent2], 3) : p.accent;
    var accent2 = PS.contrastInk ? PS.contrastInk(bg, [p.accent2, p.accent], 3) : p.accent2;
    var panel = p.surface;
    var panelInk = PS.contrastInk ? PS.contrastInk(panel, [p.ink, ink], 4.5) : ink;
    var muted = PS.contrastMuted ? PS.contrastMuted(bg, rgba(ink, 0.72), bg)
      : rgba(ink, 0.72);
    if (p.muted && PS.contrastRatio && PS.contrastRatio(p.muted, bg) >= 4.5)
      muted = p.muted;
    var light = isLight(bg);
    return {
      name: brief.name,
      freeStyle: true,
      styleBrief: brief,
      bgBase: bg,
      ink: ink,
      muted: muted,
      faint: rgba(ink, 0.44),
      accent: accent,
      accent2: accent2,
      deco: rgba(accent, 0.14),
      deco2: rgba(accent2, 0.13),
      card: panel,
      panel: panel,
      panelInk: panelInk,
      hairline: rgba(ink, 0.24),
      ghost: rgba(ink, 0.08),
      scrim: light ? "rgba(20,18,14,.52)" : "rgba(6,8,12,.60)",
      displayFont: DISPLAY_FONTS[brief.typography.display],
      bodyFont: BODY_FONTS[brief.typography.body],
      kicker: PS.contrastInk ? PS.contrastInk(bg, [accent], 4.5) : accent,
      art: {
        headScale: brief.typography.headlineScale,
        headWeight: brief.typography.headlineWeight,
        panelStyle: panelStyleFor(brief),
        decoStyle: decoStyleFor(brief),
        radius: radiusFor(brief),
        ruleW: brief.typography.tracking === "wide" ? 120
          : brief.typography.tracking === "tight" ? 84 : 100,
        layoutEnergy: brief.layoutEnergy || "poster",
        /* deterministic composition rotation offset from the brief
           itself, so two decks do not start on the same layout */
        seed: seedHash(brief.name + "|" + brief.concept + "|" +
          brief.motif + "|" + (brief.layoutEnergy || "")) % 4
      }
    };
  };

  /* Deterministic key from the brief itself, so reloading a saved
     deck re-registers the identical theme instead of minting a new
     one every time. */
  function briefKey(brief) {
    var seed = JSON.stringify(brief);
    var hash = 5381;
    for (var i = 0; i < seed.length; i++)
      hash = ((hash << 5) + hash + seed.charCodeAt(i)) >>> 0;
    return "free-" + hash.toString(36);
  }
  PS.registerFreeTheme = function (rawBrief, data) {
    var theme = PS.themeFromStyleBrief(rawBrief, data);
    var key = briefKey(theme.styleBrief);
    PS.THEMES[key] = theme;
    return { key: key, theme: theme, brief: theme.styleBrief };
  };
  PS.isFreeThemeKey = function (key) {
    return !!(key && PS.THEMES[key] && PS.THEMES[key].freeStyle);
  };

  /* CSS variables for the slide root. Fixed themes carry theirs in
     deck.css; a free-hand theme exists only as data, so render.js
     and the standalone exporter paint the background from the brief:
     a soft light source in the accent, the base color, and a deeper
     floor. No purple-indigo gradient, no glass. */
  PS.freeThemeCssVars = function (theme) {
    if (!theme) return {};
    var deco = theme.art && theme.art.decoStyle;
    var base = "linear-gradient(168deg, " + theme.card + " 0%, " +
      theme.bgBase + " 55%, " + theme.bgBase + " 100%)";
    var bg;
    if (deco === "grid")
      bg = "repeating-linear-gradient(0deg, " + rgba(theme.ink, 0.055) +
        " 0 1px, rgba(0,0,0,0) 1px 56px), repeating-linear-gradient(90deg, " +
        rgba(theme.ink, 0.055) + " 0 1px, rgba(0,0,0,0) 1px 56px), " + base;
    else if (deco === "band")
      bg = "linear-gradient(180deg, rgba(0,0,0,0) 0 62%, " +
        rgba(theme.accent2, 0.20) + " 62% 78%, " + rgba(theme.accent, 0.16) +
        " 78% 100%), " + base;
    else if (deco === "frame")
      bg = "radial-gradient(900px 600px at 50% 42%, " + rgba(theme.accent, 0.10) +
        ", rgba(0,0,0,0) 62%), " + base;
    else if (deco === "rules")
      bg = "repeating-linear-gradient(0deg, rgba(0,0,0,0) 0 71px, " +
        rgba(theme.ink, 0.05) + " 71px 72px), " + base;
    else if (deco === "shapes")
      bg = "radial-gradient(520px 520px at 108% -14%, " + rgba(theme.accent, 0.20) +
        ", rgba(0,0,0,0) 62%), radial-gradient(420px 420px at -8% 112%, " +
        rgba(theme.accent2, 0.22) + ", rgba(0,0,0,0) 62%), " + base;
    else
      bg = "radial-gradient(1050px 620px at 88% -12%, " + rgba(theme.accent, 0.13) +
        ", rgba(0,0,0,0) 58%), radial-gradient(900px 700px at -10% 112%, " +
        rgba(theme.accent2, 0.16) + ", rgba(0,0,0,0) 60%), " + base;
    return {
      "--bg": bg,
      "--ink": theme.ink,
      "--muted": theme.muted,
      "--faint": theme.faint,
      "--accent": theme.accent,
      "--accent2": theme.accent2,
      "--font-display": theme.displayFont,
      "--font-body": theme.bodyFont
    };
  };

  /* The brief as illustration direction. Codex (or Cloudflare, or
     Gemini) gets creative freedom inside one coherent identity:
     invent the scene, keep the material, palette and motif. */
  PS.styleBriefPromptLines = function (brief, theme) {
    if (!brief) return [];
    var p = brief.palette || {};
    return [
      "Art direction invented for this specific deck, \"" + brief.name + "\": " + brief.concept,
      "You have creative freedom inside this identity. Invent the strongest single scene for the slide, and keep every image in the deck recognizably from the same hand.",
      "Bold scale: the subject fills most of the frame and reads at a glance. Never a small subject centred in empty space.",
      "Illustration medium: " + brief.illustrationStyle + ".",
      "Materiality: " + brief.material + ".",
      "Composition habit: " + brief.composition + ".",
      "Recurring motif, used sparingly: " + brief.motif + ".",
      "Palette: background " + (p.background || (theme && theme.bgBase) || "") +
        ", surface " + (p.surface || "") + ", ink " + (p.ink || "") +
        ", accent " + (theme ? theme.accent : p.accent || "") +
        ", secondary " + (theme ? theme.accent2 : p.accent2 || "") +
        ". Stay inside this palette; muted and tasteful, never neon.",
      "Avoid: " + (brief.avoid || []).join(", ") +
        ", purple-indigo gradients, glassy panels, pill-shaped labels, decorative side bars, sparkles and generic geometric blobs."
    ];
  };

  /* Prompt block for the outline model: invent the brief, in the
     first chunk only, alongside the slides. Later chunks receive the
     brief back so content and visual plans stay inside it. */
  PS.freeStylePromptLines = function (audience, compact) {
    if (compact) return [
      "יד חופשית בסגנון: החזר גם styleBrief קצר שהמצאת למצגת הזו לפי הנושא" +
        (audience ? " והקהל (" + audience + ")" : "") +
        ": {\"name\":\"שם קצר\",\"concept\":\"משפט אחד\",\"palette\":{\"background\":\"#hex\",\"surface\":\"#hex\",\"ink\":\"#hex\",\"muted\":\"#hex\",\"accent\":\"#hex\",\"accent2\":\"#hex\"},\"typography\":{\"display\":\"serif|editorial|grotesque|humanist|rounded\",\"body\":\"humanist|grotesque|editorial\",\"headlineWeight\":900,\"headlineScale\":1.05,\"tracking\":\"tight|normal|wide\"},\"material\":\"in English\",\"composition\":\"in English\",\"illustrationStyle\":\"in English\",\"motif\":\"in English\",\"avoid\":[\"...\"]}. פלטה עם ניגודיות קריאה, בלי גרדיאנט סגול ובלי סימני AI גנריים."
    ];
    return [
      "יד חופשית בסגנון, וזה חלק מרכזי מהמשימה: אין ערכת עיצוב קבועה מראש. המצא כיוון אמנותי ייחודי למצגת הספציפית הזו, שנובע מהנושא" +
        (audience ? " ומהקהל: " + audience : " ומהקהל שאליו היא מיועדת לפי הבקשה") +
        ". לא סגנון שמתאים לכל מצגת, אלא שפה שרק המצגת הזו הייתה מקבלת: חומר, מקום, תקופה, כלי עבודה או דימוי מהעולם של הנושא עצמו.",
      "החזר styleBrief מובנה לצד השקפים: {\"name\":\"שם קצר לכיוון, בשפת המצגת\",\"concept\":\"משפט אחד: מה הרעיון החזותי ולמה הוא נובע מהנושא ומהקהל\",\"palette\":{\"background\":\"#hex\",\"surface\":\"#hex\",\"ink\":\"#hex\",\"muted\":\"#hex\",\"accent\":\"#hex\",\"accent2\":\"#hex\"},\"typography\":{\"display\":\"serif|editorial|grotesque|humanist|rounded\",\"body\":\"humanist|grotesque|editorial|rounded\",\"headlineWeight\":700-900,\"headlineScale\":0.92-1.18,\"tracking\":\"tight|normal|wide\"},\"material\":\"חומריות באנגלית, למשל brushed steel and warm paper grain\",\"composition\":\"הרגל קומפוזיציה באנגלית\",\"illustrationStyle\":\"מדיום איור ספציפי באנגלית\",\"motif\":\"מוטיב חוזר מהנושא באנגלית\",\"avoid\":[\"מה לא לעשות במצגת הזו\"]}",
      "כללי פלטה: ink על background חייב להיות קריא בקלות (ניגודיות גבוהה), accent אחד דומיננטי ולא שני צבעים שצועקים, surface קרוב לרקע אבל נבדל ממנו. בלי גרדיאנט סגול-אינדיגו, בלי פאנלי זכוכית, בלי תוויות pill, בלי פס צבעוני בצד כל כרטיס, בלי ניצוצות ובלי צורות מופשטות גנריות.",
      "אסור ברירת המחדל: לא רקע כהה כחול-נייבי עם זהב וסריף, ולא שום פלטה מהדוגמאות שבפרומפט. בחר במודע בהיר או כהה, וגוון שנובע מהנושא עצמו (למזגן למשל קרח, נחושת ופלסטיק לבן; למנוע שמן ופלדה). אם הפלטה שלך דומה לערכת עיצוב קבועה קיימת, היא תידחה ותשונה אוטומטית. הטיפוגרפיה והקומפוזיציה חייבות להשתנות יחד עם הפלטה, לא רק הצבעים.",
      "ה־styleBrief מחייב את כל השקפים: ה־visualPlan, תיאורי הסצנות וסגנון האיור של כל שקף נכתבים בתוך אותה שפה, כך שהמצגת עקבית אבל לא גנרית. visualStyle, אם תחזיר אותו, יהיה זהה ל־illustrationStyle שב־brief.",
      "נועז, לא רק פלטה אחרת: כותרות דרמטיות וגדולות (headlineScale בין 1.1 ל־1.45), קומפוזיציה שונה משקף לשקף, מוטיב ויזואלי אחד שחוזר בכל המצגת, ואיור גדול שממלא את השקף במקום תמונה קטנה במרכז עם הרבה ריק. layoutEnergy בוחר את האנרגיה: poster לכותרות ענק ובלוקי צבע, bleed לאיור שמגיע לקצה השקף, editorial לעמוד מגזין, technical לתרשים מדוד. אם כל השקפים נראים כמו אותה תבנית בצבעים אחרים, זה כשלון."
    ];
  };
})();
