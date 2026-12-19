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

  function buildPrompt(request, slideCount) {
    var contentCount = Math.max(1, slideCount - 2);
    return [
      "אתה בונה מתווה למצגת מקצועית. בקשת המשתמש: \"" + request + "\"",
      "בנה בדיוק " + contentCount + " שקפי תוכן (בנוסף לשקף שער ושקף סיום שיתווספו אוטומטית),",
      "כך שבסך הכול יהיו " + slideCount + " שקופיות.",
      "כתוב בשפת הבקשה (אם הבקשה בעברית, הכול בעברית). תוכן מדויק, נגיש, עם דוגמאות קונקרטיות.",
      PS.styleGuidePrompt(),
      "גוון את סוגי השקפים: רובם \"bullets\", אחד או שניים \"section\" לפתיחת פרק,",
      "אפשר \"stat\" למספר/נוסחה בולטים, \"quote\" לציטוט, \"twoCol\" להשוואה בין שני צדדים,",
      "ו\"chart\" כשיש נתונים מספריים להשוואה (עם chartType: bar/line/pie ונתונים אמיתיים מהתוכן).",
      "תכנון ויזואלי חובה לכל שקף תוכן: החזר visualPlan שמסביר את הרעיון בעצמו, לא תמונה יפה ליד טקסט. בחר type לפי ההקשר:",
      "layered-build כשיש מבנה שנבנה מחלקים (מנוע, תא, בניין, מערכת): 3-4 שלבים, כל שלב מוסיף רכיב אחד על הקודמים, כמו בנייה שכבה על שכבה.",
      "annotated-diagram כשצריך להכיר חלקים של דבר אחד: איור אחד, ותוויות לחלקים שנחשפות אחת אחת.",
      "exploded-view כשפירוק החלקים והסדר ביניהם הוא הסיפור.",
      "process-flow כשיש תהליך או מחזור עם שלבים בזמן. comparison להשוואה לפני/אחרי או שני מצבים. data-story כשמספרים הם הסיפור. hero-image רק כשרגש או אווירה הם הנקודה, לא כברירת מחדל.",
      "לפחות שליש מהשקפים יהיו layered-build, exploded-view או process-flow כשהנושא מאפשר. אל תבחר hero-image לשני שקפים סמוכים.",
      "מבנה visualPlan: {\"type\":\"...\",\"baseScene\":\"תיאור באנגלית של הקומפוזיציה המשותפת: אותו נושא, אותה זווית, אותו רקע בכל השכבות\",\"steps\":[{\"title\":\"כותרת שלב קצרה בשפת המצגת\",\"caption\":\"משפט אחד שמסביר את השלב\",\"scene\":\"באנגלית: מה בדיוק נוסף או משתנה בשלב הזה\",\"labels\":[{\"text\":\"שם החלק בשפת המצגת\",\"x\":0.5,\"y\":0.4,\"side\":\"right\"}]}]}",
      "בכל שלב 0 עד 2 תוויות. x ו-y הם מיקום החלק בתוך האיור, בין 0 ל-1. התוויות יוצגו כטקסט אמיתי עם קו הצבעה, לכן באיור עצמו אין טקסט.",
      "דוגמה למנוע בעירה: baseScene הוא חתך צד של צילינדר מנוע על רקע נקי. שלב 1 גוף הצילינדר והבוכנה, שלב 2 שסתומי יניקה ופליטה, שלב 3 מצת וניצוץ, שלב 4 גל ארכובה ומוט חיבור, עם תוויות בוכנה, שסתום יניקה, מצת, גל ארכובה במיקומים מתאימים.",
      "לכל שקף תוכן כתוב גם illustrationPrompt באנגלית: תיאור סצנה ספציפית אחת לאיור חדש שייווצר במיוחד לשקף הזה, קשור ישירות לתוכן שלו. לא אייקון גנרי ולא צורה מופשטת. תאר נושא, פעולה וסביבה קונקרטיים.",
      "החזר גם visualStyle אחד לכל המצגת: סגנון איור עקבי (למשל flat editorial illustration, muted warm palette, soft consistent shadows). כל האיורים ייווצרו באותו סגנון.",
      "באיור אין טקסט, אותיות, מספרים או לוגו. הימנע מקלוז-אפ של ידיים ואצבעות ומפרטים שקל לעוות.",
      "לכל שקף בלי יוצא מן הכלל החזר גם icon מהרשימה הזו: " + PS.ICON_NAMES.join(", ") + ", וגם imageQuery באנגלית (2-4 מילים, ספציפי לתוכן השקף). אלה גיבוי חובה למקרה שיצירת האיור נכשלת, כדי שאף שקף לא יישאר בלי ויזואליה. הם לא יוצגו אם האיור הצליח.",
      "גיוון פריסות חובה: שני שקפים סמוכים לא יהיו מאותו kind. אל תבנה רצף של bullets בלבד. שלב section, stat, quote, twoCol ו-chart כשהתוכן מזמין, וגוון את מספר הנקודות משקף לשקף.",
      "לפני שאתה מחזיר את ה-JSON, עשה ביקורת עצמית בשקט מול רשימת סימני ה-AI: כותרות תיאוריות, שלוש נקודות בכל שקף, מקפים ארוכים, סוגריים מתרגמים, חזרות, שני שקפים סמוכים מאותו סוג, סיום גנרי. תקן ורק אז החזר.",
      "כל שקף bullets: כותרת שהיא טענה, ו-2 עד 5 נקודות באורכים מגוונים (לא בדיוק שלוש בכל שקף).",
      "לכל שקף כתוב הערות דובר של 2-3 משפטים שמרחיבים על מה שעל השקף, באותו טון אנושי.",
      "החזר אך ורק JSON תקין במבנה הזה, בלי טקסט נוסף:",
      '{"title":"כותרת המצגת","subtitle":"כותרת משנה","slides":[',
      '{"kind":"bullets","heading":"כותרת שקף","bullets":["נקודה","נקודה"],"notes":"הערות דובר"},',
      '{"kind":"section","heading":"שם הפרק","notes":"הערות"},',
      '{"kind":"stat","big":"42%","caption":"הסבר קצר","heading":"הקשר","notes":"הערות"},',
      '{"kind":"quote","quote":"הציטוט","attribution":"מי אמר","notes":"הערות"},',
      '{"kind":"twoCol","heading":"השוואה","right":["נקודה","נקודה"],"left":["נקודה","נקודה"],"notes":"הערות"}',
      "]}"
    ].join("\n");
  }

  function slideHeading(item) {
    if (!item) return "";
    return String(item.heading || item.quote || item.big || item.caption || "").trim();
  }

  /* One follow-up call when the model returned too few content slides:
     ask for exactly the missing ones, continuing the same outline. */
  function buildContinuationPrompt(request, data, missing) {
    var existing = (data.slides || []).map(function (item, i) {
      return (i + 1) + ". " + (slideHeading(item) || "(ללא כותרת)");
    }).join("\n");
    return [
      "אתה ממשיך מתווה מצגת קיים. בקשת המשתמש המקורית: \"" + request + "\"",
      "כותרת המצגת: \"" + String(data.title || "") + "\"",
      "השקפים שכבר נבנו:\n" + existing,
      "חסרים בדיוק " + missing + " שקפי תוכן נוספים כדי להשלים את המצגת.",
      "בנה בדיוק " + missing + " שקפים חדשים שממשיכים את המתווה באופן טבעי ומעמיקים אותו.",
      "אל תחזור על כותרות או נקודות מהשקפים הקיימים, ואל תכתוב שקף סיכום או תודה.",
      "כתוב באותה שפה ובאותו טון כמו השקפים הקיימים. תוכן מדויק, עם דוגמאות קונקרטיות.",
      PS.styleGuidePrompt(),
      "גוון סוגים כמו במתווה המקורי: bullets, section, stat, quote, twoCol, chart כשמתאים.",
      "לכל שקף החזר visualPlan כמו במתווה המקורי: type לפי ההקשר (layered-build למבנה שנבנה שכבה על שכבה, annotated-diagram לתוויות חלקים, exploded-view לפירוק, process-flow לתהליך, comparison להשוואה, data-story לנתונים, hero-image רק לאווירה), baseScene באנגלית לקומפוזיציה משותפת, ו-steps עם title, caption, scene באנגלית לכל שכבה, ו-labels עם text, x, y בין 0 ל-1 ו-side.",
      "לכל שקף כתוב גם illustrationPrompt באנגלית: סצנה ספציפית אחת לאיור חדש, קשורה ישירות לתוכן השקף, בלי טקסט באיור ובלי קלוז-אפ של ידיים.",
      "לכל שקף החזר גם icon מהרשימה: " + PS.ICON_NAMES.join(", ") + ", וגם imageQuery ספציפי באנגלית, כגיבוי חובה אם יצירת האיור נכשלת.",
      "אל תיצור שני שקפים סמוכים מאותו kind, וגוון את מספר הנקודות. לפני הפלט בדוק בשקט מול סימני ה-AI ותקן.",
      "לכל שקף הערות דובר של 2-3 משפטים.",
      "החזר אך ורק JSON תקין במבנה הזה, בלי טקסט נוסף:",
      '{"slides":[{"kind":"bullets","heading":"כותרת שקף","bullets":["נקודה","נקודה"],"notes":"הערות דובר","illustrationPrompt":"specific scene in English"}]}'
    ].join("\n");
  }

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


  function fetchWithTimeout(url, options, ms) {
    var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = null;
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, ms || 90000);
    }
    return fetch(url, options).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === "AbortError")
        throw new Error("הבנייה לקחה יותר מדי זמן ועצרה. נסו שוב, או בחרו פחות שקופיות.");
      throw new Error("אין חיבור לשרת המודל. בדקו את האינטרנט ונסו שוב.");
    });
  }

  function callGeminiOnce(key, model, prompt) {
    return fetchWithTimeout("https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: Object.assign(
          { responseMimeType: "application/json", temperature: 0.7 },
          /* Gemini 3/4 default to medium/high thinking, which made a
             20-slide build hang; a deck outline needs only low. */
          /gemini-([3-9]|\d{2,})/.test(model)
            ? { thinkingConfig: { thinkingLevel: "low" } } : {})
      })
    }).then(function (res) {
      if (!res.ok) throw apiError(res.status, "Google Gemini");
      return res.json();
    }).then(function (data) {
      var parts = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts;
      var text = parts && parts.map(function (p) { return p.text || ""; }).join("");
      if (!text) throw new Error("המודל החזיר תשובה ריקה. נסו לנסח את הבקשה אחרת.");
      return extractJson(text);
    });
  }

  function callGemini(key, model, prompt, onStatus, retryDelays) {
    return PS.withTransientRetry(function () {
      return callGeminiOnce(key, model, prompt);
    }, { onRetry: retryStatus(onStatus, "לבנות את המתווה"), delays: retryDelays })
    .catch(function (err) {
      /* Still overloaded on the strongest free model: one attempt on
         the backup model before giving up. */
      if (err && err.status === 503 && model === "gemini-4-hydrogen") {
        if (typeof onStatus === "function")
          onStatus("המודל gemini-4-hydrogen עמוס כרגע, עוברים למודל גיבוי gemini-3.8-flash…");
        return callGeminiOnce(key, "gemini-3.8-flash", prompt);
      }
      throw err;
    });
  }

  function callOpenAIOnce(key, model, prompt) {
    return fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({
        model: model,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.7
      })
    }).then(function (res) {
      if (!res.ok) throw apiError(res.status, "OpenAI");
      return res.json();
    }).then(function (data) {
      var text = data && data.choices && data.choices[0] &&
        data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error("המודל החזיר תשובה ריקה. נסו לנסח את הבקשה אחרת.");
      return extractJson(text);
    });
  }

  function callOpenAI(key, model, prompt, onStatus, retryDelays) {
    return PS.withTransientRetry(function () {
      return callOpenAIOnce(key, model, prompt);
    }, { onRetry: retryStatus(onStatus, "לבנות את המתווה"), delays: retryDelays });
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
     Credit sits on a scrim strip over the image, top-left. */
  function addPhotoToSlide(slide, th, img, kind) {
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
        if (img.credit) slide.elements.push(PS.newElement("text", {
          text: img.credit, role: "credit", x: panel.x + 24, y: panel.y + panel.h - 38,
          w: panel.w - 48, h: 24, fontSize: 13, fontWeight: 500,
          color: "rgba(255,255,255,.85)", align: "left", fontFamily: th.bodyFont,
          z: maxZ + 3, anim: { type: "fade", delay: 520, duration: 700 }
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
    if (img.credit) {
      slide.elements.push(PS.newElement("shape", {
        shape: "rect", x: 0, y: 0, w: panelW, h: 46, fill: "rgba(0,0,0,.42)",
        z: maxZ + 2, anim: { type: "fade", delay: 500, duration: 700 }
      }));
      slide.elements.push(PS.newElement("text", {
        text: img.credit, role: "credit", x: 24, y: 13, w: panelW - 48, h: 24,
        fontSize: 13, fontWeight: 500, color: "rgba(255,255,255,.88)",
        align: "left", fontFamily: th.bodyFont, z: maxZ + 3,
        anim: { type: "fade", delay: 520, duration: 700 }
      }));
    }
  }
  function illustrationPromptFor(item, data, th) {
    var scene = String((item && item.illustrationPrompt) || "").trim();
    if (!scene) {
      var head = cleanText(item && item.heading);
      scene = "a concrete scene that shows: " + head;
    }
    var style = String((data && data.visualStyle) || "").trim() ||
      "flat editorial illustration, clean shapes, soft consistent shadows";
    return [
      "Create one original illustration for a presentation slide.",
      "Scene: " + scene,
      "Style, consistent across the whole deck: " + style + ".",
      "Palette: background tones that sit well with accent " + th.accent +
        " and secondary " + th.accent2 + ". Muted, tasteful, not neon, no purple-indigo gradient.",
      "One clear subject, directly relevant to the scene. No abstract 3D glass shapes, no generic geometric blobs, no sparkles or magic effects.",
      "Absolutely no text, letters, numbers, signs, logos or watermark anywhere in the image.",
      "Correct anatomy. Avoid close-ups of hands and fingers. Consistent light direction, shadows and reflections.",
      "Landscape composition with breathing room around the subject."
    ].join("\n");
  }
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
          if (img) { addPhotoToSlide(slide, th, img, kind); return true; }
          return false;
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
     mode "free-ai" (default): Codex local companion first, then
       Cloudflare Workers AI, then a free photo / icon.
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
    var th = PS.THEMES[themeKey] || PS.THEMES.cinematic;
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
    function placeLayers(slide, item, kind, srcs, credit) {
      var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
      if (visual) {
        if (item && item.icon) visual.icon = item.icon;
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
          var srcs = [];
          for (var k = 0; k < count; k++) srcs.push(img.url);
          if (placeLayers(slide, item, kind, srcs, img.credit)) return true;
        }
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
        } else if (!health.codex || !health.codex.ready) {
          codexBroken = true;
          codexReason = (health.codex && health.codex.message) ||
            "Codex המקומי אינו מוכן ליצירת איורים.";
          noteStatus(codexReason + " מנסים Cloudflare חינמי…");
        } else {
          noteStatus("Codex מקומי מוכן. בונה את הסיפור הויזואלי שכבה על שכבה מהמנוי, בלי עלות נוספת…");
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
              companionUrl: opts.companionUrl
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
            companionUrl: opts.companionUrl
          }).then(function (src) {
            counts.codex++;
            return src;
          }).catch(function (err) {
            codexBroken = true;
            if (!codexReason)
              codexReason = err && err.message ? err.message : "Codex המקומי נכשל.";
            noteStatus("Codex לא הצליח ליצור שכבה, עוברים ל־Cloudflare חינמי.");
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

  /* Structured model output -> deck via the existing layouts. */
  PS.deckFromStructured = function (data, slideCount, themeKey, visualMode) {
    if (!data || !Array.isArray(data.slides) || !data.slides.length)
      throw new Error("התשובה מהמודל לא הכילה שקפים תקינים. נסו שוב.");
    var th = PS.THEMES[themeKey] || PS.THEMES.cinematic;
    var L = PS.LAYOUTS;
    var clean = PS.cleanAiText || function (v) { return String(v == null ? "" : v); };
    var title = clean(data.title || "מצגת חדשה").slice(0, 90);
    var deck = PS.newDeck(title, themeKey);
    var contentCount = Math.max(1, slideCount - 2);
    var items = PS.completeStructuredSlides(data, contentCount);
    var sectionIdx = 0, variant = 0, colVariant = 0, lastKind = "";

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
        slide = PS.buildVisualSlide(th, item, plan);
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
          (item.left || []).map(clean).slice(0, 4),
          (item.right || []).map(clean).slice(0, 4), colVariant++);
      } else {
        var bullets = (item.bullets || []).map(clean).filter(Boolean).slice(0, 5);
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
    return deck;
  };

  /* Main entry: returns a Promise<deck>. Throws Error with Hebrew message. */
  PS.aiBuildDeck = function (opts) {
    var provider = PS.AI_PROVIDERS[opts.provider] ? opts.provider : "gemini";
    var info = PS.AI_PROVIDERS[provider];
    var key = String(opts.apiKey || "").trim();
    var request = String(opts.request || "").trim();
    var slideCount = Math.max(4, Math.min(40, parseInt(opts.slideCount, 10) || 12));
    if (!request) return Promise.reject(new Error("כתבו מה לבנות — למשל: מצגת שמסבירה את בסיס החשמל."));
    if (!key) return Promise.reject(new Error("חסר מפתח API. " + info.keyHelp));
    var model = String(opts.model || "").trim() || info.model;
    var onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    function callModel(prompt) {
      return provider === "openai"
        ? callOpenAI(key, model, prompt, onStatus, opts.retryDelays)
        : callGemini(key, model, prompt, onStatus, opts.retryDelays);
    }
    var visualMode = ["free-ai", "ai", "free", "none"].indexOf(opts.visualMode) >= 0
      ? opts.visualMode : "free-ai";
    var contentCount = Math.max(1, slideCount - 2);
    onStatus("בונה מתווה של " + slideCount + " שקופיות…");
    return callModel(buildPrompt(request, slideCount)).then(function (data) {
      if (!data || typeof data !== "object") data = {};
      if (!Array.isArray(data.slides)) data.slides = [];
      var missing = contentCount - data.slides.length;
      if (missing <= 0) return data;
      onStatus("המודל החזיר " + data.slides.length + " שקפי תוכן מתוך " +
        contentCount + ", משלים עוד " + missing + "…");
      return callModel(buildContinuationPrompt(request, data, missing))
        .then(function (more) {
          var extra = (more && Array.isArray(more.slides)) ? more.slides : [];
          data.slides = data.slides.concat(extra);
          if (!data.title && more && more.title) data.title = more.title;
          if (!data.subtitle && more && more.subtitle) data.subtitle = more.subtitle;
          if (!data.visualStyle && more && more.visualStyle) data.visualStyle = more.visualStyle;
          if (!data.closingHeading && more && more.closingHeading) data.closingHeading = more.closingHeading;
          if (!data.closingText && more && more.closingText) data.closingText = more.closingText;
          return data;
        })
        .catch(function () { return data; /* smart completion below */ });
    }).then(function (data) {
      if (!data.slides.length)
        throw new Error("התשובה מהמודל לא הכילה שקפים תקינים. נסו שוב.");
      var items = PS.completeStructuredSlides(data, contentCount);
      data.slides = items;
      onStatus("המתווה מוכן: " + slideCount + " שקופיות. מעצב…");
      var deck = PS.deckFromStructured(data, slideCount, opts.themeKey, visualMode);
      return PS.enrichDeckVisuals(deck, items, opts.themeKey, {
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
        onStatus("נוצרו " + finished.slides.length + " שקופיות" +
          (finished.visualSummary ? ". " + finished.visualSummary :
            finished.visualWarning ? ". " + finished.visualWarning : ""));
        return finished;
      });
    }).catch(function (err) {
      if (err instanceof TypeError)
        throw new Error("אין חיבור לרשת או שהבקשה נחסמה. בדקו את החיבור ונסו שוב.");
      if (err && (err.message === "bad-json" || err.message === "empty" || err instanceof SyntaxError))
        throw new Error("התשובה מהמודל לא הייתה תקינה. נסו שוב — בדרך כלל ניסיון נוסף עובד.");
      throw err;
    });
  };
})();
