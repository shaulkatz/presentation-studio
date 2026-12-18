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

    /* Showcase: icon badges on the grid + a dedicated chart slide,
       so the sample demonstrates the design system itself. */
    var th = PS.THEMES.cinematic;
    var slideIcons = ["heart", null, null, "shield", null, "microscope", null];
    deck.slides.forEach(function (slide, i) {
      if (!slideIcons[i] || i === deck.slides.length - 1) return;
      var maxZ = Math.max.apply(null, slide.elements.map(function (e) { return e.z; }).concat([0])) + 1;
      slide.elements.push(PS.newElement("shape", {
        shape: "circle", x: 96, y: 96, w: 104, h: 104, fill: th.deco, z: maxZ,
        anim: { type: "fade", delay: 100, duration: 700 }
      }));
      slide.elements.push(PS.newElement("icon", {
        icon: slideIcons[i], color: th.accent, x: 120, y: 120, w: 56, h: 56, z: maxZ + 1,
        anim: { type: "zoom", delay: 200, duration: 700 }
      }));
    });
    var chartSlide = PS.LAYOUTS.chart(th, "גורמי סיכון, שכיחות באוכלוסייה", [
      { label: "יתר לחץ דם", value: 34 }, { label: "כולסטרול", value: 28 },
      { label: "סוכרת", value: 12 }, { label: "עישון", value: 19 },
      { label: "השמנה", value: 26 }
    ], "bar");
    chartSlide.notes = "גרף לדוגמה: אפשר לערוך את הנתונים בפאנל המאפיינים, תווית: מספר בכל שורה.";
    deck.slides.splice(deck.slides.length - 2, 0, chartSlide);

    /* Visual-story showcase: a structure assembled layer over layer,
       with part labels revealed one click at a time in presenter. */
    if (PS.buildVisualSlide) {
      var engineItem = {
        kind: "bullets",
        heading: "איך מנוע בעירה בנוי, שכבה על שכבה",
        icon: "gear",
        notes: "כל לחיצה מוסיפה שכבה: צילינדר ובוכנה, שסתומים, מצת, ואז גל הארכובה שמחבר הכול לתנועה."
      };
      var enginePlan = PS.normalizeVisualPlan({
        heading: engineItem.heading,
        visualPlan: {
          type: "layered-build",
          baseScene: "side cutaway of a single-cylinder combustion engine on a clean background, fixed camera",
          steps: [
            { title: "גוף הצילינדר והבוכנה", caption: "הבוכנה נעה בתוך הצילינדר ודוחסת את התערובת",
              scene: "engine block, cylinder bore and piston only",
              labels: [{ text: "בוכנה", x: 0.5, y: 0.55, side: "right" }] },
            { title: "שסתומי יניקה ופליטה", caption: "השסתומים מכניסים תערובת ומוציאים גזים שרופים",
              scene: "intake and exhaust valves on top of the cylinder head",
              labels: [{ text: "שסתום יניקה", x: 0.42, y: 0.2, side: "left" },
                       { text: "שסתום פליטה", x: 0.6, y: 0.2, side: "right" }] },
            { title: "מצת וניצוץ", caption: "הניצוץ מצית את התערובת הדחוסה",
              scene: "spark plug with a small ignition spark above the piston",
              labels: [{ text: "מצת", x: 0.51, y: 0.16, side: "right" }] },
            { title: "מוט חיבור וגל ארכובה", caption: "התנועה הקווית הופכת לסיבוב שמניע את הרכב",
              scene: "connecting rod and crankshaft below the piston",
              labels: [{ text: "גל ארכובה", x: 0.5, y: 0.86, side: "right" }] }
          ]
        }
      }, 0);
      var engineSlide = PS.buildVisualSlide(th, engineItem, enginePlan);
      engineSlide.notes = engineItem.notes;
      deck.slides.splice(deck.slides.length - 1, 0, engineSlide);
    }
    return deck;
  };
})();
