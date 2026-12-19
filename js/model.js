/* Deck data model, element factory, history, persistence. */
(function () {
  var uid = 1;
  PS.uid = function (p) { return (p || "id") + "-" + Date.now().toString(36) + "-" + (uid++); };
  PS.W = 1280; PS.H = 720;

  PS.newElement = function (type, props) {
    var el = {
      id: PS.uid("el"),
      type: type,               // text | shape | image | icon | chart
      shape: "rect",            // rect | circle | line
      x: 440, y: 300, w: 400, h: 90,
      rotation: 0, opacity: 1, z: 1,
      text: "", src: "",
      fontSize: 34, fontWeight: 500, fontFamily: "",
      color: "", fill: "", align: "right", lineHeight: 1.45,
      radius: 0,
      icon: "star",            // icon library name
      chartType: "bar",        // bar | line | pie
      chartTitle: "", chartData: [],
      fit: "cover",            // image: cover | contain
      shadow: false, credit: "",
      anim: { type: "rise", delay: 0, duration: 700 }
    };
    if (props) for (var k in props) {
      if (k === "anim") { for (var a in props.anim) el.anim[a] = props.anim[a]; }
      else el[k] = props[k];
    }
    return el;
  };

  PS.newSlide = function (layout) {
    return { id: PS.uid("slide"), layout: layout || "blank", notes: "", elements: [] };
  };

  PS.newDeck = function (title, theme) {
    return {
      id: PS.uid("deck"),
      title: title || "מצגת חדשה",
      theme: theme || "cinematic",
      transition: "fade",
      slides: []
    };
  };

  /* ---- app state ---- */
  PS.state = {
    deck: null,
    slideIndex: 0,
    selectedId: null,
    previewStep: null,
    history: [],
    future: []
  };

  PS.currentSlide = function () {
    return PS.state.deck.slides[PS.state.slideIndex] || null;
  };
  PS.selectedElement = function () {
    var s = PS.currentSlide();
    if (!s || !PS.state.selectedId) return null;
    for (var i = 0; i < s.elements.length; i++)
      if (s.elements[i].id === PS.state.selectedId) return s.elements[i];
    return null;
  };

  /* ---- history (snapshot based) ---- */
  var HISTORY_CAP = 70;
  PS.pushHistory = function () {
    PS.state.history.push(JSON.stringify(PS.state.deck));
    if (PS.state.history.length > HISTORY_CAP) PS.state.history.shift();
    PS.state.future = [];
    PS.refreshHistoryButtons();
  };
  PS.undo = function () {
    if (!PS.state.history.length) return;
    PS.state.future.push(JSON.stringify(PS.state.deck));
    PS.state.deck = JSON.parse(PS.state.history.pop());
    PS.afterDeckReplace();
  };
  PS.redo = function () {
    if (!PS.state.future.length) return;
    PS.state.history.push(JSON.stringify(PS.state.deck));
    PS.state.deck = JSON.parse(PS.state.future.pop());
    PS.afterDeckReplace();
  };
  PS.afterDeckReplace = function () {
    var n = PS.state.deck.slides.length;
    PS.state.slideIndex = Math.min(PS.state.slideIndex, Math.max(0, n - 1));
    PS.state.selectedId = null;
    PS.refreshHistoryButtons();
    PS.renderAll();
    PS.autosave();
  };
  PS.refreshHistoryButtons = function () {
    var u = document.getElementById("undoBtn"), r = document.getElementById("redoBtn");
    if (u) u.disabled = !PS.state.history.length;
    if (r) r.disabled = !PS.state.future.length;
  };

  /* ---- persistence ---- */
  var LS_KEY = "presentation-studio-deck-v1";
  var saveTimer = null;
  PS.autosave = function () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(PS.state.deck)); } catch (e) { /* quota */ }
    }, 250);
  };
  PS.isValidDeck = function (deck) {
    if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) return false;
    /* From-scratch decks carry the whole standalone HTML; slides are
       placeholders with headings/notes for thumbs and presenter. */
    if (deck.kind === "html")
      return typeof deck.html === "string" && deck.html.length > 200;
    var hasContent = false;
    for (var i = 0; i < deck.slides.length; i++) {
      var slide = deck.slides[i];
      if (!slide || !Array.isArray(slide.elements)) return false;
      if (slide.elements.length) hasContent = true;
    }
    return hasContent;
  };
  PS.loadSaved = function () {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var deck = JSON.parse(raw);
      if (PS.isValidDeck(deck)) {
        /* A free-hand deck carries its styleBrief; re-register the
           identical theme so its identity survives reload. */
        if (deck.styleBrief && PS.registerFreeTheme) {
          deck.theme = PS.registerFreeTheme(deck.styleBrief, deck).key;
          /* free-hand stands alone, never re-mapped to a fixed theme */
          deck.styleMode = "free";
        }
        if (!PS.THEMES[deck.theme]) deck.theme = "cinematic";
        if (!deck.transition) deck.transition = "fade";
        if (!deck.title) deck.title = "מצגת חדשה";
        deck.slides.forEach(function (slide) {
          if (typeof slide.notes !== "string") slide.notes = "";
          if (!Array.isArray(slide.elements)) slide.elements = [];
          slide.elements = slide.elements.filter(function (el) {
            return el && typeof el.x === "number" && typeof el.y === "number";
          });
        });
        return PS.isValidDeck(deck) ? deck : null;
      }
    } catch (e) { /* corrupted */ }
    return null;
  };

  PS.clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  /* Direction helper: Hebrew/Arabic -> rtl */
  PS.textDir = function (text) {
    return /[\u0590-\u05FF\u0600-\u06FF]/.test(text || "") ? "rtl" : "ltr";
  };
})();
