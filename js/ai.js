/* Smart build (AI): free-form request -> language model -> structured
   outline -> existing layouts. The API key lives only in this browser's
   localStorage and is sent only to the chosen provider. */
(function () {
  PS.AI_PROVIDERS = {
    gemini: {
      name: "Google Gemini",
      model: "gemini-4-hydrogen",
      models: [
        { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen — החזק ביותר", description: "החזק ביותר מבין המודלים החינמיים, לתוכן העמוק והמדויק ביותר. עלול להיות עמוס בשעות שיא; בעומס המערכת עוברת אוטומטית ל־Gemini 3.8 Flash." },
        { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash — מהיר ויציב", description: "מהיר ויציב, עם איכות גבוהה מאוד. בחירה טובה כשהמודל החזק עמוס או כשחשוב שהבנייה תסתיים בלי המתנה." },
        { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash — חלופה חינמית", description: "מודל חינמי נוסף ממשפחת Flash. שימושי כחלופה אם אחד המודלים האחרים עמוס." },
        { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite — קל ומהיר", description: "הקל והמהיר ביותר מבין האפשרויות החינמיות. מתאים למצגות פשוטות וקצרות; התוכן עשוי להיות פחות עמוק." }
      ],
      keyUrl: "https://aistudio.google.com/apikey",
      keyHelp: "איך מוציאים מפתח חינמי? נכנסים ל־aistudio.google.com/apikey, מתחברים עם חשבון גוגל, לוחצים Create API key, מעתיקים את המפתח ומדביקים כאן. שימו לב: מנוי Gemini עצמו לא נותן מפתח API — המפתח מ־AI Studio נפרד, חינמי, בלי כרטיס אשראי, עם מכסה יומית נדיבה."
    },
    openai: {
      name: "OpenAI",
      model: "gpt-4o-mini",
      models: [
        { id: "gpt-4o-mini", label: "GPT-4o mini — מאוזן וחסכוני", description: "ברירת המחדל הנוכחית: מהיר, חסכוני ומתאים לרוב המצגות. החיוב הוא לפי שימוש ב־API, בנפרד ממנוי ChatGPT." },
        { id: "gpt-6-luna", label: "GPT-6 Luna — חדש, מהיר וחסכוני", description: "מודל קטן וחדש יותר, מהיר וחסכוני. מתאים למצגות רגילות כשרוצים תגובה זריזה." },
        { id: "gpt-6.1-terra", label: "GPT-6.1 Terra — חזק ומאוזן", description: "איכות גבוהה יותר מהמודלים הקטנים, במחיר ביניים. בחירה טובה למצגות עם תוכן מורכב." },
        { id: "gpt-6.2-sol", label: "GPT-6.2 Sol — החזק ביותר כאן", description: "האפשרות החזקה ביותר בתפריט OpenAI, לתוכן העמוק ביותר. עלות השימוש גבוהה יותר מהאפשרויות הקטנות." }
      ],
      keyUrl: "https://platform.openai.com/api-keys",
      keyHelp: "אין מפתח? נכנסים לפלטפורמת OpenAI, יוצרים מפתח חדש ומדביקים כאן."
    }
  };

  function keyStorageKey(provider) { return "presentation-studio-ai-key-" + provider; }
  PS.aiLoadKey = function (provider) {
    try { return localStorage.getItem(keyStorageKey(provider)) || ""; } catch (e) { return ""; }
  };
  PS.aiLoadModel = function (provider) {
    try {
      return localStorage.getItem("presentation-studio-ai-model-" + provider) ||
        PS.AI_PROVIDERS[provider].model;
    } catch (e) { return PS.AI_PROVIDERS[provider].model; }
  };
  PS.aiSaveModel = function (provider, model) {
    try {
      if (model) localStorage.setItem("presentation-studio-ai-model-" + provider, model);
      else localStorage.removeItem("presentation-studio-ai-model-" + provider);
    } catch (e) { /* storage unavailable */ }
  };
  PS.aiSaveKey = function (provider, key) {
    try {
      if (key) localStorage.setItem(keyStorageKey(provider), key);
      else localStorage.removeItem(keyStorageKey(provider));
    } catch (e) { /* storage unavailable */ }
  };

  /* Outline generation is split into small chunks. One giant request
     for every slide (content + visualPlan + labels + notes) was the
     root cause of builds hanging: under load the strong model 503s,
     and the single fallback attempt then had to produce the whole
     deck inside one timeout. Each chunk asks for at most
     OUTLINE_CHUNK_SIZE content slides, so every request stays light
     enough to finish, and progress can be reported per chunk. */
  var OUTLINE_CHUNK_SIZE = 6;
  var OUTLINE_TIMEOUT_MS = 120000;
  PS.OUTLINE_CHUNK_SIZE = OUTLINE_CHUNK_SIZE;
  PS.OUTLINE_TIMEOUT_MS = OUTLINE_TIMEOUT_MS;

  function outlineChunks(contentCount) {
    var chunkCount = Math.max(1, Math.ceil(contentCount / OUTLINE_CHUNK_SIZE));
    var base = Math.floor(contentCount / chunkCount);
    var extra = contentCount % chunkCount;
    var chunks = [], startAt = 0;
    for (var i = 0; i < chunkCount; i++) {
      var count = base + (i < extra ? 1 : 0);
      chunks.push({ index: i, total: chunkCount, start: startAt, count: count });
      startAt += count;
    }
    return chunks;
  }
  PS.outlineChunks = outlineChunks;

  function slideHeading(item) {
    if (!item) return "";
    return String(item.heading || item.quote || item.big || item.caption || "").trim();
  }

  var SHORT_STYLE = [
    "סגנון ממדריך ה־AI של המשתמש, בתמצית: כותרת שקף היא טענה, לא תיאור גנרי. כמעט בלי מקף ארוך, בלי אימוג'י, בלי Markdown,",
    "בלי שלוש נקודות בכל שקף, בלי \"לא X אלא Y\" חוזר ובלי חשיבות ריקה. דוגמאות קונקרטיות, אורכי נקודות מגוונים,",
    "שני שקפים סמוכים לא מאותו kind. בלי כרטיסי אייקון מעל כותרת ברשת, בלי תווית pill מעל כל כותרת,",
    "בלי גרדיאנט סגול ופאנלים זכוכיתיים, בלי fade-up בכל מקום. שקף פתיחה דליל: כותרת ותת־כותרת ואיור. סיום מוגדר שסוגר את הטיעון, לא תודה גנרית."
  ].join("\n");

  /* compact=true is the recovery prompt used after a timeout: same
     slides, far less output per slide (short notes, visualPlan
     without labels), so the retry can actually finish in time. */
  function buildChunkPrompt(request, slideCount, chunk, data, visualMode, compact, styleOpts) {
    styleOpts = styleOpts || {};
    var styleMode = PS.normalizeStyleMode
      ? PS.normalizeStyleMode(styleOpts.styleMode) : (styleOpts.styleMode || "free");
    var contentCount = Math.max(1, slideCount - 2);
    var first = chunk.index === 0;
    var existing = ((data && data.slides) || []).map(function (item, i) {
      return (i + 1) + ". " + (slideHeading(item) || "(ללא כותרת)");
    }).join("\n");
    var lines = [
      "אתה בונה מתווה למצגת מקצועית. בקשת המשתמש: \"" + request + "\"",
      "המצגת כולה: " + slideCount + " שקופיות, מהן " + contentCount +
        " שקפי תוכן (שער וסיום מתווספים אוטומטית).",
      "עכשיו בנה רק את חלק " + (chunk.index + 1) + " מתוך " + chunk.total +
        ": בדיוק " + chunk.count + " שקפי תוכן, שהם שקפי התוכן " +
        (chunk.start + 1) + " עד " + (chunk.start + chunk.count) + " במתווה.",
      "כתוב בשפת הבקשה (אם הבקשה בעברית, הכול בעברית). תוכן מדויק, נגיש, עם דוגמאות קונקרטיות."
    ];
    if (!first) {
      lines.push("כותרת המצגת: \"" + String((data && data.title) || "") + "\"");
      if (existing) lines.push("השקפים שכבר נבנו, אל תחזור עליהם:\n" + existing);
      lines.push("המשך את המתווה באופן טבעי מהנקודה הזו. אל תכתוב שקף סיכום או תודה" +
        (chunk.index === chunk.total - 1 ? ", אבל כן סגור את הקו המחשבתי." : "."));
    }
    if (styleOpts.audience)
      lines.push("קהל היעד: " + styleOpts.audience +
        ". התאם אליו את העומק, הדוגמאות והטון.");
    if (first && PS.styleDirectionLines)
      lines = lines.concat(PS.styleDirectionLines(styleOpts));
    if (first && PS.creativeDirectionLines)
      lines = lines.concat(PS.creativeDirectionLines(
        typeof styleOpts.seed === "number" ? styleOpts.seed : 1));
    if (first && PS.previousDesignLines)
      lines = lines.concat(PS.previousDesignLines(
        styleOpts.previousDesigns));
    if (first)
      lines.push("מקצועיות וקריאות: בלי זוהר בשום צורה, בלי טקסט זוהר או מטושטש ובלי ניאון. בקשה מפורשת של המשתמש היא חובה: אם ביקש גרפים, יש שקפי chart עם נתונים אמיתיים מהתוכן, צירים וערכים; אם ביקש טבלה או אלמנט נקוב אחר, הוא מופיע. בהצגת מאמר עם תוצאות מספריות, התוצאה הראשונית והמסקנות לפי תחום מוצגות בגרפי נתונים מהמספרים של המאמר בלבד, עם מכנה ומרווח סמך כשדווח.");
    if (PS.articlePromptLines)
      lines = lines.concat(PS.articlePromptLines(
        Object.assign({}, styleOpts, { request: request }), slideCount,
        { start: chunk.start + 1, end: chunk.start + chunk.count + 1 }));
    if (PS.sourcesPromptLines && (styleOpts.sources || []).length)
      lines = lines.concat(PS.sourcesPromptLines(
        styleOpts.sources, styleOpts.sourceScope));
    else if (PS.reliabilityPromptLines)
      lines = lines.concat(PS.reliabilityPromptLines(
        [], styleOpts.sourceScope));
    lines.push("מיקוד תוכן, מחייב: המצגת עוסקת בדיוק בנושא שביקש המשתמש ומתמקדת בו בכל שקף. אם ביקש אנטומיה של העין, התוכן הוא אנטומיה של העין ולא בורח למחלות, לטיפול או לנושא סמוך; נושא סמוך רק כהקשר קצר שהנושא צריך, וחוזרים מיד לנושא. עומק בתוך הנושא עדיף על רוחב מחוצה לו.");
    lines.push("מקורות רק בהערות הדובר: השקף הנראה נקי ממקור, ממדד אמינות, מ־[S1], משורת \"מקור:\" ומתג ללא עוגן. בכל שקף עובדתי, ובמיוחד עם מספר או המלצה, כתוב בשדה notes בלבד את העוגן המדויק של כל טענה, למשל \"מקור: [S1] שם המקור, הטענה שממנו הגיעה\" או \"מקור: WHO\". טענה בלי עוגן מקור אמין מושמטת או מסומנת ב־notes בלבד \"ללא עוגן מקור, לבדיקה\", ואין ציטוט מומצא. רשימת מקורות מלאה רק ב־notes של שקף הסיום.");
    if (styleMode === "free" && PS.freeStylePromptLines) {
      if (first) lines = lines.concat(
        PS.freeStylePromptLines(styleOpts.audience, compact));
      else if (data && data.styleBrief)
        lines.push("ה־styleBrief שכבר הומצא למצגת מחייב גם את החלק הזה: " +
          JSON.stringify(data.styleBrief) +
          ". אל תחזיר styleBrief חדש, וכתוב את ה־visualPlan בתוך אותה שפה חזותית.");
    }
    lines.push(first && !compact ? PS.styleGuidePrompt() : SHORT_STYLE);
    lines.push("מונחים מקצועיים בצורה המקובלת באמת בתחום ובקהל הזה, לא בתרגום מילולי: אם המונח המקובל הוא באנגלית, כתוב אותו באנגלית; אם יש מונח עברי מקובל ומוכר, כתוב עברית ובסוגריים את האנגלית, למשל רשתית (retina); אם התרגום העברי נדיר או לא מובן מיד, אל תשאיר אותו לבדו, למשל קנים (rods) ומדוכים (cones), לא מדוכים וקנים בלי rods/cones. אותו כלל בכותרות, בנקודות, בתוויות ובהערות הדובר: בפעם הראשונה הצורה המלאה והברורה, אחר כך הצורה המקובלת הקצרה בעקביות.");
    lines.push(
      "גוון את סוגי השקפים: רובם \"bullets\", אפשר \"section\" לפתיחת פרק, \"stat\" למספר בולט,",
      "\"quote\" לציטוט, \"twoCol\" להשוואה, ו\"chart\" כשיש נתונים מספריים אמיתיים (chartType: bar/line/pie).",
      "שני שקפים סמוכים לא יהיו מאותו kind. כל שקף bullets: כותרת שהיא טענה, ו-2 עד 5 נקודות באורכים מגוונים."
    );
    if (visualMode !== "none") {
      if (compact) {
        lines.push(
          "לכל שקף החזר visualPlan קצר: {\"type\":\"layered-build|annotated-diagram|exploded-view|process-flow|comparison|data-story|hero-image\",\"baseScene\":\"one single complete scene in English, whole subject inside the frame with empty margins, same camera and background across steps, never a grid or collage, no text of any size in the image\",\"steps\":[{\"title\":\"כותרת שלב שלא חוזרת על כותרת השקף\",\"caption\":\"משפט אחד חדש\",\"scene\":\"what is added, in English\"}]}. בחר type לפי ההקשר, שלב אחד כברירת מחדל ו־2-3 שלבים רק כשהסדר עצמו מלמד, בלי labels הפעם. כל שלב מציג את החלק והכיתוב שלו יחד, לא כיתוב שמצביע על חלק שעוד לא הופיע.",
          "לכל שקף גם illustrationPrompt קצר באנגלית (סצנה ספציפית אחת, בלי טקסט באיור), icon אחד מהרשימה: " +
            PS.ICON_NAMES.join(", ") + ", ו-imageQuery של 2-4 מילים באנגלית."
        );
      } else {
        lines.push(
          "תכנון ויזואלי לכל שקף תוכן: החזר visualPlan שמסביר את הרעיון בעצמו, לא תמונה יפה ליד טקסט. כל שקף נפתח שלם, שקף פתיחה תמיד שלם. רצף מדורג רק למנגנון או מבנה שנבנה חלק אחרי חלק עם תוויות, כמו מנוע ועין; אחרת תנועה קלה בכניסה ולכל היותר חשיפה קטנה אחת בסוף. לא מפוררים רשימת נקודות, מסקנות לפי תחום או כרטיסים מקבילים לשלבים.",
          "layered-build רק כשמבנה באמת נבנה מחלקים והסדר מלמד: 2-3 שלבים. annotated-diagram להכרת חלקים של דבר אחד, התרשים גלוי מהפתיחה ותוויות נחשפות אחת אחת רק כדי לכוון את העין. exploded-view כשפירוק החלקים הוא הסיפור. process-flow לתהליך סיבתי בזמן. comparison להשוואה מול בסיס גלוי. data-story כשמספרים הם הסיפור, הגרף שלם מהפתיחה או מצטבר רק כשהצטברות היא הטענה. hero-image כשהתמונה השלמה היא ההסבר או הרגש.",
          "מבנה visualPlan: {\"type\":\"...\",\"baseScene\":\"תיאור באנגלית של הקומפוזיציה המשותפת: אותו נושא, אותה זווית, אותו רקע בכל השכבות\",\"steps\":[{\"title\":\"כותרת שלב קצרה בשפת המצגת\",\"caption\":\"משפט אחד שמסביר את השלב\",\"scene\":\"באנגלית: מה בדיוק נוסף או משתנה בשלב הזה\",\"labels\":[{\"text\":\"שם החלק בשפת המצגת\",\"x\":0.5,\"y\":0.4,\"side\":\"right\"}]}]}",
          "תווית והחלק שהיא מתארת מופיעים יחד באותו שלב בדיוק: שים תווית רק בשלב שבו החלק עצמו נוסף או כבר נראה בסצנה, לעולם לא בשלב שלפניו, כך שאין תווית שמצביעה על ריק ורק אחר כך החלק מופיע. אם הסצנה כולה גלויה מהפתיחה, תוויות יכולות להיחשף אחת אחת, אבל רק על חלקים שכבר נראים.",
          "בכל שלב 0 עד 2 תוויות, x ו-y בין 0 ל-1, בנקודה המדויקת על החלק עצמו, ובצורה המקובלת של המונח: אנגלית כשהיא המקובלת בתחום, או עברית עם אנגלית בסוגריים כשיש עברית מקובלת, למשל רשתית (retina). התוויות יוצגו כטקסט עברי גדול בשולי התמונה עם קו הצבעה נקי לנקודה, לכן באיור עצמו אין שום טקסט, גם לא תווית אנגלית זעירה כמו Stage או שם חלק. הימנע מקלוז-אפ של ידיים.",
          "האיור הוא סצנה אחת מלאה וברורה: לא גריד של כמה איורים, לא קולאז' ולא פאנלים חתוכים. הנושא כולו בתוך המסגרת עם שוליים ריקים מסביב, שום חלק לא חתוך בקצה, והוא מראה בבירור את מה שהשקף מסביר. baseScene וכל scene מתארים את הסצנה האחת הזו, לא כמה תמונות.",
          "כותרת השקף לא חוזרת בגוף: כותרות שלבים, כיתובים ונקודות לא משכפלים את כותרת השקף ולא זה את זה. כל שלב מוסיף מידע חדש.",
          "לכל שקף גם illustrationPrompt באנגלית: סצנה ספציפית אחת לאיור חדש שקשור ישירות לתוכן, לא אייקון גנרי ולא צורה מופשטת.",
          "לכל שקף בלי יוצא מן הכלל החזר גם icon מהרשימה: " + PS.ICON_NAMES.join(", ") +
            ", וגם imageQuery ספציפי באנגלית (2-4 מילים), כגיבוי חובה אם יצירת האיור נכשלת."
        );
      }
      /* composition variety in every style mode, not only free-hand */
      lines.push("לכל שקף בחר composition אחד: \"bleed\" איור ענק שמגיע לקצה השקף וכותרת בצד, \"poster\" כותרת ענקית מעל איור גדול ובלוק צבע, \"split\" איור גדול בצד אחד וטקסט בצד השני, \"stage\" במה רחבה עם מסילת שלבים. שני שקפים סמוכים לא באותה composition, והאיור בכל שקף גדול וברור, לא תמונה קטנה במרכז.");
      if (first) lines.push("החזר גם visualStyle אחד לכל המצגת: סגנון איור עקבי באנגלית (למשל flat editorial illustration, muted warm palette, soft consistent shadows).");
    }
    lines.push(compact
      ? "לכל שקף הערות דובר של משפט אחד או שניים."
      : "לכל שקף כתוב הערות דובר של 2-3 משפטים שמרחיבים על מה שעל השקף, באותו טון אנושי.");
    if (chunk.index === chunk.total - 1)
      lines.push("החזר גם closingHeading ו-closingText לשקף הסיום המוגדר: סגירת הטיעון וחזרה לשאלת הפתיחה עם תשובה, החלטה או מסר אחד חד, לא שקף תודה גנרי ולא סיכום מחדש. כותרת המצגת ותת־הכותרת הן שקף הפתיחה הדליל, בלי מלל נוסף.");
    lines.push(
      "החזר אך ורק JSON תקין במבנה הזה, בלי טקסט נוסף:",
      first
        ? (styleMode === "free"
            ? '{"title":"כותרת המצגת","subtitle":"כותרת משנה","styleBrief":{"name":"שם הכיוון","concept":"משפט אחד","palette":{"background":"#hex שהמצאת","surface":"#hex","ink":"#hex","muted":"#hex","accent":"#hex","accent2":"#hex"},"typography":{"display":"serif","body":"humanist","headlineWeight":900,"headlineScale":1.3,"tracking":"tight"},"material":"in English","composition":"in English","illustrationStyle":"in English","motif":"in English","layoutEnergy":"poster","avoid":["..."]},"visualStyle":"same as illustrationStyle","slides":['
            : '{"title":"כותרת המצגת","subtitle":"כותרת משנה","visualStyle":"consistent illustration style in English","slides":[')
        : '{"slides":[',
      '{"kind":"bullets","composition":"bleed","heading":"כותרת שקף","bullets":["נקודה","נקודה"],"notes":"הערות דובר","illustrationPrompt":"specific scene in English","icon":"gear","imageQuery":"engine cutaway","visualPlan":{"type":"layered-build","baseScene":"side cutaway, fixed camera","steps":[{"title":"שלב","caption":"הסבר","scene":"what is added"}]}},',
      '{"kind":"section","heading":"שם הפרק","notes":"הערות"},',
      '{"kind":"stat","big":"42%","caption":"הסבר קצר","heading":"הקשר","notes":"הערות"},',
      '{"kind":"quote","quote":"הציטוט","attribution":"מי אמר","notes":"הערות"},',
      '{"kind":"twoCol","heading":"השוואה","right":["נקודה","נקודה"],"left":["נקודה","נקודה"],"notes":"הערות"}',
      "]}"
    );
    return lines.join("\n");
  }
  PS.buildChunkPrompt = buildChunkPrompt;

  /* One-shot whole-deck planning prompt for local Codex. Codex is
     the art director and storyteller here: narrative arc, free-hand
     identity, per-slide composition and visual story, and content.
     The studio only mediates and renders the returned plan. Built on
     the chunk prompt so the JSON schema stays identical to the API
     path, with the story/composition brief layered on top. */
  function buildFullOutlinePrompt(request, slideCount, visualMode, styleOpts) {
    styleOpts = styleOpts || {};
    var contentCount = Math.max(1, slideCount - 2);
    var chunk = { index: 0, total: 1, start: 0, count: contentCount };
    var base = buildChunkPrompt(request, slideCount, chunk, { slides: [] },
      visualMode, false, styleOpts);
    var head = [
      "אתה המתכנן של כל המצגת, לא ממלא תבנית: אתה בונה את הקו הסיפורי, ממציא את הזהות החזותית, בוחר את הפריסה של כל שקף וכותב את התוכן. המערכת שמרנדרת רק מתווכת את התכנון שלך.",
      "קודם חשוב על הסיפור: מה המתח או השאלה שפותחים, איך כל שקף מקדם את הקו, ואיפה השיא. כותרות השקפים הן פרקי הסיפור, לא רשימת נושאים.",
      "גוון פריסות באמת: לכל שקף composition אחד מבין bleed, poster, split, stage, לפחות שלוש קומפוזיציות שונות במצגת, לעולם לא אותה קומפוזיציה בשני שקפים סמוכים, ואיור גדול ודומיננטי בכל שקף, לא תמונה קטנה במרכז הרבה ריק. טיפוגרפיה דרמטית בכותרות.",
      "לפני שאתה מחזיר, בדוק את עצמך: בדיוק " + contentCount + " שקפי תוכן במערך slides, אין שני שקפים סמוכים מאותו kind או מאותה composition, ה־styleBrief לא דומה לערכת מדף כהה וזהובה, וכל visualPlan מראה בבירור את מה שהשקף מסביר.",
      ""
    ].join("\n");
    return head + base;
  }
  PS.buildFullOutlinePrompt = buildFullOutlinePrompt;

  function extractJson(text) {
    if (!text) throw new Error("empty");
    var cleaned = String(text).replace(/```(?:json)?/g, "").trim();
    try { return JSON.parse(cleaned); } catch (e) { /* fall through */ }
    var start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("bad-json");
  }

  function hebrewError(status, providerName) {
    if (status === 400 || status === 401 || status === 403)
      return "המפתח לא התקבל על ידי " + providerName + ". בדקו שהמפתח הודבק במלואו ושהוא פעיל, ונסו שוב.";
    if (status === 429 || status === 500 || status === 503)
      return "שרתי " + providerName + " עמוסים כרגע (שגיאה " + status + "), גם אחרי כמה ניסיונות חוזרים. " +
        "זו תקלת עומס זמנית בצד Google, לא בעיית מפתח. חכו כמה דקות ונסו שוב.";
    return "הבקשה ל־" + providerName + " נכשלה (שגיאה " + status + "). נסו שוב בעוד רגע.";
  }

  function apiError(status, providerName) {
    var err = new Error(hebrewError(status, providerName));
    err.status = status;
    err.providerName = providerName;
    return err;
  }
  PS.apiError = apiError;

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  /* Transient overload / rate-limit failures get up to three retries
     with growing waits (2s, 5s, 10s). opts.onRetry(attempt, delayMs,
     err) lets the UI say in Hebrew that the server is busy. Tests can
     pass opts.delays to avoid real waiting. */
  PS.withTransientRetry = function (fn, opts) {
    opts = opts || {};
    var delays = opts.delays || [2000, 5000, 10000];
    var onRetry = typeof opts.onRetry === "function" ? opts.onRetry : function () {};
    function attempt(n) {
      return Promise.resolve().then(fn).catch(function (err) {
        var status = err && err.status;
        var transient = status === 429 || status === 500 || status === 503;
        if (!transient || n >= delays.length) throw err;
        onRetry(n + 1, delays[n], err);
        return sleep(delays[n]).then(function () { return attempt(n + 1); });
      });
    }
    return attempt(0);
  };
  function retryStatus(onStatus, what) {
    return function (attempt, delayMs, err) {
      if (typeof onStatus !== "function") return;
      onStatus("השרת עמוס כרגע (שגיאה " + (err && err.status) + "), מנסים שוב " +
        what + " בעוד " + Math.round(delayMs / 1000) + " שניות (ניסיון " + (attempt + 1) + ")…");
    };
  }


  function timeoutError() {
    var err = new Error("הבנייה לקחה יותר מדי זמן ועצרה. " +
      "ההגדרות והבקשה נשמרו: לחצו שוב על כפתור הבנייה כדי לנסות שוב, " +
      "או בחרו מודל Flash מהתפריט ופחות שקופיות.");
    err.code = "TIMEOUT";
    err.isTimeout = true;
    return err;
  }

  function fetchWithTimeout(url, options, ms) {
    var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = null;
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, ms || OUTLINE_TIMEOUT_MS);
    }
    return fetch(url, options).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === "AbortError") throw timeoutError();
      throw new Error("אין חיבור לשרת המודל. בדקו את האינטרנט ונסו שוב.");
    });
  }

  function callGeminiOnce(key, model, prompt, timeoutMs, rawText) {
    return fetchWithTimeout("https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: Object.assign(
          rawText ? { temperature: 0.85, maxOutputTokens: 65536 }
            : { responseMimeType: "application/json", temperature: 0.7 },
          /* Gemini 3/4 default to medium/high thinking, which made a
             20-slide build hang; a deck outline needs only low. */
          /gemini-([3-9]|\d{2,})/.test(model)
            ? { thinkingConfig: { thinkingLevel: "low" } } : {})
      })
    }, timeoutMs).then(function (res) {
      if (!res.ok) throw apiError(res.status, "Google Gemini");
      return res.json();
    }).then(function (data) {
      var parts = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts;
      var text = parts && parts.map(function (p) { return p.text || ""; }).join("");
      if (!text) throw new Error("המודל החזיר תשובה ריקה. נסו לנסח את הבקשה אחרת.");
      return rawText ? text : extractJson(text);
    });
  }

  function callOpenAIOnce(key, model, prompt, timeoutMs, rawText) {
    return fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify(Object.assign({
        model: model,
        messages: [{ role: "user", content: prompt }],
        temperature: rawText ? 0.85 : 0.7
      }, rawText ? {} : { response_format: { type: "json_object" } }))
    }, timeoutMs).then(function (res) {
      if (!res.ok) throw apiError(res.status, "OpenAI");
      return res.json();
    }).then(function (data) {
      var text = data && data.choices && data.choices[0] &&
        data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error("המודל החזיר תשובה ריקה. נסו לנסח את הבקשה אחרת.");
      return rawText ? text : extractJson(text);
    });
  }

  /* ---- general model routing: one fallback chain for every
     AI call (scratch build, AI edit, template outline, review).
     A busy strong model must never kill a large request: the
     chain walks every alternative model for the provider, each
     with its own transient retries and growing waits, then a
     second round after a pause, because overload is usually
     momentary. Status always names the model working now and
     why it moved. Non-transient failures (bad key) stop at
     once: another model with the same key would fail the same. */
  var GEMINI_CHAIN = ["gemini-4-hydrogen", "gemini-3.8-flash",
    "gemini-3.6-flash", "gemini-3.5-flash-lite"];
  /* OpenAI fallback only goes to equal-or-cheaper models, so a
     busy mini never silently escalates the user's API bill. */
  var OPENAI_CHAIN = ["gpt-6.2-sol", "gpt-6.1-terra",
    "gpt-6-luna", "gpt-4o-mini"];
  PS.modelFallbackChain = function (provider, model) {
    var known = provider === "openai" ? OPENAI_CHAIN : GEMINI_CHAIN;
    var at = known.indexOf(model);
    if (at < 0)
      /* custom model first, then every known alternative */
      return [model].concat(known);
    if (provider === "openai") return known.slice(at);
    /* Gemini alternatives are all free: from the selected model
       down, then wrap to the stronger ones as a last resort. */
    return known.slice(at).concat(known.slice(0, at));
  };
  function isTransientModelError(err) {
    if (!err) return false;
    if (err.isTimeout || err.code === "TIMEOUT") return true;
    return [429, 500, 502, 503, 504].indexOf(err.status) >= 0;
  }
  PS.isTransientModelError = isTransientModelError;
  function isFallbackableModelError(err) {
    if (!err) return false;
    if (isTransientModelError(err)) return true;
    /* model unavailable / empty or unusable output: the next
       model may well succeed, so keep walking the chain */
    if (err.status === 404 || err.code === "INVALID_OUTPUT") return true;
    return /תשובה ריקה|bad-json|empty/.test(err.message || "");
  }
  function modelErrorReason(err) {
    if (!err) return "שגיאה לא ידועה";
    if (err.isTimeout || err.code === "TIMEOUT") return "הבקשה ארכה מדי";
    if (err.status === 429) return "עומס או מכסה (429)";
    if (err.status) return "שגיאת שרת " + err.status;
    if (err.code === "INVALID_OUTPUT") return "החזיר פלט לא תקין";
    return err.message || "שגיאה לא ידועה";
  }

  /* One model, with recovery: transient overload (429/500/503)
     gets growing-wait retries; a timeout is NOT retried with
     the same heavy prompt, it gets one retry with the compact
     prompt, which asks for far less output and can finish. */
  function callModelWithRecovery(callOnce, prompt, compactPrompt, onStatus, opts) {
    opts = opts || {};
    function attempt(text) {
      return PS.withTransientRetry(function () {
        return callOnce(text, opts.timeoutMs);
      }, { onRetry: retryStatus(onStatus, opts.label || "לבנות את המתווה"),
           delays: opts.retryDelays });
    }
    return attempt(prompt).catch(function (err) {
      if (err && err.isTimeout && compactPrompt && compactPrompt !== prompt) {
        if (typeof onStatus === "function")
          onStatus("הבקשה ארכה מדי, מנסים שוב עם בקשה קלה יותר לאותו חלק…");
        return attempt(compactPrompt);
      }
      throw err;
    });
  }

  /* Walk the provider's whole model chain. opts.validate(text)
     may reject unusable output (e.g. not an HTML document) and
     the chain moves on instead of failing the request. */
  function callModelChain(provider, key, model, prompt, compactPrompt,
                          onStatus, opts, rawText) {
    opts = opts || {};
    var chain = PS.modelFallbackChain(provider, model);
    var rounds = Math.max(1, opts.chainRounds || 2);
    var roundDelay = typeof opts.chainRetryDelayMs === "number"
      ? opts.chainRetryDelayMs
      : (opts.retryDelays ? Math.max.apply(null, opts.retryDelays.concat([1])) : 12000);
    var tried = [];
    function status(text) {
      if (typeof onStatus === "function") onStatus(text);
    }
    function runOne(m, index, round, reason) {
      status("המודל שעובד עכשיו: " + m +
        " (חלופה " + (index + 1) + " מתוך " + chain.length +
        (rounds > 1 ? ", סבב " + round + " מתוך " + rounds : "") + ")" +
        (reason ? ". עברנו אליו כי " + reason : "") + "…");
      var callOpts = {
        retryDelays: opts.retryDelays,
        timeoutMs: opts.timeoutMs,
        label: (opts.label || "להמשיך את הבקשה") + " ב־" + m
      };
      /* Fallback models get the compact prompt when there is
         one: lighter output finishes under load. */
      var text = index === 0 && round === 1 ? prompt : (compactPrompt || prompt);
      var compact = compactPrompt && compactPrompt !== text ? compactPrompt : null;
      return callModelWithRecovery(function (t, timeoutMs) {
        var once = provider === "openai"
          ? callOpenAIOnce(key, m, t, timeoutMs, rawText)
          : callGeminiOnce(key, m, t, timeoutMs, rawText);
        return once.then(function (out) {
          if (typeof opts.validate === "function" && !opts.validate(out)) {
            var err = new Error("המודל " + m + " החזיר פלט לא תקין.");
            err.code = "INVALID_OUTPUT";
            throw err;
          }
          return out;
        });
      }, text, compact, onStatus, callOpts).then(function (out) {
        status("המודל " + m + " הצליח, ממשיכים…");
        return out;
      });
    }
    function walk(index, round, reason) {
      if (index >= chain.length) {
        if (round < rounds) {
          status("כל המודלים בשרשרת עמוסים כרגע (נוסו: " +
            chain.join(", ") + "). ממתינים " +
            Math.max(1, Math.round(roundDelay / 1000)) +
            " שניות ומתחילים סבב נוסף מהמודל " + chain[0] + "…");
          return sleep(roundDelay).then(function () {
            return walk(0, round + 1, "הסבב הקודם נגמר בעומס");
          });
        }
        var err = new Error("כל המודלים בשרשרת עמוסים כרגע, גם אחרי " +
          rounds + " סבבים וניסיונות חוזרים בהשהיה. נוסו: " +
          chain.join(", ") + ". הסיבה האחרונה: " + reason +
          ". זו תקלת עומס זמנית, לא בעיית מפתח. חכו כמה דקות ונסו שוב, " +
          "או הפעילו את שרת ה־Codex המקומי.");
        err.status = 429;
        err.chainExhausted = true;
        err.triedModels = tried.slice();
        throw err;
      }
      var m = chain[index];
      if (tried.indexOf(m) < 0) tried.push(m);
      return runOne(m, index, round, reason).catch(function (err) {
        if (!isFallbackableModelError(err)) throw err;
        var why = "המודל " + m + " לא הצליח: " + modelErrorReason(err);
        if (index + 1 < chain.length)
          status(why + ". עוברים אוטומטית למודל הבא בשרשרת: " +
            chain[index + 1] + "…");
        return walk(index + 1, round, why);
      });
    }
    return walk(0, 1, "");
  }
  PS.callModelChain = callModelChain;

  /* Raw-text model call for from-scratch HTML building and AI
     editing, through the same general fallback chain. */
  PS.callAiText = function (provider, key, model, prompt, onStatus, opts) {
    opts = opts || {};
    return callModelChain(provider, key, model, prompt, null, onStatus, {
      retryDelays: opts.retryDelays,
      chainRounds: opts.chainRounds,
      chainRetryDelayMs: opts.chainRetryDelayMs,
      timeoutMs: opts.timeoutMs || 300000,
      label: opts.retryLabel || "להמשיך את הבקשה",
      validate: opts.validate
    }, true);
  };

  function callGemini(key, model, prompt, compactPrompt, onStatus, opts) {
    opts = opts || {};
    return callModelChain("gemini", key, model, prompt, compactPrompt,
      onStatus, {
        retryDelays: opts.retryDelays,
        chainRounds: opts.chainRounds,
        chainRetryDelayMs: opts.chainRetryDelayMs,
        timeoutMs: opts.timeoutMs,
        label: opts.label || "לבנות את המתווה"
      }, false);
  }

  function callOpenAI(key, model, prompt, compactPrompt, onStatus, opts) {
    opts = opts || {};
    return callModelChain("openai", key, model, prompt, compactPrompt,
      onStatus, {
        retryDelays: opts.retryDelays,
        chainRounds: opts.chainRounds,
        chainRetryDelayMs: opts.chainRetryDelayMs,
        timeoutMs: opts.timeoutMs,
        label: opts.label || "לבנות את המתווה"
      }, false);
  }

  /* ---- automatic visuals: icon badge + free photo per slide ---- */
  function validIcon(name) {
    return name && PS.ICONS[name] ? name : null;
  }
  /* Icon as a designed object: aligned to the 96px margin, sized
     like a piece of the composition, never a sticker in a corner. */
  function addIconBadge(slide, th, iconName, kind) {
    var name = validIcon(iconName);
    if (!name) return false;
    var maxZ = Math.max.apply(null, slide.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    if (kind === "section" || kind === "cover") {
      slide.elements.push(PS.newElement("icon", {
        icon: name, color: th.accent, x: 96, y: 120, w: 168, h: 168, z: maxZ,
        opacity: 0.95, anim: { type: "zoom", delay: 150, duration: 800 }
      }));
    } else if (kind === "stat" || kind === "quote" || kind === "chart") {
      slide.elements.push(PS.newElement("icon", {
        icon: name, color: th.accent, x: 96, y: 104, w: 104, h: 104, z: maxZ,
        anim: { type: "zoom", delay: 150, duration: 750 }
      }));
    } else {
      /* bullets / twoCol: ring badge on the left margin, level with
         the headline baseline zone. */
      slide.elements.push(PS.newElement("shape", {
        shape: "circle", x: 96, y: 96, w: 104, h: 104, fill: th.deco, z: maxZ,
        anim: { type: "fade", delay: 100, duration: 700 }
      }));
      slide.elements.push(PS.newElement("icon", {
        icon: name, color: th.accent, x: 120, y: 120, w: 56, h: 56, z: maxZ + 1,
        anim: { type: "zoom", delay: 200, duration: 700 }
      }));
    }
    return true;
  }

  /* Reflow content right of a full-bleed image panel. Every element
     whose left edge falls inside the panel zone moves to the new
     text margin, preserving its right edge, so rows, rules and the
     headline stay on one alignment line. Number columns and row
     markers sit at the right edge and are untouched. */
  function reflowRightOf(slide, panelRight) {
    var textMargin = panelRight + 64;
    slide.elements.forEach(function (el) {
      if (el.role === "ghost") return;
      var rightEdge = el.x + el.w;
      if (el.x < textMargin && rightEdge > textMargin + 120) {
        var oldW = el.w;
        el.x = textMargin;
        el.w = rightEdge - textMargin;
        /* narrower measure means more wrapped lines in the same row
           pitch: scale type down so rows never collide */
        var ratio = Math.max(0.66, Math.sqrt(el.w / oldW));
        if (el.type === "text" && (el.role === "heading" || el.role === "coverTitle"))
          el.fontSize = Math.max(40, Math.round(el.fontSize * 0.8));
        else if (el.type === "text" && el.role === "stat")
          el.fontSize = Math.round(el.fontSize * 0.72);
        else if (el.type === "text" && el.role !== "kicker" && el.role !== "listNumber")
          el.fontSize = Math.max(20, Math.round(el.fontSize * ratio));
      }
    });
  }
  /* Photography as architecture: a full-height bleed panel on the
     left, text composed against it on the grid. On the panel
     variant of bullets the image simply takes the panel's place.
     Source credit goes to the speaker notes, never on the slide. */
  function addPhotoToSlide(slide, th, img, kind) {
    if (img && img.credit && PS.appendSourceCreditToNotes)
      PS.appendSourceCreditToNotes(slide, img.credit);
    var maxZ = Math.max.apply(null, slide.elements.map(function (e) { return e.z; }).concat([0])) + 1;
    var panelW = kind === "cover" || kind === "section" ? 520
      : kind === "twoCol" ? 360 : 448;
    if (kind === "bullets" && slide.variant === 1) panelW = 400;
    if (kind === "twoCol") {
      /* The photograph becomes the dominant column's panel, under a
         scrim, with its text composed over it. Compressing both
         columns beside a panel would strangle the narrow side. */
      var panel = null;
      slide.elements.forEach(function (el) {
        if (el.type === "shape" && el.fill === th.panel && el.h > 300) panel = el;
      });
      if (panel) {
        slide.elements.push(PS.newElement("image", {
          src: img.url, credit: img.credit, x: panel.x, y: panel.y,
          w: panel.w, h: panel.h, radius: 0, shadow: false, z: panel.z + 0.4,
          anim: { type: "fade", delay: 180, duration: 950 }
        }));
        slide.elements.push(PS.newElement("shape", {
          shape: "rect", x: panel.x, y: panel.y, w: panel.w, h: panel.h,
          fill: th.scrim, z: panel.z + 0.5,
          anim: { type: "fade", delay: 240, duration: 850 }
        }));
        return;
      }
      reflowRightOf(slide, panelW);
    } else if (!(kind === "bullets" && slide.variant === 1)) {
      reflowRightOf(slide, panelW);
    }
    slide.elements.push(PS.newElement("image", {
      src: img.url, credit: img.credit, x: 0, y: 0, w: panelW, h: 720,
      radius: 0, shadow: false, z: maxZ,
      anim: { type: "fade", delay: 180, duration: 950 }
    }));
    /* accent seam where image meets text zone */
    slide.elements.push(PS.newElement("shape", {
      shape: "rect", x: panelW, y: 0, w: 6, h: 720, fill: th.accent, z: maxZ + 1,
      anim: { type: "fade", delay: 260, duration: 800 }
    }));
  }
  function illustrationPromptFor(item, data, th) {
    data = data || {};
    var scene = String((item && item.illustrationPrompt) || "").trim();
    if (!scene) {
      var head = cleanText(item && item.heading);
      scene = "a concrete scene that shows: " + head;
    }
    var brief = data.styleBrief || (th && th.styleBrief) || null;
    var style = String(data.visualStyle ||
      (brief && brief.illustrationStyle) || "").trim() ||
      "flat editorial illustration, clean shapes, soft consistent shadows";
    var lines = [
      "Create one original illustration for a presentation slide.",
      "Scene: " + scene,
      "Style, consistent across the whole deck: " + style + "."
    ];
    if (brief && PS.styleBriefPromptLines)
      lines = lines.concat(PS.styleBriefPromptLines(brief, th));
    else
      lines.push("Palette: background tones that sit well with accent " + th.accent +
        " and secondary " + th.accent2 + ". Muted, tasteful, not neon, no purple-indigo gradient.");
    lines = lines.concat(PS.ILLUSTRATION_RULES || []);
    if (PS.illustrationRelevanceLines)
      lines = lines.concat(PS.illustrationRelevanceLines(item));
    lines.push(
      "No abstract 3D glass shapes, no generic geometric blobs, no sparkles or magic effects.",
      "Correct anatomy. Avoid close-ups of hands and fingers. Consistent light direction, shadows and reflections.",
      "Landscape composition, subject centered in the safe area with calm empty margins where labels will sit."
    );
    return lines.join("\n");
  }
  PS.illustrationPromptFor = illustrationPromptFor;
  function cleanText(v) {
    return PS.cleanAiText ? PS.cleanAiText(v) : String(v == null ? "" : v);
  }
  function addIllustrationToSlide(slide, th, src, kind) {
    addPhotoToSlide(slide, th, { url: src, credit: "" }, kind);
  }
  var FALLBACK_ICONS = ["target", "bulb", "chart", "people", "gear", "book", "arrow", "check"];
  function hasVisual(slide) {
    return slide.elements.some(function (el) {
      return el.type === "image" || el.type === "icon" || el.type === "chart";
    });
  }
  /* Guaranteed fallback: every slide ends with a visual. Try a free
     Wikimedia photo first (query from the model, or derived from the
     illustration scene), then an icon badge with a rotating default
     when the model gave none. Never leaves a naked slide. */
  function fallbackVisual(slide, th, item, kind, itemIndex) {
    /* an icon badge alone does not count: still try for a photo */
    if (slide.elements.some(function (el) { return el.type === "image" || el.type === "chart"; }))
      return Promise.resolve(true);
    var query = String((item && item.imageQuery) || "").trim();
    if (!query && item && item.illustrationPrompt)
      query = String(item.illustrationPrompt).split(/[^A-Za-z ]+/).join(" ")
        .trim().split(/\s+/).slice(0, 4).join(" ");
    var photo = query
      ? PS.findFreeImage(query).then(function (img) {
          if (!img) return false;
          /* Free fallback, same background blending as Codex:
             a uniform foreign rectangle is keyed out instead
             of pasted over the slide. */
          var blend = PS.blendIllustrationBackground
            ? PS.blendIllustrationBackground(img.url,
                { backgroundMode: "none",
                  backgroundColor: th && th.bgBase })
            : Promise.resolve(img.url);
          return blend.then(function (src) {
            addPhotoToSlide(slide, th,
              { url: src, credit: img.credit || "" }, kind);
            return true;
          });
        }).catch(function () { return false; })
      : Promise.resolve(false);
    return photo.then(function (placed) {
      if (placed || hasVisual(slide)) return true;
      var icon = (item && item.icon) ||
        FALLBACK_ICONS[Math.abs(itemIndex || 0) % FALLBACK_ICONS.length];
      if (!addIconBadge(slide, th, icon, kind))
        addIconBadge(slide, th, FALLBACK_ICONS[Math.abs(itemIndex || 0) % FALLBACK_ICONS.length], kind);
      return hasVisual(slide);
    });
  }
  /* Visuals per slide, driven by each slide's visualPlan.
     mode "free-ai" (default): Codex local creates the images
       (image gen, fast path); Cloudflare/free photo/icon are
       failure fallbacks only.
     mode "ai": paid Gemini illustrations.
     mode "free": one free photo reused across layers (masked
       reveal still plays), or an icon.
     mode "none": no automatic visuals.
     Layered plans generate one image per layer with a shared base
     composition; annotated/hero plans generate one image and let
     labels and zoom carry the story. A failed layer reuses the
     previous one, so the build-up never breaks mid-slide. */
  PS.enrichDeckVisuals = function (deck, items, themeKey, opts) {
    opts = opts || {};
    var mode = opts.visualMode || "free-ai";
    var th = PS.THEMES[themeKey] || PS.THEMES[deck.theme] || PS.THEMES.cinematic;
    if (deck.styleBrief && opts.data && !opts.data.styleBrief)
      opts.data.styleBrief = deck.styleBrief;
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : function () {};
    var plans = items.map(function (item, i) {
      return item && item._visualPlan ? item._visualPlan
        : PS.normalizeVisualPlan ? PS.normalizeVisualPlan(item, i)
        : { type: "hero-image", baseScene: "", steps: [{ title: "", caption: "", scene: "", labels: [] }] };
    });
    var totalLayers = plans.reduce(function (sum, plan) {
      return sum + PS.visualPlanImageCount(plan);
    }, 0);
    var doneLayers = 0;
    function progress() { doneLayers++; onProgress(doneLayers, totalLayers); }
    function noteStatus(text) {
      if (typeof opts.onStatus === "function") opts.onStatus(text);
    }

    /* Put generated layers where they belong: into the visual-story
       element when the slide has one, else as the classic panel. */
    function placeLayers(slide, item, kind, srcs, credit, meta) {
      var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
      if (visual) {
        if (item && item.icon) visual.icon = item.icon;
        if (meta) { visual.imageTitle = meta.title || "";
                    visual.imageQueryUsed = meta.query || "";
                    visual.imageSource = meta.source || ""; }
        return PS.applyVisualLayers(slide, srcs, credit);
      }
      var src = srcs.filter(Boolean)[srcs.filter(Boolean).length - 1];
      if (!src) return false;
      addPhotoToSlide(slide, th, { url: src, credit: credit || "" }, kind);
      return true;
    }
    function fallbackLayers(slide, item, kind, i, plan) {
      var count = Math.max(1, PS.visualPlanImageCount(plan));
      var query = String((item && item.imageQuery) || "").trim();
      if (!query && plan.baseScene)
        query = plan.baseScene.split(/[^A-Za-z ]+/).join(" ")
          .trim().split(/\s+/).slice(0, 4).join(" ");
      var photo = query
        ? PS.findFreeImage(query).catch(function () { return null; })
        : Promise.resolve(null);
      return photo.then(function (img) {
        if (img) {
          var blend = PS.blendIllustrationBackground
            ? PS.blendIllustrationBackground(img.url,
                { backgroundMode: "none",
                  backgroundColor: th && th.bgBase })
            : Promise.resolve(img.url);
          return blend.then(function (src) {
            var srcs = [];
            for (var k = 0; k < count; k++) srcs.push(src);
            if (placeLayers(slide, item, kind, srcs, img.credit,
                  { title: img.title, query: query, source: "wikimedia" }))
              return true;
            return false;
          });
        }
        return false;
      }).then(function (placed) {
        if (placed) return true;
        var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
        if (visual) {
          visual.icon = (item && item.icon) ||
            FALLBACK_ICONS[Math.abs(i) % FALLBACK_ICONS.length];
          return true;
        }
        return fallbackVisual(slide, th, item, kind, i);
      });
    }

    if (mode === "none") {
      items.forEach(function (item, i) {
        var slide = deck.slides[i + 1];
        var visual = slide && PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
        if (visual) visual.icon = (item && item.icon) || "star";
      });
      return Promise.resolve(deck);
    }

    if (mode === "free") {
      var jobs = items.map(function (item, i) {
        var slide = deck.slides[i + 1];
        if (!slide || !item) return Promise.resolve();
        return fallbackLayers(slide, item, item.kind || "bullets", i, plans[i])
          .then(function () {
            for (var k = 0; k < PS.visualPlanImageCount(plans[i]); k++) progress();
          });
      });
      return Promise.all(jobs).then(function () {
        deck.visualSummary = "ספק האיורים: תמונות חינמיות ואייקונים, עם חשיפה מדורגת של שלבי הסיפור הויזואלי.";
        return deck;
      });
    }

    if (mode === "free-ai") {
      var settings = opts.freeIllustration ||
        (PS.loadFreeIllustrationSettings ? PS.loadFreeIllustrationSettings() : {});
      var counts = { codex: 0, cloudflare: 0, fallbackSlides: 0 };
      var codexReason = "", cloudflareReason = "";
      var codexBroken = false, cloudflareBroken = false;
      var companionAvailable = false;

      var probe = PS.checkCompanion
        ? PS.checkCompanion({ companionUrl: opts.companionUrl })
        : Promise.resolve(null);
      return probe.then(function (health) {
        companionAvailable = !!health;
        if (!health) {
          codexBroken = true;
          codexReason = "השרת המקומי לא פועל, לכן Codex לא היה זמין.";
          noteStatus("השרת המקומי לא נמצא, מנסים Cloudflare חינמי…");
        } else if (!health.codex || health.codex.found === false ||
                   health.codex.loggedIn === false) {
          /* Only a missing binary or a logged-out Codex is a
             pre-emptive block. A feature flag that is off in
             config is turned on per illustration run with
             --enable, so Codex still gets to try first. */
          codexBroken = true;
          codexReason = (health.codex && health.codex.message) ||
            "Codex המקומי אינו מוכן ליצירת איורים.";
          noteStatus(codexReason + " מנסים Cloudflare חינמי…");
        } else {
          noteStatus("Codex מקומי יוצר את האיורים ב־image gen, שכבה על שכבה מהמנוי, בלי עלות נוספת…");
        }
        if (!PS.cloudflareConfigured || !PS.cloudflareConfigured(settings)) {
          cloudflareBroken = true;
          cloudflareReason = "Cloudflare לא מוגדר בהגדרות.";
        }

        function generateOne(prompt) {
          function tryCloudflare() {
            if (cloudflareBroken) return Promise.resolve(null);
            return PS.generateCloudflareIllustration(prompt, settings, {
              companionAvailable: companionAvailable,
              companionUrl: opts.companionUrl,
              backgroundColor: th && th.bgBase, backgroundMode: "none"
            }).then(function (src) {
              counts.cloudflare++;
              return src;
            }).catch(function (err) {
              if (!cloudflareReason)
                cloudflareReason = err && err.message ? err.message : "Cloudflare נכשל.";
              if (!err || err.code !== "CLOUDFLARE_FAILED") cloudflareBroken = true;
              return null;
            });
          }
          if (codexBroken) return tryCloudflare();
          return PS.generateCodexIllustration(prompt, {
            companionUrl: opts.companionUrl, signal: opts.signal,
            backgroundColor: th && th.bgBase, backgroundMode: "none",
            onRetry: function () {
              noteStatus("Codex לא החזיר תמונה בניסיון הראשון, " +
                "מנסה שוב ב־Codex לפני גיבוי חינמי…");
            }
          }).then(function (src) {
            counts.codex++;
            return src;
          }).catch(function (err) {
            if (err && err.code === "ABORTED") throw err;
            /* Only hard failures retire Codex for the remaining
               layers. A transient no-image failure on one layer
               must not demote every later layer to the free
               fallback without Codex trying again. */
            if (err && {
              CODEX_QUOTA: 1, CODEX_NOT_LOGGED_IN: 1,
              CODEX_NOT_FOUND: 1, COMPANION_UNAVAILABLE: 1
            }[err.code]) codexBroken = true;
            if (!codexReason)
              codexReason = err && err.message ? err.message : "Codex המקומי נכשל.";
            noteStatus("Codex לא הצליח ליצור שכבה גם בניסיון החוזר, עוברים ל־Cloudflare חינמי.");
            return tryCloudflare();
          });
        }

        var chain = Promise.resolve();
        items.forEach(function (item, i) {
          chain = chain.then(function () {
            var slide = deck.slides[i + 1];
            if (!slide || !item) return null;
            var kind = item.kind || "bullets";
            var plan = plans[i];
            var prompts = PS.visualLayerPrompts(plan, opts.data || {}, th);
            var srcs = [];
            var layerChain = Promise.resolve();
            prompts.forEach(function (prompt) {
              layerChain = layerChain.then(function () {
                return generateOne(prompt).then(function (src) {
                  srcs.push(src);
                  progress();
                });
              });
            });
            return layerChain.then(function () {
              if (srcs.some(Boolean)) {
                placeLayers(slide, item, kind, srcs, "");
                return null;
              }
              counts.fallbackSlides++;
              return fallbackLayers(slide, item, kind, i, plan);
            });
          });
        });

        return chain.then(function () {
          var parts = [];
          if (counts.codex) parts.push(counts.codex + " שכבות איור נוצרו ב־Codex מקומי מהמנוי");
          if (counts.cloudflare) parts.push(counts.cloudflare + " שכבות איור נוצרו ב־Cloudflare חינמי");
          if (counts.fallbackSlides) parts.push(counts.fallbackSlides + " שקפים קיבלו תמונה חינמית או אייקון");
          var summary = "ספק האיורים: " + (parts.join(", ") || "לא נוצרו איורים") + ".";
          var reasons = [];
          if (codexReason && counts.codex < totalLayers) reasons.push(codexReason);
          if (cloudflareReason && counts.fallbackSlides) reasons.push(cloudflareReason);
          if (reasons.length) summary += " " + reasons.join(" ");
          deck.visualSummary = summary;
          if (counts.fallbackSlides || counts.codex < totalLayers)
            deck.visualWarning = summary;
          noteStatus(summary);
          return deck;
        });
      });
    }

    /* mode "ai": paid Gemini layers, sequential with progress. */
    var failures = [], aiBroken = null, fallbackSlides = 0, aiCount = 0;
    var aiChain = Promise.resolve();
    items.forEach(function (item, i) {
      aiChain = aiChain.then(function () {
        var slide = deck.slides[i + 1];
        if (!slide || !item) return null;
        var kind = item.kind || "bullets";
        var plan = plans[i];
        var prompts = PS.visualLayerPrompts(plan, opts.data || {}, th);
        var srcs = [];
        var layerChain = Promise.resolve();
        prompts.forEach(function (prompt) {
          layerChain = layerChain.then(function () {
            if (aiBroken) { srcs.push(null); progress(); return null; }
            return PS.aiGenerateImage({
              apiKey: opts.imageApiKey || opts.apiKey,
              model: opts.imageModel,
              prompt: prompt,
              retryDelays: opts.retryDelays,
              onRetry: function (attempt, delayMs, err) {
                noteStatus("השרת עמוס כרגע (שגיאה " + (err && err.status) +
                  "), מנסים שוב ליצור שכבה בעוד " +
                  Math.round(delayMs / 1000) + " שניות…");
              }
            }).then(function (src) {
              aiCount++;
              srcs.push(src);
              progress();
            }).catch(function (err) {
              failures.push(err);
              var status = err && err.status;
              if (status === 400 || status === 403 || status === 404 || status === 429 ||
                  !String(opts.imageApiKey || opts.apiKey || "").trim()) {
                aiBroken = err;
                noteStatus("יצירת האיורים נכשלה, ממשיכים עם תמונות חינמיות ואייקונים. " +
                  (err && err.message ? err.message : ""));
              }
              srcs.push(null);
              progress();
            });
          });
        });
        return layerChain.then(function () {
          if (srcs.some(Boolean)) {
            placeLayers(slide, item, kind, srcs, "");
            return null;
          }
          fallbackSlides++;
          return fallbackLayers(slide, item, kind, i, plan);
        });
      });
    });
    return aiChain.then(function () {
      deck.visualSummary = fallbackSlides
        ? "ספק האיורים: " + aiCount + " שכבות איור נוצרו ב־Gemini, " +
          fallbackSlides + " שקפים קיבלו תמונה חינמית או אייקון."
        : "ספק האיורים: כל שכבות האיור נוצרו ב־Gemini.";
      if (failures.length) {
        var first = failures[0];
        var reason = first && first.message ? first.message : "שגיאה לא ידועה";
        deck.visualWarning =
          (fallbackSlides >= items.length
            ? "האיורים לא נוצרו. " + reason +
              " במקומם שמנו בכל שקף תמונה חינמית או אייקון, כדי שלא יישאר שקף בלי ויזואליה."
            : "חלק מהאיורים לא נוצרו. " + reason +
              " בשקפים האלה שמנו תמונה חינמית או אייקון במקום.");
        noteStatus(deck.visualWarning);
      }
      return deck;
    });
  };


  /* Last-resort completion from the existing content itself (used only
     when the continuation call also came up short): split dense slides
     and expand speaker notes into real slides. Never generic filler. */
  PS.completeStructuredSlides = function (data, contentCount) {
    var clean = PS.cleanAiText || function (v) { return String(v == null ? "" : v); };
    var items = ((data && data.slides) || []).filter(function (it) { return it && typeof it === "object"; })
      .slice(0, contentCount).map(function (it) { return Object.assign({}, it); });
    function bulletsOf(it) {
      return (it.bullets || []).map(clean).filter(Boolean);
    }
    var guard = 0;
    while (items.length < contentCount && guard++ < 200) {
      var progressed = false;
      /* split a dense bullets slide into two */
      for (var i = 0; i < items.length && !progressed; i++) {
        var b = bulletsOf(items[i]);
        if ((items[i].kind || "bullets") === "bullets" && b.length >= 4) {
          var mid = Math.ceil(b.length / 2);
          var second = Object.assign({}, items[i], {
            bullets: b.slice(mid),
            heading: clean(items[i].heading || "") + ": " + b[mid].slice(0, 42)
          });
          items[i] = Object.assign({}, items[i], { bullets: b.slice(0, mid) });
          items.splice(i + 1, 0, second);
          progressed = true;
        }
      }
      if (progressed) continue;
      /* split a two-column comparison into its two sides */
      for (var j = 0; j < items.length && !progressed; j++) {
        if (items[j].kind === "twoCol" && (items[j].right || []).length && (items[j].left || []).length) {
          var head = clean(items[j].heading || "השוואה");
          items.splice(j, 1,
            Object.assign({}, items[j], { kind: "bullets", heading: head + " - צד אחד", bullets: items[j].right }),
            Object.assign({}, items[j], { kind: "bullets", heading: head + " - הצד השני", bullets: items[j].left }));
          progressed = true;
        }
      }
      if (progressed) continue;
      /* expand rich speaker notes into a slide of their own */
      for (var k = 0; k < items.length && !progressed; k++) {
        var notes = clean(items[k].notes || "");
        var sentences = notes.split(/(?<=[.!?])\s+/).map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 12; });
        if (sentences.length >= 2) {
          items.splice(k + 1, 0, {
            kind: "bullets",
            heading: clean(items[k].heading || data.title || "המצגת") + " - לעומק",
            bullets: sentences.slice(0, 4),
            notes: notes,
            illustrationPrompt: items[k].illustrationPrompt || "",
            icon: items[k].icon || "", imageQuery: items[k].imageQuery || ""
          });
          items[k] = Object.assign({}, items[k], { notes: sentences[0] });
          progressed = true;
        }
      }
      if (progressed) continue;
      /* agenda slide derived from the real headings, once */
      var headings = items.map(function (it) { return clean(slideHeading(it)); }).filter(Boolean);
      if (headings.length >= 2 && !items.some(function (it) { return it._agenda; })) {
        items.unshift({
          kind: "bullets", _agenda: true,
          heading: clean(data.title || "המצגת") + " - מה על הפרק",
          bullets: headings.slice(0, 5),
          notes: "מפת דרכים קצרה לפני שצוללים פנימה.",
          illustrationPrompt: items[0].illustrationPrompt || "",
          icon: items[0].icon || "", imageQuery: items[0].imageQuery || ""
        });
        continue;
      }
      /* split any remaining multi-bullet slide */
      for (var m = 0; m < items.length && !progressed; m++) {
        var bb = bulletsOf(items[m]);
        if (bb.length >= 2) {
          var half = Math.ceil(bb.length / 2);
          items.splice(m + 1, 0, Object.assign({}, items[m], {
            bullets: bb.slice(half),
            heading: clean(items[m].heading || "") + ": " + bb[half].slice(0, 42)
          }));
          items[m] = Object.assign({}, items[m], { bullets: bb.slice(0, half) });
          progressed = true;
        }
      }
      if (progressed) continue;
      /* final fallback: one slide per existing heading, expanded */
      var src = items[items.length % Math.max(1, items.length)] || { heading: data.title || "המצגת" };
      items.push({
        kind: "bullets",
        heading: clean(slideHeading(src) || data.title || "המצגת"),
        bullets: [clean(src.notes || src.caption || src.subtitle || data.subtitle || "דוגמה מעשית מהחיים")],
        notes: clean(src.notes || ""),
        illustrationPrompt: src.illustrationPrompt || "",
        icon: src.icon || "", imageQuery: src.imageQuery || ""
      });
    }
    return items.slice(0, contentCount);
  };

  /* Structured model output -> deck via the existing layouts.
     opts.styleMode "free" (the default) turns data.styleBrief into
     a registered one-off theme; "fixed" uses themeKey as before. */
  PS.deckFromStructured = function (data, slideCount, themeKey, visualMode, opts) {
    if (!data || !Array.isArray(data.slides) || !data.slides.length)
      throw new Error("התשובה מהמודל לא הכילה שקפים תקינים. נסו שוב.");
    opts = opts || {};
    var styleMode = PS.normalizeStyleMode
      ? PS.normalizeStyleMode(opts.styleMode) : (opts.styleMode || "free");
    var th, deckThemeKey = themeKey, brief = null;
    if (styleMode === "free" && PS.registerFreeTheme) {
      var registered = PS.registerFreeTheme(data.styleBrief || opts.styleBrief, data);
      th = registered.theme;
      deckThemeKey = registered.key;
      brief = registered.brief;
      data.styleBrief = brief;
      if (!data.visualStyle) data.visualStyle = brief.illustrationStyle;
    } else {
      th = PS.THEMES[themeKey] || PS.THEMES.cinematic;
      deckThemeKey = PS.THEMES[themeKey] ? themeKey : "cinematic";
    }
    var L = PS.LAYOUTS;
    var clean = PS.cleanAiText || function (v) { return String(v == null ? "" : v); };
    var title = clean(data.title || "מצגת חדשה").slice(0, 90);
    var deck = PS.newDeck(title, deckThemeKey);
    deck.styleMode = styleMode;
    if (brief) deck.styleBrief = brief;
    var contentCount = Math.max(1, slideCount - 2);
    var items = PS.completeStructuredSlides(data, contentCount);
    /* Visible fields stay clean: source/reliability lines that a
       model put in bullets or captions move into the item notes. */
    if (PS.cleanStructuredSourceMarks)
      items.forEach(function (item) {
        PS.cleanStructuredSourceMarks(item); });
    var sectionIdx = 0, variant = 0, colVariant = 0, lastKind = "", prevComposition = "";

    var cover = L.cover(th, title, clean(data.subtitle || ""));
    cover.notes = "פתיחה: להציג את נושא המצגת ואת מבנה ההרצאה.";
    if (visualMode !== "ai" && visualMode !== "free-ai" && visualMode !== "none")
      addIconBadge(cover, th, data.icon || (items[0] && items[0].icon), "cover");
    deck.slides.push(cover);

    items.forEach(function (item, itemIndex) {
      var slide;
      var kind = item && item.kind;
      /* Content slides are visual stories: the plan decides how the
         idea is built on screen, step by step. Section, quote and
         stat keep their typographic layouts with a hero visual. */
      if (visualMode !== "none" && PS.buildVisualSlide &&
          (kind === "bullets" || kind === "twoCol" || kind === "chart" || !kind)) {
        var plan = PS.normalizeVisualPlan(item, itemIndex);
        item._visualPlan = plan;
        slide = PS.buildVisualSlide(th, item, plan, itemIndex, prevComposition);
        prevComposition = slide.composition || prevComposition;
        slide.notes = clean((item && item.notes) || "");
        deck.slides.push(slide);
        return;
      }
      if (kind === "section") {
        sectionIdx++;
        slide = L.section(th, clean(item.heading || "פרק חדש"), sectionIdx);
      } else if (kind === "stat") {
        slide = L.stat(th, clean(item.big || ""), clean(item.caption || ""), clean(item.heading || ""));
      } else if (kind === "quote") {
        slide = L.quote(th, clean(item.quote || item.heading || ""), clean(item.attribution || ""));
      } else if (kind === "chart") {
        var chartData = (item.chartData || []).map(function (d) {
          return { label: clean(d.label || "-"), value: +d.value };
        }).filter(function (d) { return isFinite(d.value); }).slice(0, 8);
        if (!chartData.length) chartData = [{ label: "ערך", value: 1 }];
        slide = L.chart(th, clean(item.heading || "נתונים"), chartData,
          ["bar", "line", "pie"].indexOf(item.chartType) >= 0 ? item.chartType : "bar");
      } else if (kind === "twoCol") {
        slide = L.twoCol(th, clean(item.heading || "השוואה"),
          PS.dedupeAgainstHeading ? PS.dedupeAgainstHeading(
            clean(item.heading || ""), (item.left || []).map(clean)).slice(0, 4)
            : (item.left || []).map(clean).slice(0, 4),
          PS.dedupeAgainstHeading ? PS.dedupeAgainstHeading(
            clean(item.heading || ""), (item.right || []).map(clean)).slice(0, 4)
            : (item.right || []).map(clean).slice(0, 4), colVariant++);
      } else {
        var bullets = PS.dedupeAgainstHeading
          ? PS.dedupeAgainstHeading(clean(item.heading || ""),
              (item.bullets || []).map(clean).filter(Boolean)).slice(0, 5)
          : (item.bullets || []).map(clean).filter(Boolean).slice(0, 5);
        if (!bullets.length && item.heading) bullets = [clean(item.heading)];
        /* rotate through all four compositions; the counter only
           advances on bullets slides, so panel and lead variants
           actually appear and never repeat back to back */
        slide = L.bullets(th, clean(item.heading || "נקודות מרכזיות"), bullets, variant++);
      }
      lastKind = kind || "bullets";
      slide.notes = clean((item && item.notes) || "");
      /* Icon badges are seasoning, not a template: at most every
         other content slide, never two in a row. Sections keep theirs. */
      if (visualMode !== "ai" && visualMode !== "free-ai" && visualMode !== "none" &&
          (kind === "section" || itemIndex % 2 === 0))
        addIconBadge(slide, th, item && item.icon, kind || "bullets");
      deck.slides.push(slide);
    });


    var closing = L.closing(th, title,
      clean(data.closingHeading || ""), clean(data.closingText || ""));
    closing.notes = "סיום שמחובר לתוכן: לא לסכם הכול מחדש, להשאיר את הקהל עם הנקודה האחרונה.";
    deck.slides.push(closing);
    if (PS.repairDeckLayout) PS.repairDeckLayout(deck);
    return deck;
  };

  /* Main entry: returns a Promise<deck>. Throws Error with Hebrew message. */
  PS.aiBuildDeck = function (opts) {
    var provider = PS.AI_PROVIDERS[opts.provider] ? opts.provider : "gemini";
    var info = PS.AI_PROVIDERS[provider];
    var key = String(opts.apiKey || "").trim();
    var request = String(opts.request || "").trim();
    var slideCount = PS.resolveSlideCount
      ? PS.resolveSlideCount(request, opts.slideCount)
      : Math.max(4, Math.min(40, parseInt(opts.slideCount, 10) || 12));
    if (!request) return Promise.reject(new Error("כתבו מה לבנות — למשל: מצגת שמסבירה את בסיס החשמל."));
    /* Codex-first planning needs no API key. The key is only the
       fallback planner, so it is required only when the API path is
       actually taken (see planPhase below). */
    var planner = opts.planner === "api" ? "api" : "codex";
    var codexPlanned = false;
    var plannerLabel = "";
    var model = String(opts.model || "").trim() || info.model;
    var rawOnStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    /* Heartbeat: a long model call must never look like a frozen
       screen. While a chunk is in flight the status line keeps
       updating with elapsed time, on top of the last stage text. */
    var lastStatus = "";
    function onStatus(text) { lastStatus = text; rawOnStatus(text); }
    function withHeartbeat(fn) {
      var started = Date.now();
      var timer = setInterval(function () {
        var secs = Math.max(1, Math.round((Date.now() - started) / 1000));
        rawOnStatus(lastStatus + " (עדיין עובד, עברו " + secs + " שניות)");
      }, opts.heartbeatMs || 10000);
      function done(v) { clearInterval(timer); return v; }
      return Promise.resolve().then(fn).then(done, function (err) {
        clearInterval(timer); throw err;
      });
    }
    var callOpts = {
      retryDelays: opts.retryDelays,
      timeoutMs: opts.requestTimeoutMs || OUTLINE_TIMEOUT_MS
    };
    function callModel(prompt, compactPrompt) {
      return provider === "openai"
        ? callOpenAI(key, model, prompt, compactPrompt, onStatus, callOpts)
        : callGemini(key, model, prompt, compactPrompt, onStatus, callOpts);
    }
    /* Once Codex planned the deck, continuations and the content
       self-review also go to Codex, with the API model as fallback. */
    function callPlanner(prompt, compactPrompt) {
      if (!codexPlanned || !PS.planWithCodex) return callModel(prompt, compactPrompt);
      return PS.planWithCodex(prompt, { companionUrl: opts.companionUrl,
        model: PS.normalizeCodexModel
          ? PS.normalizeCodexModel(opts.codexModel) : opts.codexModel,
        effort: PS.normalizeCodexEffort
          ? PS.normalizeCodexEffort(opts.codexEffort) : opts.codexEffort })
        .catch(function (err) {
          if (!key) throw err;
          onStatus("Codex לא זמין להמשך התכנון, עוברים למודל ה־API…");
          return callModel(prompt, compactPrompt);
        });
    }
    /* From-scratch is the default build mode: the model writes the
       whole deck as standalone HTML, no studio templates. The
       template renderer below runs only on explicit choice. */
    var buildMode = PS.normalizeBuildMode
      ? PS.normalizeBuildMode(opts.buildMode) : (opts.buildMode || "scratch");
    if (buildMode === "scratch" && PS.buildScratchDeck) {
      return PS.buildScratchDeck(Object.assign({}, opts, {
        provider: provider, apiKey: key, model: model, planner: planner,
        request: request, slideCount: slideCount,
        visualMode: ["free-ai", "ai", "free", "none"].indexOf(opts.visualMode) >= 0
          ? opts.visualMode : "free-ai",
        styleMode: PS.normalizeStyleMode
          ? PS.normalizeStyleMode(opts.styleMode) : (opts.styleMode || "free"),
        onStatus: onStatus, withHeartbeat: withHeartbeat
      }));
    }
    var visualMode = ["free-ai", "ai", "free", "none"].indexOf(opts.visualMode) >= 0
      ? opts.visualMode : "free-ai";
    var styleMode = PS.normalizeStyleMode
      ? PS.normalizeStyleMode(opts.styleMode) : (opts.styleMode || "free");
    var styleOpts = { styleMode: styleMode,
      audience: String(opts.audience || "").trim(),
      sources: opts.sources, sourceScope: opts.sourceScope,
      styleGuidance: opts.styleGuidance,
      libraryStyleId: opts.libraryStyleId,
      seed: typeof opts.seed === "number" ? opts.seed
        : Math.floor(Math.random() * 1000000),
      previousDesigns: opts.previousDesigns || [],
      request: request };
    var contentCount = Math.max(1, slideCount - 2);
    var chunks = outlineChunks(contentCount);
    var data = { slides: [] };
    var partialWarning = "";
    var failedChunks = 0;
    var fillAttempts = 0;
    var fillError = "";
    var modelSlideCount = 0;
    var locallyCompleted = 0;
    /* Merge one model response. Duplicate headings do not count
       toward the requested total (a repeated slide is not a new
       slide), and the total is capped at exactly contentCount, so
       "8 requested" can never quietly become 7 or 9. Returns how
       many genuinely new slides arrived. */
    function mergeChunk(more) {
      if (!more || typeof more !== "object") return 0;
      ["title", "subtitle", "visualStyle", "styleBrief", "closingHeading", "closingText"]
        .forEach(function (field) {
          if (!data[field] && more[field]) data[field] = more[field];
        });
      if (!Array.isArray(more.slides)) return 0;
      var seen = {};
      data.slides.forEach(function (it) {
        var h = slideHeading(it).toLowerCase();
        if (h) seen[h] = true;
      });
      var added = 0;
      more.slides.forEach(function (it) {
        if (!it || typeof it !== "object") return;
        if (data.slides.length >= contentCount) return;
        var h = slideHeading(it).toLowerCase();
        if (h && seen[h]) return;
        if (h) seen[h] = true;
        data.slides.push(it);
        added++;
      });
      return added;
    }
    function runApiChunks() {
      if (!key)
        throw new Error("חסר מפתח API לגיבוי התכנון. " + info.keyHelp +
          " לחלופין הפעילו את השרת המקומי המעודכן כדי ש־Codex יתכנן מהמנוי.");
      plannerLabel = info.name;
      onStatus("בונה מתווה של " + slideCount + " שקופיות" +
        (chunks.length > 1 ? " ב־" + chunks.length + " חלקים" : "") + "…");
      var chain = Promise.resolve();
      chunks.forEach(function (chunk) {
        chain = chain.then(function () {
        if (failedChunks >= 2) return null;
        if (data.slides.length >= contentCount) return null;
        onStatus("בונה מתווה: חלק " + (chunk.index + 1) + " מתוך " + chunk.total +
          " (שקפי תוכן " + (chunk.start + 1) + "–" + (chunk.start + chunk.count) +
          " מתוך " + contentCount + ")…");
        var prompt = buildChunkPrompt(request, slideCount, chunk, data, visualMode, false, styleOpts);
        var compact = buildChunkPrompt(request, slideCount, chunk, data, visualMode, true, styleOpts);
        return withHeartbeat(function () { return callModel(prompt, compact); })
          .then(mergeChunk)
          .catch(function (err) {
            /* A chunk failing must not throw away the slides already
               built, and it must not end the build short either:
               the continuation loop below asks the model for the
               missing slides. Only a first-chunk failure with
               nothing built stops the build, with the retry path
               in the error message. */
            if (chunk.index === 0 && !data.slides.length) throw err;
            failedChunks++;
            partialWarning = "חלק מהמתווה לא נבנה בגלל עומס בשרת, " +
              "משלימים את השקפים החסרים בבקשות נוספות למודל.";
            onStatus(partialWarning);
            return null;
          });
        });
      });
      return chain;
    }
    /* Planning phase. Codex local is the default planner when the
       companion is running and current; any failure (companion off,
       old companion without /plan, quota exhausted, bad plan) falls
       back to the API model with a plain-language status. */
    function planPhase() {
      if (planner !== "codex" || !PS.checkCompanion || !PS.planWithCodex)
        return Promise.resolve(false);
      return PS.checkCompanion({ companionUrl: opts.companionUrl })
        .then(function (health) {
          if (!health) {
            onStatus("השרת המקומי לא פועל, לכן התכנון עובר למודל ה־API. " +
              "להפעלת תכנון ב־Codex הריצו companion/start-companion.bat מהתיקייה החדשה.");
            return false;
          }
          if (PS.companionNeedsUpdate && PS.companionNeedsUpdate(health)) {
            onStatus(PS.COMPANION_UPDATE_HINT);
            return false;
          }
          if (!PS.companionPlanReady || !PS.companionPlanReady(health)) {
            onStatus(((health.codex && health.codex.message) ||
              "Codex המקומי אינו מוכן לתכנון.") +
              " התכנון עובר למודל ה־API.");
            return false;
          }
          var codexModel = PS.normalizeCodexModel
            ? PS.normalizeCodexModel(opts.codexModel) : opts.codexModel;
          var codexEffort = PS.normalizeCodexEffort
            ? PS.normalizeCodexEffort(opts.codexEffort) : opts.codexEffort;
          onStatus("Codex מקומי מתכנן את כל המצגת מהמנוי (" +
            (PS.codexModelLabel ? PS.codexModelLabel(codexModel) : codexModel) +
            " · " + codexEffort + "): סיפור, סגנון, פריסות ותוכן…");
          var prompt = buildFullOutlinePrompt(request, slideCount, visualMode, styleOpts);
          return withHeartbeat(function () {
            return PS.planWithCodex(prompt, { companionUrl: opts.companionUrl,
              model: codexModel, effort: codexEffort });
          }).then(function (planned) {
            var added = mergeChunk(planned);
            if (!added || !data.slides.length)
              throw new Error("Codex החזיר תכנון בלי שקפים תקינים.");
            codexPlanned = true;
            plannerLabel = "Codex מקומי";
            onStatus("התכנון של Codex מוכן: " + data.slides.length +
              " שקפי תוכן. המערכת מרנדרת את הסיפור שהוא בנה…");
            return true;
          }).catch(function (err) {
            var reason = err && err.message ? err.message : "שגיאה לא ידועה";
            if (!key)
              throw new Error("תכנון ב־Codex נכשל: " + reason +
                " אין מפתח API לגיבוי, הוסיפו מפתח Gemini או חכו לחידוש הטוקנים ב־Codex.");
            onStatus("תכנון ב־Codex נכשל (" + reason + "), עובר לתכנון ב־" +
              info.name + "…");
            return false;
          });
        });
    }
    /* Exact slide count is mandatory. If a chunk failed or the
       model returned fewer slides than asked, keep asking for the
       missing ones in continuation requests until the count is
       exact. A continuation that adds nothing is retried with the
       compact prompt; only after repeated empty continuations do
       we fall back to completing from the existing content, and
       then the user is told plainly, with a completion button. */
    function ensureExactCount(attempt, emptyStreak) {
      var missing = contentCount - data.slides.length;
      if (missing <= 0) return Promise.resolve(data);
      if (attempt >= 6 || emptyStreak >= 2) return Promise.resolve(data);
      fillAttempts++;
      onStatus("המודל החזיר " + data.slides.length + " שקפי תוכן מתוך " +
        contentCount + ", משלים עוד " + missing +
        " בבקשת המשך " + fillAttempts + "…");
      var fillChunk = {
        index: chunks.length + attempt, total: chunks.length + attempt + 1,
        start: data.slides.length, count: Math.min(missing, OUTLINE_CHUNK_SIZE)
      };
      var compactOnly = emptyStreak > 0 || attempt >= 2;
      var prompt = buildChunkPrompt(request, slideCount, fillChunk, data,
        visualMode, compactOnly, styleOpts);
      var compact = buildChunkPrompt(request, slideCount, fillChunk, data,
        visualMode, true, styleOpts);
      return withHeartbeat(function () { return callPlanner(prompt, compact); })
        .then(function (more) {
          var added = mergeChunk(more);
          return ensureExactCount(attempt + 1, added ? 0 : emptyStreak + 1);
        })
        .catch(function (err) {
          fillError = err && err.message ? err.message : "";
          return ensureExactCount(attempt + 1, emptyStreak + 1);
        });
    }
    return planPhase().then(function (codexDone) {
      return codexDone ? null : runApiChunks();
    }).then(function () {
      return ensureExactCount(0, 0);
    }).then(function (data) {
      if (!data.slides.length)
        throw new Error("התשובה מהמודל לא הכילה שקפים תקינים. נסו שוב.");
      modelSlideCount = data.slides.length;
      locallyCompleted = Math.max(0, contentCount - modelSlideCount);
      var items = PS.completeStructuredSlides(data, contentCount);
      if (PS.cleanStructuredSourceMarks)
        items.forEach(function (item) {
          PS.cleanStructuredSourceMarks(item); });
      data.slides = items;
      onStatus(styleMode === "free"
        ? "המתווה מוכן: " + slideCount + " שקופיות. מעצב בכיוון חופשי שהומצא למצגת…"
        : "המתווה מוכן: " + slideCount + " שקופיות. מעצב…");
      var deck = PS.deckFromStructured(data, slideCount, opts.themeKey, visualMode,
        { styleMode: styleMode });
      deck.planner = plannerLabel || info.name;
      deck.requestedSlideCount = slideCount;
      deck.modelSlideCount = modelSlideCount;
      deck.locallyCompletedCount = locallyCompleted;
      deck.fillAttempts = fillAttempts;
      if (locallyCompleted > 0 || deck.slides.length !== slideCount) {
        deck.needsCompletion = true;
        deck.slideCountWarning =
          "ביקשת " + slideCount + " שקופיות. המודל החזיר " + modelSlideCount +
          " שקפי תוכן מתוך " + contentCount +
          (fillAttempts ? " גם אחרי " + fillAttempts + " בקשות השלמה" : "") +
          (fillError ? " (" + fillError + ")" : "") +
          ", אז " + locallyCompleted +
          " שקפים הושלמו מהתוכן הקיים כדי להגיע ל־" + deck.slides.length +
          ". אפשר ללחוץ על כפתור ההשלמה כדי לבנות שוב מהמודל.";
        onStatus(deck.slideCountWarning);
      }
      if (deck.styleBrief)
        onStatus("הכיוון האמנותי: " + deck.styleBrief.name + ". " +
          deck.styleBrief.concept);
      return PS.enrichDeckVisuals(deck, items, deck.theme, {
        visualMode: visualMode,
        apiKey: key,
        imageApiKey: opts.imageApiKey || (provider === "gemini" ? key : PS.aiLoadKey("gemini")),
        imageModel: opts.imageModel,
        freeIllustration: opts.freeIllustration,
        companionUrl: opts.companionUrl,
        onProgress: opts.onProgress,
        onStatus: onStatus,
        retryDelays: opts.retryDelays,
        data: data
      }).then(function (finished) {
        if (opts.selfReview === false || !PS.selfReviewDeck) {
          finished.reviewSummary = opts.selfReview === false
            ? "ביקורת עצמית כבויה." : "";
          return finished;
        }
        onStatus("ביקורת עצמית: בודק תוכן, פריסה, תוויות וניגודיות…");
        return PS.selfReviewDeck(finished, items, data, {
          onStatus: onStatus,
          callModel: function (prompt) {
            return withHeartbeat(function () { return callPlanner(prompt, null); });
          }
        }).then(function (reviewed) { return reviewed; }, function () {
          /* a failed review never fails the build */
          finished.reviewSummary =
            "הביקורת העצמית לא הושלמה בגלל עומס, המצגת עצמה מוכנה.";
          return finished;
        });
      }).then(function (finished) {
        /* Reliability control is reported in the summary; citations
           and anchors themselves live in the speaker notes only. */
        if (PS.reliabilitySummary) {
          var noteAnchors = items.filter(function (item) {
            return /(מקור\s*:|\[S\d+\]|ללא עוגן מקור)/i.test(
              String(item.notes || "")); }).length;
          var noteWarnings = items.filter(function (item) {
            return /ללא עוגן מקור/i.test(String(item.notes || "")); }).length;
          finished.reliabilitySummary = PS.reliabilitySummary(
            { factualSlides: 0, citedSlides: noteAnchors,
              unanchored: [], invalidRefs: [] },
            opts.sources || [], 0, noteWarnings);
          finished.reviewSummary = (finished.reviewSummary
            ? finished.reviewSummary + " " : "") +
            finished.reliabilitySummary;
        }
        onStatus("נוצרו " + finished.slides.length + " שקופיות" +
          (finished.planner ? ". מתכנן: " + finished.planner : "") +
          (finished.styleBrief ? ". סגנון יד חופשית: " + finished.styleBrief.name : "") +
          (finished.reviewSummary ? ". " + finished.reviewSummary : "") +
          (finished.slideCountWarning ? ". " + finished.slideCountWarning :
            partialWarning && finished.slides.length !== slideCount
              ? ". " + partialWarning : "") +
          (finished.visualSummary ? ". " + finished.visualSummary :
            finished.visualWarning ? ". " + finished.visualWarning : ""));
        return finished;
      });
    }).catch(function (err) {
      if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
        throw new Error("אין חיבור לרשת או שהבקשה נחסמה. בדקו את החיבור ונסו שוב.");
      if (err && (err.message === "bad-json" || err.message === "empty" || (err && err.name === "SyntaxError")))
        throw new Error("התשובה מהמודל לא הייתה תקינה. נסו שוב — בדרך כלל ניסיון נוסף עובד.");
      throw err;
    });
  };
})();
