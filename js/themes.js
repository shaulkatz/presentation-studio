/* Theme palettes and art directions.
   Each theme is a different studio, not a recolor: typography,
   composition habits, decoration language and panel treatment all
   change. The generator reads these concrete values so every shape
   stays an editable element and exports faithfully.
   Mirror the CSS variables in css/deck.css when editing. */
window.PS = window.PS || {};

PS.THEMES = {
  /* Cinematic: near-black stage, warm ivory serif, brass accent.
     Huge quiet headlines, hairlines, ghost numerals, full-bleed
     imagery with a dark scrim. */
  cinematic: {
    name: "קולנועי כהה",
    bgBase: "#12161f",
    ink: "#f5f0e6",
    muted: "rgba(245,240,230,.64)",
    faint: "rgba(245,240,230,.40)",
    accent: "#d9a94f",
    accent2: "#8fa8c8",
    deco: "rgba(217,169,79,.13)",
    deco2: "rgba(143,168,200,.12)",
    card: "rgba(245,240,230,.05)",
    panel: "#1b2130",
    panelInk: "#f5f0e6",
    hairline: "rgba(245,240,230,.22)",
    ghost: "rgba(245,240,230,.07)",
    scrim: "rgba(9,11,17,.62)",
    displayFont: "'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif",
    bodyFont: "'Heebo','Assistant','Noto Sans Hebrew',sans-serif",
    kicker: "#d9a94f",
    art: { headScale: 1.06, headWeight: 900, panelStyle: "deep", decoStyle: "ghost",
           radius: 6, ruleW: 96 }
  },
  /* Editorial: magazine paper, ink black, one red. Rules and
     columns do the decorating, numbers are set like folios. */
  editorial: {
    name: "עריכתי בהיר",
    bgBase: "#f6efe0",
    ink: "#191612",
    muted: "rgba(25,22,18,.62)",
    faint: "rgba(25,22,18,.42)",
    accent: "#c0392b",
    accent2: "#191612",
    deco: "rgba(192,57,43,.10)",
    deco2: "rgba(25,22,18,.07)",
    card: "rgba(25,22,18,.045)",
    panel: "#191612",
    panelInk: "#f7f2e7",
    hairline: "rgba(25,22,18,.28)",
    ghost: "rgba(25,22,18,.07)",
    scrim: "rgba(20,17,13,.55)",
    displayFont: "'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif",
    bodyFont: "'Assistant','Heebo','Noto Sans Hebrew',sans-serif",
    kicker: "#c0392b",
    art: { headScale: 1.0, headWeight: 900, panelStyle: "ink", decoStyle: "rules",
           radius: 2, ruleW: 72 }
  },
  /* Vibrant: deep teal stage, burnt orange and warm yellow, heavy
     grotesque type, big color blocks and circles used boldly. */
  vibrant: {
    name: "צבעוני נועז",
    bgBase: "#17544a",
    ink: "#fffaf0",
    muted: "rgba(255,250,240,.78)",
    faint: "rgba(255,250,240,.5)",
    accent: "#f2c14e",
    accent2: "#e2703a",
    deco: "rgba(242,193,78,.16)",
    deco2: "rgba(226,112,58,.20)",
    card: "rgba(255,250,240,.09)",
    panel: "#e2703a",
    panelInk: "#2a1408", /* dark ink: white on this orange is ~3:1 */
    hairline: "rgba(255,250,240,.3)",
    ghost: "rgba(255,250,240,.09)",
    scrim: "rgba(10,32,29,.58)",
    displayFont: "'Rubik','Heebo','Noto Sans Hebrew',sans-serif",
    bodyFont: "'Rubik','Heebo','Noto Sans Hebrew',sans-serif",
    kicker: "#f2c14e",
    art: { headScale: 1.12, headWeight: 900, panelStyle: "block", decoStyle: "shapes",
           radius: 18, ruleW: 110 }
  },
  /* Clinical: bright, precise, data-first. Fine grid, teal accent,
     generous white, numbers treated as the heroes. */
  clinical: {
    name: "קליני נקי",
    bgBase: "#f2f8f8",
    ink: "#0e2e3a",
    muted: "rgba(14,46,58,.62)",
    faint: "rgba(14,46,58,.42)",
    accent: "#07706f",
    accent2: "#1464a0",
    deco: "rgba(11,138,137,.10)",
    deco2: "rgba(20,100,160,.09)",
    card: "rgba(11,138,137,.06)",
    panel: "#0e3a47",
    panelInk: "#eef7f7",
    hairline: "rgba(14,46,58,.22)",
    ghost: "rgba(14,46,58,.06)",
    scrim: "rgba(8,34,43,.5)",
    displayFont: "'Heebo','Assistant','Noto Sans Hebrew',sans-serif",
    bodyFont: "'Heebo','Assistant','Noto Sans Hebrew',sans-serif",
    kicker: "#07706f",
    art: { headScale: 0.96, headWeight: 800, panelStyle: "deep", decoStyle: "grid",
           radius: 10, ruleW: 72 }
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
