/* Style library: each style is a direction, never a layout
   template. Palette, material, illustration-to-words ratio and
   the general storytelling device are given, and they enter the
   brief from the first stage because the style is part of the
   plot, not a skin applied at the end: a whiteboard deck is
   plotted as drawing on a board, a plasticine deck as sculpting
   the story. The deck itself is still built from scratch for
   its content, so two decks in one style never share a
   structure. */
(function () {
  PS.STYLE_LIBRARY = [
    { id: "plasticine", name: "פלסטלינה", swatch: "#e4572e",
      blurb: "דמויות וחפצים מפוסלים ביד, טביעות אצבעות",
      palette: "חום, כתום, אדום וירוק רוויים של פלסטלינה על רקע בהיר חם", material: "פלסטלינה מפוסלת ביד, טביעות אצבעות וקצוות רכים",
      illustrationRatio: "איורים דומיננטיים, מעט מילים: כותרת, תוויות קצרות ומשפט אחד", general: "הכול פלסטלינה: גם הגרפים, החצים והתוויות מפוסלים, דמות או חפץ אחד חוזרים ומשתנים עם הסיפור",
      direction: "Hand-sculpted plasticine clay world: every illustration and diagram is a physical clay model with fingerprints, soft uneven edges and visible handwork. One clay character or object returns across slides and changes with the story. Warm saturated clay palette, soft studio light, tactile shadows. Typography chunky and friendly, labels like small clay tags attached to the parts they name." },
    { id: "watercolor", name: "צבעי מים", swatch: "#5b8e7d",
      blurb: "שטיפות צבע, נייר, קצוות נמסים",
      palette: "ירוקים וכחולים מושתקים על נייר קרם, דגש צבע אחד חי", material: "צבעי מים על נייר מחוספס, שטיפות וקצוות נמסים",
      illustrationRatio: "איור גדול בכל שקף, מילים מועטות ורווח נשימה", general: "הכול ציור מים: תרשימים וגרפים מצוירים באותה שטיפה, הסצנה מתפתחת כמו ספר מאויר",
      direction: "Watercolor on textured paper: washes bleed into each other, pigment pools at edges, white paper shows through as light. One painted scene develops slide by slide like pages of an illustrated book. Muted natural palette with one vivid accent, serif display type, labels handwritten beside the painted parts." },
    { id: "bricks", name: "אבני בנייה", swatch: "#f2c14e",
      blurb: "דמות ראשית שבונה את הסיפור אבן אחרי אבן",
      palette: "צבעי יסוד בהירים על משטח בנייה בהיר", material: "אבני בנייה מבריקות עם בליטות, דמות מדריכה",
      illustrationRatio: "איורים ובנייה דומיננטיים, מילים קצרות על לוחיות", general: "הכול אבני בנייה: הרעיונות נבנים פיזית אבן אחרי אבן, נשברים ונבנים מחדש עם העלילה",
      direction: "Toy building-brick world: a small brick character is the guide and literally builds each idea brick by brick, constructions grow, break and rebuild as the story moves. Glossy plastic, studs, primary colors on a baseplate, playful isometric angles. Bold rounded typography, labels on brick plates." },
    { id: "paper", name: "גזירי נייר", swatch: "#d1495b",
      blurb: "שכבות נייר חתוך, צללים אמיתיים",
      palette: "שדות צבע שטוחים חמים, נייר קרם ודגש אדום", material: "גזירי נייר בשכבות עם צללים אמיתיים וקצוות חתוכים",
      illustrationRatio: "ויזואליה בשכבות דומיננטית, מילים על רצועות נייר", general: "הכול נייר חתוך: חשיפה מוסיפה או מקלפת שכבה, תוויות על רצועות נייר צמודות לחלק",
      direction: "Layered cut-paper collage: scenes are stacked paper layers with real drop shadows, torn and scissor-cut edges, each reveal adds or peels a paper layer. Flat color fields, visible paper grain, craft-table warmth. Labels on paper strips pinned to the layer they describe." },
    { id: "realistic", name: "ריאליסטי", swatch: "#30638e",
      blurb: "תמונות אמיתיות, דיוק מקצועי",
      palette: "פלטה מקצועית נקייה מהנושא עצמו, בלי צבעי קישוט", material: "צילום ריאליסטי מדויק, אור וחומרים אמיתיים",
      illustrationRatio: "תמונות כראיה דומיננטיות, מילים מדויקות ומאופקות", general: "הכול ריאליסטי: התמונה היא הראיה, תרשימים וגרפים מדויקים באותו גימור מקצועי, בלי קריקטורה",
      direction: "Realistic photographic world: true-to-life generated imagery as the evidence itself, accurate anatomy/materials/light, one consistent photographic treatment across every visual. Clean professional palette drawn from the subject, precise labels with leader lines on the real parts, restrained confident typography." },
    { id: "cinematic", name: "קולנועי כהה", swatch: "#1a1f2b",
      blurb: "סצנה לילית, אור דרמטי, מספר ענק",
      palette: "כהה עמוק עם מקור אור חם אחד ודגש זהוב מאופק", material: "סצנה קולנועית לילית, צללים עמוקים ואור דרמטי",
      illustrationRatio: "סצנה ענקית ומספרים גדולים, מעט מאוד מילים", general: "הכול סצנה אחת שמתפתחת: הסיום חוזר לשוט הפתיחה כשהוא השתנה",
      direction: "Cinematic night scene: one dramatic lit scene evolves across the deck, deep shadows, a single warm light source, film-still compositions with huge numbers and quiet captions. The closing slide returns to the opening shot transformed. Elegant serif or strong grotesque display type, minimal chrome." },
    { id: "editorial", name: "עיתונאי", swatch: "#f6efe0",
      blurb: "מגזין מודפס, גריד, כותרות חדות",
      palette: "נייר קרם, דיו כהה אחד ודגש צבע אחד", material: "מגזין מודפס, גריד, כותרות חדות וגרפיקת עיתון",
      illustrationRatio: "מילים וכותרות חזקות, איורי דיו וגרפים כחלק מהעמוד", general: "הכול עמוד מגזין: נתונים כגרפיקת עיתון, כותרות־טענה גדולות, גריד שנשבר בכוונה לפעמים",
      direction: "Printed magazine editorial: cream paper, strict grid that occasionally breaks on purpose, drop caps, pull quotes, data set like newspaper graphics, one ink color plus one accent. Illustrations as editorial spot art in the same ink. Headlines are claims, set large and tight." },
    { id: "classic", name: "קלאסי", swatch: "#8c6a3f",
      blurb: "אלגנטי, מאוזן, טיפוגרפיה מכובדת",
      palette: "חום מאופק עם זהב או בורדו, רקע בהיר מכובד", material: "עיצוב קלאסי מאוזן, סריף אלגנטי ולוחות ספר",
      illustrationRatio: "איזון מילים ואיור, שוליים נדיבים", general: "הכול קלאסי ומאופק: קומפוזיציות מאוזנות, קווים דקים, שום דבר טרנדי",
      direction: "Classic timeless design: balanced compositions, elegant serif display type, restrained warm palette with gold or burgundy accents, generous margins, fine rules and ornaments used sparingly. Illustrations like fine book plates in one consistent hand. Nothing trendy, everything composed." },
    { id: "toy-figures", name: "דמויות צעצוע", swatch: "#e4572e",
      blurb: "דמויות פלסטיק קטנות מספרות את הסיפור",
      palette: "צבעי פלסטיק בהירים ונקיים על סט מיניאטורי", material: "דמויות צעצוע מבריקות על סטים קטנים",
      illustrationRatio: "סצנות דמויות דומיננטיות, מילים על שלטים קטנים", general: "הכול דיורמת צעצוע: דמות ראשית אחת חוזרת, מחליפה אביזרים ומקום ומשחקת את הסיפור",
      direction: "Toy figure diorama world in the spirit of Playmobil: small glossy plastic figures with simple smiling faces act out every scene on miniature sets, one hero figure returns across slides and changes props and place. Bright clean plastic colors, soft shadows, slightly high camera like looking into a play set. Labels on little signs the figures hold or stand beside." },
    { id: "origami", name: "קיפולי נייר", swatch: "#7fb3d5",
      blurb: "אוריגמי: צורות מתקפלות ונפתחות",
      palette: "נייר לבן וצבע אחד מהצד השני, פלטה רגועה", material: "אוריגמי, צורות מקופלות עם קפלים חדים",
      illustrationRatio: "צורות מתקפלות דומיננטיות, מעט מילים לאורך קווי קיפול", general: "הכול קיפול נייר אחד: חשיפה פותחת, מקפלת מחדש ומשנה צורה לצורה הבאה",
      direction: "Origami paper-folding world: every subject is folded from one sheet, faceted geometric forms with crisp creases and two-tone paper, white on one side and color on the other. Reveals unfold, refold and transform one form into the next across slides. Calm palette, soft shadows on a plain surface, labels along fold lines." },
    { id: "whiteboard", name: "לוח מחיק חי", swatch: "#ffffff",
      blurb: "נכתב ומצויר ביד ככל שהמצגת מתפתחת",
      palette: "לבן של לוח, טוש שחור, כחול ואדום בלבד", material: "לוח מחיק חי, ציור וכתיבה ביד בטוש, מחיקה בין רעיונות",
      illustrationRatio: "ציורים ותרשימים נבנים קו אחרי קו, מילים כתובות ביד ומועטות", general: "הכול לוח: גם הגרפים, הטבלאות והתוויות נכתבים ומצוירים בטוש על הלוח, שום דבר לא מודפס מראש",
      direction: "Live whiteboard: a clean white board where a hand-drawn marker sketch is drawn stroke by stroke as each slide develops, diagrams grow line by line with the reveal steps, arrows and underlines appear exactly when spoken about, occasional eraser wipe transitions between ideas. Black, blue and red marker only, handwritten-feeling labels written beside the part as it is drawn, nothing pre-printed." },
    { id: "lab", name: "מעבדה חיה", swatch: "#0b8a89",
      blurb: "חתכים, מדידות, תרשימים חיים",
      palette: "בהיר קליני עם דגשי צבע סיגנל", material: "מעבדה חיה, חתכים, מכשירים ומדידות",
      illustrationRatio: "תרשימים ומדידות דומיננטיים, תוויות מדויקות", general: "הכול מעבדה: דגימות תחת זכוכית, מחוונים ועקומות זזים כשהמנגנון רץ, תוויות כמו לוח ספר לימוד יפה",
      direction: "Living laboratory: cross-sections, instruments and measurements as the visual language, specimens under glass, dials and traces that move as mechanisms run. Clinical light palette with signal-color accents, mono labels for measurements, diagrams labeled like a beautiful textbook plate." }
  ];
  PS.styleLibraryById = function (id) {
    return PS.STYLE_LIBRARY.filter(function (s) { return s.id === id; })[0] || null;
  };
  /* The direction block injected into build prompts. Guidance is
     the user's own words; a library style is a direction to adapt,
     never a template to fill. */
  PS.styleDirectionLines = function (opts) {
    opts = opts || {};
    var lines = [];
    var style = PS.styleLibraryById(opts.libraryStyleId);
    if (style) lines.push(
      "סגנון מספריית הסגנונות, מההתחלה כי הוא חלק מהעלילה: " +
      style.name + ". זה כיוון, לא תבנית: המבנה, הפריסות והסיפור " +
      "נבנים מאפס לתוכן הזה, אבל העולם כולו מדבר את הסגנון הזה " +
      "בכל שלב, מהבנת החומר ועד הבנייה.\n" +
      "- פלטת צבעים: " + style.palette + ".\n" +
      "- חומר ומדיום: " + style.material + ".\n" +
      "- כמות איורים מול מילים: " + style.illustrationRatio + ".\n" +
      "- הוראה כללית לעיצוב הספציפי: " + style.general + ".\n" +
      "- כיוון הסגנון באנגלית, לעוגן האיורים: " + style.direction);
    var guidance = String(opts.styleGuidance || "").trim();
    if (guidance) lines.push(
      "הכוונת הסגנון של המשתמש, במילים שלו, והיא שולטת מההתחלה " +
      "כי היא חלק מהעלילה: \"" + guidance + "\". גזור ממנה פלטת " +
      "צבעים, חומר ומדיום, כמות איורים מול מילים והוראה כללית " +
      "אחת לעיצוב הספציפי, והתחייב אליהם בכל שלב, בכל איור " +
      "ובכל שקף, כולל גרפים ותוויות.");
    else if (!style) lines.push(
      "המשתמש לא נתן הכוונת סגנון: בחר בעצמך, כבר בשלב העלילה, " +
      "את העולם החזותי שהכי מתאים לנושא ולקהל, כי הסגנון הוא " +
      "חלק מהסיפור ולא שכבה בסוף. קבע לו פלטת צבעים, חומר " +
      "ומדיום, כמות איורים מול מילים והוראה כללית אחת, " +
      "והתחייב אליהם לאורך כל המצגת.");
    return lines;
  };
})();
