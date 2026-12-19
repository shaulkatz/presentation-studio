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
     output) still produces a coherent deck: derive a restrained
     identity from the deck title and the old visualStyle string
     instead of silently falling back to a fixed theme. */
  function fallbackBrief(data) {
    var style = String((data && data.visualStyle) || "").trim();
    return {
      name: "כיוון חופשי",
      concept: "שפה חזותית שנבנתה לנושא המצגת, עם פלטה אחת עקבית ואיורים באותו חומר.",
      palette: { background: "#141a20", surface: "#1e2831", ink: "#f4efe4",
                 muted: "#b9c0c4", accent: "#d9a94f", accent2: "#7fa6a3" },
      typography: { display: "serif", body: "humanist", headlineWeight: 900,
                    headlineScale: 1.04, tracking: "tight" },
      material: "warm paper grain over deep matte surfaces, one brushed-metal accent",
      composition: "asymmetric editorial grid, generous empty space, one dominant element per slide",
      illustrationStyle: style || "editorial illustration with visible hand-made texture, muted warm palette",
      motif: "one recurring subject-derived shape, used sparingly",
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
        headlineScale: clamp(t.headlineScale, 0.92, 1.18, 1.04),
        tracking: pick(t.tracking, ["tight", "normal", "wide"], "tight")
      },
      material: clean(raw.material, 240) || fb.material,
      composition: clean(raw.composition, 240) || fb.composition,
      illustrationStyle: clean(raw.illustrationStyle, 320) || fb.illustrationStyle,
      motif: clean(raw.motif, 200) || fb.motif,
      avoid: (Array.isArray(raw.avoid) ? raw.avoid : fb.avoid)
        .map(function (a) { return clean(a, 80); }).filter(Boolean).slice(0, 8)
    };
    if (!brief.avoid.length) brief.avoid = fb.avoid;
    return brief;
  };

  function decoStyleFor(brief) {
    var text = (brief.composition + " " + brief.material).toLowerCase();
    if (/grid|blueprint|technical|measured|diagram/.test(text)) return "grid";
    if (/rule|column|newspaper|magazine|editorial|print/.test(text)) return "rules";
    if (/shape|circle|bold block|poster|playful/.test(text)) return "shapes";
    return "ghost";
  }
  function radiusFor(brief) {
    var text = (brief.material + " " + brief.composition).toLowerCase();
    if (/sharp|cut|angular|steel|stone|concrete|technical/.test(text)) return 3;
    if (/soft|rounded|clay|felt|warm|organic/.test(text)) return 18;
    return 9;
  }

  /* Brief -> theme object with exactly the shape layouts consume.
     Contrast guards run here, once, so no layout has to re-check:
     body ink clears 4.5:1 on the background, accents clear 3:1 for
     large elements, panel ink clears 4.5:1 on the surface. */
  PS.themeFromStyleBrief = function (rawBrief, data) {
    var brief = PS.normalizeStyleBrief(rawBrief, data);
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
        panelStyle: "deep",
        decoStyle: decoStyleFor(brief),
        radius: radiusFor(brief),
        ruleW: brief.typography.tracking === "wide" ? 120
          : brief.typography.tracking === "tight" ? 84 : 100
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
    return {
      "--bg": "radial-gradient(1050px 620px at 88% -12%, " + rgba(theme.accent, 0.13) +
        ", rgba(0,0,0,0) 58%), radial-gradient(900px 700px at -10% 112%, " +
        rgba(theme.accent2, 0.16) + ", rgba(0,0,0,0) 60%), linear-gradient(168deg, " +
        theme.card + " 0%, " + theme.bgBase + " 55%, " + theme.bgBase + " 100%)",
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
      "ה־styleBrief מחייב את כל השקפים: ה־visualPlan, תיאורי הסצנות וסגנון האיור של כל שקף נכתבים בתוך אותה שפה, כך שהמצגת עקבית אבל לא גנרית. visualStyle, אם תחזיר אותו, יהיה זהה ל־illustrationStyle שב־brief."
    ];
  };
})();
