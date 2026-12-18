/* Anti-generic-AI style guide.
   Source: the user's "how to spot AI" guide (AI.pdf, Oct 2026).
   Balance, not a ban list: avoid the obvious tells and don't overdo
   any single device. If something genuinely fits the deck, use it.
   This text is injected into every smart-build prompt, and the same
   principles drive the default themes/layouts in themes.js,
   generator.js and deck.css. */
(function () {
  PS.STYLE_GUIDE = [
    "סגנון: המטרה היא מצגת שנראית כאילו אדם מקצועי הכין אותה, לא תוצר AI גנרי.",
    "אלה לא איסורים מוחלטים. אם משהו באמת מתאים לתוכן אפשר להשתמש בו, אבל הימנע מהסימנים הברורים ואל תחזור על אותו שטיק שוב ושוב.",
    "",
    "ניסוח:",
    "- כמעט בלי מקף ארוך (—) ובלי מקף עברי מיוחד. השתמש במקף רגיל, בפסיק או בנקודה.",
    "- בלי סוגריים מתרגמים (מונח בעברית ואז המונח באנגלית בסוגריים), אלא אם התרגום באמת נחוץ לקהל.",
    "- בלי אימוג'י בכותרות ובנקודות, בלי Markdown גלוי (כוכביות, סולמיות), בלי סוגריים מרובעים של תבנית ובלי שאריות של צ'אט.",
    "- הימנע מדפוסי AI רטוריים: \"לא X אלא Y\" שוב ושוב, בדיוק שלוש נקודות בכל שקף, סיכום דיפלומטי של \"מצד אחד... מצד שני\", הדגשת חשיבות ריקה (\"ממלא תפקיד מכריע\", \"בעל חשיבות עליונה\") וייחוס מעורפל (\"מומחים טוענים\", \"מחקרים מראים\" בלי מקור).",
    "- כותרת שקף אומרת את הטענה או המסקנה, לא תיאור גנרי. לא \"סקירה כללית\", לא \"מבוא לנושא\", לא \"נקודות מרכזיות\". למשל: במקום \"גורמי סיכון\" כתוב \"לחץ דם הוא הגורם שאפשר לשנות הכי מהר\".",
    "- גוון את אורך הנקודות והמשפטים. לא כל נקודה באותו אורך ולא כל שקף באותו קצב. לפעמים נקודה אחת קצרה, לפעמים משפט מלא עם דוגמה.",
    "- דוגמאות קונקרטיות מהחיים עדיפות על הכללות. מספרים עם הקשר או מקור, לא סטטיסטיקה עגולה בלי בסיס. אם אין נתון אמיתי, אל תמציא אחד.",
    "- אל תחזור על אותה נקודה בשלושה שקפים ברצף. כל שקף מוסיף משהו חדש או מעמיק.",
    "- סיום שמתאים לתוכן: שאלה לדיון, החלטה, צעד מעשי או חזרה לדוגמה מהפתיחה. לא שקף \"תודה / שאלות\" גנרי ולא \"מסקנות מרכזיות\" כתבנית קבועה. החזר closingHeading ו-closingText ייחודיים למצגת הזו.",
    "- באנגלית הימנע ממילות AI מובהקות: delve, tapestry, pivotal, underscore, landscape במובן מופשט, crucial, robust, showcase, vibrant, seamless, elevate, unlock. ומביטויים כמו \"in today's fast-paced world\" ו-\"it's important to note\".",
    "",
    "ויזואליה ועיצוב (המערכת משבצת, אתה רק בוחר):",
    "- אייקון רק כשיש לו תפקיד, לא בכל שקף באופן מכני ולא ליד כל נקודה. בערך חצי מהשקפים לכל היותר, ולא שני שקפים רצופים עם תג אייקון. אם אין אייקון שבאמת מתאים, החזר icon ריק.",
    "- בלי אייקוני ניצוצות, ברק או \"קסם AI\" כקישוט, אלא אם הנושא עצמו הוא חשמל או AI.",
    "- תמונה רק כשהיא ספציפית וקשורה לתוכן השקף, לא בכל שקף. imageQuery קצר ומדויק; אם אין תמונה מתאימה, החזר מחרוזת ריקה.",
    "- גרף רק כשיש נתונים אמיתיים מהתוכן. לא להמציא מספרים בשביל גרף.",
    "- גוון פריסות בין שקפים. לא אותה פריסה חוזרת עם צבעים מתחלפים."
  ].join("\n");

  PS.styleGuidePrompt = function () { return PS.STYLE_GUIDE; };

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
