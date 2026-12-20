/* Anti-generic-AI guide, distilled from the user's own AI.pdf
   ("how to spot AI-generated content", Oct 2026). The full guide
   is 11 scanned pages; sending it on every build would slow the
   build and bury the signal. This is the efficient form: the
   tells that actually apply to presentations, in about a page,
   injected only where wording/design decisions are made (the
   narrative stage gets the wording half, design-thinking the
   visual half, the final HTML stage the whole compact guide).
   Balance, not a ban list: one tell proves nothing, the guide
   itself says accumulation is the signal. Any device is fine
   when it was chosen for this subject; the failure is a default
   that arrived with the template. The closing question of the
   guide is the test: did I choose this, or did it come with the
   template? */
(function () {
  var WORDING = [
    "ניסוח שלא נשמע כמו AI (ממדריך ה־AI של המשתמש, בתמצית):",
    "- כותרת שקף היא טענה או מסקנה, לא תיאור: לא \"סקירה כללית\", לא \"נקודות מרכזיות\", לא \"Market Overview\". הקהל צריך לדעת מהטענה, לא רק מה הנושא.",
    "- בלי דפוסי AI רטוריים חוזרים: \"לא X אלא Y\" שוב ושוב, בדיוק שלוש נקודות בכל שקף, סיכום דיפלומטי של \"מצד אחד... מצד שני\", הדגשת חשיבות ריקה (\"ממלא תפקיד מכריע\"), ייחוס מעורפל (\"מומחים טוענים\", \"מחקרים מראים\" בלי מקור), וטון מנומס ונייטרלי מההתחלה ועד הסוף בלי עמדה.",
    "- קצב לא אחיד: אורך משפטים ונקודות משתנה, לא כל שקף באותו מבנה ובאותו אורך. דוגמה קונקרטית ומספר עם הקשר ומקור עדיפים על הכללה ועל סטטיסטיקה עגולה בלי בסיס. שלושה שקפים לא חוזרים על אותה נקודה.",
    "- בעברית: כמעט בלי מקף ארוך ובלי מקף עברי מיוחד, בלי סוגריים מתרגמים בכל מונח (רק כשהמונח המקובל באמת דורש את האנגלית לצידו), בלי תרגומית ובלי פיסוק שמתהפך ב־RTL. בלי אימוג'י בכותרות ובנקודות, בלי Markdown גלוי, בלי שאריות צ'אט ובלי סוגריים מרובעים של תבנית.",
    "- באנגלית הימנע ממילות ה־AI המובהקות: delve, tapestry, pivotal, underscore, landscape במובן מופשט, crucial, robust, showcase, vibrant, seamless, elevate, unlock, וביטויים כמו \"in today's fast-paced world\" ו־\"it's important to note\".",
    "- סיום מהתוכן: החלטה, שאלה לדיון או חזרה לרגע מהפתיחה. לא \"תודה / שאלות\" ולא \"Key Takeaways\" כתבנית קבועה."
  ];
  var VISUAL = [
    "עיצוב שלא נראה כמו AI (ממדריך ה־AI של המשתמש, בתמצית):",
    "- הסימנים שמצטברים למצגת AI: כרטיסים עם אייקון מעל כותרת ברשת של 3-4, תווית pill קטנה מעל כל כותרת, כותרת ממורכזת עם מילה אחת בגרדיאנט, פאנלים זכוכיתיים על רקע כהה עם גרדיאנט סגול־אינדיגו, צורות תלת־ממד מופשטות וזכוכיתיות שמרחפות בלי קשר לתוכן, פס צבע צדדי קבוע, תוויות קטנות באותיות גדולות עם ריווח רחב, אייקון ניצוצות/ברק/מוח ליד כל נקודה, ואותה פריסה עם אותם צבעים בכל שקף.",
    "- ארבעת ה\"טעמים\" המוכנים הם בדיוק מה שנראה מושאל: SaaS כהה סגול־גרדיאנט, קרם חם עם סריף וכתום־טרקוטה, גריד bento עם שורות מספרים, ומינימליזם שווייצרי עם פס שמאלי וגופן ברירת מחדל. אם העולם שבחרת הוא אחד מהם כמו שהוא, הוא לא נולד מהנושא.",
    "- גופן, צבע ואייקון נבחרים מהנושא, לא מברירת מחדל: לא Inter/Poppins/Geist רק כי הם שם, לא פלטת ברירת מחדל שבה רק צבע הכפתור השתנה, ולא ספריית אייקונים אחת שמסמנת כל רעיון. אסימטריה ומרחב ריק אמיתי, לא הכול ממורכז ולא כרטיס עם מסגרת בכל שקף.",
    "- תנועה היא לא חתימת AI כשהיא מסבירה: כל סקציה שעושה fade-up בכניסה, כרטיסים שמתרוממים ב־hover ומונים שסופרים מאפס הם ברירת המחדל. הנפשה שנולדה מהמנגנון, מהנתונים או מהחומר של המצגת הזו היא ההפך מזה.",
    "- באיורים מיוצרים: בלי טקסט צפוף וג'יבריש בתוך התמונה, בלי אנטומיה בלתי אפשרית, בלי עור פלסטיקי ותאורה מושלמת בלי רעש, ובלי רקע לא קוהרנטי. אם האיור לא מראה את מה שהשקף מסביר, הוא קישוט מושאל."
  ];
  var TEST = "מבחן המדריך לפני החזרה, בשקט: על כל בחירה, כותרת, פריסה, צבע, גופן, אייקון, תנועה, שאל \"האם בחרתי בזה, או שזה הגיע עם התבנית?\" סימן אחד לא מוכיח כלום, הצטברות כן. מה שנראה מושאל מוחלף בבחירה שנולדה מהנושא הזה, מהקהל הזה ומהראיות האלה, בלי לוותר על חופש יצירתי: כל כלי לגיטימי כשהוא באמת מתאים כאן.";

  PS.STYLE_GUIDE = [
    "סגנון: המטרה היא מצגת שנראית כאילו אדם מקצועי הכין אותה לנושא הזה, לא תוצר AI גנרי. אלה לא איסורים ויש חופש מלא; הכיוון הוא שהבחירות נולדו מהנושא ולא הגיעו עם תבנית.",
    WORDING.join("\n"),
    VISUAL.join("\n"),
    TEST
  ].join("\n\n");

  /* Efficient injection: each stage gets only the half it can
     act on, the final HTML stage gets the whole compact guide
     once. opts: {scratch, part: "wording"|"visual"|"full"}.
     Template mode keeps the full guide in its first planning
     prompt, where title, subtitle, closing and style brief are
     all decided at once. */
  PS.styleGuidePrompt = function (opts) {
    opts = opts || {};
    if (opts.part === "wording") return WORDING.join("\n");
    if (opts.part === "visual") return VISUAL.join("\n") + "\n" + TEST;
    return PS.STYLE_GUIDE;
  };
  PS.aiGuideWordingLines = function () { return WORDING.slice(); };
  PS.aiGuideVisualLines = function () { return VISUAL.slice(); };

  /* Light cleanup of model output: strip the most mechanical tells
     without rewriting the user's content. Em/en dashes become a
     comma or a plain hyphen, markdown bold markers and leading
     emoji in headings/bullets are removed. */
  PS.cleanAiText = function (value) {
    var s = String(value == null ? "" : value);
    s = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1");
    s = s.replace(/\s*[—–]\s*/g, ", ");
    s = s.replace(/־/g, "-");
    s = s.replace(/^[\s#>*\-•]+/, function (m) {
      return /[#>*]/.test(m) ? "" : m;
    });
    s = s.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}️\s]+/u, "");
    s = s.replace(/,\s*,/g, ",").replace(/\s+([,.!?;:])/g, "$1");
    return s.trim();
  };
})();
