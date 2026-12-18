/* Theme palettes — mirror the CSS variables in css/deck.css.
   The generator uses these concrete colors for decorative elements,
   so every shape stays editable and exports faithfully. */
window.PS = window.PS || {};

PS.THEMES = {
  cinematic: {
    name: "קולנועי כהה",
    ink: "#f4f1e8",
    muted: "rgba(244,241,232,.66)",
    accent: "#d4a94e",
    accent2: "#7ea2ff",
    deco: "rgba(212,169,78,.16)",
    deco2: "rgba(126,162,255,.14)",
    card: "rgba(255,255,255,.045)",
    displayFont: "'Frank Ruhl Libre','Playfair Display',serif",
    bodyFont: "'Heebo',sans-serif",
    kicker: "#d4a94e"
  },
  editorial: {
    name: "עריכתי בהיר",
    ink: "#1c1a16",
    muted: "rgba(28,26,22,.62)",
    accent: "#c33b2e",
    accent2: "#1c1a16",
    deco: "rgba(195,59,46,.10)",
    deco2: "rgba(28,26,22,.07)",
    card: "rgba(28,26,22,.045)",
    displayFont: "'Frank Ruhl Libre','Playfair Display',serif",
    bodyFont: "'Assistant',sans-serif",
    kicker: "#c33b2e"
  },
  vibrant: {
    name: "צבעוני חם",
    ink: "#ffffff",
    muted: "rgba(255,255,255,.8)",
    accent: "#f2c14e",
    accent2: "#7fc8bc",
    deco: "rgba(255,255,255,.10)",
    deco2: "rgba(127,200,188,.14)",
    card: "rgba(255,255,255,.10)",
    displayFont: "'Rubik',sans-serif",
    bodyFont: "'Rubik',sans-serif",
    kicker: "#f2c14e"
  },
  clinical: {
    name: "קליני נקי",
    ink: "#10333d",
    muted: "rgba(16,51,61,.62)",
    accent: "#0e9594",
    accent2: "#1464a0",
    deco: "rgba(14,149,148,.10)",
    deco2: "rgba(20,100,160,.09)",
    card: "rgba(14,149,148,.06)",
    displayFont: "'Heebo',sans-serif",
    bodyFont: "'Heebo',sans-serif",
    kicker: "#0e9594"
  }
};

/* Current Gemini image model. No free tier: ~$0.034 per image via
   the API, billing must be enabled on the key's Google project. */
PS.DEFAULT_IMAGE_MODEL = "gemini-nano-banana-3";
PS.IMAGE_PRICE_USD = 0.034;
PS.OLD_IMAGE_MODEL = "gemini-2.5-flash-image";

PS.ANIMATIONS = [
  { value: "none",  label: "ללא" },
  { value: "fade",  label: "עמעום" },
  { value: "rise",  label: "עלייה" },
  { value: "slide", label: "החלקה" },
  { value: "zoom",  label: "זום" },
  { value: "blur",  label: "טשטוש" }
];
