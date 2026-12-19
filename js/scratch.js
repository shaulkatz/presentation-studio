/* From-scratch build mode: the model (local Codex first, Gemini /
   OpenAI API as fallback) writes the WHOLE deck as one standalone
   HTML document - design, layout, animation, staged reveal - with
   no studio templates at all. The studio only mediates: it asks,
   sanitizes, counts slides exactly, reviews, fills illustration
   placeholders through the existing free chain, presents the result
   in a sandboxed iframe, saves it and exports it as-is.
   The old template renderer remains an explicit backup choice. */
(function () {
  PS.BUILD_MODES = [
    { value: "scratch", label: "מאפס (ברירת מחדל)",
      description: "המודל בונה את המצגת כולה מאפס כ־HTML אחד: עיצוב, פריסה, אנימציות וחשיפה הדרגתית, בלי תבניות של המערכת. כל מצגת נראית אחרת לגמרי. העריכה הויזואלית מוגבלת: אפשר לערוך את קוד ה־HTML, לא לגרור אובייקטים." },
    { value: "template", label: "תבניות המערכת (גיבוי)",
      description: "המצב הישן: המודל מתכנן תוכן וסגנון, והמערכת מרנדרת בתבניות הפריסה שלה. כל האובייקטים ניתנים לעריכה ויזואלית מלאה, אבל המצגות דומות זו לזו במבנה." }
  ];
  PS.normalizeBuildMode = function (mode) {
    return mode === "template" ? "template" : "scratch";
  };
  PS.isHtmlDeck = function (deck) {
    return !!(deck && deck.kind === "html" && typeof deck.html === "string" &&
      deck.html.length > 200);
  };

  /* A random creative seed per build, so even the same topic does
     not converge on the same look twice. */
  var SEED_WORLDS = [
    "workshop blueprint", "museum exhibit", "field notebook", "theatre stage",
    "control room", "botanical atlas", "street poster wall", "laboratory bench",
    "night train window", "architectural model", "radio broadcast", "kitchen table",
    "observatory", "harbour at dawn", "textile loom", "geological strata"
  ];

  PS.buildScratchPrompt = function (opts) {
    opts = opts || {};
    var request = String(opts.request || "").trim();
    var slideCount = Math.max(4, Math.min(40, parseInt(opts.slideCount, 10) || 12));
    var audience = String(opts.audience || "").trim();
    var visualMode = opts.visualMode || "free-ai";
    var seed = typeof opts.seed === "number" ? opts.seed
      : Math.floor(Math.random() * 1000000);
    var world = SEED_WORLDS[Math.abs(seed) % SEED_WORLDS.length];
    var lines = [
      "אתה בונה מצגת שלמה מאפס, כקובץ HTML עצמאי אחד. אין תבנית, אין מערכת עיצוב מוכנה, אין פריסות קבועות: אתה ממציא את העולם החזותי, המבנה, הטיפוגרפיה, הצבעים, האנימציות והחשיפה ההדרגתית בעצמך, מתוך הנושא.",
      "בקשת המשתמש: \"" + request + "\"",
      audience ? "קהל יעד: " + audience + ". התאם אליו עומק, דוגמאות וטון." : "",
      "בדיוק " + slideCount + " שקופיות, לא יותר ולא פחות. כתוב בשפת הבקשה (עברית: lang=\"he\" dir=\"rtl\").",
      "זרע יצירתי לבנייה הזו: " + seed + ", עולם השראה אפשרי: " + world +
        ". זה לא תבנית, זו נקודת מוצא כדי שהמצגת הזו לא תיראה כמו הקודמת. אם הנושא מושך לעולם אחר, לך איתו.",
      "",
      "מה אסור, כי זה בדיוק מה שהופך מצגות לגנריות וזהות:",
      "- לא אותו מבנה בכל שקף: לא כותרת למעלה, נקודות באמצע ותמונה בצד שוב ושוב.",
      "- לא רקע קבוע אחד עם אותיות ענק חצי שקופות מאחור, לא כותרת עליונה קטנה (kicker) בכל שקף, לא מספור שקפים באותו מקום, לא פס תחתון קבוע.",
      "- לא אותן תוויות בצורת צ'יפ או pill בכל מקום. תווית נראית כמו חלק מהתרשים הספציפי: קו הצבעה, כתב יד על שרטוט, חותמת, מדבקה, מה שמתאים לסצנה.",
      "- לא גרדיאנט סגול, לא פאנלים זכוכיתיים גנריים, לא נקודות דקורטיביות, לא פס צבע בצד כל כרטיס, לא אימוג'י בכותרות.",
      "- לא שלוש נקודות בכל שקף, לא כותרות תיאור גנריות: כותרת היא טענה או שאלה שמקדמת סיפור.",
      "",
      "מה כן:",
      "- כל שקף קומפוזיציה אחרת מהשכן שלו: פוסטר, חתך, מפה, ציר זמן, במה, דף מחברת, לוח בקרה, השוואה אסימטרית, מספר ענק, סצנה מלאה. לפחות ארבעה סוגי קומפוזיציה שונים במצגת.",
      "- הוויזואליה מסבירה את התוכן בעצמה: תרשים שכבות שנבנה חלק אחרי חלק, חתך עם תוויות על החלקים, תהליך שמתקדם, השוואה שמתגלה. לא תמונה יפה ליד טקסט.",
      "- חשיפה הדרגתית: אלמנטים עם class=\"step\" ו־data-step=\"1\", \"2\" וכן הלאה נחשפים בלחיצה או בחץ לפני מעבר לשקף הבא, עם אנימציה שמתאימה לסצנה.",
      "- טיפוגרפיה דרמטית ומשתנה: כותרת ענקית בשקף אחד, כתב קטן וצפוף באחר, מספר שממלא חצי שקף. גוף טקסט לפחות 18px, תוויות לפחות 16px, ניגודיות גבוהה, שום טקסט לא גולש מהשקף ולא חופף לטקסט אחר.",
      "- תוכן מדויק וקונקרטי עם דוגמאות, מספרים אמיתיים כשיש, והערות דובר של 2-3 משפטים לכל שקף בתוך <aside class=\"notes\">.",
      (PS.styleGuidePrompt ? PS.styleGuidePrompt() : ""),
      "",
      "חוזה טכני מחייב, כדי שהמערכת תוכל להציג, לשמור ולייצא את הקובץ:",
      "- מסמך HTML שלם אחד: <!DOCTYPE html> ועד </html>, כל ה־CSS בתוך <style> וכל ה־JS בתוך <script> אחד בסוף ה־body. בלי קבצים חיצוניים, חוץ מגופני Google Fonts אם צריך.",
      "- כל שקופית היא <section class=\"slide\" data-slide> אחת, בדיוק " + slideCount +
        " כאלה, בלי section מקונן בתוך שקופית. כל שקופית 1280×720, והמסמך ממקם וממדרג אותן למסך בעצמו.",
      "- ניווט: חצים, רווח, לחיצה ומגע עוברים קדימה, קודם חושפים את ה־step הבא ורק אז עוברים שקף. חץ הפוך חוזר אחורה.",
      "- חשוף window.__PS_GOTO__ = function(i){...} שעובר לשקופית i (מתחיל מ־0) ומציג אותה במצב ההתחלתי שלה, ושלח parent.postMessage({type:'ps-slide',index:i},'*') בכל החלפת שקופית. אם window.__PS_START__ מוגדר, התחל ממנו.",
      "- בלי fetch, בלי XMLHttpRequest, בלי טפסים, בלי iframe, בלי קישורים חיצוניים, בלי מאפייני onclick וכדומה: רק addEventListener.",
      visualMode === "none"
        ? "- ויזואליה: רק SVG ו־CSS שציירת בעצמך בתוך ה־HTML, עם תוויות בעברית על החלקים. בלי תגיות img."
        : "- ויזואליה: צייר תרשימים ב־SVG בתוך ה־HTML עם תוויות בעברית על החלקים. בנוסף, במקומות שבהם איור מצויר באמת עוזר, שים <img data-illustration=\"תיאור סצנה ספציפית אחת באנגלית, בלי טקסט באיור\" alt=\"תיאור בעברית\"> בלי src: המערכת תיצור את האיור ותשבץ אותו. לכל היותר איור אחד לשקף, ולא בכל שקף.",
      "- <title> עם שם המצגת. הערות הדובר בתוך aside.notes מוסתרות בהצגה.",
      "",
      "לפני שאתה מחזיר, בדוק את עצמך: בדיוק " + slideCount +
        " תגיות section.slide, אין שני שקפים סמוכים באותה קומפוזיציה, אין טקסט קטן מ־16px, אין חפיפות, כל תווית יושבת על החלק שהיא מתארת, והמצגת לא נראית כמו תבנית עם צבעים אחרים.",
      "החזר אך ורק את מסמך ה־HTML, בלי הסברים ובלי גדרות Markdown."
    ];
    if (opts.styleMode === "fixed" && opts.themeKey && PS.THEMES &&
        PS.THEMES[opts.themeKey]) {
      var th = PS.THEMES[opts.themeKey];
      lines.splice(4, 0, "המשתמש בחר סגנון קבוע: השתמש בפלטה הזו, אבל הפריסות והמבנה עדיין מאפס שלך: רקע " +
        th.bg + ", דיו " + th.ink + ", הדגשה " + th.accent + ", הדגשה שנייה " + th.accent2 + ".");
    }
    return lines.filter(function (l) { return l !== ""; }).join("\n");
  };

  PS.extractHtmlDocument = function (text) {
    var raw = String(text || "").replace(/```(?:html)?/gi, "").trim();
    var start = raw.search(/<!doctype html|<html[\s>]/i);
    if (start < 0) return "";
    var html = raw.slice(start);
    var end = html.toLowerCase().lastIndexOf("</html>");
    if (end >= 0) html = html.slice(0, end + 7);
    return html.trim();
  };

  /* Basic safety: the deck runs in a sandboxed iframe in the studio
     and as a standalone file on export, so strip anything that
     reaches outside the document or executes from markup. Inline
     CSS/JS the model wrote stays: that is the point of the mode. */
  PS.sanitizeScratchHtml = function (html) {
    var removed = [];
    var out = String(html || "");
    function strip(re, label) {
      var before = out;
      out = out.replace(re, "");
      if (out !== before) removed.push(label);
    }
    strip(/<script[^>]*\ssrc\s*=[^>]*>[\s\S]*?<\/script\s*>/gi, "סקריפט חיצוני");
    strip(/<(iframe|object|embed|form|base|frame|frameset)[\s\S]*?(?:<\/\1\s*>|\/>|>)/gi,
      "אלמנט חיצוני");
    strip(/<meta[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "הפניה אוטומטית");
    strip(/<link[^>]*>/gi, "קישור חיצוני");
    /* re-add Google Fonts links only */
    var fonts = String(html || "").match(/<link[^>]*fonts\.googleapis\.com[^>]*>/gi);
    if (fonts && fonts.length) {
      out = out.replace(/<\/head\s*>/i, fonts.join("\n") + "\n</head>");
      removed = removed.filter(function (r) { return r !== "קישור חיצוני"; });
    }
    strip(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "מאפיין אירוע");
    out = out.replace(/(href|src|action)\s*=\s*(["'])\s*(?:javascript:|data:text\/html)[^"']*\2/gi,
      function (m, attr) { removed.push("קישור מסוכן"); return attr + '="#"'; });
    /* external images/scripts via url() or src=http: keep data: and
       illustration placeholders, drop the rest of the reference */
    out = out.replace(/<img\b([^>]*)>/gi, function (m, attrs) {
      if (/data-illustration/i.test(attrs)) return m;
      var src = attrs.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
      if (src && !/^data:image\//i.test(src[2])) {
        removed.push("תמונה חיצונית");
        return m.replace(/\ssrc\s*=\s*(["']).*?\1/i, "");
      }
      return m;
    });
    out = out.replace(/url\(\s*(["']?)(https?:)?\/\/[^)]*\)/gi, function () {
      removed.push("משאב חיצוני ב־CSS");
      return "none";
    });
    return { html: out, removed: removed };
  };

  var SLIDE_RE = /<section\b[^>]*class\s*=\s*(["'])[^"']*\bslide\b[^"']*\1[^>]*>/gi;
  PS.countScratchSlides = function (html) {
    var m = String(html || "").match(SLIDE_RE);
    if (m) return m.length;
    var alt = String(html || "").match(/<section\b[^>]*\bdata-slide\b[^>]*>/gi);
    return alt ? alt.length : 0;
  };

  function stripTags(s) {
    return String(s || "").replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/\s+/g, " ").trim();
  }
  /* Headings + speaker notes per slide, for thumbnails, the notes
     bar and the presenter. Slides are not nested (prompt contract),
     so a split on slide sections is enough. */
  PS.scratchSlideInfo = function (html) {
    var parts = String(html || "").split(SLIDE_RE);
    /* split with a capture group interleaves the quote captures */
    var infos = [];
    for (var i = 1; i < parts.length; i += 2) {
      var body = parts[i + 1] || "";
      var notes = "";
      var nm = body.match(/<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>([\s\S]*?)<\/aside\s*>/i);
      if (nm) notes = stripTags(nm[2]);
      var hm = body.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/i);
      infos.push({ heading: hm ? stripTags(hm[1]) : "", notes: notes,
        textLength: stripTags(body).length });
    }
    if (!infos.length) {
      var alt = String(html || "").split(/<section\b[^>]*\bdata-slide\b[^>]*>/gi);
      for (var j = 1; j < alt.length; j++) {
        var hm2 = alt[j].match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/i);
        infos.push({ heading: hm2 ? stripTags(hm2[1]) : "", notes: "",
          textLength: stripTags(alt[j]).length });
      }
    }
    return infos;
  };

  function hexLuminance(hex) {
    var m = String(hex || "").match(/^#([0-9a-f]{6})$/i);
    if (!m) return null;
    var n = parseInt(m[1], 16);
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(n >> 16 & 255) + 0.7152 * ch(n >> 8 & 255) + 0.0722 * ch(n & 255);
  }
  function contrast(a, b) {
    var la = hexLuminance(a), lb = hexLuminance(b);
    if (la == null || lb == null) return null;
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  /* Deterministic self-review of the generated HTML: exact slide
     count, readability (tiny text, low contrast pairs), overlap
     risk (many absolutely positioned blocks, overlong slides),
     labels, missing notes/headings, external leftovers. */
  PS.reviewScratchHtml = function (html, expectedCount) {
    var issues = [];
    var count = PS.countScratchSlides(html);
    if (expectedCount && count !== expectedCount)
      issues.push({ code: "slide-count",
        msg: "מספר השקופיות " + count + " במקום " + expectedCount });
    var infos = PS.scratchSlideInfo(html);
    infos.forEach(function (info, i) {
      if (!info.heading)
        issues.push({ code: "no-heading", msg: "שקופית " + (i + 1) + " בלי כותרת" });
      if (!info.notes)
        issues.push({ code: "no-notes", msg: "שקופית " + (i + 1) + " בלי הערות דובר" });
      if (info.textLength > 900)
        issues.push({ code: "crowded",
          msg: "שקופית " + (i + 1) + " עמוסה בטקסט (" + info.textLength + " תווים), סיכון לחפיפה" });
      if (info.textLength < 12)
        issues.push({ code: "empty", msg: "שקופית " + (i + 1) + " כמעט ריקה" });
    });
    var tiny = String(html).match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi) || [];
    var tinyCount = tiny.filter(function (s) {
      return parseFloat(s.replace(/[^0-9.]/g, "")) < 14;
    }).length;
    if (tinyCount)
      issues.push({ code: "tiny-text",
        msg: tinyCount + " מקומות עם טקסט קטן מ־14px, קשה לקריאה" });
    var labelTiny = String(html).match(
      /class\s*=\s*(["'])[^"']*\blabel\b[^"']*\1[^>]*style\s*=\s*(["'])[^"']*font-size\s*:\s*(\d+)px/gi) || [];
    if (labelTiny.length)
      issues.push({ code: "tiny-label", msg: "תוויות עם גודל גופן קבוע קטן" });
    var absCount = (String(html).match(/position\s*:\s*absolute/gi) || []).length;
    if (count && absCount > count * 14)
      issues.push({ code: "overlap-risk",
        msg: "הרבה אלמנטים במיקום מוחלט (" + absCount + "), סיכון לחפיפות" });
    /* same-rule color/background pairs with weak contrast */
    var rules = String(html).match(/[^{}]+\{[^{}]*\}/g) || [];
    var weak = 0;
    rules.forEach(function (rule) {
      var fg = rule.match(/(?:^|[;{])\s*color\s*:\s*(#[0-9a-f]{6})/i);
      var bg = rule.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i);
      if (fg && bg) {
        var c = contrast(fg[1], bg[1]);
        if (c != null && c < 3) weak++;
      }
    });
    if (weak)
      issues.push({ code: "contrast", msg: weak + " כללי צבע עם ניגודיות חלשה מ־3:1" });
    if (/<script[^>]*\ssrc\s*=|<iframe|javascript:/i.test(html))
      issues.push({ code: "external", msg: "נשארו משאבים חיצוניים או קישורים מסוכנים" });
    var placeholders = (String(html).match(/data-illustration/gi) || []).length;
    if (expectedCount && placeholders > expectedCount)
      issues.push({ code: "too-many-illustrations",
        msg: placeholders + " מקומות לאיור, יותר ממספר השקופיות" });
    return { issues: issues, slideCount: count, infos: infos };
  };

  var BRIDGE_MARKER = "data-ps-bridge";
  var BRIDGE = "<script " + BRIDGE_MARKER + ">(function(){" +
    "var slides=[].slice.call(document.querySelectorAll('section.slide,[data-slide]'));" +
    "function visibleIndex(){for(var i=0;i<slides.length;i++){var s=slides[i];" +
    "var cs=getComputedStyle(s);if(cs.display!=='none'&&cs.visibility!=='hidden'&&+cs.opacity>0.05)return i;}return 0;}" +
    "var last=-1;function announce(){var i=visibleIndex();if(i!==last){last=i;" +
    "try{parent.postMessage({type:'ps-slide',index:i},'*');}catch(e){}}}" +
    "function gotoSlide(i){i=Math.max(0,Math.min(slides.length-1,i));" +
    "if(typeof window.__PS_GOTO__==='function'){window.__PS_GOTO__(i);}" +
    "else{slides.forEach(function(s,j){s.style.display=j===i?'':'none';});}" +
    "setTimeout(announce,60);}" +
    "window.addEventListener('message',function(e){var d=e.data||{};" +
    "if(d.type==='ps-goto')gotoSlide(d.index||0);});" +
    "document.addEventListener('keydown',function(e){" +
    "if(e.key==='Escape'){try{parent.postMessage({type:'ps-escape'},'*');}catch(_){}}" +
    "if(e.key&&e.key.toLowerCase()==='n'){try{parent.postMessage({type:'ps-notes'},'*');}catch(_){}}" +
    "if(typeof window.__PS_GOTO__!=='function'){" +
    "if(e.key==='ArrowLeft'||e.key===' '||e.key==='PageDown')gotoSlide(visibleIndex()+1);" +
    "if(e.key==='ArrowRight'||e.key==='PageUp')gotoSlide(visibleIndex()-1);}});" +
    "setInterval(announce,400);" +
    "if(typeof window.__PS_START__==='number'&&window.__PS_START__>0)" +
    "setTimeout(function(){gotoSlide(window.__PS_START__);},30);" +
    "announce();})();<\/script>";
  var GUARD_CSS = "<style data-ps-guard>.slide{overflow:hidden}" +
    ".slide img{max-width:100%}.slide aside.notes{display:none}" +
    "[class*='label']{font-size:max(16px,1em)}</style>";

  /* Idempotent mediation layer: readability guard + presenter
     bridge. This is not a template, it only guarantees the deck
     can be navigated and announced inside the studio. */
  PS.finalizeScratchHtml = function (html) {
    var out = String(html || "");
    if (out.indexOf("data-ps-guard") < 0)
      out = /<\/head\s*>/i.test(out)
        ? out.replace(/<\/head\s*>/i, GUARD_CSS + "</head>")
        : GUARD_CSS + out;
    if (out.indexOf(BRIDGE_MARKER) < 0)
      out = /<\/body\s*>/i.test(out)
        ? out.replace(/<\/body\s*>/i, BRIDGE + "</body>")
        : out + BRIDGE;
    return out;
  };

  /* HTML for display in the editor/presenter iframe, starting at a
     given slide without rebuilding the deck. */
  PS.scratchDisplayHtml = function (deck, startIndex) {
    var html = PS.finalizeScratchHtml(deck.html);
    var start = "<script>window.__PS_START__=" +
      Math.max(0, parseInt(startIndex, 10) || 0) + ";<\/script>";
    if (/<body[^>]*>/i.test(html))
      return html.replace(/<body[^>]*>/i, function (m) { return m + start; });
    return start + html;
  };

  function trimExtraSlides(html, expected) {
    /* remove slide sections beyond the expected count */
    var count = 0, out = "", rest = String(html);
    var re = /<section\b[^>]*class\s*=\s*(["'])[^"']*\bslide\b[^"']*\1[^>]*>[\s\S]*?<\/section\s*>/gi;
    out = rest.replace(re, function (m) {
      count++;
      return count <= expected ? m : "";
    });
    return out;
  }

  PS.scratchDeckFromHtml = function (html, meta) {
    meta = meta || {};
    var titleMatch = String(html).match(/<title[^>]*>([\s\S]*?)<\/title\s*>/i);
    var infos = PS.scratchSlideInfo(html);
    var deck = PS.newDeck(stripTags(titleMatch ? titleMatch[1] : "") ||
      meta.title || "מצגת מאפס", meta.themeKey || "cinematic");
    deck.kind = "html";
    deck.buildMode = "scratch";
    deck.html = html;
    deck.planner = meta.planner || "";
    deck.requestedSlideCount = meta.slideCount || infos.length;
    deck.reviewSummary = meta.reviewSummary || "";
    deck.visualSummary = meta.visualSummary || "";
    deck.slides = infos.map(function (info) {
      var s = PS.newSlide("html");
      s.notes = info.notes || "";
      s.heading = info.heading || "";
      s.elements = [];
      return s;
    });
    if (!deck.slides.length) {
      var s0 = PS.newSlide("html"); s0.elements = [];
      deck.slides = [s0];
    }
    return deck;
  };

  /* Fill <img data-illustration="..."> placeholders through the
     existing chain: Codex local, Cloudflare free, Wikimedia/icon
     fallback. Sequential, capped, with progress. */
  function fillIllustrations(html, opts, onStatus) {
    var visualMode = opts.visualMode || "free-ai";
    var matches = [];
    var re = /<img\b[^>]*data-illustration\s*=\s*(["'])([\s\S]*?)\1[^>]*>/gi;
    var m;
    while ((m = re.exec(html)) !== null) matches.push(m[0]);
    if (!matches.length) return Promise.resolve({ html: html, summary: "" });
    if (visualMode === "none") {
      return Promise.resolve({
        html: html.replace(re, ""),
        summary: "מקומות האיור הוסרו כי נבחרה בנייה בלי ויזואליה." });
    }
    var settings = opts.freeIllustration ||
      (PS.loadFreeIllustrationSettings ? PS.loadFreeIllustrationSettings() : {});
    var used = { codex: 0, cloudflare: 0, wikimedia: 0, failed: 0 };
    var out = html;
    var chain = Promise.resolve();
    matches.slice(0, 16).forEach(function (tag, i) {
      chain = chain.then(function () {
        var promptMatch = tag.match(/data-illustration\s*=\s*(["'])([\s\S]*?)\1/i);
        var prompt = promptMatch ? promptMatch[2] : "presentation illustration";
        if (typeof opts.onProgress === "function")
          opts.onProgress(i + 1, Math.min(matches.length, 16));
        onStatus("יוצר איור " + (i + 1) + " מתוך " +
          Math.min(matches.length, 16) + " למצגת מאפס…");
        function place(src, provider) {
          used[provider]++;
          var filled = tag.replace(/\sdata-illustration\s*=\s*(["'])[\s\S]*?\1/i, "");
          filled = /\ssrc\s*=/.test(filled)
            ? filled.replace(/\ssrc\s*=\s*(["'])[\s\S]*?\1/i, ' src="' + src + '"')
            : filled.replace(/<img\b/i, '<img src="' + src + '"');
          out = out.replace(tag, filled);
        }
        function wikimedia() {
          if (!PS.findFreeImage) { used.failed++; out = out.replace(tag, ""); return null; }
          var query = prompt.split(/[,.;]/)[0].split(/\s+/).slice(0, 4).join(" ");
          return PS.findFreeImage(query).then(function (img) {
            if (img && img.url) place(img.url, "wikimedia");
            else { used.failed++; out = out.replace(tag, ""); }
          }).catch(function () { used.failed++; out = out.replace(tag, ""); });
        }
        if (visualMode === "ai" && PS.aiGenerateImage) {
          return PS.aiGenerateImage({ apiKey: opts.imageApiKey || opts.apiKey,
            model: opts.imageModel, prompt: prompt })
            .then(function (src) { place(src, "codex"); })
            .catch(wikimedia);
        }
        if (visualMode === "free") return wikimedia();
        var codexTry = (opts.companionAvailable && PS.generateCodexIllustration)
          ? PS.generateCodexIllustration(prompt, { companionUrl: opts.companionUrl })
              .then(function (src) { place(src, "codex"); return true; })
              .catch(function () { return false; })
          : Promise.resolve(false);
        return codexTry.then(function (done) {
          if (done) return null;
          if (PS.generateCloudflareIllustration &&
              PS.cloudflareConfigured && PS.cloudflareConfigured(settings)) {
            return PS.generateCloudflareIllustration(prompt, settings,
              { companionAvailable: opts.companionAvailable,
                companionUrl: opts.companionUrl })
              .then(function (src) { place(src, "cloudflare"); })
              .catch(wikimedia);
          }
          return wikimedia();
        });
      });
    });
    return chain.then(function () {
      /* placeholders beyond the cap are removed, never left broken */
      out = out.replace(/<img\b[^>]*data-illustration[^>]*>/gi, "");
      var parts = [];
      if (used.codex) parts.push(used.codex + " איורים מ־Codex מקומי");
      if (used.cloudflare) parts.push(used.cloudflare + " איורים מ־Cloudflare");
      if (used.wikimedia) parts.push(used.wikimedia + " תמונות חינמיות");
      if (used.failed) parts.push(used.failed + " מקומות איור הוסרו כי היצירה נכשלה");
      return { html: out, summary: parts.join(", ") };
    });
  }
  PS.fillScratchIllustrations = fillIllustrations;

  /* Main scratch build. opts mirror aiBuildDeck; deps are resolved
     from PS at call time so tests can mock fetch/companion. */
  PS.buildScratchDeck = function (opts) {
    opts = opts || {};
    var request = String(opts.request || "").trim();
    var slideCount = Math.max(4, Math.min(40, parseInt(opts.slideCount, 10) || 12));
    var onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    var withHeartbeat = typeof opts.withHeartbeat === "function"
      ? opts.withHeartbeat : function (fn) { return Promise.resolve().then(fn); };
    var plannerLabel = "";
    var companionAvailable = false;
    var providerCall = null; /* function(prompt) -> Promise<html text> */

    function apiCall(prompt) {
      if (!String(opts.apiKey || "").trim())
        return Promise.reject(new Error(
          "אין Codex זמין ואין מפתח API לגיבוי. הפעילו את השרת המקומי המעודכן " +
          "(companion/start-companion.bat) או הוסיפו מפתח Gemini."));
      if (!PS.callAiText)
        return Promise.reject(new Error("מודל ה־API אינו זמין בבנייה מאפס."));
      return PS.callAiText(opts.provider || "gemini", opts.apiKey, opts.model,
        prompt, onStatus, { retryDelays: opts.retryDelays,
          timeoutMs: opts.requestTimeoutMs || 300000 });
    }

    function chooseProvider() {
      var planner = opts.planner === "api" ? "api" : "codex";
      if (planner !== "codex" || !PS.checkCompanion || !PS.buildHtmlWithCodex) {
        plannerLabel = (PS.AI_PROVIDERS && PS.AI_PROVIDERS[opts.provider || "gemini"]
          ? PS.AI_PROVIDERS[opts.provider || "gemini"].name : "מודל API");
        providerCall = apiCall;
        return Promise.resolve(false);
      }
      return PS.checkCompanion({ companionUrl: opts.companionUrl })
        .then(function (health) {
          companionAvailable = !!health;
          if (!health) {
            onStatus("השרת המקומי לא פועל, לכן הבנייה מאפס עוברת למודל ה־API. " +
              "להפעלת Codex הריצו companion/start-companion.bat מהתיקייה החדשה.");
          } else if (!PS.companionScratchReady || !PS.companionScratchReady(health)) {
            onStatus(PS.COMPANION_SCRATCH_UPDATE_HINT ||
              "השרת המקומי ישן ואינו יודע לבנות מאפס, עוברים למודל ה־API.");
          } else {
            plannerLabel = "Codex מקומי";
            providerCall = function (prompt) {
              return PS.buildHtmlWithCodex(prompt, { companionUrl: opts.companionUrl });
            };
            return true;
          }
          plannerLabel = (PS.AI_PROVIDERS && PS.AI_PROVIDERS[opts.provider || "gemini"]
            ? PS.AI_PROVIDERS[opts.provider || "gemini"].name : "מודל API");
          providerCall = apiCall;
          return false;
        });
    }

    function generate(prompt, label) {
      onStatus(label);
      return withHeartbeat(function () { return providerCall(prompt); })
        .then(function (text) {
          var html = PS.extractHtmlDocument(text);
          if (!html) throw new Error("המודל לא החזיר מסמך HTML תקין.");
          return PS.sanitizeScratchHtml(html).html;
        });
    }

    function ensureCount(html, attempt) {
      var count = PS.countScratchSlides(html);
      if (count === slideCount) return Promise.resolve(html);
      if (attempt >= 2) {
        if (count > slideCount) {
          var trimmed = trimExtraSlides(html, slideCount);
          if (PS.countScratchSlides(trimmed) === slideCount) return Promise.resolve(trimmed);
        }
        throw new Error("המודל החזיר " + count + " שקופיות במקום " + slideCount +
          " גם אחרי תיקונים. נסו שוב, או בחרו במפורש את מצב תבניות המערכת כגיבוי.");
      }
      onStatus("המודל החזיר " + count + " שקופיות במקום " + slideCount +
        ", מבקש תיקון למספר המדויק…");
      var fixPrompt = [
        "הנה מצגת HTML שבנית. יש בה " + count + " שקופיות section.slide, אבל נדרשות בדיוק " +
          slideCount + ". תקן את המסמך: הוסף או הסר שקופיות שלמות בלי לשבור את העיצוב,",
        "שמור על כל החוזה הטכני (section.slide, step, notes, __PS_GOTO__), והחזר אך ורק את מסמך ה־HTML המלא המתוקן.",
        "", html
      ].join("\n");
      return generate(fixPrompt, "מתקן את מספר השקופיות ל־" + slideCount + "…")
        .then(function (fixed) { return ensureCount(fixed, attempt + 1); });
    }

    function selfReview(html) {
      var review = PS.reviewScratchHtml(html, slideCount);
      if (opts.selfReview === false) {
        return Promise.resolve({ html: html,
          summary: "ביקורת עצמית כבויה." });
      }
      onStatus("ביקורת עצמית על ה־HTML: קריאות, חפיפות, תוויות ומספר שקופיות…");
      if (!review.issues.length) {
        return Promise.resolve({ html: html,
          summary: "ביקורת עצמית: לא נמצאו ליקויים, " + slideCount + " שקופיות בדיוק." });
      }
      var issueText = review.issues.map(function (i) { return "- " + i.msg; }).join("\n");
      var fixPrompt = [
        "אתה עורך ביקורת עצמית למצגת HTML. נמצאו הליקויים הבאים:",
        issueText,
        "תקן אותם במסמך: קריאות, ניגודיות, תוויות גדולות וברורות על החלקים, בלי חפיפות ובלי גלישה,",
        "בדיוק " + slideCount + " שקופיות section.slide, ושמור על העיצוב הייחודי ועל החוזה הטכני.",
        "החזר אך ורק את מסמך ה־HTML המלא המתוקן.", "", html
      ].join("\n");
      return generate(fixPrompt, "הביקורת העצמית מתקנת ליקויים במצגת…")
        .then(function (fixed) {
          if (PS.countScratchSlides(fixed) !== slideCount) {
            return { html: html, summary: "ביקורת עצמית מצאה: " +
              review.issues.map(function (i) { return i.msg; }).join("; ") +
              ". התיקון לא התקבל כי שינה את מספר השקופיות." };
          }
          var after = PS.reviewScratchHtml(fixed, slideCount);
          return { html: fixed, summary: "ביקורת עצמית מצאה ותיקנה: " +
            review.issues.map(function (i) { return i.msg; }).join("; ") +
            (after.issues.length
              ? ". נשארו: " + after.issues.map(function (i) { return i.msg; }).join("; ")
              : ". אחרי התיקון לא נשארו ליקויים.") };
        })
        .catch(function () {
          return { html: html, summary: "ביקורת עצמית מצאה: " +
            review.issues.map(function (i) { return i.msg; }).join("; ") +
            ". התיקון האוטומטי לא הושלם, המצגת עצמה מוכנה." };
        });
    }

    return chooseProvider().then(function () {
      var prompt = PS.buildScratchPrompt({
        request: request, slideCount: slideCount, audience: opts.audience,
        visualMode: opts.visualMode, styleMode: opts.styleMode,
        themeKey: opts.themeKey, seed: opts.seed
      });
      return generate(prompt, plannerLabel === "Codex מקומי"
        ? "Codex מקומי בונה את המצגת מאפס מהמנוי: עיצוב, פריסה ואנימציות בלי תבניות…"
        : plannerLabel + " בונה את המצגת מאפס: עיצוב, פריסה ואנימציות בלי תבניות…");
    }).then(function (html) {
      return ensureCount(html, 0);
    }).then(function (html) {
      return selfReview(html);
    }).then(function (reviewed) {
      var fillOpts = Object.assign({}, opts, {
        companionAvailable: companionAvailable });
      return fillIllustrations(reviewed.html, fillOpts, onStatus)
        .then(function (filled) {
          var finalHtml = PS.finalizeScratchHtml(filled.html);
          var deck = PS.scratchDeckFromHtml(finalHtml, {
            planner: plannerLabel, slideCount: slideCount,
            themeKey: opts.themeKey, reviewSummary: reviewed.summary,
            visualSummary: filled.summary });
          deck.modelSlideCount = deck.slides.length;
          deck.locallyCompletedCount = 0;
          onStatus("נוצרו " + deck.slides.length +
            " שקופיות בבנייה מאפס. בונה: " + plannerLabel + ". " +
            reviewed.summary +
            (filled.summary ? " " + filled.summary + "." : ""));
          return deck;
        });
    }).catch(function (err) {
      /* Codex quota/off mid-build: one honest fallback to the API
         model in the same from-scratch mode, never silent templates. */
      if (plannerLabel === "Codex מקומי" && String(opts.apiKey || "").trim() &&
          !opts._scratchFellBack) {
        onStatus("בנייה מאפס ב־Codex נכשלה (" +
          (err && err.message ? err.message : "שגיאה") +
          "), עוברים למודל ה־API באותו מצב מאפס…");
        var retry = Object.assign({}, opts, { planner: "api",
          _scratchFellBack: true });
        return PS.buildScratchDeck(retry);
      }
      throw err;
    });
  };
})();
