/* Preloaded sample deck, Hebrew medical lecture, shows off layouts. */
(function () {
  PS.sampleDeck = function () {
    var outline = [
      "למה הלב הוא שריר שאין שני לו",
      "- פועם כ־100,000 פעמים ביממה, בלי הפסקה",
      "- מזרים כ־7,500 ליטר דם ביום לכל רקמה בגוף",
      "- מתאים את תפוקתו למאמץ בתוך שניות",
      "- מערכת חשמלית עצמאית משלו: קוצב טבעי ומוליכים",
      "",
      "32%",
      "מהתמותה בעולם נובעת ממחלות לב וכלי דם, הסיבה המובילה בעולם",
      "",
      "גורמי סיכון שאפשר לשנות",
      "- יתר לחץ דם, הרוצח השקט",
      "- כולסטרול LDL מוגבר",
      "- סוכרת ועישון",
      "- חוסר פעילות גופנית ותזונה עתירת מלח",
      "- מתח נפשי כרוני ושינה לקויה",
      "- רקע משפחתי, לא ניתן לשינוי, כן ניתן לניטור",
      "",
      "״הרפואה הטובה ביותר היא מניעה״",
      "עיקרון מנחה ברפואה מונעת",
      "",
      "האבחון המודרני",
      "- אק״ג ומבחן מאמץ, קו ראשון, זמין ומהיר",
      "- אקו־לב, מבנה ותפקוד בזמן אמת",
      "- CT של העורקים הכליליים, דיוק אנטומי גבוה",
      "- סמנים ביולוגיים: טרופונין רגיש במיוחד",
      "",
      "מה לוקחים מכאן",
      "- אבחון מוקדם משנה פרוגנוזה",
      "- אורח חיים הוא קו הטיפול הראשון",
      "- מעקב סדיר אחרי לחץ דם ושומנים",
      "",
      "מה עושים עם זה מחר בבוקר?"
    ].join("\n");

    var deck = PS.generateDeck(
      "הלב החכם",
      "מבוא לקרדיולוגיה מודרנית · הרצאת פתיחה",
      outline,
      "cinematic"
    );
    var notes = [
      "פתיחה: להציג את עצמי ואת מבנה ההרצאה. לשאול את הקהל, כמה פעמים הלב פועם ביום?",
      "להדגיש: הלב הוא משאבה וגם איבר חשמלי. לעצור על המושג תפוקת לב.",
      "הנתון מה־WHO. להשוות לסיבות תמותה אחרות כדי להמחיש סדר גודל.",
      "לעבור גורם־גורם ולשאול מי מהם ניתן לשינוי מלא ומי חלקי.",
      "ציטוט למעבר חלק מהבעיה לפתרון: מניעה לפני טיפול.",
      "להציג כל כלי אבחון לפי השאלה שהוא עונה עליה, לא לפי הטכנולוגיה.",
      "סיכום בשלוש נקודות בלבד. לא להוסיף מידע חדש בשקף הזה.",
      "שאלות מהקהל. להשאיר את השקף על המסך בזמן הדיון."
    ];
    deck.slides.forEach(function (s, i) { s.notes = notes[i] || ""; });

    /* Showcase: automatic-style icon badges + an editable chart slide. */
    var th = PS.THEMES.cinematic;
    var slideIcons = ["heart", null, null, "shield", null, "microscope", null];
    deck.slides.forEach(function (slide, i) {
      if (!slideIcons[i] || i === deck.slides.length - 1) return;
      var maxZ = Math.max.apply(null, slide.elements.map(function (e) { return e.z; }).concat([0])) + 1;
      slide.elements.push(PS.newElement("shape", {
        shape: "circle", x: 92, y: 74, w: 96, h: 96, fill: th.deco, z: maxZ,
        anim: { type: "fade", delay: 100, duration: 700 }
      }));
      slide.elements.push(PS.newElement("icon", {
        icon: slideIcons[i], color: th.accent, x: 112, y: 94, w: 56, h: 56, z: maxZ + 1,
        anim: { type: "zoom", delay: 200, duration: 700 }
      }));
    });
    var chartSlide = PS.LAYOUTS.bullets(th, "גורמי סיכון, שכיחות באוכלוסייה", []);
    chartSlide.elements = chartSlide.elements.filter(function (el) {
      return !(el.type === "text" && el.y > 240);
    });
    chartSlide.elements.push(PS.newElement("chart", {
      chartType: "bar", chartTitle: "", color: th.ink,
      chartData: [
        { label: "יתר לחץ דם", value: 34 }, { label: "כולסטרול", value: 28 },
        { label: "סוכרת", value: 12 }, { label: "עישון", value: 19 },
        { label: "השמנה", value: 26 }
      ],
      x: 270, y: 262, w: 740, h: 368,
      z: Math.max.apply(null, chartSlide.elements.map(function (e) { return e.z; }).concat([0])) + 1,
      anim: { type: "rise", delay: 200, duration: 850 }
    }));
    chartSlide.notes = "גרף לדוגמה: אפשר לערוך את הנתונים בפאנל המאפיינים, תווית: מספר בכל שורה.";
    deck.slides.splice(deck.slides.length - 2, 0, chartSlide);
    return deck;
  };
})();
