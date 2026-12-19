/* Style library: each style is a direction, never a layout
   template. Palette, material and storytelling device are given;
   the deck itself is still built from scratch for its content,
   so two decks in one style never share a structure. */
(function () {
  PS.STYLE_LIBRARY = [
    { id: "plasticine", name: "פלסטלינה", swatch: "#e4572e",
      blurb: "דמויות וחפצים מפוסלים ביד, טביעות אצבעות",
      direction: "Hand-sculpted plasticine clay world: every illustration and diagram is a physical clay model with fingerprints, soft uneven edges and visible handwork. One clay character or object returns across slides and changes with the story. Warm saturated clay palette, soft studio light, tactile shadows. Typography chunky and friendly, labels like small clay tags attached to the parts they name." },
    { id: "watercolor", name: "צבעי מים", swatch: "#5b8e7d",
      blurb: "שטיפות צבע, נייר, קצוות נמסים",
      direction: "Watercolor on textured paper: washes bleed into each other, pigment pools at edges, white paper shows through as light. One painted scene develops slide by slide like pages of an illustrated book. Muted natural palette with one vivid accent, serif display type, labels handwritten beside the painted parts." },
    { id: "bricks", name: "אבני בנייה", swatch: "#f2c14e",
      blurb: "דמות ראשית שבונה את הסיפור אבן אחרי אבן",
      direction: "Toy building-brick world: a small brick character is the guide and literally builds each idea brick by brick, constructions grow, break and rebuild as the story moves. Glossy plastic, studs, primary colors on a baseplate, playful isometric angles. Bold rounded typography, labels on brick plates." },
    { id: "paper", name: "גזירי נייר", swatch: "#d1495b",
      blurb: "שכבות נייר חתוך, צללים אמיתיים",
      direction: "Layered cut-paper collage: scenes are stacked paper layers with real drop shadows, torn and scissor-cut edges, each reveal adds or peels a paper layer. Flat color fields, visible paper grain, craft-table warmth. Labels on paper strips pinned to the layer they describe." },
    { id: "realistic", name: "ריאליסטי", swatch: "#30638e",
      blurb: "תמונות אמיתיות, דיוק מקצועי",
      direction: "Realistic photographic world: true-to-life generated imagery as the evidence itself, accurate anatomy/materials/light, one consistent photographic treatment across every visual. Clean professional palette drawn from the subject, precise labels with leader lines on the real parts, restrained confident typography." },
    { id: "cinematic", name: "קולנועי כהה", swatch: "#1a1f2b",
      blurb: "סצנה לילית, אור דרמטי, מספר ענק",
      direction: "Cinematic night scene: one dramatic lit scene evolves across the deck, deep shadows, a single warm light source, film-still compositions with huge numbers and quiet captions. The closing slide returns to the opening shot transformed. Elegant serif or strong grotesque display type, minimal chrome." },
    { id: "editorial", name: "עיתונאי", swatch: "#f6efe0",
      blurb: "מגזין מודפס, גריד, כותרות חדות",
      direction: "Printed magazine editorial: cream paper, strict grid that occasionally breaks on purpose, drop caps, pull quotes, data set like newspaper graphics, one ink color plus one accent. Illustrations as editorial spot art in the same ink. Headlines are claims, set large and tight." },
    { id: "classic", name: "קלאסי", swatch: "#8c6a3f",
      blurb: "אלגנטי, מאוזן, טיפוגרפיה מכובדת",
      direction: "Classic timeless design: balanced compositions, elegant serif display type, restrained warm palette with gold or burgundy accents, generous margins, fine rules and ornaments used sparingly. Illustrations like fine book plates in one consistent hand. Nothing trendy, everything composed." },
    { id: "toy-figures", name: "דמויות צעצוע", swatch: "#e4572e",
      blurb: "דמויות פלסטיק קטנות מספרות את הסיפור",
      direction: "Toy figure diorama world in the spirit of Playmobil: small glossy plastic figures with simple smiling faces act out every scene on miniature sets, one hero figure returns across slides and changes props and place. Bright clean plastic colors, soft shadows, slightly high camera like looking into a play set. Labels on little signs the figures hold or stand beside." },
    { id: "origami", name: "קיפולי נייר", swatch: "#7fb3d5",
      blurb: "אוריגמי: צורות מתקפלות ונפתחות",
      direction: "Origami paper-folding world: every subject is folded from one sheet, faceted geometric forms with crisp creases and two-tone paper, white on one side and color on the other. Reveals unfold, refold and transform one form into the next across slides. Calm palette, soft shadows on a plain surface, labels along fold lines." },
    { id: "whiteboard", name: "לוח מחיק חי", swatch: "#ffffff",
      blurb: "נכתב ומצויר ביד ככל שהמצגת מתפתחת",
      direction: "Live whiteboard: a clean white board where a hand-drawn marker sketch is drawn stroke by stroke as each slide develops, diagrams grow line by line with the reveal steps, arrows and underlines appear exactly when spoken about, occasional eraser wipe transitions between ideas. Black, blue and red marker only, handwritten-feeling labels written beside the part as it is drawn, nothing pre-printed." },
    { id: "lab", name: "מעבדה חיה", swatch: "#0b8a89",
      blurb: "חתכים, מדידות, תרשימים חיים",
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
      "סגנון מספריית הסגנונות: " + style.name + ". זה כיוון, לא תבנית: " +
      "המבנה, הפריסות והסיפור נבנים מאפס לתוכן הזה, ורק החומר, " +
      "הפלטה ואמצעי הסיפור באים מהסגנון. כיוון הסגנון באנגלית: " +
      style.direction);
    var guidance = String(opts.styleGuidance || "").trim();
    if (guidance) lines.push(
      "הכוונת הסגנון של המשתמש, במילים שלו, והיא שולטת: \"" + guidance +
      "\". בנה את העולם החזותי סביבה, בכל איור ובכל שקף.");
    else if (!style) lines.push(
      "המשתמש לא נתן הכוונת סגנון: בחר בעצמך את העולם החזותי " +
      "שהכי מתאים לנושא ולקהל, והתחייב אליו לאורך כל המצגת.");
    return lines;
  };
})();
