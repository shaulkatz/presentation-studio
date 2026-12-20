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
      description: "המודל בונה את המצגת כולה מאפס כ־HTML אחד: עיצוב, פריסה, אנימציות וחשיפה הדרגתית, בלי תבניות של המערכת. כל מצגת נראית אחרת לגמרי. אפשר לערוך טקסט בלחיצה ישירות על השקף, וגם את קוד ה־HTML. גרירת אובייקטים אינה זמינה במצב הזה." },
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

  /* One source of truth for the requested slide count. The exact
     gate used to enforce only the numeric field, while the free
     request itself could say "15 שקופיות" next to a field left on
     4: the prompt then contradicted itself and the gate proudly
     enforced the wrong number. An explicit count in the request
     wins over the field, the UI syncs the field to it, and every
     build path resolves through here. */
  var HEBREW_COUNTS = {
    "ארבע": 4, "ארבעה": 4, "חמש": 5, "חמישה": 5, "שש": 6, "שישה": 6,
    "שבע": 7, "שבעה": 7, "שמונה": 8, "תשע": 9, "תשעה": 9, "עשר": 10,
    "עשרה": 10, "אחת עשרה": 11, "אחד עשר": 11, "שתים עשרה": 12,
    "שנים עשר": 12, "שלוש עשרה": 13, "שלושה עשר": 13,
    "ארבע עשרה": 14, "ארבעה עשר": 14, "חמש עשרה": 15,
    "חמישה עשר": 15, "שש עשרה": 16, "שישה עשר": 16,
    "שבע עשרה": 17, "שבעה עשר": 17, "שמונה עשרה": 18,
    "שמונה עשר": 18, "תשע עשרה": 19, "תשעה עשר": 19, "עשרים": 20,
    "שלושים": 30, "ארבעים": 40
  };
  PS.requestedSlideCountFromText = function (request) {
    var text = String(request || "");
    var m = text.match(
      /(?:^|[^\d])(\d{1,2})\s*(?:שקופיות|שקפים|slides?)(?=\s|$|[.,:;!?])/i) ||
      text.match(/(?:מספר\s+שקופיות|שקופיות|slides?)\s*[:=]?\s*(\d{1,2})(?=\s|$|[.,:;!?])/i);
    if (m) {
      var n = parseInt(m[1], 10);
      if (n >= 4 && n <= 40) return n;
    }
    var words = Object.keys(HEBREW_COUNTS).sort(function (a, b) {
      return b.length - a.length; });
    for (var i = 0; i < words.length; i++) {
      var re = new RegExp("(?:^|\\s)" + words[i].replace(/ /g, "\\s+") +
        "\\s+(?:שקופיות|שקפים)(?:\\s|$|[.,:;])");
      if (re.test(text)) return HEBREW_COUNTS[words[i]];
    }
    return 0;
  };
  PS.resolveSlideCount = function (request, fieldCount) {
    var explicit = PS.requestedSlideCountFromText(request);
    if (explicit) return explicit;
    return Math.max(4, Math.min(40, parseInt(fieldCount, 10) || 12));
  };

  /* Article / journal-club presentation logic. Structure is the
     argument of the paper, not a layout template: question,
     methods, results, discussion, limitations, implication, in
     that order, scaled to the exact slide count. The visual
     language and compositions stay completely free. */
  PS.isArticlePresentation = function (opts) {
    opts = opts || {};
    var request = String(opts.request || "");
    if (/(מאמר|ג׳ורנל|ג'ורנל|journal\s*club|article|paper|מחקר)/i.test(request))
      return true;
    var sources = (opts.sources || []).filter(function (s) {
      return s && s.text; });
    return sources.some(function (s) {
      var hay = String(s.name || "") + "\n" + String(s.text || "").slice(0, 12000);
      var signals = 0;
      if (/\babstract\b|תקציר/i.test(hay)) signals++;
      if (/\bmethods?\b|שיטות|מתודולוגיה/i.test(hay)) signals++;
      if (/\bresults?\b|תוצאות/i.test(hay)) signals++;
      if (/\bdiscussion\b|דיון|מסקנות/i.test(hay)) signals++;
      if (/doi\s*[:.]|10\.\d{4,}\//i.test(hay)) signals++;
      if (/\b(journal|nejm|lancet|jama|bmj)\b|כתב עת/i.test(hay)) signals++;
      return signals >= 3;
    });
  };
  PS.articleSlideRoles = function (slideCount) {
    var count = Math.max(4, Math.min(40, parseInt(slideCount, 10) || 12));
    /* The article's own conclusion structure is the heart, not a
       generic IMRaD checklist. When a paper divides its
       conclusions by domain / field / category, methods compress
       and the central block belongs to those domains: an overview
       map, the exact conclusion for every domain, a cross-domain
       synthesis and recommendations by domain. When it does not,
       the same block follows the paper's own results/themes and
       no domains are invented. */
    var domain = function (n) {
      return "מסקנות לפי תחום " + n + ": התחום או התחומים הבאים " +
        "בחלוקה של המאמר עצמו, שם התחום ככותרת־טענה, המסקנה " +
        "המדויקת שלו, הראיה שמאחוריה ומה היא אומרת בפועל. אם " +
        "אין חלוקה לתחומים, הנושא או התוצאה המרכזיים הבאים לפי " +
        "מבנה המאמר, בלי להמציא תחומים";
    };
    var core = [
      "שקף פתיחה מוגדר ודליל: בעיקר כותרת, תת־כותרת אחת שמציבה את שאלת המחקר או את הנושא, ואיור או דימוי מרכזי אחד. בלי פסקאות, בלי נקודות, בלי רקע ובלי מסקנות. הפתיחה מבטיחה, היא לא מסכמת",
      "רקע ופער ידע: מה היה ידוע ומה עדיין לא היה ברור",
      "מטרה ועיצוב המחקר: מה נבדק, סוג המחקר, מסגרת, תקופה וזרועות או קבוצות",
      "אוכלוסייה, חשיפה מול השוואה, תוצאים וניתוח: מי נכנס, מה קיבלה כל קבוצה, מה נמדד ואיך נותח, דחוס לשקף אחד כדי לפנות מקום למסקנות",
      "תוצאה ראשונית: גודל אפקט, מרווח סמך ומכנה, בגרף או במספר אחד ברור",
      "מפת המסקנות לפי תחום: כל התחומים או הקטגוריות שהמאמר מחלק לפיהם את המסקנות, כל אחד עם מסקנתו בשורה אחת, כמפה שלמה וגלויה מהפתיחה. אם אין חלוקה כזו, מפת התוצאות והנושאים המרכזיים של המאמר",
      domain("א"),
      domain("ב"),
      domain("ג"),
      domain("ד ותחומים נוספים, מקובצים רק אם הם קרובים, אבל כל תחום נקוב בשמו עם מסקנתו"),
      "סינתזה בין התחומים: איפה המסקנות מסכימות, איפה הן נבדלות, ומה הדפוס הכולל שעולה מהחלוקה לתחומים",
      "פרשנות המחברים מול פרשנות זהירה והשוואה לידע קודם: קשר אינו סיבתיות בלי הצדקה, ומה המאמר מוסיף או סותר",
      "חוזקות, מגבלות והטיות: מה באמת משכנע, מה יכול להסביר את התוצאה אחרת, ומה לא ניתן להסיק",
      "משמעות מעשית והמלצות לפי תחום: מה משתנה בהחלטה בכל תחום, למי התוצאה רלוונטית ולמי לא",
      "שקף סיום מוגדר: סגירת הטיעון, לא סיכום מחדש ולא שקף תודה. המסקנה שצריך לזכור מכל תחום בשורה קצרה אחת לכל תחום או במסר אחד חד, ההחלטה או השאלה הבאה שהקהל יוצא איתה, וחזרה חזותית לרגע או לדימוי מהפתיחה"
    ];
    if (count === core.length) return core.slice();
    if (count < core.length) {
      /* keep the argument and the domain conclusions whole even
         when short: question, design, primary result, domain map,
         domain detail, synthesis, limitations, implication */
      var picks = [0, 2, 4, 5, 6, 10, 12, 13, 14, 1, 3, 7, 11, 8, 9]
        .slice(0, count).sort(function (a, b) { return a - b; });
      return picks.map(function (i) { return core[i]; });
    }
    var roles = core.slice();
    var extras = [
      domain("נוסף, בפירוט מלא"),
      "ראיה נוספת לתחום אחד: המספרים, תת־הקבוצות או הנזקים שמאחורי המסקנה שלו",
      "רגישות התוצאה: ניתוחי רגישות או בדיקות עקביות שדווחו, והאם הם משנים מסקנה של תחום כלשהו",
      "דיוק מול חשיבות: האם האפקט בכל תחום גדול מספיק כדי לשנות החלטה",
      "מה לא דווח: מידע חסר שהקהל צריך לדעת שחסר, ולאיזה תחום הוא חסר"
    ];
    var at = 10; /* deepen the domain block, before synthesis */
    for (var i = 0; roles.length < count; i++)
      roles.splice(at + i, 0, extras[i % extras.length] +
        (i >= extras.length ? " (העמקה נוספת)" : ""));
    return roles;
  };
  PS.articlePromptLines = function (opts, slideCount, range) {
    if (!PS.isArticlePresentation(opts)) return [];
    var roles = PS.articleSlideRoles(slideCount);
    var start = range && range.start ? range.start : 0;
    var end = range && range.end ? range.end : roles.length;
    var lines = [
      "הצגת מאמר, מבנה טיעון מחייב (לא תבנית עיצוב): המצגת מספרת את המאמר כטיעון אחד: שאלה, שיטה, תוצאות, דיון, מגבלות, משמעות. אל תדחוס את כל המאמר לארבעה שקפים ואל תהפוך אותו לסיכום כללי. כל שקף עונה על שאלה אחת, וכותרתו היא הטענה או התשובה, לא תווית פרק יבשה כמו \"שיטות\" בלבד.",
      "לב המאמר קודם למפה: לפני הכתיבה חלץ מהמאמר עצמו את שלד המסקנות שלו. רשום לעצמך כל תחום, קטגוריה, תת־קבוצה או נושא שהמאמר מחלק לפיהם את המסקנות, ואת המסקנה המדויקת של כל אחד, עם הראיה שמאחוריה. אם המאמר מחלק מסקנות לפי תחום, החלוקה הזו היא לב המצגת ולא תוספת בסוף: לפחות שליש מהשקפים, ובמצגת ארוכה כמחציתם, מוקדשים למפת התחומים, למסקנה של כל תחום, לסינתזה ביניהם ולהמלצות לפי תחום. שיטה ורקע נדחסים כדי לפנות להם מקום, לא להפך. שום תחום לא מושמט: תחומים רבים מקובצים רק כשהם קרובים באמת, וגם אז כל תחום נקוב בשמו עם מסקנתו שלו, לא נבלע במסקנה כללית אחת. אם המאמר לא מחלק לפי תחום, עקוב אחרי חלוקת התוצאות והנושאים שלו עצמו ואל תמציא תחומים.",
      "מקור ארוך עשוי להגיע כקטעים מסומנים: תחילת המקור, לב המקור עם מסקנות ודיון ותחומים, וסוף המקור. הקטעים האלה הם המקום שבו המסקנות לפי תחום נמצאות; בנה מהם את בלוק התחומים ואל תסתפק בתקציר ובשיטה מההתחלה. מסקנות לפי תחום לא מופיעות רק בשקף הסיום: מפה שלהן מוקדם, פירוט במרכז, וסגירה לפי תחום בסוף.",
      "מפת השקפים המדויקת למצגת הזו:"
    ];
    for (var i = start; i < Math.min(end, roles.length); i++)
      lines.push("- שקופית " + (i + 1) + " מתוך " + slideCount + ": " + roles[i] + ".");
    lines.push(
      "קומפוזיציית מאמר: הראיה היא הוויזואליה, בצורה שהכיוון החזותי שנבחר למצגת הזו נותן לה. שיטה, תוצאה, השוואה ומגבלה יכולות לקבל כל צורה ויזואלית שמסבירה אותן, זרימה, גרף אפקט עם מרווח סמך, טבלה שעוצבה מחדש למספרים החשובים בלבד, או צורה אחרת שהעולם של המצגת ממציא; אלה אפשרויות, לא שיוך קבוע של צורה לתפקיד. מפת תחומים מראה כל תחום ומסקנתו בבת אחת. לא צילום טבלה מהמאמר, לא קיר טקסט, ולא שקף שהתוכן שלו דחוס בשליש העליון והחצי התחתון ריק. השתמש במלוא גובה 720px: כותרת־טענה, ראיה ויזואלית גדולה במרכז, ושורת פרשנות אחת שמחברת למסר. מספר תמיד עם מכנה, יחידה ומרווח סמך כשדווח; אם לא דווח, אמור בהערות הדובר שלא דווח ואל תמציא. הבחן במפורש בין קשר לסיבתיות, ובין מובהקות סטטיסטית לחשיבות מעשית.",
      "מקצועיות וקריאות בהצגת מאמר, מעל הכול: זו הצגה מדעית לקהל שצריך להבין ולשפוט ראיות, לא מופע. בלי זוהר בשום צורה: בלי טקסט זוהר, בלי text-shadow מטושטש, בלי קווי ניאון, בלי הילה סביב מספרים וכותרות ובלי רקע מטושטש שמתחרה בטקסט. קריאות מניגודיות חדה וקצוות חדים, טיפוגרפיה נקייה עם היררכיה ברורה, כותרת־טענה אחת, ראיה אחת גדולה, ושורת פרשנות אחת. כל מספר קריא מהשורה האחרונה, עם יחידה ומכנה. אם שקף נראה כמו כרזת משחק או לוח בקרה זוהר, הוא לא מקצועי מספיק למאמר, גם אם הוא מרשים.",
      "גרפי ראיה בהצגת מאמר: כשהמאמר מדווח תוצאות מספריות, הראיה מוצגת בגרפים אמיתיים, לא רק במספר ענק או בתרשים דקורטיבי. במצגת של 15 שקופיות לפחות שני גרפי נתונים: התוצאה הראשונית כגרף אפקט עם מרווח סמך, ומסקנות לפי תחום כגרף השוואה, forest plot או טבלת נתונים מעוצבת. כל גרף הוא SVG עם צירים מתויגים, שנתות מספריות, יחידות, ערכים על הנקודות או העמודות, וקו אפס או קו השוואה כשיש. הנתונים מהמאמר בלבד, בדיוק כפי שדווחו, עם מכנה ומרווח סמך; מה שלא דווח לא מומצא ולא מצויר. גרף אחד ברור לשקף, בלי ציר קטוע שמגזים אפקט בלי לסמן זאת.",
      "חשיפה בהצגת מאמר: מפת התחומים ומסקנות התחומים גלויות ושלמות מפתיחת השקף. לא חושפים תחום אחרי תחום בלחיצות ולא נקודה אחרי נקודה; הקהל צריך לראות את החלוקה כולה כדי להשוות בין תחומים. הדגשה או סימון של תחום אחד בכל פעם מותרת כשהמפה כולה כבר נראית. שלב לחיצה שמור רק לרצף שמלמד: זרימת משתתפים, בניית תוצאה, או שאלה ואז תשובה.");
    return lines;
  };

  /* Creative freedom needs actual entropy, and a bare seed number
     is not entropy: the model has no mapping from "482913" to a
     design decision, so an identical prompt (same request, same
     article, same style choice) converged on its modal solution
     every time, dark teal, a huge number in a circle, title at
     the side, footer line. That is what the user saw: a new deck
     nearly identical to the previous one, and he asked whether
     there is full freedom at all. There was freedom on paper and
     none in the input. Two mechanisms make it real, neither of
     them a ban list and neither a template:
     1. The seed selects among directions the model itself
        invents for this topic (see creativeDirectionLines): the
        model silently invents four genuinely different visual
        worlds that all fit, numbers them in the order invented,
        and the seed picks one. No external list of worlds, no
        prescribed palette or layout, but a different build
        genuinely starts from a different direction instead of
        the model's first favourite.
     2. The studio remembers the design fingerprint of the
        user's recent decks and shows it to the model, so "do not
        repeat yourself" is concrete instead of a slogan. A
        deterministic similarity audit then catches a clone that
        slipped through and sends it back for a redesign of the
        visual world, content preserved.
     Repetition across decks is the sign freedom is not real;
     these two make repetition visible and avoidable. */
  PS.creativeDirectionIndex = function (seed, count) {
    count = Math.max(2, parseInt(count, 10) || 4);
    var n = Math.abs(Math.floor(Number(seed) || 0));
    return (n % count) + 1;
  };
  PS.creativeDirectionLines = function (seed) {
    var pick = PS.creativeDirectionIndex(seed, 4);
    return [
      "בחירת כיוון יצירתי לבנייה הזו, לפני כל קוד או מתווה:",
      "- ככלי לחופש ולא כמתכון, המצא בשקט ארבעה עולמות חזותיים שונים באמת שכולם מתאימים לנושא, לקהל ולהכוונת הסגנון שניתנה, אם ניתנה. שונים זה מזה לפחות בשלושה מאלה: מדיום וחומר, בהיר או כהה ומשפחת גוון, קומפוזיציית שער, אמצעי סיפור או מוטיב מרכזי, קול טיפוגרפי, והלוגיקה המרחבית של השקפים. ארבעה וריאציות של אותו רעיון, או אותו עולם בצבעים אחרים, לא נחשבים ארבעה כיוונים.",
      "- מספור אותם בסדר שהמצאת אותם, 1 עד 4, בלי למיין מחדש ובלי להעדיף. הזרע היצירתי של הבנייה הזו הוא " + seed + ", והוא בוחר את כיוון מספר " + pick + " מתוך הארבעה. בנה את המצגת כולה מהכיוון שנבחר והתחייב אליו: אל תמזג אותו עם האחרים, ואל תחזור לכיוון הראשון או המובן מאליו רק כי הוא המועדף עליך. בבנייה הבאה הזרע אחר, כיוון אחר נבחר, ואותו נושא עצמו ייראה אחרת לגמרי.",
      "- הכיוונים כולם שלך ומהנושא: אין כאן רשימת עולמות מוכנה, אין כיוון נכון אחד, והכיוון שנבחר יכול להתפתח ולהשתנות תוך כדי חשיבה אם נולד ממנו רעיון טוב יותר. אם המשתמש נתן הכוונת סגנון או בחר סגנון מהספרייה, ארבעת הכיוונים כולם בתוך ההכוונה הזו, חומר ופלטה ממנה, והשוני ביניהם הוא בקומפוזיציה, באמצעי הסיפור, בטיפוגרפיה ובאופן שבו החומר מספר את הנושא. אם נבחרה פלטה קבועה, ארבעתם בתוכה והשוני הוא במבנה ובסיפור."
    ];
  };

  /* ---- design fingerprint of a built deck ----
     Compact, content-light summary of the solutions a deck used:
     palette, light/dark, fonts, illustration style anchor, the
     semantic class vocabulary, and cover devices. Stored on the
     deck and read back from the recent-decks library, so the
     next build knows concretely what was already done. */
  function fingerprintColors(src) {
    var freq = {};
    function add(hex, weight) {
      hex = String(hex || "").toLowerCase();
      if (hex.length === 4)
        hex = "#" + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
      if (!/^#[0-9a-f]{6}$/.test(hex)) return;
      freq[hex] = (freq[hex] || 0) + (weight || 1);
    }
    var m, re = /#[0-9a-f]{3}(?:[0-9a-f]{3})?\b/gi;
    while ((m = re.exec(src)) !== null) add(m[0], 1);
    var rgbRe = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi;
    while ((m = rgbRe.exec(src)) !== null) {
      var hex = "#" + [m[1], m[2], m[3]].map(function (v) {
        var h = Math.min(255, parseInt(v, 10)).toString(16);
        return h.length === 1 ? "0" + h : h;
      }).join("");
      add(hex, 1);
    }
    /* colours declared as background / CSS variables are the
       palette the eye actually sees; weight them up */
    var bgRe = /(?:background(?:-color)?|--[\w-]*(?:bg|background|surface|ink|accent|paper|panel)[\w-]*)\s*:\s*([^;{}]+)/gi;
    while ((m = bgRe.exec(src)) !== null) {
      var inner = m[1].match(/#[0-9a-f]{3}(?:[0-9a-f]{3})?\b/gi) || [];
      inner.forEach(function (h) { add(h, 4); });
    }
    return Object.keys(freq).sort(function (a, b) {
      return freq[b] - freq[a];
    }).slice(0, 8).map(function (hex) {
      return { hex: hex, weight: freq[hex] };
    });
  }
  function colorRgb(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16),
            parseInt(hex.slice(5, 7), 16)];
  }
  function colorLuminance(hex) {
    var rgb = colorRgb(hex);
    return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  }
  PS.designFingerprint = function (html, meta) {
    meta = meta || {};
    var src = String(html || "")
      .replace(/data:[^\s"')]{80,}/g, "data:asset");
    var colors = fingerprintColors(src);
    var weighted = 0, lum = 0;
    colors.slice(0, 5).forEach(function (c) {
      weighted += c.weight; lum += c.weight * colorLuminance(c.hex);
    });
    var lightness = weighted ? lum / weighted : 0.5;
    var fonts = [], seenFont = {};
    var fm, fontRe = /font-family\s*:\s*([^;{}]+)/gi;
    while ((fm = fontRe.exec(src)) !== null) {
      String(fm[1]).split(",").forEach(function (f) {
        f = f.replace(/["']/g, "").trim().toLowerCase();
        if (f && !seenFont[f] && fonts.length < 6) {
          seenFont[f] = 1; fonts.push(f);
        }
      });
    }
    var anchorMatch = src.match(/STYLE ANCHOR:\s*([^|"<]+)/i);
    var anchor = anchorMatch ? anchorMatch[1].trim().slice(0, 220) : "";
    var generic = { slide: 1, step: 1, visible: 1, notes: 1, active: 1,
      current: 1, reveal: 1, fragment: 1, label: 1, title: 1,
      heading: 1, content: 1, container: 1, wrapper: 1, inner: 1,
      "ps-illustration-missing": 1 };
    var classFreq = {}, cm, classRe = /class\s*=\s*(["'])([^"']+)\1/gi;
    while ((cm = classRe.exec(src)) !== null) {
      cm[2].split(/\s+/).forEach(function (c) {
        c = c.toLowerCase();
        if (c && !generic[c]) classFreq[c] = (classFreq[c] || 0) + 1;
      });
    }
    var classes = Object.keys(classFreq).sort(function (a, b) {
      return classFreq[b] - classFreq[a];
    }).slice(0, 28);
    /* cover devices: what the first slide does */
    var starts = PS.topLevelSlideStarts ? PS.topLevelSlideStarts(src) : [];
    var cover = starts.length
      ? src.slice(starts[0].at,
          starts.length > 1 ? starts[1].at : src.length)
      : src.slice(0, 6000);
    /* devices are usually declared in the stylesheet and only
       used on the cover, so signal detection reads both */
    var styleText = (src.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi) ||
      []).join("\n");
    var coverDevices = cover + "\n" + styleText;
    var maxFont = 0, sm, sizeRe = /font-size\s*:\s*(\d+(?:\.\d+)?)px/gi;
    while ((sm = sizeRe.exec(coverDevices)) !== null)
      maxFont = Math.max(maxFont, parseFloat(sm[1]));
    var coverSignals = [];
    if (maxFont >= 90) coverSignals.push("giant-type");
    if (/border-radius\s*:\s*50%/i.test(coverDevices) ||
        /<circle\b/i.test(cover)) coverSignals.push("circle-device");
    if (/<img\b/i.test(cover)) coverSignals.push("cover-image");
    if (/<svg\b/i.test(cover)) coverSignals.push("cover-svg");
    if (/folio|footer|page-num|slide-num|progress/i.test(coverDevices) ||
        /\b0?1\s*\/\s*\d+/.test(cover)) coverSignals.push("folio-footer");
    if (/text-align\s*:\s*center/i.test(coverDevices))
      coverSignals.push("centred-cover");
    var titleMatch = src.match(/<title[^>]*>([\s\S]*?)<\/title\s*>/i);
    return {
      title: meta.title || (titleMatch
        ? titleMatch[1].replace(/<[^>]+>/g, "").trim().slice(0, 80) : ""),
      colors: colors,
      lightness: Math.round(lightness * 100) / 100,
      dark: lightness < 0.42,
      fonts: fonts,
      anchor: anchor,
      classes: classes,
      coverSignals: coverSignals,
      maxCoverFont: Math.round(maxFont)
    };
  };
  function tokenSet(text) {
    var out = {};
    String(text || "").toLowerCase().split(/[^a-z0-9]+/).forEach(
      function (w) { if (w.length > 2) out[w] = 1; });
    return out;
  }
  function jaccard(a, b) {
    var keysA = Object.keys(a), keysB = Object.keys(b);
    if (!keysA.length || !keysB.length) return 0;
    var inter = keysA.filter(function (k) { return b[k]; }).length;
    return inter / (keysA.length + keysB.length - inter);
  }
  PS.designSimilarity = function (a, b) {
    if (!a || !b) return { score: 0, reasons: [] };
    function paletteScore(x, y) {
      if (!x.length || !y.length) return 0;
      var total = 0, weight = 0;
      x.slice(0, 6).forEach(function (c) {
        var rgb = colorRgb(c.hex), best = 999;
        y.slice(0, 6).forEach(function (d) {
          var other = colorRgb(d.hex);
          var dist = Math.sqrt(Math.pow(rgb[0] - other[0], 2) +
            Math.pow(rgb[1] - other[1], 2) +
            Math.pow(rgb[2] - other[2], 2));
          if (dist < best) best = dist;
        });
        total += c.weight * Math.max(0, 1 - best / 190);
        weight += c.weight;
      });
      return weight ? total / weight : 0;
    }
    var palette = (paletteScore(a.colors || [], b.colors || []) +
      paletteScore(b.colors || [], a.colors || [])) / 2;
    var anchor = jaccard(tokenSet(a.anchor), tokenSet(b.anchor));
    var classSetA = {}, classSetB = {};
    (a.classes || []).forEach(function (c) { classSetA[c] = 1; });
    (b.classes || []).forEach(function (c) { classSetB[c] = 1; });
    var classes = jaccard(classSetA, classSetB);
    var coverA = {}, coverB = {};
    (a.coverSignals || []).forEach(function (c) { coverA[c] = 1; });
    (b.coverSignals || []).forEach(function (c) { coverB[c] = 1; });
    var cover = jaccard(coverA, coverB);
    var fontA = {}, fontB = {};
    (a.fonts || []).forEach(function (c) { fontA[c] = 1; });
    (b.fonts || []).forEach(function (c) { fontB[c] = 1; });
    var fonts = jaccard(fontA, fontB);
    var score = 0.36 * palette + 0.18 * anchor + 0.18 * classes +
      0.16 * cover + 0.12 * fonts;
    var reasons = [];
    if (palette > 0.72) reasons.push("אותה פלטה כמעט");
    if (anchor > 0.5) reasons.push("אותו עוגן סגנון איור");
    if (classes > 0.35) reasons.push("אותו אוצר מבנה וקומפוזיציה");
    if (cover > 0.5) reasons.push("אותם אמצעי שער");
    if (fonts > 0.5) reasons.push("אותה טיפוגרפיה");
    return { score: Math.round(score * 100) / 100, palette: palette,
      anchor: anchor, classes: classes, cover: cover, fonts: fonts,
      reasons: reasons };
  };
  PS.previousDesignLines = function (previous) {
    var list = (previous || []).filter(Boolean).slice(0, 4);
    if (!list.length) return [];
    var lines = [
      "זיכרון עיצובי, מה שכבר נעשה במצגות האחרונות של המשתמש. המצגת הזו נבנית עכשיו ואמורה להיראות כמו יצירה חדשה, לא כמו גרסה נוספת של אחת מהן. זה לא איסור על כלי כלשהו: כל כלי לגיטימי כשהוא נולד מהנושא הזה, אבל שילוב הפתרונות של מצגת קודמת, אותה פלטה עם אותה קומפוזיציית שער ואותו אמצעי סיפור, הוא חזרה ולא חופש. אם הכיוון שנבחר נוחת קרוב לאחת מהן, זה סימן שהוא לא הומצא מחדש:"
    ];
    list.forEach(function (fp, i) {
      var bits = [];
      if (fp.title) bits.push("\"" + fp.title + "\"");
      bits.push(fp.dark ? "עולם כהה" : "עולם בהיר");
      if (fp.colors && fp.colors.length)
        bits.push("פלטה " + fp.colors.slice(0, 5).map(function (c) {
          return c.hex; }).join(" "));
      if (fp.anchor) bits.push("עוגן איור: " + fp.anchor);
      if (fp.fonts && fp.fonts.length)
        bits.push("גופנים: " + fp.fonts.slice(0, 3).join(", "));
      if (fp.coverSignals && fp.coverSignals.length)
        bits.push("שער: " + fp.coverSignals.join(", "));
      if (fp.classes && fp.classes.length)
        bits.push("מבנה: " + fp.classes.slice(0, 10).join(", "));
      lines.push("- מצגת קודמת " + (i + 1) + ": " + bits.join("; ") + ".");
    });
    lines.push("המצא את העולם של המצגת הזו כך שמי שראה את הקודמות יראה מיד שזו יצירה אחרת: חומר או מדיום אחר, או בהיר מול כהה, או משפחת גוון אחרת, או קומפוזיציית שער ואמצעי סיפור אחרים, לפי מה שהנושא וההכוונה מאפשרים. שינוי גוון בלבד על אותו מבנה הוא לא מצגת חדשה.");
    return lines;
  };
  /* Read the fingerprints of the most recent HTML decks from the
     library. Bounded and failure-proof: design memory must never
     block or break a build. */
  PS.recentDesignFingerprints = function (limit) {
    limit = Math.max(1, Math.min(6, parseInt(limit, 10) || 4));
    if (!PS.listRecentDecks || !PS.loadDeckById)
      return Promise.resolve([]);
    var work = PS.listRecentDecks().then(function (list) {
      return Promise.all((list || []).slice(0, limit + 2).map(function (r) {
        return PS.loadDeckById(r.id).then(function (deck) {
          if (!deck) return null;
          if (deck.designFingerprint) return deck.designFingerprint;
          if (deck.html)
            return PS.designFingerprint(deck.html, { title: deck.title });
          if (deck.styleBrief && deck.styleBrief.palette) {
            var pal = deck.styleBrief.palette;
            var colors = [pal.background, pal.surface, pal.ink,
              pal.accent, pal.accent2].filter(Boolean).map(
              function (hex, i) {
                return { hex: String(hex).toLowerCase(),
                  weight: 6 - i };
              });
            return { title: deck.title || "", colors: colors,
              lightness: 0.5, dark: false, fonts: [],
              anchor: deck.styleBrief.illustrationStyle || "",
              classes: [], coverSignals: [], maxCoverFont: 0 };
          }
          return null;
        }).catch(function () { return null; });
      }));
    }).then(function (fps) {
      return fps.filter(Boolean).slice(0, limit);
    }).catch(function () { return []; });
    return Promise.race([work, new Promise(function (resolve) {
      setTimeout(function () { resolve([]); }, 2500);
    })]);
  };


  /* Balanced motion. User feedback in both directions: first an
     article deck opened nearly empty slide after slide, then the
     correction overshot and animation fell to zero. He asked
     explicitly for some animation and some didactic reveal, in
     good taste, not a sweeping ban. So: every slide opens
     readable and substantially complete, AND the deck carries a
     real motion budget, didactic steps on the slides where order
     teaches, entrance/data motion elsewhere. Zero motion is as
     much a failure as click-by-click fragmentation. */
  var STRUCTURE_LINES = [
    "מבנה מוגדר לכל מצגת, בלי קשר לנושא:",
    "- שקף 1 הוא שקף פתיחה מוגדר: בעיקר כותרת, תת־כותרת או שורת נושא אחת, ואיור, דימוי או סצנה מרכזית. לא מלל: בלי פסקאות, בלי רשימת נקודות, בלי רקע, בלי תוצאות ובלי מסקנות. סמן אותו data-slide-role=\"opening\". הוא נפתח שלם, בלי שלבי לחיצה, עם תנועת כניסה קלה אם מתאימה.",
    "- השקף האחרון הוא שקף סיום מוגדר: הוא סוגר את הטיעון או הסיפור, מחזיר לשאלת הפתיחה עם תשובה, החלטה, מסר אחד חד או שאלה לדיון, וחוזר חזותית לרגע מהפתיחה. לא שקף תודה גנרי, לא \"מסקנות מרכזיות\" כתבנית, ולא סיכום של כל המצגת מחדש. סמן אותו data-slide-role=\"closing\". חשיפה קטנה אחת בסופו, המסר או השאלה, היא במקום.",
    "- בין הפתיחה לסיום, כל שקף תוכן עונה על שאלה אחת ומקדם את הטיעון. מספר השקפים המדויק כולל את הפתיחה והסיום."
  ];
  PS.structureLines = function () { return STRUCTURE_LINES.slice(); };
  var REVEAL_POLICY_LINES = [
    "הנפשה וחשיפה בטוב טעם, לא אפס ולא פירור:",
    "- כל שקף נפתח קריא ובעיקרו שלם: כותרת, ויזואליה ובסיס התוכן גלויים מהפתיחה. שקף שנפתח כמעט ריק, רק שורת תחתית או כיתוב קטן, ומתמלא בלחיצות הוא כשל. אבל גם מצגת בלי שום הנפשה וחשיפה היא כשל: המשתמש ביקש במפורש קצת הנפשות וחשיפה דידקטית, לא איסור גורף.",
    "- תקציב תנועה למצגת: בערך שליש משקפי התוכן נושאים רצף דידקטי של 1 עד 3 שלבי לחיצה, במקומות שבהם הסדר עצמו מלמד. בשאר השקפים תנועה קלה בכניסה שמשחקת מעצמה, גרף שגדל לערכיו, הדגשה שעוברת על מפה שכבר גלויה, או חשיפה קטנה אחת בסוף, משפט מסקנה אחרי שהשקף כבר שלם. לפחות שתיים או שלוש הנפשות חתימה שמסבירות תהליך, שינוי, זרימה או השוואה לאורך המצגת.",
    "- רצף מדורג מלא מרוויח את מקומו כשהסדר הוא הנושא: מנוע שנבנה חלק אחרי חלק, עין שמתגלה שכבה אחרי שכבה עם תוויות, זרימת משתתפים, בניית תוצאה בגרף, שאלה ואז תשובה, מנגנון, מבנה או תהליך שהבנייה שלהם היא ההסבר. שקף כזה סמן data-reveal-kind=\"mechanism\" על ה־section. תוויות על תרשים שכבר גלוי יכולות להיחשף אחת אחת כדי לכוון את העין לחלק שמדברים עליו, וזה שימוש דידקטי לגיטימי, לא פירור.",
    "- לא חושפים בלחיצות תוכן שצריך להשוות בבת אחת: מפת תחומים שלמה, טבלה, כרטיסים מקבילים או מסקנות של כל התחומים יחד גלויים מהפתיחה, והדגשה של תחום אחד בכל פעם על המפה הגלויה היא הדרך הנכונה לכוון את העין שם. רשימת נקודות רגילה לא מפוררת ללחיצה לכל נקודה; אם נקודה אחת היא פאנץ' שמשנה את התמונה, היא יכולה להיות החשיפה הקטנה בסוף.",
    "- תקציב שלבים לשקף: בדרך כלל אפס עד שלושה שלבי לחיצה, וארבעה רק במנגנון מורכב שבאמת נבנה בשלבים. מנגנון מרכזי יכול להתנגן כרצף אחד בפתיחת השקף או בשלב אחד שמפעיל את כולו, במקום לפורר אותו ללחיצה לכל אלמנט. לא כל שקף צריך שלבים, אבל מצגת שלמה בלי אף שלב ובלי אף הנפשה מסבירה לא עומדת בבקשה.",
    "- כשיש רצף, מצב הפתיחה עדיין קריא: data-step=\"0\" או תוכן בלי step לכותרת ולבסיס הוויזואליה, וכל שלב מוסיף חלק אחד עם התווית שלו או משנה את המצב בצורה שהקהל לומד ממנה. לפני החזרה עבור שקף שקף ושאל על כל שלב: מה הקהל לומד מההמתנה ללחיצה הזו? אם אין תשובה, הצג את התוכן מהפתיחה עם תנועה קלה. ובסוף שאל גם להפך: איפה המצגת עומדת דוממת במקום שבו תנועה או חשיפה היו מסבירות? תקן את שני הכיוונים."
  ];

  /* Choreography contract, shared by the build, slide-completion
     and AI-edit prompts. The failure it prevents: a deck whose
     scene animation hangs off its own click counter, so a mouse
     click sequences reveal-then-motion through CSS delays while
     arrows/space/wheel reveal without the motion, or both fire
     in the same frame and the transitions merge. Animations must
     belong to a step, so every input route is identical. */
  var CHOREOGRAPHY_LINES = [
    "כוריאוגרפיה, חוקי תנועה מחייבים לכל מצגת:",
    "- פעולה אחת בכל קלט: כל לחיצה, חץ, רווח, גלגלת או החלקה מקדמים בדיוק שלב אחד בתוך השקף, ורק כשנגמרו שלבי השקף עוברים לשקף הבא. אחורה הוא המראה המדויק: שלב אחד אחורה, ואז שקף קודם במצבו הסופי.",
    "- כל אנימציה שייכת לשלב, לא ללחיצה: אלמנט שנחשף, זז או משתנה הוא חלק מאלמנט ה־step שלו, והתנועה שלו מוגדרת ב־CSS על מצב השלב הגלוי, למשל .step{opacity:0;transform:translateY(14px);transition:opacity .55s ease,transform .55s ease} ו־.step.visible{opacity:1;transform:none} ו־.step.visible .car{transform:translateX(-220px);transition:transform .9s ease .5s}. מטפל click נפרד שסופר לחיצות, שרשרת setTimeout שמניחה קצב לחיצות, או אנימציה שעובדת רק בלחיצת עכבר שוברים את האחידות הזו. ככה לחיצה, חצים, רווח, גלגלת ומגע נראים בדיוק אותו דבר.",
    "- סדר בתוך שלב: קודם החשיפה, טקסט, תווית או חלק תרשים נכנסים במעבר של 0.4 עד 0.7 שניות, ורק אחריה תנועת הסצנה, רכב זז, בוכנה נעה, זרימה מתחילה, עם transition-delay של כמשך החשיפה. לא באותו רגע ולא לפני החשיפה. תנועה מרכזית אחת לשלב, לא הכול זז ביחד.",
    "- מעברים נקיים: transition אחד ברור לכל אלמנט, 0.4 עד 0.8 שניות, easing טבעי, בלי קפיצות ובלי הבהובים. המצב הסופי של כל שלב יציב וקריא, וחזרה אחורה מחזירה את המצב הקודם בלי לשבור כלום.",
    "- כל שקף נפתח קריא ובעיקרו שלם, שקף פתיחה תמיד שלם ודליל: כותרת, תת־כותרת ואיור. רצף מדורג בטוב טעם במקומות שבהם הסדר מלמד, מנגנון או מבנה שנבנה חלק אחרי חלק עם תוויות, בניית תוצאה או שאלה ותשובה, וחשיפה קטנה אחת בסוף שקף רגיל היא במקום. לא אפס הנפשה ולא פירור של כל תוכן ללחיצות.",
    "- ניווט אחיד בקוד: פונקציית next() ו־prev() אחת שכל הקלטים, לחיצה, חצים, רווח, גלגלת ומגע, קוראים לה, בלי נתיב ניווט נפרד לאף קלט. window.__PS_GOTO__(i) מציג את שקופית i במצב ההתחלתי שלה, שלבים מוסתרים, כדי שהצגה מהמערכת תתחיל נקי.",
    "- יחידה אחת, שלב אחד: תמונה או תרשים והכיתוב או ההסבר שלו הם אותו step בדיוק, בתוך אותו אלמנט עם אותו data-step. תמונה בשלב אחד והטקסט שלה בשלב אחר משאירים את הקהל עם תמונות ריקות: הקהל לא רואה תמונות ריקות בלי טקסט ואז את כל הטקסט בבת אחת.",
    "- סדר דטרמיניסטי: data-step ממוספר ברצף ובאותו סדר כמו הופעת האלמנטים במסמך, והחשיפה זהה בכל הרצה. מעבר אוטומטי בלי קלט, setInterval, setTimeout שמקדם שקף או שלב, או IntersectionObserver שחושף תוכן מעצמו, שובר את הקצב שהמציג שולט בו. רק לחיצה, חץ, רווח, גלגלת או החלקה מקדמים, וכל קלט אחד מקדם בדיוק שלב אחד שנראה לעין, בלי לחיצות ריקות.",
    "- כיוון וגבולות: במצגת עברית RTL חץ ימני הוא תמיד אחורה וחץ שמאלי הוא תמיד קדימה, לחיצה בקצה הימני של המסך חוזרת אחורה וכל לחיצה אחרת מקדמת. אין מעבר מעגלי בשום כיוון: אחורה בשקף הראשון לא עושה כלום, וקדימה בשקף האחרון נשאר עליו, אנימציית סיום יכולה לרוץ אבל לעולם לא חוזרים לשקף הראשון ולא קופצים מהראשון לאחרון."
  ];

  /* Label timing + professional terminology, shared by the
     build and slide-completion prompts. User feedback on an eye
     deck: a label appeared pointing at empty space and only then
     did the part arrive, and uncommon Hebrew translations
     (מדוכים וקנים with no rods/cones) left the audience unsure
     what the terms meant. A label is meaningless before its
     target exists, and a professional term must be written the
     way the field actually says it. */
  var LABEL_AND_TERMINOLOGY_LINES = [
    "תוויות ומונחים מקצועיים:",
    "- תווית והחלק או התמונה שהיא מתארת מופיעים יחד, באותו שלב חשיפה בדיוק: התווית, קו ההצבעה ונקודת העיגון נכנסים עם החלק עצמו, באותו data-step ובאותו רגע, בלי transition-delay שמפריד ביניהם. לעולם לא תווית שמצביעה על ריק ורק בשלב הבא החלק מופיע מתחתיה, ולא קו הצבעה שממתין למשהו שעוד לא שם. אם התמונה כולה גלויה מהפתיחה, אפשר לחשוף תוויות אחת אחת, אבל רק על חלקים שכבר נראים; חלק שנכנס, זז או מתגלה בתוך מנגנון מקבל את התווית שלו יחד איתו, והתווית נעה איתו.",
    "- מונח מקצועי נכתב בצורה המקובלת באמת בתחום ובקהל הזה, לא בתרגום מילולי: אם המונח המקובל בדיבור ובכתיבה המקצועיים הוא באנגלית, כתוב אותו באנגלית. אם יש מונח עברי מקובל ומוכר, כתוב עברית ובסוגריים את האנגלית, למשל רשתית (retina). אם התרגום העברי נדיר, לא מקובל או לא מובן מיד לקהל, אל תשאיר אותו לבדו: כתוב את המונח המקובל באנגלית, ואם העברית עוזרת הוסף אותה לצידו, למשל קנים (rods) ומדוכים (cones), לא מדוכים וקנים בלי rods/cones. אל תמציא תרגום עברי למונח שהתחום אומר באנגלית.",
    "- אותו כלל בכותרות, בגוף הטקסט, בתוויות ובהערות הדובר. בפעם הראשונה שהמונח מופיע או בתווית שמציגה אותו, קבע את הצורה המלאה והברורה; אחר כך אפשר להמשיך בצורה המקובלת הקצרה, בעקביות, בלי להעמיס סוגריים בכל חזרה ובלי להחליף צורה באמצע המצגת. בתווית צפופה בחר את הצורה שהקהל מזהה מיד, גם אם היא באנגלית."
  ];

  /* Layered scenes, shared by build/completion/edit prompts: the
     user edits decks by hand in the studio, so every scene
     component (moon, car, road) must be its own named element he
     can drag, resize or replace without AI, never baked into one
     flat picture. */
  var LAYERED_SCENE_LINES = [
    "איורים וסצנות בשכבות, כדי שאפשר יהיה לערוך כל רכיב בנפרד בלי AI:",
    "- קודם רעיון סצנה אחד מתואם, ורק אז חלוקה לשכבות: חשוב קודם איך התמונה נראית כשלם, קומפוזיציה, סיפור, רגע אחד, ורק אחר כך חלק את אותה סצנה בדיוק לשכבות שלה. השכבות הן חלקים של תמונה אחת מתואמת, לא רכיבים שנבנים בנפרד ולא קשורים זה לזה: אותה פלטה, אותו אור וכיוון צל, אותה פרספקטיבה וקנה מידה, מיקומים מתואמים זה לזה ולרקע, כך שהסצנה נראית כמו איור אחד שלם גם כשהיא בנויה מאלמנטים נפרדים.",
    "- כל סצנה נבנית מאלמנטים נפרדים בשכבות, כשזה אפשרי: ירח, רכב, כביש, עץ, בוכנה, לב, כל רכיב הוא אלמנט משלו, SVG או div, עם שם ברור ב־class או ב־data-name, למשל class=\"scene-moon\" או data-name=\"car\", במיקום ובגודל משלו. המשתמש מזיז, משנה גודל ומחליף כל רכיב בנפרד בעורך, אז סצנה שלמה אפויה לתמונה שטוחה אחת, כשאפשר לבנות אותה מרכיבים, סוגרת את העריכה הזו.",
    "- תמונה מיוצרת (img data-illustration) יכולה להיות רקע, אווירה, או הנושא המרכזי עצמו, לפי מה שמשרת את השקף. רכיבים שהמשתמש עשוי להזיז, לשנות או להחליף, רכב, דמות, ירח, חלק תרשים, עובדים טוב כשהם אלמנטים נפרדים ב־SVG או ב־divים עם שמות ברורים מעליה או לצידה.",
    "- כל רכיב שכבה עומד בפני עצמו: מיקום מוחלט או זרימה ברורה, גודל מפורש, בלי תלות בפיקסלים של תמונה מתחתיו, ובלי לחתוך רכיב אחד לשני חצאים בשתי תמונות. תווית של רכיב יושבת בתוך האלמנט שלו או צמודה אליו, כך שהזזת הרכיב מזיזה גם את התווית."
  ];

  /* One visual language per deck, invented by the model for
     this topic: the HSP deck mixed a schematic SVG, a clinical
     photograph and higher-finish generated images, so no slide
     looked like it belonged with the next. Unity is a quality
     direction, not a style ban: any medium can be the language,
     including photography when the photo itself is the evidence,
     as long as the whole deck speaks it. Every generated
     illustration carries the same STYLE ANCHOR phrase verbatim,
     which the fill pass normalizes to one anchor, so independent
     image generations still come back from the same hand. */
  var VISUAL_LANGUAGE_LINES = [
    "שפה ויזואלית אחת למצגת כולה, שאתה ממציא לנושא הזה:",
    "- לפני הקוד, החלט מהי השפה: מדיום וחומר אחד, פלטה מדויקת, אור וכיוון צל, רמת גימור, מוטיב או דמות שחוזרים, וטיפול אחד בתוויות. הגדר את הפלטה והחומריות כמשתני CSS וחזור אליהם בכל שקף. הקומפוזיציות משתנות משקף לשקף, השפה נשארת אותה שפה, ככה המצגת נראית כמו יצירה אחת ולא אוסף שקפים ממקורות שונים.",
    "- כל ויזואליה מדברת את אותה שפה באותה רמת גימור: תרשים SVG מצויר באותו מדיום, אותם קווים, הצללה, מרקם ופלטה כמו האיורים המיוצרים, ותמונה מיוצרת באותו חומר ואור כמו התרשימים. שקף אחד סכמטי ופשוט, שקף שני צילומי ושלישי מושקע ברמה אחרת נקראים כחוסר אחידות, גם אם כל אחד בפני עצמו סביר.",
    "- המדיום עצמו חופשי לגמרי: פלסטלינה, צבעי מים, שרטוט טכני, קולאז׳ נייר, צילום דוקומנטרי, רינדור ריאליסטי, כל מה שהנושא והקהל מבקשים. כשהתמונה היא הראיה עצמה, למשל ממצא קליני שצריך לראות כמו שהוא, שפה צילומית יכולה להיות השפה של כל המצגת, והתרשימים והתוויות משתלבים בה כהערות על הצילום או כשרטוט באותו גימור, לא כשפה שנייה שנחתה באמצע.",
    "- כל מקום איור מתחיל באותו עוגן סגנון בדיוק, מילה במילה: <img data-illustration=\"STYLE ANCHOR: <מדיום, חומר, פלטה, אור וגימור באנגלית> | <הסצנה הספציפית של השקף הזה, בלי טקסט באיור>\" alt=\"תיאור בעברית\">. העוגן זהה בכל מקומות האיור במצגת, רק הסצנה משתנה, כי כל איור נוצר בנפרד והעוגן הוא מה שמחזיר אותם מאותה יד.",
    "- חופש אמיתי בעיצוב: אין רשימת איסורים. רקע מאחורי מילים, פאנל, צ׳יפ, גרדיאנט, אותיות ענק, מסגרת, כל כלי כזה לגיטימי כשהוא מתאים למצגת הספציפית הזו ומעוצב מהפלטה והחומר שלה. מה שמעיד על היעדר חופש הוא חזרה: אותו פתרון בדיוק בכל מצגת, בלי קשר לנושא. אם אלמנט היה יכול לעבור כמו שהוא למצגת על נושא אחר, הוא כנראה לא הומצא למצגת הזו."
  ];

  /* Mechanism animation + composition contract, shared by build,
     completion and edit prompts. User feedback on a myocardial
     infarction deck: composition was messy on many slides, letters
     overlapped each other, and the animation was flat shapes laid
     on top of each other half-heartedly, MS-Paint style, instead
     of a mechanism actually developing over time (plaque ruptures,
     fibrin arrives, a clot forms; a catheter enters the artery and
     inflates a balloon). Reveal alone is not animation. */
  var MECHANISM_LINES = [
    "אנימציית מנגנון, לא רק חשיפה:",
    "- לפחות תהליך מרכזי אחד במצגת מונפש באמת לאורך זמן, עם שלבי ביניים: לא אלמנט שנחשף ב־fade וזהו, אלא מנגנון שמתפתח מול העיניים במשך 1.5 עד 4 שניות, מצב התחלתי, מצבי ביניים, ומצב סופי, כך שהקהל רואה סיבה ותוצאה קורות. דוגמאות לרמה הנדרשת: פלאק בדופן עורק נסדק ונשבר, טסיות ופיברין מגיעים בזרם, רשת פיברין נארגת והקריש גדל וחוסם את החלל; צנתר נכנס לתוך העורק לאורך נתיב, מגיע לחסימה, הבלון מתנפח בהדרגה ודוחק את הפלאק לדופן, והזרימה חוזרת. אותו עיקרון בכל נושא: בוכנה שדוחסת ומציתה, חום שזורם במעגל, מים שממלאים, אות שעובר בעצב.",
    "- טכניקה בקוד: @keyframes עם כמה תחנות ביניים (לא רק from/to), transition ארוך של 1.2 שניות ומעלה על transform/opacity/clip-path, stroke-dashoffset לציור נתיב או זרימה לאורך קו, offset-path או translate לאורך מסלול, scale הדרגתי של בלון או קריש, חלקיקים קטנים שזורמים בכיוון אחד. שלב step אחד יכול להפעיל רצף שלם עם transition-delay מדורג בין רכיבים, כל רכיב מתחיל כשהקודם כמעט סיים, כמו סיפור קצר בתוך השלב.",
    "- התווית עוקבת אחרי החלק הנע או מופיעה כשהוא מגיע למקומו, לא מרחפת במקום קבוע בזמן שהסצנה משתנה מתחתיה. אם חלק זז מרחק גדול, התווית שלו זזה איתו באותו transform.",
    "- גימור ברמה אחת: רכיב סצנה נראה גמור כשהוא נושא את החומריות של העולם החזותי, הצללה או גרדיאנט, עובי קו משתנה, צל רך, מרקם, ברק ופרטים קטנים שמסבירים, חתך דופן עם שכבות למשל. צורה גאומטרית חשופה במילוי שטוח אחד ליד איור מושקע נראית כמו סקיצה שנשכחה, ומורידה את כל השקף.",
    "- אנימציה היא הסבר, לא קישוט: כל תנועה עונה על שאלה, מה זז, לאן, ומה זה גורם. תנועה שלא מסבירה כלום, ריחוף, סיבוב דקורטיבי, פעימה על כל דבר, מוחקת את האפקט של התנועה שכן מסבירה."
  ];
  var COMPOSITION_LINES = [
    "קומפוזיציה מאוזנת בכל שקף, בלי בלגן ובלי חפיפות:",
    "- נקודת מוקד אחת ברורה לשקף: האלמנט החשוב ביותר הוא הגדול או הבולט ביותר, והעין יודעת לאן ללכת קודם. היררכיה בגדלים: כותרת, ויזואליה מרכזית, הסבר, תוויות, בסדר גודל יורד וברור, לא הכול באותו גודל ובאותו משקל.",
    "- מרחב נשימה: שוליים של לפחות 48px מקצות השקף, רווח נדיב בין גושים, והויזואליה המרכזית תופסת בערך 40 עד 60 אחוז מהשקף. אזור ריק מכוון הוא חלק מהקומפוזיציה, לא תקלה שצריך למלא. שקף צפוף שבו כל פינה מלאה ושקף ריק שבו הכול קטן באמצע הם שניהם כשל קומפוזיציה.",
    "- אזור טקסט ואזור ויזואליה מופרדים או משולבים בכוונה: טקסט לא יושב על חלקי תרשים, תווית לא מכסה את החלק שהיא מתארת, ושום אות לא עולה על אות אחרת. לפני החזרה, עבור שקף שקף וודא שאין שתי תיבות טקסט או תוויות שחופפות, אין טקסט שנחתך בקצה, ואין אלמנט שיוצא מגבולות 1280×720.",
    "- יישור מכוון: אלמנטים חולקים קווי יישור, שוליים, מרכזים, קו בסיס, גם בקומפוזיציה אסימטרית. מיקום שנראה מקרי, כמה פיקסלים מהיישור, נראה כמו בלגן גם כשהתוכן נכון.",
    "- איזון משקל: גוש כבד בצד אחד מאוזן בכותרת, מספר או מרחב ריק בצד השני. לא כל התוכן דחוס בחצי אחד של השקף כשהחצי השני ריק בלי סיבה."
  ];

  /* Absolute creative freedom with a high expectation. The
     studio does not prescribe a template, structure, medium,
     composition, typography, motion language or way of teaching.
     Guidance and examples in these prompts are starting points
     for judgement, never a recipe to obey. The only boundaries
     are the user's explicit request, truth and sources,
     readability, the exact slide count, and the technical
     contract that lets the deck present, edit and export. */
  var CREATIVE_FREEDOM_LINES = [
    "חופש מוחלט למודל, עם ציפייה לתוצאה מושלמת:",
    "- יש לך חופש מוחלט בדרך: אין תבנית, מבנה, סגנון, מדיום, חומר, קומפוזיציה, טיפוגרפיה, שפת תנועה או דרך העברת חומר שמוכתבים לך. אתה יכול להמציא את צורת המצגת כולה מהנושא, מהקהל ומהבקשה, כולל דרך שלא הופיעה כאן מעולם.",
    "- כל דוגמה, הכוונה או אפשרות בפרומפט היא נקודת מוצא לחשיבה, לא מתכון, לא רשימת חובה ולא גבול לדמיון. אם דרך אחרת תיתן מצגת טובה יותר, מקורית יותר וברורה יותר, בחר בה גם אם היא שוברת מוסכמה עיצובית או את הצורה שבה מצגות בדרך כלל נראות.",
    "- הציפייה היא למצגת ברמה גבוהה, מקורית ומושלמת ככל האפשר: כל החלטה, תוכן, מבנה, ויזואליה, תנועה וקצב, משרתת את ההבנה והחוויה של הקהל הזה בנושא הזה. לא מצגת תקינה בלבד, לא יפה בלבד, ולא חכמה בלבד, אלא יצירה אחת שלמה שמרגישה כאילו נולדה בדיוק בשביל הרגע הזה.",
    "- הגבולות היחידים הם בקשת המשתמש המפורשת, אמת ומקורות, קריאות ונגישות, מספר השקפים המדויק, והחוזה הטכני שמאפשר להציג, לערוך ולייצא את הקובץ. בתוך אלה, שיפוטך היצירתי הוא הסמכות."
  ];
  PS.creativeFreedomLines = function () {
    return CREATIVE_FREEDOM_LINES.slice();
  };

  /* Original animation is a way of thinking, not entrance
     decoration. The design-thinking stage invents the motion
     language from the subject, and the final HTML stage must
     realise it with the tools already in the document: SVG,
     CSS transforms/clip/mask/path drawing, charts, layered
     components and a small deterministic navigation script. */
  var CREATIVE_ANIMATION_LINES = [
    "הנפשות מקוריות שעוזרות להבין, לא קישוט כניסה:",
    "- לכל הנפשה יש תפקיד הסברי אחד ברור: להראות סיבה ותוצאה, שינוי לאורך זמן, זרימה, גדילה או הצטברות, מעבר קנה מידה, פירוק למרכיבים, השוואה, או את הרגע שבו מצב אחד הופך לאחר. אם אי אפשר לנסח מה הקהל מבין מהתנועה שלא הבין מהמצב הסטטי, זו לא הנפשה שצריכה להיות שם.",
    "- המצא שתיים או שלוש הנפשות חתימה למצגת הזו מתוך החומר והעולם החזותי שלה: למשל מבנה שנפתח לשכבות, נתיב שנצייר תוך כדי תנועה של חלקיק או דמות, חתך שמתקרב לפרט ואז חוזר לשלם, גרף שגדל לערכים האמיתיים, שני מצבים שמתחלפים ב־wipe או morph, אובייקט אחד שנוסע בין שקפים ומשנה תפקיד, או חומר שמתעוות, נמס, מתקפל או מתגבש כשהרעיון משתנה. אלה כיווני חשיבה, לא תפריט חובה ולא תבנית; בחר או המצא את מה שהנושא עצמו מבקש.",
    "- fade, slide-up ו־scale קטן בכניסה הם תנועת מעבר בלבד, לא הנפשת ההסבר של המצגת. אל תחזור על אותה כניסה בכל שקף ואל תנפיש כל אלמנט. תנועה חזקה אחת במקום הנכון, עם מצב סופי יציב וקריא, שווה יותר מעשרה ריחופים.",
    "- בנה את ההנפשה מהכלים שיש במסמך: SVG בשכבות עם שמות, @keyframes עם תחנות ביניים, transform, clip-path, mask, stroke-dashoffset, offset-path, מעברי צבע וצורה, גרפים שמתמלאים לערך, ורצף step אחד שמפעיל סיפור תנועה שלם. התווית נעה עם החלק או מופיעה כשהוא מגיע למקומו. בלי ספריות חיצוניות ובלי תלות באינטרנט.",
    "- רצף התנועה נאמן לתוכן: כיוון הזרימה, סדר האירועים, יחסי הגדלים והערכים בגרף אינם מתעוותים בשביל אפקט. בהצגת מאמר, הנפשה יכולה לבנות תוצאה או להדגיש תחום במפה שכבר גלויה, אבל לא להסתיר מסקנות תחומים בלחיצות ולא להפוך ראיה למופע זוהר."
  ];
  PS.creativeAnimationLines = function () {
    return CREATIVE_ANIMATION_LINES.slice();
  };

  /* The four build stages the user asked for. Stages 1-3 are
     separate model runs whose written output is passed forward;
     stage 4 is the HTML design itself. Exact-count repair,
     self-review, reliability marking and illustration filling
     remain quality controls after stage 4, not extra stages. */
  PS.BUILD_STAGES = [
    { id: "material", number: 1,
      label: "לומד ומבין את החומר והנושא" },
    { id: "narrative", number: 2,
      label: "בונה עלילה, רצף וזרימה" },
    { id: "design-thinking", number: 3,
      label: "חושב על העיצוב" },
    { id: "design", number: 4,
      label: "מעצב את המצגת כ־HTML" }
  ];
  function stageContextLines(opts, slideCount) {
    var request = String(opts.request || "").trim();
    var lines = [
      "בקשת המשתמש: \"" + request + "\"",
      "מספר שקופיות מחייב למצגת הסופית: בדיוק " + slideCount +
        ", כולל שער וסיום.",
      opts.audience
        ? "קהל יעד: " + String(opts.audience).trim() +
          ". התאם אליו עומק, דוגמאות, מונחים וטון."
        : "",
      PS.styleDirectionLines ? PS.styleDirectionLines(opts).join("\n") : "",
      STRUCTURE_LINES.join("\n"),
      PS.articlePromptLines(opts, slideCount).join("\n"),
      CREATIVE_FREEDOM_LINES.join("\n"),
      "מיקוד מחייב: כל שלב עוסק בדיוק בנושא שביקש המשתמש. נושא סמוך נכנס רק כהקשר קצר שהנושא עצמו צריך; עומק בתוך הנושא עדיף על רוחב מחוצה לו."
    ];
    return lines.filter(Boolean);
  }
  PS.buildStagePrompt = function (stageId, opts, previous) {
    opts = opts || {};
    previous = previous || {};
    var request = String(opts.request || "").trim();
    var slideCount = PS.resolveSlideCount(request, opts.slideCount);
    var seed = typeof opts.seed === "number" ? opts.seed : 0;
    var context = stageContextLines(opts, slideCount);
    if (stageId === "material") {
      return [
        "שלב 1 מתוך 4 בבניית מצגת: ללמוד ולהבין את החומר והנושא.",
        "בשלב הזה לא בונים עלילה, לא מחלקים לשקפים, לא מעצבים ולא כותבים HTML. קודם מבינים באמת מה צריך ללמד, מה ידוע, מה לא ידוע, ואיך הרעיונות תלויים זה בזה. בקרות איכות אינן חלק מהשלב הזה.",
        context.join("\n"),
        (PS.sourcesPromptLines && (opts.sources || []).length
          ? PS.sourcesPromptLines(opts.sources, opts.sourceScope).join("\n")
          : (PS.reliabilityPromptLines
              ? PS.reliabilityPromptLines([], opts.sourceScope).join("\n")
              : "")),
        (PS.coveragePromptLines && (opts.sources || []).length
          ? PS.coveragePromptLines(opts.sources).join("\n")
          : ""),
        "החזר תיק הבנה אחד, בעברית אם הבקשה בעברית, בצורה ובמבנה שתבחר. כסה לעומק את כל אלה:",
        "1. השאלה המרכזית: מה הקהל צריך להבין או להחליט בסוף, במשפט אחד חד.",
        "2. מה חשוב שיבינו: המסר, ההחלטה או שינוי החשיבה שהקהל צריך לצאת איתם, ומה משני שאפשר לדחוס. מה הקהל כבר יודע ומה הוא עלול להבין לא נכון: ידע קודם סביר, תפיסות שגויות, ונקודות הבלבול שצריך לפרק.",
        "3. מושגים: הפרד במפורש בין מושגים שצריך להסביר לקהל הזה, עם ההסבר הקצר והמדויק לכל אחד, לבין מושגים מובנים מאליהם שאפשר להשתמש בהם בלי לעצור. סדר את המושגים לפי התלויות ביניהם. כל מונח מקצועי בצורה המקובלת בתחום, אנגלית כשהיא המקובלת, עברית עם אנגלית בסוגריים כשיש עברית מקובלת, בלי תרגום נדיר לבדו.",
        "4. מנגנונים וסיבתיות: מה גורם למה, באיזה סדר, מה משתנה לאורך זמן, ומהו ההבדל בין קשר לסיבתיות כשזה רלוונטי.",
        "5. ראיות ומספרים: העובדות, המספרים, היחידות, המכנים, מרווחי הסמך וההשוואות שחייבים להופיע, עם עוגן מקור [S#] כשיש מקורות שהועלו. אל תמציא עובדה, מספר, מחקר או ציטוט. אם משהו לא ידוע או לא דווח, כתוב זאת במפורש.",
        "6. לב החומר: אם זה מאמר, קרא אותו כמו Journal Club: שאלת המחקר, שיטות, אוכלוסייה, חשיפה מול השוואה, תוצאים, תוצאות, דיון, מגבלות ומשמעות, וחלץ קודם את שלד המסקנות שלו עצמו, כל תחום או קטגוריה ומסקנתו המדויקת והראיה מאחוריה. אם זה נושא לימודי, מהו הרעיון שאם הקהל זוכר רק אותו, המצגת הצליחה.",
        "7. גרפים ותמונות מהראיות: אילו גרפים צריך לשחזר במדויק מהנתונים של המאמר, עם הערכים, המכנים, היחידות ומרווחי הסמך כפי שדווחו, ואילו תמונות או איורים יסבירו טוב יותר מגרף. גרף משוחזר נאמן למספרים, לא ציור של הרושם. מה שלא דווח לא מומצא.",
        "8. דוגמאות ואנלוגיות: דוגמה קונקרטית אחת לפחות לכל רעיון קשה, מהחיים או מהמקצוע של הקהל, בלי אנלוגיה שמעוותת את המנגנון.",
        "9. מה אפשר להראות בתנועה: אילו תהליכים, שינויים, זרימות, השוואות או מעברי קנה מידה יובנו טוב יותר אם יתפתחו מול העיניים, ומה חייב להישאר סטטי וגלוי כדי להשוות.",
        "10. כיסוי: אם ניתנה רשימת כיסוי [C1], [C2] וכן הלאה, סיים בטבלת כיסוי קצרה שנותנת מענה לכל פריט: מה הוא אומר, מה המסקנה או הראיה שלו, והאם הוא לב המצגת, תומך, או רקע שאפשר לדחוס. שום פריט לא נעלם בלי החלטה מנומקת.",
        "11. גבולות: מה לא לטעון, מה מחוץ לנושא, ואילו פרטים אפשר להשמיט בלי לפגוע בהבנה.",
        "כתוב לעומק אבל בלי נפח מיותר: זהו תיק העבודה שממנו ייבנו העלילה והעיצוב, לא סיכום לפרסום. בלי HTML ובלי רשימת שקפים."
      ].filter(Boolean).join("\n\n");
    }
    if (stageId === "narrative") {
      return [
        "שלב 2 מתוך 4 בבניית מצגת: לבנות עלילה, רצף וזרימה.",
        "בשלב הזה לא מעצבים ולא כותבים HTML. לוקחים את תיק ההבנה משלב 1 והופכים אותו לסיפור אחד שמתקדם, שבו כל שקף מרוויח את מקומו ומכין את הבא. בקרות איכות אינן חלק מהשלב הזה.",
        context.join("\n"),
        (PS.coveragePromptLines && (opts.sources || []).length
          ? PS.coveragePromptLines(opts.sources).join("\n")
          : ""),
        "תיק ההבנה משלב 1:\n" + String(previous.material || ""),
        (PS.styleGuidePrompt
          ? PS.styleGuidePrompt({ part: "wording" }) : ""),
        PS.creativeDirectionLines(seed).join("\n"),
        PS.previousDesignLines(opts.previousDesigns).join("\n"),
        "הסגנון הוא חלק מהעלילה מההתחלה: אם נבחר סגנון מספרייה או הכוונת סגנון, העלילה נבנית בתוכו, למשל לוח מחיק שעליו הכול נכתב ומצויר, או פלסטלינה שבה הכול מפוסל. אם הסגנון חופשי, הכיוון היצירתי שנבחר למעלה הוא העולם של הסיפור, וקבע לו כאן פלטת צבעים, חומר ומדיום, כמות איורים מול מילים והוראה כללית אחת. שלב העיצוב יבצע את העולם הזה, לא יבחר אחר.",
        "החזר תוכנית עלילה אחת, בצורה ובמבנה שתבחר. כסה לעומק את כל אלה:",
        "1. קו העלילה: פתיחה שמציבה שאלה, מתח או רגע; התפתחות שכל צעד בה משנה את מה שהקהל מבין; נקודת מפנה או שיא; וסיום שמחזיר לפתיחה עם תשובה, החלטה או מסר. לא רשימת נושאים ולא סיכום פרקים.",
        "2. מפת " + slideCount + " השקפים: בדיוק " + slideCount +
          " שורות, אחת לכל שקף, וכל שורה מתחילה בדיוק בפורמט \"שקף N/" +
          slideCount + ":\" כדי שהבקרה תוכל לספור אותן. שקף 1 הוא שקף הפתיחה המוגדר והדליל, כותרת ותת־כותרת ואיור, ושקף " +
          slideCount + " הוא שקף הסיום המוגדר שסוגר את הטיעון. בכל שורה: כותרת־טענה או שאלה, הרעיון האחד של השקף, הראיה או הדוגמה שמחזיקה אותו, מה הקהל מבין עכשיו שלא הבין בשקף הקודם, ואילו פריטי כיסוי [C#] השקף נושא. כל פריט כיסוי משובץ לפחות לשקף אחד, ושום חלק מהמאמר לא נשאר בלי בית.",
        "3. מעברים: איך כל שקף נובע מהקודם ופותח את הבא, במילים או בשאלה שהקהל שואל בדיוק אז. אם שקף יכול לעבור מקום בלי שיישבר כלום, הרצף עדיין לא עלילה; תקן אותו.",
        "4. קצב: איפה מאטים למנגנון קשה, איפה מדחסים רקע, איפה נותנים למספר או להשוואה לנשום, ואיפה לא חוזרים על אותה טענה בניסוח אחר.",
        "5. רגעי הבנה בתנועה: באילו שקפים סדר, תהליך או שינוי הם עצמם ההסבר, ומה צריך להתפתח שם מול העיניים. זהו תפקיד התנועה בסיפור, עדיין בלי לעצב אותה.",
        "6. סיום: המשפט או ההחלטה שהקהל יוצא איתם, ואיך הסיום סוגר את שאלת הפתיחה במקום לסכם הכול מחדש.",
        "אם זה מאמר, העלילה היא טיעון המאמר: שאלה, שיטה דחוסה, תוצאה ראשונית, ואז בלוק מרכזי של המסקנות לפי תחום או לפי חלוקת המאמר עצמו, מפה, פירוט לכל תחום, סינתזה, מגבלות ומשמעות. שום תחום לא מושמט ולא נדחק לשורת סיום.",
        "בלי פריסות מפורטות ובלי קוד, אבל עם העולם החזותי כחלק מהסיפור: סיפור, סדר, זרימה והסגנון שבו הם מסופרים."
      ].filter(Boolean).join("\n\n");
    }
    if (stageId === "design-thinking") {
      return [
        "שלב 3 מתוך 4 בבניית מצגת: לחשוב על העיצוב.",
        "בשלב הזה עדיין לא כותבים HTML. ממציאים עולם חזותי אחד מקורי לנושא הזה, מתכננים איך כל שקף נראה ואיך התנועה מסבירה, כך ששלב 4 יוכל לעצב בלי לאלתר את הרעיון תוך כדי קוד. בקרות איכות אינן חלק מהשלב הזה.",
        context.join("\n"),
        "תיק ההבנה משלב 1:\n" + String(previous.material || ""),
        "תוכנית העלילה משלב 2:\n" + String(previous.narrative || ""),
        "העולם החזותי כבר נבחר בשלב העלילה, כי הסגנון הוא חלק מהסיפור: בצע אותו כאן לעומק, אל תבחר עולם אחר ואל תחזור לכיוון מובן מאליו. אם נבחר סגנון מספרייה, הפלטה, החומר, כמות האיורים מול המילים וההוראה הכללית שלו מחייבים כל שקף, כולל גרפים ותוויות, למשל בלוח מחיק הכול לוח.",
        PS.previousDesignLines(opts.previousDesigns).join("\n"),
        (PS.styleGuidePrompt
          ? PS.styleGuidePrompt({ part: "visual" }) : ""),
        "החזר תוכנית עיצוב אחת, בצורה ובמבנה שתבחר. כסה לעומק את כל אלה:",
        "1. העולם החזותי: מדיום וחומר אחד, פלטה מדויקת, אור וצל, טיפוגרפיה, מוטיב או דמות חוזרים, וטיפול אחד בתוויות. הסבר למה העולם הזה נולד מהנושא ולא יכול לעבור כמו שהוא למצגת אחרת. חופש מלא: אין רשימת איסורים, והמבחן הוא מקוריות ואיכות, לא ציות לכלל.",
        "2. לוגיקה מרחבית: איך השקפים מרגישים כיצירה אחת ועדיין משתנים עם התוכן. מה נשאר קבוע בשפה ומה משתנה בקומפוזיציה, בלי תבנית שחוזרת עם טקסט אחר.",
        "3. תוכנית שקף־שקף: בדיוק " + slideCount +
          " שורות לפי תוכנית העלילה, וכל שורה מתחילה בדיוק בפורמט \"שקף N/" +
          slideCount + ":\" כדי שהבקרה תוכל לספור אותן. בכל שורה: הפריסה של השקף, נקודת המוקד, הוויזואליה שמסבירה את הרעיון בעצמה, האיור או הגרף המדויק שיופיע בו, היחס בין טקסט לוויזואליה, ההנפשה או החשיפה שלו, ואילו רכיבי סצנה נפרדים בשכבות עם שמות כדי שאפשר יהיה לערוך אותם. שקף 1 דליל, כותרת ותת־כותרת ואיור; השקף האחרון סוגר את הטיעון וחוזר חזותית לפתיחה.",
        "4. שפת תנועה מקורית: שתיים או שלוש הנפשות חתימה שנולדות מהחומר, מהמנגנון או מהנתונים של המצגת הזו. לכל אחת: מה זז, מה משתנה, באיזה סדר, ומה הקהל מבין מהתנועה. תנועת כניסה קלה בשאר השקפים, בלי אותה כניסה בכל שקף.",
        CREATIVE_ANIMATION_LINES.join("\n"),
        "5. חשיפה בטוב טעם: כל שקף נפתח קריא ובעיקרו שלם, ובערך שליש משקפי התוכן נושאים רצף דידקטי של 1 עד 3 שלבים כשהסדר מלמד, מנגנון או מבנה שנבנה חלק אחרי חלק עם תוויות שמופיעות יחד עם החלק, בניית תוצאה בגרף, או שאלה ואז תשובה. מפות, טבלאות ומסקנות לפי תחום גלויות מהפתיחה להשוואה, עם הדגשה שעוברת עליהן. לא אפס הנפשה ולא פירור של כל תוכן ללחיצות. ציין בתוכנית השקף־שקף אילו שקפים נושאים שלבים ומה כל שלב מלמד.",
        "6. איורים ונתונים: איפה SVG מצויר מסביר טוב יותר, איפה איור מיוצר נושא את הסצנה, ואיפה גרף נתונים אמיתי הוא הראיה. קבע STYLE ANCHOR אחד באנגלית, מילה במילה, לכל מקומות האיור, ורשום את הסצנה של כל איור. גרפים רק מנתונים אמיתיים מהחומר, עם צירים, שנתות, יחידות וערכים.",
        "7. קריאות כחלק מהיופי: היררכיה, מרחב נשימה, ניגודיות, תוויות על החלקים, וטקסט שלא נעלם על תמונה ולא חופף. בלי זוהר ובלי טקסט מטושטש. בהצגת מאמר, מקצועיות וראיה ברורה קודמות למופע.",
        "בלי HTML ובלי CSS. רק החלטות עיצוב חדות ששלב 4 חייב לבצע."
      ].filter(Boolean).join("\n\n");
    }
    return "";
  };

  /* Controls between stages, thin mediator: the system does not
     write the deck, it only checks that the plan the model made
     is complete before the next stage builds on it. A narrative
     or design plan whose slide map drifts to 9 rows for a
     15-slide request is corrected there, cheaply, instead of
     stage 4 faithfully building the wrong deck. */
  PS.stageSlideMap = function (text, slideCount) {
    var found = {}, re = /(?:שקף|שקופית|slide)\s*(\d{1,2})\s*\/\s*(\d{1,2})/gi, m;
    while ((m = re.exec(String(text || ""))) !== null) {
      var n = parseInt(m[1], 10), total = parseInt(m[2], 10);
      if (total === slideCount && n >= 1 && n <= slideCount)
        found[n] = true;
    }
    var missing = [];
    for (var i = 1; i <= slideCount; i++)
      if (!found[i]) missing.push(i);
    return { found: Object.keys(found).length, missing: missing,
      complete: missing.length === 0 };
  };
  PS.missingCoverageIds = function (text, sources) {
    var items = PS.sourceCoverageItems
      ? PS.sourceCoverageItems(sources) : [];
    var hay = String(text || "");
    return items.filter(function (it) {
      return hay.indexOf("[" + it.id + "]") < 0 &&
        hay.indexOf(it.id + ":") < 0;
    });
  };

  PS.buildScratchPrompt = function (opts) {
    opts = opts || {};
    var request = String(opts.request || "").trim();
    var slideCount = PS.resolveSlideCount(request, opts.slideCount);
    var audience = String(opts.audience || "").trim();
    var visualMode = opts.visualMode || "free-ai";
    var seed = typeof opts.seed === "number" ? opts.seed
      : Math.floor(Math.random() * 1000000);
    var lines = [
      "אתה בונה מצגת שלמה מאפס, כקובץ HTML עצמאי אחד. אין תבנית, אין מערכת עיצוב מוכנה, אין פריסות קבועות: אתה ממציא את העולם החזותי, המבנה, הטיפוגרפיה, הצבעים, האנימציות והחשיפה ההדרגתית בעצמך, מתוך הנושא.",
      "בקשת המשתמש: \"" + request + "\"",
      /* Exact count and the article map come BEFORE the source
         text. They used to sit after tens of thousands of source
         characters, where a long article buried them and the
         model summarised the paper into four slides. */
      "מספר שקופיות מחייב, לפני כל מקור: בדיוק " + slideCount +
        " שקופיות, לא יותר ולא פחות, כולל שקף פתיחה מוגדר ודליל ושקף סיום מוגדר. אם המקור ארוך, חלק אותו ל־" +
        slideCount + " צעדי טיעון; אל תדחוס אותו לפחות שקפים. כתוב בשפת הבקשה (עברית: lang=\"he\" dir=\"rtl\").",
      audience ? "קהל יעד: " + audience + ". התאם אליו עומק, דוגמאות וטון." : "",
      (PS.styleDirectionLines ? PS.styleDirectionLines(opts).join("\n") : ""),
      STRUCTURE_LINES.join("\n"),
      PS.articlePromptLines(opts, slideCount).join("\n"),
      "מיקוד תוכן, מחייב: המצגת עוסקת בדיוק בנושא שביקש המשתמש, \"" + request + "\", ומתמקדת בו מהשקף הראשון עד האחרון. כל שקף משרת את הנושא הזה ישירות: אם ביקש אנטומיה של העין, המצגת היא אנטומיה של העין, מבנים, שכבות, חלקים ויחסים ביניהם, ולא בורחת למחלות, לטיפול, להיסטוריה או לנושא סמוך מעניין. נושא סמוך נכנס רק כהקשר קצר שהנושא עצמו צריך, במשפט אחד, וחוזרים מיד לנושא. לפני החזרה עבור שקף שקף: שקף שלא מקדם את הנושא המבוקש נכתב מחדש או מוחלף. עומק בתוך הנושא עדיף תמיד על רוחב מחוצה לו.",
      (PS.coveragePromptLines && (opts.sources || []).length
        ? PS.coveragePromptLines(opts.sources).join("\n") +
          "\nכל פריט כיסוי מופיע במצגת במקום שהעלילה שיבצה לו. התגיות [C#] עצמן לא מופיעות על השקפים."
        : ""),
      (PS.sourcesPromptLines && (opts.sources || []).length
        ? PS.sourcesPromptLines(opts.sources, opts.sourceScope,
            opts.buildDossier ? 26000 : 70000).join("\n")
        : (PS.reliabilityPromptLines
            ? PS.reliabilityPromptLines([], opts.sourceScope).join("\n") : "")),
      "אחרי המקורות, שוב: בדיוק " + slideCount + " שקופיות section.slide ברמה העליונה, אחים זה לצד זה, לא מקוננים בתוך שקף אחר ולא בתוך template. ספור אותן אחת אחת לפני ההחזרה: שקף 1 פתיחה דלילה, שקף " + slideCount + " סיום מוגדר.",
      opts.buildDossier
        ? "שלב 4 מתוך 4: עיצוב המצגת כ־HTML. שלושת השלבים הקודמים כבר נעשו בנפרד ומופיעים מיד למטה כתיק בנייה מחייב: הבנת החומר, העלילה והרצף, וחשיבת העיצוב. בצע אותם בנאמנות ובאיכות הגבוהה ביותר; אל תמציא עלילה אחרת ואל תחליף את העולם החזותי שנבחר. אם פרט בתיק מתנגש עם עובדה מהמקור או עם החוזה הטכני, העובדה והחוזה גוברים, והשאר נשאר. בקרות איכות אינן חלק מהשלב הזה וירוצו אחריו בנפרד.\n\n" +
          String(opts.buildDossier)
        : PS.creativeDirectionLines(seed).join("\n"),
      PS.previousDesignLines(opts.previousDesigns).join("\n"),
      "",
      CREATIVE_FREEDOM_LINES.join("\n"),
      "חופש וכיוון איכות:",
      "- יש לך חופש מלא בעיצוב, במבנה, בחומר ובטיפוגרפיה. אין כאן רשימת איסורי עיצוב, וכל כלי, רקע מאחורי מילים, פאנל, גרדיאנט, אותיות ענק, תווית בצורת צ׳יפ, לגיטימי כשהוא נולד מהמצגת הזו ומעוצב מהפלטה והחומר שלה. הכיוון היחיד הוא איכות: מצגת שנראית כאילו מעצב תוכן ברמה הגבוהה ביותר בנה אותה לנושא הזה בדיוק. חזרה של אותו פתרון בכל מצגת, בלי קשר לנושא, היא הסימן שהחופש לא נוצל.",
      "- הרף הוא רמת הגימור של מצגת הרכב שהמשתמש אישר כמצוינת, בכל סגנון וחומר: ויזואליה שמסבירה בעצמה, שפה אחת עקבית, תנועה וחשיפה מסונכרנות, וכל שקף מרגיש מעוצב ולא ממולא. האמצעים שלה אינם מתכון: לא צריך לשחזר את הסצנה, את המספר הענק או את מבנה הסיום שלה. אותה רמה, באמצעים שהנושא והחומר של המצגת הזו מבקשים, בלי כאב ראש: מה שהתבקש קורה, ושום דבר אחר לא משתנה.",
      "- סיפור אחד לאורך המצגת, בצורה שהכיוון שנבחר מבקש: פתיחה שמציבה את השאלה או הרגע, התפתחות שכל שקף מקדם, וסיום שנותן לקהל את המסר או ההחלטה. כותרת שקף היא טענה, שאלה או רגע בסיפור, והקהל יודע בכל רגע איפה הוא ולמה השקף הבא מגיע.",
      "- הקומפוזיציה משתנה עם התוכן ועם הכיוון שנבחר: כל שקף מקבל את המבנה שהרעיון שלו מבקש, בתוך הלוגיקה המרחבית של העולם שהומצא למצגת הזו. גיוון שנובע מהתוכן, לא גיוון לשמו, ומבנה שחוזר כשהוא באמת משרת את הסיפור הוא בחירה לגיטימית.",
      "- הוויזואליה מסבירה את התוכן בעצמה: תרשים שכבות שנבנה חלק אחרי חלק, חתך עם תוויות על החלקים, תהליך שמתקדם, השוואה שמתגלה. תמונה יפה ליד טקסט היא הזדמנות שהוחמצה כשהוויזואליה יכולה הייתה ללמד.",
      VISUAL_LANGUAGE_LINES.join("\n"),
      LABEL_AND_TERMINOLOGY_LINES.join("\n"),
      REVEAL_POLICY_LINES.join("\n"),
      "- כששלב לחיצה באמת מלמד, סמן אותו class=\"step\" עם data-step ברצף; תוכן רגיל בלי step וגלוי מהפתיחה.",
      CHOREOGRAPHY_LINES.join("\n"),
      MECHANISM_LINES.join("\n"),
      CREATIVE_ANIMATION_LINES.join("\n"),
      COMPOSITION_LINES.join("\n"),
      "- רקע השקופית עצמו (ה־section.slide) הוא הבסיס. שכבות מעליו עובדות כשהן נראות ומוצדקות; שכבה מוסתרת מתחת לאחרת, או רקע כפול שאיש לא רואה, רק מבלבלים עריכה ומסתירים רכיבים מהמשתמש.",
      LAYERED_SCENE_LINES.join("\n"),
      "- טיפוגרפיה דרמטית ומשתנה: כותרת ענקית בשקף אחד, כתב קטן וצפוף באחר, מספר שממלא חצי שקף. גוף טקסט לפחות 18px, תוויות לפחות 16px, ניגודיות גבוהה, שום טקסט לא גולש מהשקף ולא חופף לטקסט אחר.",
      "- קריאות היא חלק מהעיצוב: טקסט נקרא בקלות מהשורה האחרונה בחדר, על אזור שקט של השקף או על משטח נקי שעוצב מהפלטה והחומר של המצגת הזו, בקצוות חדים ובניגודיות גבוהה. בלי זוהר: בלי text-shadow מטושטש, בלי הילה סביב אותיות ומספרים, בלי קווי ניאון ובלי drop-shadow מטושטש על טקסט. המשתמש אמר במפורש שהוא לא אוהב זוהר ושאי אפשר להבין ככה. רקע מאחורי מילים שמתאים למצגת הספציפית הוא בחירה טובה; שורת הסבר לבנה שנעלמת על גג רכב כחול בהיר היא כשל קריאות, לא בחירת סגנון.",
      "- בקשה מפורשת של המשתמש היא חובה, לא המלצה: אם ביקש גרפים, יש במצגת גרפי נתונים אמיתיים עם צירים, שנתות וערכים מהתוכן. אם ביקש טבלה, ציר זמן, השוואה, דוגמה, סרטון או כל אלמנט נקוב אחר, הוא מופיע במצגת בצורה בולטת וברורה. לפני החזרה עבור על בקשת המשתמש מילה מילה וסמן לעצמך שכל דבר שביקש במפורש קיים; בקשה מפורשת שלא התקיימה היא כשל, גם אם המצגת יפה.",
      "- תוכן מדויק וקונקרטי עם דוגמאות, מספרים אמיתיים כשיש, והערות דובר של 2-3 משפטים לכל שקף בתוך <aside class=\"notes\">.",
      (PS.styleGuidePrompt ? PS.styleGuidePrompt({ scratch: true }) : ""),
      "",
      "חוזה טכני מחייב, כדי שהמערכת תוכל להציג, לשמור ולייצא את הקובץ:",
      "- מסמך HTML שלם אחד: <!DOCTYPE html> ועד </html>, כל ה־CSS בתוך <style> וכל ה־JS בתוך <script> אחד בסוף ה־body. בלי קבצים חיצוניים, בלי גופנים חיצוניים: רק גופני מערכת, כדי שהקובץ ירוץ בלי אינטרנט בכל מחשב.",
      "- כל שקופית היא <section class=\"slide\" data-slide> אחת, בדיוק " + slideCount +
        " כאלה, בלי section מקונן בתוך שקופית. כל שקופית 1280×720, והמסמך ממקם וממדרג אותן למסך בעצמו.",
      "- ניווט: חצים, רווח, לחיצה, גלגלת ומגע כולם קוראים לאותה פונקציית next()/prev(): קודם חושפים את ה־step הבא, עם האנימציה ששייכת לו, ורק אז עוברים שקף. חץ הפוך חוזר אחורה באותו סדר הפוך.",
      "- חשוף window.__PS_GOTO__ = function(i){...} שעובר לשקופית i (מתחיל מ־0) ומציג אותה במצב ההתחלתי שלה, ושלח parent.postMessage({type:'ps-slide',index:i},'*') בכל החלפת שקופית. אם window.__PS_START__ מוגדר, התחל ממנו.",
      "- בלי fetch, בלי XMLHttpRequest, בלי טפסים, בלי iframe, בלי קישורים חיצוניים, בלי מאפייני onclick וכדומה: רק addEventListener.",
      visualMode === "none"
        ? "- ויזואליה: רק SVG ו־CSS שציירת בעצמך בתוך ה־HTML, עם תוויות בעברית על החלקים. בלי תגיות img."
        : "- ויזואליה: תרשימים ב־SVG בתוך ה־HTML עם תוויות בעברית על החלקים, מצוירים באותה שפה ויזואלית ובאותו גימור כמו שאר המצגת. במקומות שבהם איור מיוצר עוזר, שים <img data-illustration=\"STYLE ANCHOR: <אותו עוגן סגנון בדיוק בכל מקומות האיור> | <הסצנה הספציפית באנגלית, בלי טקסט באיור>\" alt=\"תיאור בעברית\"> בלי src: המערכת תיצור את האיור ותשבץ אותו. איור יכול להיות רקע, אווירה או הנושא המרכזי, לפי השקף; בדרך כלל איור אחד לשקף מספיק, והוא שייך לאותה שפה כמו התרשימים שלצידו.",
      "- <title> עם שם המצגת. הערות הדובר בתוך aside.notes מוסתרות בהצגה.",
      "",
      "לפני שאתה מחזיר, בדוק את עצמך: בדיוק " + slideCount +
        " תגיות section.slide, אין שני שקפים סמוכים באותה קומפוזיציה, אין טקסט קטן מ־16px, אין חפיפות, כל תווית יושבת על החלק שהיא מתארת ומופיעה יחד איתו באותו שלב, בלי תווית שמצביעה על ריק, כל מונח מקצועי בצורה המקובלת בתחום, אנגלית כשהיא המקובלת, עברית עם אנגלית בסוגריים כשיש עברית מקובלת, בלי תרגום עברי נדיר לבדו, כל טקסט קריא בקלות על מה שמאחוריו, וכל רקע מאחורי מילים מעוצב מהפלטה והחומר של המצגת הזו ולא פתרון שחוזר בכל מצגת, כל אנימציה שייכת לשלב ומופעלת ממצבו הגלוי ולא ממטפל לחיצה נפרד, החשיפה קודמת לתנועת הסצנה בכל שלב, וכל דרכי הניווט עוברות באותה פונקציה, אין שכבות מוסתרות מתחת לאחרות, רכיבי סצנה נפרדים בשכבות עם שמות ברורים כשהם ניתנים לעריכה, לפחות תהליך מרכזי אחד מונפש באמת לאורך זמן עם שלבי ביניים ולא רק נחשף, כל הוויזואליות באותה שפה ובאותה רמת גימור וכל מקומות האיור נפתחים באותו STYLE ANCHOR בדיוק, בכל שקף נקודת מוקד אחת ומרחב נשימה, שום אות לא עולה על אות אחרת, שום תווית לא חופפת טקסט אחר, ושום מילה לא מוסתרת מאחורי איור או תמונה, כל שקף עובדתי נושא עוגן מקור בהערות הדובר בלבד עם data-source-ref תקף בתוך aside.notes, על השקף הנראה אין מקור, מדד אמינות, [S1] או תג ללא עוגן, אין טענה מספרית או רפואית בלי עוגן בהערות ואין ציטוט מומצא, כל שקף מתמקד בנושא המבוקש ולא בורח לנושא סמוך, בהצגת מאמר המסקנות לפי תחום או לפי חלוקת המאמר עצמו הן הבלוק המרכזי עם מפה, פירוט לכל תחום וסינתזה ולא רק שורת סיום, שקף 1 פתיחה דלילה של כותרת ותת־כותרת ואיור בלי מלל, השקף האחרון סיום מוגדר שסוגר את הטיעון ולא שקף תודה, כל שקף נפתח קריא ובעיקרו שלם, ויש במצגת הנפשות וחשיפה דידקטית בטוב טעם, בערך שליש משקפי התוכן עם שלבים כשהסדר מלמד ושתיים או שלוש הנפשות חתימה, לא אפס תנועה ולא פירור, מפות ומסקנות תחומים גלויות להשוואה עם הדגשה שעוברת עליהן, כל פריט כיסוי מהמאמר מופיע במקומו, אין זוהר או טקסט מטושטש בשום שקף, כל בקשה מפורשת של המשתמש, גרפים למשל, קיימת במצגת כגרף נתונים אמיתי עם צירים וערכים, המצגת לא דומה למצגות הקודמות שבזיכרון העיצובי, והיא לא נראית כמו תבנית עם צבעים אחרים ולא כמו תוצר AI גנרי לפי מדריך ה־AI של המשתמש.",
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

  /* ---- filled illustrations are part of the deck, forever ----
     Once an illustration placeholder has been filled, its src is
     saved inside deck.html (IndexedDB) and must never be
     regenerated on load, refresh, display, export or AI edit.
     Filling runs only for placeholders that are still empty.
     A filled tag is marked data-ps-filled="<provider>" and its
     data-illustration attribute is removed, so no later pass can
     mistake it for an empty placeholder. Models sometimes return
     an <img> carrying BOTH an existing src and data-illustration
     (especially on AI edit); that src wins and the placeholder
     attribute is dropped. Free Wikimedia fills used to stay an
     external URL, which sanitize then stripped as "external
     image", leaving an empty img that a later edit refilled with
     a different picture; filled/Wikimedia srcs are now preserved
     by sanitize, and Wikimedia fills are embedded as data URIs
     when the browser can fetch them. */
  function imgAttr(tag, name) {
    var m = String(tag).match(new RegExp(
      "\\s" + name + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", "i"));
    return m ? m[2] : "";
  }
  function imgHasFilledSrc(tag) {
    var src = imgAttr(tag, "src").trim();
    return !!src && src !== "#" && !/^javascript:/i.test(src);
  }
  function stripIllustrationAttr(tag) {
    return String(tag).replace(
      /\sdata-illustration\s*=\s*(["'])[\s\S]*?\1/i, "");
  }
  function markFilled(tag, provider) {
    var out = stripIllustrationAttr(tag);
    if (/\sdata-ps-filled\s*=/i.test(out)) return out;
    return out.replace(/<img\b/i,
      '<img data-ps-filled="' + (provider || "kept") + '"');
  }
  PS.scratchImgHasFilledSrc = imgHasFilledSrc;

  /* One STYLE ANCHOR per deck: every generated illustration is
     created independently, so the identical anchor phrase at the
     head of every placeholder prompt is what brings them back in
     one medium, palette, light and finish. The model writes the
     anchor; the studio only normalizes drift between copies. */
  PS.illustrationStyleAnchor = function (prompt) {
    var m = String(prompt || "").match(
      /STYLE ANCHOR:\s*([^|"]{8,300})/i);
    return m ? m[1].replace(/\s+/g, " ").trim() : "";
  };
  PS.illustrationPlaceholderPrompts = function (html) {
    var out = [], re = /<img\b[^>]*data-illustration\s*=\s*(["'])([\s\S]*?)\1[^>]*>/gi, m;
    while ((m = re.exec(String(html || ""))) !== null)
      if (!imgHasFilledSrc(m[0])) out.push(m[2]);
    return out;
  };
  /* The deck's anchor: the most common one among placeholders. */
  PS.deckIllustrationAnchor = function (prompts) {
    var counts = {}, best = "", bestN = 0;
    (prompts || []).forEach(function (prompt) {
      var a = PS.illustrationStyleAnchor(prompt);
      if (!a) return;
      counts[a] = (counts[a] || 0) + 1;
      if (counts[a] > bestN) { bestN = counts[a]; best = a; }
    });
    return best;
  };
  /* Rewrite one prompt to open with the deck anchor, keeping its
     own scene. A prompt with a different anchor keeps its scene
     after the pipe; a prompt with none gains the anchor in front. */
  PS.withDeckIllustrationAnchor = function (prompt, anchor) {
    var text = String(prompt || "").trim();
    if (!anchor) return text;
    if (PS.illustrationStyleAnchor(text) === anchor) return text;
    var scene = text.replace(/^STYLE ANCHOR:\s*[^|"]*\|?\s*/i, "").trim();
    return "STYLE ANCHOR: " + anchor + " | " + (scene || text);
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
    /* editor-only artifacts must never be saved into the deck */
    strip(/<script[^>]*data-ps-edit-bridge[^>]*>[\s\S]*?<\/script\s*>/gi, "גשר עריכה");
    strip(/<script[^>]*data-ps-drag-bridge[^>]*>[\s\S]*?<\/script\s*>/gi, "גשר גרירה");
    strip(/<script[^>]*data-ps-thumb-bridge[^>]*>[\s\S]*?<\/script\s*>/gi, "גשר מיניאטורה");
    strip(/<style[^>]*data-ps-edit-style[^>]*>[\s\S]*?<\/style\s*>/gi, "סגנון עריכה");
    strip(/<style[^>]*data-ps-drag-style[^>]*>[\s\S]*?<\/style\s*>/gi, "סגנון גרירה");
    out = out.replace(/\scontenteditable\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    strip(/<(iframe|object|embed|form|base|frame|frameset)[\s\S]*?(?:<\/\1\s*>|\/>|>)/gi,
      "אלמנט חיצוני");
    strip(/<meta[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "הפניה אוטומטית");
    strip(/<link[^>]*>/gi, "קישור חיצוני");
    /* No external fonts: the exported file must run offline on
       any computer, so system font stacks only. */
    strip(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "מאפיין אירוע");
    out = out.replace(/(href|src|action)\s*=\s*(["'])\s*(?:javascript:|data:text\/html)[^"']*\2/gi,
      function (m, attr) { removed.push("קישור מסוכן"); return attr + '="#"'; });
    /* external images/scripts via url() or src=http: keep data:,
       already-filled illustrations (data-ps-filled, including free
       Wikimedia fills) and empty illustration placeholders, drop
       the rest of the reference. An img that already has a src is
       filled even if a stray data-illustration survived on it:
       drop the placeholder attribute so it can never be refilled
       with a different picture. An img left with no src at all
       becomes a labelled placeholder box instead of a blank hole
       in the slide. */
    out = out.replace(/<img\b([^>]*)>/gi, function (m, attrs) {
      var src = attrs.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
      var srcVal = src ? src[2].trim() : "";
      var filled = !!srcVal && srcVal !== "#" &&
        !/^javascript:/i.test(srcVal);
      if (filled && /data-illustration/i.test(attrs))
        return markFilled(m, imgAttr(m, "data-ps-filled") || "kept");
      if (/data-illustration/i.test(attrs)) return m;
      if (filled && (/^data:image\//i.test(srcVal) ||
          /\sdata-ps-filled\s*=/i.test(attrs) ||
          /^https?:\/\/upload\.wikimedia\.org\//i.test(srcVal)))
        return markFilled(m, imgAttr(m, "data-ps-filled") ||
          (/wikimedia/i.test(srcVal) ? "wikimedia" : "kept"));
      if (srcVal) {
        removed.push("תמונה חיצונית");
        m = m.replace(/\ssrc\s*=\s*(["']).*?\1/i, "");
      }
      var alt = imgAttr(m, "alt").trim();
      if (!alt) return "";
      removed.push("תמונה בלי מקור הוחלפה בתיבה מתויגת");
      return '<div class="ps-illustration-missing" role="img" ' +
        'aria-label="' + alt.replace(/"/g, "&quot;") + '" ' +
        'style="min-height:180px;display:flex;align-items:center;' +
        'justify-content:center;border:2px dashed currentColor;' +
        'border-radius:16px;padding:24px;text-align:center;' +
        'font-size:20px;line-height:1.5">' +
        alt.replace(/</g, "&lt;") + "</div>";
    });
    out = out.replace(/url\(\s*(["']?)(https?:)?\/\/[^)]*\)/gi, function () {
      removed.push("משאב חיצוני ב־CSS");
      return "none";
    });
    return { html: out, removed: removed };
  };

  /* Reliable slide counting: only slides the presenter can
     actually reach. The previous counter counted every real
     section.slide tag anywhere, so eleven slides nested inside
     four chapter slides, or parked in a <template>, passed a
     15-slide gate while the audience saw four. A counted slide
     is a top-level slide section: not nested inside another
     slide, and not inside inert/raw containers (template,
     textarea, noscript, script, style, title, comments). */
  function markupOnly(html) {
    return String(html || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  }
  function isSlideTag(tag) {
    if (/\bdata-slide\b/i.test(tag)) return true;
    var cls = tag.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
    return !!(cls && cls[2].split(/\s+/).indexOf("slide") >= 0);
  }
  /* Scan tags respecting quoted attribute values, tracking the
     section stack and inert containers. Returns counted slide
     starts in the ORIGINAL html coordinates. */
  PS.topLevelSlideStarts = function (html) {
    var src = String(html || "");
    var starts = [];
    var sectionStack = [];   /* {isSlide, counted} */
    var inertStack = [];
    var i = 0;
    while (i < src.length) {
      var lt = src.indexOf("<", i);
      if (lt < 0) break;
      if (src.startsWith("<!--", lt)) {
        var commentEnd = src.indexOf("-->", lt + 4);
        i = commentEnd < 0 ? src.length : commentEnd + 3;
        continue;
      }
      var m = src.slice(lt).match(/^<(\/?)([a-zA-Z][\w-]*)/);
      if (!m) { i = lt + 1; continue; }
      /* find the closing > outside quotes */
      var j = lt + m[0].length, quote = "";
      while (j < src.length) {
        var ch = src.charAt(j);
        if (quote) { if (ch === quote) quote = ""; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") break;
        j++;
      }
      if (j >= src.length) break;
      var tag = src.slice(lt, j + 1);
      var closing = m[1] === "/";
      var name = m[2].toLowerCase();
      i = j + 1;
      if (!closing && /^(script|style|textarea|title)$/.test(name)) {
        var rawEnd = src.toLowerCase().indexOf("</" + name, i);
        if (rawEnd < 0) break;
        var rawClose = src.indexOf(">", rawEnd);
        i = rawClose < 0 ? src.length : rawClose + 1;
        continue;
      }
      if (name === "template" || name === "noscript") {
        if (closing) {
          var at = inertStack.lastIndexOf(name);
          if (at >= 0) inertStack.splice(at, 1);
        } else inertStack.push(name);
        continue;
      }
      if (name !== "section") continue;
      if (closing) {
        if (sectionStack.length) sectionStack.pop();
        continue;
      }
      var slide = isSlideTag(tag);
      var insideSlide = sectionStack.some(function (s) { return s.isSlide; });
      var counted = slide && !insideSlide && !inertStack.length;
      if (counted) starts.push({ at: lt, end: j + 1, tag: tag });
      sectionStack.push({ isSlide: slide, counted: counted });
    }
    return starts;
  };
  function slideSectionTags(html) {
    return PS.topLevelSlideStarts(html).map(function (s) { return s.tag; });
  }
  PS.countScratchSlides = function (html) {
    return PS.topLevelSlideStarts(html).length;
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
    var markup = String(html || "");
    var infos = [];
    var starts = PS.topLevelSlideStarts(markup);
    starts.forEach(function (s, i) {
      var body = markupOnly(markup.slice(s.end,
        i + 1 < starts.length ? starts[i + 1].at : markup.length));
      var notes = "";
      var nm = body.match(/<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>([\s\S]*?)<\/aside\s*>/i);
      if (nm) notes = stripTags(nm[2]);
      var hm = body.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/i);
      infos.push({ heading: hm ? stripTags(hm[1]) : "", notes: notes,
        textLength: stripTags(body).length });
    });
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


  /* ---- text sitting on an image, unreadable ----
     A white explanation line over a light-blue car roof vanished
     into the picture: the model placed body text on top of a
     busy visual with no backdrop. The build prompt now forbids
     that, and this deterministic pass catches what still slips
     through: body-size text that overlays an image / SVG scene /
     background-image (absolute positioning, negative margins,
     grid stacking, or a full-bleed visual under the whole slide)
     without a translucent background or a strong text shadow
     behind it. The fix adds a dark or light translucent backdrop
     (by text colour) plus padding and a soft shadow, inline on
     the element itself, so the rest of the design is untouched.
     Headings at poster size and labels inside the SVG itself are
     left to the prompt rule; this pass guards the text that
     actually disappears. */
  function parseDecls(text) {
    var map = {};
    String(text || "").split(";").forEach(function (part) {
      var at = part.indexOf(":");
      if (at < 0) return;
      var prop = part.slice(0, at).trim().toLowerCase();
      var val = part.slice(at + 1).trim().replace(/!important\s*$/i, "");
      if (prop) map[prop] = val;
    });
    return map;
  }
  function cssRulesOf(html) {
    var rules = [], vars = {};
    var styles = String(html || "").match(
      /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) || [];
    styles.forEach(function (block) {
      var css = block.replace(/<style\b[^>]*>/i, "")
        .replace(/<\/style\s*>$/i, "").replace(/\/\*[\s\S]*?\*\//g, "");
      var re = /([^{}]+)\{([^{}]*)\}/g, m;
      while ((m = re.exec(css)) !== null) {
        var decls = parseDecls(m[2]);
        m[1].split(",").forEach(function (sel) {
          sel = sel.trim();
          if (!sel || sel.charAt(0) === "@") return;
          if (sel === ":root" || sel === "html" || sel === "body")
            Object.keys(decls).forEach(function (k) {
              if (k.indexOf("--") === 0) vars[k] = decls[k];
            });
          rules.push({ selector: sel, decls: decls });
        });
      }
    });
    return { rules: rules, vars: vars };
  }
  function selectorMatches(sel, el) {
    var compound = sel.split(/[\s>+~]+/).filter(Boolean).pop() || "";
    compound = compound.replace(/::?[a-z-]+(\([^)]*\))?/gi, "")
      .replace(/\[[^\]]*\]/g, "");
    if (!compound || compound === "*") return compound === "*";
    var tag = compound.match(/^[a-zA-Z][\w-]*/);
    if (tag && tag[0].toLowerCase() !== el.tag) return false;
    var id = compound.match(/#([\w-]+)/);
    if (id && id[1] !== el.id) return false;
    var classes = compound.match(/\.([\w-]+)/g) || [];
    return classes.every(function (c) {
      return el.classes.indexOf(c.slice(1)) >= 0;
    });
  }
  function effectiveDecls(el, css) {
    if (el._decls) return el._decls;
    var map = {};
    css.rules.forEach(function (rule) {
      if (selectorMatches(rule.selector, el))
        Object.keys(rule.decls).forEach(function (k) {
          map[k] = rule.decls[k];
        });
    });
    var inline = parseDecls(el.style);
    Object.keys(inline).forEach(function (k) { map[k] = inline[k]; });
    el._decls = map;
    return map;
  }
  var NAMED_COLORS = { white: "#ffffff", black: "#000000",
    whitesmoke: "#f5f5f5", snow: "#fffafa", ivory: "#fffff0",
    yellow: "#ffff00", cyan: "#00ffff", aqua: "#00ffff",
    silver: "#c0c0c0", gray: "#808080", grey: "#808080",
    navy: "#000080", blue: "#0000ff", red: "#ff0000" };
  function colorLuminance(value, vars, depth) {
    var v = String(value || "").trim().toLowerCase();
    if (!v || v === "inherit" || v === "currentcolor") return null;
    var varM = v.match(/^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/);
    if (varM && (depth || 0) < 4)
      return colorLuminance(vars[varM[1]] || varM[2] || "", vars,
        (depth || 0) + 1);
    if (NAMED_COLORS[v]) v = NAMED_COLORS[v];
    var short = v.match(/^#([0-9a-f]{3})$/);
    if (short)
      v = "#" + short[1].split("").map(function (c) { return c + c; }).join("");
    var lum = hexLuminance(v);
    if (lum != null) return lum;
    var rgb = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (rgb) {
      var hex = "#" + [rgb[1], rgb[2], rgb[3]].map(function (n) {
        var s = Math.min(255, parseInt(n, 10)).toString(16);
        return s.length < 2 ? "0" + s : s;
      }).join("");
      return hexLuminance(hex);
    }
    var hsl = v.match(/^hsla?\(\s*[\d.]+(?:deg)?[,\s]+[\d.]+%[,\s]+([\d.]+)%/);
    if (hsl) return Math.pow(parseFloat(hsl[1]) / 100, 2.2);
    return null;
  }
  function backdropAlpha(decls) {
    var bg = String(decls["background-color"] || "") + " " +
      String(decls.background || "");
    if (!bg.trim() || /transparent|none/i.test(bg) &&
        !/rgba|#[0-9a-f]{3,8}\b/i.test(bg)) return 0;
    var alphas = [], m, re = /rgba\([^)]*,\s*([\d.]+)\s*\)/gi;
    while ((m = re.exec(bg)) !== null) alphas.push(parseFloat(m[1]));
    if (alphas.length) return Math.max.apply(null, alphas);
    if (/#[0-9a-f]{3,8}\b|\brgb\(|hsl\(/i.test(bg) ||
        Object.keys(NAMED_COLORS).some(function (n) {
          return new RegExp("\\b" + n + "\\b", "i").test(bg);
        })) return 1;
    return 0;
  }
  function hasTextProtection(decls) {
    if (backdropAlpha(decls) >= 0.45) return true;
    var shadow = String(decls["text-shadow"] || "");
    if (shadow && shadow !== "none") {
      var px = (shadow.match(/-?[\d.]+px/g) || []).map(parseFloat);
      var layers = (shadow.match(/rgba\(|#[0-9a-f]{3,8}\b/gi) || []).length;
      if (layers >= 2 || Math.max.apply(null, px.concat([0])) >= 10)
        return true;
    }
    var stroke = parseFloat(decls["-webkit-text-stroke"] || "");
    if (stroke >= 1) return true;
    if (/blur\(/.test(String(decls["backdrop-filter"] || "")) &&
        backdropAlpha(decls) >= 0.25) return true;
    return false;
  }
  function slideSpansOf(html) {
    var starts = PS.topLevelSlideStarts(html).map(function (s) {
      return s.at; });
    var bodyEnd = String(html || "").toLowerCase().lastIndexOf("</body>");
    return starts.map(function (at, i) {
      return { start: at,
        end: i + 1 < starts.length ? starts[i + 1]
          : (bodyEnd > at ? bodyEnd : html.length) };
    });
  }
  function parseAttrs(attrText) {
    var attrs = {}, re = /([\w-]+)(?:\s*=\s*(["'])([\s\S]*?)\2)?/g, m;
    while ((m = re.exec(attrText || "")) !== null)
      attrs[m[1].toLowerCase()] = m[3] != null ? m[3] : "";
    return attrs;
  }
  PS.findScratchTextOnImageRisks = function (html) {
    var source = String(html || "");
    var css = cssRulesOf(source);
    var risks = [];
    var VOID = { img: 1, br: 1, hr: 1, input: 1, meta: 1, link: 1,
      source: 1, path: 1, circle: 1, rect: 1, line: 1, polyline: 1,
      polygon: 1, ellipse: 1, use: 1, stop: 1 };
    slideSpansOf(source).forEach(function (span, slideIndex) {
      var body = source.slice(span.start, span.end);
      var hasVisual = /<(img|svg|canvas|video|picture)\b/i.test(body) ||
        /background-image\s*:/i.test(body);
      if (!hasVisual) return;
      /* a full-bleed visual under the whole slide puts every text
         element on top of the picture, positioned or not */
      var fullBleed = false;
      var visRe = /<(img|svg|canvas|video|picture)\b([^>]*)>/gi, vm;
      while ((vm = visRe.exec(body)) !== null) {
        var vAttrs = parseAttrs(vm[2]);
        var vEl = { tag: vm[1].toLowerCase(), id: vAttrs.id || "",
          classes: String(vAttrs.class || "").split(/\s+/).filter(Boolean),
          style: vAttrs.style || "" };
        var vd = effectiveDecls(vEl, css);
        var pos = String(vd.position || "");
        if ((pos === "absolute" || pos === "fixed") &&
            (/^0(px)?$/.test(String(vd.inset || "").trim()) ||
             (vd.width === "100%" && vd.height === "100%") ||
             parseFloat(vd.width) >= 1000 ||
             /(^|[-_])(bg|background|scene|hero|full|cover)([-_]|$)/i
               .test(vEl.classes.join(" "))))
          fullBleed = true;
      }
      var stack = [], seen = {};
      var tagRe = /<(\/?)([a-zA-Z][\w-]*)\b([^>]*)>/g, m, lastEnd = 0;
      function evaluate(text) {
        var clean = stripTags(text);
        if (clean.length < 4 || !stack.length) return;
        var el = stack[stack.length - 1];
        if (seen[el.start]) return;
        if (/^(section|body|html|head|title|script|style|aside|svg|text|tspan)$/
            .test(el.tag)) return;
        var chain = stack.slice();
        if (chain.some(function (n) {
          return n.tag === "svg" || n.tag === "script" ||
            n.tag === "style" ||
            (n.tag === "aside" && n.classes.indexOf("notes") >= 0);
        })) return;
        if (el.attrs["data-ps-text-bg"] != null) return;
        var declsList = chain.map(function (n) {
          return effectiveDecls(n, css);
        });
        var elDecls = declsList[declsList.length - 1];
        var fontPx = parseFloat(elDecls["font-size"] || "");
        if (isNaN(fontPx))
          fontPx = { h1: 48, h2: 36, h3: 28 }[el.tag] || 20;
        if (fontPx >= 40) return; /* poster headings: prompt rule */
        var overlay = fullBleed;
        chain.forEach(function (n, i) {
          if (i === 0) return; /* the section itself */
          var d = declsList[i];
          var pos = String(d.position || "");
          if (pos === "absolute" || pos === "fixed") overlay = true;
          if (d["background-image"] &&
              !/none/i.test(String(d["background-image"]))) overlay = true;
          if (pos && pos !== "static" && d["z-index"] != null)
            overlay = true;
          ["margin-top", "margin-bottom", "margin-left",
           "margin-right", "margin"].forEach(function (k) {
            if (/-\d/.test(String(d[k] || ""))) overlay = true;
          });
          if (d["grid-area"] ||
              (d["grid-row"] && d["grid-column"])) overlay = true;
        });
        if (!overlay) return;
        /* the slide's own background sits BEHIND the picture, so
           it is not protection; only a backdrop on the text
           element or a container above the visual counts */
        if (declsList.slice(1).some(hasTextProtection)) return;
        var lum = null;
        for (var i = declsList.length - 1; i >= 0 && lum == null; i--)
          lum = colorLuminance(declsList[i].color, css.vars);
        seen[el.start] = true;
        risks.push({ slideIndex: slideIndex, start: span.start + el.start,
          tag: el.tag, openTag: el.openTag, text: clean.slice(0, 60),
          lightText: lum == null ? false : lum > 0.35,
          hasPadding: !!elDecls.padding,
          hasRadius: !!elDecls["border-radius"] });
      }
      while ((m = tagRe.exec(body)) !== null) {
        if (m.index > lastEnd) evaluate(body.slice(lastEnd, m.index));
        lastEnd = m.index + m[0].length;
        var tag = m[2].toLowerCase();
        if (m[1] === "/") {
          for (var i = stack.length - 1; i >= 0; i--)
            if (stack[i].tag === tag) { stack.length = i; break; }
          continue;
        }
        var attrs = parseAttrs(m[3]);
        var node = { tag: tag, attrs: attrs, id: attrs.id || "",
          classes: String(attrs.class || "").split(/\s+/).filter(Boolean),
          style: attrs.style || "", start: m.index, openTag: m[0] };
        if (!VOID[tag] && !/\/>$/.test(m[0])) stack.push(node);
      }
    });
    return risks;
  };
  /* Deterministic fix: translucent backdrop behind each risky
     text element, dark for light text and light for dark text,
     so the words stay readable whatever the picture does. */
  PS.fixScratchTextOnImageContrast = function (html) {
    var source = String(html || "");
    var risks = PS.findScratchTextOnImageRisks(source);
    if (!risks.length) return { html: source, fixed: 0, risks: risks };
    var out = source;
    risks.slice().sort(function (a, b) { return b.start - a.start; })
      .forEach(function (risk) {
        var tag = out.slice(risk.start, risk.start + risk.openTag.length);
        if (tag !== risk.openTag) return;
        /* A clean, near-opaque reading plate, never a glow.
           The multi-layer halo this replaced read as glowing
           blurred text, and the user rejected it outright:
           "לא אוהב זוהר, אי אפשר להבין". A designed panel from
           the deck palette is the model's job in the prompt;
           this deterministic fallback is a plain professional
           plate with sharp edges, no blur, no halo. */
        var extra = "background:" +
          (risk.lightText ? "rgba(10,14,18,.78)" : "rgba(255,255,255,.92)") +
          ";padding:6px 12px;border-radius:10px;text-shadow:none";
        var fixedTag;
        var styleM = tag.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
        if (styleM) {
          var sep = /;\s*$/.test(styleM[2]) || !styleM[2].trim() ? "" : ";";
          fixedTag = tag.replace(styleM[0],
            " style=" + styleM[1] + styleM[2] + sep + extra + styleM[1]);
        } else {
          fixedTag = tag.replace(/\s*\/?>$/,
            ' style="' + extra + '">');
        }
        fixedTag = fixedTag.replace(/\s*\/?>$/,
          ' data-ps-text-bg="1">');
        out = out.slice(0, risk.start) + fixedTag +
          out.slice(risk.start + tag.length);
      });
    return { html: out, fixed: risks.length, risks: risks };
  };

  /* ---- letters on top of letters ----
     Static overlap estimate: absolutely positioned leaf text
     elements (inline style or class rule) get a box from their
     top/left (or right), explicit width/height when present and
     a font-size based text estimate otherwise; SVG <text> labels
     get a box from x/y. Two boxes on the same slide overlapping
     by more than a quarter of the smaller one means the audience
     sees letters stacked on letters, the reported mess. This is
     an estimate without layout, so thresholds are conservative:
     incidental touching is not flagged, real stacking is. */
  function pxNum(v) {
    var m = String(v || "").match(/^(-?\d+(?:\.\d+)?)px$/i);
    return m ? parseFloat(m[1]) : null;
  }
  PS.findScratchTextOverlaps = function (html) {
    var source = String(html || "");
    var css = cssRulesOf(source);
    var markup = markupOnly(source);
    var starts = [];
    var secRe = /<section\b[^>]*>/gi, sm;
    while ((sm = secRe.exec(markup)) !== null) {
      var cls = sm[0].match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
      if (/\bdata-slide\b/i.test(sm[0]) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
        starts.push({ at: sm.index, end: sm.index + sm[0].length });
    }
    var overlaps = [];
    starts.forEach(function (s, slideIndex) {
      var body = markup.slice(s.end,
        slideIndex + 1 < starts.length ? starts[slideIndex + 1].at
                                       : markup.length)
        .replace(/<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>[\s\S]*?<\/aside\s*>/gi, "");
      var boxes = [];
      var leafRe = /<(h[1-6]|p|span|li|figcaption|label|td|th|div)\b([^>]*)>([^<]{2,300})<\/\1\s*>/gi;
      var m;
      while ((m = leafRe.exec(body)) !== null) {
        var text = m[3].replace(/\s+/g, " ").trim();
        if (text.length < 2) continue;
        var attrs = parseAttrs(m[2]);
        var el = { tag: m[1].toLowerCase(), attrs: attrs,
          id: attrs.id || "",
          classes: String(attrs.class || "").split(/\s+/).filter(Boolean),
          style: attrs.style || "" };
        var decls = effectiveDecls(el, css);
        if (!/^(absolute|fixed)$/i.test(String(decls.position || "").trim()))
          continue;
        var top = pxNum(decls.top);
        var left = pxNum(decls.left);
        var right = pxNum(decls.right);
        var font = pxNum(decls["font-size"]) || 20;
        var width = pxNum(decls.width) || pxNum(decls["max-width"]) ||
          Math.min(900, Math.max(40, text.length * font * 0.52));
        if (left == null && right != null) left = 1280 - right - width;
        if (top == null || left == null) continue;
        var height = pxNum(decls.height) ||
          Math.ceil(width > 0 ? (text.length * font * 0.52) / width : 1) *
            font * 1.35;
        boxes.push({ x: left, y: top, w: width, h: height,
          text: text.slice(0, 40) });
      }
      var svgTextRe = /<text\b([^>]*)>([^<]{2,120})<\/text\s*>/gi;
      while ((m = svgTextRe.exec(body)) !== null) {
        var sa = parseAttrs(m[1]);
        var sx = parseFloat(sa.x), sy = parseFloat(sa.y);
        if (!isFinite(sx) || !isFinite(sy)) continue;
        var sfont = parseFloat(sa["font-size"]) || 18;
        var stext = m[2].replace(/\s+/g, " ").trim();
        var sw = Math.max(30, stext.length * sfont * 0.52);
        var anchor = String(sa["text-anchor"] || "").toLowerCase();
        if (anchor === "middle") sx -= sw / 2;
        else if (anchor === "end") sx -= sw;
        boxes.push({ x: sx, y: sy - sfont, w: sw, h: sfont * 1.3,
          text: stext.slice(0, 40) });
      }
      for (var a = 0; a < boxes.length; a++)
        for (var b = a + 1; b < boxes.length; b++) {
          var A = boxes[a], B = boxes[b];
          var ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
          var oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
          if (ox <= 4 || oy <= 4) continue;
          var area = ox * oy;
          var smaller = Math.min(A.w * A.h, B.w * B.h);
          if (smaller > 0 && area / smaller > 0.25 && area > 400)
            overlaps.push({ slideIndex: slideIndex,
              a: A.text, b: B.text,
              ratio: Math.round(100 * area / smaller) });
        }
    });
    return overlaps;
  };


  /* Words hidden behind an illustration: an absolutely placed
     image/SVG box overlapping a text box, painted after it or
     with a higher z-index, so the picture covers the words
     (text behind the legs in the HSP slide). */
  PS.findScratchTextUnderImage = function (html) {
    var source = String(html || "");
    var css = cssRulesOf(source);
    var markup = markupOnly(source);
    var starts = [], secRe = /<section\b[^>]*>/gi, sm;
    while ((sm = secRe.exec(markup)) !== null) {
      var cls = sm[0].match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
      if (/\bdata-slide\b/i.test(sm[0]) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
        starts.push({ at: sm.index, end: sm.index + sm[0].length });
    }
    var hits = [];
    starts.forEach(function (sec, slideIndex) {
      var body = markup.slice(sec.end,
        slideIndex + 1 < starts.length ? starts[slideIndex + 1].at
                                       : markup.length);
      function boxOf(tag, attrs, order) {
        var el = { tag: tag, attrs: attrs, id: attrs.id || "",
          classes: String(attrs.class || "").split(/\s+/).filter(Boolean),
          style: attrs.style || "" };
        var d = effectiveDecls(el, css);
        if (!/^(absolute|fixed)$/i.test(String(d.position || "").trim()))
          return null;
        var top = pxNum(d.top), left = pxNum(d.left), right = pxNum(d.right);
        var w = pxNum(d.width) || pxNum(attrs.width);
        var h = pxNum(d.height) || pxNum(attrs.height);
        if (left == null && right != null && w != null) left = 1280 - right - w;
        if (top == null || left == null || !w || !h) return null;
        return { x: left, y: top, w: w, h: h, order: order,
          z: parseInt(d["z-index"], 10) || 0 };
      }
      var images = [], texts = [], order = 0, m;
      var imgRe = /<(img|svg)\b([^>]*)>/gi;
      while ((m = imgRe.exec(body)) !== null) {
        var b = boxOf(m[1].toLowerCase(), parseAttrs(m[2]), m.index);
        if (b && b.w < 1200) images.push(b); /* full-bleed bg excluded */
      }
      var txtRe = /<(h[1-6]|p|span|li|figcaption|label|div)\b([^>]*)>([^<]{3,300})<\/\1\s*>/gi;
      while ((m = txtRe.exec(body)) !== null) {
        var attrs = parseAttrs(m[2]);
        var el = { tag: m[1].toLowerCase(), attrs: attrs, id: attrs.id || "",
          classes: String(attrs.class || "").split(/\s+/).filter(Boolean),
          style: attrs.style || "" };
        var d = effectiveDecls(el, css);
        var font = pxNum(d["font-size"]) || 20;
        var text = m[3].replace(/\s+/g, " ").trim();
        if (!attrs.style && !attrs.class) continue;
        var tb = boxOf(m[1].toLowerCase(), attrs, m.index);
        if (!tb) {
          if (!/^(absolute|fixed)$/i.test(String(d.position || "").trim()))
            continue;
          var top = pxNum(d.top), left = pxNum(d.left);
          if (top == null || left == null) continue;
          var w = pxNum(d.width) || Math.min(900, text.length * font * 0.52);
          tb = { x: left, y: top, w: w, h: font * 1.6, order: m.index,
            z: parseInt(d["z-index"], 10) || 0 };
        }
        tb.text = text.slice(0, 40);
        texts.push(tb);
      }
      texts.forEach(function (t) {
        images.forEach(function (im) {
          var ox = Math.min(t.x + t.w, im.x + im.w) - Math.max(t.x, im.x);
          var oy = Math.min(t.y + t.h, im.y + im.h) - Math.max(t.y, im.y);
          if (ox <= 4 || oy <= 4) return;
          if ((ox * oy) / (t.w * t.h) < 0.25) return;
          var imageOnTop = im.z > t.z ||
            (im.z === t.z && im.order > t.order);
          if (imageOnTop)
            hits.push({ slideIndex: slideIndex, text: t.text });
        });
      });
    });
    return hits;
  };

  /* Deterministic self-review of the generated HTML: exact slide
     count, readability (tiny text, low contrast pairs), overlap
     risk (many absolutely positioned blocks, overlong slides),
     labels, missing notes/headings, external leftovers. */
  /* Glow removal. The user, on a journal-club deck whose title
     and numbers glowed cyan: "לא אוהב זוהר, אי אפשר להבין.
     רוצה מקצועי הרבה יותר". Glowing text is not a style choice
     to preserve, it is unreadable. Strip text-shadow glow and
     blurred drop-shadows deterministically; a subtle offset
     box-shadow for depth is not glow and stays. */
  PS.stripScratchGlow = function (html) {
    var src = String(html || ""), stripped = 0;
    var out = src.replace(/text-shadow\s*:\s*([^;{}]+)(;|(?=\}))/gi,
      function (m, value, end) {
        if (/^\s*none\s*$/i.test(value)) return m;
        var blurs = (value.match(/-?[\d.]+px/g) || []).map(parseFloat);
        var layers = (value.match(/rgba?\(|#[0-9a-f]{3,8}\b/gi) || []).length;
        var maxBlur = blurs.length ? Math.max.apply(null, blurs) : 0;
        if (layers >= 2 || maxBlur >= 6) {
          stripped++;
          return "text-shadow:none" + (end === ";" ? ";" : "");
        }
        return m;
      });
    out = out.replace(/filter\s*:\s*([^;{}]+)(;|(?=\}))/gi,
      function (m, value, end) {
        if (!/drop-shadow\(/i.test(value)) return m;
        var blurs = (value.match(/-?[\d.]+px/g) || []).map(parseFloat);
        if (blurs.length && Math.max.apply(null, blurs) >= 6) {
          stripped++;
          var cleaned = value.replace(/drop-shadow\([^)]*\)/gi, "").trim();
          return cleaned
            ? "filter:" + cleaned + (end === ";" ? ";" : "")
            : (end === ";" ? "" : "");
        }
        return m;
      });
    return { html: out, stripped: stripped };
  };
  PS.findScratchGlow = function (html) {
    var src = String(html || ""), hits = [];
    var m, re = /text-shadow\s*:\s*([^;{}]+)/gi;
    while ((m = re.exec(src)) !== null) {
      if (/^\s*none\s*$/i.test(m[1])) continue;
      var blurs = (m[1].match(/-?[\d.]+px/g) || []).map(parseFloat);
      var layers = (m[1].match(/rgba?\(|#[0-9a-f]{3,8}\b/gi) || []).length;
      if (layers >= 2 || (blurs.length &&
          Math.max.apply(null, blurs) >= 6))
        hits.push(m[0].slice(0, 80));
    }
    var dropRe = /drop-shadow\([^)]*?(\d+(?:\.\d+)?)px[^)]*\)/gi;
    while ((m = dropRe.exec(src)) !== null)
      if (parseFloat(m[1]) >= 6) hits.push(m[0].slice(0, 80));
    if (/\b(glow|neon|glowing)\b/i.test(src.replace(/data:[^\s"')]{80,}/g, "")))
      hits.push("glow/neon class or naming");
    return hits;
  };

  /* A real data chart, not a decorative diagram: an SVG/canvas
     carrying plotted marks (bars, points, a line) together with
     numeric tick/value labels, or anything explicitly marked as
     a chart. The user asked for graphs and got none; an explicit
     request must exist in the deck, so this is audited. */
  PS.countScratchCharts = function (html) {
    var src = String(html || "");
    var charts = 0;
    var marked = src.match(/data-chart\b|class\s*=\s*(["'])[^"']*\b(chart|graph|plot|forest-plot|bar-chart|line-chart)\b[^"']*\1/gi);
    if (marked) charts += marked.length;
    var svgRe = /<svg\b[\s\S]*?<\/svg\s*>/gi, m;
    while ((m = svgRe.exec(src)) !== null) {
      var svg = m[0];
      if (/data-chart|\b(chart|graph|plot)\b/i.test(
          svg.slice(0, svg.indexOf(">") + 1))) continue;
      var bars = (svg.match(/<rect\b/gi) || []).length;
      var points = (svg.match(/<circle\b/gi) || []).length;
      var lines = (svg.match(/<(polyline|path)\b/gi) || []).length;
      var numericLabels = (svg.match(/>\s*-?\d+(?:\.\d+)?\s*(?:%|pp|OR|HR|RR)?\s*</gi) || []).length;
      var axis = /axis|tick|baseline|gridline/i.test(svg) ||
        (svg.match(/<line\b/gi) || []).length >= 2;
      if (numericLabels >= 3 && axis &&
          (bars >= 3 || points >= 3 || lines >= 1)) charts++;
    }
    var canvasCharts = src.match(/<canvas\b[^>]*(?:chart|graph|plot)/gi);
    if (canvasCharts) charts += canvasCharts.length;
    return charts;
  };
  PS.requestAsksForCharts = function (request) {
    return /(גרף|גרפים|תרשים נתונים|forest\s*plot|charts?|graphs?|plot)/i
      .test(String(request || ""));
  };

  PS.reviewScratchHtml = function (html, expectedCount, reviewOpts) {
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
    /* composition per slide: crowded (many elements / absolute
       blocks / long text together) and sparse (little text and
       no visual at all) both read as broken layout */
    (function () {
      var markup = String(html || "");
      var starts = PS.topLevelSlideStarts(markup);
      starts.forEach(function (s, i) {
        var body = markupOnly(markup.slice(s.end,
          i + 1 < starts.length ? starts[i + 1].at : markup.length));
        var elements = (body.match(/<[a-z][^>]*>/gi) || []).length;
        var abs = (body.match(/position\s*:\s*absolute/gi) || []).length;
        var visuals = (body.match(/<(svg|img|canvas)\b/gi) || []).length;
        var info = infos[i] || { textLength: 0 };
        if (elements > 90 || abs > 20 ||
            (info.textLength > 650 && elements > 55))
          issues.push({ code: "crowded-composition",
            msg: "שקופית " + (i + 1) + " צפופה: " + elements +
              " אלמנטים, " + abs + " במיקום מוחלט, אין מרחב נשימה " +
              "והיררכיה ברורה, סיכון ממשי לבלגן וחפיפות" });
        else if (info.textLength >= 12 && info.textLength < 70 &&
                 visuals === 0)
          issues.push({ code: "sparse-composition",
            msg: "שקופית " + (i + 1) + " דלילה: מעט טקסט ובלי " +
              "ויזואליה, נראית ריקה ולא גמורה" });
        /* Top-heavy slide: every positioned block sits in the
           upper half and nothing reaches the lower half, the
           article deck failure where content was squeezed at
           the top over an empty bottom. */
        var tops = [], tm;
        var topRe = /top\s*:\s*(\d+(?:\.\d+)?)px/gi;
        while ((tm = topRe.exec(body)) !== null) tops.push(parseFloat(tm[1]));
        var bottoms = (body.match(/bottom\s*:\s*\d+(?:\.\d+)?px/gi) || []).length;
        if (tops.length >= 3 && Math.max.apply(null, tops) < 400 &&
            !bottoms && info.textLength >= 70)
          issues.push({ code: "top-heavy-composition",
            msg: "שקופית " + (i + 1) + " דחוסה בחלק העליון: כל " +
              "הגושים ממוקמים מעל 400px והחצי התחתון ריק. פזר את " +
              "הקומפוזיציה על מלוא גובה 720px, ראיה ויזואלית גדולה " +
              "במרכז ושורת פרשנות למטה" });
      });
    })();
    /* Article argument audit: a journal-club deck that never
       reaches methods, results, discussion, limitations or
       implication is a summary, not a presentation of the paper.
       And when the paper divides its conclusions by domain, those
       domain conclusions are the heart: a deck that mentions a
       domain once, or parks conclusions on the closing slide,
       missed the article even if every IMRaD heading is present. */
    if (PS.isArticlePresentation(reviewOpts || {}) && count >= 6) {
      var notesRe = /<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>[\s\S]*?<\/aside\s*>/gi;
      var visibleAll = stripTags(markupOnly(html).replace(notesRe, " "));
      var needed = [
        ["שאלת המחקר", /(שאלת המחקר|האם|מטרת המחקר|research question|objective|hypothesis)/i],
        ["שיטה", /(שיטות|שיטה|עיצוב המחקר|אוכלוסייה|משתתפים|methods|participants|cohort|randomi)/i],
        ["תוצאות", /(תוצאות|תוצאה ראשונית|גודל אפקט|מרווח סמך|results|effect|confidence interval)/i],
        ["דיון ופרשנות", /(דיון|פרשנות|קשר אינו|סיבתיות|discussion|interpretation|causal)/i],
        ["מגבלות", /(מגבלות|מגבלה|הטיה|הטיות|limitations?|bias|confound)/i],
        ["משמעות", /(משמעות|מסר|מה משתנה|השלכה|implication|take-home|conclusion)/i]
      ];
      var missingRoles = needed.filter(function (pair) {
        return !pair[1].test(visibleAll); })
        .map(function (pair) { return pair[0]; });
      if (missingRoles.length)
        issues.push({ code: "article-structure",
          msg: "הצגת המאמר חסרה: " + missingRoles.join(", ") +
            ". מבנה המאמר חייב לעבור שאלה, שיטה, תוצאות, דיון, " +
            "מגבלות ומשמעות, כל אחד בשקף משלו לפי מפת השקפים" });
      var startsA = PS.topLevelSlideStarts(html);
      var slideTexts = startsA.map(function (st, i) {
        return stripTags(markupOnly(html.slice(st.end,
          i + 1 < startsA.length ? startsA[i + 1].at : html.length))
          .replace(notesRe, " "));
      });
      var sourceText = ((reviewOpts && reviewOpts.sources) || [])
        .map(function (src) { return String((src && src.text) || ""); })
        .join("\n");
      var requestText = String((reviewOpts && reviewOpts.request) || "");
      var domainSignal =
        /(תחומים|לפי תחום|domains?|domain[- ]specific|categories)/i
          .test(sourceText + " " + requestText) &&
        /(מסקנות|מסקנה|דיון|המלצות|conclusions?|discussion|recommendations?)/i
          .test(sourceText + " " + requestText);
      var domainSlides = [], conclusionSlides = [];
      slideTexts.forEach(function (t, i) {
        if (/(תחום|תחומים|קטגוריה|קטגוריות|domain|category)/i.test(t))
          domainSlides.push(i);
        if (/(מסקנות|מסקנה|conclusions?|take[- ]home)/i.test(t))
          conclusionSlides.push(i);
      });
      var centralLimit = Math.max(0, count - 3);
      var domainCentral = domainSlides.some(function (i) {
        return i <= centralLimit; });
      if (domainSignal &&
          (domainSlides.length < 2 || conclusionSlides.length < 2 ||
           !domainCentral))
        issues.push({ code: "article-domain-conclusions",
          msg: "המאמר מחלק מסקנות לפי תחום, אבל המצגת לא מציגה " +
            "אותן כלב המאמר: תחומים מופיעים ב־" + domainSlides.length +
            " שקפים ומסקנות ב־" + conclusionSlides.length +
            " שקפים. צריך מפת מסקנות לפי תחום, פירוט של המסקנה " +
            "המדויקת לכל תחום בבלוק המרכזי, סינתזה בין התחומים " +
            "והמלצות לפי תחום, לא מסקנה כללית אחת בסוף" });
      else if (!domainSignal && conclusionSlides.length < 2)
        issues.push({ code: "article-conclusions",
          msg: "מסקנות המאמר כמעט לא מופיעות במצגת: צריך בלוק " +
            "מסקנות מרכזי לפי חלוקת המאמר עצמו, לא רק שורת סיום" });
    }
    /* Reveal audit: staged reveal only when the order teaches.
       A slide that opens with a title and waits through click
       after click for its content, or a deck where most slides
       fragment into steps, is the empty-opening failure. */
    (function () {
      var startsR = PS.topLevelSlideStarts(html);
      if (startsR.length < 4) return;
      var notesReR = /<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>[\s\S]*?<\/aside\s*>/gi;
      var voidTags = { img: 1, br: 1, hr: 1, input: 1, meta: 1,
        link: 1, source: 1, path: 1, circle: 1, rect: 1, line: 1,
        polyline: 1, polygon: 1, ellipse: 1, use: 1, stop: 1 };
      var badSlides = [], totalGroups = 0, heavySlides = 0;
      startsR.forEach(function (st, slideIndex) {
        var body = markupOnly(html.slice(st.end,
          slideIndex + 1 < startsR.length
            ? startsR[slideIndex + 1].at : html.length))
          .replace(notesReR, " ");
        var groupsSeen = {}, unmarked = 0;
        var stack = [], stepDepth = 0, initialDepth = 0;
        var initialText = 0, totalText = 0;
        var tokenRe = /<[^>]+>|[^<]+/g, tok;
        while ((tok = tokenRe.exec(body)) !== null) {
          var piece = tok[0];
          if (piece.charAt(0) !== "<") {
            var len = piece.replace(/&[a-z]+;/gi, " ")
              .replace(/\s+/g, " ").trim().length;
            totalText += len;
            if (!stepDepth || initialDepth) initialText += len;
            continue;
          }
          var tm = piece.match(/^<(\/?)([a-zA-Z][\w-]*)/);
          if (!tm) continue;
          var tag = tm[2].toLowerCase();
          if (tm[1] === "/") {
            for (var k = stack.length - 1; k >= 0; k--) {
              if (stack[k].tag !== tag) continue;
              while (stack.length > k) {
                var popped = stack.pop();
                if (popped.stepRoot) stepDepth--;
                if (popped.initialRoot) initialDepth--;
              }
              break;
            }
            continue;
          }
          var attrs = parseAttrs(piece.slice(tm[0].length));
          var classes = String(attrs.class || "").split(/\s+/);
          var isStep = ("data-step" in attrs) ||
            classes.indexOf("step") >= 0 ||
            classes.indexOf("reveal") >= 0 ||
            classes.indexOf("fragment") >= 0 ||
            ("data-reveal" in attrs);
          var stepValue = parseFloat(attrs["data-step"]);
          var stepRoot = isStep && !stepDepth;
          var initialRoot = stepRoot && isFinite(stepValue) &&
            stepValue <= 0;
          if (stepRoot && !initialRoot) {
            if (isFinite(stepValue)) groupsSeen[stepValue] = true;
            else unmarked++;
          }
          if (voidTags[tag] || /\/>$/.test(piece)) continue;
          stack.push({ tag: tag, stepRoot: stepRoot,
            initialRoot: initialRoot });
          if (stepRoot) stepDepth++;
          if (initialRoot) initialDepth++;
        }
        var groups = Object.keys(groupsSeen).length + unmarked;
        totalGroups += groups;
        if (groups >= 3) heavySlides++;
        var ratio = totalText ? initialText / totalText : 1;
        var hasVisual = /<(svg|img|canvas|video|picture|figure)\b/i
          .test(body);
        var markedMechanism =
          /data-reveal-kind\s*=\s*["']mechanism["']/i.test(body) ||
          /data-reveal-kind\s*=\s*["']mechanism["']/i
            .test(html.slice(st.at, st.end));
        if (groups >= 5 ||
            (groups >= 2 && totalText >= 90 && ratio < 0.42) ||
            (slideIndex === 0 && groups >= 1 && ratio < 0.55) ||
            (groups >= 2 && !hasVisual && !markedMechanism))
          badSlides.push(slideIndex + 1);
      });
      if (badSlides.length)
        issues.push({ code: "excessive-reveal",
          msg: "חשיפה הדרגתית מופרזת בשקופיות " + badSlides.join(", ") +
            ": השקף נפתח כמעט ריק ומתמלא בלחיצות בלי ערך לימודי. " +
            "כל שקף נפתח קריא ובעיקרו שלם, שקף פתיחה דליל ושלם בלי שלבים, " +
            "ורצף מדורג בטוב טעם רק כשהסדר מלמד, מנגנון או מבנה שנבנה חלק אחרי " +
            "חלק עם תוויות (data-reveal-kind=\"mechanism\"), בניית תוצאה או שאלה ותשובה. אחרת " +
            "תנועה קלה בכניסה וחשיפה קטנה אחת בסוף, משפט מסקנה" });
      else if (startsR.length >= 6 &&
               (heavySlides / startsR.length > 0.4 ||
                totalGroups / startsR.length > 2))
        issues.push({ code: "excessive-reveal-deck",
          msg: "יותר מדי חשיפה הדרגתית במצגת כולה: רוב השקפים " +
            "מפוררים לשלבי לחיצה. רוב השקפים צריכים להיפתח כמעט " +
            "שלמים, ושלב לחיצה נשאר רק כשהסדר עצמו מלמד" });
    })();
    /* Defined opening and closing, balanced motion, and the
       accumulation of AI tells from the user's guide. One tell
       proves nothing; a cluster means the defaults arrived with
       a template instead of being chosen for this subject. */
    (function () {
      var startsS = PS.topLevelSlideStarts(html);
      if (startsS.length < 4) return;
      var notesReS = /<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>[\s\S]*?<\/aside\s*>/gi;
      var bodies = startsS.map(function (st, i) {
        return markupOnly(html.slice(st.end,
          i + 1 < startsS.length ? startsS[i + 1].at : html.length))
          .replace(notesReS, " ");
      });
      var texts = bodies.map(function (b) { return stripTags(b); });
      var opening = texts[0] || "";
      var openingBlocks = (bodies[0].match(/<(p|li|h[1-6])\b/gi) || []).length;
      if (opening.length > 260 || openingBlocks > 4)
        issues.push({ code: "opening-prose",
          msg: "שקף הפתיחה עמוס במלל (" + opening.length +
            " תווים, " + openingBlocks + " גושי טקסט): פתיחה מוגדרת " +
            "היא בעיקר כותרת, תת־כותרת אחת ואיור או דימוי מרכזי, " +
            "בלי פסקאות, נקודות, רקע או מסקנות. העבר את המלל " +
            "לשקפי התוכן או להערות הדובר" });
      var closing = texts[texts.length - 1] || "";
      var closingHead = bodies[bodies.length - 1]
        .match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/i);
      var closingTitle = closingHead ? stripTags(closingHead[1]) : "";
      if (/^(תודה|thank you|questions\??|שאלות\??|key takeaways|מסקנות מרכזיות)(?=\s|$|[!?.,:])/i
            .test(closingTitle.trim()) || closing.length < 25)
        issues.push({ code: "closing-generic",
          msg: "שקף הסיום גנרי או ריק: סיום מוגדר סוגר את הטיעון, " +
            "מחזיר לשאלת הפתיחה עם תשובה, החלטה או מסר אחד חד, " +
            "וחוזר חזותית לרגע מהפתיחה. לא שקף תודה ולא " +
            "\"מסקנות מרכזיות\" כתבנית" });
      var stepSlides = bodies.filter(function (b) {
        return /data-step\s*=\s*["'][1-9]|class\s*=\s*(["'])[^"']*\bstep\b[^"']*\1/i
          .test(b);
      }).length;
      var srcAll = String(html || "");
      var hasMotion = /@keyframes|transition\s*:[^;{}]*(transform|opacity|clip-path)|stroke-dashoffset|offset-path/i
        .test(srcAll);
      if (startsS.length >= 6 && stepSlides === 0 && !hasMotion)
        issues.push({ code: "no-motion",
          msg: "אין במצגת שום הנפשה או חשיפה: המשתמש ביקש קצת " +
            "הנפשות וחשיפה דידקטית בטוב טעם, לא אפס. הוסף רצף " +
            "דידקטי של 1 עד 3 שלבים בערך בשליש משקפי התוכן, " +
            "במקומות שבהם הסדר מלמד, ושתיים או שלוש הנפשות " +
            "חתימה שמסבירות תהליך, שינוי, זרימה או השוואה. " +
            "כל שקף עדיין נפתח קריא ובעיקרו שלם" });
      else if (startsS.length >= 8 && stepSlides === 0)
        issues.push({ code: "no-didactic-reveal",
          msg: "יש תנועת כניסה אבל אין אף חשיפה דידקטית: הוסף " +
            "רצף של 1 עד 3 שלבים בכמה שקפי תוכן שבהם הסדר " +
            "מלמד, מנגנון שנבנה, תוצאה שנבנית בגרף, תוויות " +
            "שמופיעות עם החלק, או שאלה ואז תשובה, בלי לפרר " +
            "רשימות ומפות שצריך להשוות בבת אחת" });
      var tells = [];
      if (/border-radius\s*:\s*(999|100)px/i.test(srcAll) &&
          /(pill|chip|badge|kicker|eyebrow|tag)/i.test(srcAll))
        tells.push("תווית pill מעל כותרות");
      if (/linear-gradient\([^)]*(#6366f1|#8b5cf6|#a855f7|#7c3aed|indigo|violet|purple)/i
            .test(srcAll))
        tells.push("גרדיאנט סגול־אינדיגו");
      if (/backdrop-filter\s*:\s*blur/i.test(srcAll) &&
          /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0\./i.test(srcAll))
        tells.push("פאנלים זכוכיתיים");
      if (/font-family\s*:[^;{}]*(Inter|Poppins|Geist)/i.test(srcAll))
        tells.push("גופן ברירת מחדל");
      if (/border-(left|right|inline-start)\s*:\s*[34]px\s+solid/i.test(srcAll))
        tells.push("פס צבע צדדי קבוע");
      if (/text-transform\s*:\s*uppercase/i.test(srcAll) &&
          /letter-spacing\s*:\s*0\.[12]/i.test(srcAll))
        tells.push("תוויות קטנות באותיות גדולות וריווח רחב");
      var fadeUps = (srcAll.match(/fade[-_ ]?up|translateY\(\s*(1[0-9]|2[0-9])px\s*\)/gi) || []).length;
      if (fadeUps >= 6) tells.push("fade-up חוזר בכל מקום");
      if (/[✨🚀💡🔥⚡]/u.test(texts.join(" ")))
        tells.push("אימוג'י קישוט בכותרות או בנקודות");
      if (/(סקירה כללית|נקודות מרכזיות|מבוא לנושא|market overview|key takeaways)/i
            .test(texts.join(" ")))
        tells.push("כותרות תיאוריות גנריות");
      if (tells.length >= 3)
        issues.push({ code: "ai-tells",
          msg: "הצטברות סימני AI ממדריך המשתמש: " + tells.join(", ") +
            ". סימן אחד לא מוכיח כלום, הצטברות כן: הבחירות נראות " +
            "כאילו הגיעו עם תבנית. החלף את ברירות המחדל בבחירות " +
            "שנולדו מהנושא, מהחומר ומהראיות של המצגת הזו, פלטה, " +
            "גופן, פריסה ותנועה, בלי לוותר על החופש היצירתי" });
    })();
    /* letters on top of letters, labels on labels */
    var overlaps = PS.findScratchTextOverlaps(html);
    if (overlaps.length) {
      var oSlides = [];
      overlaps.forEach(function (o) {
        if (oSlides.indexOf(o.slideIndex + 1) < 0)
          oSlides.push(o.slideIndex + 1);
      });
      issues.push({ code: "text-overlap",
        msg: overlaps.length + " חפיפות טקסט או תוויות (שקופיות " +
          oSlides.join(", ") + "), למשל \"" + overlaps[0].a +
          "\" על \"" + overlaps[0].b + "\": אותיות עולות אחת על " +
          "השנייה, חובה להזיז, לקצר או לארגן מחדש את הפריסה" });
    }
    /* mechanism animation: reveal-only decks have short fades and
       nothing that develops over time */
    (function () {
      var src = String(html || "");
      var keyframes = (src.match(/@keyframes\b/gi) || []).length;
      var longTrans = (src.match(
        /transition[^;{}]*?(\d+(?:\.\d+)?)s/gi) || []).filter(
        function (t) {
          var durs = t.match(/(\d+(?:\.\d+)?)s/gi) || [];
          return durs.some(function (d) {
            return parseFloat(d) >= 1.2; });
        }).length;
      var pathMotion = (src.match(
        /stroke-dashoffset|offset-path|offset-distance/gi) || []).length;
      if (count >= 4 && keyframes === 0 && longTrans < 2 &&
          pathMotion === 0)
        issues.push({ code: "no-mechanism-animation",
          msg: "אין אנימציית מנגנון: רק חשיפות קצרות, בלי @keyframes, " +
            "בלי מעברים ארוכים ובלי תנועה לאורך נתיב. תהליך מרכזי " +
            "אחד לפחות חייב להתפתח לאורך זמן עם שלבי ביניים" });
      /* Original explanatory motion needs more than a generic
         fade/slide entrance repeated everywhere. Count distinct
         motion techniques already available in the document;
         one technique can be a deliberate language, but a deck
         with only opacity/translate entrances has no signature
         animation that teaches the subject. */
      var motionTechniques = 0;
      if (/@keyframes[\s\S]{0,4000}?\b(?:25|33|40|50|60|66|75)%/i.test(src))
        motionTechniques++;
      if (pathMotion) motionTechniques++;
      if (/clip-path|mask(?:-image)?\s*:/i.test(src) &&
          /transition|animation/i.test(src)) motionTechniques++;
      if (/<animate(?:Transform|Motion)?\b|transition\s*:[^;{}]*\bd\b/i.test(src))
        motionTechniques++;
      if (/@keyframes[\s\S]{0,4000}?(?:scale|rotate|translate[XY]?)\(/i.test(src) &&
          longTrans) motionTechniques++;
      if (/scaleY\(|transform-origin\s*:[^;{}]*bottom/i.test(src) &&
          /transition|animation/i.test(src)) motionTechniques++;
      if (count >= 6 && motionTechniques < 2 &&
          !issues.some(function (i) {
            return i.code === "no-mechanism-animation";
          }))
        issues.push({ code: "generic-animation",
          msg: "ההנפשה גנרית: בעיקר כניסות fade או slide-up, בלי " +
            "שתיים או שלוש הנפשות חתימה שנולדות מהחומר ומסבירות " +
            "תהליך, שינוי, זרימה, השוואה או מעבר קנה מידה" });
      var shapes = (src.match(
        /<(rect|circle|ellipse|polygon)\b/gi) || []).length;
      var depth = (src.match(
        /linearGradient|radialGradient|<filter\b|box-shadow|drop-shadow/gi) || []).length;
      if (shapes >= 14 && depth === 0)
        issues.push({ code: "flat-shapes",
          msg: shapes + " צורות גאומטריות שטוחות בלי גרדיאנט, צל או " +
            "עומק: מראה צייר חצי כוח, צריך הצללה וחומריות" });
    })();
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
    /* body text laid over an image / SVG scene with nothing
       behind it: contrast depends on the picture, so it can
       vanish (white line over a light-blue car roof) */
    var onImage = PS.findScratchTextOnImageRisks(html);
    if (onImage.length) {
      var onSlides = [];
      onImage.forEach(function (r) {
        if (onSlides.indexOf(r.slideIndex + 1) < 0)
          onSlides.push(r.slideIndex + 1);
      });
      issues.push({ code: "text-on-image",
        msg: onImage.length + " טקסטים על תמונה או איור בלי הגנת קריאות " +
          "(שקופיות " + onSlides.join(", ") +
          "), ניגודיות נמוכה וטקסט עלול להיעלם בתוך התמונה" });
    }
    /* Illustration unity: placeholders that will be generated
       independently need one identical STYLE ANCHOR, or each
       image returns in its own medium and finish and the deck
       reads as mixed sources. A background behind words is a
       design choice and is never flagged here. */
    (function () {
      var prompts = PS.illustrationPlaceholderPrompts(html);
      if (prompts.length < 2) return;
      var anchors = prompts.map(PS.illustrationStyleAnchor);
      var deckAnchor = PS.deckIllustrationAnchor(prompts);
      var missing = anchors.filter(function (a) { return !a; }).length;
      var drifted = anchors.filter(function (a) {
        return a && a !== deckAnchor; }).length;
      if (missing || drifted)
        issues.push({ code: "illustration-style-anchor",
          msg: prompts.length + " מקומות איור בלי עוגן סגנון אחד אחיד" +
            (missing ? " (" + missing + " בלי STYLE ANCHOR)" : "") +
            (drifted ? " (" + drifted + " עם עוגן שונה)" : "") +
            ": כל איור נוצר בנפרד, ובלי אותו עוגן בדיוק הם יחזרו " +
            "במדיומים וברמות גימור שונות. כתוב עוגן אחד, מדיום, חומר, " +
            "פלטה, אור וגימור, בראש כל מקום איור מילה במילה, וצייר " +
            "גם את תרשימי ה־SVG באותה שפה ובאותו גימור" });
    })();
    var underImage = PS.findScratchTextUnderImage(html);
    if (underImage.length)
      issues.push({ code: "text-under-image",
        msg: underImage.length + " טקסטים מוסתרים מאחורי איור או תמונה " +
          "(למשל \"" + underImage[0].text + "\" בשקופית " +
          (underImage[0].slideIndex + 1) + "). הזז את הטקסט או את האיור " +
          "כך ששום מילה לא מוסתרת מאחורי תמונה" });
    /* source reliability: unanchored factual claims and invented
       citations are review issues the model must repair */
    if (PS.auditSourceAnchors) {
      var audit = PS.auditSourceAnchors(html,
        (reviewOpts && reviewOpts.sources) || [],
        reviewOpts && reviewOpts.sourceScope);
      audit.issues.forEach(function (issue) { issues.push(issue); });
    }
    /* Clone audit: repetition across decks is the sign freedom
       is not real. Compare this deck's fingerprint with the
       user's recent decks; a near-clone goes back for a redesign
       of the visual world, content preserved. When the user
       directed the style (guidance, library style, fixed
       palette) palette and material similarity is expected, so
       the bar is higher and structure must match too. */
    (function () {
      var previous = (reviewOpts && reviewOpts.previousDesigns) || [];
      if (!previous.length || !PS.designFingerprint) return;
      var mine = PS.designFingerprint(html);
      var worst = null;
      previous.forEach(function (fp) {
        var sim = PS.designSimilarity(mine, fp);
        if (!worst || sim.score > worst.sim.score)
          worst = { fp: fp, sim: sim };
      });
      if (!worst) return;
      var relaxed = !!(reviewOpts && reviewOpts.similarityRelaxed);
      var threshold = relaxed ? 0.72 : 0.62;
      if (worst.sim.score >= threshold && worst.sim.palette > 0.55 &&
          (!relaxed || worst.sim.classes > 0.3 || worst.sim.cover > 0.5))
        issues.push({ code: "too-similar-previous",
          msg: "המצגת דומה מדי למצגת קודמת" +
            (worst.fp.title ? " (\"" + worst.fp.title + "\")" : "") +
            ": " + (worst.sim.reasons.join(", ") ||
              "אותו שילוב פתרונות") +
            ". זו חזרה, לא חופש. עצב מחדש את העולם החזותי של " +
            "המצגת הזו, פלטה ובהיר/כהה, קומפוזיציית שער, אמצעי " +
            "סיפור וטיפוגרפיה, כך שזו תיראה יצירה אחרת לגמרי, " +
            "בלי לשנות תוכן, מספר שקופיות, מסקנות או עוגני מקור. " +
            "שינוי גוון בלבד על אותו מבנה לא מספיק" });
    })();
    /* Glow: unreadable, and the user rejected it outright. */
    (function () {
      var glow = PS.findScratchGlow ? PS.findScratchGlow(html) : [];
      if (glow.length)
        issues.push({ code: "glow-text",
          msg: "יש זוהר במצגת (" + glow[0] + "): טקסט או קווים " +
            "זוהרים ומטושטשים לא נקראים ולא מקצועיים. הסר כל " +
            "text-shadow זוהר, drop-shadow מטושטש ואפקט ניאון, " +
            "והשג קריאות מניגודיות חדה, אזור שקט או משטח נקי " +
            "מהפלטה, עם קצוות חדים" });
    })();
    /* Explicit requests must exist. The user asked for graphs
       and got none. A chart means plotted data with axes and
       numeric labels, not a decorative diagram. An article deck
       whose source carries numeric results needs the evidence
       plotted too, with the article's own numbers only. */
    (function () {
      var charts = PS.countScratchCharts ? PS.countScratchCharts(html) : 0;
      var requestText = String((reviewOpts && reviewOpts.request) || "");
      if (PS.requestAsksForCharts && PS.requestAsksForCharts(requestText) &&
          charts === 0)
        issues.push({ code: "missing-requested-charts",
          msg: "המשתמש ביקש במפורש גרפים, ואין במצגת אף גרף נתונים " +
            "אמיתי. בקשה מפורשת חייבת להתקיים: הוסף גרף SVG אחד " +
            "לפחות, ובמצגת ארוכה שניים, עם צירים, שנתות מספריות, " +
            "תוויות יחידה וערכים מהתוכן עצמו, מרווח סמך כשדווח, " +
            "וכותרת־טענה. תרשים דקורטיבי בלי נתונים לא נחשב גרף" });
      else if (PS.isArticlePresentation(reviewOpts || {}) && charts === 0) {
        var sourceText = ((reviewOpts && reviewOpts.sources) || [])
          .map(function (src) { return String((src && src.text) || ""); })
          .join("\n");
        if (/%|מרווח סמך|confidence interval|\b(OR|HR|RR)\b|גודל אפקט/i
            .test(sourceText))
          issues.push({ code: "article-no-chart",
            msg: "המאמר נושא תוצאות מספריות, אבל אין במצגת גרף " +
              "נתונים אחד. הצגת מאמר מקצועית מראה את הראיה: גרף " +
              "אפקט או תוצאה ראשונית עם צירים, שנתות, מכנה ומרווח " +
              "סמך כשדווח, וגרף או טבלת נתונים למסקנות לפי תחום, " +
              "מהמספרים של המאמר בלבד, בלי להמציא נתונים" });
      }
      if (/(טבלה|טבלאות|table)/i.test(requestText) &&
          !/<table\b/i.test(html))
        issues.push({ code: "missing-requested-table",
          msg: "המשתמש ביקש במפורש טבלה, ואין במצגת טבלה. בקשה " +
            "מפורשת חייבת להתקיים: הוסף טבלה מעוצבת מחדש למספרים " +
            "החשובים, עם כותרות שורה ועמודה קריאות" });
    })();
    if (/<script[^>]*\ssrc\s*=|<iframe|javascript:/i.test(html))
      issues.push({ code: "external", msg: "נשארו משאבים חיצוניים או קישורים מסוכנים" });
    var placeholders = (String(html).match(/data-illustration/gi) || []).length;
    if (expectedCount && placeholders > expectedCount)
      issues.push({ code: "too-many-illustrations",
        msg: placeholders + " מקומות לאיור, יותר ממספר השקופיות" });
    return { issues: issues, slideCount: count, infos: infos };
  };

  var BRIDGE_MARKER = "data-ps-bridge";
  /* Presenter bridge. In presenter mode (window.__PS_PRESENTER__,
     injected only by the studio presenter, never in the editor,
     thumbnails or export) the bridge owns staged reveal: forward
     first reveals every step inside the current slide, and only
     when nothing is left does it move to the next slide; backward
     mirrors that, landing on the previous slide fully built.
     Steps are [data-step] / .step / .reveal / [data-reveal] /
     .fragment groups (same data-step reveals together) PLUS any
     unmarked hidden content (plain CSS classes, display:none
     panels, clip/scale/transparent hiding), even when marked
     steps exist: the bridge capture blocks the deck's own click
     handlers, so unmarked hidden content would otherwise never
     appear and the slide would stay empty. A slide whose only
     content sits in steps opens with the first group shown, and
     at the end of the reveal a final sweep force-shows every
     remaining hidden content element, so the finished slide is
     always full. Clicks and nav keys inside the iframe are captured
     here so the deck's own navigation cannot skip the steps.
     Non-click navigation (arrows, space, wheel, swipe, presenter
     messages) also fires one synthetic click for the same step, so
     deck click animations (a car driving forward) run on every
     input, not only on a physical click; a physical click is not
     re-fired, because the deck already saw the original. The
     synthetic click is sequenced AFTER the step reveal, delayed
     by the reveal transition, so the reveal plays first and the
     deck animation follows it, the way the deck's own CSS delays
     sequenced a physical click; firing both in the same frame
     merged the transitions and the motion looked wrong.
     Direction is fixed and never wraps: in a Hebrew RTL deck
     ArrowRight is always back and ArrowLeft always forward,
     the back click zone is the right edge, and synthetic
     clicks encode the same RTL zones the deck itself uses.
     At the absolute start prev() is a complete no-op, with no
     synthetic click: a deck click handler reads any click as
     forward, and with no goto correction after it the deck
     advanced on every ArrowRight while the bridge stayed on
     slide 0 (the reported flip at the beginning). At the
     absolute end the closing-animation click still fires,
     but if the deck wraps to another slide the bridge
     restores the last slide. After every synthetic click the
     bridge re-asserts its own reveal state, so the deck's
     handler can animate but never flip the direction.
     State is reported to the presenter as
     {type:'ps-state', index, step, steps, remaining}. */
  var BRIDGE_LINES = [
    "(function(){",
    "var PRES=!!window.__PS_PRESENTER__;",
    "var EDITOR=!PRES&&!!window.__PS_EDITOR__;",
    "/* Thumbnail preview: same deck and scripts as the stage,",
    "   opened at its slide. If the deck's fit/position script",
    "   still leaves the slide in a corner of the frame, the",
    "   bridge must land it filling the frame. */",
    "var THUMB=EDITOR&&!!window.__PS_THUMB__;",
    "/* Deck direction decides click zones: Hebrew RTL decks go",
    "   forward to the left, so back is the right edge. Arrows",
    "   are fixed either way: ArrowRight back, ArrowLeft fwd. */",
    "function deckRtl(){var de=document.documentElement;",
    "var dir=(de&&de.getAttribute&&de.getAttribute('dir'))||'';",
    "var lang=(de&&de.getAttribute&&de.getAttribute('lang'))||'';",
    "if(/rtl/i.test(dir))return true;if(/ltr/i.test(dir))return false;",
    "if(/^(he|ar|fa|ur)\\b/i.test(lang))return true;",
    "try{return getComputedStyle(de).direction==='rtl';}",
    "catch(e){return false;}}",
    "var RTL=deckRtl();",
    "var slides=[].slice.call(document.querySelectorAll('section.slide,[data-slide]')).filter(function(s){var p=s.parentElement;while(p){if(p.matches&&p.matches('section.slide,[data-slide]'))return false;p=p.parentElement;}return true;});",
    "var STEP_SEL='[data-step],.step,.reveal,[data-reveal],.fragment';",
    "function visibleIndex(){for(var i=0;i<slides.length;i++){var s=slides[i];",
    "var cs=getComputedStyle(s);if(cs.display!=='none'&&cs.visibility!=='hidden'&&+cs.opacity>0.05)return i;}return 0;}",
    "function inNotes(el){return !!(el.closest&&el.closest('aside.notes'));}",
    "function isContent(el){",
    "if(inNotes(el))return false;",
    "if(/^(SCRIPT|STYLE|ASIDE|BR|LINK|META)$/.test(el.tagName))return false;",
    "if(/^(IMG|SVG|CANVAS|VIDEO|PICTURE)$/.test(el.tagName))return true;",
    "return !!String(el.textContent||'').replace(/\\s+/g,' ').trim();}",
    "function csOf(el){try{return getComputedStyle(el);}catch(e){return {};}}",
    "function transparent(c){return !!c&&(/transparent/i.test(c)||/rgba\\([^)]*,\\s*0\\s*\\)/.test(c));}",
    "function hiddenReason(el){",
    "if(el.hasAttribute&&el.hasAttribute('hidden'))return true;",
    "var cs=csOf(el);",
    "if(cs.display==='none')return true;",
    "if(cs.visibility==='hidden'||cs.visibility==='collapse')return true;",
    "if(cs.opacity!=null&&cs.opacity!==''&&+cs.opacity<=0.05)return true;",
    "if(cs.contentVisibility==='hidden')return true;",
    "if(cs.clipPath&&/inset\\([^)]*(9[0-9]|100)%/.test(cs.clipPath))return true;",
    "if(cs.clipPath&&/circle\\(\\s*0/.test(cs.clipPath))return true;",
    "if(cs.transform&&/scale\\(\\s*0(\\.0+)?\\s*[,)]/.test(cs.transform))return true;",
    "if(cs.transform&&/matrix\\(\\s*0(\\.0+)?\\s*,/.test(cs.transform))return true;",
    "if(cs.transform&&/matrix\\([^,]+,[^,]+,[^,]+,\\s*0(\\.0+)?\\s*,/.test(cs.transform))return true;",
    "if(cs.filter&&/opacity\\(\\s*0(\\.0+)?\\s*\\)/.test(cs.filter))return true;",
    "if(cs.overflow==='hidden'&&((cs.width&&parseFloat(cs.width)===0)||(cs.height&&parseFloat(cs.height)===0)))return true;",
    "if(transparent(cs.color)&&transparent(cs.webkitTextFillColor||cs.color))return true;",
    "if(cs.fontSize&&parseFloat(cs.fontSize)===0)return true;",
    "if(cs.maxHeight&&parseFloat(cs.maxHeight)===0&&cs.overflow==='hidden')return true;",
    "return false;}",
    "function outermost(list){return list.filter(function(el){",
    "var p=el.parentElement;while(p){if(list.indexOf(p)>=0)return false;p=p.parentElement;}return true;});}",
    "function ancestorsIn(el,slide){var out=[],p=el.parentElement;",
    "while(p&&p!==slide){out.push(p);p=p.parentElement;}return out;}",
    "var groupCache=[];",
    "function groups(slide){",
    "var hit=groupCache.filter(function(g){return g.slide===slide;})[0];",
    "if(hit)return hit.groups;",
    "var all=[].slice.call(slide.querySelectorAll('*'));",
    "function ordOf(el){return all.indexOf(el);}",
    "var marked=outermost([].slice.call(slide.querySelectorAll(STEP_SEL))",
    ".filter(isContent));",
    "var markedSet=marked.slice();",
    "function insideMarked(el){var p=el.parentElement;",
    "while(p&&p!==slide){if(markedSet.indexOf(p)>=0)return true;p=p.parentElement;}return false;}",
    "function containsMarked(el){return marked.some(function(m){",
    "var p=m.parentElement;while(p&&p!==slide){if(p===el)return true;p=p.parentElement;}return false;});}",
    "/* Unmarked hidden content is a step too, even when marked steps",
    "   exist: models hide cards/diagrams with plain CSS classes and",
    "   their own click handlers, which the bridge capture blocks, so",
    "   without this that information never appears and the slide",
    "   stays empty. A hidden ancestor of a marked step joins that",
    "   step instead of blocking it. */",
    "var hidden=all.filter(function(el){",
    "return isContent(el)&&markedSet.indexOf(el)<0&&!insideMarked(el)&&hiddenReason(el);});",
    "hidden=outermost(hidden);",
    "var items=marked.map(function(el){",
    "var raw=el.getAttribute&&el.getAttribute('data-step');",
    "var n=raw==null?NaN:parseFloat(raw);",
    "return {el:el,explicit:isNaN(n)?null:n,marked:true,ord:ordOf(el)};});",
    "hidden.forEach(function(el){",
    "items.push({el:el,explicit:null,marked:false,ord:ordOf(el)});});",
    "/* One card, one step: an unmarked hidden picture and the",
    "   marked caption in the same card (or the reverse) are a",
    "   single reveal unit. Splitting them showed empty pictures",
    "   first and all the text afterwards, because hidden items",
    "   used to be appended after every marked step regardless",
    "   of where they sat in the slide. A unit is the nearest",
    "   ancestor holding at most 4 step items; a bigger ancestor",
    "   is a layout grid, not a card, so its cards stay separate",
    "   steps. Hidden siblings in one card merge the same way. */",
    "function itemsIn(anc){return items.filter(function(it){",
    "var p=it.el;while(p&&p!==slide){if(p===anc)return true;",
    "p=p.parentElement;}return false;});}",
    "function unitTarget(it){",
    "var ancs=ancestorsIn(it.el,slide);",
    "for(var i=0;i<ancs.length;i++){var inside=itemsIn(ancs[i]);",
    "if(inside.length>4)break;",
    "var others=inside.filter(function(o){return o!==it;});",
    "if(!others.length)continue;",
    "var markedOthers=others.filter(function(o){return o.marked;});",
    "var pool=markedOthers.length?markedOthers:others;",
    "pool.sort(function(a,b){",
    "return Math.abs(a.ord-it.ord)-Math.abs(b.ord-it.ord)||a.ord-b.ord;});",
    "return pool[0];}",
    "return null;}",
    "var parent=items.map(function(_,i){return i;});",
    "function find(i){while(parent[i]!==i){",
    "parent[i]=parent[parent[i]];i=parent[i];}return i;}",
    "function union(a,b){a=find(a);b=find(b);",
    "if(a!==b)parent[Math.max(a,b)]=Math.min(a,b);}",
    "items.forEach(function(it,i){",
    "if(it.explicit!=null)items.forEach(function(o,j){",
    "if(o.explicit===it.explicit)union(i,j);});",
    "if(it.marked)return;",
    "var target=null;",
    "if(containsMarked(it.el)){",
    "var inner=itemsIn(it.el).filter(function(o){return o.marked;});",
    "inner.sort(function(a,b){return a.ord-b.ord;});",
    "target=inner[0]||null;}",
    "if(!target)target=unitTarget(it);",
    "if(target)union(i,items.indexOf(target));});",
    "/* Deterministic order, identical on every run: explicit",
    "   data-step numbering wins; an unnumbered group sorts by",
    "   its DOM position relative to the numbered steps around",
    "   it, never by discovery or load timing. */",
    "var byRoot={};items.forEach(function(it,i){var r=find(i);",
    "(byRoot[r]=byRoot[r]||[]).push(it);});",
    "var groupList=Object.keys(byRoot).map(function(r){",
    "var g=byRoot[r];g.sort(function(a,b){return a.ord-b.ord;});",
    "var exp=g.filter(function(it){return it.explicit!=null;})",
    ".map(function(it){return it.explicit;});",
    "return {items:g,ord:g[0].ord,",
    "explicit:exp.length?Math.min.apply(null,exp):null};});",
    "var explicitItems=items.filter(function(it){",
    "return it.explicit!=null;});",
    "groupList.forEach(function(g){",
    "if(g.explicit!=null){g.sort=[g.explicit,0,g.ord];return;}",
    "var prev=null,next=null;",
    "explicitItems.forEach(function(it){",
    "if(it.ord<g.ord&&(!prev||it.ord>prev.ord))prev=it;",
    "if(it.ord>g.ord&&(!next||it.ord<next.ord))next=it;});",
    "if(prev)g.sort=[prev.explicit,1,g.ord];",
    "else if(next)g.sort=[next.explicit,-1,g.ord];",
    "else g.sort=[0,1,g.ord];});",
    "groupList.sort(function(a,b){",
    "return a.sort[0]-b.sort[0]||a.sort[1]-b.sort[1]||a.sort[2]-b.sort[2];});",
    "var gs=groupList.map(function(g){",
    "return g.items.map(function(it){return it.el;});});",
    "gs.initial=groupList.filter(function(g){",
    "return g.explicit!=null&&g.explicit<=0;}).length;",
    "/* A slide whose only content sits in steps must not open blank:",
    "   show the first group on entry. */",
    "if(!gs.initial&&gs.length){",
    "var inGroups=all.filter(function(el){",
    "return gs.some(function(g){return g.indexOf(el)>=0;});});",
    "var visibleOutside=all.some(function(el){",
    "/* a footer/folio/credit line alone is an empty opening,",
    "   not content: the cover showed only its bottom line */",
    "var clsId=String(el.className||'')+' '+String(el.id||'');",
    "if(/^(FOOTER|CITE|SMALL)$/.test(el.tagName)||",
    "/footer|folio|page[-_ ]?num|credit|source-cite/i.test(clsId))",
    "return false;",
    "return isContent(el)&&inGroups.indexOf(el)<0&&!insideMarked(el)&&",
    "!hiddenReason(el)&&ancestorsIn(el,slide).every(function(a){return !hiddenReason(a);});});",
    "if(!visibleOutside)gs.initial=1;}",
    "groupCache.push({slide:slide,groups:gs});return gs;}",
    "var origStore=[];",
    "function origOf(el){",
    "var hit=origStore.filter(function(o){return o.el===el;})[0];",
    "if(hit)return hit;",
    "var rec={el:el,display:el.style.display||'',opacity:el.style.opacity||'',",
    "visibility:el.style.visibility||'',transform:el.style.transform||'',",
    "clipPath:el.style.clipPath||'',color:el.style.color||'',",
    "maxHeight:el.style.maxHeight||'',",
    "hiddenAttr:!!(el.hasAttribute&&el.hasAttribute('hidden')),",
    "hiddenClass:!!(el.classList&&el.classList.contains&&el.classList.contains('hidden'))};",
    "origStore.push(rec);return rec;}",
    "function blockDisplay(el){",
    "return /^(SPAN|A|B|STRONG|EM|I|SMALL|LABEL|IMG|SVG)$/.test(el.tagName)?'inline-block':'block';}",
    "/* Showing an element must never flatten its layout. Decks lay",
    "   slides and cards out with display:flex/grid and distribute",
    "   the content over the full 720px (justify-content, flex:1",
    "   children). Forcing display:block here collapsed that to a",
    "   top-packed stack with an empty bottom half on the big",
    "   stage, while the thumbnail, loaded fresh at its slide and",
    "   never pinned, kept the deck layout and looked right: the",
    "   reported stage/thumbnail gap. So: a visible display is",
    "   kept as-is; a hidden one first loses its inline display",
    "   so the deck CSS (e.g. .slide.active{display:flex}) decides,",
    "   and only if CSS still hides it do we fall back. */",
    "function restoreDisplay(el,fallback){",
    "var d=csOf(el).display;if(d&&d!=='none')return;",
    "el.style.display='';",
    "if(csOf(el).display==='none')",
    "el.style.display=(fallback&&fallback!=='none')?fallback:blockDisplay(el);}",
        "/* !important, so a deck rule like .step.visible{opacity:1",
    "   !important} cannot keep an unrevealed step on screen and",
    "   turn its reveal press into an empty click that needs a",
    "   second press to advance. One press, one visible step. */",
    "function forceStyle(el,prop,val){",
    "if(el.style.setProperty)el.style.setProperty(prop,val,'important');",
    "else el.style[prop.replace(/-([a-z])/g,function(_,c){return c.toUpperCase();})]=val;}",
    "function showEl(el){",
    "var o=origOf(el);",
    "if(el.removeAttribute)el.removeAttribute('hidden');",
    "if(el.classList){el.classList.remove('hidden');",
    "['ps-revealed','visible','on','active','revealed','show','in']",
    ".forEach(function(c){el.classList.add(c);});}",
    "forceStyle(el,'opacity','1');forceStyle(el,'visibility','visible');",
    "restoreDisplay(el,o.display);",
    "if(csOf(el).clipPath&&/inset\\([^)]*(9[0-9]|100)%|circle\\(\\s*0/.test(csOf(el).clipPath))",
    "forceStyle(el,'clip-path','none');",
    "if(csOf(el).transform&&/scale[XY]?\\(\\s*0(\\.0+)?\\s*[,)]|matrix\\(\\s*0(\\.0+)?\\s*,|matrix\\([^,]+,[^,]+,[^,]+,\\s*0(\\.0+)?\\s*,/.test(csOf(el).transform))",
    "forceStyle(el,'transform','none');",
    "if(csOf(el).filter&&/opacity\\(\\s*0(\\.0+)?\\s*\\)/.test(csOf(el).filter))",
    "forceStyle(el,'filter','none');",
    "if(csOf(el).overflow==='hidden'&&csOf(el).width&&parseFloat(csOf(el).width)===0)",
    "forceStyle(el,'width','auto');",
    "if(csOf(el).overflow==='hidden'&&csOf(el).height&&parseFloat(csOf(el).height)===0)",
    "forceStyle(el,'height','auto');",
    "if(transparent(csOf(el).color))el.style.color='inherit';",
    "if(csOf(el).maxHeight&&parseFloat(csOf(el).maxHeight)===0)",
    "el.style.maxHeight='none';",
    "if(csOf(el).contentVisibility==='hidden')el.style.contentVisibility='visible';}",
    "function hideEl(el){",
    "var o=origOf(el);",
    "if(el.classList){['ps-revealed','visible','on','active','revealed','show','in']",
    ".forEach(function(c){el.classList.remove(c);});",
    "if(o.hiddenClass)el.classList.add('hidden');}",
    "if(o.hiddenAttr&&el.setAttribute)el.setAttribute('hidden','');",
    "el.style.display=o.display;el.style.transform=o.transform;",
    "el.style.clipPath=o.clipPath;el.style.color=o.color;",
    "el.style.maxHeight=o.maxHeight;",
    "forceStyle(el,'opacity','0');forceStyle(el,'visibility','hidden');}",
    "function applyOne(el,show,slide){",
    "var all=[el].concat([].slice.call(el.querySelectorAll(STEP_SEL)));",
    "all.forEach(function(n){if(show)showEl(n);else hideEl(n);});",
    "if(show)ancestorsIn(el,slide||slides[cur]).forEach(function(a){",
    "if(hiddenReason(a))showEl(a);});}",
    "/* Final-state guarantee: at the end of the reveal every piece of",
    "   content on the slide is visible, however the model hid it",
    "   (unmarked classes, display:none panels, clip, scale, colour).",
    "   Swept elements are re-hidden when stepping back from the end. */",
    "var swept=[];",
    "function sweep(slide){",
    "swept=[];",
    "[].slice.call(slide.querySelectorAll('*')).forEach(function(el){",
    "if(!isContent(el))return;",
    "if(hiddenReason(el)||ancestorsIn(el,slide).some(hiddenReason)){",
    "swept.push(el);showEl(el);",
    "ancestorsIn(el,slide).forEach(function(a){if(hiddenReason(a))showEl(a);});}});}",
    "function unsweep(){swept.forEach(function(el){hideEl(el);});swept=[];}",
    "var cur=0,revealed=0,navGen=0,lastNavAt=0,startLocked=false;",
    "function userNav(){navGen++;lastNavAt=Date.now();}",
    "function total(){return slides[cur]?groups(slides[cur]).length:0;}",
    "/* Every slide opens complete. A full staged sequence is",
    "   kept only where it is tied to the topic and helps: a",
    "   mechanism/structure building part by part with labels,",
    "   like the engine and the eye, marked",
    "   data-reveal-kind=mechanism or recognisable as short",
    "   labels/parts on a visual. Anything else opens complete,",
    "   at most one small final reveal (an extra sentence) when",
    "   the slide is already substantially visible without it.",
    "   Forced reveal on text slides opened them nearly empty. */",
    "function stagedReveal(slide){",
    "var kind=slide.getAttribute?String(slide.getAttribute(",
    "'data-reveal-kind')||''):'';",
    "if(/mechanism|structure|process|diagram/i.test(kind))return true;",
    "if(kind)return false;",
    "var visual=slide.querySelectorAll?",
    "slide.querySelectorAll('svg,img,canvas,video,picture,figure'):[];",
    "if(!visual.length)return false;",
    "var els=[];groups(slide).forEach(function(g){",
    "g.forEach(function(el){els.push(el);});});",
    "if(!els.length)return false;",
    "var longText=els.filter(function(el){",
    "return String(el.textContent||'').replace(/\\s+/g,' ')",
    ".trim().length>90;}).length;",
    "if(longText>els.length/2)return false;",
    "return els.some(function(el){",
    "if(/^(SVG|IMG|CANVAS|VIDEO|PICTURE|FIGURE)$/.test(el.tagName))",
    "return true;",
    "if(el.querySelectorAll&&el.querySelectorAll(",
    "'svg,img,canvas,video,picture,figure').length)return true;",
    "var cls=String(el.className||'');",
    "if(/label|annotation|part|layer|diagram|scene/i.test(cls))",
    "return true;",
    "return String(el.textContent||'').replace(/\\s+/g,' ')",
    ".trim().length<=60;});}",
    "function initial(){if(!slides[cur])return 0;",
    "var t=total();if(!t)return 0;",
    "if(cur===0)return t;/* opening slide opens complete */",
    "if(stagedReveal(slides[cur])){",
    "var gi=groups(slides[cur]).initial||0;",
    "/* base visual already showing: labels reveal from zero;",
    "   visual itself is a step: first part shows on entry,",
    "   never a title alone over an empty slide */",
    "var stepEls=[];groups(slides[cur]).forEach(function(g){",
    "g.forEach(function(el){stepEls.push(el);});});",
    "var visualOutside=[].slice.call(slides[cur]",
    ".querySelectorAll('svg,img,canvas,video,picture,figure'))",
    ".some(function(el){return stepEls.indexOf(el)<0&&",
    "!stepEls.some(function(st){var p=el.parentElement;",
    "while(p){if(p===st)return true;p=p.parentElement;}",
    "/* picture in a card whose caption is the step is inside",
    "   that unit, not a base visual already showing */",
    "if(el.parentElement&&el.parentElement!==slides[cur]){",
    "var q=st.parentElement;",
    "while(q){if(q===el.parentElement)return true;",
    "q=q.parentElement;}}",
    "return false;})&&!hiddenReason(el);});",
    "return visualOutside?gi:Math.min(t,Math.max(1,gi));}",
    "if(t===1){",
    "var stepText=0,outsideText=0;",
    "[].slice.call(slides[cur].querySelectorAll('*'))",
    ".forEach(function(el){if(!isContent(el))return;",
    "var inStep=groups(slides[cur]).some(function(g){",
    "return g.indexOf(el)>=0;});",
    "var len=String(el.textContent||'').replace(/\\s+/g,' ')",
    ".trim().length;",
    "if(inStep)stepText=Math.max(stepText,len);",
    "else outsideText=Math.max(outsideText,len);});",
    "return outsideText>=40&&outsideText>=stepText?0:1;}",
    "return t-1;}",
    "function setRevealed(n){revealed=Math.max(initial(),Math.min(total(),n));",
    "groups(slides[cur]).forEach(function(g,i){",
    "g.forEach(function(el){applyOne(el,i<revealed);});});",
    "if(revealed>=total())sweep(slides[cur]);else if(swept.length)unsweep();}",
    "/* Editor: the whole slide, finished. The user edits what he",
    "   can see, so every reveal step and every animated element",
    "   sits in its final state and can be clicked, dragged and",
    "   replaced. Showing only the opening state hid most of the",
    "   slide from selection. Finite animations are finished to",
    "   their end state; infinite ones (a breathing glow) keep",
    "   running, they have no final state to edit. This DOM is",
    "   editor-only: addresses are paths, so saving is unaffected,",
    "   and the presenter still starts from the initial state. */",
    "function finishAnimations(slide){",
    "if(!slide)return;",
    "try{if(slide.getAnimations)slide.getAnimations({subtree:true})",
    ".forEach(function(a){try{var t=a.effect&&a.effect.getTiming?a.effect.getTiming():null;",
    "if(t&&t.iterations!==Infinity)a.finish();}catch(e){}});}catch(e){}",
    "if(!slide.querySelectorAll)return;",
    "[].slice.call(slide.querySelectorAll('*')).forEach(function(el){",
    "if(!el.getAnimations)return;",
    "try{el.getAnimations().forEach(function(a){",
    "try{var t=a.effect&&a.effect.getTiming?a.effect.getTiming():null;",
    "if(t&&t.iterations!==Infinity)a.finish();}catch(e){}});}",
    "catch(e){}});}",
    "var editorObserver=null,editorRevealing=false;",
    "function revealAllEditor(slide){",
    "if(!EDITOR||!slide||editorRevealing)return;",
    "editorRevealing=true;",
    "if(editorObserver)try{editorObserver.disconnect();}catch(e){}",
    "try{",
    "/* Many decks gate content on the slide carrying .active",
    "   (the percentage rows only animate in under it); the",
    "   editor slide must carry it even when the deck's own",
    "   goto never ran or its init removed it again. */",
    "if(slide===slides[cur]&&slide.classList)",
    "['active','current','visible','on'].forEach(function(c){slide.classList.add(c);});",
    "groups(slide).forEach(function(g){",
    "g.forEach(function(el){applyOne(el,true,slide);});});",
    "sweep(slide);finishAnimations(slide);",
    "}finally{editorRevealing=false;",
    "if(editorObserver&&document.body)try{editorObserver.observe(document.body,",
    "{subtree:true,attributes:true,attributeFilter:['class','style','hidden']});}catch(e){}}}",
    "function revealAllEditorSoon(){if(!EDITOR)return;",
    "revealAllEditor(slides[cur]);",
    "[80,350,900,2000].forEach(function(ms){setTimeout(function(){",
    "revealAllEditor(slides[cur]);},ms);});}",
    "/* The deck's own script can re-hide steps after the bridge",
    "   revealed them (DOMContentLoaded init, IntersectionObserver,",
    "   its step state machine), which left the editor slide blank",
    "   seconds after load. Enforcement is therefore continuous in",
    "   the editor: a mutation observer re-reveals immediately and",
    "   a slow interval catches anything it missed. Editor DOM",
    "   only; saved HTML and the presenter are untouched. */",
    "function watchEditor(){if(!EDITOR)return;",
    "if(typeof MutationObserver!=='undefined'&&document.body){",
    "var pending=false;",
    "editorObserver=new MutationObserver(function(){",
    "if(pending||editorRevealing)return;pending=true;",
    "setTimeout(function(){pending=false;revealAllEditor(slides[cur]);},60);});",
    "try{editorObserver.observe(document.body,",
    "{subtree:true,attributes:true,attributeFilter:['class','style','hidden']});}catch(e){}}",
    "setInterval(function(){revealAllEditor(slides[cur]);",
    "forceSlideGeometry();},1000);}",
    "var lastState='';",
    "function announce(){",
    "var st={type:'ps-state',index:cur,step:revealed,steps:total(),",
    "remaining:Math.max(0,total()-revealed)};",
    "var sig=st.index+'/'+st.step+'/'+st.steps;",
    "if(sig===lastState)return;lastState=sig;",
    "try{parent.postMessage(st,'*');",
    "parent.postMessage({type:'ps-slide',index:cur},'*');}catch(e){}}",
    "/* One geometry in every view: thumbnail, editor stage and",
    "   presenter must show the identical slide. Only the",
    "   thumbnail used to be held to that: it had to fill its",
    "   frame exactly and was re-checked every second, while the",
    "   stage only had to be visible somewhere on screen and the",
    "   presenter was never checked at all. So the small preview",
    "   looked right, the big stage showed the slide shrunk or",
    "   offset by the deck's own fit script, and the presenter",
    "   cropped it at the edge. Now every view verifies the",
    "   chosen slide fills the 1280x720 viewport EXACTLY (not",
    "   merely covers it: an oversized slide cropped on the",
    "   right passed the old at-least check), and only then is",
    "   the deck's own placement trusted. A slide that already",
    "   fills exactly is never touched, so transitions and",
    "   scene animation keep working. */",
    "function slideFillsScreen(slide){if(!slideOnScreen(slide))return false;",
    "if(!slide.getBoundingClientRect)return true;",
    "try{var r=slide.getBoundingClientRect();",
    "var vw=window.innerWidth||1280,vh=window.innerHeight||720;",
    "return r.left>=-vw*0.025&&r.left<=vw*0.025&&",
    "r.top>=-vh*0.025&&r.top<=vh*0.025&&",
    "r.right>=vw*0.975&&r.right<=vw*1.025&&",
    "r.bottom>=vh*0.975&&r.bottom<=vh*1.025;}catch(e){return true;}}",
    "function slideOnScreen(slide){if(!slide)return false;",
    "var cs=csOf(slide);if(cs.display==='none'||cs.visibility==='hidden'||",
    "cs.visibility==='collapse'||+cs.opacity<=0.05)return false;",
    "if(slide.getBoundingClientRect){try{var r=slide.getBoundingClientRect();",
    "var vw=window.innerWidth||1280,vh=window.innerHeight||720;",
    "if(!(r.width>40&&r.height>40&&r.right>20&&r.bottom>20&&",
    "r.left<vw-20&&r.top<vh-20))return false;}catch(e){}}return true;}",
    "/* immediate=true right after a jump: a correctly sized",
    "   slide that is merely offset may still be mid-transition,",
    "   so it gets a grace period; a wrongly sized, cropped or",
    "   off-screen slide is wrong at once and is pinned now.",
    "   The delayed/interval checks pin whatever still does not",
    "   fill exactly once the transition has had time to land. */",
    "function forceSlideGeometry(immediate){var target=slides[cur];",
    "if(!target)return;",
    "if(slideFillsScreen(target))return;",
    "if(immediate&&target.getBoundingClientRect){try{",
    "var r=target.getBoundingClientRect();",
    "var vw=window.innerWidth||1280,vh=window.innerHeight||720;",
    "if(slideOnScreen(target)&&Math.abs(r.width-vw)<=vw*0.025&&",
    "Math.abs(r.height-vh)<=vh*0.025)return;}catch(e){}}",
    "slides.forEach(function(sl,j){if(sl.classList){",
    "['active','current','visible','on'].forEach(function(c){",
    "if(j===cur)sl.classList.add(c);else sl.classList.remove(c);});}});",
    "slides.forEach(function(sl,j){if(j!==cur)sl.style.display='none';});",
    "if(document.body){document.body.style.transform='none';",
    "document.body.style.margin='0';}",
    "if(document.documentElement)",
    "document.documentElement.style.transform='none';",
    "var anc=target.parentElement;",
    "while(anc&&anc!==document.body){anc.style.opacity='1';",
    "anc.style.visibility='visible';anc.style.transform='none';",
    "anc.style.filter='none';anc.style.clipPath='none';",
    "restoreDisplay(anc);",
    "anc=anc.parentElement;}",
    "restoreDisplay(target);target.style.visibility='visible';",
    "target.style.opacity='1';target.style.position='fixed';",
    "target.style.left='0';target.style.top='0';target.style.right='auto';",
    "target.style.bottom='auto';target.style.width='1280px';",
    "target.style.height='720px';target.style.margin='0';",
    "target.style.boxSizing='border-box';",
    "target.style.transform='none';target.style.clipPath='none';",
    "target.style.filter='none';target.style.zIndex='2147483646';",
    "if(EDITOR)revealAllEditor(target);",
    "else if(PRES){try{setRevealed(revealed);}catch(e){}}}",
    "function forceEditorSlide(){forceSlideGeometry(true);}",
    "function gotoSlide(i,mode){userNav();",
    "cancelPendingClicks();/* a direct jump resyncs; no late click */",
    "cur=Math.max(0,Math.min(slides.length-1,i));",
    "try{if(typeof window.__PS_GOTO__==='function'){window.__PS_GOTO__(cur);}",
    "else{slides.forEach(function(s,j){",
    "if(s.classList){['active','current','visible','on'].forEach(function(c){",
    "if(j===cur)s.classList.add(c);else s.classList.remove(c);});}",
    "if(j===cur)restoreDisplay(s);else s.style.display='none';});}}",
    "catch(e){slides.forEach(function(s,j){",
    "if(j===cur)restoreDisplay(s);else s.style.display='none';});}",
    "if(PRES)setRevealed(mode==='end'?total():initial());",
    "if(EDITOR)revealAllEditorSoon();",
    "forceSlideGeometry(true);",
    "setTimeout(function(){forceSlideGeometry(true);},90);",
    "setTimeout(function(){forceSlideGeometry(true);},450);",
    "setTimeout(forceSlideGeometry,950);",
    "announce();setTimeout(announce,60);}",
    "/* Deck click animations (the car driving forward on the",
    "   closing slide) hang off the deck's own click handler, so a",
    "   physical click animated and an arrow key only revealed.",
    "   Every non-click navigation therefore fires one synthetic",
    "   click for the same step, which the deck's handler receives",
    "   exactly like a physical one. A physical click is not",
    "   re-fired: the deck already saw the original event, and a",
    "   second one would double the animation/step. The bridge's",
    "   own click capture ignores the synthetic event, so it can",
    "   never advance twice. The click lands in the deck's own",
    "   direction zone: RTL forward on the left, back on the",
    "   right edge; LTR mirrored. Encoding the opposite zone",
    "   told an RTL deck to go forward on every backward press,", 
    "   masked mid-deck by the goto correction and unmasked at",
    "   the first slide, where there is nothing to correct to.",
    "   Timing: when the press reveals (or hides) a step, the",
    "   synthetic click waits for that reveal transition to play",
    "   first, then the deck animation runs, restoring the",
    "   original sequence (reveal, then the car moves) that the",
    "   deck's own transition delays gave a physical click.",
    "   Firing both in the same frame merged the transitions.",
    "   Pending clicks keep their order and target slide; a slide",
    "   change flushes them first so none lands late on the new",
    "   slide, and a direct goto cancels them. */",
    "var firingClick=false,pendingClicks=[];",
    "function timeMs(v){var n=parseFloat(v);if(isNaN(n))return 0;",
    "return /ms\\s*$/.test(String(v).trim())?n:n*1000;}",
    "function revealDelayMs(group){",
    "var best=0,seen=0;",
    "(group||[]).forEach(function(el){",
    "var nodes=[el].concat(el.querySelectorAll?",
    "[].slice.call(el.querySelectorAll('*')):[]);",
    "nodes.forEach(function(n){if(seen++>80)return;",
    "var cs=csOf(n);",
    "var durs=String(cs.transitionDuration||'').split(',');",
    "var delays=String(cs.transitionDelay||'').split(',');",
    "durs.forEach(function(d,i){",
    "var t=timeMs(d)+timeMs(delays[i%delays.length]);",
    "if(t>best)best=t;});});});",
    "if(!best)return 450;/* no readable transition: short beat */",
    "return Math.max(280,Math.min(900,Math.round(best)));}",
    "/* No auto-advance without input: the deck's click handler",
    "   may read the synthetic animation click as navigation and",
    "   jump a slide on its own, a beat after the label rose.",
    "   The bridge owns position: if the visible slide moved",
    "   somewhere the bridge did not send it, restore it, now",
    "   and again shortly after for handlers that navigate on",
    "   a timer. A newer user press cancels the delayed check. */",
    "function restoreDeckSlide(before){",
    "var now=visibleIndex();",
    "if(now===cur||now===before)return false;",
    "if(typeof window.__PS_GOTO__==='function'){",
    "try{window.__PS_GOTO__(cur);}catch(e){}}",
    "else slides.forEach(function(sl,j){",
    "if(j===cur)restoreDisplay(sl);else sl.style.display='none';});",
    "if(PRES)setRevealed(revealed);",
    "lastState='';announce();return true;}",
    "function dispatchDeckClick(dir,target){",
    "if(firingClick||!target)return;",
    "if(!target.dispatchEvent)return;",
    "var beforeVisible=visibleIndex(),genAtClick=navGen;",
    "var frac=RTL?(dir>0?0.25:0.9):(dir>0?0.75:0.1);",
    "var x=Math.round((window.innerWidth||1280)*frac);",
    "var y=Math.round((window.innerHeight||720)*0.5);",
    "var ev=null;",
    "try{ev=new MouseEvent('click',{bubbles:true,cancelable:true,",
    "clientX:x,clientY:y,button:0,view:window});}catch(e){}",
    "if(!ev&&document.createEvent){",
    "ev=document.createEvent('MouseEvents');",
    "ev.initMouseEvent('click',true,true,window,1,x,y,x,y,",
    "false,false,false,false,0,null);}",
    "if(!ev)return;",
    "try{ev.__psSynthetic=true;}catch(e){}",
    "firingClick=true;",
    "try{target.dispatchEvent(ev);}catch(e){}",
    "firingClick=false;",
    "/* The deck handler may animate, never navigate: re-assert",
    "   the bridge reveal state it might have flipped. */",
    "if(PRES&&slides[cur]===target){try{setRevealed(revealed);}catch(e){}}",
    "if(PRES){restoreDeckSlide(beforeVisible);",
    "[150,700].forEach(function(ms){setTimeout(function(){",
    "if(genAtClick===navGen)restoreDeckSlide(beforeVisible);},ms);});}}",
    "function fireDeckClick(dir,delayMs){",
    "if(!slides[cur])return;",
    "var target=slides[cur];",
    "if(delayMs>0){var rec={dir:dir,target:target,timer:null};",
    "pendingClicks.push(rec);/* register before scheduling */",
    "rec.timer=setTimeout(function(){",
    "pendingClicks=pendingClicks.filter(function(p){return p!==rec;});",
    "dispatchDeckClick(rec.dir,rec.target);},delayMs);",
    "return;}",
    "dispatchDeckClick(dir,target);}",
    "function flushPendingClicks(){",
    "var q=pendingClicks;pendingClicks=[];",
    "q.forEach(function(p){clearTimeout(p.timer);",
    "dispatchDeckClick(p.dir,p.target);});}",
    "function cancelPendingClicks(){",
    "pendingClicks.forEach(function(p){clearTimeout(p.timer);});",
    "pendingClicks=[];}",
    "function next(fromClick){userNav();",
    "if(revealed<total()){var group=groups(slides[cur])[revealed];",
    "setRevealed(revealed+1);",
    "if(!fromClick)fireDeckClick(1,revealDelayMs(group));",
    "announce();return;}",
    "flushPendingClicks();",
    "if(cur<slides.length-1){if(!fromClick)fireDeckClick(1);",
    "gotoSlide(cur+1);return;}",
    "/* Absolute end: stay, no wrap to the first slide. The",
    "   closing animation click still fires, but if the deck's",
    "   handler wraps or jumps elsewhere, restore this slide. */",
    "if(!fromClick){var beforeEnd=visibleIndex();fireDeckClick(1);",
    "var afterEnd=visibleIndex();",
    "if(afterEnd!==beforeEnd&&afterEnd!==cur)gotoSlide(cur,'end');}",
    "announce();}",
    "function prev(fromClick){userNav();",
    "if(revealed>initial()){var group=groups(slides[cur])[revealed-1];",
    "setRevealed(revealed-1);",
    "if(!fromClick)fireDeckClick(-1,revealDelayMs(group));",
    "announce();return;}",
    "/* Absolute start: complete no-op, no wrap to the last",
    "   slide and NO synthetic click. The deck reads any click",
    "   as forward and no goto follows to correct it, so each",
    "   ArrowRight here used to advance the deck while the",
    "   bridge stayed on slide 0. Pending animation clicks are",
    "   cancelled for the same reason. */",
    "if(cur<=0){cancelPendingClicks();announce();return;}",
    "flushPendingClicks();",
    "if(!fromClick)fireDeckClick(-1);",
    "gotoSlide(cur-1,'end');}",
    "window.addEventListener('message',function(e){var d=e.data||{};",
    "if(d.type==='ps-goto')gotoSlide(d.index||0,d.step==='end'?'end':null);",
    "else if(d.type==='ps-next')next();",
    "else if(d.type==='ps-prev')prev();",
    "else if(d.type==='ps-state-request'){lastState='';announce();}});",
    "/* Every navigation route goes through next()/prev(), so no",
    "   input can skip reveal steps: click, space, arrows, Enter,",
    "   PageUp/PageDown, mouse wheel and touch swipe. Capture phase",
    "   + stopPropagation keeps the deck's own handlers (which jump",
    "   straight to the next slide) from ever seeing the event. */",
    "document.addEventListener('keydown',function(e){",
    "if(e.key==='Escape'){try{parent.postMessage({type:'ps-escape'},'*');}catch(_){}}",
    "if(e.key&&e.key.toLowerCase()==='n'){try{parent.postMessage({type:'ps-notes'},'*');}catch(_){}}",
    "var fwd=e.key==='ArrowLeft'||e.key==='ArrowDown'||e.key===' '||",
    "e.key==='Spacebar'||e.key==='Enter'||e.key==='PageDown';",
    "var back=e.key==='ArrowRight'||e.key==='ArrowUp'||e.key==='PageUp';",
    "if(PRES&&(fwd||back)){e.preventDefault();e.stopPropagation();",
    "if(fwd)next();else prev();return;}",
    "if(PRES&&(e.key==='Home'||e.key==='End')){e.preventDefault();",
    "e.stopPropagation();gotoSlide(e.key==='Home'?0:slides.length-1,",
    "e.key==='End'?'end':null);return;}",
    "/* Editor: arrows belong to the selected element / text caret,",
    "   never to slide navigation. The drag and text-edit bridges",
    "   raise these flags; without them this bridge changed slide",
    "   (RTL mapping) at the same time as the element nudged, so",
    "   movement looked unrelated to the key pressed. */",
    "var editingKeys=window.__PS_EDIT_SELECTED__||window.__PS_TEXT_EDITING__;",
    "if(!PRES&&(fwd||back)&&!editingKeys)startLocked=false;",
    "if(!PRES&&!editingKeys&&typeof window.__PS_GOTO__!=='function'){",
    "if(fwd)gotoSlide(visibleIndex()+1);",
    "if(back)gotoSlide(visibleIndex()-1);}},true);",
    "document.addEventListener('keyup',function(e){",
    "if(PRES&&(e.key===' '||e.key==='Spacebar'||e.key==='Enter')){",
    "e.preventDefault();e.stopPropagation();}},true);",
    "var wheelAt=0,wheelAcc=0;",
    "document.addEventListener('wheel',function(e){",
    "if(!PRES)return;",
    "e.preventDefault();e.stopPropagation();",
    "var now=Date.now();",
    "if(now-wheelAt<420)return;",
    "wheelAcc+=e.deltaY||0;",
    "if(Math.abs(wheelAcc)<24)return;",
    "wheelAt=now;var dir=wheelAcc>0?1:-1;wheelAcc=0;",
    "if(dir>0)next();else prev();},{capture:true,passive:false});",
    "var touchY=null,touchX=null;",
    "document.addEventListener('touchstart',function(e){",
    "if(!PRES||!e.touches||!e.touches[0])return;",
    "touchY=e.touches[0].clientY;touchX=e.touches[0].clientX;},",
    "{capture:true,passive:true});",
    "document.addEventListener('touchend',function(e){",
    "if(!PRES||touchY==null||!e.changedTouches||!e.changedTouches[0])return;",
    "var dy=touchY-e.changedTouches[0].clientY;",
    "var dx=touchX-e.changedTouches[0].clientX;",
    "touchY=null;touchX=null;",
    "if(Math.max(Math.abs(dy),Math.abs(dx))<48)return;",
    "e.preventDefault();e.stopPropagation();",
    "/* swipe up or left (RTL forward) advances one step */",
    "if(Math.abs(dy)>=Math.abs(dx)){if(dy>0)next();else prev();}",
    "else{if(dx>0)next();else prev();}},{capture:true,passive:false});",
    "if(PRES)document.addEventListener('click',function(e){",
    "if(e.__psSynthetic)return;/* deck handler's turn, not ours */",
    "e.preventDefault();e.stopPropagation();",
    "flushPendingClicks();/* keep one deck click per input, in order */",
    "/* Back zone is a narrow edge strip only (12%): a wide zone",
    "   swallowed ordinary forward clicks on the right side of",
    "   an RTL slide, so the first click went back or nowhere",
    "   and a second click was needed to advance. */",
    "var backZone=RTL?e.clientX>window.innerWidth*0.88",
    ":e.clientX<window.innerWidth*0.12;",
    "var beforeClick=visibleIndex();",
    "if(backZone)prev(true);else next(true);",
    "restoreDeckSlide(beforeClick);},true);",
    "cur=(typeof window.__PS_START__==='number')",
    "?Math.max(0,Math.min(slides.length-1,window.__PS_START__)):visibleIndex();",
    "startLocked=typeof window.__PS_START__==='number';",
    "if(PRES){",
    "/* Deterministic snapshot: freeze every slide's step groups",
    "   and original styles NOW, synchronously at load, before",
    "   the deck's timers, IntersectionObservers or CSS",
    "   animations can reveal content. Computing groups lazily",
    "   on arrival at each slide made the same deck reveal in",
    "   a different order on every run, depending on load",
    "   timing and on what the deck had already animated. */",
    "slides.forEach(function(sl){groups(sl).forEach(function(g){",
    "g.forEach(function(el){origOf(el);});});});",
    "if(cur>0||typeof window.__PS_START__==='number')gotoSlide(cur);",
    "var startStep=(typeof window.__PS_START_STEP__==='number')",
    "?window.__PS_START_STEP__:initial();",
    "setRevealed(startStep);announce();lastNavAt=Date.now();",
    "/* Autoplay guard: if the deck moves slides by itself (its",
    "   own timer/observer) while no input arrived, put it back.",
    "   Armed only after visible detection agreed with the",
    "   bridge position, so stacked-slide decks whose visible",
    "   index never matches are left alone; a grace period",
    "   after each press lets slide transitions finish. */",
    "var guardArmed=false,guardWrong=-1,guardSeen=0;",
    "setInterval(function(){",
    "if(Date.now()-lastNavAt<1000){guardWrong=-1;guardSeen=0;return;}",
    "forceSlideGeometry();",
    "var nowV=visibleIndex();",
    "if(nowV===cur){guardArmed=true;guardWrong=-1;guardSeen=0;return;}",
    "if(!guardArmed)return;",
    "if(guardWrong!==nowV){guardWrong=nowV;guardSeen=1;return;}",
    "if(++guardSeen>=2){guardArmed=false;guardWrong=-1;guardSeen=0;",
    "restoreDeckSlide(cur);}},400);",
    "}else{",
    "/* Editor reload (undo/redo, AI edit) must land on the exact",
    "   slide the editor was on. The deck's own script/timers can",
    "   jump elsewhere after load, so the start slide is enforced",
    "   for the first two seconds unless the user navigates by",
    "   keyboard; a parent ps-goto updates cur and is enforced",
    "   the same way. */",
    "if(EDITOR){gotoSlide(cur);slides.forEach(revealAllEditor);",
    "revealAllEditorSoon();watchEditor();forceEditorSlide();}",
    "var startLockUntil=Date.now()+2000;",
    "setInterval(function(){var i=visibleIndex();",
    "if(startLocked&&Date.now()<startLockUntil){if(i!==cur)gotoSlide(cur);return;}",
    "startLocked=false;",
    "if(i!==cur){cur=i;revealed=0;lastState='';announce();}},400);",
    "if(typeof window.__PS_START__==='number')",
    "[30,150,700,1500].forEach(function(ms){setTimeout(function(){",
    "if(startLocked)gotoSlide(cur);},ms);});",
    "announce();}",
    "})();"
  ];
  var BRIDGE = "<script " + BRIDGE_MARKER + ">" +
    BRIDGE_LINES.join("\n") + "<\/script>";
  /* The deck's own background colour, for the iframe element
     and the document body behind crossfading slides. Without
     it both default to white, so every slide transition in
     the editor/presenter flashed white over a dark deck. */
  PS.scratchDeckBackground = function (html) {
    var css = cssRulesOf(String(html || ""));
    function colourOfValue(v) {
      v = String(v || "").trim();
      var varM = v.match(/var\(\s*(--[\w-]+)/);
      if (varM) v = css.vars[varM[1]] || "";
      var hex = v.match(/#[0-9a-f]{3,8}\b/i);
      if (hex) return hex[0];
      var rgb = v.match(/rgba?\([^)]*\)/i);
      if (rgb) return rgb[0];
      var named = v.match(/\b(black|white|navy|ivory|snow|whitesmoke)\b/i);
      return named ? named[1] : "";
    }
    var sels = ["body", "html", ".slide", "section.slide",
      "section", ":root"];
    for (var i = 0; i < sels.length; i++) {
      for (var j = 0; j < css.rules.length; j++) {
        if (css.rules[j].selector !== sels[i]) continue;
        var c = colourOfValue(css.rules[j].decls.background ||
          css.rules[j].decls["background-color"]);
        if (c) return c;
      }
    }
    return colourOfValue(css.vars["--bg"] ||
      css.vars["--background"]) || "#14161f";
  };
  function resolveColourValue(css, v) {
    v = String(v || "").trim();
    if (!v || /transparent|none|inherit/i.test(v) &&
        !/#[0-9a-f]{3,8}\b|rgba?\(/i.test(v)) return "";
    var varM = v.match(/var\(\s*(--[\w-]+)(?:\s*,\s*([^)]*))?\)/);
    if (varM) v = css.vars[varM[1]] || varM[2] || "";
    var hex = v.match(/#[0-9a-f]{3,8}\b/i);
    if (hex) return hex[0];
    var rgb = v.match(/rgba?\([^)]*\)/i);
    if (rgb) return rgb[0];
    var named = v.toLowerCase().match(
      new RegExp("\\b(" + Object.keys(NAMED_COLORS).join("|") + ")\\b"));
    return named ? NAMED_COLORS[named[1]] : "";
  }
  function openingTagInfo(tag) {
    var m = String(tag || "").match(/^<([a-zA-Z][\w-]*)([^>]*)>/);
    if (!m) return null;
    var attrs = parseAttrs(m[2]);
    return { tag: m[1].toLowerCase(), id: attrs.id || "",
      classes: String(attrs.class || "").split(/\s+/).filter(Boolean),
      style: attrs.style || "", attrs: attrs };
  }
  function declsBackground(css, el) {
    if (!el) return "";
    var decls = effectiveDecls(el, css);
    if (backdropAlpha(decls) < 0.45) return "";
    return resolveColourValue(css,
      decls["background-color"] || decls.background);
  }
  /* Exact background colour of one slide: its inline style, then
     CSS rules matching its classes, then the deck background. */
  PS.scratchSlideBackground = function (html, slideIndex) {
    var src = String(html || "");
    var spans = slideSpansOf(src);
    var span = spans[slideIndex || 0];
    if (span) {
      var open = src.slice(span.start, src.indexOf(">", span.start) + 1);
      var colour = declsBackground(cssRulesOf(src), openingTagInfo(open));
      if (colour) return colour;
    }
    return PS.scratchDeckBackground(src);
  };
  /* Did the replaced element itself carry a background? User rule:
     if it had one, the new illustration keeps a matching
     background; if it had none (a bare SVG/div on the slide), the
     new illustration has none either, no pasted rectangle. */
  PS.scratchElementBackground = function (html, fragment) {
    var src = String(html || ""), frag = String(fragment || "");
    var el = openingTagInfo(frag);
    if (!el) return { hasBackground: false, color: "", mode: "none" };
    var colour = declsBackground(cssRulesOf(src), el);
    if (colour)
      return { hasBackground: true, color: colour, mode: "match" };
    if (el.tag === "svg") {
      /* a full-canvas rect/circle painted first is its background */
      var rect = frag.match(/<(rect|circle)\b[^>]*>/i);
      if (rect && (/width\s*=\s*["']100%/.test(rect[0]) ||
          /class\s*=\s*["'][^"']*\b(bg|background|backdrop)\b/i.test(rect[0]))) {
        var fill = rect[0].match(/fill\s*=\s*["']([^"']+)["']/i) ||
          rect[0].match(/fill\s*:\s*([^;"]+)/i);
        var c = fill && resolveColourValue(cssRulesOf(src), fill[1]);
        if (c) return { hasBackground: true, color: c, mode: "match" };
      }
      return { hasBackground: false, color: "", mode: "none" };
    }
    if (el.tag === "img" || el.tag === "canvas" || el.tag === "video" ||
        el.tag === "picture")
      return { hasBackground: true, color: "", mode: "match" };
    return { hasBackground: false, color: "", mode: "none" };
  };
  function guardCss(html) {
    return "<style data-ps-guard>html,body{background:" +
      PS.scratchDeckBackground(html) + "}" +
      ".slide{overflow:hidden}" +
      ".slide img{max-width:100%}.slide aside.notes{display:none}" +
      "[class*='label']{font-size:max(16px,1em)}</style>";
  }

  /* Idempotent mediation layer: readability guard + presenter
     bridge. This is not a template, it only guarantees the deck
     can be navigated and announced inside the studio. */
  var finalizeCacheIn = null, finalizeCacheOut = null;
  PS.finalizeScratchHtml = function (html) {
    /* Undo reloads the stage plus every thumbnail from the same
       HTML; finalizing (regex passes over MBs of embedded
       illustrations) once per iframe starved the stage load.
       Cache the last input/output pair by identity. */
    if (html === finalizeCacheIn && finalizeCacheOut != null)
      return finalizeCacheOut;
    var out = String(html || "");
    /* The presented slide stays clean even for older decks: any
       source citation, reliability label or unanchored badge that
       sits on the visible slide moves into the speaker notes. */
    if (PS.cleanVisibleSourceCitations)
      out = PS.cleanVisibleSourceCitations(out).html;
    /* Always swap in the current guard too: older decks carry a
       guard without the deck background, which is exactly the
       white flash on slide transitions. */
    out = out.replace(
      /<style[^>]*data-ps-guard[^>]*>[\s\S]*?<\/style\s*>/gi, "");
    out = out.replace(
      /<style[^>]*data-ps-editor-final[^>]*>[\s\S]*?<\/style\s*>/gi, "");
    out = /<\/head\s*>/i.test(out)
      ? out.replace(/<\/head\s*>/i, guardCss(out) + "</head>")
      : guardCss(out) + out;
    /* Always swap in the current bridge: decks saved by an older
       studio carry an older bridge that cannot reveal steps, and
       they must gain staged reveal without being rebuilt. */
    out = out.replace(
      /<script[^>]*data-ps-bridge[^>]*>[\s\S]*?<\/script\s*>/gi, "");
    out = /<\/body\s*>/i.test(out)
      ? out.replace(/<\/body\s*>/i, BRIDGE + "</body>")
      : out + BRIDGE;
    finalizeCacheIn = html; finalizeCacheOut = out;
    return out;
  };


  /* Insert an element snippet into one slide of a from-scratch
     deck, before its speaker notes. Everything else stays
     byte-for-byte identical. */
  PS.insertIntoScratchSlide = function (html, slideIndex, snippet) {
    var source = String(html || "");
    var spans = slideSpansOf(source);
    var span = spans[Math.max(0, Math.min(spans.length - 1, slideIndex || 0))];
    if (!span) return source;
    var body = source.slice(span.start, span.end);
    var notesAt = body.search(/<aside\b[^>]*class\s*=\s*["'][^"']*notes/i);
    var closeAt = body.toLowerCase().lastIndexOf("</section>");
    var at = notesAt >= 0 ? notesAt : (closeAt >= 0 ? closeAt : body.length);
    return source.slice(0, span.start + at) + "\n" + snippet + "\n" +
      source.slice(span.start + at);
  };

  /* ---------- add / duplicate / delete a slide ----------
     A from-scratch deck is code, but adding a slide is not a
     template operation: the new <section class="slide"> goes
     into the deck HTML itself, after the current slide and
     before the deck scripts, so the deck's own navigation,
     the bridge, thumbnails and export all see it like any
     other slide. Duplicate copies the exact section; delete
     removes exactly it. Everything else stays byte-for-byte. */
  /* End of the slide section starting at `start`, counting only
     real section tags: a "</section>" inside a deck script
     string, a comment or a template is not markup, and counting
     it ended the slide early (or a "<section" in a script
     deepened it past the next slide), so the new slide landed
     nested inside another slide or at the end of the deck and
     every position after it was off by one. Same scanner rules
     as topLevelSlideStarts. */
  function exactSlideEnd(src, start) {
    var depth = 0, i = start;
    while (i < src.length) {
      var lt = src.indexOf("<", i);
      if (lt < 0) break;
      if (src.startsWith("<!--", lt)) {
        var commentEnd = src.indexOf("-->", lt + 4);
        i = commentEnd < 0 ? src.length : commentEnd + 3;
        continue;
      }
      var m = src.slice(lt).match(/^<(\/?)([a-zA-Z][\w-]*)/);
      if (!m) { i = lt + 1; continue; }
      var j = lt + m[0].length, quote = "";
      while (j < src.length) {
        var ch = src.charAt(j);
        if (quote) { if (ch === quote) quote = ""; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") break;
        j++;
      }
      if (j >= src.length) break;
      var tag = src.slice(lt, j + 1);
      var closing = m[1] === "/";
      var name = m[2].toLowerCase();
      i = j + 1;
      if (!closing && /^(script|style|textarea|title|template|noscript)$/
          .test(name) && !/\/>$/.test(tag)) {
        var rawEnd = src.toLowerCase().indexOf("</" + name, i);
        if (rawEnd < 0) break;
        var rawClose = src.indexOf(">", rawEnd);
        i = rawClose < 0 ? src.length : rawClose + 1;
        continue;
      }
      if (name !== "section") continue;
      if (closing) {
        depth--;
        if (depth === 0) return j + 1;
      } else if (!/\/>$/.test(tag)) depth++;
    }
    return -1;
  }
  /* Printed folio numbers ("03 — 15") are static text inside
     each slide. Inserting a slide made every following folio
     lie about its position and the total, so the stage said
     slide 3 while the rail (correctly) highlighted 4. After an
     add/duplicate/delete, a folio that exactly described the
     slide's old position is rewritten to its new one, padding
     and separator preserved; any other number is content and
     is never touched. `origins[k]` is the old index of the
     slide now at k, or -1 for the newly added one. */
  function renumberFolios(html, origins, oldCount) {
    var src = String(html || "");
    var starts = PS.topLevelSlideStarts(src);
    if (starts.length !== origins.length) return src;
    var out = "", cursor = 0;
    starts.forEach(function (s, k) {
      var end = exactSlideEnd(src, s.at);
      if (end < 0) end = k + 1 < starts.length
        ? starts[k + 1].at : src.length;
      out += src.slice(cursor, s.at);
      var body = src.slice(s.at, end);
      var origin = origins[k];
      if (origin >= 0 && (origin !== k || oldCount !== origins.length)) {
        var re = new RegExp(">(\\s*)(0*" + (origin + 1) + ")" +
          "(\\s*(?:[—–\\-/]|מתוך)\\s*)0*" + oldCount + "(\\s*)<", "g");
        body = body.replace(re, function (m, pre, num, sep, post) {
          var pad = num.length > 1 && num.charAt(0) === "0"
            ? num.length : 0;
          var n = String(k + 1);
          while (n.length < pad) n = "0" + n;
          var t = String(origins.length);
          while (t.length < pad) t = "0" + t;
          return ">" + pre + n + sep + t + post + "<";
        });
      }
      out += body;
      cursor = end;
    });
    return out + src.slice(cursor);
  }
  function originsAfter(count, at, kind) {
    var origins = [];
    for (var i = 0; i < count; i++) origins.push(i);
    if (kind === "add") origins.splice(at + 1, 0, -1);
    else if (kind === "dup") origins.splice(at + 1, 0, at);
    else if (kind === "del") origins.splice(at, 1);
    return origins;
  }
  function scratchSlideSpan(html, index) {
    var src = String(html || "");
    var starts = PS.topLevelSlideStarts(src);
    var i = Math.max(0, Math.min(starts.length - 1,
      parseInt(index, 10) || 0));
    if (!starts.length) return null;
    var end = exactSlideEnd(src, starts[i].at);
    if (end < 0) return null;
    return { src: src, index: i, count: starts.length,
      start: starts[i].at, end: end };
  }
  PS.addScratchSlide = function (html, afterIndex) {
    var span = scratchSlideSpan(html, afterIndex);
    if (!span) return null;
    var bg = PS.scratchDeckBackground
      ? PS.scratchDeckBackground(span.src) : "#14161f";
    var lum = /^#[0-9a-f]{6}$/i.test(bg) ? hexLuminance(bg) : null;
    var ink = lum != null && lum > 0.45 ? "#16181f" : "#f4f1e8";
    /* data-slide is part of the deck contract: deck scripts
       that navigate by [data-slide] never saw a slide without
       it, so their counter and goto were off by one from the
       insertion point on, while the rail counted it. */
    var slide = '\n<section class="slide ps-added-slide" data-slide ' +
      'style="width:1280px;height:720px;box-sizing:border-box;' +
      'padding:72px 88px;background:' + bg + ';color:' + ink + ';' +
      'font-family:inherit;overflow:hidden">' +
      '<h1 style="font-size:54px;line-height:1.15;margin:0 0 28px">' +
      'כותרת חדשה</h1>' +
      '<p style="font-size:30px;line-height:1.6;margin:0">' +
      'טקסט השקופית</p>' +
      '<aside class="notes"></aside></section>\n';
    return renumberFolios(
      span.src.slice(0, span.end) + slide + span.src.slice(span.end),
      originsAfter(span.count, span.index, "add"), span.count);
  };
  PS.duplicateScratchSlide = function (html, index) {
    var span = scratchSlideSpan(html, index);
    if (!span) return null;
    var copy = span.src.slice(span.start, span.end);
    return renumberFolios(
      span.src.slice(0, span.end) + "\n" + copy +
        span.src.slice(span.end),
      originsAfter(span.count, span.index, "dup"), span.count);
  };
  PS.deleteScratchSlide = function (html, index) {
    var span = scratchSlideSpan(html, index);
    if (!span || span.count <= 1) return null;
    return renumberFolios(
      span.src.slice(0, span.start) + span.src.slice(span.end),
      originsAfter(span.count, span.index, "del"), span.count);
  };

  /* ---------- direct text editing in the editor ----------
     The deck iframe stays sandboxed (allow-scripts only), so the
     parent cannot touch its DOM and deck code cannot reach the
     studio (API keys live in localStorage). Instead a trusted
     bridge we inject makes text elements contentEditable on click
     and posts the edited text plus the element's address (slide
     index + child-index path + old text) to the parent, which
     applies it to the saved HTML. No sandbox relaxation. */
  var EDIT_STYLE = "<style data-ps-edit-style>" +
    ".ps-edit-hover{outline:2px dashed rgba(212,169,78,.9)!important;" +
    "outline-offset:3px;cursor:text!important}" +
    ".ps-editing{outline:2px solid #d4a94e!important;outline-offset:3px;" +
    "cursor:text!important}</style>";
  var EDIT_BRIDGE = "<script data-ps-edit-bridge>(function(){" +
    "var INLINE={B:1,STRONG:1,EM:1,I:1,SPAN:1,BR:1,SUP:1,SUB:1,SMALL:1,MARK:1,U:1,S:1,TSPAN:1};" +
    "var editing=null,hover=null;" +
    "function norm(t){return String(t||'').replace(/\\s+/g,' ').trim();}" +
    "/* A full-slide labels layer whose labels are spans looks" +
    "   like one inline text element. It is not: each positioned" +
    "   label is its own text, and editing the layer would" +
    "   rewrite every label at once. */" +
    "function hasPositionedChild(el){for(var i=0;i<el.children.length;i++){" +
    "var child=el.children[i],pos='';" +
    "try{pos=getComputedStyle(child).position||'';}catch(err){}" +
    "if(!pos&&child.style)pos=child.style.position||'';" +
    "if(pos==='absolute'||pos==='fixed')return true;}return false;}" +
    "function isCandidate(el){if(!el||el.nodeType!==1)return false;" +
    "var tag=el.tagName.toUpperCase();" +
    "if(/^(SCRIPT|STYLE|IMG|SVG|CANVAS|VIDEO|AUDIO|INPUT|TEXTAREA|SELECT|ASIDE|SECTION|BODY|HTML)$/.test(tag))return false;" +
    "if(el.closest&&el.closest('aside.notes'))return false;" +
    "if(!norm(el.textContent))return false;" +
    "if(hasPositionedChild(el))return false;" +
    "for(var i=0;i<el.children.length;i++)" +
    "if(!INLINE[el.children[i].tagName.toUpperCase()])return false;" +
    "return true;}" +
    "function findCandidate(t){var el=t;" +
    "while(el&&el!==document.body){if(isCandidate(el))return el;el=el.parentElement;}" +
    "return null;}" +
    "function pointInText(el,x,y){try{" +
    "if(!document.createRange||x==null||y==null)return true;" +
    "var range=document.createRange();range.selectNodeContents(el);" +
    "var rects=range.getClientRects();if(!rects||!rects.length)return true;" +
    "for(var i=0;i<rects.length;i++){var r=rects[i];" +
    "if(x>=r.left-4&&x<=r.right+4&&y>=r.top-4&&y<=r.bottom+4)return true;}" +
    "return false;}catch(err){return true;}}" +
    "/* A label under a big transparent illustration (the eye) is" +
    "   never the click target, so target-only lookup could not" +
    "   edit it. Scan the hit stack for text at this point. */" +
    "function candidateAt(e){var c=findCandidate(e.target);" +
    "if(c&&pointInText(c,e.clientX,e.clientY))return c;" +
    "var stack=[];try{if(document.elementsFromPoint&&e.clientX!=null)" +
    "stack=document.elementsFromPoint(e.clientX,e.clientY)||[];}" +
    "catch(err){}" +
    "for(var i=0;i<stack.length;i++){var cand=findCandidate(stack[i]);" +
    "if(cand&&cand!==c&&pointInText(cand,e.clientX,e.clientY))" +
    "return cand;}" +
    "/* Clicking the empty area of a slide-sized text layer is" +
    "   not clicking its text: never open the whole layer for" +
    "   editing. A normal text box still edits from its padding. */" +
    "if(c){var sec=c.closest?c.closest('section.slide,[data-slide]'):null;" +
    "if(sec){var r=c.getBoundingClientRect(),sr=sec.getBoundingClientRect();" +
    "if(r.width>=sr.width*0.9&&r.height>=sr.height*0.9&&" +
    "!pointInText(c,e.clientX,e.clientY))return null;}}" +
    "return c;}" +
    "function slides(){return [].slice.call(" +
    "document.querySelectorAll('section.slide,[data-slide]')).filter(function(s){var p=s.parentElement;while(p){if(p.matches&&p.matches('section.slide,[data-slide]'))return false;p=p.parentElement;}return true;});}" +
    "function address(el){var sec=el.closest('section.slide,[data-slide]');" +
    "if(!sec)return null;var path=[],n=el;" +
    "while(n!==sec){var p=n.parentElement;if(!p)return null;" +
    "path.unshift([].indexOf.call(p.children,n));n=p;}" +
    "var same=[].slice.call(sec.querySelectorAll(el.tagName)).filter(function(c){" +
    "return isCandidate(c)&&norm(c.textContent)===norm(el.textContent);});" +
    "return {slideIndex:slides().indexOf(sec),path:path," +
    "tag:el.tagName.toUpperCase(),occurrence:same.indexOf(el)};}" +
    "function clearHover(){if(hover){hover.classList.remove('ps-edit-hover');hover=null;}}" +
    "function finish(save){if(!editing)return;var ed=editing;editing=null;" +
    "try{window.__PS_TEXT_EDITING__=false;}catch(e){}" +
    "ed.el.removeAttribute('contenteditable');ed.el.classList.remove('ps-editing');" +
    "var text=(ed.el.innerText||ed.el.textContent||'').replace(/\\n{3,}/g,'\\n\\n').trim();" +
    "if(!save){ed.el.textContent=ed.oldText;return;}" +
    "if(norm(text)===norm(ed.oldText)){ed.el.textContent=ed.oldText;return;}" +
    "try{parent.postMessage({type:'ps-text-edit',slideIndex:ed.addr.slideIndex," +
    "path:ed.addr.path,tag:ed.addr.tag,occurrence:ed.addr.occurrence," +
    "oldText:ed.oldText,newText:text},'*');}catch(e){}}" +
    "function startEdit(el){if(editing&&editing.el===el)return;" +
    "finish(true);var addr=address(el);if(!addr)return;clearHover();" +
    "editing={el:el,oldText:norm(el.textContent),addr:addr};" +
    "try{parent.postMessage({type:'ps-selection',selected:true,kind:'text'," +
    "address:addr,descriptor:{tag:el.tagName,id:el.id||''," +
    "className:String(el.className||'').replace(/ps-editing|ps-revealed/g,'').trim()," +
    "alt:'',label:''," +
    "text:(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,80)}},'*');}catch(e){}" +
    "try{window.__PS_TEXT_EDITING__=true;}catch(e){}" +
    "try{el.contentEditable='plaintext-only';}catch(e){el.contentEditable='true';}" +
    "if(el.contentEditable!=='plaintext-only'&&el.contentEditable!=='true')" +
    "el.contentEditable='true';" +
    "el.classList.add('ps-editing');el.focus();}" +
    "window.addEventListener('mouseover',function(e){" +
    "if(editing)return;var c=findCandidate(e.target);" +
    "if(c!==hover){clearHover();hover=c;" +
    "if(hover)hover.classList.add('ps-edit-hover');}},true);" +
    "window.addEventListener('pointerdown',function(e){" +
    "if(editing&&editing.el.contains(e.target))return;" +
    "if(findCandidate(e.target))e.stopPropagation();},true);" +
    "window.addEventListener('click',function(e){" +
    "if(window.__PS_JUST_DRAGGED__&&Date.now()-window.__PS_JUST_DRAGGED__<400)" +
    "{e.preventDefault();e.stopPropagation();return;}" +
    "if(editing&&editing.el.contains(e.target)){e.stopPropagation();return;}" +
    "e.preventDefault();e.stopPropagation();" +
    "var c=candidateAt(e);if(c)startEdit(c);else finish(true);},true);" +
    "window.addEventListener('keydown',function(e){" +
    "if(!editing)return;" +
    "/* Ctrl+Z/Y while a text edit is open used to die here:" +
    "   native contenteditable undo swallowed it and the deck" +
    "   never reverted. Finish the edit first (its post pushes" +
    "   history in the parent), then forward the history key," +
    "   so one press undoes the edit at deck level. Physical" +
    "   key via e.code for Hebrew layouts. */" +
    "var hk=e.code==='KeyZ'?'z':e.code==='KeyY'?'y':" +
    "(/^[zy]$/i.test(e.key||'')?e.key.toLowerCase():'');" +
    "if((e.ctrlKey||e.metaKey)&&!e.altKey&&hk){" +
    "e.preventDefault();e.stopPropagation();finish(true);" +
    "try{parent.postMessage({type:'ps-history'," +
    "redo:hk==='y'||!!e.shiftKey},'*');}catch(err){}return;}" +
    "e.stopPropagation();" +
    "if(e.key==='Escape'){e.preventDefault();finish(false);}" +
    "else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(true);}},true);" +
    "window.addEventListener('paste',function(e){" +
    "if(!editing)return;e.preventDefault();" +
    "var t=(e.clipboardData||window.clipboardData).getData('text');" +
    "document.execCommand('insertText',false,t);},true);" +
    "window.addEventListener('focusout',function(e){" +
    "if(editing&&e.target===editing.el)setTimeout(function(){finish(true);},0);},true);" +
    "})();<\/script>";
  /* Drag/resize bridge for non-text elements (images, diagrams,
     blocks). Injected BEFORE the text-edit bridge so its capture
     pointerdown wins for draggable elements; text clicks fall
     through to text editing. Move uses CSS transform translate
     (layout flow untouched, design cannot break), resize sets
     explicit px width/height. On release it posts the element
     address + geometry; the parent merges it into the saved
     HTML inline style. Esc during drag reverts, no post.
     Dragging freezes the deck's own transitions/animations on
     the element chain (they made the element float and lag
     behind the cursor), tracks the pointer exactly once per
     frame, magnetizes gently to slide center/edges and to other
     elements with PowerPoint-style smart guides: a pull zone
     attracts the element as it nears a guide, exact alignment
     holds a little past the capture point so it is felt, then
     releases gradually with no jump and no trap (Alt disables
     the magnet), and the selected element nudges with arrow keys
     (5px, Shift+arrow 50px; a tap is one step, holding 320ms+ glides
     on rAF, transform-only, and saves once on
     release). Undo/redo reloads the stage iframe from the
     restored HTML on the same slide; an earlier in-place DOM
     patch proved unreliable on real decks and was removed. */
  /* Handles are 32px inside the 1280px-wide deck: on a phone the
     stage scales to ~0.28, so the old 14px handle was a 4px touch
     target. 32px is ~9px on a phone and ~18px on desktop. */
  var DRAG_STYLE = "<style data-ps-drag-style>" +
    ".ps-drag-hover{outline:2px dashed rgba(46,160,140,.95)!important;outline-offset:3px;cursor:move!important;touch-action:none!important}" +
    ".ps-drag-selected{outline:2px solid #2ea08c!important;outline-offset:3px;touch-action:none!important}" +
    ".ps-dragging{transition:none!important;animation:none!important;will-change:transform;cursor:move!important;user-select:none!important;-webkit-user-select:none!important;touch-action:none!important}" +
    ".ps-drag-handle{position:fixed;left:0;top:0;width:32px;height:32px;background:#fff;will-change:transform;" +
    "border:3px solid #2ea08c;border-radius:7px;z-index:2147483647;box-sizing:border-box;touch-action:none;pointer-events:auto!important}" +
    /* Generated decks routinely switch pointer-events off on
       labels, text layers and whole content wrappers so clicks
       fall through to their own navigation. In the editor that
       made everything except media (the one eye image) literally
       unclickable: elementsFromPoint never even listed the
       labels. Editor only: every element on the slide takes
       pointer events again, so every element can be selected.
       Never in presenter/export (this style is editor-only). */
    ".slide *,[data-slide] *{pointer-events:auto!important}" +
    ".ps-drag-guide{position:fixed;left:0;top:0;will-change:transform;background:#ff2e88;z-index:2147483646;pointer-events:none;box-shadow:0 0 0 1px rgba(255,255,255,.9),0 0 6px rgba(255,46,136,.8)}" +
    ".ps-drag-center-marker{width:26px;height:26px;border:3px solid #ff2e88;border-radius:50%;background:rgba(255,255,255,.25);box-sizing:border-box;box-shadow:0 0 0 2px rgba(255,255,255,.95),0 0 12px rgba(255,46,136,.95)}" +
    "</style>";
  var DRAG_BRIDGE = "<script data-ps-drag-bridge>(function(){" +
    "var selected=null,handles=[],drag=null,hoverEl=null,guides=[];" +
    "var nudgeEl=null,nudgeChain=[],nudgeFreeze=[],nudgeTimer=null,nudgeBase='',nudgeDx=0,nudgeDy=0;" +
    "var nudgeHeld={},nudgeShift=false,nudgeLoop=null,nudgeHoldStart=0,nudgeLastTick=0;" +
    "var nudgeLastSeen=0,nudgeRepeatSeen=false;" +
    "var nudgeRect=null,nudgeStartDx=0,nudgeStartDy=0,nudgeCache=null,nudgeSafetyAt=0;" +
    "var nudgeStack=[],nudgeMat=null;" +
    "var SNAP=12,SNAP_PULL=22,SNAP_HOLD=17,SNAP_RELEASE=30;" +
    "function slides(){return [].slice.call(document.querySelectorAll('section.slide,[data-slide]')).filter(function(s){var p=s.parentElement;while(p){if(p.matches&&p.matches('section.slide,[data-slide]'))return false;p=p.parentElement;}return true;});}" +
    "function address(el){var sec=el.closest('section.slide,[data-slide]');if(!sec)return null;" +
    "var path=[],n=el;while(n!==sec){var p=n.parentElement;if(!p)return null;" +
    "path.unshift([].indexOf.call(p.children,n));n=p;}" +
    "var same=[].slice.call(sec.querySelectorAll(el.tagName));" +
    "return {slideIndex:slides().indexOf(sec),path:path,tag:el.tagName.toUpperCase(),occurrence:same.indexOf(el)};}" +
    "function normText(t){return String(t||'').replace(/\\s+/g,' ').trim();}" +
    "function hasPositionedChild(el){for(var i=0;i<el.children.length;i++){" +
    "var child=el.children[i],pos='';" +
    "try{pos=getComputedStyle(child).position||'';}catch(err){}" +
    "if(!pos&&child.style)pos=child.style.position||'';" +
    "if(pos==='absolute'||pos==='fixed')return true;}return false;}" +
    "function isTextLeaf(el){if(!el||el.nodeType!==1)return false;" +
    "var t=el.tagName.toUpperCase();" +
    "if(/^(IMG|SVG|CANVAS|VIDEO|FIGURE|TABLE|SECTION|BODY|HTML|ASIDE)$/.test(t))return false;" +
    "if(!String(el.textContent||'').trim())return false;" +
    "/* A slide-sized labels layer of span labels is a container" +
    "   of separate elements, not one text leaf. Treating it as" +
    "   text selected the whole layer, frame over the full" +
    "   slide, and blocked the eye and every label beneath. */" +
    "if(hasPositionedChild(el))return false;" +
    "for(var i=0;i<el.children.length;i++){var c=el.children[i].tagName.toUpperCase();" +
    "if(!/^(B|STRONG|EM|I|SPAN|BR|SUP|SUB|SMALL|MARK|U|S)$/.test(c))return false;}return true;}" +
    "function rectArea(r){return Math.max(0,r.width)*Math.max(0,r.height);}" +
    "function rectHasPoint(r,x,y){return x>=r.left&&x<=r.right&&" +
    "y>=r.top&&y<=r.bottom;}" +
    "function classNameOf(el){return String(el.className&&" +
    "el.className.baseVal!==undefined?el.className.baseVal:(el.className||''));}" +
    "function elementName(el){var name='';try{name=normText(el.getAttribute&&" +
    "(el.getAttribute('data-name')||el.getAttribute('aria-label')||" +
    "el.getAttribute('alt')||el.getAttribute('title'))||'');}catch(err){}" +
    "if(name)return name;if(el.id)return String(el.id);" +
    "var tokens=classNameOf(el).split(/\\s+/).filter(function(c){return c&&" +
    "!/^(ps-|step$|reveal$|fragment$|active$|current$|visible$|on$)/.test(c);});" +
    "return tokens.length?tokens[0]:'';}" +
    "/* A named component: data-name/scene-* anywhere, and inside" +
    "   an SVG any class/id on a group (g.rays, g.retina). Such a" +
    "   group is one selectable layer, frame around itself only. */" +
    "function hasComponentName(el){try{if(el.getAttribute&&" +
    "(el.getAttribute('data-name')||el.getAttribute('aria-label')))" +
    "return true;}catch(err){}" +
    "if(/(^|\\s)scene-/.test(classNameOf(el)))return true;" +
    "var tag=el.tagName.toUpperCase();" +
    "return tag==='G'&&!!elementName(el);}" +
    "function isSvgShape(el){return /^(PATH|LINE|POLYLINE|POLYGON|CIRCLE|" +
    "ELLIPSE|RECT|USE|IMAGE)$/.test(el.tagName.toUpperCase());}" +
    "/* A data chart is ONE element in selection, never one bar." +
    "   Clicking a bar, a value label or an axis tick selects the" +
    "   whole chart (frame around it, drag/resize/AI-edit act on" +
    "   it as a unit); Alt+click still reaches the exact bar." +
    "   Recognised by chart class/data-chart, by an SVG with" +
    "   plotted rects and numeric labels, or structurally: an" +
    "   ancestor holding at least three bar-like parts with" +
    "   numeric labels, at chart size, not slide size. A long" +
    "   text (a title above the chart) is not hijacked. */" +
    "function chartClass(el){try{if(el.getAttribute&&" +
    "el.getAttribute('data-chart')!=null)return true;}catch(e){}" +
    "return /(^|\\s)(chart|graph|plot|bar-chart|line-chart|" +
    "column-chart|forest-plot|chart-wrap|chart-container|" +
    "graph-wrap|bars|columns)(\\s|$)/i.test(classNameOf(el));}" +
    "function barLike(el){return /(^|\\s)(bar|column|pillar|" +
    "bar-fill|col-fill)(\\s|$)/i.test(classNameOf(el))||" +
    "!!(el.getAttribute&&el.getAttribute('data-value')!=null);}" +
    "function numericLabels(el){var m=String(el.textContent||'')" +
    ".match(/-?\\d+(?:[.,]\\d+)?/g);return m?m.length:0;}" +
    "function isChartRoot(el,slide){if(!el||el===slide)return false;" +
    "var tag=el.tagName.toUpperCase();" +
    "if(/^(SECTION|BODY|HTML|ASIDE|SCRIPT|STYLE)$/.test(tag))return false;" +
    "var sr=slide?slide.getBoundingClientRect():null;" +
    "var r=el.getBoundingClientRect?el.getBoundingClientRect():null;" +
    "if(sr&&r&&r.width>=sr.width*0.97&&r.height>=sr.height*0.97)" +
    "return false;" +
    "if(chartClass(el))return true;" +
    "if(!el.querySelectorAll)return false;" +
    "var nodes=el.querySelectorAll('*'),bars=0,rects=0;" +
    "for(var i=0;i<nodes.length;i++){var n=nodes[i];" +
    "if(barLike(n))bars++;" +
    "if(n.tagName.toUpperCase()==='RECT')rects++;}" +
    "if(tag==='SVG')return rects>=3&&numericLabels(el)>=2;" +
    "if(bars<3||numericLabels(el)<2)return false;" +
    "if(sr&&r&&rectArea(r)>rectArea(sr)*0.92)return false;" +
    "/* bars, not cards: most bar-like parts carry no prose */" +
    "var prose=0;for(var j=0;j<nodes.length;j++)" +
    "if(barLike(nodes[j])&&normText(nodes[j].textContent).length>24)prose++;" +
    "return prose<=bars/3;}" +
    "function chartRootFor(t,slide){if(!t||!slide)return null;" +
    "var txt=normText(t.textContent);" +
    "if(isTextLeaf(t)&&txt.length>40&&!/^-?[\\d.,%\\s]+$/.test(txt))" +
    "return null;" +
    "var named=null,structural=null,n=t;" +
    "while(n&&n!==slide){" +
    "if(chartClass(n)&&isChartRoot(n,slide))named=n;" +
    "else if(!structural&&isChartRoot(n,slide))structural=n;" +
    "n=n.parentElement;}" +
    "if(named)return named;" +
    "if(!structural)return null;" +
    "/* include an axis/labels wrapper one level up when it adds" +
    "   only short label text, so the frame covers the chart */" +
    "var up=structural.parentElement;" +
    "if(up&&up!==slide&&isChartRoot(up,slide)&&" +
    "normText(up.textContent).length<=" +
    "normText(structural.textContent).length+48)return up;" +
    "return structural;}" +
    "/* Exact element at the point inside a large container: the" +
    "   smallest text/media/SVG-part/block descendant under the" +
    "   cursor, never the container itself. A named SVG group" +
    "   (the light rays) whose own box contains the point wins" +
    "   over a huge shape elsewhere in the same scene (the" +
    "   retina arc), whose bounding box merely covers the point" +
    "   although nothing of it is painted there. */" +
    "function descendantAt(el,x,y){if(x==null||y==null||!el.querySelectorAll)" +
    "return null;if(isChartRoot(el,slideOf(el)))return el;" +
    "var er=el.getBoundingClientRect(),ea=rectArea(er);" +
    "if(!(ea>0))return null;var best=null,bestScore=null;" +
    "var bestNamed=null,bestNamedArea=null;" +
    "var slide=slideOf(el),sr=slide?slide.getBoundingClientRect():er;" +
    "var slideArea=Math.max(1,rectArea(sr));" +
    "var nodes=el.querySelectorAll('*');" +
    "for(var i=0;i<nodes.length;i++){var n=nodes[i];" +
    "if(n.closest&&n.closest('aside.notes'))continue;" +
    "var tag=n.tagName.toUpperCase();" +
    "if(/^(SCRIPT|STYLE|LINK|META|BR|WBR|ASIDE|DEFS|TITLE|DESC)$/.test(tag))continue;" +
    "var r=n.getBoundingClientRect(),a=rectArea(r);" +
    "if(a<4||!rectHasPoint(r,x,y))continue;" +
    "if(hasComponentName(n)&&a<=ea*0.98&&" +
    "!(r.width>=sr.width*0.95&&r.height>=sr.height*0.95)){" +
    "if(bestNamedArea==null||a<bestNamedArea){bestNamed=n;bestNamedArea=a;}" +
    "continue;}" +
    "var shape=isSvgShape(n)||tag==='TEXT';" +
    "if(shape){var owner=n.closest?n.closest('svg'):null;" +
    "/* Parts of a small diagram/icon select as the whole SVG;" +
    "   only a large scene SVG is picked apart into layers. */" +
    "if(owner&&rectArea(owner.getBoundingClientRect())<=slideArea*0.35)" +
    "continue;}" +
    "var exact=isTextLeaf(n)||shape||isChartRoot(n,slide)||" +
    "/^(IMG|SVG|CANVAS|VIDEO)$/.test(tag);" +
    "if(a>ea*(exact?0.98:0.65))continue;" +
    "if(!exact&&n.children.length)continue;" +
    "var score=a*(exact?0.5:1);" +
    "if(bestScore==null||score<bestScore){best=n;bestScore=score;}}" +
    "return bestNamed||best;}" +
    "/* Plain click on an SVG drawing part. A small SVG is one" +
    "   diagram and selects whole. A large scene SVG is layers:" +
    "   the exact part at the point selects, climbing only to a" +
    "   named/meaningful group around it (the rays as one layer)," +
    "   never to the whole slide-sized SVG, whose frame covered" +
    "   the slide and made the rays unselectable. Clicking the" +
    "   empty box of a slide-sized SVG selects the exact part" +
    "   under the point, or nothing, so the hit stack continues" +
    "   to whatever is beneath. */" +
    "function svgPartFor(t,slide,x,y){var svg=t.closest?t.closest('svg'):null;" +
    "if(!svg||slideOf(svg)!==slide)return null;" +
    "var sr=slide.getBoundingClientRect(),slideArea=Math.max(1,rectArea(sr));" +
    "var svgRect=svg.getBoundingClientRect(),svgArea=rectArea(svgRect);" +
    "if(t===svg){if(svgArea>=slideArea*0.6||" +
    "(svgRect.width>=sr.width*0.9&&svgRect.height>=sr.height*0.9))" +
    "return x!=null?descendantAt(svg,x,y):null;return svg;}" +
    "var tag=t.tagName.toUpperCase();" +
    "if(tag==='TEXT'||tag==='TSPAN')return t;" +
    "var part=t;" +
    "while(part.parentElement&&part.parentElement!==svg&&" +
    "part.parentElement.tagName.toUpperCase()==='G'){" +
    "var group=part.parentElement,gr=group.getBoundingClientRect();" +
    "var ga=rectArea(gr);" +
    "if(gr.width>=sr.width*0.95&&gr.height>=sr.height*0.95)break;" +
    "if(hasComponentName(group)||(svgArea>slideArea*0.35&&" +
    "ga<=slideArea*0.85&&!normText(group.textContent)))" +
    "part=group;else break;}" +
    "if(hasComponentName(part))return part;" +
    "if(svgArea<=slideArea*0.35)return svg;" +
    "return part;}" +
    "function slideOf(el){return el&&el.closest?" +
    "el.closest('section.slide,[data-slide]'):null;}" +
    "function isOverlay(el,slide){var r=el.getBoundingClientRect();" +
    "var sr=slide.getBoundingClientRect();" +
    "if(r.width<sr.width*0.5||r.height<sr.height*0.5)return false;" +
    "if(String(el.textContent||'').trim())return false;" +
    "if(el.querySelector&&el.querySelector('img,svg,canvas,video'))return false;" +
    "return true;}" +
    "/* Every element on the slide is selectable: media, SVG," +
    "   text, labels, small diagram parts, blocks of any size." +
    "   The old rule only grabbed media or divs at least" +
    "   160x100, so most of a generated scene (small parts," +
    "   labels, text) could not be clicked at all, and a" +
    "   transparent overlay or full-slide wrapper on top" +
    "   swallowed the click for everything beneath it." +
    "   candidateFor returns null for wrappers/overlays so" +
    "   the caller keeps looking down the hit stack;" +
    "   Alt+click selects the exact top element, overlay," +
    "   wrapper or SVG part included. */" +
    "function candidateFor(t,alt,x,y){if(!t||t.nodeType!==1)return null;" +
    "if(t.classList&&(t.classList.contains('ps-drag-handle')||" +
    "t.classList.contains('ps-drag-guide')))return null;" +
    "var slide=slideOf(t);if(!slide||t===slide)return null;" +
    "if(t.closest&&t.closest('aside.notes'))return null;" +
    "if(alt)return t;" +
    "var chart=chartRootFor(t,slide);if(chart)return chart;" +
    "var cell=t.closest?t.closest('td,th,figcaption'):null;" +
    "if(cell&&slideOf(cell)===slide&&isTextLeaf(cell))return cell;" +
    "var tag0=t.tagName.toUpperCase();" +
    "/* Inside an SVG, the exact part/group at the point (see" +
    "   svgPartFor): collapsing every part to its slide-sized" +
    "   SVG selected the retina layer, frame over the whole" +
    "   slide, when the user clicked the light rays. */" +
    "if(t.closest&&t.closest('svg'))return svgPartFor(t,slide,x,y);" +
    "/* The exact media element itself, never its figure: a" +
    "   slide-sized figure around an image framed the whole" +
    "   slide instead of the image. A label, caption or badge" +
    "   inside a figure/table is likewise its own element. */" +
    "if(/^(IMG|CANVAS|VIDEO)$/.test(tag0))return t;" +
    "var media=t.closest?t.closest('figure,table'):null;" +
    "if(media&&slideOf(media)!==slide)media=null;" +
    "if(media&&t===media){var mr=media.getBoundingClientRect();" +
    "var msr=slide.getBoundingClientRect();" +
    "if(mr.width>=msr.width*0.95&&mr.height>=msr.height*0.95)" +
    "return x!=null?descendantAt(media,x,y):null;return media;}" +
    "/* Exact text element, not the outermost text ancestor:" +
    "   walking up and keeping the last leaf turned a span" +
    "   label inside a full-slide labels layer into the layer" +
    "   itself. Start at the innermost leaf and climb only" +
    "   through wrappers carrying the same text at nearly the" +
    "   same size, so the frame is the element's own size. */" +
    "var leaves=[],n=t;" +
    "while(n&&n!==slide){if(isTextLeaf(n))leaves.push(n);n=n.parentElement;}" +
    "if(leaves.length){var leaf=leaves[0];" +
    "for(var li=1;li<leaves.length;li++){var up=leaves[li];" +
    "if(normText(up.textContent)!==normText(leaf.textContent))break;" +
    "var lr=leaf.getBoundingClientRect(),ur=up.getBoundingClientRect();" +
    "if(rectArea(ur)>Math.max(1,rectArea(lr))*1.6+400)break;leaf=up;}" +
    "var sr2=slide.getBoundingClientRect();" +
    "var lrect=leaf.getBoundingClientRect();" +
    "if(x!=null&&(rectArea(lrect)>=rectArea(sr2)*0.6||" +
    "(lrect.width>=sr2.width*0.9&&lrect.height>=sr2.height*0.9))){" +
    "var exactLeaf=descendantAt(leaf,x,y);if(exactLeaf)return exactLeaf;" +
    "/* Empty area of a multi-label layer: not selectable, so" +
    "   the hit stack continues to the eye/text beneath. */" +
    "if(leaf===t&&leaf.children.length>1)return null;}" +
    "return leaf;}" +
    "var el=t;while(el&&el!==slide){var tag=el.tagName.toUpperCase();" +
    "if(/^(SCRIPT|STYLE|LINK|META|BR|WBR|ASIDE)$/.test(tag))" +
    "{el=el.parentElement;continue;}" +
    "var r=el.getBoundingClientRect();" +
    "if(r.width>=2&&r.height>=2){" +
    "var sr=slide.getBoundingClientRect();" +
    "if(r.width>=sr.width*0.95&&r.height>=sr.height*0.95)return null;" +
    "if(isOverlay(el,slide))return null;" +
    "if(el===t&&x!=null&&rectArea(r)>=rectArea(sr)*0.5){" +
    "var exactEl=descendantAt(el,x,y);if(exactEl)return exactEl;}" +
    "return el;}" +
    "el=el.parentElement;}return null;}" +
    "function pointInText(el,x,y){try{" +
    "if(!document.createRange||x==null||y==null)return true;" +
    "var range=document.createRange();range.selectNodeContents(el);" +
    "var rects=range.getClientRects();if(!rects||!rects.length)return true;" +
    "for(var i=0;i<rects.length;i++){var r=rects[i];" +
    "if(x>=r.left-4&&x<=r.right+4&&y>=r.top-4&&y<=r.bottom+4)return true;}" +
    "return false;}catch(err){return true;}}" +
    "function isTransparent(el){try{var cs=getComputedStyle(el);" +
    "var bg=cs.backgroundColor||'';" +
    "return(!bg||bg==='transparent'||/rgba\\([^)]*,\\s*0\\s*\\)/.test(bg))&&" +
    "(!cs.backgroundImage||cs.backgroundImage==='none');" +
    "}catch(err){return false;}}" +
    "function draggableTarget(e){var stack=[];" +
    "try{if(document.elementsFromPoint&&e.clientX!=null)" +
    "stack=document.elementsFromPoint(e.clientX,e.clientY)||[];}catch(err){}" +
    "if(!stack.length&&e.target)stack=[e.target];" +
    "var entries=[],seen=[];" +
    "for(var i=0;i<stack.length;i++){" +
    "var c=candidateFor(stack[i],e.altKey,e.clientX,e.clientY);" +
    "if(!c||seen.indexOf(c)>=0)continue;seen.push(c);" +
    "var r=c.getBoundingClientRect();" +
    "entries.push({el:c,area:Math.max(0,r.width)*Math.max(0,r.height)," +
    "text:isTextLeaf(c)," +
    "svgPart:!!(c.closest&&c.closest('svg')&&" +
    "c.tagName.toUpperCase()!=='SVG')," +
    "media:/^(IMG|SVG|CANVAS|VIDEO|FIGURE|TABLE)$/" +
    ".test(c.tagName.toUpperCase())});}" +
    "if(!entries.length)" +
    "return e.target?candidateFor(e.target,e.altKey,e.clientX,e.clientY):null;" +
    "if(e.altKey)return entries[0].el;" +
    "var first=entries[0];" +
    "var slide=slideOf(first.el);" +
    "var sr=slide?slide.getBoundingClientRect():{width:0,height:0};" +
    "var slideArea=Math.max(1,sr.width*sr.height);" +
    "/* Clicking actual glyphs selects that exact text. A" +
    "   slide-sized text layer over the glyphs does not win" +
    "   over the smaller label beneath it. */" +
    "if(first.text&&pointInText(first.el,e.clientX,e.clientY)){" +
    "if(first.area<=slideArea*0.6)return first.el;" +
    "for(var ti=1;ti<entries.length;ti++){var te=entries[ti];" +
    "if(te.text&&te.area<first.area*0.65&&" +
    "pointInText(te.el,e.clientX,e.clientY))return te.el;}" +
    "return first.el;}" +
    "/* A big transparent layer on top (the eye illustration over" +
    "   the labels, a scene wrapper, an empty text box) is hit" +
    "   everywhere it covers, so top-of-stack alone made it the" +
    "   only selectable element on the slide. When a clearly" +
    "   more specific element sits at the same point beneath" +
    "   such a blocker, that element is what the user sees" +
    "   through the transparency and means to select." +
    "   Alt+click still gets the blocker itself. */" +
    "/* An exact SVG part painted at the point is the selection," +
    "   full stop: it is what the user clicked (one light ray)," +
    "   not a transparent layer to look through. A huge part" +
    "   whose bounding box merely covers the point (a retina" +
    "   arc spanning the slide) yields to a clearly more" +
    "   specific SVG part painted beneath it at this point. */" +
    "if(first.svgPart&&first.area<slideArea*0.5)return first.el;" +
    "if(first.area>=slideArea*0.5){var bestPart=null;" +
    "for(var pi=1;pi<entries.length;pi++){var pe=entries[pi];" +
    "if(!pe.svgPart||!(pe.area>0)||pe.area>=first.area*0.8)continue;" +
    "if(pe.el.contains&&pe.el.contains(first.el))continue;" +
    "if(first.el.contains&&first.el.contains(pe.el))continue;" +
    "if(!bestPart||pe.area<bestPart.area)bestPart=pe;}" +
    "if(bestPart)return bestPart.el;}" +
    "var strong=first.media||first.text||first.area>=slideArea*0.4;" +
    "if(!strong&&!isTransparent(first.el))return first.el;" +
    "/* A slide-sized layer (labels over the eye) blocks every" +
    "   point it covers. Anything specific beneath it at this" +
    "   point, including a large eye image, is selectable;" +
    "   the old 0.5/0.6 caps kept the layer the only choice. */" +
    "var hugeFirst=first.area>=slideArea*0.6;" +
    "var nonTextLimit=hugeFirst?0.95:strong?0.5:0.35;" +
    "for(var j=1;j<entries.length;j++){var en=entries[j];" +
    "if(en.el.contains&&en.el.contains(first.el))continue;" +
    "if(first.el.contains&&first.el.contains(en.el))continue;" +
    "if(!(en.area>0)||en.area>first.area*(hugeFirst?0.98:0.65)||" +
    "en.area>slideArea*(hugeFirst?0.95:0.6))continue;" +
    "if(en.text){if(pointInText(en.el,e.clientX,e.clientY))" +
    "return en.el;continue;}" +
    "if(en.area<=first.area*nonTextLimit)return en.el;}" +
    "return first.el;}" +
    "function parseTranslate(el){var m=String(el.style.transform||'').match(/translate\\((-?[\\d.]+)px,\\s*(-?[\\d.]+)px\\)/);" +
    "return m?{x:parseFloat(m[1]),y:parseFloat(m[2])}:{x:0,y:0};}" +
    "function num(v){return Math.round(v*100)/100;}" +
    "function computedTransform(el){try{var t=getComputedStyle(el).transform;" +
    "return t&&t!=='none'?t:'';}catch(e){return '';}}" +
    "/* The element's real transform often lives in a CSS class" +
    "   (translate(-50%,-50%) centering, a scale, a rotation)." +
    "   Writing an inline translate alone overrides the class" +
    "   transform: the scene jumps by half its size, rescales" +
    "   and clips, and children vanish under siblings. Capture" +
    "   the computed transform once and prepend the drag delta" +
    "   to it, so geometry never changes except by the delta. */" +
    "function setTranslate(el,x,y,base){var rest=base!=null?base:" +
    "String(el.style.transform||'').replace(/translate\([^)]*\)/,'').trim();" +
    "el.style.transform='translate('+num(x)+'px,'+num(y)+'px)'+(rest?' '+rest:'');}" +
    "function baseParts(raw,fb){var m=String(raw||'').match(/^translate\\((-?[\\d.]+)px,\\s*(-?[\\d.]+)px\\)$/);" +
    "if(m)return{base:'',x:parseFloat(m[1]),y:parseFloat(m[2])};" +
    "m=String(raw||'').match(/^matrix\\(1,\\s*0,\\s*0,\\s*1,\\s*(-?[\\d.]+),\\s*(-?[\\d.]+)\\)$/);" +
    "if(m)return{base:'',x:parseFloat(m[1]),y:parseFloat(m[2])};" +
    "if(raw)return{base:raw,x:0,y:0};" +
    "return{base:'',x:fb?fb.x:0,y:fb?fb.y:0};}" +
    "/* The deck's own CSS is why dragging felt like floating: a" +
    "   transition on transform makes every pointermove animate toward" +
    "   the cursor with lag, and a running keyframe animation (Ken" +
    "   Burns background, floating card) overrides the inline" +
    "   translate entirely and moves the element on its own. Freeze" +
    "   both on the element and its ancestors up to the slide for the" +
    "   duration of the drag, so the element tracks the pointer 1:1." +
    "   An element the user deliberately moved keeps its animation" +
    "   off afterwards (saved into the HTML), otherwise the animation" +
    "   would override the new position again on release. */" +
    "function hasAnimation(el){try{var cs=getComputedStyle(el);" +
    "return !!(cs.animationName&&cs.animationName!=='none');}catch(e){return false;}}" +
    "function freezeChain(el){var slide=el.closest('section.slide,[data-slide]');" +
    "var chain=[],freeze=[],n=el;" +
    "while(n){chain.push(n);" +
    "/* Pin the animated transform BEFORE animation:none lands," +
    "   or a Ken Burns scale / entrance transform snaps to the" +
    "   un-animated size at drag start: the scene shrinks," +
    "   clips and the car slides out from under the overlay. */" +
    "if(n!==slide&&hasAnimation(n)){var pin=computedTransform(n);" +
    "if(pin)n.style.transform=pin;n._psPin=pin;freeze.push(n);}" +
    "n.classList.add('ps-dragging');" +
    "if(n===slide)break;n=n.parentElement;}" +
    "return {chain:chain,freeze:freeze};}" +
    "function unfreeze(chain,keepFreeze){(chain||[]).forEach(function(c){" +
    "c.classList.remove('ps-dragging');});" +
    "(keepFreeze||[]).forEach(function(c){c.style.animation='none';});}" +
    "function freezeAddrs(freeze,el){return (freeze||[])" +
    ".map(function(n){var a=address(n);if(a&&n._psPin)a.transform=n._psPin;return a;})" +
    ".filter(Boolean);}" +
    "function ensureHandles(){if(handles.length)return;" +
    "['nw','n','ne','e','se','s','sw','w'].forEach(function(dir){" +
    "var h=document.createElement('div');h.className='ps-drag-handle';" +
    "h.dataset.dir=dir;h.style.cursor=dir+'-resize';" +
    "(document.documentElement||document.body).appendChild(h);handles.push(h);});}" +
    "function clearHandles(){handles.forEach(function(h){h.remove();});handles=[];}" +
    "/* Handles are created once and only repositioned. Recreating 8" +
    "   DOM nodes and forcing a layout read on every pointermove was" +
    "   part of the jank; during a drag the rect is computed from the" +
    "   drag geometry, with no layout read at all. */" +
    "function placeHandles(rect){if(!selected){clearHandles();return;}" +
    "ensureHandles();var r=rect||selected.getBoundingClientRect();" +
    "var pts=[[r.left,r.top],[r.left+r.width/2,r.top],[r.right,r.top]," +
    "[r.right,r.top+r.height/2],[r.right,r.bottom],[r.left+r.width/2,r.bottom]," +
    "[r.left,r.bottom],[r.left,r.top+r.height/2]];" +
    "handles.forEach(function(h,i){h.style.transform='translate3d('+" +
    "(pts[i][0]-16)+'px,'+(pts[i][1]-16)+'px,0)';});}" +
    "function ensureGuides(){if(guides.length)return;" +
    "['v','h','c'].forEach(function(k){var g=document.createElement('div');" +
    "g.className='ps-drag-guide'+(k==='c'?' ps-drag-center-marker':'');g.style.display='none';" +
    "(document.documentElement||document.body).appendChild(g);guides.push(g);});}" +
    "function showGuides(gx,gy,slideRect,ccx,ccy){ensureGuides();" +
    "/* Guides live on <html>, fixed, max z-index: a transformed" +
    "   or overflow-hidden body/slide cannot clip or bury them." +
    "   Each axis speaks for itself: the vertical line shows" +
    "   only when the element is snapped on X, the horizontal" +
    "   only when snapped on Y. Centered lengthwise without" +
    "   being centered widthwise shows exactly one line; both" +
    "   lines together mean center exactly on slide center. */" +
    "var v=guides[0],h=guides[1],m=guides[2];" +
    "var cx=slideRect.left+slideRect.width/2,cy=slideRect.top+slideRect.height/2;" +
    "v.style.display=gx!=null?'block':'none';" +
    "v.style.transform='translate3d('+((gx!=null?gx:cx)-1.5)+'px,0,0)';" +
    "v.style.width=(ccx?'5px':gx!=null?'4px':'3px');" +
    "v.style.height=(window.innerHeight||slideRect.height)+'px';v.style.opacity=gx!=null?'1':'0.55';v.style.zIndex='2147483646';" +
    "h.style.display=gy!=null?'block':'none';" +
    "h.style.transform='translate3d(0,'+((gy!=null?gy:cy)-1.5)+'px,0)';" +
    "h.style.height=(ccy?'5px':gy!=null?'4px':'3px');" +
    "h.style.width=(window.innerWidth||slideRect.width)+'px';h.style.opacity=gy!=null?'1':'0.55';h.style.zIndex='2147483646';" +
    "/* Center-on-center: a ring marks the exact slide center" +
    "   when the element center coincides with it on both axes. */" +
    "if(m){if(ccx&&ccy){m.style.display='block';" +
    "m.style.transform='translate3d('+(cx-13)+'px,'+(cy-13)+'px,0)';" +
    "m.style.width='26px';m.style.height='26px';m.style.opacity='1';" +
    "m.style.zIndex='2147483647';}else m.style.display='none';}}" +
    "function hideGuides(){guides.forEach(function(g){g.style.display='none';});}" +
    "function post(el,freeze,nudge){var addr=address(el);if(!addr)return;" +
    "var t=parseTranslate(el);" +
    "try{parent.postMessage({type:'ps-element-transform',slideIndex:addr.slideIndex," +
    "path:addr.path,tag:addr.tag,occurrence:addr.occurrence,dx:t.x,dy:t.y," +
    "width:el.style.width||'',height:el.style.height||''," +
    "freeze:freezeAddrs(freeze,el),transform:el.style.transform||'',nudge:!!nudge},'*');}catch(e){}}" +
    "function nowMs(){return (window.performance&&performance.now)?performance.now():Date.now();}" +
    "function stopNudgeLoop(){if(nudgeLoop!=null){if(window.cancelAnimationFrame)" +
    "cancelAnimationFrame(nudgeLoop);clearTimeout(nudgeLoop);nudgeLoop=null;}" +
    "nudgeHeld={};nudgeStack=[];nudgeRepeatSeen=false;}" +
    "function postNudgeActive(on){try{parent.postMessage(" +
    "{type:'ps-nudge-active',active:!!on},'*');}catch(e){}}" +
    "function flushNudge(){if(nudgeTimer){clearTimeout(nudgeTimer);nudgeTimer=null;}" +
    "stopNudgeLoop();" +
    "if(!nudgeEl)return;var el=nudgeEl,chain=nudgeChain,freeze=nudgeFreeze;" +
    "var rect=nudgeRect,sdx=nudgeStartDx,sdy=nudgeStartDy,dx=nudgeDx,dy=nudgeDy;" +
    "nudgeEl=null;nudgeChain=[];nudgeFreeze=[];nudgeRect=null;" +
    "/* Keep transitions frozen two frames past release: removing" +
    "   transition:none in the same frame as the final transform" +
    "   lets the deck transition chase the last position, so the" +
    "   element keeps sliding after keyup. No inertia. */" +
    "if(window.requestAnimationFrame)requestAnimationFrame(function(){" +
    "requestAnimationFrame(function(){unfreeze(chain,freeze);});});" +
    "else unfreeze(chain,freeze);" +
    "/* Cache geometry for the next hold on the same element: no" +
    "   getComputedStyle / rect read (forced style+layout of the" +
    "   whole scene) before the first frame of movement. */" +
    "var fm=nudgeMat||[1,0,0,1];" +
    "var fox=fm[0]*(dx-sdx)+fm[2]*(dy-sdy);" +
    "var foy=fm[1]*(dx-sdx)+fm[3]*(dy-sdy);" +
    "if(rect)nudgeCache={el:el,chain:chain,freeze:freeze,base:nudgeBase," +
    "dx:dx,dy:dy,transform:el.style.transform||'',rect:{" +
    "left:rect.left+fox,top:rect.top+foy," +
    "right:rect.right+fox,bottom:rect.bottom+foy," +
    "width:rect.width,height:rect.height}};" +
    "post(el,freeze,true);postNudgeActive(false);" +
    "if(rect)placeHandles(nudgeCache.rect);else placeHandles();}" +
    "function cancelNudge(){if(nudgeTimer){clearTimeout(nudgeTimer);nudgeTimer=null;}" +
    "var was=!!nudgeEl;stopNudgeLoop();nudgeCache=null;" +
    "if(nudgeEl)unfreeze(nudgeChain,nudgeFreeze);" +
    "nudgeEl=null;nudgeChain=[];nudgeFreeze=[];nudgeRect=null;" +
    "if(was)postNudgeActive(false);}" +
    "function descriptorOf(el){return {tag:el.tagName,id:el.id||''," +
    "className:classNameOf(el).replace(/ps-drag-selected|ps-drag-hover|ps-revealed/g,'').trim()," +
    "alt:(el.getAttribute&&el.getAttribute('alt'))||''," +
    "label:(el.getAttribute&&el.getAttribute('aria-label'))||''," +
    "name:elementName(el)," +
    "text:normText(el.textContent).slice(0,80)};}" +
    "function select(el){if(nudgeEl&&nudgeEl!==el)flushNudge();" +
    "try{var addr=el?address(el):null;" +
    "parent.postMessage({type:'ps-selection',selected:!!el,address:addr," +
    "descriptor:el?descriptorOf(el):null},'*');}catch(e){}" +
    "if(selected)selected.classList.remove('ps-drag-selected');" +
    "selected=el;try{window.__PS_EDIT_SELECTED__=!!el;}catch(e){}" +
    "if(selected){selected.classList.add('ps-drag-selected');placeHandles();}" +
    "else{clearHandles();hideGuides();}}" +
    "/* Layers panel: the slide's layers listed beside the stage" +
    "   in the parent editor. The parent cannot read this" +
    "   sandboxed DOM, so the bridge enumerates the meaningful" +
    "   layers of a slide (text, images, named scene components," +
    "   and inside a large scene SVG its groups and shapes, the" +
    "   rays and the retina as separate layers), posts them, and" +
    "   selects/highlights the exact element when a row is" +
    "   clicked/hovered in the panel. Topmost layer first. */" +
    "var layerHover=null;" +
    "function layerKind(el){if(chartClass(el))return 'גרף';" +
    "var tag=el.tagName.toUpperCase();" +
    "if(isTextLeaf(el)||tag==='TEXT')return 'טקסט';" +
    "if(tag==='IMG'||tag==='IMAGE')return 'תמונה';" +
    "if(tag==='SVG')return 'תרשים';" +
    "if(isSvgShape(el)||tag==='G')return 'חלק תרשים';" +
    "if(tag==='TABLE')return 'טבלה';" +
    "if(tag==='CANVAS'||tag==='VIDEO')return 'מדיה';" +
    "return 'בלוק';}" +
    "function layerZ(el){var z='';try{z=getComputedStyle(el).zIndex||'';}" +
    "catch(e){}if(!z&&el.style)z=el.style.zIndex||'';" +
    "var n=parseInt(z,10);return isFinite(n)?n:null;}" +
    "function collectLayers(slideIndex){var slide=slides()[slideIndex];" +
    "if(!slide)return[];var sr=slide.getBoundingClientRect();" +
    "var slideArea=Math.max(1,rectArea(sr));var layers=[];" +
    "function push(el,depth){if(layers.length>=200)return;" +
    "var addr=address(el);if(!addr)return;" +
    "var r=el.getBoundingClientRect();" +
    "layers.push({address:addr,descriptor:descriptorOf(el)," +
    "kind:isChartRoot(el,slide)?'גרף':layerKind(el),depth:depth,z:layerZ(el)," +
    "width:Math.round(r.width),height:Math.round(r.height)});}" +
    "function walkSvg(el,depth){for(var i=0;i<el.children.length;i++){" +
    "var child=el.children[i],tag=child.tagName.toUpperCase();" +
    "if(/^(DEFS|TITLE|DESC|SCRIPT|STYLE)$/.test(tag))continue;" +
    "var r=child.getBoundingClientRect();" +
    "if(tag==='G'){var namedSub=false;" +
    "for(var j=0;j<child.children.length;j++)" +
    "if(hasComponentName(child.children[j]))namedSub=true;" +
    "if(hasComponentName(child)&&!namedSub&&" +
    "!(r.width>=sr.width*0.95&&r.height>=sr.height*0.95))" +
    "push(child,depth);else walkSvg(child,depth+1);continue;}" +
    "if(isSvgShape(child)||tag==='TEXT')push(child,depth);" +
    "else if(child.children.length)walkSvg(child,depth+1);}}" +
    "function visit(el,depth){if(layers.length>=200)return;" +
    "var tag=el.tagName.toUpperCase();" +
    "if(/^(SCRIPT|STYLE|LINK|META|BR|WBR|ASIDE)$/.test(tag))return;" +
    "if(el.classList&&(el.classList.contains('ps-drag-handle')||" +
    "el.classList.contains('ps-drag-guide')))return;" +
    "var r=el.getBoundingClientRect();" +
    "if(isChartRoot(el,slide)){push(el,depth);return;}" +
    "if(isTextLeaf(el)){push(el,depth);return;}" +
    "if(/^(IMG|CANVAS|VIDEO|TABLE)$/.test(tag)){push(el,depth);return;}" +
    "if(tag==='SVG'){if(rectArea(r)<=slideArea*0.35)push(el,depth);" +
    "else walkSvg(el,depth);return;}" +
    "if(hasComponentName(el)&&" +
    "!(r.width>=sr.width*0.95&&r.height>=sr.height*0.95))" +
    "{push(el,depth);return;}" +
    "var before=layers.length;" +
    "for(var i=0;i<el.children.length;i++)visit(el.children[i],depth+1);" +
    "if(layers.length===before&&r.width>=2&&r.height>=2&&" +
    "!(r.width>=sr.width*0.95&&r.height>=sr.height*0.95))" +
    "push(el,depth);}" +
    "for(var k=0;k<slide.children.length;k++)visit(slide.children[k],0);" +
    "/* Topmost first, by real paint order as far as it can be" +
    "   read: explicit z-index wins over document order, so a" +
    "   label the deck lifted with z-index lists in front of the" +
    "   image beneath it, and a layer the user reordered (which" +
    "   writes explicit z-index) keeps its new place in the" +
    "   panel instead of snapping back to document order. */" +
    "var ordered=layers.reverse().map(function(l,i){return {l:l,i:i};});" +
    "ordered.sort(function(a,b){var za=a.l.z==null?0:a.l.z," +
    "zb=b.l.z==null?0:b.l.z;return zb-za||a.i-b.i;});" +
    "return ordered.map(function(x){return x.l;});}" +
    "function postLayers(slideIndex){try{parent.postMessage(" +
    "{type:'ps-layers',slideIndex:slideIndex," +
    "layers:collectLayers(slideIndex)},'*');}catch(e){}}" +
    "function locateAddress(addr){if(!addr)return null;" +
    "var sec=slides()[addr.slideIndex];if(!sec)return null;" +
    "var el=sec,path=addr.path||[];" +
    "for(var i=0;i<path.length;i++){el=el&&el.children[path[i]];" +
    "if(!el)break;}" +
    "var tag=String(addr.tag||'').toUpperCase();" +
    "if(!el||el===sec||el.tagName.toUpperCase()!==tag)" +
    "el=sec.querySelectorAll(tag)[addr.occurrence||0]||null;" +
    "return el;}" +
    "function highlightLayer(el){if(layerHover&&layerHover!==selected)" +
    "layerHover.classList.remove('ps-drag-hover');layerHover=el;" +
    "if(layerHover&&layerHover!==selected)" +
    "layerHover.classList.add('ps-drag-hover');}" +
    "/* Manual layer reorder from the panel (drag a row, or the" +
    "   arrange buttons): placement 'front' puts the layer in" +
    "   front of the target row, 'behind' behind it, exactly" +
    "   where the drop indicator showed. Siblings move in the" +
    "   DOM (exact paint order, SVG groups included). Layers" +
    "   from different parents cannot swap DOM places without" +
    "   breaking layout contexts, so the whole listed stack" +
    "   gets explicit z-index in the new order (position" +
    "   relative only where static, layout untouched) and the" +
    "   panel order becomes the real paint order. Once any" +
    "   layer carries explicit z-index (an earlier cross-parent" +
    "   reorder wrote it on the whole stack, or the deck itself" +
    "   did), a sibling DOM move alone no longer changes paint" +
    "   or panel order, because collectLayers sorts by z first:" +
    "   the layer looked stuck and could not be moved further" +
    "   back. So whenever explicit z exists anywhere in the" +
    "   stack, the whole stack is re-assigned z in the intended" +
    "   new order as well, siblings included, and the parent" +
    "   persists both halves (z first, while the pre-move" +
    "   addresses still match, then the DOM cut). The parent" +
    "   pushes undo history; a failure posts back and the" +
    "   parent reloads the stage so nothing half-applies. */" +
    "function sameLayerAddress(a,b){return !!a&&!!b&&" +
    "a.slideIndex===b.slideIndex&&" +
    "JSON.stringify(a.path||[])===JSON.stringify(b.path||[]);}" +
    "function reorderLayer(d){var from=locateAddress(d.from);" +
    "var to=locateAddress(d.to);" +
    "function fail(){try{parent.postMessage(" +
    "{type:'ps-layer-reorder-failed'},'*');}catch(e){}}" +
    "if(!from||!to||from===to||from.contains(to)||to.contains(from))" +
    "{fail();return;}" +
    "flushNudge();highlightLayer(null);" +
    "var slideIndex=d.from.slideIndex;" +
    "var siblings=!!(from.parentElement&&" +
    "from.parentElement===to.parentElement);" +
    "var layers=collectLayers(slideIndex);" +
    "var fi=-1,ti=-1,anyZ=false;" +
    "layers.forEach(function(l,i){if(l.z!=null)anyZ=true;" +
    "if(sameLayerAddress(l.address,d.from))fi=i;" +
    "if(sameLayerAddress(l.address,d.to))ti=i;});" +
    "if(fi<0||ti<0){if(!siblings){fail();return;}" +
    "layers=[];fi=ti=-1;}" +
    "var intended=layers.slice();" +
    "if(fi>=0){var item=intended.splice(fi,1)[0];var at=-1;" +
    "intended.forEach(function(l,i){" +
    "if(sameLayerAddress(l.address,d.to))at=i;});" +
    "intended.splice(d.placement==='front'?at:at+1,0,item);}" +
    "var pending=[];" +
    "if(fi>=0&&(!siblings||anyZ))" +
    "intended.forEach(function(layer,i){" +
    "var el=locateAddress(layer.address);if(!el)return;" +
    "var z=(intended.length-i)*10;var pos='';" +
    "try{pos=getComputedStyle(el).position||'';}catch(e){}" +
    "if(!pos&&el.style)pos=el.style.position||'';" +
    "var setPos=(!pos||pos==='static')?'relative':'';" +
    "pending.push({el:el,address:layer.address,zIndex:z," +
    "position:setPos});});" +
    "if(siblings){var parentEl=from.parentElement;" +
    "if(d.placement==='front')parentEl.insertBefore(from,to.nextSibling);" +
    "else parentEl.insertBefore(from,to);}" +
    "var assignments=pending.map(function(a){" +
    "a.el.style.zIndex=String(a.zIndex);" +
    "if(a.position)a.el.style.position=a.position;" +
    "return {address:a.address,zIndex:a.zIndex," +
    "position:a.position};});" +
    "try{parent.postMessage({type:'ps-layer-reordered'," +
    "mode:siblings?'dom':'z',slideIndex:slideIndex,from:d.from," +
    "to:d.to,placement:d.placement,assignments:assignments},'*');" +
    "}catch(e){}" +
    "select(from);postLayers(slideIndex);}" +
    "/* Smart-guide targets, frozen at drag start: slide edges and" +
    "   center, plus edges/centers of the other visible elements on" +
    "   the slide (media, text boxes, leaf blocks), so two boxes can" +
    "   be aligned to each other like in PowerPoint. */" +
    "function collectSnap(el,slide,slideRect){" +
    "var tx=[slideRect.left,slideRect.left+slideRect.width/2,slideRect.right];" +
    "var ty=[slideRect.top,slideRect.top+slideRect.height/2,slideRect.bottom];" +
    "var nodes=slide.querySelectorAll('*');" +
    "for(var i=0;i<nodes.length&&tx.length<900;i++){var n=nodes[i];" +
    "if(n===el||el.contains(n)||n.contains(el))continue;" +
    "if(n.closest&&n.closest('aside.notes'))continue;" +
    "var tag=n.tagName.toUpperCase();" +
    "var media=/^(IMG|SVG|FIGURE|CANVAS|VIDEO|TABLE)$/.test(tag);" +
    "var directText=false;" +
    "for(var j=0;j<n.childNodes.length;j++)" +
    "if(n.childNodes[j].nodeType===3&&String(n.childNodes[j].textContent||'').trim())directText=true;" +
    "if(!media&&!directText&&n.children.length)continue;" +
    "try{var cs=getComputedStyle(n);" +
    "if(cs.display==='none'||cs.visibility==='hidden')continue;}catch(e){}" +
    "var r=n.getBoundingClientRect();" +
    "if(r.width<20||r.height<12)continue;" +
    "if(r.right<slideRect.left||r.left>slideRect.right||" +
    "r.bottom<slideRect.top||r.top>slideRect.bottom)continue;" +
    "if(r.width>=slideRect.width*0.98&&r.height>=slideRect.height*0.98)continue;" +
    "tx.push(r.left,r.left+r.width/2,r.right);" +
    "ty.push(r.top,r.top+r.height/2,r.bottom);}" +
    "return {x:tx,y:ty,cx:slideRect.left+slideRect.width/2," +
    "cy:slideRect.top+slideRect.height/2};}" +
    "function snapAxis(features,targets,center,held){" +
    "/* Magnet, not a trap. Approaching: inside SNAP_PULL the" +
    "   guide attracts the element with a smoothstep pull that" +
    "   reaches exact alignment at SNAP, so capture is felt" +
    "   without a 12px jump. Captured: alignment holds until" +
    "   SNAP_HOLD (hysteresis, the stick is felt), then the" +
    "   pull decays to zero at SNAP_RELEASE, so dragging out" +
    "   releases gradually and the element catches up to the" +
    "   pointer with no jump. Alt bypasses all of it. */" +
    "var exact=null,pull=null;" +
    "features.forEach(function(f,fi){targets.forEach(function(t){" +
    "var adj=t-f,a=Math.abs(adj),cc=fi===1&&t===center;" +
    "if(a<=SNAP&&(!exact||(cc&&!exact.cc)||" +
    "(cc===!!exact.cc&&a<Math.abs(exact.adj))))" +
    "exact={adj:adj,guide:t,fi:fi,cc:cc};" +
    "else if(a<=SNAP_PULL&&(!pull||a<Math.abs(pull.adj)))" +
    "pull={adj:adj,guide:t,fi:fi,cc:cc};});});" +
    "if(exact)return {adj:exact.adj,guide:exact.guide,cc:exact.cc," +
    "held:{guide:exact.guide,fi:exact.fi,cc:exact.cc}};" +
    "if(held){var hadj=held.guide-features[held.fi],ha=Math.abs(hadj);" +
    "if(ha<=SNAP_HOLD)return {adj:hadj,guide:held.guide,cc:held.cc,held:held};" +
    "if(ha<=SNAP_RELEASE){var hf=(SNAP_RELEASE-ha)/(SNAP_RELEASE-SNAP_HOLD);" +
    "return {adj:hadj*hf*hf*(3-2*hf),guide:null,cc:false,held:held};}}" +
    "if(pull){var pa=Math.abs(pull.adj);" +
    "var pf=(SNAP_PULL-pa)/(SNAP_PULL-SNAP);" +
    "return {adj:pull.adj*pf*pf*(3-2*pf),guide:null,cc:false,held:null};}" +
    "return {adj:0,guide:null,cc:false,held:null};}" +
    "function snapMove(dx,dy){var r=drag.rect;" +
    "/* feature index 1 is the element center; a center landing" +
    "   on the slide center outranks any edge snap, so dragging" +
    "   an image to the middle always catches center-on-center." +
    "   Each axis magnetizes independently. */" +
    "if(!drag.magnet)drag.magnet={x:null,y:null};" +
    "var sx=snapAxis([r.left+dx,r.left+r.width/2+dx,r.right+dx]," +
    "drag.snap.x,drag.snap.cx,drag.magnet.x);" +
    "var sy=snapAxis([r.top+dy,r.top+r.height/2+dy,r.bottom+dy]," +
    "drag.snap.y,drag.snap.cy,drag.magnet.y);" +
    "drag.magnet.x=sx.held;drag.magnet.y=sy.held;" +
    "return {dx:dx+sx.adj,dy:dy+sy.adj,gx:sx.guide,gy:sy.guide," +
    "ccx:sx.cc,ccy:sy.cc};}" +
    "function applyMove(){if(!drag)return;" +
    "var p=drag.pending;if(!p)return;drag.pending=null;" +
    "var dx=p.x-drag.sx,dy=p.y-drag.sy;" +
    "if(drag.mode==='move'&&!drag.moved&&Math.abs(dx)+Math.abs(dy)<=2)return;" +
    "if(drag.mode==='move'){" +
    "if(p.alt)drag.magnet=null;" +
    "var s=p.alt?{dx:dx,dy:dy,gx:null,gy:null,ccx:false,ccy:false}:snapMove(dx,dy);" +
    "setTranslate(drag.el,drag.t.x+s.dx,drag.t.y+s.dy,drag.base);" +
    "drag.moved=Math.abs(s.dx)+Math.abs(s.dy)>0;" +
    "placeHandles({left:drag.rect.left+s.dx,top:drag.rect.top+s.dy," +
    "right:drag.rect.right+s.dx,bottom:drag.rect.bottom+s.dy," +
    "width:drag.rect.width,height:drag.rect.height});" +
    "showGuides(s.gx,s.gy,drag.slideRect,s.ccx,s.ccy);return;}" +
    "var dir=drag.dir,w=drag.rect.width,h=drag.rect.height;" +
    "if(dir.indexOf('e')>=0)w=Math.max(24,drag.rect.width+dx);" +
    "if(dir.indexOf('w')>=0)w=Math.max(24,drag.rect.width-dx);" +
    "if(dir.indexOf('s')>=0)h=Math.max(24,drag.rect.height+dy);" +
    "if(dir.indexOf('n')>=0)h=Math.max(24,drag.rect.height-dy);" +
    "var tag=drag.el.tagName.toUpperCase();" +
    "if((tag==='IMG'||tag==='SVG')&&dir.length===2)" +
    "h=w/(drag.rect.width/Math.max(1,drag.rect.height));" +
    "var tx=drag.t.x+(dir.indexOf('w')>=0?drag.rect.width-w:0);" +
    "var ty=drag.t.y+(dir.indexOf('n')>=0?drag.rect.height-h:0);" +
    "/* rect includes any CSS scale; writing rect px as width" +
    "   would scale twice and resize mid-drag. Divide it out. */" +
    "if(!drag.el.offsetWidth&&/^(PATH|CIRCLE|RECT|LINE|POLYLINE|POLYGON|ELLIPSE|G|USE|TEXT)$/.test(tag))" +
    "drag.el.style.transform='translate('+num(tx)+'px,'+num(ty)+'px) '+" +
    "(drag.base?drag.base+' ':'')+'scale('+num(w/Math.max(1,drag.rect.width))+','+" +
    "num(h/Math.max(1,drag.rect.height))+')';" +
    "else{drag.el.style.width=num(w/drag.scaleX)+'px';" +
    "drag.el.style.height=num(h/drag.scaleY)+'px';" +
    "drag.el.style.maxWidth='none';setTranslate(drag.el,tx,ty,drag.base);}" +
    "drag.moved=Math.abs(dx)+Math.abs(dy)>0;" +
    "var left=drag.rect.left+(tx-drag.t.x),top=drag.rect.top+(ty-drag.t.y);" +
    "placeHandles({left:left,top:top,right:left+w,bottom:top+h,width:w,height:h});" +
    "hideGuides();}" +
    "function endDrag(save){if(!drag)return;var d=drag;drag=null;" +
    "if(d.frame&&window.cancelAnimationFrame)cancelAnimationFrame(d.frame);" +
    "hideGuides();" +
    "if(!save||!d.moved){d.el.style.transform=d.orig.transform;" +
    "d.el.style.width=d.orig.width;d.el.style.height=d.orig.height;" +
    "unfreeze(d.chain,null);placeHandles();return;}" +
    "try{window.__PS_JUST_DRAGGED__=Date.now();}catch(e){}" +
    "unfreeze(d.chain,d.freeze);post(d.el,d.freeze,false);placeHandles();}" +
    "window.addEventListener('mouseover',function(e){if(drag)return;" +
    "var el=draggableTarget(e);if(el!==hoverEl){" +
    "if(hoverEl)hoverEl.classList.remove('ps-drag-hover');hoverEl=el;" +
    "if(hoverEl&&hoverEl!==selected)hoverEl.classList.add('ps-drag-hover');}},true);" +
    "window.addEventListener('dragstart',function(e){" +
    "if(e.target.closest&&e.target.closest('section.slide,[data-slide]'))" +
    "e.preventDefault();},true);" +
    "window.addEventListener('pointerdown',function(e){" +
    "var handle=e.target&&e.target.classList&&e.target.classList.contains('ps-drag-handle')?e.target:null;" +
    "if(handle&&selected){e.preventDefault();e.stopPropagation();flushNudge();" +
    "var f=freezeChain(selected);var r=selected.getBoundingClientRect();" +
    "drag={mode:'resize',dir:handle.dataset.dir,el:selected,sx:e.clientX,sy:e.clientY," +
    "rect:r,t:baseParts(computedTransform(selected),parseTranslate(selected))," +
    "base:baseParts(computedTransform(selected),parseTranslate(selected)).base," +
    "scaleX:selected.offsetWidth?r.width/selected.offsetWidth:1," +
    "scaleY:selected.offsetHeight?r.height/selected.offsetHeight:1," +
    "chain:f.chain,freeze:f.freeze,moved:false," +
    "orig:{transform:selected.style.transform||'',width:selected.style.width||'',height:selected.style.height||''}};" +
    "try{e.target.setPointerCapture(e.pointerId);}catch(err){}" +
    "return;}" +
    "var el=draggableTarget(e);" +
    "if(!el){if(selected&&!(e.target.closest&&e.target.closest('.ps-drag-handle')))select(null);return;}" +
    "e.preventDefault();e.stopPropagation();select(el);flushNudge();" +
    "if(el.tagName==='IMG')el.draggable=false;" +
    "var fr=freezeChain(el);var rect=el.getBoundingClientRect();" +
    "var slide=el.closest('section.slide,[data-slide]');" +
    "var slideRect=slide.getBoundingClientRect();" +
    "drag={mode:'move',el:el,sx:e.clientX,sy:e.clientY," +
    "t:baseParts(computedTransform(el),parseTranslate(el))," +
    "base:baseParts(computedTransform(el),parseTranslate(el)).base," +
    "rect:rect,slideRect:slideRect,snap:collectSnap(el,slide,slideRect)," +
    "chain:fr.chain,freeze:fr.freeze,moved:false," +
    "orig:{transform:el.style.transform||'',width:el.style.width||'',height:el.style.height||''}};" +
    "placeHandles(rect);showGuides(null,null,slideRect);" +
    "try{e.target.setPointerCapture(e.pointerId);}catch(err2){}},true);" +
    "window.addEventListener('pointermove',function(e){if(!drag)return;" +
    "e.preventDefault();e.stopPropagation();" +
    "/* Latest position wins, applied once per frame: exact tracking" +
    "   without layout thrash, no rounding steps, no drift. */" +
    "drag.pending={x:e.clientX,y:e.clientY,alt:!!e.altKey};" +
    "if(drag.frame)return;" +
    "if(window.requestAnimationFrame){var d=drag;drag.frame=1;" +
    "var fid=requestAnimationFrame(function(){if(drag===d){drag.frame=null;applyMove();}});" +
    "if(drag===d&&drag.frame===1)drag.frame=fid;}" +
    "else applyMove();},true);" +
    "window.addEventListener('pointerup',function(e){if(!drag)return;" +
    "e.preventDefault();e.stopPropagation();" +
    "if(drag.pending)applyMove();endDrag(true);},true);" +
    "window.addEventListener('pointercancel',function(){if(drag)endDrag(false);},true);" +
    "window.addEventListener('click',function(e){" +
    "if(window.__PS_JUST_DRAGGED__&&Date.now()-window.__PS_JUST_DRAGGED__<400){" +
    "window.__PS_JUST_DRAGGED__=0;e.preventDefault();e.stopPropagation();" +
    "if(e.stopImmediatePropagation)e.stopImmediatePropagation();return;}" +
    "if(selected&&(e.target===selected||selected.contains(e.target)||" +
    "(e.target.classList&&e.target.classList.contains('ps-drag-handle'))))" +
    "{e.preventDefault();e.stopPropagation();}},true);" +
    "var NUDGE_DIRS={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};" +
    "/* Screen-space direction: an ancestor flip/scale/rotate" +
    "   (mirrored scene, scaled wrapper) would otherwise turn" +
    "   ArrowRight into leftward or diagonal drift on screen." +
    "   Convert the desired screen delta through the inverse of" +
    "   the ancestors' cumulative linear transform. */" +
    "function parseMat(t){var m=String(t||'').match(/matrix\\(([^)]+)\\)/);" +
    "if(!m)return null;var v=m[1].split(',').map(parseFloat);" +
    "return v.length>=4&&v.every(isFinite)?[v[0],v[1],v[2],v[3]]:null;}" +
    "function ancestorMat(el){var m=[1,0,0,1],n=el.parentElement;" +
    "while(n){var cm=parseMat(computedTransform(n));" +
    "if(cm)m=[cm[0]*m[0]+cm[2]*m[1],cm[1]*m[0]+cm[3]*m[1]," +
    "cm[0]*m[2]+cm[2]*m[3],cm[1]*m[2]+cm[3]*m[3]];" +
    "n=n.parentElement;}return m;}" +
    "function screenToLocal(sx,sy){var m=nudgeMat||[1,0,0,1];" +
    "var det=m[0]*m[3]-m[1]*m[2];if(Math.abs(det)<1e-6)return[sx,sy];" +
    "return[(m[3]*sx-m[2]*sy)/det,(-m[1]*sx+m[0]*sy)/det];}" +
    "function ensureNudge(){if(nudgeEl===selected)return true;" +
    "flushNudge();nudgeMat=ancestorMat(selected);" +
    "if(nudgeCache&&nudgeCache.el===selected&&" +
    "(selected.style.transform||'')===nudgeCache.transform){" +
    "nudgeEl=selected;nudgeChain=nudgeCache.chain;nudgeFreeze=nudgeCache.freeze;" +
    "nudgeChain.forEach(function(n){n.classList.add('ps-dragging');});" +
    "nudgeBase=nudgeCache.base;nudgeDx=nudgeCache.dx;nudgeDy=nudgeCache.dy;" +
    "nudgeStartDx=nudgeDx;nudgeStartDy=nudgeDy;nudgeRect=nudgeCache.rect;" +
    "hideGuides();return true;}" +
    "var f=freezeChain(selected);" +
    "nudgeEl=selected;nudgeChain=f.chain;nudgeFreeze=f.freeze;" +
    "var bp=baseParts(computedTransform(selected),parseTranslate(selected));" +
    "nudgeBase=bp.base;nudgeDx=bp.x;nudgeDy=bp.y;" +
    "nudgeStartDx=nudgeDx;nudgeStartDy=nudgeDy;" +
    "nudgeRect=selected.getBoundingClientRect();hideGuides();return true;}" +
    "function applyNudgeVisual(){setTranslate(selected,nudgeDx,nudgeDy,nudgeBase);" +
    "/* Handles from cached geometry: no layout read per frame," +
    "   so a held arrow glides instead of stuttering. */" +
    "if(nudgeRect){var ldx=nudgeDx-nudgeStartDx,ldy=nudgeDy-nudgeStartDy;" +
    "var mm=nudgeMat||[1,0,0,1];" +
    "var ox=mm[0]*ldx+mm[2]*ldy,oy=mm[1]*ldx+mm[3]*ldy;" +
    "placeHandles({left:nudgeRect.left+ox,top:nudgeRect.top+oy," +
    "right:nudgeRect.right+ox,bottom:nudgeRect.bottom+oy," +
    "width:nudgeRect.width,height:nudgeRect.height});}" +
    "else placeHandles();}" +
    "function armNudgeSafety(){var now=nowMs();" +
    "if(nudgeTimer&&now-nudgeSafetyAt<400)return;nudgeSafetyAt=now;" +
    "if(nudgeTimer)clearTimeout(nudgeTimer);" +
    "nudgeTimer=setTimeout(flushNudge,900);}" +
    "/* A tap is exactly one 5/50px step, however long the" +
    "   finger stays down for a normal press: glide velocity" +
    "   only starts after a real continuous hold of 320ms." +
    "   Three quick presses therefore move exactly 15px, with" +
    "   no accumulation, no floating and no inertia. Only a" +
    "   deliberate hold glides, ramping to full speed over" +
    "   the next 180ms. */" +
    "var NUDGE_GLIDE_DELAY=320;" +
    "function nudgeTick(ts){nudgeLoop=null;" +
    "if(!selected||!nudgeEl||!Object.keys(nudgeHeld).length)return;" +
    "/* Lost-keyup guard: once repeats flow, 300ms of silence" +
    "   means release happened unseen; stop dead, no glide-on. */" +
    "if(nudgeRepeatSeen&&nowMs()-nudgeLastSeen>300){flushNudge();return;}" +
    "var now=(typeof ts==='number'&&ts)?ts:nowMs();" +
    "var dt=Math.min(50,Math.max(0,now-nudgeLastTick));nudgeLastTick=now;" +
    "var heldMs=Math.max(0,now-nudgeHoldStart);" +
    "if(heldMs<NUDGE_GLIDE_DELAY){nudgeLastTick=now;" +
    "nudgeLoop=window.requestAnimationFrame?requestAnimationFrame(nudgeTick):" +
    "setTimeout(function(){nudgeTick(nowMs());},16);return;}" +
    "/* Latest arrow wins, single axis only: two held arrows" +
    "   never combine into unwanted diagonal drift. */" +
    "var topKey=nudgeStack[nudgeStack.length-1];" +
    "var vx=topKey?NUDGE_DIRS[topKey][0]:0,vy=topKey?NUDGE_DIRS[topKey][1]:0;" +
    "if((vx||vy)&&dt>0){var len=Math.sqrt(vx*vx+vy*vy);" +
    "var ramp=Math.min(1,(heldMs-NUDGE_GLIDE_DELAY)/180);ramp=ramp*ramp*(3-2*ramp);" +
    "var speed=(nudgeShift?1100:280)*(0.45+0.55*ramp);" +
    "var loc=screenToLocal(vx/len*speed*dt/1000,vy/len*speed*dt/1000);" +
    "nudgeDx+=loc[0];nudgeDy+=loc[1];" +
    "applyNudgeVisual();}" +
    "nudgeLoop=window.requestAnimationFrame?requestAnimationFrame(nudgeTick):" +
    "setTimeout(function(){nudgeTick(nowMs());},16);}" +
    "function startNudgeHold(key,shift,repeat){if(!NUDGE_DIRS[key]||!selected||drag)return false;" +
    "nudgeLastSeen=nowMs();if(repeat)nudgeRepeatSeen=true;" +
    "/* Queued repeat after keyup must not restart the glide:" +
    "   repeats only heartbeat a live hold. */" +
    "if(repeat&&!nudgeHeld[key])return true;" +
    "ensureNudge();nudgeShift=!!shift;armNudgeSafety();" +
    "if(nudgeHeld[key])return true; /* key repeat: loop drives it */" +
    "var first=!Object.keys(nudgeHeld).length;" +
    "nudgeHeld[key]=true;nudgeStack.push(key);" +
    "var step=shift?50:5;" +
    "var sloc=screenToLocal(NUDGE_DIRS[key][0]*step,NUDGE_DIRS[key][1]*step);" +
    "nudgeDx+=sloc[0];nudgeDy+=sloc[1];" +
    "applyNudgeVisual();" +
    "if(first){nudgeHoldStart=nowMs();nudgeLastTick=nudgeHoldStart;" +
    "postNudgeActive(true);" +
    "if(nudgeLoop==null)nudgeLoop=window.requestAnimationFrame?" +
    "requestAnimationFrame(nudgeTick):" +
    "setTimeout(function(){nudgeTick(nowMs());},16);}" +
    "return true;}" +
    "function endNudgeHold(key){if(key){delete nudgeHeld[key];" +
    "nudgeStack=nudgeStack.filter(function(k){return k!==key;});}" +
    "else{nudgeHeld={};nudgeStack=[];}" +
    "if(!Object.keys(nudgeHeld).length)flushNudge();}" +
    "window.addEventListener('message',function(e){var d=e.data||{};" +
    "if(d.type==='ps-nudge')startNudgeHold(d.key,!!d.shift,!!d.repeat);" +
    "else if(d.type==='ps-nudge-end')endNudgeHold(d.key||null);" +
    "else if(d.type==='ps-layers-request')postLayers(d.slideIndex||0);" +
    "else if(d.type==='ps-select-layer'){var layerEl=locateAddress(d.address);" +
    "if(layerEl){flushNudge();highlightLayer(null);select(layerEl);}}" +
    "else if(d.type==='ps-highlight-layer')" +
    "highlightLayer(d.address?locateAddress(d.address):null);" +
    "else if(d.type==='ps-reorder-layer')reorderLayer(d);" +
    "else if(d.type==='ps-goto'){flushNudge();select(null);" +
    "highlightLayer(null);var gotoIndex=d.index||0;" +
    "setTimeout(function(){postLayers(gotoIndex);},60);}});" +
    "setTimeout(function(){postLayers(" +
    "typeof window.__PS_START__==='number'?window.__PS_START__:0);},0);" +
    "window.addEventListener('blur',function(){endNudgeHold(null);});" +
    "window.addEventListener('keydown',function(e){" +
    "/* Focus lives inside this iframe after clicking an element," +
    "   so the parent editor never sees Ctrl+Z / Ctrl+Y. Forward" +
    "   history keys to the parent, which owns the undo stack" +
    "   for drag, resize, nudge, text edit and AI edit alike." +
    "   While actually typing in a text edit, native undo wins." +
    "   Match the PHYSICAL key (e.code), not e.key: on a Hebrew" +
    "   keyboard layout Ctrl+Z reports e.key='ז' and Ctrl+Y" +
    "   reports 'ט', so a /^[zy]$/ test on e.key silently never" +
    "   fires and undo looks dead. */" +
    "var hk=e.code==='KeyZ'?'z':e.code==='KeyY'?'y':" +
    "(/^[zy]$/i.test(e.key||'')?e.key.toLowerCase():'');" +
    "if((e.ctrlKey||e.metaKey)&&!e.altKey&&hk){" +
    "var ae0=document.activeElement;" +
    "var typing=ae0&&(ae0.isContentEditable||(ae0.closest&&ae0.closest('[contenteditable]')));" +
    "if(!typing){e.preventDefault();e.stopPropagation();flushNudge();" +
    "try{parent.postMessage({type:'ps-history'," +
    "redo:hk==='y'||!!e.shiftKey},'*');}catch(err){}return;}}" +
    "if(e.key==='Escape'){if(drag){e.preventDefault();e.stopPropagation();endDrag(false);}" +
    "else if(selected)select(null);return;}" +
    "/* Arrow keys nudge the selected element: 5px per press," +
    "   Shift+arrow 50px (ten presses). A tap is exactly one" +
    "   step; only a continuous 320ms+ hold glides. Key-repeat" +
    "   events are ignored, the glide loop drives the movement," +
    "   and the whole hold saves once on release. Physical" +
    "   direction (right arrow moves right) even in RTL. Never" +
    "   while editing text, where arrows move the caret. */" +
    "if(e.key==='Shift'){nudgeShift=true;return;}" +
    "if(!selected||drag)return;" +
    "if(e.ctrlKey||e.metaKey||e.altKey)return;" +
    "if(!/^Arrow/.test(e.key))return;" +
    "var ae=document.activeElement;" +
    "if(ae&&(ae.isContentEditable||(ae.closest&&ae.closest('[contenteditable]'))))return;" +
    "if(e.target&&e.target.closest&&e.target.closest('[contenteditable]'))return;" +
    "e.preventDefault();e.stopPropagation();" +
    "startNudgeHold(e.key,!!e.shiftKey,!!e.repeat);},true);" +
    "window.addEventListener('keyup',function(e){" +
    "if(e.key==='Shift')nudgeShift=false;" +
    "if(/^Arrow/.test(e.key))endNudgeHold(e.key);},true);" +
    "window.addEventListener('resize',function(){placeHandles();});" +
    "setInterval(function(){if(selected&&!drag&&!nudgeEl)placeHandles();},800);" +
    "})();<\/script>";
  PS.scratchEditBridgeHtml = function () { return DRAG_STYLE + DRAG_BRIDGE + EDIT_STYLE + EDIT_BRIDGE; };

  /* Thumbnail previews used to reload the ENTIRE deck HTML into
     a fresh iframe after every nudge/drag save: parsing MBs of
     embedded illustrations on the main thread, flickering the
     rail and delaying the next arrow hold. Instead the existing
     thumbnail iframe gets a tiny bridge and the parent posts the
     same element address + transform; the preview moves the one
     element, transform-only, with no reload and no re-render. */
  var THUMB_BRIDGE = "<script data-ps-thumb-bridge>(function(){" +
    "function slides(){return [].slice.call(" +
    "document.querySelectorAll('section.slide,[data-slide]')).filter(function(s){var p=s.parentElement;while(p){if(p.matches&&p.matches('section.slide,[data-slide]'))return false;p=p.parentElement;}return true;});}" +
    "function locate(addr){var sec=slides()[addr.slideIndex];if(!sec)return null;" +
    "var el=sec,path=addr.path||[];" +
    "for(var i=0;i<path.length;i++){el=el&&el.children[path[i]];if(!el)break;}" +
    "var tag=String(addr.tag||'').toUpperCase();" +
    "if(!el||el===sec||el.tagName!==tag){" +
    "el=sec.querySelectorAll(tag)[addr.occurrence||0]||null;}" +
    "return el;}" +
    "window.addEventListener('message',function(e){var d=e.data||{};" +
    "if(d.type!=='ps-thumb-transform')return;var el=locate(d);" +
    "if(!el){try{parent.postMessage({type:'ps-thumb-transform-done'," +
    "token:d.token,ok:false,slideIndex:d.slideIndex},'*');}catch(err){}return;}" +
    "if(d.transform)el.style.transform=d.transform;" +
    "if(d.width){el.style.width=d.width;el.style.maxWidth='none';}" +
    "if(d.height)el.style.height=d.height;" +
    "(d.freeze||[]).forEach(function(a){var f=locate({slideIndex:d.slideIndex," +
    "path:a.path,tag:a.tag,occurrence:a.occurrence});if(!f)return;" +
    "f.style.animation='none';" +
    "if(a.transform&&f!==el)f.style.transform=a.transform;});" +
    "try{parent.postMessage({type:'ps-thumb-transform-done',token:d.token," +
    "ok:true,slideIndex:d.slideIndex},'*');}catch(err){}});" +
    "})();<\/script>";
  PS.scratchThumbBridgeHtml = function () { return THUMB_BRIDGE; };

  function decodeEntities(t) {
    return String(t || "")
      .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); })
      .replace(/&amp;/gi, "&");
  }
  function escapeHtml(t) {
    return String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }
  function normText(t) {
    return decodeEntities(String(t || "").replace(/<[^>]*>/g, " "))
      .replace(/\s+/g, " ").trim();
  }

  /* Minimal tag tree with inner-content offsets, enough to locate
     one element by child-index path and replace only its text,
     leaving every other byte of the model's design untouched. */
  function parseTagTree(html) {
    var VOID = { area:1, base:1, br:1, col:1, embed:1, hr:1, img:1,
      input:1, link:1, meta:1, param:1, source:1, track:1, wbr:1,
      path:1, circle:1, rect:1, line:1, polyline:1, polygon:1,
      ellipse:1, use:1, stop:1 };
    var root = { tag: "#root", attrs: "", children: [], parent: null,
      tagStart: 0, tagEnd: 0, outerEnd: html.length,
      innerStart: 0, innerEnd: html.length };
    var stack = [root];
    var re = /<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][\w:-]*(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*?)?\/?>/g;
    var m;
    while ((m = re.exec(html)) !== null) {
      var tagText = m[0];
      if (tagText.charAt(1) === "!") continue;
      var nameMatch = tagText.match(/^<\/?([a-zA-Z][\w:-]*)/);
      if (!nameMatch) continue;
      var name = nameMatch[1].toLowerCase();
      var isClose = tagText.charAt(1) === "/";
      if (isClose) {
        for (var i = stack.length - 1; i > 0; i--) {
          if (stack[i].tag === name) {
            stack[i].innerEnd = m.index;
            stack[i].outerEnd = m.index + tagText.length;
            stack.length = i;
            break;
          }
        }
        continue;
      }
      var node = { tag: name, attrs: tagText, children: [],
        parent: stack[stack.length - 1],
        tagStart: m.index, tagEnd: m.index + tagText.length,
        outerEnd: m.index + tagText.length,
        innerStart: m.index + tagText.length, innerEnd: m.index + tagText.length };
      stack[stack.length - 1].children.push(node);
      var selfClose = /\/>$/.test(tagText) || VOID[name];
      if (selfClose) continue;
      if (name === "script" || name === "style" ||
          name === "textarea" || name === "title") {
        var closeAt = html.toLowerCase().indexOf("</" + name, re.lastIndex);
        if (closeAt < 0) {
          node.innerEnd = html.length; node.outerEnd = html.length; break;
        }
        node.innerEnd = closeAt;
        var gt = html.indexOf(">", closeAt);
        node.outerEnd = gt >= 0 ? gt + 1 : html.length;
        re.lastIndex = node.outerEnd;
        continue;
      }
      stack.push(node);
    }
    return root;
  }
  function collectSlides(node, out) {
    node.children.forEach(function (child) {
      if (child.tag === "section") {
        var cls = child.attrs.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
        if (/\bdata-slide\b/i.test(child.attrs) ||
            (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
          out.push(child);
      }
      collectSlides(child, out);
    });
    return out;
  }
  function collectByTag(node, tag, out) {
    node.children.forEach(function (child) {
      if (child.tag === tag) out.push(child);
      collectByTag(child, tag, out);
    });
    return out;
  }

  /* ---------- scoped AI edit: one element or one slide ----------
     A simple edit ("replace the heart on the opening slide")
     used to send and return the WHOLE deck, so local Codex spent
     minutes re-emitting slides nobody asked to change, and could
     quietly change them. Scoped editing extracts exactly the
     selected/mentioned element (or, failing that, the one slide),
     sends it with minimal context (deck title, slide heading,
     parent chain, only the CSS rules that match it), asks for
     only that fragment back, and splices it into the saved HTML
     at the exact byte range it came from. Everything outside the
     fragment stays byte-for-byte identical: no finalize pass, no
     global contrast fix, no illustration refill elsewhere. */
  function nodeOuter(src, node) {
    return src.slice(node.tagStart, node.outerEnd);
  }
  function attrOf(node, name) {
    var m = String(node && node.attrs || "").match(new RegExp(
      "\\s" + name + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", "i"));
    return m ? m[2] : "";
  }
  function classListOf(node) {
    return attrOf(node, "class").split(/\s+/).filter(Boolean);
  }
  function addressForNode(slides, slide, node) {
    var path = [], n = node;
    while (n && n !== slide) {
      if (!n.parent) return null;
      path.unshift(n.parent.children.indexOf(n));
      n = n.parent;
    }
    if (n !== slide) return null;
    var same = collectByTag(slide, node.tag, []);
    return { slideIndex: slides.indexOf(slide), path: path,
      tag: node.tag.toUpperCase(), occurrence: same.indexOf(node) };
  }
  function locateScratchAddress(src, address) {
    if (!address) return null;
    var root = parseTagTree(src);
    var slides = collectSlides(root, []);
    var slide = slides[address.slideIndex];
    if (!slide) return null;
    var target = slide;
    var path = Array.isArray(address.path) ? address.path : [];
    for (var i = 0; i < path.length; i++) {
      target = target && target.children[path[i]];
      if (!target) break;
    }
    var tag = String(address.tag || "").toLowerCase();
    if (!target || target === slide || (tag && target.tag !== tag)) {
      var candidates = tag ? collectByTag(slide, tag, []) : [];
      target = candidates[address.occurrence || 0] || null;
    }
    if (!target || target === slide) return null;
    return { root: root, slides: slides, slide: slide, target: target,
      address: addressForNode(slides, slide, target) };
  }
  function scratchNodeDescriptor(src, node) {
    if (!node) return null;
    var text = normText(src.slice(node.innerStart, node.innerEnd));
    return { tag: node.tag.toUpperCase(), id: attrOf(node, "id"),
      className: classListOf(node).filter(function (c) {
        return c.indexOf("ps-drag-") !== 0 && c !== "ps-editing" &&
          c !== "ps-edit-hover";
      }).join(" "),
      alt: attrOf(node, "alt"),
      label: attrOf(node, "aria-label") || attrOf(node, "data-name") ||
        attrOf(node, "title"),
      text: text.slice(0, 80) };
  }
  function descriptorLabel(d) {
    if (!d) return "אלמנט";
    var name = d.alt || d.label || d.id ||
      (d.className ? d.className.split(/\s+/)[0] : "") ||
      (d.text ? d.text.slice(0, 32) : "");
    return name ? d.tag.toLowerCase() + " (" + name + ")" : d.tag.toLowerCase();
  }
  PS.scratchElementDescriptor = function (html, address) {
    var found = locateScratchAddress(String(html || ""), address);
    return found ? scratchNodeDescriptor(String(html), found.target) : null;
  };

  /* Only the CSS that can affect the fragment: rules matching its
     classes/ids/tags (plus ancestors and the slide), :root vars,
     and the @keyframes those rules reference. The rest of the
     deck stylesheet never leaves the studio. */
  function splitCssRules(css) {
    var rules = [], i = 0, n = css.length;
    while (i < n) {
      while (i < n && /\s/.test(css[i])) i++;
      if (i >= n) break;
      var start = i, depth = 0, seenBrace = false;
      while (i < n) {
        var c = css[i];
        if (c === "{") { depth++; seenBrace = true; }
        else if (c === "}") {
          depth--;
          if (seenBrace && depth === 0) { i++; break; }
        } else if (c === ";" && !seenBrace) { i++; break; }
        i++;
      }
      var text = css.slice(start, i).trim();
      if (text) rules.push(text);
    }
    return rules;
  }
  function cssRuleParts(rule) {
    var open = rule.indexOf("{");
    if (open < 0) return { prelude: rule.trim(), body: "" };
    return { prelude: rule.slice(0, open).trim(),
      body: rule.slice(open + 1, rule.lastIndexOf("}")) };
  }
  PS.scratchRelevantCss = function (html, fragmentHtml, extraHtml) {
    var src = String(html || "");
    var probe = String(fragmentHtml || "") + "\n" + String(extraHtml || "");
    var classes = {}, ids = {}, tags = {};
    var m;
    var classRe = /\bclass\s*=\s*(["'])([\s\S]*?)\1/gi;
    while ((m = classRe.exec(probe)) !== null)
      m[2].split(/\s+/).forEach(function (c) { if (c) classes[c] = 1; });
    var idRe = /\bid\s*=\s*(["'])([\s\S]*?)\1/gi;
    while ((m = idRe.exec(probe)) !== null) if (m[2]) ids[m[2]] = 1;
    var tagRe = /<([a-zA-Z][\w:-]*)\b/g;
    while ((m = tagRe.exec(probe)) !== null) tags[m[1].toLowerCase()] = 1;
    classes.slide = 1; tags.section = 1;
    function selectorRelevant(sel) {
      sel = sel.trim();
      if (!sel) return false;
      if (/^(:root|html|body|\*)$/.test(sel)) return true;
      var cm, found = false;
      var cre = /\.(-?[_a-zA-Z][\w-]*)/g;
      while ((cm = cre.exec(sel)) !== null)
        if (classes[cm[1]]) found = true;
      var ire = /#([\w-]+)/g;
      while ((cm = ire.exec(sel)) !== null)
        if (ids[cm[1]]) found = true;
      if (found) return true;
      /* bare tag selectors for tags inside the fragment */
      var parts = sel.split(/[\s>+~]+/);
      return parts.some(function (p) {
        var tm = p.match(/^([a-zA-Z][\w-]*)/);
        return !!(tm && tags[tm[1].toLowerCase()] &&
          !/[.#]/.test(p));
      });
    }
    function filterRules(css, animNames) {
      var kept = [];
      splitCssRules(css).forEach(function (rule) {
        var parts = cssRuleParts(rule);
        var pre = parts.prelude;
        if (/^@(-webkit-)?keyframes\b/i.test(pre)) return; /* pass 2 */
        if (/^@(media|supports|layer)\b/i.test(pre)) {
          var inner = filterRules(parts.body, animNames);
          if (inner.length) kept.push(pre + "{" + inner.join("\n") + "}");
          return;
        }
        if (/^@font-face\b/i.test(pre)) { kept.push(rule); return; }
        if (pre.charAt(0) === "@") return;
        var sels = pre.split(",");
        if (!sels.some(selectorRelevant)) return;
        kept.push(rule);
        var decls = parseDecls(parts.body);
        ["animation", "animation-name"].forEach(function (prop) {
          String(decls[prop] || "").split(/[\s,]+/).forEach(function (w) {
            if (/^-?[_a-zA-Z][\w-]*$/.test(w) &&
                !/^(none|ease|linear|infinite|both|forwards|backwards|alternate|running|paused|normal|reverse)$/.test(w))
              animNames[w] = 1;
          });
        });
      });
      return kept;
    }
    var styleBodies = [];
    (function walk(node) {
      node.children.forEach(function (child) {
        if (child.tag === "style" &&
            !/data-ps-(guard|edit-style|drag-style)/.test(child.attrs))
          styleBodies.push(src.slice(child.innerStart, child.innerEnd));
        walk(child);
      });
    })(parseTagTree(src));
    var animNames = {};
    var inlineAnim = probe.match(/animation(?:-name)?\s*:\s*([^;"']+)/gi) || [];
    inlineAnim.forEach(function (decl) {
      decl.replace(/^[^:]*:/, "").split(/[\s,]+/).forEach(function (w) {
        if (/^-?[_a-zA-Z][\w-]*$/.test(w)) animNames[w] = 1;
      });
    });
    var kept = [];
    styleBodies.forEach(function (css) {
      kept = kept.concat(filterRules(
        css.replace(/\/\*[\s\S]*?\*\//g, ""), animNames));
    });
    /* pass 2: keyframes referenced by kept rules / inline style */
    styleBodies.forEach(function (css) {
      splitCssRules(css.replace(/\/\*[\s\S]*?\*\//g, ""))
        .forEach(function (rule) {
          var km = rule.match(/^@(?:-webkit-)?keyframes\s+([\w-]+)/i);
          if (km && animNames[km[1]]) kept.push(rule);
        });
    });
    return kept.join("\n");
  };

  /* Merge layout-critical attributes of the original element into
     the model's replacement, so a returned fragment that forgot
     its positioning class / step / size cannot break the slide.
     New values win where the model actually set them. */
  function mergeOpeningAttrs(originalNode, replacementHtml) {
    var root = parseTagTree(replacementHtml);
    var main = null;
    root.children.forEach(function (child) {
      if (!main && child.tag !== "style") main = child;
    });
    if (!main) return replacementHtml;
    var opening = replacementHtml.slice(main.tagStart, main.tagEnd);
    function setAttr(tag, name, value) {
      var re = new RegExp("\\s" + name + "\\s*=\\s*([\"'])[\\s\\S]*?\\1", "i");
      var safe = String(value).replace(/"/g, "&quot;");
      if (re.test(tag)) return tag.replace(re, " " + name + '="' + safe + '"');
      return tag.replace(/\s*\/?>$/,
        " " + name + '="' + safe + '"' + (tag.endsWith("/>") ? "/>" : ">"));
    }
    var origClasses = classListOf(originalNode);
    var newClasses = classListOf(main);
    var mergedClasses = origClasses.slice();
    newClasses.forEach(function (c) {
      if (mergedClasses.indexOf(c) < 0) mergedClasses.push(c);
    });
    if (mergedClasses.length)
      opening = setAttr(opening, "class", mergedClasses.join(" "));
    ["id", "data-slide", "data-step", "role", "aria-label", "alt",
     "width", "height"].concat(main.tag === "svg" ? ["viewBox"] : [])
      .forEach(function (name) {
      var orig = attrOf(originalNode, name);
      if (orig && !attrOf(main, name)) opening = setAttr(opening, name, orig);
    });
    if (originalNode.tag === "section" &&
        mergedClasses.indexOf("slide") < 0)
      opening = setAttr(opening, "class",
        mergedClasses.concat(["slide"]).join(" "));
    var origStyle = attrOf(originalNode, "style");
    var newStyle = attrOf(main, "style");
    if (origStyle && newStyle) {
      var decls = parseDecls(origStyle);
      var over = parseDecls(newStyle);
      Object.keys(over).forEach(function (k) { decls[k] = over[k]; });
      opening = setAttr(opening, "style", Object.keys(decls).map(
        function (k) { return k + ":" + decls[k]; }).join(";"));
    } else if (origStyle && !newStyle) {
      opening = setAttr(opening, "style", origStyle);
    }
    return replacementHtml.slice(0, main.tagStart) + opening +
      replacementHtml.slice(main.tagEnd);
  }

  /* Extract exactly one replacement element from model output.
     Accepts a bare fragment (the scoped contract), a lone
     <style> + element, or, as a safety net, a full slide/deck
     from which the addressed element is lifted. Anything else is
     invalid and the edit is rejected, deck untouched. */
  PS.extractScratchElementReplacement = function (text, address) {
    var raw = String(text || "").replace(/```(?:html)?/gi, "").trim();
    if (!raw) return "";
    var doc = PS.extractHtmlDocument(raw);
    if (doc) {
      var found = locateScratchAddress(doc, address);
      if (found) return nodeOuter(doc, found.target);
      /* a lone returned slide: address is relative to it */
      var rel = Object.assign({}, address, { slideIndex: 0 });
      found = locateScratchAddress(doc, rel);
      return found ? nodeOuter(doc, found.target) : "";
    }
    var root = parseTagTree(raw);
    var slides = collectSlides(root, []);
    if (slides.length === 1) {
      var rel2 = Object.assign({}, address, { slideIndex: 0 });
      var inSlide = locateScratchAddress(raw, rel2);
      if (inSlide) return nodeOuter(raw, inSlide.target);
    }
    if (slides.length > 1) return "";
    var elements = root.children.filter(function (c) {
      return c.tag !== "script";
    });
    var main = elements.filter(function (c) { return c.tag !== "style"; });
    if (main.length !== 1) return "";
    if (main[0].tag === "section") return "";
    return raw.slice(elements[0].tagStart,
      elements[elements.length - 1].outerEnd).trim();
  };
  PS.extractScratchSlideReplacement = function (text, slideIndex,
      originalCount) {
    var raw = String(text || "").replace(/```(?:html)?/gi, "").trim();
    if (!raw) return "";
    var root = parseTagTree(raw);
    var slides = collectSlides(root, []);
    if (slides.length === 1) return nodeOuter(raw, slides[0]);
    if (slides.length === originalCount && slides[slideIndex])
      return nodeOuter(raw, slides[slideIndex]);
    return "";
  };

  /* Surgical splice: replace exactly the addressed element's byte
     range. Prefix and suffix of the deck are returned untouched,
     so the rest of the deck is byte-for-byte identical. */
  PS.replaceScratchElementHtml = function (html, address, replacement) {
    var src = String(html || "");
    var found = locateScratchAddress(src, address);
    if (!found || !replacement) return null;
    var clean = PS.sanitizeScratchHtml(String(replacement)).html.trim();
    if (!clean) return null;
    clean = mergeOpeningAttrs(found.target, clean);
    return src.slice(0, found.target.tagStart) + clean +
      src.slice(found.target.outerEnd);
  };
  PS.replaceScratchSlideHtml = function (html, slideIndex, replacement) {
    var src = String(html || "");
    var root = parseTagTree(src);
    var slides = collectSlides(root, []);
    var slide = slides[slideIndex];
    if (!slide || !replacement) return null;
    var clean = PS.sanitizeScratchHtml(String(replacement)).html.trim();
    if (!clean) return null;
    clean = mergeOpeningAttrs(slide, clean);
    return src.slice(0, slide.tagStart) + clean +
      src.slice(slide.outerEnd);
  };
  PS.scratchSlideHtml = function (html, slideIndex) {
    var src = String(html || "");
    var slides = collectSlides(parseTagTree(src), []);
    return slides[slideIndex] ? nodeOuter(src, slides[slideIndex]) : "";
  };
  PS.scratchElementHtml = function (html, address) {
    var src = String(html || "");
    var found = locateScratchAddress(src, address);
    return found ? nodeOuter(src, found.target) : "";
  };

  /* Apply one direct text edit to the saved deck HTML. The address
     is verified against the old text; if the deck's own JS moved
     nodes around, fall back to the nth identical candidate. */
  PS.applyScratchTextEdit = function (html, edit) {
    if (!html || !edit || typeof edit.newText !== "string") return null;
    var src = String(html);
    var root = parseTagTree(src);
    var slides = collectSlides(root, []);
    var slide = slides[edit.slideIndex];
    if (!slide) return null;
    var target = slide;
    var path = Array.isArray(edit.path) ? edit.path : [];
    for (var i = 0; i < path.length; i++) {
      target = target && target.children[path[i]];
      if (!target) break;
    }
    function nodeText(node) {
      return normText(src.slice(node.innerStart, node.innerEnd));
    }
    var oldNorm = normText(edit.oldText || "");
    if (!target || target === slide || nodeText(target) !== oldNorm) {
      var tag = String(edit.tag || "").toLowerCase();
      var candidates = collectByTag(slide, tag, []).filter(function (n) {
        return nodeText(n) === oldNorm;
      });
      target = candidates[edit.occurrence || 0] || candidates[0] || null;
      if (!target) return null;
    }
    var replacement = escapeHtml(edit.newText.trim()).replace(/\n/g, "<br>");
    return src.slice(0, target.innerStart) + replacement +
      src.slice(target.innerEnd);
  };

  /* Apply a drag/resize/nudge of a non-text element to the saved
     HTML: merge translate + explicit size into that element's
     inline style only. Everything else stays byte-identical.
     edit.freeze lists elements (the moved element or an ancestor)
     whose running CSS animation was frozen so the user could
     place the element; animation:none is saved on them, or the
     animation would override the new position in the presenter. */
  PS.applyScratchElementTransform = function (html, edit) {
    if (!html || !edit) return null;
    function setProp(css, prop, value) {
      var re = new RegExp("(^|;)\\s*" + prop + "\\s*:[^;]*", "i");
      css = css.replace(re, "$1");
      if (value) css = css.replace(/;?\s*$/, ";") + prop + ":" + value + ";";
      return css.replace(/^;/, "");
    }
    function locate(src, addr) {
      var root = parseTagTree(src);
      var slides = collectSlides(root, []);
      var slide = slides[addr.slideIndex];
      if (!slide) return null;
      var target = slide;
      var path = Array.isArray(addr.path) ? addr.path : [];
      for (var i = 0; i < path.length; i++) {
        target = target && target.children[path[i]];
        if (!target) break;
      }
      var tag = String(addr.tag || "").toLowerCase();
      if (!target || target === slide || target.tag !== tag) {
        var candidates = collectByTag(slide, tag, []);
        target = candidates[addr.occurrence || 0] || null;
      }
      return target;
    }
    function applyProps(src, addr, props) {
      var target = locate(src, addr);
      if (!target) return null;
      var opening = src.slice(target.tagStart, target.tagEnd);
      var styleMatch = opening.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
      var style = styleMatch ? styleMatch[2] : "";
      props.forEach(function (p) { style = setProp(style, p[0], p[1]); });
      var newOpening;
      if (styleMatch) {
        newOpening = opening.replace(/\sstyle\s*=\s*(["'])[\s\S]*?\1/i,
          ' style="' + style.replace(/"/g, "&quot;") + '"');
      } else {
        newOpening = opening.replace(/\s*\/?>$/,
          ' style="' + style.replace(/"/g, "&quot;") + '"' +
          (opening.endsWith("/>") ? "/>" : ">"));
      }
      return src.slice(0, target.tagStart) + newOpening +
        src.slice(target.tagEnd);
    }
    var src = String(html);
    var target = locate(src, edit);
    if (!target) return null;
    var opening = src.slice(target.tagStart, target.tagEnd);
    var styleMatch = opening.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
    var style = styleMatch ? styleMatch[2] : "";
    var dx = Math.round(parseFloat(edit.dx) || 0);
    var dy = Math.round(parseFloat(edit.dy) || 0);
    var existing = (style.match(/transform\s*:\s*([^;]*)/i) || [])[1] || "";
    var rest = existing.replace(/translate\([^)]*\)/i, "").trim();
    /* The bridge posts the full transform (drag delta prepended
       to the element's computed class transform). Saving only
       translate(dx,dy) would override class centering/scale in
       the presenter and break the slide exactly as the drag
       used to. Accept only transform functions, nothing else. */
    var full = String(edit.transform || "");
    var safeFull = full && /^[a-zA-Z0-9\s.,()%+-]+$/.test(full) &&
      !/url|expression/i.test(full) ? full : "";
    var props = [["transform", safeFull ||
      "translate(" + dx + "px," + dy + "px)" + (rest ? " " + rest : "")]];
    if (edit.width) {
      props.push(["width", edit.width]);
      props.push(["max-width", "none"]);
    }
    if (edit.height) props.push(["height", edit.height]);
    src = applyProps(src, edit, props);
    if (!src) return null;
    var freeze = Array.isArray(edit.freeze) ? edit.freeze.slice(0, 8) : [];
    freeze.forEach(function (addr) {
      if (!addr || !addr.tag) return;
      var fprops = [["animation", "none"]];
      var pin = String(addr.transform || "");
      var sameEl = JSON.stringify(addr.path || []) ===
        JSON.stringify(edit.path || []);
      if (pin && !sameEl && /^[a-zA-Z0-9\s.,()%+-]+$/.test(pin))
        fprops.push(["transform", pin]);
      var next = applyProps(src, {
        slideIndex: edit.slideIndex, path: addr.path,
        tag: addr.tag, occurrence: addr.occurrence
      }, fprops);
      if (next) src = next;
    });
    return src;
  };

  /* Persist a manual layer reorder from the layers panel.
     mode "dom": siblings swap document order by cutting the
     element's exact byte range and inserting it before/after
     the target sibling; every other byte is untouched.
     mode "z": layers from different parents got explicit
     z-index (and position:relative where static) in the new
     stack order; only those opening tags change. A sibling
     reorder after explicit z-index exists in the stack carries
     both: assignments are applied first, while the pre-move
     addresses still match, then the DOM cut is re-parsed and
     applied, so neither half can strand the layer at its old
     z. Addresses must match exactly by path, never by
     occurrence fallback, so a reorder can never move the
     wrong element. */
  PS.applyScratchLayerReorder = function (html, edit) {
    if (!html || !edit) return null;
    var src = String(html);
    /* One parse for every address: locating each element in its
       own tree made the same-parent check compare nodes from
       different parses and always fail. Exact path only, no
       occurrence fallback, so the wrong element never moves. */
    function exactIn(text) {
      var root = parseTagTree(text);
      var slides = collectSlides(root, []);
      return function (address) {
        if (!address) return null;
        var slide = slides[address.slideIndex];
        if (!slide) return null;
        var target = slide;
        var path = Array.isArray(address.path) ? address.path : [];
        for (var i = 0; i < path.length; i++) {
          target = target && target.children[path[i]];
          if (!target) return null;
        }
        var tag = String(address.tag || "").toLowerCase();
        if (!target || target === slide || (tag && target.tag !== tag))
          return null;
        return target;
      };
    }
    function applyZ(text, assignments) {
      var exact = exactIn(text);
      function setProp(css, prop, value) {
        var re = new RegExp("(^|;)\\s*" + prop + "\\s*:[^;]*", "i");
        css = css.replace(re, "$1");
        if (value)
          css = css.replace(/;?\s*$/, ";") + prop + ":" + value + ";";
        return css.replace(/^;/, "");
      }
      var edits = [];
      assignments.slice(0, 200).forEach(function (a) {
        if (!a || !a.address || !isFinite(parseInt(a.zIndex, 10))) return;
        var node = exact(a.address);
        if (node) edits.push({ node: node, assignment: a });
      });
      if (!edits.length) return null;
      /* Opening-tag edits back to front, so byte offsets of the
         edits still to apply never shift. */
      edits.sort(function (x, y) { return y.node.tagStart - x.node.tagStart; });
      edits.forEach(function (e) {
        var opening = text.slice(e.node.tagStart, e.node.tagEnd);
        var styleMatch = opening.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
        var style = styleMatch ? styleMatch[2] : "";
        style = setProp(style, "z-index",
          String(parseInt(e.assignment.zIndex, 10)));
        if (e.assignment.position === "relative")
          style = setProp(style, "position", "relative");
        var newOpening = styleMatch
          ? opening.replace(/\sstyle\s*=\s*(["'])[\s\S]*?\1/i,
              ' style="' + style.replace(/"/g, "&quot;") + '"')
          : opening.replace(/\s*\/?>$/,
              ' style="' + style.replace(/"/g, "&quot;") + '"' +
              (opening.endsWith("/>") ? "/>" : ">"));
        text = text.slice(0, e.node.tagStart) + newOpening +
          text.slice(e.node.tagEnd);
      });
      return text;
    }
    if (edit.mode === "z" && Array.isArray(edit.assignments))
      return applyZ(src, edit.assignments);
    if (edit.mode === "dom") {
      if (Array.isArray(edit.assignments) && edit.assignments.length) {
        src = applyZ(src, edit.assignments);
        if (!src) return null;
      }
      var exact = exactIn(src);
      var from = exact(edit.from), to = exact(edit.to);
      if (!from || !to || from === to) return null;
      if (!from.parent || from.parent !== to.parent) return null;
      var outer = nodeOuter(src, from);
      var insertAt = edit.placement === "front"
        ? to.outerEnd : to.tagStart;
      var cut = src.slice(0, from.tagStart) + src.slice(from.outerEnd);
      if (from.tagStart < insertAt)
        insertAt -= from.outerEnd - from.tagStart;
      return cut.slice(0, insertAt) + outer + cut.slice(insertAt);
    }
    return null;
  };

  /* HTML for display in the editor/presenter iframe, starting at a
     given slide without rebuilding the deck. */
  /* Editor/thumbnail only: every CSS animation sits at its final
     keyframe immediately (delay 0, near-zero duration, fill both,
     pseudo-elements included, so percentage-bar fills drawn with
     ::after are full), transitions are instant so class-gated
     reveals land in their end state, and marked steps are forced
     visible. The bridge alone could not do this: it cannot finish
     an animation that only starts when a class lands later, and
     getAnimations does not reliably reach pseudo-elements. Never
     in presenter or export; finalize strips it if it ever leaks
     into saved HTML. */
  var EDITOR_FINAL_STYLE = "<style data-ps-editor-final>" +
    ".slide *,[data-slide] *,.slide *::before,[data-slide] *::before," +
    ".slide *::after,[data-slide] *::after{" +
    "animation-delay:0s!important;animation-duration:.01ms!important;" +
    "animation-iteration-count:1!important;" +
    "animation-fill-mode:both!important;transition:none!important}" +
    ".slide [data-step],[data-slide] [data-step],.slide .step," +
    "[data-slide] .step,.slide .reveal,[data-slide] .reveal," +
    ".slide [data-reveal],[data-slide] [data-reveal]," +
    ".slide .fragment,[data-slide] .fragment{" +
    "opacity:1!important;visibility:visible!important;" +
    "clip-path:none!important}</style>";

  /* Thumbnail HTML: the SAME deck the stage renders, scripts
     and all slides included, opened at the same slide with the
     same editor-final state. The old preview kept only the
     target slide and stripped every deck script for weight, so
     anything the deck script positions, scales, counts or draws
     (fit-to-screen transform, JS bar heights, counters, canvas
     charts, class-gated layout) and anything CSS sibling /
     nth-child / counter rules derive from the other slides
     rendered differently in the rail than on the stage: a real
     gap between editor and thumbnails. Weight is handled where
     it actually hurt: the parent loads thumbnails one at a time
     after the stage, and embedded media (the megabytes) is
     stripped only from the slides this thumbnail does not show.
     The shown slide is byte-for-byte the stage's slide. */
  function thumbDeckHtml(html, startIndex) {
    var src = String(html || "");
    var spans = slideSpansOf(src);
    if (spans.length < 2) return src;
    var target = Math.max(0, Math.min(spans.length - 1,
      parseInt(startIndex, 10) || 0));
    var out = "", cursor = 0;
    spans.forEach(function (span, i) {
      out += src.slice(cursor, span.start);
      var body = src.slice(span.start, span.end);
      if (i !== target) {
        /* heavy embedded media of slides not shown: the DOM,
           classes and layout boxes stay (scripts and CSS see
           the same deck), only the payload goes */
        body = body
          .replace(/(\b(?:src|poster|href)\s*=\s*")data:[^"]*"/gi, '$1"')
          .replace(/(\b(?:src|poster|href)\s*=\s*')data:[^']*'/gi, "$1'")
          .replace(/url\(\s*(["']?)data:[^)]*\)/gi, "url($1$1)");
      }
      out += body;
      cursor = span.end;
    });
    out += src.slice(cursor);
    return out;
  }
  PS.scratchDisplayHtml = function (deck, startIndex, opts) {
    var html = PS.finalizeScratchHtml(deck.html);
    if (opts && opts.thumb) html = thumbDeckHtml(html, startIndex);
    if (opts && (opts.editable || opts.thumb))
      html = /<\/head\s*>/i.test(html)
        ? html.replace(/<\/head\s*>/i, EDITOR_FINAL_STYLE + "</head>")
        : EDITOR_FINAL_STYLE + html;
    var start = "<script>window.__PS_START__=" +
      Math.max(0, parseInt(startIndex, 10) || 0) + ";" +
      (opts && opts.presenter
        ? "window.__PS_PRESENTER__=true;window.__PS_START_STEP__=" +
          Math.max(0, parseInt(opts.startStep, 10) || 0) + ";"
        : (opts && (opts.editable || opts.thumb)
          ? "window.__PS_EDITOR__=true;" +
            (opts && opts.thumb ? "window.__PS_THUMB__=true;" : "")
          : "")) +
      "<\/script>";
    if (/<body[^>]*>/i.test(html))
      html = html.replace(/<body[^>]*>/i, function (m) { return m + start; });
    else html = start + html;
    /* Editor only: direct text editing bridge. Never in presenter,
       thumbnails or export. */
    if (opts && opts.editable && html.indexOf("data-ps-edit-bridge") < 0) {
      var bridges = DRAG_STYLE + DRAG_BRIDGE + EDIT_STYLE + EDIT_BRIDGE;
      html = /<\/body\s*>/i.test(html)
        ? html.replace(/<\/body\s*>/i, bridges + "</body>")
        : html + bridges;
    }
    /* Thumbnail only: transform-patch bridge so a nudge/drag save
       updates the preview in place instead of reloading it. */
    if (opts && opts.thumb && html.indexOf("data-ps-thumb-bridge") < 0) {
      html = /<\/body\s*>/i.test(html)
        ? html.replace(/<\/body\s*>/i, THUMB_BRIDGE + "</body>")
        : html + THUMB_BRIDGE;
    }
    return html;
  };

  function trimExtraSlides(html, expected) {
    /* remove whole slide sections beyond the expected count,
       respecting nested sections inside a slide */
    var src = String(html);
    var re = /<\/?section\b[^>]*>/gi;
    var m, slideIndex = 0, depth = 0, removing = false;
    var out = "", last = 0;
    while ((m = re.exec(src)) !== null) {
      var tag = m[0];
      var isClose = tag.charAt(1) === "/";
      if (!isClose && depth === 0) {
        var cls = tag.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
        var isSlide = /\bdata-slide\b/i.test(tag) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0);
        if (isSlide) {
          slideIndex++;
          depth = 1;
          removing = slideIndex > expected;
          if (removing) out += src.slice(last, m.index);
          continue;
        }
      } else if (depth > 0) {
        depth += isClose ? -1 : 1;
        if (depth === 0 && removing) {
          last = m.index + tag.length;
          removing = false;
        }
      }
    }
    out += src.slice(last);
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
    deck.creativeSeed = typeof meta.creativeSeed === "number"
      ? meta.creativeSeed : null;
    /* design memory for the next build: what this deck's
       solutions were, so the next one is a new work */
    deck.designFingerprint = PS.designFingerprint
      ? PS.designFingerprint(html, { title: deck.title }) : null;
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

  /* A labelled box instead of a blank hole when an illustration
     cannot be created: the slide still carries the information
     the picture was meant to show (its alt text). */
  function illustrationPlaceholderBox(tag) {
    var alt = imgAttr(tag, "alt").trim() ||
      imgAttr(tag, "data-illustration").trim();
    if (!alt) return "";
    return '<div class="ps-illustration-missing" role="img" ' +
      'aria-label="' + alt.replace(/"/g, "&quot;") + '" ' +
      'style="min-height:180px;display:flex;align-items:center;' +
      'justify-content:center;border:2px dashed currentColor;' +
      'border-radius:16px;padding:24px;text-align:center;' +
      'font-size:20px;line-height:1.5">' +
      alt.replace(/</g, "&lt;") + "</div>";
  }
  PS.illustrationPlaceholderBox = illustrationPlaceholderBox;

  /* Embed a free Wikimedia image as a data URI so it is saved
     inside the deck like Codex/Cloudflare fills and can never be
     stripped as "external" or refilled with a different picture.
     Falls back to the URL (marked data-ps-filled, which sanitize
     preserves) when the fetch fails or the file is huge. */
  function embedRemoteImage(url) {
    if (typeof fetch !== "function" || !/^https?:\/\//i.test(url))
      return Promise.resolve(url);
    var controller = (typeof AbortController !== "undefined")
      ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () { controller.abort(); }, 8000) : null;
    return fetch(url, controller ? { signal: controller.signal } : {})
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok || !res.arrayBuffer) return url;
        var type = (res.headers && res.headers.get &&
          res.headers.get("content-type")) || "image/jpeg";
        if (!/^image\//i.test(type)) return url;
        return res.arrayBuffer().then(function (buf) {
          if (!buf || !buf.byteLength || buf.byteLength > 4 * 1024 * 1024)
            return url;
          var bytes = new Uint8Array(buf), bin = "";
          for (var i = 0; i < bytes.length; i += 0x8000)
            bin += String.fromCharCode.apply(null,
              bytes.subarray(i, i + 0x8000));
          var b64 = typeof btoa === "function" ? btoa(bin)
            : (function () {
                var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" +
                  "abcdefghijklmnopqrstuvwxyz0123456789+/";
                var out64 = "";
                for (var j = 0; j < bin.length; j += 3) {
                  var a = bin.charCodeAt(j);
                  var b = j + 1 < bin.length ? bin.charCodeAt(j + 1) : 0;
                  var c = j + 2 < bin.length ? bin.charCodeAt(j + 2) : 0;
                  out64 += chars[a >> 2] +
                    chars[((a & 3) << 4) | (b >> 4)] +
                    (j + 1 < bin.length
                      ? chars[((b & 15) << 2) | (c >> 6)] : "=") +
                    (j + 2 < bin.length ? chars[c & 63] : "=");
                }
                return out64;
              })();
          return "data:" + type.split(";")[0] + ";base64," + b64;
        });
      })
      .catch(function () { if (timer) clearTimeout(timer); return url; });
  }

  /* Fill ONLY empty <img data-illustration="..."> placeholders.
     Codex local creates the image (user preference, image gen);
     Cloudflare/Wikimedia are failure fallbacks only, never a
     faster-source swap. An img that already has a src is a filled
     illustration saved in the deck: it is kept byte-for-byte and
     never regenerated, on load, refresh or AI edit. Sequential,
     capped, with progress. Failures leave a labelled box, never
     a blank hole. */
  function fillIllustrations(html, opts, onStatus) {
    opts = opts || {};
    onStatus = typeof onStatus === "function" ? onStatus : function () {};
    var visualMode = opts.visualMode || "free-ai";
    var out = String(html || "");
    var kept = 0;
    /* mark illustrations already embedded/free-filled in the deck
       so sanitize and later edits preserve them as filled */
    out = out.replace(/<img\b[^>]*>/gi, function (tag) {
      var src = imgAttr(tag, "src").trim();
      if (/^data:image\//i.test(src) ||
          /^https?:\/\/upload\.wikimedia\.org\//i.test(src))
        return markFilled(tag, imgAttr(tag, "data-ps-filled") ||
          (/wikimedia/i.test(src) ? "wikimedia" : "kept"));
      return tag;
    });
    /* already-filled tags that still carry the placeholder attr:
       keep the picture, drop the attribute, mark as filled */
    out = out.replace(/<img\b[^>]*data-illustration\s*=\s*(["'])[\s\S]*?\1[^>]*>/gi,
      function (tag) {
        if (!imgHasFilledSrc(tag)) return tag;
        kept++;
        return markFilled(tag, imgAttr(tag, "data-ps-filled") || "kept");
      });
    var matches = [], matchAt = [];
    var re = /<img\b[^>]*data-illustration\s*=\s*(["'])([\s\S]*?)\1[^>]*>/gi;
    var m;
    while ((m = re.exec(out)) !== null) {
      matches.push(m[0]); matchAt.push(m.index);
    }
    /* Background contract per placeholder: an explicit override
       (realistic replacement) wins; a placeholder that itself
       carries a background keeps a matching one; otherwise the
       subject is isolated on the exact slide colour and keyed
       to transparency, never a foreign rectangle. */
    var spans = slideSpansOf(out);
    function backgroundFor(tag, i) {
      if (opts.backgroundColor || opts.backgroundMode)
        return { color: opts.backgroundColor || "",
          mode: opts.backgroundMode || "none" };
      var own = PS.scratchElementBackground(out, tag);
      if (own.hasBackground && own.color)
        return { color: own.color, mode: "match" };
      var slideIndex = 0;
      spans.forEach(function (span, k) {
        if (matchAt[i] >= span.start) slideIndex = k;
      });
      return { color: PS.scratchSlideBackground(out, slideIndex),
        mode: "none" };
    }
    if (!matches.length)
      return Promise.resolve({ html: out,
        summary: kept ? kept + " איורים קיימים נשמרו כמו שהם" : "" });
    if (visualMode === "none") {
      return Promise.resolve({
        html: out.replace(re, function (tag) {
          return illustrationPlaceholderBox(tag);
        }),
        summary: "מקומות האיור הוחלפו בתיבות מתויגות כי נבחרה בנייה בלי ויזואליה." });
    }
    var settings = opts.freeIllustration ||
      (PS.loadFreeIllustrationSettings ? PS.loadFreeIllustrationSettings() : {});
    var used = { codex: 0, cloudflare: 0, wikimedia: 0, failed: 0 };
    var codexSkipNoted = false;
    var chain = Promise.resolve();
    var todo = matches.slice(0, 16);
    /* Normalize every placeholder to the deck's one STYLE
       ANCHOR before generating: copies drift, one placeholder
       forgets it, and independently generated images then come
       back in different media. The anchor is the model's own
       invented language; only the drift is corrected. */
    var deckAnchor = PS.deckIllustrationAnchor(todo.map(function (tag) {
      return imgAttr(tag, "data-illustration");
    }));
    todo.forEach(function (tag, i) {
      chain = chain.then(function () {
        var prompt = PS.withDeckIllustrationAnchor(
          imgAttr(tag, "data-illustration") ||
            "presentation illustration", deckAnchor);
        if (typeof opts.onProgress === "function")
          opts.onProgress(i + 1, todo.length);
        onStatus("יוצר איור " + (i + 1) + " מתוך " + todo.length +
          " ב־Codex מקומי (image gen, נתיב מהיר)…");
        var bg = backgroundFor(tag, i);
        function place(src, provider) {
          var blend = PS.blendIllustrationBackground
            ? PS.blendIllustrationBackground(src,
                { backgroundMode: bg.mode, backgroundColor: bg.color })
            : Promise.resolve(src);
          return blend.then(function (blended) {
            used[provider]++;
            var filled = markFilled(tag, provider);
            filled = /\ssrc\s*=/.test(filled)
              ? filled.replace(/\ssrc\s*=\s*(["'])[\s\S]*?\1/i,
                  ' src="' + blended + '"')
              : filled.replace(/<img\b/i, '<img src="' + blended + '"');
            out = out.replace(tag, filled);
          });
        }
        function fail() {
          used.failed++;
          out = out.replace(tag, illustrationPlaceholderBox(tag));
        }
        function wikimedia() {
          /* A stock/archive photo can never satisfy an explicit
             user material/style request (plasticine, Lego...):
             placing a realistic heart instead is exactly the
             "asked for X, got the previous realistic image"
             failure. Fail to a labelled box instead. */
          if (/USER REQUEST \(verbatim/.test(prompt) &&
              /NOT realistic, NOT photorealistic/.test(prompt)) {
            onStatus("הגיבוי החינמי לא יכול לקיים את החומר " +
              "שביקשת, אז לא שובצה תמונה ריאליסטית במקומו.");
            fail(); return null;
          }
          /* Same unity rule for a deck language: an archive
             photograph dropped into a plasticine / watercolour /
             technical-drawing deck is the mixed-media failure.
             A photographic anchor is the one language a free
             photo can actually speak. */
          var anchor = PS.illustrationStyleAnchor(prompt);
          if (anchor && !/photo|photograph|documentary|clinical|realistic/i.test(anchor)) {
            onStatus("תמונת ארכיון לא מדברת את השפה הוויזואלית " +
              "של המצגת, אז לא שובצה תמונה ממקור אחר במקום האיור.");
            fail(); return null;
          }
          if (!PS.findFreeImage) { fail(); return null; }
          var query = prompt.replace(/^STYLE ANCHOR:[^|]*\|\s*/i, "")
            .split(/[,.;]/)[0].split(/\s+/).slice(0, 4).join(" ");
          return PS.findFreeImage(query).then(function (img) {
            if (img && img.url)
              return embedRemoteImage(img.url).then(function (src) {
                return place(src, "wikimedia");
              });
            fail();
          }).catch(fail);
        }
        if (visualMode === "ai" && PS.aiGenerateImage) {
          return PS.aiGenerateImage({ apiKey: opts.imageApiKey || opts.apiKey,
            model: opts.imageModel, prompt: prompt })
            .then(function (src) { return place(src, "codex"); })
            .catch(wikimedia);
        }
        if (visualMode === "free") return wikimedia();
        if (!opts.companionAvailable && !codexSkipNoted &&
            visualMode !== "ai" && visualMode !== "free") {
          codexSkipNoted = true;
          onStatus("Codex מקומי לא זמין ליצירת האיור (השרת המקומי " +
            "לא ענה או לא נבדק), עוברים לגיבוי חינמי. להפעלת Codex " +
            "הריצו companion/start-companion.bat והשאירו אותו פתוח.");
        }
        var codexTry = (opts.companionAvailable && PS.generateCodexIllustration)
          ? PS.generateCodexIllustration(prompt, {
                companionUrl: opts.companionUrl, signal: opts.signal,
                backgroundColor: bg.color, backgroundMode: bg.mode,
                onRetry: function (err) {
                  onStatus("Codex לא החזיר תמונה בניסיון הראשון (" +
                    (err && err.message ? err.message : "שגיאה") +
                    "), מנסה שוב ב־Codex לפני גיבוי חינמי…");
                } })
              .then(function (src) {
                return place(src, "codex").then(function () { return true; });
              })
              .catch(function (err) {
                if (err && err.code === "ABORTED") throw err;
                onStatus("Codex לא הצליח ליצור את האיור (" +
                  (err && err.message ? err.message : "שגיאה") +
                  "), עוברים לגיבוי חינמי…");
                return false;
              })
          : Promise.resolve(false);
        return codexTry.then(function (done) {
          if (done) return null;
          if (PS.generateCloudflareIllustration &&
              PS.cloudflareConfigured && PS.cloudflareConfigured(settings)) {
            return PS.generateCloudflareIllustration(prompt, settings,
              { companionAvailable: opts.companionAvailable,
                companionUrl: opts.companionUrl,
                backgroundColor: bg.color, backgroundMode: bg.mode })
              .then(function (src) { return place(src, "cloudflare"); })
              .catch(wikimedia);
          }
          return wikimedia();
        });
      });
    });
    return chain.then(function () {
      /* placeholders beyond the cap become labelled boxes, and no
         empty placeholder is ever left broken in the saved deck */
      out = out.replace(/<img\b[^>]*data-illustration[^>]*>/gi,
        function (tag) {
          return imgHasFilledSrc(tag)
            ? markFilled(tag, imgAttr(tag, "data-ps-filled") || "kept")
            : illustrationPlaceholderBox(tag);
        });
      var parts = [];
      if (used.codex) parts.push(used.codex + " איורים מ־Codex מקומי");
      if (used.cloudflare) parts.push(used.cloudflare + " איורים מ־Cloudflare");
      if (used.wikimedia) parts.push(used.wikimedia + " תמונות חינמיות");
      if (kept) parts.push(kept + " איורים קיימים נשמרו כמו שהם");
      if (used.failed) parts.push(used.failed +
        " מקומות איור הוחלפו בתיבה מתויגת כי היצירה נכשלה");
      return { html: out, summary: parts.join(", ") };
    });
  }

  /* AI edit guard: if the model dropped or emptied an illustration
     that was already filled in the original deck (same alt text,
     now a placeholder or src-less img), restore the original
     picture instead of generating a different one. A genuinely
     new filled src from the model is left alone. */
  PS.restoreFilledIllustrations = function (originalHtml, editedHtml) {
    var originals = [];
    String(originalHtml || "").replace(/<img\b[^>]*>/gi, function (tag) {
      if (imgHasFilledSrc(tag))
        originals.push({ alt: imgAttr(tag, "alt").trim(),
          src: imgAttr(tag, "src"),
          provider: imgAttr(tag, "data-ps-filled") || "kept" });
      return tag;
    });
    if (!originals.length) return editedHtml;
    var usedIdx = {};
    return String(editedHtml || "").replace(/<img\b[^>]*>/gi,
      function (tag) {
        if (imgHasFilledSrc(tag)) return tag;
        var alt = imgAttr(tag, "alt").trim();
        for (var i = 0; i < originals.length; i++) {
          if (usedIdx[i] || !alt || originals[i].alt !== alt) continue;
          usedIdx[i] = true;
          var restored = markFilled(tag, originals[i].provider);
          return /\ssrc\s*=/.test(restored)
            ? restored.replace(/\ssrc\s*=\s*(["'])[\s\S]*?\1/i,
                ' src="' + originals[i].src + '"')
            : restored.replace(/<img\b/i,
                '<img src="' + originals[i].src + '"');
        }
        return tag;
      });
  };
  PS.fillScratchIllustrations = fillIllustrations;

  /* Main scratch build. opts mirror aiBuildDeck; deps are resolved
     from PS at call time so tests can mock fetch/companion. */
  PS.buildScratchDeck = function (opts) {
    opts = opts || {};
    /* Resume state: a previous attempt at this same brief may
       already have finished thinking stages or the HTML itself.
       Those outputs are the build's memory; re-running them is
       what turned one stage-4 timeout at ~28 minutes into a
       total loss. A checkpoint only counts when it is for this
       exact request and slide count. */
    var resume = (opts.resumeCheckpoint &&
      typeof opts.resumeCheckpoint === "object")
      ? opts.resumeCheckpoint : null;
    if (typeof opts.seed !== "number")
      opts = Object.assign({}, opts, { seed:
        resume && typeof resume.seed === "number" ? resume.seed
          : Math.floor(Math.random() * 1000000) });
    var request = String(opts.request || "").trim();
    var slideCount = PS.resolveSlideCount(request, opts.slideCount);
    var onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    var withHeartbeat = typeof opts.withHeartbeat === "function"
      ? opts.withHeartbeat : function (fn) { return Promise.resolve().then(fn); };
    var plannerLabel = "";
    var companionAvailable = false;
    var providerCall = null; /* function(prompt) -> Promise<html text> */
    var codexModel = PS.normalizeCodexModel
      ? PS.normalizeCodexModel(opts.codexModel) : "gpt-6.3-astra";
    var codexEffort = PS.normalizeCodexEffort
      ? PS.normalizeCodexEffort(opts.codexEffort) : "high";
    var stageOutputs = {};
    var checkpointHtml = "";
    var checkpointPhase = "";
    var checkpointReviewSummary = "";
    if (resume && String(resume.request || "").trim() === request &&
        Number(resume.slideCount) === slideCount) {
      var savedStages = resume.stageOutputs || {};
      ["material", "narrative", "design-thinking"].forEach(
        function (id) {
          if (typeof savedStages[id] === "string" &&
              savedStages[id].trim().length >= 80)
            stageOutputs[id] = savedStages[id];
        });
      if (typeof resume.html === "string" &&
          resume.html.length > 200 &&
          /<section\b/i.test(resume.html)) {
        checkpointHtml = resume.html;
        checkpointPhase = String(resume.phase || "generated");
        checkpointReviewSummary =
          String(resume.reviewSummary || "");
      }
    }
    function currentCheckpoint(phase) {
      return {
        version: 1, request: request, slideCount: slideCount,
        seed: opts.seed, phase: phase || checkpointPhase || "stages",
        stageOutputs: Object.assign({}, stageOutputs),
        html: checkpointHtml || "",
        reviewSummary: checkpointReviewSummary || "",
        updatedAt: Date.now()
      };
    }
    function emitCheckpoint(phase) {
      checkpointPhase = phase || checkpointPhase;
      if (typeof opts.onCheckpoint === "function") {
        try { opts.onCheckpoint(currentCheckpoint(checkpointPhase)); }
        catch (e) { /* checkpointing never breaks the build */ }
      }
    }
    function isTimeoutError(err) {
      return !!(err && (err.code === "TIMEOUT" ||
        err.code === "CODEX_TIMEOUT" || err.isTimeout ||
        /לקח יותר מדי זמן|לקחה יותר מדי זמן/.test(
          String(err.message || ""))));
    }
    var timeoutRetries = typeof opts.timeoutRetries === "number"
      ? Math.max(0, opts.timeoutRetries) : 1;

    function apiLabel() {
      var name = (PS.AI_PROVIDERS && PS.AI_PROVIDERS[opts.provider || "gemini"]
        ? PS.AI_PROVIDERS[opts.provider || "gemini"].name : "מודל API");
      return name + (opts.model ? " (" + opts.model + ")" : "");
    }
    function apiCall(prompt, validate) {
      if (!String(opts.apiKey || "").trim())
        return Promise.reject(new Error(
          "אין Codex זמין ואין מפתח API לגיבוי. הפעילו את השרת המקומי המעודכן " +
          "(companion/start-companion.bat) או הוסיפו מפתח Gemini."));
      if (!PS.callAiText)
        return Promise.reject(new Error("מודל ה־API אינו זמין בבנייה מאפס."));
      /* Whole provider chain: a busy strong model walks to the
         next alternatives with retries, never dies on one 429. */
      return PS.callAiText(opts.provider || "gemini", opts.apiKey, opts.model,
        prompt, onStatus, { retryDelays: opts.retryDelays,
          chainRounds: opts.chainRounds,
          chainRetryDelayMs: opts.chainRetryDelayMs,
          retryLabel: "לבנות את המצגת",
          validate: validate,
          timeoutMs: opts.requestTimeoutMs || 300000 });
    }
    function codexCall(prompt, validate) {
      /* Whole-deck building is the quality-critical job. The
         model and effort come from settings, defaulting to
         GPT-6.3 Astra on high, instead of whatever a Codex chat
         happened to be configured with. Scoped edits keep their
         own fast effort; this path is document building only. */
      return PS.buildHtmlWithCodex(prompt, { companionUrl: opts.companionUrl,
          model: codexModel, effort: codexEffort })
        .then(function (text) {
          if (typeof validate === "function" && !validate(text)) {
            var err = new Error("Codex מקומי החזיר פלט לא תקין.");
            err.code = "INVALID_OUTPUT";
            throw err;
          }
          return text;
        });
    }

    function stageCall(stage, prompt, labelOverride) {
      var label = labelOverride || ("שלב " + stage.number + " מתוך 4: " + stage.label +
        " (" + (plannerLabel === "Codex מקומי"
          ? (PS.codexModelLabel ? PS.codexModelLabel(codexModel) : codexModel) +
            " · " + codexEffort
          : plannerLabel) + ")…");
      function attempt(n, attemptPrompt) {
        onStatus(n ? "שלב " + stage.number +
          " עבר את תקציב הזמן, ממשיך מאותו שלב בלי לאבד " +
          "את השלבים שכבר הושלמו…" : label);
        return withHeartbeat(function () {
          if (plannerLabel === "Codex מקומי") {
            if (!PS.thinkWithCodex)
              throw new Error("גשר שלבי הבנייה ל־Codex לא נטען בעמוד.");
            return PS.thinkWithCodex(attemptPrompt, {
              companionUrl: opts.companionUrl, stage: stage.id,
              model: codexModel, effort: codexEffort });
          }
          return apiCall(attemptPrompt, function (text) {
            return String(text || "").trim().length >= 80;
          });
        }).then(function (text) {
          var clean = String(text || "").trim();
          if (clean.length < 80)
            throw new Error("שלב " + stage.number + " (" + stage.label +
              ") החזיר פלט קצר מדי, הבנייה נעצרה לפני העיצוב.");
          return clean;
        }).catch(function (err) {
          /* One continuation attempt for this stage only: the
             completed stages stay checkpointed, and the model is
             told to decide and return the complete stage output
             instead of exploring until the cap again. */
          if (!isTimeoutError(err) || n >= timeoutRetries) throw err;
          return attempt(n + 1, attemptPrompt +
            "\n\n[המשך אחרי חריגת זמן: הניסיון הקודם לשלב הזה " +
            "עבר את תקציב הזמן בלי להחזיר פלט. ההחלטות מהשלבים " +
            "הקודמים כבר קבועות. החזר עכשיו את תוצר השלב המלא " +
            "והסופי, ממוקד ובלי חקירה נוספת, באותה רמת איכות.]");
        });
      }
      return attempt(0, prompt);
    }
    /* Thin controls between stages: check the plan is complete,
       ask for one short correction only when something is
       missing, never rebuild a stage that passed. */
    function controlStage(stage, text) {
      var problems = [];
      if (stage.id === "material") {
        var missingCov = PS.missingCoverageIds
          ? PS.missingCoverageIds(text, opts.sources || []) : [];
        if (missingCov.length)
          problems.push("פריטי כיסוי שלא קיבלו מענה: " +
            missingCov.map(function (it) {
              return "[" + it.id + "] " + it.label; }).join("; "));
      } else {
        var map = PS.stageSlideMap
          ? PS.stageSlideMap(text, slideCount) : { complete: true };
        if (!map.complete)
          problems.push("מפת השקפים חסרה את שקפים " +
            map.missing.join(", ") + " מתוך " + slideCount +
            " (נמצאו " + map.found + " שורות שקף N/" + slideCount + ")");
        if (stage.id === "narrative") {
          var missingAssign = PS.missingCoverageIds
            ? PS.missingCoverageIds(text, opts.sources || []) : [];
          if (missingAssign.length)
            problems.push("פריטי כיסוי שלא שובצו לשקף: " +
              missingAssign.map(function (it) {
                return "[" + it.id + "] " + it.label; }).join("; "));
        }
      }
      if (!problems.length) return Promise.resolve(text);
      onStatus("בקרה בין שלבים: שלב " + stage.number +
        " חסר פרטים, מבקש תיקון קצר…");
      var fixPrompt = [
        "בקרת שלב " + stage.number + " (" + stage.label +
          ") בבניית מצגת של בדיוק " + slideCount + " שקופיות.",
        "מה שחסר בתוצר השלב: " + problems.join(". ") + ".",
        "הנה תוצר השלב כפי שהוא:",
        text,
        stage.id === "material"
          ? "החזר רק השלמה קצרה: מענה לכל פריט כיסוי חסר, מה הוא אומר ומה המסקנה או הראיה שלו, עם התגית [C#] שלו. בלי לחזור על מה שכבר נכתב."
          : "החזר רק את מפת השקפים המתוקנת והמלאה: בדיוק " +
            slideCount + " שורות, כל שורה מתחילה בדיוק בפורמט " +
            "\"שקף N/" + slideCount + ":\", שקף 1 פתיחה דלילה, שקף " +
            slideCount + " סיום מוגדר, וכל פריט כיסוי [C#] משובץ " +
            "לפחות לשקף אחד. שמור על העלילה והעולם החזותי שכבר " +
            "נבחרו; רק השלם את מה שחסר בלי לדחוס את המצגת " +
            "לפחות שקפים."
      ].join("\n\n");
      return stageCall(stage, fixPrompt,
        "בקרה בין שלבים: מתקן את שלב " + stage.number + "…")
        .then(function (fix) {
          return text + "\n\n[תיקון בקרה מחייב לשלב " +
            stage.number + ", גובר על כל סתירה למעלה]\n" + fix;
        })
        .catch(function () { return text; });
    }
    function runBuildStages() {
      var stages = PS.BUILD_STAGES.slice(0, 3);
      var chain = Promise.resolve();
      stages.forEach(function (stage) {
        chain = chain.then(function () {
          if (stageOutputs[stage.id]) {
            onStatus("שלב " + stage.number + " מתוך 4 (" +
              stage.label + ") כבר הושלם בניסיון הקודם, ממשיך ממנו…");
            return null;
          }
          var prompt = PS.buildStagePrompt(stage.id, Object.assign({}, opts, {
            request: request, slideCount: slideCount }),
            stageOutputs);
          return stageCall(stage, prompt)
            .then(function (text) { return controlStage(stage, text); })
            .then(function (text) {
              stageOutputs[stage.id] = text;
              emitCheckpoint("stage-" + stage.id);
            });
        });
      });
      return chain.then(function () {
        return [
          "=== שלב 1: הבנת החומר והנושא ===",
          stageOutputs.material || "",
          "",
          "=== שלב 2: עלילה, רצף וזרימה ===",
          stageOutputs.narrative || "",
          "",
          "=== שלב 3: חשיבה על העיצוב ===",
          stageOutputs["design-thinking"] || ""
        ].join("\n");
      });
    }

    function chooseProvider() {
      var planner = opts.planner === "api" ? "api" : "codex";
      if (planner !== "codex" || !PS.checkCompanion || !PS.buildHtmlWithCodex) {
        plannerLabel = apiLabel();
        providerCall = apiCall;
        return Promise.resolve(false);
      }
      return PS.checkCompanion({ companionUrl: opts.companionUrl,
          timeoutMs: 9000, retries: 1 })
        .then(function (health) {
          companionAvailable = !!health;
          var blocker = PS.companionScratchBlocker
            ? PS.companionScratchBlocker(health) : null;
          if (!blocker && PS.companionStagedBuildReady &&
              !PS.companionStagedBuildReady(health))
            blocker = PS.COMPANION_STAGED_UPDATE_HINT;
          if (blocker) {
            if (opts._scratchTriedApi) {
              /* API chain already exhausted; do not loop back */
              plannerLabel = "Codex מקומי";
              throw new Error("הבנייה נכשלה בשני הנתיבים. מודל ה־API: " +
                (opts._scratchApiFailure || "עומס") +
                ". Codex מקומי: " + blocker + ".");
            }
            onStatus("הבנייה מאפס עוברת למודל ה־API. הסיבה שלא Codex מקומי: " +
              blocker + ".");
          } else {
            plannerLabel = "Codex מקומי";
            providerCall = codexCall;
            return true;
          }
          plannerLabel = apiLabel();
          providerCall = apiCall;
          return false;
        });
    }

    function generate(prompt, label) {
      function attempt(n, attemptPrompt) {
        onStatus(n ? "הכתיבה עברה את תקציב הזמן, ממשיך מאותו " +
          "מצב עם התכנון שכבר הושלם, בלי להתחיל מאפס…" : label);
        return withHeartbeat(function () {
            return providerCall(attemptPrompt, function (text) {
              return !!PS.extractHtmlDocument(text);
            });
          })
          .then(function (text) {
            var html = PS.extractHtmlDocument(text);
            if (!html) throw new Error("המודל לא החזיר מסמך HTML תקין.");
            return PS.sanitizeScratchHtml(html).html;
          })
          .catch(function (err) {
            if (!isTimeoutError(err) || n >= timeoutRetries)
              throw err;
            return attempt(n + 1,
              "[המשך אחרי חריגת זמן: הניסיון הקודם לכתוב את " +
              "המסמך הזה עבר את תקציב הזמן. התכנון וההחלטות " +
              "בבריף שלמטה כבר קבועים, אל תחשוב אותם מחדש. " +
              "כתוב עכשיו את המסמך המלא והסופי ביעילות, בלי " +
              "לוותר על איכות, על מספר השקופיות המדויק או על " +
              "ההנפשות.]\n\n" + attemptPrompt);
          });
      }
      return attempt(0, prompt);
    }

    function countError(count) {
      var err = new Error("המודל החזיר " + count + " שקופיות במקום " +
        slideCount + " גם אחרי בקשות השלמה. המצגת לא נבנתה עם פחות " +
        "מהמבוקש. לחצו על כפתור ההשלמה כדי לבנות שוב ל־" + slideCount +
        " שקופיות, או בחרו במפורש את מצב תבניות המערכת כגיבוי.");
      err.needsCompletion = true;
      err.requestedSlideCount = slideCount;
      err.actualSlideCount = count;
      return err;
    }

    /* Insert extra slides as siblings AFTER the last top-level
       slide, never inside it. Inserting before the last script
       used to nest the completion inside an unclosed final
       slide: the old counter counted them, the presenter never
       reached them, and a 15-slide gate passed over 4 visible
       slides. An unclosed last slide is closed first. */
    function insertSlides(html, fragment) {
      var starts = PS.topLevelSlideStarts(html);
      /* Completion slides are content slides: they go BEFORE the
         closing slide, which stays last. Appending after it made
         the defined closing slide a middle slide and the deck
         ended on a completion fragment. */
      if (starts.length >= 2) {
        var closingAt = starts[starts.length - 1].at;
        return html.slice(0, closingAt) + fragment + "\n" +
          html.slice(closingAt);
      }
      var scriptAt = html.search(/<script\b[^>]*>(?![\s\S]*<script\b)/i);
      var bodyAt = html.toLowerCase().lastIndexOf("</body>");
      var at = scriptAt >= 0 ? scriptAt : (bodyAt >= 0 ? bodyAt : html.length);
      var prefix = "";
      if (starts.length) {
        var last = starts[starts.length - 1];
        var tail = html.slice(last.end, at);
        var depth = 1, tm;
        var tagRe = /<\/?section\b[^>]*>/gi;
        while ((tm = tagRe.exec(tail)) !== null)
          depth += tm[0].charAt(1) === "/" ? -1 : 1;
        while (depth > 0) { prefix += "</section>\n"; depth--; }
      }
      return html.slice(0, at) + "\n" + prefix + fragment + "\n" +
        html.slice(at);
    }
    /* Fragment completion must not go through the document
       builder: the companion's /build-html in document mode
       extracts only a full HTML document, so a fragment of
       section tags was rejected there and completion silently
       fell back to full rewrites. The stage channel returns
       free text, which is exactly a fragment. No companion
       update needed. */
    function fragmentCall(prompt) {
      function attempt(n, attemptPrompt) {
        var call = (plannerLabel === "Codex מקומי" && PS.thinkWithCodex)
          ? PS.thinkWithCodex(attemptPrompt, {
              companionUrl: opts.companionUrl, stage: "completion",
              model: codexModel, effort: codexEffort })
          : apiCall(attemptPrompt, function (text) {
              return PS.countScratchSlides(
                String(text || "").replace(/```(?:html)?/gi, "")) >= 1;
            });
        return call.catch(function (err) {
          if (!isTimeoutError(err) || n >= timeoutRetries) throw err;
          onStatus("השלמת השקופיות עברה את תקציב הזמן, ממשיך " +
            "מאותה נקודה…");
          return attempt(n + 1, attemptPrompt +
            "\n\n[המשך אחרי חריגת זמן: החזר עכשיו רק את " +
            "שקופיות ההשלמה המבוקשות, בלי תכנון מחדש.]");
        });
      }
      return attempt(0, prompt);
    }
    function sourceDigest() {
      var sources = (opts.sources || []).filter(function (s) {
        return s && s.text; });
      if (!sources.length) return "";
      var budget = 12000, parts = [];
      sources.forEach(function (s, i) {
        if (budget <= 0) return;
        var text = PS.sourceCoreExcerpt
          ? PS.sourceCoreExcerpt(s.text, budget)
          : String(s.text).slice(0, budget);
        budget -= text.length;
        parts.push("--- מקור [S" + (i + 1) + "]: " + s.name + " ---\n" + text);
      });
      return "תקציר המקור לשקפי ההשלמה (העובדות מהמקור בלבד" +
        (opts.sourceScope === "only" ? ", בלי ידע חיצוני" : "") + "):\n" +
        parts.join("\n\n");
    }

    function ensureCount(html, attempt) {
      var count = PS.countScratchSlides(html);
      if (count === slideCount) return Promise.resolve(html);
      if (count > slideCount) {
        var trimmed = trimExtraSlides(html, slideCount);
        if (PS.countScratchSlides(trimmed) === slideCount)
          return Promise.resolve(trimmed);
      }
      /* Completion in chunks of at most four slides. Asking for
         eleven missing slides in one fragment is exactly how a
         15-slide article deck stayed at four: the fragment came
         back short or invalid and the attempt budget ran out. */
      var maxAttempts = Math.max(6, Math.ceil(slideCount / 2));
      if (attempt >= maxAttempts) throw countError(count);
      var missing = slideCount - count;
      var chunk = Math.min(4, missing);
      onStatus("המודל החזיר " + count + " שקופיות במקום " + slideCount +
        ", משלים במנות לפני שקף הסיום: עכשיו שקופיות " + count + "–" +
        (count + chunk - 1) + " מתוך " + slideCount + "…");
      var headings = PS.scratchSlideInfo(html).map(function (s, i) {
        return (i + 1) + ". " + (s.heading || "(בלי כותרת)");
      }).join("\n");
      var fragPrompt = [
        "מצגת HTML בנושא: \"" + request + "\" נבנתה עם " + count +
          " שקופיות ברמה העליונה, אבל נדרשות בדיוק " + slideCount + ".",
        "השקופיות הקיימות:",
        headings,
        PS.articlePromptLines(opts, slideCount,
          { start: Math.max(0, count - 1),
            end: Math.max(0, count - 1) + chunk }).join("\n"),
        (PS.coveragePromptLines && (opts.sources || []).length
          ? PS.coveragePromptLines(opts.sources).join("\n") : ""),
        (PS.styleDirectionLines
          ? PS.styleDirectionLines(opts).join("\n") : ""),
        sourceDigest(),
        "כתוב עכשיו בדיוק " + chunk + " שקופיות תוכן נוספות, שקופיות " +
          count + " עד " + (count + chunk - 1) + " מתוך " + slideCount +
          ", שייכנסו לפני שקף הסיום הקיים וישלימו את הסיפור והכיסוי של המאמר, בלי לחזור על הקיימות ובלי שקף פתיחה או סיום נוסף. " +
          "כל שקופית היא <section class=\"slide\" data-slide> אחת שלמה " +
          "ברמה העליונה, אחות לשקופיות הקיימות ולא מקוננת בתוכן, " +
          "1280×720, עם כותרת־טענה, ויזואליה שמסבירה (SVG עם תוויות בעברית " +
          "על החלקים), תוכן קריא ובעיקרו שלם מהפתיחה, ושלבי step דידקטיים בטוב טעם כשהסדר מלמד, " +
          "והערות דובר ב־<aside class=\"notes\">.",
        "השתמש באותו עולם חזותי של המצגת הקיימת אבל בקומפוזיציות שונות זו מזו. בלי זוהר, בלי text-shadow מטושטש או ניאון. אם המשתמש ביקש גרפים במפורש או שהמאמר מספרי, שקפי התוצאות והמסקנות כוללים גרף נתונים אמיתי עם צירים, שנתות וערכים מהמקור. " +
          "גוף טקסט לפחות 18px, תוויות לפחות 16px, ניגודיות גבוהה, בלי חפיפות, " +
          "קריאות בקלות על מה שמאחורי הטקסט; רקע מאחורי מילים, אם יש, מעוצב מהפלטה והחומר של המצגת הזו.",
        VISUAL_LANGUAGE_LINES.join("\n"),
        LABEL_AND_TERMINOLOGY_LINES.join("\n"),
        (PS.reliabilityPromptLines
          ? PS.reliabilityPromptLines(opts.sources || [],
              opts.sourceScope).join("\n") : ""),
        REVEAL_POLICY_LINES.join("\n"),
        CHOREOGRAPHY_LINES.join("\n"),
        MECHANISM_LINES.join("\n"),
        CREATIVE_ANIMATION_LINES.join("\n"),
        COMPOSITION_LINES.join("\n"),
        LAYERED_SCENE_LINES.join("\n"),
        (PS.styleGuidePrompt ? PS.styleGuidePrompt() : ""),
        "החזר אך ורק את " + chunk + " תגיות ה־section, בלי מסמך HTML, " +
          "בלי style או script חיצוניים לשקופיות (inline style ו־SVG בתוך השקופית מותרים), " +
          "בלי הסברים ובלי גדרות Markdown."
      ].join("\n");
      return withHeartbeat(function () {
          return fragmentCall(fragPrompt);
        })
        .then(function (text) {
          var raw = String(text || "").replace(/```(?:html)?/gi, "");
          var fragCount = PS.countScratchSlides(raw);
          if (fragCount > missing) raw = trimExtraSlides(raw, missing);
          if (PS.countScratchSlides(raw) < 1)
            throw new Error("fragment empty");
          var start = raw.search(/<section\b/i);
          var fragment = PS.sanitizeScratchHtml(raw.slice(start)).html;
          var merged = insertSlides(html, fragment);
          var mergedCount = PS.countScratchSlides(merged);
          if (mergedCount <= count) throw new Error("fragment did not add slides");
          onStatus("הושלמו שקופיות: עכשיו " + mergedCount + " מתוך " +
            slideCount + "…");
          return ensureCount(merged, attempt + 1);
        })
        .catch(function (err) {
          if (err && err.needsCompletion) throw err;
          /* Fragment route failed: one full-document rewrite try,
             then keep looping until the attempt budget ends. */
          var fixPrompt = [
            "הנה מצגת HTML שבנית. יש בה " + count + " שקופיות section.slide, אבל נדרשות בדיוק " +
              slideCount + ". הוסף שקופיות שלמות בלי לשבור את העיצוב,",
            "שמור על כל החוזה הטכני (section.slide, step, notes, __PS_GOTO__), והחזר אך ורק את מסמך ה־HTML המלא המתוקן.",
            "", html
          ].join("\n");
          return generate(fixPrompt, "מתקן את מספר השקופיות ל־" + slideCount + "…")
            .then(function (fixed) {
              var fixedCount = PS.countScratchSlides(fixed);
              return ensureCount(fixedCount > count ? fixed : html, attempt + 1);
            });
        });
    }

    function selfReview(html) {
      if (opts.selfReview === false) {
        return Promise.resolve({ html: html,
          summary: "ביקורת עצמית כבויה." });
      }
      onStatus("ביקורת עצמית על ה־HTML: קריאות, חפיפות, תוויות ומספר שקופיות…");
      /* Text over an image with no backdrop is fixed
         deterministically (translucent background behind the
         text), not left to a model rewrite that may keep it. */
      var glowStrip = PS.stripScratchGlow
        ? PS.stripScratchGlow(html) : { html: html, stripped: 0 };
      html = glowStrip.html;
      var backdrop = PS.fixScratchTextOnImageContrast(html);
      var glowNote = glowStrip.stripped
        ? " הוסר זוהר מטושטש מ־" + glowStrip.stripped + " מקומות."
        : "";
      var backdropNote = backdrop.fixed
        ? " נוסף משטח קריאות נקי ל־" + backdrop.fixed +
          " טקסטים שישבו על תמונה בלי הגנת קריאות."
        : "";
      backdropNote += glowNote;
      html = backdrop.html;
      var reviewOpts = { sources: opts.sources,
        sourceScope: opts.sourceScope, request: request,
        previousDesigns: opts.previousDesigns || [],
        similarityRelaxed: !!(opts.libraryStyleId ||
          String(opts.styleGuidance || "").trim() ||
          opts.styleMode === "fixed") };
      var review = PS.reviewScratchHtml(html, slideCount, reviewOpts);
      if (!review.issues.length) {
        return Promise.resolve({ html: html,
          summary: "ביקורת עצמית: לא נמצאו ליקויים, " + slideCount +
            " שקופיות בדיוק." + backdropNote });
      }
      var issueText = review.issues.map(function (i) { return "- " + i.msg; }).join("\n");
      var fixPrompt = [
        "אתה עורך ביקורת עצמית למצגת HTML. נמצאו הליקויים הבאים:",
        issueText,
        "תקן אותם במסמך: קריאות, ניגודיות, תוויות גדולות וברורות על החלקים, בלי חפיפות ובלי גלישה, קריאות בקלות על מה שמאחורי הטקסט, רקע מאחורי מילים מעוצב מהפלטה והחומר של המצגת הזו,",
        "בדיוק " + slideCount + " שקופיות section.slide, ושמור על העיצוב הייחודי ועל החוזה הטכני. טענה עובדתית בלי עוגן מקבלת ציטוט מקור תקף בהערות הדובר בלבד או מושמטת או מסומנת בהערות כלא מאומתת, כל מקור או מדד אמינות על השקף הנראה עובר להערות, ציטוט מומצא מוסר, ושקף שברח מהנושא המבוקש חוזר להתמקד בו. יש לך חופש מלא באופן התיקון; הכיוון הוא איכות ואחידות של שפה ויזואלית אחת בכל המצגת, לא רשימת איסורים. בהצגת מאמר החזר את המסקנות לפי תחום או לפי חלוקת המאמר עצמו לבלוק המרכזי, מפה ופירוט לכל תחום וסינתזה, ושמור על איזון תנועה: כל שקף נפתח קריא ובעיקרו שלם, שקף 1 פתיחה דלילה של כותרת ותת־כותרת ואיור בלי מלל, השקף האחרון סיום מוגדר שסוגר את הטיעון, ובערך שליש משקפי התוכן עם חשיפה דידקטית של 1 עד 3 שלבים כשהסדר מלמד ושתיים או שלוש הנפשות חתימה, לא אפס תנועה ולא פירור של רשימות ומפות, תווית מופיעה יחד עם החלק שהיא מתארת באותו שלב, בלי להצביע על ריק, ומונח מקצועי בצורה המקובלת בתחום: אנגלית כשהיא המקובלת, עברית עם אנגלית בסוגריים כשיש עברית מקובלת, למשל רשתית (retina), ובלי תרגום עברי נדיר לבדו כמו מדוכים וקנים בלי rods/cones.",
        PS.previousDesignLines
          ? PS.previousDesignLines(opts.previousDesigns).join("\n") : "",
        (PS.styleDirectionLines
          ? PS.styleDirectionLines(opts).join("\n") : ""),
        (PS.styleGuidePrompt ? PS.styleGuidePrompt() : ""),
        "בלי זוהר בתיקון: בלי text-shadow מטושטש, הילה או ניאון. אם המשתמש ביקש גרפים במפורש או שהמאמר מספרי, גרף נתונים אמיתי עם צירים, שנתות וערכים מהתוכן חייב להופיע. אם הליקוי הוא דמיון למצגת קודמת, עצב מחדש את העולם החזותי כולו, לא רק גוון. אם הליקוי הוא הנפשה גנרית, החלף כניסות fade חוזרות בשתיים או שלוש הנפשות חתימה מקוריות מהחומר עצמו, שמסבירות תהליך, שינוי, זרימה, השוואה או מעבר קנה מידה, עם מצב סופי יציב וקריא.",
        "החזר אך ורק את מסמך ה־HTML המלא המתוקן.", "", html
      ].join("\n");
      return generate(fixPrompt, "הביקורת העצמית מתקנת ליקויים במצגת…")
        .then(function (fixed) {
          if (PS.countScratchSlides(fixed) !== slideCount) {
            return { html: html, summary: "ביקורת עצמית מצאה: " +
              review.issues.map(function (i) { return i.msg; }).join("; ") +
              ". התיקון לא התקבל כי שינה את מספר השקופיות." };
          }
          /* the model rewrite can reintroduce bare text on an
             image; the deterministic backdrop pass runs again */
          var refixed = PS.fixScratchTextOnImageContrast(fixed);
          fixed = refixed.html;
          var after = PS.reviewScratchHtml(fixed, slideCount, reviewOpts);
          return { html: fixed, summary: "ביקורת עצמית מצאה ותיקנה: " +
            review.issues.map(function (i) { return i.msg; }).join("; ") +
            (after.issues.length
              ? ". נשארו: " + after.issues.map(function (i) { return i.msg; }).join("; ")
              : ". אחרי התיקון לא נשארו ליקויים.") + backdropNote +
            (refixed.fixed
              ? " נוסף משטח קריאות נקי ל־" + refixed.fixed +
                " טקסטים על תמונה גם אחרי תיקון המודל."
              : "") };
        })
        .catch(function () {
          return { html: html, summary: "ביקורת עצמית מצאה: " +
            review.issues.map(function (i) { return i.msg; }).join("; ") +
            ". התיקון האוטומטי לא הושלם, המצגת עצמה מוכנה." };
        });
    }

    return chooseProvider().then(function () {
      if (checkpointHtml) {
        onStatus("ממשיך מה־HTML שכבר נבנה בניסיון הקודם…");
        return null;
      }
      return runBuildStages();
    }).then(function (buildDossier) {
      if (checkpointHtml) return checkpointHtml;
      var prompt = PS.buildScratchPrompt({
        request: request, slideCount: slideCount, audience: opts.audience,
        visualMode: opts.visualMode, styleMode: opts.styleMode,
        themeKey: opts.themeKey, seed: opts.seed,
        sources: opts.sources, sourceScope: opts.sourceScope,
        styleGuidance: opts.styleGuidance,
        libraryStyleId: opts.libraryStyleId,
        previousDesigns: opts.previousDesigns,
        buildDossier: buildDossier
      });
      return generate(prompt, plannerLabel === "Codex מקומי"
        ? "שלב 4 מתוך 4: מעצב את המצגת כ־HTML מקורי (" +
          (PS.codexModelLabel ? PS.codexModelLabel(codexModel) : codexModel) +
          " · " + codexEffort + "), עם הנפשות וחשיפה כשעוזר להבין…"
        : "שלב 4 מתוך 4: " + plannerLabel +
          " מעצב את המצגת כ־HTML מקורי, עם הנפשות וחשיפה כשעוזר להבין…");
    }).then(function (html) {
      if (!checkpointHtml || checkpointHtml !== html) {
        checkpointHtml = html;
        emitCheckpoint("generated");
      }
      if (checkpointPhase === "reviewed")
        return { html: html,
          summary: checkpointReviewSummary ||
            "ביקורת עצמית הושלמה בניסיון הקודם." };
      var counted = checkpointPhase === "counted"
        ? Promise.resolve(html) : ensureCount(html, 0);
      return counted.then(function (countedHtml) {
        checkpointHtml = countedHtml;
        emitCheckpoint("counted");
        return selfReview(countedHtml);
      }).then(function (reviewed) {
        checkpointHtml = reviewed.html;
        checkpointReviewSummary = reviewed.summary || "";
        emitCheckpoint("reviewed");
        return reviewed;
      });
    }).then(function (reviewed) {
      /* Reliability last line: visible source marks move into the
         speaker notes, claims still unanchored after the repair
         pass are warned about in the notes only, and the control
         result is reported in the build summary. The slide the
         audience sees stays clean either way. */
      if (PS.markUnanchoredClaims) {
        var markedRes = PS.markUnanchoredClaims(reviewed.html,
          opts.sources || [], opts.sourceScope);
        reviewed = { html: markedRes.html,
          summary: reviewed.summary + " " +
            (PS.reliabilitySummary
              ? PS.reliabilitySummary(markedRes.audit, opts.sources || [],
                  markedRes.moved, markedRes.marked)
              : "בקרת אמינות: עוגנים בהערות הדובר בלבד.") };
      }
      var fillOpts = Object.assign({}, opts, {
        companionAvailable: companionAvailable });
      return fillIllustrations(reviewed.html, fillOpts, onStatus)
        .then(function (filled) {
          var withMedia = filled.html;
          (opts.sources || []).forEach(function (src) {
            if (!src.mediaDataUri) return;
            var esc = src.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            var re = new RegExp("(<(?:video|audio)\\b[^>]*data-source-media=[\"']" +
              esc + "[\"'][^>]*?)>", "gi");
            if (re.test(withMedia)) {
              withMedia = withMedia.replace(re,
                "$1 src=\"" + src.mediaDataUri + "\">");
            } else {
              /* model forgot the placeholder: append the media to
                 the second slide rather than losing the source */
              withMedia = PS.insertIntoScratchSlide(withMedia, 1,
                (src.kind === "video"
                  ? '<video controls src="' + src.mediaDataUri +
                    '" style="position:absolute;left:340px;top:170px;width:600px;height:340px;border-radius:18px;z-index:50;background:#000"></video>'
                  : '<audio controls src="' + src.mediaDataUri +
                    '" style="position:absolute;left:390px;bottom:90px;width:500px;z-index:50"></audio>'));
            }
          });
          var finalHtml = PS.finalizeScratchHtml(withMedia);
          var deck = PS.scratchDeckFromHtml(finalHtml, {
            planner: plannerLabel, slideCount: slideCount,
            creativeSeed: opts.seed,
            themeKey: opts.themeKey, reviewSummary: reviewed.summary,
            visualSummary: filled.summary });
          /* Final gate: never resolve with fewer (or more) slides
             than requested, whatever path produced the HTML. */
          if (deck.slides.length !== slideCount ||
              PS.countScratchSlides(finalHtml) !== slideCount)
            throw countError(PS.countScratchSlides(finalHtml));
          deck.modelSlideCount = deck.slides.length;
          deck.locallyCompletedCount = 0;
          deck.buildStages = PS.BUILD_STAGES.map(function (s) {
            return s.id;
          });
          if (plannerLabel === "Codex מקומי") {
            deck.codexModel = codexModel;
            deck.codexEffort = codexEffort;
          }
          onStatus("נוצרו " + deck.slides.length +
            " שקופיות בבנייה מאפס בארבעה שלבים. בונה: " + plannerLabel +
            (plannerLabel === "Codex מקומי"
              ? " (" + (PS.codexModelLabel
                  ? PS.codexModelLabel(codexModel) : codexModel) +
                " · " + codexEffort + ")"
              : "") + ". " +
            reviewed.summary +
            (filled.summary ? " " + filled.summary + "." : ""));
          return deck;
        });
    }).catch(function (err) {
      /* Cross-provider fallback both ways, same from-scratch
         mode, never silent templates: Codex quota/off walks to
         the API chain, and an exhausted API chain walks back
         to local Codex (it may have freed up, or the server was
         started meanwhile). Each side is tried once. */
      var failure = err && err.message ? err.message : "שגיאה";
      if (plannerLabel === "Codex מקומי" && String(opts.apiKey || "").trim() &&
          !opts._scratchTriedApi) {
        onStatus("בנייה מאפס ב־Codex נכשלה (" + failure +
          "), עוברים לשרשרת מודלי ה־API באותו מצב מאפס…");
        return PS.buildScratchDeck(Object.assign({}, opts,
          { planner: "api", _scratchTriedCodex: true,
            _scratchCodexFailure: failure,
            resumeCheckpoint: currentCheckpoint() }));
      }
      if (plannerLabel !== "Codex מקומי" && !opts._scratchTriedCodex &&
          PS.checkCompanion && PS.buildHtmlWithCodex) {
        onStatus("שרשרת מודלי ה־API לא הצליחה (" + failure +
          "), מנסים את Codex המקומי לאותה בנייה…");
        return PS.buildScratchDeck(Object.assign({}, opts,
          { planner: "codex", _scratchTriedApi: true,
            _scratchApiFailure: failure,
            resumeCheckpoint: currentCheckpoint() }));
      }
      if (opts._scratchCodexFailure && plannerLabel !== "Codex מקומי") {
        var both = new Error("הבנייה נכשלה בשני הנתיבים. Codex מקומי: " +
          opts._scratchCodexFailure + ". " + plannerLabel + ": " + failure);
        both.buildCheckpoint = currentCheckpoint();
        throw both;
      }
      if (err && typeof err === "object")
        err.buildCheckpoint = currentCheckpoint();
      throw err;
    });
  };

  /* ---------- AI editing of an existing from-scratch deck ----------
     The user writes what to change; the model (local Codex first,
     Gemini/OpenAI fallback) applies it to the existing HTML.
     It must not rebuild from scratch, must keep the exact slide
     count, and must leave design/content it was not asked to
     change untouched. The studio validates count + safety before
     accepting, and a cancelled edit never replaces the deck. */
  /* Embedded illustrations are data URIs of hundreds of KB each;
     sending them inside an AI-edit prompt made the request too
     long for local Codex and huge for Gemini. Before the edit,
     every long data URI is swapped for a short placeholder
     (data:image/svg+xml,ps-asset-N, which sanitize keeps as a
     filled image); after the edit the originals are restored
     byte-for-byte. The model only ever sees placeholders. */
  PS.compactScratchAssets = function (html) {
    var src = String(html || "");
    var salt = 0;
    while (src.indexOf("ps-asset-" + (salt ? salt + "-" : "") + "0") >= 0) salt++;
    var prefix = "ps-asset-" + (salt ? salt + "-" : "");
    var assets = [];
    var byValue = {};
    var out = src.replace(/data:[^\s"')]+/g, function (uri) {
      if (uri.length < 256) return uri;
      if (byValue[uri]) return byValue[uri];
      var token = "data:image/svg+xml," + prefix + assets.length;
      byValue[uri] = token;
      assets.push({ token: token, value: uri });
      return token;
    });
    return { html: out, assets: assets,
      savedBytes: src.length - out.length };
  };
  PS.restoreScratchAssets = function (html, assets) {
    var out = String(html || "");
    (assets || []).forEach(function (a) {
      out = out.split(a.token).join(a.value);
      /* a model may percent-encode the comma in the placeholder */
      out = out.split(a.token.replace(",", "%2C")).join(a.value);
    });
    return out;
  };

  /* ---- edit scope resolution: element > slide > deck ----
     Control requirement: an AI edit changes only what was asked.
     A selected element is edited alone; an element the request
     names ("הלב בשקף פתיחה") is found on that slide and edited
     alone; anything else focused edits one slide. Only an
     explicitly deck-wide or slide-count-changing request sends
     the whole deck. Outside the scope the saved HTML is spliced
     byte-for-byte, so the model physically cannot change it. */
  var EDIT_SYNONYMS = {
    "לב": ["heart"], "רכב": ["car"], "מכונית": ["car"],
    "ירח": ["moon"], "כביש": ["road"], "עץ": ["tree"],
    "תרשים": ["diagram", "chart"], "גרף": ["chart", "graph", "plot"],
    "עמודות": ["bars", "bar", "columns", "column"],
    "עמודה": ["bars", "bar", "columns", "column"],
    "תמונה": ["image", "picture", "photo"], "איור": ["illustration"],
    "כותרת": ["title", "heading", "headline"],
    "רקע": ["background", "bg"], "בלון": ["balloon"],
    "צנתר": ["catheter"], "עורק": ["artery"],
    "פלאק": ["plaque"], "קריש": ["clot", "thrombus"],
    "בוכנה": ["piston"], "מנוע": ["engine"],
    "מזגן": ["air", "conditioner", "ac"], "עין": ["eye"],
    "מוח": ["brain"], "ריאה": ["lung"], "כליה": ["kidney"],
    "כבד": ["liver"], "עצם": ["bone"], "שן": ["tooth"],
    "יד": ["hand"], "רגל": ["leg", "foot"], "ראש": ["head"],
    "שמש": ["sun"], "ענן": ["cloud"], "הר": ["mountain"],
    "ים": ["sea", "ocean"], "בית": ["house", "home"],
    "דמות": ["character", "figure"], "אדם": ["person", "man"],
    "אישה": ["woman"], "ילד": ["child", "kid"],
    "טבלה": ["table"], "רשימה": ["list"],
    "כפתור": ["button"], "לוגו": ["logo"], "מפה": ["map"],
    "שעון": ["clock"], "טלפון": ["phone"], "מחשב": ["computer"]
  };
  /* Canonical concepts, counted once each. The old token soup
     added every clitic variant and synonym as a separate token,
     so a label span reading "הלב" scored הלב+לב+heart = 6 weak
     points and beat the actual heart svg (strong "heart" = 5):
     the edit then replaced the label, or fell back wider than
     the user asked. Now הלב / בלב / heart are one concept, לב. */
  var EDIT_SYNONYM_OF = {};
  Object.keys(EDIT_SYNONYMS).forEach(function (he) {
    EDIT_SYNONYMS[he].forEach(function (en) {
      if (!EDIT_SYNONYM_OF[en]) EDIT_SYNONYM_OF[en] = he;
    });
  });
  /* Chart words are one concept: "הגבה את העמודות" must find the
     element classed chart, not widen to the slide (or worse, a
     heading that mentions a number). */
  var EDIT_ALIASES = { "תרשים": "גרף", "עמודות": "גרף", "עמודה": "גרף" };
  ["chart", "graph", "plot", "bar", "bars", "column", "columns"]
    .forEach(function (en) { EDIT_SYNONYM_OF[en] = "גרף"; });
  function editConcepts(text) {
    var raw = String(text || "").toLowerCase()
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[^a-z0-9\u0590-\u05FF]+/).filter(Boolean);
    var out = {};
    function add(w) { out[EDIT_ALIASES[w] || w] = 1; }
    raw.forEach(function (w) {
      if (EDIT_SYNONYM_OF[w]) { add(EDIT_SYNONYM_OF[w]); return; }
      if (EDIT_SYNONYMS[w]) { add(w); return; }
      /* Hebrew clitic prefixes, only when stripping lands on a
         known object word: הלב / ללב / בלב -> לב. Stripping
         blindly invented junk tokens (תחליף -> חליף) that
         polluted the wanted set. */
      var v = w;
      while (v.length > 2 && /^[והלבמכש]/.test(v)) {
        v = v.slice(1);
        if (EDIT_SYNONYMS[v]) { add(v); return; }
      }
      add(w);
    });
    return out;
  }
  var EDIT_STOPWORDS = {};
  ("את של על בשקף שקף שקופית פתיחה הזה הזו הנוכחי תחליף החלף שנה " +
   "תשנה בבקשה אני רוצה שיהיה תהיה יהיה לעשות תעשה הוסף תוסיף " +
   "הגדל הקטן הזז תזיז צבע לאדום לכחול לירוק לצהוב לשחור ללבן " +
   "יותר פחות מאוד קצת בלי עם או גם רק כל").split(/\s+/)
    .forEach(function (w) { EDIT_STOPWORDS[w] = 1; });

  function findMentionedElement(src, slide, instruction) {
    var wanted = editConcepts(instruction);
    Object.keys(EDIT_STOPWORDS).forEach(function (w) { delete wanted[w]; });
    if (!Object.keys(wanted).length) return null;
    var slideLen = Math.max(1, slide.outerEnd - slide.tagStart);
    var candidates = [], mediaNodes = [];
    (function walk(node, depth, inSvg, inNotes) {
      node.children.forEach(function (child) {
        var notes = inNotes || (child.tag === "aside" &&
          classListOf(child).indexOf("notes") >= 0);
        var svg = inSvg || child.tag === "svg";
        if (!notes && child.tag !== "script" && child.tag !== "style" &&
            !(inSvg && child.tag !== "svg")) {
          var d = scratchNodeDescriptor(src, child);
          var strong = editConcepts([d.id, d.className, d.alt, d.label]
            .join(" "));
          var weak = editConcepts(d.text);
          var score = 0;
          Object.keys(wanted).forEach(function (w) {
            if (strong[w]) score += 5;
            else if (weak[w]) score += 2;
          });
          /* a generic type word ("הכותרת", "התמונה", "התרשים")
             identifies the element when it is the only one of its
             kind; a tie falls back to slide scope below */
          if ((child.tag === "img" && wanted["תמונה"]) ||
              (child.tag === "svg" && wanted["גרף"]) ||
              (/^h[1-3]$/.test(child.tag) && wanted["כותרת"]))
            score += 5;
          var size = child.outerEnd - child.tagStart;
          var media = /^(img|svg|figure|canvas|video|table)$/
            .test(child.tag);
          /* The named thing is usually the visual itself, not
             the heading or label that mentions it: media wins,
             headings that merely contain the word lose. */
          if (media && score > 0) score += 3;
          if (/^h[1-6]$/.test(child.tag) && !wanted["כותרת"])
            score -= 4;
          /* "הגבה את העמודות" names the chart as a whole: the
             chart container beats its own bars, even when it
             fills most of the slide */
          var chartBox = !!wanted["גרף"] &&
            /\b(chart|graph|plot|bar-chart|line-chart|forest-plot)\b/i
              .test(d.className || "");
          if (chartBox) score += 4;
          if (media && size < slideLen * 0.98)
            mediaNodes.push({ node: child, size: size, depth: depth });
          /* a wrapper covering (almost) the whole slide is the
             slide layout, not the named element */
          if (score >= 5 && (media || chartBox || size < slideLen * 0.85))
            candidates.push({ node: child, score: score,
              depth: depth, size: size, media: media || chartBox });
        }
        walk(child, depth + 1, svg, notes);
      });
    })(slide, 0, false, false);
    if (!candidates.length) {
      /* "תחליף את הלב" on a slide whose heart svg carries no
         name at all: if the slide has exactly one visual, that
         visual is the named thing. Editing it alone is what
         the user asked; widening to the slide only adds minutes
         and risk. Several unnamed visuals stay slide scope. */
      var namesObject = Object.keys(wanted).some(function (w) {
        /* background/title are slide properties, not the visual */
        return !!EDIT_SYNONYMS[w] && w !== "רקע" && w !== "כותרת";
      });
      var outerMedia = mediaNodes.filter(function (m) {
        return !mediaNodes.some(function (o) {
          return o !== m && o.node.tagStart <= m.node.tagStart &&
            o.node.outerEnd >= m.node.outerEnd;
        });
      });
      if (namesObject && outerMedia.length === 1)
        return outerMedia[0].node;
      return null;
    }
    candidates.sort(function (a, b) {
      return b.score - a.score ||
        (b.media ? 1 : 0) - (a.media ? 1 : 0) ||
        b.depth - a.depth || a.size - b.size;
    });
    var top = candidates[0];
    var rivals = candidates.filter(function (c) {
      return c !== top && c.score === top.score &&
        !(c.node.tagStart <= top.node.tagStart &&
          c.node.outerEnd >= top.node.outerEnd) &&
        !(top.node.tagStart <= c.node.tagStart &&
          top.node.outerEnd >= c.node.outerEnd);
    });
    if (!rivals.length) return top.node;
    /* Tied visuals with the same name (two hearts): the larger
       one is the subject. A tie against a non-visual is
       ambiguous and stays slide scope. */
    if (top.media && rivals.every(function (c) { return c.media; })) {
      return [top].concat(rivals).sort(function (a, b) {
        return b.size - a.size;
      })[0].node;
    }
    return null;
  }

  function explicitEditSlide(instruction, count, current) {
    var t = String(instruction || "");
    var num = t.match(/(?:שקף|שקופית|slide)\s*(?:מספר\s*)?(\d+)/i);
    if (num) {
      var n = parseInt(num[1], 10) - 1;
      if (n >= 0 && n < count) return { index: n, explicit: true };
    }
    if (/שקף פתיחה|שקופית פתיחה|השקף הראשון|השקופית הראשונה|שקף ראשון/.test(t))
      return { index: 0, explicit: true };
    if (/השקף האחרון|השקופית האחרונה|שקף סיום|שקופית סיום/.test(t))
      return { index: count - 1, explicit: true };
    if (/שקף הזה|השקף הזה|שקופית הזו|השקופית הזו|הנוכחי|הנוכחית|this slide/i.test(t))
      return { index: current, explicit: true };
    return { index: current, explicit: false };
  }

  PS.resolveScratchEditScope = function (deck, instruction, opts) {
    opts = opts || {};
    var src = String(deck && deck.html || "");
    var count = PS.countScratchSlides(src);
    var current = Math.max(0, Math.min(count - 1,
      typeof opts.slideIndex === "number" ? opts.slideIndex : 0));
    var t = String(instruction || "");
    var deckWide =
      /כל המצגת|בכל השקופיות|כל השקפים|בכל שקף|לאורך כל|every slide|whole deck|entire deck/i.test(t) ||
      /הוסף שקופית|שקופית נוספת|עוד שקף|מחק שקופית|הסר שקופית|פחות שקף|add a slide|delete a slide|remove a slide/i.test(t) ||
      /(בנה|לבנות|עיצוב|מבנה|סיפור)[^.!?]{0,24}(מחדש|חדש)[^.!?]{0,24}(מצגת|הכול|הכל)/.test(t) ||
      /שנה את המבנה של המצגת|סיפור חדש למצגת|redesign the deck|rebuild the deck/i.test(t);
    /* Only an explicitly deck-wide request runs on the whole
       deck. A request naming an element or a slide is scoped
       to it even with no editor selection, and even a one-slide
       deck edits that slide as a fragment, not as a document. */
    if (deckWide)
      return { kind: "deck", slideIndex: current, count: count };
    var target = explicitEditSlide(t, count, current);
    var root = parseTagTree(src);
    var slides = collectSlides(root, []);
    var slide = slides[target.index];
    if (!slide) return { kind: "deck", slideIndex: current, count: count };
    /* 1. the element the user selected in the editor */
    if (opts.elementAddress) {
      var found = locateScratchAddress(src, opts.elementAddress);
      if (found && (!target.explicit ||
          found.address.slideIndex === target.index))
        return { kind: "element", slideIndex: found.address.slideIndex,
          count: count, address: found.address, selected: true,
          descriptor: scratchNodeDescriptor(src, found.target) };
    }
    /* 2. the element the request names, on the target slide */
    var mentioned = findMentionedElement(src, slide, t);
    if (mentioned) {
      var address = addressForNode(slides, slide, mentioned);
      if (address)
        return { kind: "element", slideIndex: target.index,
          count: count, address: address, selected: false,
          descriptor: scratchNodeDescriptor(src, mentioned) };
    }
    /* 3. one slide */
    return { kind: "slide", slideIndex: target.index, count: count };
  };


  /* ---- slide context for a scoped element edit ----
     An element edited alone used to arrive with only a heading,
     a parent chain and CSS: no slide text, no labels, no data.
     Asked to raise chart bars, the model had nothing to be
     faithful TO, so it invented marble columns unrelated to the
     numbers and the content. A scoped edit now carries the
     slide around the element as read-only context: visible
     text, speaker notes (where the data and sources live) and
     every number on the slide. Context is never editable and
     never returned; only the element comes back, so the rest
     of the deck stays byte-for-byte identical. */
  function numbersInText(text) {
    var out = [], m;
    var re = /-?\d[\d,]*(?:\.\d+)?/g;
    var plain = String(text || "");
    while ((m = re.exec(plain)) !== null) {
      var v = parseFloat(m[0].replace(/,/g, ""));
      if (isFinite(v)) out.push(v);
    }
    return out;
  }
  function numbersInHtml(html) {
    var src = String(html || "")
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ")
      .replace(/data:[^\s"')]+/g, " ");
    var out = numbersInText(normText(src));
    /* data values may live only in attributes (data-value, aria) */
    var m, re = /\b(?:data-value|data-percent|data-fill|aria-valuenow)\s*=\s*(["'])(-?[\d.]+)\1/gi;
    while ((m = re.exec(src)) !== null) out.push(parseFloat(m[2]));
    return out;
  }
  PS.scratchSlideEditContext = function (html, slideIndex) {
    var src = String(html || "");
    var root = parseTagTree(src);
    var slides = collectSlides(root, []);
    var slide = slides[slideIndex];
    if (!slide) return null;
    var outer = nodeOuter(src, slide);
    var notes = "";
    var visible = outer
      .replace(/<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>([\s\S]*?)<\/aside\s*>/gi,
        function (m, q, body) { notes += " " + normText(body); return " "; })
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ");
    var slideText = normText(visible).slice(0, 4000);
    var notesText = notes.replace(/\s+/g, " ").trim().slice(0, 3000);
    var infos = PS.scratchSlideInfo(src);
    var seen = {}, numbers = [];
    numbersInHtml(outer).forEach(function (v) {
      if (!seen[v]) { seen[v] = 1; numbers.push(v); }
    });
    return { heading: infos[slideIndex] ? infos[slideIndex].heading : "",
      slideText: slideText, notesText: notesText,
      numbers: numbers.slice(0, 60) };
  };

  /* ---- edit verification: applied, or openly failed ----
     An edit that returns the element unchanged, or returns a
     cosmetic underline when the user asked for a line under the
     words that fills in proportion to the percent, used to be
     accepted and reported as success. The user saw nothing
     change. Now the result is checked against the request
     before it is accepted: unchanged output and a missing
     percent-fill mechanism get one repair attempt with the
     failure named, then the edit fails openly with the deck
     untouched, and the other provider gets its turn. */
  function normalizeEditHtml(html) {
    return String(html || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s+/g, " ").trim();
  }
  function percentsIn(text) {
    var out = [], m, re = /(\d+(?:\.\d+)?)\s*%/g;
    var plain = String(text || "").replace(/<[^>]*>/g, " ");
    while ((m = re.exec(plain)) !== null) {
      var v = parseFloat(m[1]);
      if (v >= 0 && v <= 100 && out.indexOf(v) < 0) out.push(v);
    }
    return out;
  }
  /* "הקו מתחת למילים מלא ככמות האחוזים בצורה ויזואלית": a line
     or bar that fills in proportion to a percent. The percent
     itself may live in the words being edited, not the request. */
  PS.percentFillEdit = function (instruction, originalHtml) {
    var t = String(instruction || "");
    var wantsPercent = /אחוז|אחוזים|%|percent/i.test(t);
    /* chart bars keeping percent proportions are a chart edit,
       not a percent-fill line under words */
    if (/גרף|עמודות|עמודה|chart|graph|columns?/i.test(t) &&
        !/קו מתחת למילים|underline/i.test(t)) return null;
    var wantsFill = /מלא|ממלא|מתמלא|מילוי|קו|פס|בר|מתחת|underline|fill|bar|progress/i.test(t);
    if (!wantsPercent || !wantsFill) return null;
    var fromRequest = percentsIn(t);
    var fromOriginal = percentsIn(originalHtml);
    return { percent: fromRequest.length ? fromRequest[0]
      : (fromOriginal.length === 1 ? fromOriginal[0] : null),
      percents: fromOriginal };
  };
  function percentFillPresent(html, percent) {
    var src = String(html || "");
    var values = percent != null ? [percent]
      : percentsIn(src);
    if (!values.length) return false;
    return values.some(function (v) {
      var p = String(v).replace(".", "\\.");
      var ratio = String(Math.round(v) / 100).replace(".", "\\.");
      var mech = new RegExp(
        "(width|inline-size|background-size|max-width|flex-basis)" +
        "\\s*:\\s*" + p + "\\s*%" +
        "|linear-gradient\\([^)]*" + p + "\\s*%" +
        "|scaleX\\(\\s*" + ratio + "\\s*\\)" +
        "|--[-\\w]*(fill|percent|progress|value)[-\\w]*\\s*:\\s*" + p + "\\s*%" +
        "|data-(fill|percent|value)\\s*=\\s*[\"']" + p + "[\"']", "i");
      if (!mech.test(src)) return false;
      /* and something that reads as the line/bar itself */
      return /fill|track|bar|progress|underline|meter|gauge/i.test(src) ||
        /border-bottom|background\s*:\s*linear-gradient/i.test(src);
    });
  }
  /* ---- chart edits: only what was asked, data stays faithful ----
     "הגבה את העמודות, שישמור על הפרופורציות לאחוזים" came back
     as marble columns unrelated to the numbers: the scoped
     prompt carried no slide data, the generic illustration-slot
     rule invited replacing the visual with a generated image,
     and verification only checked "changed at all". A chart is
     data, not a picture: it is never routed to the illustration
     chain, its values/labels/bar count/ratios are verified
     against the original, and a material or image substitution
     the user did not ask for is rejected and repaired, then
     fails openly with the deck untouched. */
  var CHART_WORD = /גרף|עמודות|עמודה|תרשים נתונים|ציר|שנתות|forest\s*plot|chart|graph|plot|bars?|columns?/i;
  var MATERIAL_WORDS = [
    [/(^|[\s"'(\[])(מ|ב|ה|ל)?שיש(?=$|[\s"')\].,;:!?])|marble/i, "שיש"], [/פלסטלינה|plasticine|clay/i, "פלסטלינה"],
    [/לגו|lego/i, "לגו"], [/צבעי מים|watercolou?r/i, "צבעי מים"],
    [/אוריגמי|origami/i, "אוריגמי"], [/זכוכית|glass/i, "זכוכית"],
    [/זהב|gold/i, "זהב"], [/קריסטל|crystal/i, "קריסטל"],
    [/שוקולד|chocolate/i, "שוקולד"], [/קרח|ice sculpture/i, "קרח"],
    [/ניאון|neon/i, "ניאון"], [/חימר|ceramic/i, "חימר"]
  ];
  PS.chartEditInfo = function (instruction, originalHtml) {
    var t = String(instruction || "");
    var before = String(originalHtml || "");
    var chartInBefore = /data-chart|class\s*=\s*(["'])[^"']*\b(chart|graph|plot|bar-chart)\b/i
      .test(before) || PS.countScratchCharts(before) > 0;
    if (!CHART_WORD.test(t) && !chartInBefore) return null;
    if (!CHART_WORD.test(t) &&
        !/גובה|גבוה|הגבה|פרופורצי|ערכים|נתונים|ציר|height|taller|proportion|values/i.test(t))
      return null;
    return {
      taller: /הגבה|גבוהות יותר|גבוה יותר|הגדל את הגובה|taller|raise|height/i.test(t),
      shorter: /הנמך|נמוכות יותר|shorter|lower/i.test(t),
      dataChange: /עדכן את הנתונים|שנה את הערכים|ערכים חדשים|הוסף עמודה|הסר עמודה|מחק עמודה|update the data|new values|add a bar|remove a bar/i.test(t),
      materialAsked: MATERIAL_WORDS.some(function (w) { return w[0].test(t); }),
      imageAsked: /איור|תמונה|illustration|image|picture/i.test(t)
    };
  };
  function chartBarHeights(html) {
    var src = String(html || ""), heights = [], m;
    var tagRe = /<(div|span|rect|li)\b[^>]*>/gi;
    while ((m = tagRe.exec(src)) !== null) {
      var tag = m[0];
      var cls = (tag.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i) || [])[2] || "";
      var isBar = /\b(bar|column|pillar)\b/i.test(cls) ||
        /\bdata-value\s*=/.test(tag);
      if (!isBar) continue;
      var h = tag.match(/(?:^|[\s;"'])height\s*:\s*([\d.]+)\s*(px|%)/i) ||
        tag.match(/\bheight\s*=\s*(["'])([\d.]+)\1/i) ||
        tag.match(/--(?:h|height|bar-height|value|percent)\s*:\s*([\d.]+)/i);
      if (h) heights.push(parseFloat(h[h.length - 1] === "%" ||
        h[h.length - 1] === "px" ? h[1] : h[h.length - 1]));
    }
    if (heights.length >= 2) return heights;
    /* plain SVG chart: rects that are not the background */
    var svgRe = /<svg\b[\s\S]*?<\/svg\s*>/gi, rects = [];
    while ((m = svgRe.exec(src)) !== null) {
      var found = [], rm, rectRe = /<rect\b[^>]*>/gi;
      while ((rm = rectRe.exec(m[0])) !== null) {
        var w = parseFloat((rm[0].match(/\bwidth\s*=\s*(["'])([\d.]+)\1/i) || [])[2]);
        var hh = parseFloat((rm[0].match(/\bheight\s*=\s*(["'])([\d.]+)\1/i) || [])[2]);
        if (isFinite(w) && isFinite(hh) && w < 400 && hh > 0) found.push(hh);
      }
      if (found.length > rects.length) rects = found;
    }
    return rects.length >= 2 ? rects : heights;
  }
  function verifyChartEdit(info, instruction, before, after) {
    var t = String(instruction || "");
    if (!info.imageAsked) {
      var imgBefore = (String(before).match(/<img\b|data-illustration/gi) || []).length;
      var imgAfter = (String(after).match(/<img\b|data-illustration/gi) || []).length;
      if (imgAfter > imgBefore)
        return { ok: false, code: "chart-image-substituted",
          reason: "הגרף הוחלף בתמונה או איור שלא התבקש. גרף נתונים נשאר גרף בקוד, עם אותם ערכים ותוויות" };
    }
    if (!info.materialAsked) {
      for (var i = 0; i < MATERIAL_WORDS.length; i++) {
        if (MATERIAL_WORDS[i][0].test(after) &&
            !MATERIAL_WORDS[i][0].test(before) &&
            !MATERIAL_WORDS[i][0].test(t))
          return { ok: false, code: "chart-material-substituted",
            reason: "העמודות הוחלפו בחומר שלא התבקש (" +
              MATERIAL_WORDS[i][1] + "). שנה רק את מה שהתבקש, באותו חומר, צבע וסגנון של הגרף הקיים" };
      }
    }
    if (!info.dataChange) {
      var beforeNums = numbersInHtml(before);
      if (beforeNums.length && beforeNums.length <= 60) {
        var pool = numbersInHtml(after).slice(), missing = [];
        beforeNums.forEach(function (v) {
          var at = pool.indexOf(v);
          if (at < 0) { if (missing.indexOf(v) < 0) missing.push(v); }
          else pool.splice(at, 1);
        });
        if (missing.length)
          return { ok: false, code: "chart-data-changed",
            reason: "מספרים מהגרף והשקף נעלמו או השתנו: " +
              missing.slice(0, 8).join(", ") +
              ". כל ערך, תווית, שנתה ומספר נשארים בדיוק כפי שהיו" };
      }
      var hb = chartBarHeights(before), ha = chartBarHeights(after);
      if (hb.length >= 2 && ha.length >= 2 && hb.length !== ha.length)
        return { ok: false, code: "chart-bars-changed",
          reason: "מספר העמודות השתנה מ־" + hb.length + " ל־" +
            ha.length + ". אותן עמודות, באותו סדר, לאותם נתונים" };
      if (hb.length >= 2 && ha.length === hb.length) {
        var maxB = Math.max.apply(null, hb), maxA = Math.max.apply(null, ha);
        if (maxB > 0 && maxA > 0) {
          for (var j = 0; j < hb.length; j++) {
            if (Math.abs(hb[j] / maxB - ha[j] / maxA) > 0.03)
              return { ok: false, code: "chart-proportions-changed",
                reason: "הפרופורציות בין העמודות השתנו. כל העמודות מוגבהות באותו מקדם בדיוק, כך שיחס הגבהים שווה ליחס הערכים" };
          }
          if (info.taller && maxA <= maxB * 1.05) {
            /* a taller plot area in px around %-height bars also
               counts: look for any larger height in the result */
            var px = function (s) {
              var vals = [], mm, re = /height\s*:\s*([\d.]+)px/gi;
              while ((mm = re.exec(String(s))) !== null)
                vals.push(parseFloat(mm[1]));
              return vals.length ? Math.max.apply(null, vals) : 0;
            };
            if (px(after) <= px(before) * 1.05)
              return { ok: false, code: "chart-not-taller",
                reason: "העמודות לא הוגבהו בפועל. הגבה את שטח הגרף ואת כל העמודות באותו מקדם, בלי לשנות ערכים או פרופורציות" };
          }
          if (info.shorter && maxA >= maxB * 0.95)
            return { ok: false, code: "chart-not-shorter",
              reason: "העמודות לא הונמכו בפועל" };
        }
      }
    }
    return { ok: true };
  }
  function chartEditPromptLines(instruction, originalHtml, context) {
    var info = PS.chartEditInfo(instruction, originalHtml);
    if (!info) return [];
    var numbers = [];
    numbersInHtml(originalHtml).forEach(function (v) {
      if (numbers.indexOf(v) < 0) numbers.push(v);
    });
    if (context && context.numbers)
      context.numbers.forEach(function (v) {
        if (numbers.indexOf(v) < 0) numbers.push(v);
      });
    return [
      "- זה גרף נתונים, לא תמונה: שנה אך ורק את מה שהתבקש בגרף, והשאר את אותם אלמנטי עמודות בקוד. בלי איור, בלי תמונה מיוצרת, בלי החלפת חומר, צבע או סגנון שלא התבקשו (לא שיש, לא פלסטלינה, לא שום חומר אחר), ובלי עמודות דקורטיביות שלא קשורות לנתונים.",
      "- נאמנות לנתונים ולהקשר השקף: אותם ערכים, תוויות קטגוריות, צירים, שנתות, יחידות ומספר עמודות בדיוק" +
        (numbers.length && numbers.length <= 40
          ? " (המספרים בהקשר: " + numbers.join(", ") + ")"
          : "") +
        ". אל תמציא ערך, אל תשמיט עמודה ואל תשנה מספר. מה שלא בהקשר, לא נכנס לגרף.",
      info.taller
        ? "- הגבהה: הגדל את גובה שטח הגרף והכפל את גובה כל עמודה באותו מקדם בדיוק, קו הבסיס משותף ומיושר, כך שההבדל בין העמודות ניכר יותר בגלל הגובה הכולל, והפרופורציות נשמרות בדיוק לפי הערכים והאחוזים. בלי לקטוע ציר ובלי להגזים הבדל מעבר לנתונים."
        : "- פרופורציות: יחס גבהי העמודות שווה בדיוק ליחס הערכים, קו בסיס משותף, בלי ציר קטוע שמגזים הבדל בלי סימון."
    ];
  }

  PS.verifyScratchEditApplied = function (instruction, before, after) {
    var chart = PS.chartEditInfo(instruction, before);
    if (chart) {
      if (normalizeEditHtml(before) === normalizeEditHtml(after))
        return { ok: false, code: "unchanged",
          reason: "המודל החזיר את התוכן בלי שום שינוי" };
      var chartVerdict = verifyChartEdit(chart, instruction, before, after);
      if (!chartVerdict.ok) return chartVerdict;
      return { ok: true };
    }
    var pf = PS.percentFillEdit(instruction, before);
    if (pf) {
      if (percentFillPresent(after, pf.percent))
        return { ok: true };
      return { ok: false, code: "percent-fill-missing",
        reason: "הקו לא ממולא ככמות האחוזים" +
          (pf.percent != null ? " (" + pf.percent + "%)" : "") +
          ": אין בתוצאה מנגנון מילוי ברוחב האחוז" };
    }
    if (normalizeEditHtml(before) === normalizeEditHtml(after))
      return { ok: false, code: "unchanged",
        reason: "המודל החזיר את התוכן בלי שום שינוי" };
    return { ok: true };
  };
  function percentFillPromptLines(instruction, originalHtml) {
    var pf = PS.percentFillEdit(instruction, originalHtml);
    if (!pf) return [];
    var p = pf.percent != null ? pf.percent : "<האחוז שבטקסט>";
    return [
      "- יישום קונקרטי לבקשה הזו: מתחת למילים יש קו־מסלול ברוחב מלא של שורת הטקסט, ובתוכו מילוי שרוחבו בדיוק " + p + "% מרוחב המסלול, כך שהמילוי מראה את כמות האחוזים בצורה ויזואלית. מבנה לדוגמה: <span class=\"percent-line\"><span class=\"percent-fill\" style=\"width:" + p + "%\"></span></span> עם CSS ממוקד: המסלול display:block, גובה וצבע רקע חלש מהפלטה, המילוי display:block, גובה מלא, צבע הדגשה מהפלטה, ומעבר width או transform כשלב נחשף. קו תחתון רגיל, text-decoration או border-bottom אחיד אינם מילוי כמות האחוזים ולא יתקבלו. האחוז עצמו נשאר כתוב במילים כמו שהוא."
    ];
  }

  var SCOPED_EDIT_RULES = [
    "- שנה אך ורק את מה שהתבקש. שום שינוי נוסף: לא ניסוח, לא צבע, לא מיקום, לא גודל, לא אנימציה ולא תוכן שלא התבקש במפורש. אם לא בטוח, השאר כמו שהוא.",
    "- שמור על השפה הוויזואלית הקיימת של המצגת: אותם צבעים, טיפוגרפיה, חומריות, תאורה, פרספקטיבה ורמת גימור כמו בהקשר שסופק, כדי שהשינוי יישב בתוך המצגת ולא ייראה ממקור אחר. בתוך השפה הזו יש לך חופש מלא באופן הביצוע.",
    "- שמור על שלבי class=\"step\" data-step ועל אנימציות קיימות כפי שהן, אלא אם השינוי עצמו נוגע בהן. אנימציה שייכת לשלב ומופעלת ממצבו הגלוי, לא ממטפל click נפרד.",
    "- תוויות לפחות 16px על החלק שהן מתארות, גוף טקסט לפחות 18px, ניגודיות גבוהה, בלי חפיפת אותיות ובלי גלישה. קריאות בקלות על מה שמאחורי הטקסט; רקע מאחורי מילים, אם יש, מעוצב מהפלטה והחומר של המצגת הזו.",
    "- בלי קבצים חיצוניים, בלי fetch/iframe/טפסים/onclick, בלי script חדש. CSS חדש רק בתוך <style> אחד עם סלקטורים ממוקדים לאלמנט או לשקף הזה בלבד, לא סלקטורים גלובליים.",
    "- איורים מוטמעים הוחלפו במצייני מקום data:image/svg+xml,ps-asset-N: שמור כל מציין כזה בדיוק כפי שהוא, אל תשנה ואל תמציא מציינים. איור חדש שנדרש מהשינוי: <img data-illustration=\"STYLE ANCHOR: <השפה הוויזואלית הקיימת של המצגת באנגלית> | <תיאור סצנה ספציפית באנגלית, בלי טקסט באיור>\" alt=\"תיאור בעברית\"> בלי src, והמערכת תשבץ אותו. סצנה חדשה בנויה מרכיבים נפרדים בשכבות עם שמות ברורים, מתואמים כשלם."
  ];

  PS.buildScratchElementEditPrompt = function (deck, instruction, scope,
      elementHtml, relevantCss, context) {
    context = context || {};
    return [
      "אתה עורך אלמנט אחד בלבד מתוך מצגת HTML קיימת. זו עריכה כירורגית, לא בנייה מחדש ולא עריכת שקף.",
      "בקשת השינוי של המשתמש: \"" + String(instruction || "").trim() + "\"",
      "המצגת: \"" + (deck.title || "") + "\". האלמנט נמצא בשקופית " +
        (scope.slideIndex + 1) + " מתוך " + scope.count +
        (context.heading ? " (\"" + context.heading + "\")" : "") + ".",
      context.parentChain
        ? "הקשר מינימלי, שרשרת ההורים של האלמנט: " + context.parentChain
        : "",
      context.slideOpening
        ? "תגית הפתיחה של השקופית (רקע ומסגרת, לא לעריכה): " +
          context.slideOpening
        : "",
      "",
      "כללים מחייבים:",
      "- החזר אך ורק את האלמנט החלופי אחד, באותו מקום ובאותו גודל ומיקום כלליים, כך שייכנס בדיוק במקום האלמנט הקיים בלי לשבור את הפריסה. אפשר להקדים <style> אחד ממוקד לאלמנט. בלי section.slide, בלי מסמך HTML, בלי הסברים ובלי גדרות Markdown.",
      "- שמור על ה־class, ה־id, ה־style, ה־data-step והממדים הקיימים של האלמנט, אלא אם השינוי עצמו מחייב לשנות אותם. המערכת ממזגת אותם בחזרה אם שכחת, אבל אל תסמוך על זה.",
      "- אם הבקשה היא החלפה לאיור בכל חומר או סגנון (ריאליסטי, פלסטלינה, צבעי מים, לגו וכל סגנון אחר), ההחלפה היא תמונה, אז החזר אך ורק <img data-illustration=\"תיאור סצנה ספציפית באנגלית כולל החומר והסגנון, בלי טקסט באיור\" alt=\"תיאור בעברית\"> עם ה־class והממדים של האלמנט הקיים, והמערכת תיצור את האיור בשרשרת האיורים ותשבץ אותו. יוצא מן הכלל: גרף נתונים ועמודותיו לעולם אינם מוחלפים באיור או תמונה, גם אם הוזכר חומר; הם נשארים בקוד, נאמנים לנתונים.",
    ].concat(SCOPED_EDIT_RULES)
      .concat(chartEditPromptLines(instruction, elementHtml, context))
      .concat(percentFillPromptLines(instruction, elementHtml)).concat([
      "",
      context.slideText || context.notesText
        ? "הקשר השקף שסביב האלמנט, לקריאה בלבד כדי שהשינוי יהיה קשור לתוכן ולנתונים. זה לא לעריכה ולא להחזרה, ואסור להמציא מעבר למה שכתוב כאן:"
        : "",
      context.slideText ? "טקסט גלוי בשקף: " + context.slideText : "",
      context.notesText
        ? "הערות דובר ונתוני השקף: " + context.notesText : "",
      context.numbers && context.numbers.length
        ? "כל המספרים בשקף: " + context.numbers.join(", ") : "",
      "",
      "CSS קיים שרלוונטי לאלמנט הזה בלבד (הוא נשאר במצגת, לא להחזיר אותו):",
      relevantCss || "(אין)",
      "",
      "האלמנט הקיים, זה כל מה שאתה עורך:",
      elementHtml
    ]).filter(function (l) { return l !== ""; }).join("\n");
  };

  PS.buildScratchSlideEditPrompt = function (deck, instruction, scope,
      slideHtml, relevantCss) {
    return [
      "אתה עורך שקופית אחת בלבד מתוך מצגת HTML קיימת. זו עריכה, לא בנייה מחדש.",
      "בקשת השינוי של המשתמש: \"" + String(instruction || "").trim() + "\"",
      "המצגת: \"" + (deck.title || "") + "\". זו שקופית " +
        (scope.slideIndex + 1) + " מתוך " + scope.count +
        ". שאר השקופיות לא נשלחו אליך ולא ישתנו.",
      "",
      "כללים מחייבים:",
      "- החזר אך ורק את השקופית החלופית אחת, <section class=\"slide\" data-slide>...</section>, בלי מסמך HTML, בלי שקופיות נוספות, בלי הסברים ובלי גדרות Markdown.",
      "- שמור על מבנה, קומפוזיציה, טקסטים, הערות aside.notes ושלבי חשיפה שלא התבקש לשנות, מילה במילה ככל האפשר. שכבת רקע אחת בלבד לשקף.",
    ].concat(SCOPED_EDIT_RULES)
      .concat(chartEditPromptLines(instruction, slideHtml, null))
      .concat(percentFillPromptLines(instruction, slideHtml)).concat([
      "",
      "CSS קיים שרלוונטי לשקופית הזו בלבד (הוא נשאר במצגת, לא להחזיר אותו):",
      relevantCss || "(אין)",
      "",
      "השקופית הקיימת, זה כל מה שאתה עורך:",
      slideHtml
    ]).filter(function (l) { return l !== ""; }).join("\n");
  };

  PS.buildScratchEditPrompt = function (deck, instruction, slideIndex) {
    var count = PS.countScratchSlides(deck.html);
    var headings = PS.scratchSlideInfo(deck.html).map(function (s, i) {
      return (i + 1) + ". " + (s.heading || "(בלי כותרת)");
    }).join("\n");
    return [
      "אתה עורך מצגת HTML קיימת שנבנתה מאפס. זו עריכה, לא בנייה מחדש.",
      "בקשת השינוי של המשתמש: \"" + String(instruction || "").trim() + "\"",
      typeof slideIndex === "number"
        ? "המשתמש נמצא כרגע בשקופית " + (slideIndex + 1) +
          ". אם הבקשה מתייחסת ל\"שקף הזה\", הכוונה לשקופית הזו."
        : "",
      "המצגת: \"" + (deck.title || "") + "\", בדיוק " + count + " שקופיות:",
      headings,
      "",
      "כללים מחייבים:",
      "- יישם רק את השינוי שהתבקש. כל שקף, עיצוב, טקסט, אנימציה ותמונה שלא התבקש לשנות נשארים בדיוק כפי שהם, מילה במילה ופיקסל בפיקסל ככל האפשר.",
      "- בדיוק " + count + " שקופיות section.slide בסוף, לא יותר ולא פחות, אלא אם הבקשה עצמה מבקשת במפורש להוסיף או למחוק שקופיות, ואז שנה בדיוק כפי שהתבקש.",
      "- שמור על העולם החזותי הקיים: אותם צבעים, טיפוגרפיה, חומריות וקומפוזיציות. אל תהפוך את המצגת לתבנית ואל תאחד את כל השקפים למבנה אחד.",
      "- שמור על החוזה הטכני: section.slide עם data-slide, שלבי class=\"step\" data-step, הערות aside.notes, window.__PS_GOTO__, postMessage ps-slide, בלי קבצים חיצוניים חוץ מ־Google Fonts, בלי fetch/iframe/טפסים/onclick.",
      "- שמור על הכוריאוגרפיה, ואם השינוי נוגע בתנועה או בחשיפה, יישר אותה לפי הכללים האלה בלי לשנות תוכן שלא התבקש:",
      CHOREOGRAPHY_LINES.join("\n"),
      MECHANISM_LINES.join("\n"),
      CREATIVE_ANIMATION_LINES.join("\n"),
      COMPOSITION_LINES.join("\n"),
      LAYERED_SCENE_LINES.join("\n"),
      "- תמונות קיימות נשארות בדיוק כמו שהן, אותו src ואותו alt, בלי data-illustration. שימו לב: איורים מוטמעים הוחלפו במצייני מקום קצרים מהצורה data:image/svg+xml,ps-asset-N כדי שהבקשה תהיה קטנה; כל מציין כזה הוא תמונה אמיתית במצגת, שמרו את ה־src שלו בדיוק כפי שהוא, אל תשנו, אל תמחקו ואל תמציאו מציינים חדשים, והמערכת תחזיר את התמונה המקורית אחרי העריכה. איור חדש שנדרש מהשינוי: <img data-illustration=\"תיאור סצנה ספציפית באנגלית, בלי טקסט באיור\" alt=\"תיאור בעברית\"> בלי src, והמערכת תשבץ אותו.",
      "- קריאות: גוף טקסט לפחות 18px, תוויות לפחות 16px על החלקים שהן מתארות, ניגודיות גבוהה, בלי חפיפות ובלי גלישה מהשקף, קריאות בקלות על מה שמאחורי הטקסט; רקע מאחורי מילים, אם יש, מעוצב מהפלטה והחומר של המצגת הזו.",
      chartEditPromptLines(instruction, deck.html, null).join("\n"),
      percentFillPromptLines(instruction, deck.html).join("\n"),
      (PS.styleGuidePrompt ? PS.styleGuidePrompt() : ""),
      "",
      "לפני החזרה בדוק: השינוי באמת יושם, מספר השקופיות נכון, ושום דבר אחר לא השתנה בלי סיבה.",
      "החזר אך ורק את מסמך ה־HTML המלא המעודכן, בלי הסברים ובלי גדרות Markdown.",
      "",
      "המסמך הקיים:",
      deck.html
    ].filter(function (l) { return l !== ""; }).join("\n");
  };

  /* ---- AI edit routing by element type (user rule) ----
     An image element replaced by an image goes through Codex
     image generation in the illustration chain, in ANY material
     or style (plasticine, watercolor, Lego, realistic...), never
     through a text model: a 7KB scoped text prompt still took
     187s hand-drawing an SVG, and a plasticine heart that was
     not "realistic" fell to Gemini text for 93s. A text element
     replaced by text (wording, font) does not need Codex at
     all: a fast model is enough. Everything else is Codex
     local first whenever it is available, with the fallback
     reason named in the status. */
  var ILLUSTRATION_STYLES = [
    [/פלסטלינה|plasticine|claymation|\bclay\b/i,
      "hand-sculpted plasticine clay model, visible fingerprints, " +
      "soft matte clay texture, stop-motion claymation look, " +
      "miniature handmade sculpture", "מפלסטלינה", "פלסטלינה"],
    [/חימר|קרמיקה|ceramic|pottery/i,
      "handmade ceramic clay sculpture, glazed pottery texture",
      "מחימר", "חימר"],
    [/לגו|lego/i,
      "built from Lego bricks, visible studs, plastic brick " +
      "construction, toy photography look", "מלגו", "לגו"],
    [/צבעי מים|אקוורל|watercolou?r/i,
      "delicate watercolor painting, translucent washes, visible " +
      "paper grain, soft bleeding edges", "בצבעי מים", "צבעי מים"],
    [/ציור שמן|שמן על בד|oil painting/i,
      "classical oil painting, visible brushstrokes, rich impasto",
      "בציור שמן", "ציור שמן"],
    [/פסטל|pastel/i, "soft pastel drawing, chalky matte pigment",
      "בפסטל", "פסטל"],
    [/גואש|gouache/i, "gouache painting, flat matte opaque colour",
      "בגואש", "גואש"],
    [/אקריליק|acrylic/i, "acrylic painting, bold flat colour areas",
      "באקריליק", "אקריליק"],
    [/עיפרון|רישום|pencil|sketch/i,
      "detailed pencil sketch, graphite shading, hand-drawn lines",
      "ברישום עיפרון", "רישום עיפרון"],
    [/פחם|charcoal/i, "charcoal drawing, deep blacks, smudged shading",
      "בפחם", "פחם"],
    [/(^|[\s"'(\[])(מ|ב|ה|ל)?דיו(?=$|[\s"')\].,;:!?])|ink drawing/i, "ink drawing, fine cross-hatching",
      "בדיו", "דיו"],
    [/אוריגמי|origami/i,
      "origami paper sculpture, crisp folded paper facets",
      "מאוריגמי", "אוריגמי"],
    [/נייר|קרטון|paper.?craft|papercraft|cardboard/i,
      "layered paper-craft sculpture, cut paper edges, handmade depth",
      "מנייר", "נייר"],
    [/(^|[\s"'(\[])(מ|ב|ה|ל)?עץ(?=$|[\s"')\].,;:!?])|wooden|wood carving/i,
      "carved wooden sculpture, visible wood grain, warm timber tones",
      "מעץ", "עץ"],
    [/(^|[\s"'(\[])(מ|ב|ה|ל)?שיש(?=$|[\s"')\].,;:!?])|marble/i, "polished marble sculpture, subtle stone veining",
      "משיש", "שיש"],
    [/אבן|stone sculpture/i, "carved stone sculpture, rough rock texture",
      "מאבן", "אבן"],
    [/זכוכית|glass sculpture/i,
      "blown glass sculpture, translucent, light refracting through it",
      "מזכוכית", "זכוכית"],
    [/קריסטל|crystal/i, "crystal sculpture, faceted, sparkling refractions",
      "מקריסטל", "קריסטל"],
    [/זהב|golden|gold sculpture/i,
      "solid gold sculpture, polished metallic shine", "מזהב", "זהב"],
    [/כסף|silver sculpture/i,
      "polished silver metal sculpture, reflective chrome-like surface",
      "מכסף", "כסף"],
    [/מתכת|metal sculpture|bronze|ברונזה/i,
      "cast metal sculpture, brushed metal surface, sculptural weight",
      "ממתכת", "מתכת"],
    [/לבד|felt/i, "soft felt craft, fuzzy wool felt texture, stitched seams",
      "מלבד", "לבד"],
    [/צמר|wool|knitted|סרוג/i,
      "knitted wool craft, soft yarn texture, handmade stitches",
      "מצמר", "צמר"],
    [/(^|[\s"'(\[])(מ|ב|ה|ל)?בד(?=$|[\s"')\].,;:!?])|fabric|textile/i, "sewn fabric craft, visible stitching and cloth texture",
      "מבד", "בד"],
    [/פלסטיק|plastic toy/i, "glossy plastic toy model, smooth molded surface",
      "מפלסטיק", "פלסטיק"],
    [/גומי|rubber/i, "matte rubber model, soft flexible material look",
      "מגומי", "גומי"],
    [/שוקולד|chocolate/i, "sculpted chocolate, glossy cocoa surface",
      "משוקולד", "שוקולד"],
    [/קרח|ice sculpture/i, "carved ice sculpture, translucent frozen surface",
      "מקרח", "קרח"],
    [/ניאון|neon/i, "glowing neon tube sculpture, bright neon light",
      "מניאון", "ניאון"],
    [/הולוגרמה|hologram/i, "translucent hologram, glowing cyan wireframe light",
      "כהולוגרמה", "הולוגרמה"],
    [/פיקסל|pixel art/i, "retro pixel art, crisp visible pixels",
      "בפיקסל ארט", "פיקסל ארט"],
    [/קומיקס|comic/i, "comic book illustration, bold ink outlines, halftone shading",
      "בסגנון קומיקס", "קומיקס"],
    [/אנימה|מנגה|anime|manga/i,
      "anime illustration, clean cel shading, expressive linework",
      "בסגנון אנימה", "אנימה"],
    [/מצויר|קרטון מצויר|cartoon/i,
      "cartoon illustration, bold shapes, clean outlines, flat colour",
      "בסגנון מצויר", "מצויר"],
    [/תלת.?ממד|3d render|3-d/i,
      "polished 3D render, soft studio lighting, smooth shaded surfaces",
      "בתלת־ממד", "תלת־ממד"],
    [/וינטג|vintage|רטרו|retro/i,
      "vintage retro illustration, aged print texture, muted palette",
      "בסגנון וינטג׳", "וינטג׳"],
    [/מינימליסטי|minimalist/i,
      "minimalist illustration, few shapes, generous negative space",
      "בסגנון מינימליסטי", "מינימליסטי"],
    [/ריאליסטי|מציאותי|צילומי|תמונה אמיתית|realistic|photorealistic|photo(?:graph)?\b/i,
      "realistic detailed rendering, anatomically and physically " +
      "accurate where relevant", "ריאליסטי", "ריאליסטי"]
  ];
  var ILLUSTRATION_NOUN =
    /איור|תמונה|ציור|דמות|illustration|image|picture|drawing|painting|render|artwork/i;
  var REPLACE_VERB =
    /החלף|תחליף|להחליף|החלפה|הפוך|תהפוך|להפוך|שנה|תשנה|לשנות|שים|תשים|צור|תיצור|צייר|תצייר|עשה|תעשה|במקום|replace|swap|turn into|convert|redraw|recreate|change|make/i;
  var TEXT_TAG = /^(H[1-6]|P|SPAN|LI|A|BUTTON|TD|TH|FIGCAPTION|LABEL|STRONG|EM|SMALL|BLOCKQUOTE)$/;
  var TEXT_REQUEST =
    /פונט|גופן|font|טקסט|כותרת|ניסוח|מילה|מילים|אותיות|תווית|הדגש|נטוי|קו תחתון|יישור|מרווח שורות|line-height|bold|italic|wording|headline/i;

  /* Any element replacement by an illustration, in any material
     or style, is an illustration-chain edit. Returns the image
     brief, or null when this is not that kind of edit (text,
     colour, size, animation, labelled diagram...). */
  PS.illustrationReplacementEdit = function (instruction, descriptor) {
    var t = String(instruction || "").trim();
    if (!t) return null;
    var d = descriptor || {};
    /* A data chart is never an illustration replacement, even
       when a material is named ("עמודות שיש"): generated columns
       cannot carry the values, labels and proportions. It stays
       a coded chart edit, faithful to the slide data. */
    if (/גרף|עמודות|עמודה|chart|graph|plot|bars?|columns?/i.test(t) ||
        /chart|graph|plot|bar-chart/i.test(
          [d.className, d.id, d.alt, d.label].join(" ")))
      return null;
    var style = null;
    for (var i = 0; i < ILLUSTRATION_STYLES.length; i++) {
      if (ILLUSTRATION_STYLES[i][0].test(t)) {
        style = ILLUSTRATION_STYLES[i]; break;
      }
    }
    var hasNoun = ILLUSTRATION_NOUN.test(t);
    var replace = REPLACE_VERB.test(t);
    var styleChange = /(סגנון|חומר|מראה|סטייל|style|material|look)/i.test(t) &&
      /(שנה|תשנה|החלף|תחליף|הפוך|תהפוך|change|make|turn)/i.test(t);
    /* "מראש" is not "made of", and "שישמור" is not marble:
       the מ/ב prefix counts only attached to the material word
       itself ("מפלסטלינה", "בצבעי מים"), never any מ-word. */
    var madeOf = /(עשוי מ|עשויה מ|בסגנון|made of|in the style)/i.test(t) ||
      !!(style && new RegExp("(^|\\s)[מב]" +
        String(style[3]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .test(t));
    /* Text/font/colour-only edits stay text edits, even when a
       material word rides along ("שנה את צבע הלב לזהב"). */
    var textOnly = TEXT_REQUEST.test(t) && !hasNoun && !madeOf;
    var colorOnly = /(צבע|color|colour)/i.test(t) && !hasNoun && !madeOf;
    var diagramOnly = /(תרשים|דיאגרמה|גרף|diagram|chart)/i.test(t) &&
      !hasNoun && !style;
    if (textOnly || colorOnly || diagramOnly) return null;
    var trigger = (style && (replace || styleChange || madeOf)) ||
      (hasNoun && replace);
    if (!trigger) {
      /* Generic replacement of a visual element by another
         visual ("תחליף את הלב בלב אחר", "replace the car with
         a bus"): still an image, still the illustration chain.
         Text elements are excluded: text is replaced by text. */
      var visualTag = /^(IMG|SVG|FIGURE|CANVAS|VIDEO|DIV)$/
        .test(String(d.tag || "").toUpperCase());
      var genericReplace = /(החלף|תחליף|להחליף|במקום|replace|swap)/i.test(t) &&
        /(^|\s)(ב(?!שקף|שקופית|פתיחה|סיום|התחלה|צבע|גודל)\S+|ל\S+|with|by)/i.test(t) &&
        !TEXT_REQUEST.test(t) &&
        !/(צבע|גודל|מיקום|אנימצי|color|size|position)/i.test(t);
      if (!(visualTag && genericReplace)) return null;
    }
    if (TEXT_TAG.test(String(d.tag || "").toUpperCase()) &&
        !hasNoun && !style)
      return null;
    var known = [
      [/לב|heart/i, "anatomical human heart, front view, coronary arteries clearly visible", "לב אנטומי"],
      [/מוח|brain/i, "anatomical human brain, side view", "מוח אנטומי"],
      [/ריאה|ריאות|lung/i, "anatomical human lungs, front view", "ריאות אנטומיות"],
      [/כבד|liver/i, "anatomical human liver", "כבד אנטומי"],
      [/כליה|כליות|kidney/i, "anatomical human kidney", "כליה אנטומית"],
      [/עין|eye/i, "anatomical human eye, detailed iris", "עין אנטומית"],
      [/מנוע|engine/i, "car engine, detailed mechanical parts", "מנוע"],
      [/רכב|מכונית|car/i, "car, three-quarter front view", "רכב"],
      [/מזגן|air.?condition/i, "wall air conditioner unit", "מזגן"],
      [/ירח|moon/i, "the moon", "ירח"],
      [/שמש|sun/i, "the sun", "שמש"]
    ];
    var hay = t + " " + (d.alt || "") + " " + (d.label || "") + " " +
      (d.id || "") + " " + (d.className || "");
    var subject = "", altBase = "";
    for (var k = 0; k < known.length; k++) {
      if (known[k][0].test(hay)) {
        subject = known[k][1]; altBase = known[k][2]; break;
      }
    }
    if (!subject) {
      var english = [d.alt, d.label, d.id, d.className].join(" ")
        .replace(/scene[-_]/gi, " ").replace(/[-_]/g, " ")
        .replace(/[^A-Za-z ]+/g, " ").replace(/\s+/g, " ").trim();
      subject = english ||
        ("the subject described in this Hebrew request: \"" + t + "\"");
      altBase = (d.alt || d.label || t).slice(0, 60);
    }
    var styleEn = style ? style[1]
      : "clean detailed illustration, same subject and composition " +
        "as the element it replaces";
    var alt = altBase + (style ? " " + style[2] : " חדש");
    if (alt.length > 80) alt = alt.slice(0, 80);
    /* What the user asked for is what the user gets: the full
       request travels verbatim and dominates the brief. The
       old brief reduced it to a subject label plus a material
       clause ("anatomical human heart... Material: plasticine"),
       and the anatomical subject, reinforced by generic
       "rich detail" quality lines, overrode the material: a
       plasticine heart came back as almost the same realistic
       anatomical heart, twice. Subject wording below only
       identifies WHAT is replaced; the user's words decide
       material, style, colours, pose and every other detail. */
    var realistic = style && style[3] === "ריאליסטי";
    return {
      prompt: "USER REQUEST (verbatim, in Hebrew, follow it " +
        "exactly and completely, every detail): \"" + t + "\"\n" +
        "Create exactly what the user asked for, nothing else. " +
        "The requested material/style dominates the WHOLE image: " +
        styleEn + ". Every part of the subject is made of that " +
        "material / in that style.\n" +
        "Subject being replaced (identification only, its " +
        "wording never overrides the user's request): " + subject +
        ", shown entirely in the requested material/style.\n" +
        (style && !realistic
          ? "NOT realistic, NOT photorealistic, NOT a photograph, " +
            "NOT a CGI or anatomical render, NOT glossy digital " +
            "illustration. Words like anatomical/realistic in the " +
            "subject description name only the shape, never the " +
            "rendering style.\n"
          : "") +
        "Centered, isolated subject, no text, no labels, no watermark",
      alt: alt,
      styleLabel: style ? style[3] : "איור חדש"
    };
  };
  /* Back-compat name: realistic is just one style among many. */
  PS.realisticIllustrationEdit = PS.illustrationReplacementEdit;

  /* Routing by element type, decided before any provider check:
     illustration (image element -> Codex image gen), text-fast
     (text element -> fast model, no Codex needed), or
     codex-first (everything else). */
  PS.scratchEditRoute = function (instruction, scope) {
    scope = scope || {};
    var t = String(instruction || "").trim();
    if (scope.kind === "element") {
      var ill = PS.illustrationReplacementEdit(t, scope.descriptor);
      if (ill)
        return { kind: "illustration", illustration: ill,
          reason: "אלמנט תמונה מוחלף בתמונה (" + ill.styleLabel +
            ") דרך Codex בשרשרת האיורים" };
    }
    var d = scope.descriptor || {};
    var textTag = TEXT_TAG.test(String(d.tag || "").toUpperCase());
    var textClass = /(label|title|caption|heading|text)/i
      .test(d.className || "");
    if (!PS.percentFillEdit(t, "") &&
        ((scope.kind === "element" && (textTag || textClass ||
          TEXT_REQUEST.test(t))) ||
        (scope.kind === "slide" && TEXT_REQUEST.test(t) &&
          !/(אנימצי|מבנה|קומפוזיצי|animation|layout)/i.test(t))))
      return { kind: "text-fast",
        reason: "אלמנט טקסט מוחלף בטקסט: שינוי טקסט או פונט " +
          "לא צריך Codex, מודל מהיר מספיק" };
    return { kind: "codex-first",
      reason: "Codex מקומי ראשון כשהוא זמין" };
  };

  /* Edit-size routing: a small focused change does not need the
     strong overloaded model. Illustration replacement and text
     edits are small by definition; only a large or structural
     request uses the strong selected model when it falls back
     to the API chain. */
  PS.classifyScratchEdit = function (instruction) {
    var t = String(instruction || "").trim();
    if (PS.illustrationReplacementEdit(t, null))
      return { size: "small", reason: "החלפת אלמנט באיור בשרשרת האיורים" };
    if (!PS.percentFillEdit(t, "") && TEXT_REQUEST.test(t) &&
        !/(כל המצגת|בכל השקופיות|every slide|whole deck)/i.test(t))
      return { size: "small", reason: "שינוי טקסט או פונט ממוקד" };
    /* Hard-structural requests are large no matter what. But a
       scope phrase alone ("בכל המצגת") must not promote a simple
       attribute change to the strong model: "שהמכונית לאורך כל
       המצגת תהיה אדומה" is a color change, and classifying it
       large sent it to overloaded Hydrogen and a 429. */
    var hard = /בנה מחדש|לבנות מחדש|עיצוב מחדש|שנה את המבנה|מבנה חדש|הוסף שקופית|שקופית נוספת|עוד שקף|מחק שקופית|הסר שקופית|פחות שקף|סיפור חדש|אנימצי|חשיפה הדרגתית|תרשים חדש|איור חדש|תמונה חדשה|redesign|rebuild|restructure|add a slide|new diagram/i.test(t) ||
      !!PS.percentFillEdit(t, "");
    if (hard)
      return { size: "large", reason: "בקשה מבנית או מורכבת" };
    var scope = /כל המצגת|בכל השקופיות|כל השקפים|לאורך כל|every slide|whole deck/i.test(t);
    var simpleAttr = /צבע|אדומ|כחול|ירוק|צהוב|שחור|לבן|ורוד|סגול|כתום|אפור|חום|זהב|כסף|גופן|פונט|גודל|הגדל|הקטן|מיקום|הזז|כותרת|ניסוח|מילה|טקסט|color|font|size/i.test(t);
    if (scope && !simpleAttr)
      return { size: "large", reason: "שינוי בכל המצגת בלי תכונה ממוקדת" };
    var parts = (t.match(/[,;\n]/g) || []).length +
      (t.match(/וגם|ואז|בנוסף/g) || []).length;
    if (t.length > 220 || parts >= 3)
      return { size: "large", reason: "בקשה ארוכה או מרובת שינויים" };
    return { size: "small", reason: "שינוי קטן וממוקד" };
  };
  var FAST_EDIT_MODELS = { gemini: "gemini-3.8-flash", openai: "gpt-4o-mini" };

  PS.aiEditScratchDeck = function (opts) {
    opts = opts || {};
    var deck = opts.deck;
    var instruction = String(opts.instruction || "").trim();
    var onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    if (!PS.isHtmlDeck(deck))
      return Promise.reject(new Error("עריכת AI זמינה למצגת מאפס פתוחה."));
    if (!instruction)
      return Promise.reject(new Error("כתבו מה לשנות במצגת."));
    var originalCount = PS.countScratchSlides(deck.html);
    var plannerLabel = "";
    var companionAvailable = false;
    var companionFragmentEdit = true;
    function cancelled() {
      return typeof opts.isCancelled === "function" && opts.isCancelled();
    }
    function cancelError() {
      var e = new Error("העריכה בוטלה. המצגת נשארה כמו שהייתה.");
      e.cancelled = true;
      return e;
    }
    var editSize = PS.classifyScratchEdit(instruction);
    /* Scope first: element > slide > deck. A focused edit never
       sends or returns the whole deck, however it is routed. */
    var scope = PS.resolveScratchEditScope(deck, instruction, opts);
    var route = PS.scratchEditRoute(instruction, scope);
    var illustrationEdit = route.kind === "illustration"
      ? route.illustration : null;
    /* Say the scope and the size BEFORE any provider check, so
       the first thing on screen proves whether this edit is
       element / slide / whole deck. A user who watched a
       one-heart edit run 162s on "the existing deck" had no
       way to see the scope had widened. */
    onStatus(scope.kind === "element"
      ? "עריכה ממוקדת באלמנט אחד בלבד (" +
        descriptorLabel(scope.descriptor) + ", שקופית " +
        (scope.slideIndex + 1) + "): " +
        (illustrationEdit
          ? "רק הוא יוחלף באיור חדש (" + illustrationEdit.styleLabel +
            ") משרשרת האיורים, בלי מודל טקסט, לא כל "
          : "רק הוא יישלח למודל, לא כל ") +
        "המצגת (" + Math.max(1, Math.round(deck.html.length / 1024)) +
        "KB). בודק מי יבצע…"
      : scope.kind === "slide"
        ? "עריכה ממוקדת בשקופית " + (scope.slideIndex + 1) +
          " בלבד: רק היא תישלח למודל, לא כל המצגת (" +
          Math.max(1, Math.round(deck.html.length / 1024)) +
          "KB). בודק מי יבצע…"
        : "עריכה בהיקף כל המצגת (" +
          Math.max(1, Math.round(deck.html.length / 1024)) +
          "KB), כי הבקשה נוגעת לכל המצגת או למספר השקופיות. " +
          "בודק מי יבצע…");
    var apiProvider = opts.provider || "gemini";
    var apiModel = (editSize.size === "small" ||
        route.kind === "text-fast")
      ? (FAST_EDIT_MODELS[apiProvider] || opts.model) : opts.model;
    function apiLabel() {
      var name = (PS.AI_PROVIDERS && PS.AI_PROVIDERS[apiProvider]
        ? PS.AI_PROVIDERS[apiProvider].name : "מודל API");
      return name + (apiModel ? " (" + apiModel + ")" : "");
    }
    function apiCall(prompt, validate) {
      if (!String(opts.apiKey || "").trim())
        return Promise.reject(new Error(
          "אין Codex זמין ואין מפתח API לגיבוי. הפעילו את השרת המקומי " +
          "(companion/start-companion.bat) או הוסיפו מפתח Gemini במחולל."));
      if (!PS.callAiText)
        return Promise.reject(new Error("מודל ה־API אינו זמין לעריכת AI."));
      /* Whole provider chain: a large edit on a busy strong
         model walks to Flash and the other alternatives with
         retries instead of dying on one 429. */
      return PS.callAiText(apiProvider, opts.apiKey, apiModel,
        prompt, onStatus, { retryDelays: opts.retryDelays,
          chainRounds: opts.chainRounds,
          chainRetryDelayMs: opts.chainRetryDelayMs,
          retryLabel: "ליישם את השינוי",
          validate: validate,
          timeoutMs: opts.requestTimeoutMs || 300000 });
    }
    function codexCall(prompt, validate, callOpts) {
      callOpts = callOpts || {};
      return PS.buildHtmlWithCodex(prompt, {
          companionUrl: opts.companionUrl,
          signal: opts.signal,
          model: PS.normalizeCodexModel
            ? PS.normalizeCodexModel(opts.codexModel) : opts.codexModel,
          mode: callOpts.mode || "document",
          effort: callOpts.effort ||
            (editSize.size === "small" ? "minimal" : "medium") })
        .then(function (text) {
          if (typeof validate === "function" && !validate(text)) {
            var err = new Error("Codex מקומי החזיר פלט לא תקין, המצגת לא שונתה.");
            err.code = "INVALID_OUTPUT";
            throw err;
          }
          return text;
        });
    }
    var providerCall = null;
    function chooseProvider() {
      function useApi(reason) {
        if (opts._editTriedApi) {
          /* API chain already exhausted; do not loop back */
          plannerLabel = "Codex מקומי";
          throw new Error("העריכה נכשלה בשני הנתיבים. " + apiLabel() +
            ": " + (opts._apiFailure || "עומס") +
            ". Codex מקומי: " + reason + ". המצגת לא שונתה.");
        }
        plannerLabel = apiLabel();
        providerCall = apiCall;
        onStatus("עריכת ה־AI עוברת ל־" + plannerLabel +
          (editSize.size === "small"
            ? " (מודל מהיר, כי זה " + editSize.reason + ")" : "") +
          ". הסיבה שלא Codex מקומי: " + reason + ".");
        return false;
      }
      /* Codex local first, always, when available. The stored
         planner preference from the generator must not silently
         route edits to Gemini: it did, and a busy Gemini then
         answered 429 while the local server sat open. Only the
         internal fallback after a failed Codex attempt
         (_editFellBack) goes straight to the API. */
      if (opts._editFellBack) {
        plannerLabel = apiLabel();
        providerCall = apiCall;
        return Promise.resolve(false);
      }
      /* Text element, text change: a fast model is enough and
         Codex is not needed at all, so it goes straight there
         without even probing the companion. Only when the fast
         chain already failed (_editTriedApi) or there is no API
         key does this fall through to Codex local. */
      if (route.kind === "text-fast" && !opts._editTriedApi &&
          String(opts.apiKey || "").trim()) {
        plannerLabel = apiLabel();
        providerCall = apiCall;
        onStatus(route.reason + ". העריכה עוברת ל־" + plannerLabel +
          " (מודל מהיר), בלי Codex.");
        return Promise.resolve(false);
      }
      if (route.kind === "text-fast" && !opts._editTriedApi)
        onStatus(route.reason + ", אבל אין מפתח API למודל מהיר, " +
          "אז בודקים את Codex המקומי במקום.");
      if (!PS.checkCompanion || !PS.buildHtmlWithCodex)
        return Promise.resolve(useApi("גשר ה־Codex לא נטען בעמוד"));
      onStatus("בודק את שרת ה־Codex המקומי לפני עריכת ה־AI…");
      return PS.checkCompanion({ companionUrl: opts.companionUrl,
          timeoutMs: 9000, retries: 1 })
        .then(function (health) {
          companionAvailable = !!health;
          companionFragmentEdit = !!(health && health.capabilities &&
            health.capabilities.fragmentEdit);
          var blocker = PS.companionScratchBlocker
            ? PS.companionScratchBlocker(health)
            : (health && PS.companionScratchReady &&
               PS.companionScratchReady(health) ? null : "השרת המקומי לא מוכן");
          if (!blocker) {
            /* Codex local first whenever it is available, even
               when the answering companion is an old instance
               without fragment mode: silently diverting to
               Gemini while the local server sits open is exactly
               what the user reported. The status warns that the
               old instance may be slow and names the fix; Gemini
               is reached only if the Codex attempt itself fails,
               with that failure as the stated reason. */
            plannerLabel = "Codex מקומי";
            providerCall = codexCall;
            onStatus("Codex מקומי זמין ועובד על העריכה" +
              (editSize.size === "small" ? " (" + editSize.reason + ")" : "") +
              " (שרת גרסה " + (health.version || "?") +
              (scope.kind !== "deck"
                ? companionFragmentEdit
                  ? ", מצב פרגמנט פעיל: רק ה" +
                    (scope.kind === "element" ? "אלמנט" : "שקופית") +
                    " נשלח וחוזר"
                  : ", בלי מצב פרגמנט: מופע שרת ישן עונה, " +
                    "העריכה ב־Codex עלולה להיות אטית. סגרו את כל " +
                    "חלונות השרת הישנים והריצו start-companion.bat " +
                    "מהתיקייה החדשה"
                : "") + ")…");
            return true;
          }
          return useApi(blocker);
        }).catch(function (err) {
          return useApi("בדיקת שרת ה־Codex המקומי נכשלה (" +
            (err && err.message ? err.message : "שגיאה לא ידועה") + ")");
        });
    }
    function generate(prompt, label) {
      if (cancelled()) return Promise.reject(cancelError());
      onStatus(label);
      return providerCall(prompt, function (text) {
        return !!PS.extractHtmlDocument(text);
      }, { mode: "document" }).then(function (text) {
        if (cancelled()) throw cancelError();
        var html = PS.extractHtmlDocument(text);
        if (!html) throw new Error("המודל לא החזיר מסמך HTML תקין, המצגת לא שונתה.");
        return PS.sanitizeScratchHtml(html).html;
      });
    }
    /* Scoped edit: send only the element (or slide) plus minimal
       context, receive only that fragment, splice it back at the
       exact byte range. No finalize, no global fixes, no refill
       elsewhere: the rest of the deck is byte-for-byte identical,
       and a one-element change no longer waits minutes while the
       model re-emits every slide. */
    function scopedEdit() {
      var src = deck.html;
      var root = parseTagTree(src);
      var slides = collectSlides(root, []);
      var slide = slides[scope.slideIndex];
      if (!slide) throw new Error("השקופית לעריכה לא נמצאה, המצגת לא שונתה.");
      var fragment, context = {}, scopeLabel;
      if (scope.kind === "element") {
        var found = locateScratchAddress(src, scope.address);
        if (!found)
          throw new Error("האלמנט לעריכה לא נמצא בקוד המצגת, המצגת לא שונתה.");
        fragment = nodeOuter(src, found.target);
        var chain = [], n = found.target.parent;
        while (n && n !== slide && n.tag !== "#root") {
          var d = scratchNodeDescriptor(src, n);
          chain.unshift(d.tag.toLowerCase() +
            (d.id ? "#" + d.id : "") +
            (d.className ? "." + d.className.split(/\s+/).join(".") : ""));
          n = n.parent;
        }
        context.parentChain = chain.join(" > ");
        context.slideOpening = src.slice(slide.tagStart,
          Math.min(slide.tagEnd, slide.tagStart + 320));
        var infos = PS.scratchSlideInfo(src);
        context.heading = infos[scope.slideIndex]
          ? infos[scope.slideIndex].heading : "";
        /* slide + data context, read-only: without it the model
           invents something unrelated to the numbers/content */
        var slideCtx = PS.scratchSlideEditContext(src, scope.slideIndex);
        if (slideCtx) {
          context.slideText = slideCtx.slideText;
          context.notesText = slideCtx.notesText;
          context.numbers = slideCtx.numbers;
        }
        scopeLabel = "האלמנט " + descriptorLabel(scope.descriptor) +
          " בשקופית " + (scope.slideIndex + 1) + " בלבד";
      } else {
        fragment = nodeOuter(src, slide);
        scopeLabel = "שקופית " + (scope.slideIndex + 1) + " בלבד";
      }
      if (illustrationEdit) {
        if (cancelled()) return Promise.reject(cancelError());
        onStatus("החלפת אלמנט באיור (" +
          illustrationEdit.styleLabel + ") ב" + scopeLabel +
          ": בלי מודל טקסט ובלי ציור SVG בקוד. Codex מקומי יוצר " +
          "את התמונה ב־image gen בנתיב המהיר (תור נפרד, מאמץ " +
          "מינימלי, תמונה אחת 1024x576), ורק אם הוא נכשל עוברים " +
          "לגיבוי חינמי עם הסיבה בסטטוס…");
        /* Inherit the replaced element's background nature: had
           a background -> matching background; had none -> no
           background at all, isolated subject over the slide. */
        var elementBg = PS.scratchElementBackground(src, fragment);
        var slideBg = PS.scratchSlideBackground(src, scope.slideIndex);
        var bgColor = elementBg.mode === "match"
          ? (elementBg.color || slideBg) : slideBg;
        onStatus(elementBg.mode === "match"
          ? "לאלמנט המקורי היה רקע, האיור החדש ייווצר עם רקע תואם (" +
            bgColor + ")."
          : "לאלמנט המקורי לא היה רקע, האיור החדש יהיה בלי רקע, " +
            "מבודד מעל השקף בלי מלבן זר.");
        var illCtx = PS.scratchSlideEditContext(src, scope.slideIndex);
        var illPrompt = illustrationEdit.prompt + (illCtx &&
          (illCtx.slideText || illCtx.notesText)
          ? "\nSLIDE CONTEXT (the slide this element sits on; the " +
            "image must belong to this content, same subject and " +
            "meaning, invent nothing beyond it): " +
            (illCtx.heading ? illCtx.heading + ". " : "") +
            illCtx.slideText.slice(0, 1200) +
            (illCtx.notesText
              ? " Speaker notes/data: " + illCtx.notesText.slice(0, 800)
              : "")
          : "");
        var slot = '<img data-illustration="' +
          illPrompt.replace(/"/g, "&quot;") +
          '" alt="' + illustrationEdit.alt.replace(/"/g, "&quot;") +
          '" style="object-fit:contain' +
          (elementBg.mode === "match" && bgColor
            ? ";background:" + bgColor : "") + '">';
        var fillOptsFast = Object.assign({}, opts, {
          visualMode: "free-ai",
          companionAvailable: true,
          backgroundColor: bgColor, backgroundMode: elementBg.mode });
        return fillIllustrations(slot, fillOptsFast, onStatus)
          .then(function (filled) {
            if (cancelled()) throw cancelError();
            var mergedFast = PS.replaceScratchElementHtml(
              src, scope.address, filled.html);
            if (!mergedFast ||
                PS.countScratchSlides(mergedFast) !== originalCount)
              throw new Error("החלפת האלמנט באיור נכשלה, " +
                "המצגת לא שונתה.");
            return { html: mergedFast, summary: filled.summary,
              scoped: true };
          });
      }
      var relevantCss = PS.scratchRelevantCss(src, fragment,
        context.parentChain + " " + (context.slideOpening || ""));
      /* compact embedded assets inside fragment+CSS together, so
         placeholders are unique across both and restore exactly */
      var marker = "\n<!--ps-scoped-css-->\n";
      var compact = PS.compactScratchAssets(fragment + marker + relevantCss);
      var splitAt = compact.html.indexOf(marker);
      var compactFragment = compact.html.slice(0, splitAt);
      var compactCss = compact.html.slice(splitAt + marker.length);
      var prompt = scope.kind === "element"
        ? PS.buildScratchElementEditPrompt(deck, instruction, scope,
            compactFragment, compactCss, context)
        : PS.buildScratchSlideEditPrompt(deck, instruction, scope,
            compactFragment, compactCss);
      onStatus("עריכה ממוקדת ב" + scopeLabel + ": נשלחים רק " +
        Math.max(1, Math.round(prompt.length / 1024)) + "KB במקום " +
        Math.max(1, Math.round(src.length / 1024)) +
        "KB של כל המצגת, ושאר המצגת נשארת זהה בייט־לבית…" +
        (plannerLabel === "Codex מקומי" && !companionFragmentEdit
          ? " שימו לב: השרת המקומי ישן ואין בו מצב פרגמנט, אז Codex " +
            "עלול להחזיר מסמך שלם והעריכה תהיה אטית. עדכנו את תיקיית " +
            "companion והפעילו מחדש את start-companion.bat."
          : ""));
      function extract(text) {
        return scope.kind === "element"
          ? PS.extractScratchElementReplacement(text, scope.address)
          : PS.extractScratchSlideReplacement(text, scope.slideIndex,
              originalCount);
      }
      if (cancelled()) return Promise.reject(cancelError());
      /* Applied or openly failed: verify the replacement against
         the request, one repair attempt with the failure named,
         then reject. Accepting an unchanged element or a plain
         underline for a percent-fill request and reporting
         success is exactly what the user caught. */
      function attempt(repairReason) {
        var fullPrompt = repairReason
          ? prompt + "\n\nהניסיון הקודם לא יישם את הבקשה: " +
            repairReason + ". יישם עכשיו את הבקשה בפועל, " +
            "\"" + instruction + "\", והחזר את ה" +
            (scope.kind === "element" ? "אלמנט" : "שקופית") +
            " עם השינוי נראה בקוד."
          : prompt;
        return providerCall(fullPrompt, function (text) {
          return !!extract(text);
        }, { mode: scope.kind,
             effort: editSize.size === "small" ? "minimal" : "medium" })
        .then(function (text) {
          if (cancelled()) throw cancelError();
          var replacement = extract(text);
          if (!replacement)
            throw new Error("המודל לא החזיר " +
              (scope.kind === "element" ? "אלמנט חלופי אחד" :
                "שקופית חלופית אחת") + ", המצגת לא שונתה.");
          replacement = PS.restoreScratchAssets(replacement, compact.assets);
          replacement = PS.restoreFilledIllustrations(fragment, replacement);
          var verdict = PS.verifyScratchEditApplied(
            instruction, fragment, replacement);
          if (!verdict.ok) {
            if (!repairReason) {
              onStatus("המודל לא יישם את הבקשה (" + verdict.reason +
                "), מנסים שוב עם הכשל מפורש…");
              return attempt(verdict.reason);
            }
            var err = new Error("העריכה לא יושמה: " + verdict.reason +
              ". המצגת לא שונתה.");
            err.code = "EDIT_NOT_APPLIED";
            throw err;
          }
          return replacement;
        });
      }
      return attempt(null)
      .then(function (replacement) {
        var fillOpts = Object.assign({}, opts, {
          companionAvailable: companionAvailable,
          backgroundColor: PS.scratchSlideBackground(src,
            scope.slideIndex),
          backgroundMode: "none" });
        /* illustration fill runs inside the fragment only */
        return fillIllustrations(replacement, fillOpts, onStatus);
      }).then(function (filled) {
        if (cancelled()) throw cancelError();
        var merged = scope.kind === "element"
          ? PS.replaceScratchElementHtml(src, scope.address, filled.html)
          : PS.replaceScratchSlideHtml(src, scope.slideIndex, filled.html);
        if (!merged || PS.countScratchSlides(merged) !== originalCount)
          throw new Error("החלפת ה" +
            (scope.kind === "element" ? "אלמנט" : "שקופית") +
            " נכשלה, המצגת לא שונתה.");
        return { html: merged, summary: filled.summary, scoped: true };
      });
    }
    function deckEdit() {
      var compact = PS.compactScratchAssets(deck.html);
      if (compact.assets.length)
        onStatus(compact.assets.length + " איורים מוטמעים הוחלפו במצייני מקום " +
          "קצרים לפני השליחה (הבקשה קטנה ב־" +
          Math.round(compact.savedBytes / 1024) + "KB) וישוחזרו אחרי העריכה…");
      var prompt = PS.buildScratchEditPrompt(
        Object.assign({}, deck, { html: compact.html }),
        instruction, opts.slideIndex);
      function attemptDeck(repairReason) {
        var fullPrompt = repairReason
          ? prompt + "\n\nהניסיון הקודם לא יישם את הבקשה: " +
            repairReason + ". יישם עכשיו את הבקשה בפועל, \"" +
            instruction + "\", והחזר את המסמך עם השינוי נראה בקוד."
          : prompt;
        return generate(fullPrompt, plannerLabel === "Codex מקומי"
          ? "Codex מקומי מיישם את השינוי על המצגת הקיימת…"
          : plannerLabel + " מיישם את השינוי על המצגת הקיימת…")
        .then(function (html) {
          var restored = PS.restoreScratchAssets(html, compact.assets);
          var verdict = PS.verifyScratchEditApplied(
            instruction, deck.html, restored);
          if (!verdict.ok) {
            if (!repairReason) {
              onStatus("המודל לא יישם את הבקשה (" + verdict.reason +
                "), מנסים שוב עם הכשל מפורש…");
              return attemptDeck(verdict.reason);
            }
            var err = new Error("העריכה לא יושמה: " + verdict.reason +
              ". המצגת לא שונתה.");
            err.code = "EDIT_NOT_APPLIED";
            throw err;
          }
          return html;
        });
      }
      return attemptDeck(null)
      .then(function (html) {
        var count = PS.countScratchSlides(html);
        var wantsCountChange = /הוסף|הוסיפ|מחק|הסר|שקופית נוספת|עוד שקף|פחות שקף/.test(instruction);
        if (count === originalCount || wantsCountChange) return html;
        var fixPrompt = [
          "ערכת מצגת HTML אבל שינית את מספר השקופיות ל־" + count +
            " במקום " + originalCount + ". הבקשה הייתה: \"" + instruction + "\"",
          "תקן ל־" + originalCount + " שקופיות בדיוק, שמור על השינוי שהתבקש ועל כל העיצוב הקיים,",
          "והחזר אך ורק את מסמך ה־HTML המלא המתוקן.", "", html
        ].join("\n");
        return generate(fixPrompt, "המודל שינה את מספר השקופיות, מתקן ל־" +
          originalCount + " בדיוק…").then(function (fixed) {
          if (PS.countScratchSlides(fixed) !== originalCount)
            throw new Error("המודל שינה את מספר השקופיות ל־" +
              PS.countScratchSlides(fixed) + " במקום " + originalCount +
              ", לכן העריכה לא התקבלה והמצגת נשארה כמו שהייתה.");
          return fixed;
        });
      }).then(function (html) {
        if (cancelled()) throw cancelError();
        var fillOpts = Object.assign({}, opts, {
          companionAvailable: companionAvailable,
          backgroundColor: PS.scratchDeckBackground(deck.html),
          backgroundMode: "none" });
        html = PS.restoreScratchAssets(html, compact.assets);
        html = PS.restoreFilledIllustrations(deck.html, html);
        return fillIllustrations(html, fillOpts, onStatus);
      }).then(function (filled) {
        return { html: PS.finalizeScratchHtml(
          PS.fixScratchTextOnImageContrast(filled.html).html),
          summary: filled.summary, scoped: false };
      });
    }
    var ready = illustrationEdit
      ? (plannerLabel = "שרשרת האיורים החינמית",
         companionAvailable = true, Promise.resolve())
      : chooseProvider();
    return ready.then(function () {
      return scope.kind === "deck" ? deckEdit() : scopedEdit();
    }).then(function (filled) {
      if (cancelled()) throw cancelError();
      var finalHtml = filled.html;
      var edited = PS.scratchDeckFromHtml(finalHtml, {
        planner: deck.planner || plannerLabel,
        slideCount: PS.countScratchSlides(finalHtml),
        themeKey: deck.theme,
        reviewSummary: deck.reviewSummary,
        visualSummary: filled.summary || deck.visualSummary });
      edited.id = deck.id;
      edited.title = deck.title;
      edited.updatedAt = Date.now();
      onStatus("השינוי יושם על ידי " + plannerLabel + ": " +
        edited.slides.length + " שקופיות" +
        (filled.scoped
          ? ", ורק ה" + (scope.kind === "element" ? "אלמנט" : "שקופית") +
            " שהתבקש השתנה, שאר המצגת זהה בייט־לבית."
          : ", העיצוב שלא התבקש לשנות נשמר."));
      return edited;
    }).catch(function (err) {
      if (err && err.cancelled) throw err;
      /* Cross-provider fallback both ways, each side once:
         Codex failure walks to the API chain, and an exhausted
         API chain walks back to local Codex. */
      if (plannerLabel === "Codex מקומי" && String(opts.apiKey || "").trim() &&
          !opts._editTriedApi && !cancelled()) {
        var codexFailure = err && err.message ? err.message : "שגיאה לא ידועה";
        onStatus("עריכה ב־Codex מקומי נכשלה (" + codexFailure +
          "), עוברים לשרשרת " + apiLabel() + " לאותו שינוי" +
          (editSize.size === "small" ? " (מודל מהיר לשינוי קטן)" : "") + "…");
        return PS.aiEditScratchDeck(Object.assign({}, opts,
          { planner: "api", _editFellBack: true, _editTriedCodex: true,
            _codexFailure: codexFailure }));
      }
      if (plannerLabel !== "Codex מקומי" && !opts._editTriedCodex &&
          !cancelled() && PS.checkCompanion && PS.buildHtmlWithCodex) {
        var apiFailure = err && err.message ? err.message : "שגיאה לא ידועה";
        onStatus("שרשרת " + plannerLabel + " לא הצליחה (" + apiFailure +
          "), מנסים את Codex המקומי לאותו שינוי…");
        return PS.aiEditScratchDeck(Object.assign({}, opts,
          { _editFellBack: false, _editTriedApi: true,
            _apiFailure: apiFailure }));
      }
      if (opts._codexFailure && err && !err.cancelled) {
        /* Never let a Gemini 429 bury why Codex was skipped. */
        throw new Error("העריכה נכשלה בשני הנתיבים. Codex מקומי: " +
          opts._codexFailure + ". " + plannerLabel + ": " +
          (err.message || "שגיאה") + " המצגת לא שונתה.");
      }
      throw err;
    });
  };
})();
