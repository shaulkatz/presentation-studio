/* Visual storytelling engine.
 *
 * A slide is no longer "text + one picture". The model plans how the
 * idea should be SEEN: a structure built layer over layer, a diagram
 * whose parts get labelled one by one, an exploded view, an animated
 * process, a before/after wipe, a chart that grows, or a full hero
 * image when that is genuinely the right answer. Each plan carries
 * ordered steps; every step has a scene description for image
 * generation, a caption in the deck language, and labels (real,
 * editable text elements) anchored to points inside the visual frame.
 *
 * Layer images are generated with one shared base composition, so
 * step N is the same camera, framing and background as step N-1 with
 * exactly one new component added. Without transparency the reveal
 * is a masked crossfade with a slow push-in, which reads as the
 * structure being built in front of the audience.
 */
(function () {
  PS.VISUAL_PLAN_TYPES = [
    "layered-build", "annotated-diagram", "exploded-view",
    "process-flow", "comparison", "data-story", "hero-image"
  ];
  PS.VISUAL_PLAN_LABELS = {
    "layered-build": "בנייה שכבה על שכבה",
    "annotated-diagram": "תרשים עם תוויות",
    "exploded-view": "פירוק חלקים",
    "process-flow": "תהליך בשלבים",
    "comparison": "השוואה לפני / אחרי",
    "data-story": "סיפור נתונים",
    "hero-image": "איור מלא"
  };

  function clean(v) {
    return PS.cleanAiText ? PS.cleanAiText(v) : String(v == null ? "" : v).trim();
  }
  function clamp01(v, fallback) {
    var n = parseFloat(v);
    if (!isFinite(n)) return fallback;
    return Math.max(0.02, Math.min(0.98, n));
  }
  function asArray(v) { return Array.isArray(v) ? v : []; }

  /* ---------- contrast (WCAG) ---------- */
  function parseColor(c) {
    if (!c) return null;
    c = String(c).trim();
    var m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h.split("").map(function (ch) { return ch + ch; }).join("");
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16),
              parseInt(h.slice(4, 6), 16), 1];
    }
    m = c.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/);
    if (m) return [+m[1], +m[2], +m[3], m[4] == null ? 1 : parseFloat(m[4])];
    return null;
  }
  function luminance(rgb) {
    function f(v) {
      v = v / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  /* Composite a possibly translucent color over an opaque backdrop. */
  function composite(fg, bg) {
    if (!fg) return bg;
    if (fg[3] >= 1) return fg;
    return [0, 1, 2].map(function (i) {
      return Math.round(fg[i] * fg[3] + bg[i] * (1 - fg[3]));
    }).concat([1]);
  }
  PS.contrastRatio = function (fgColor, bgColor, backdrop) {
    var bg = parseColor(bgColor);
    if (!bg) return 21;
    if (bg[3] < 1) bg = composite(bg, parseColor(backdrop) || [255, 255, 255, 1]);
    var fg = composite(parseColor(fgColor), bg);
    if (!fg) return 21;
    var l1 = luminance(fg), l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  /* Pick the first candidate that clears the ratio, else whichever of
     near-black / near-white reads better on this background. This is
     the guard that makes white-on-peach impossible. */
  PS.contrastInk = function (bgColor, candidates, minRatio, backdrop) {
    minRatio = minRatio || 4.5;
    var list = (candidates || []).filter(Boolean);
    for (var i = 0; i < list.length; i++)
      if (PS.contrastRatio(list[i], bgColor, backdrop) >= minRatio) return list[i];
    var dark = "#171310", light = "#fffaf0";
    return PS.contrastRatio(dark, bgColor, backdrop) >=
           PS.contrastRatio(light, bgColor, backdrop) ? dark : light;
  };
  /* Muted ink that still clears 4.5:1 on the given background. */
  PS.contrastMuted = function (bgColor, preferred, backdrop) {
    if (preferred && PS.contrastRatio(preferred, bgColor, backdrop) >= 4.5)
      return preferred;
    var ink = PS.contrastInk(bgColor, [], 4.5, backdrop);
    return ink === "#171310" ? "rgba(23,19,16,.78)" : "rgba(255,250,240,.86)";
  };

  /* Label chips sit over busy illustration margins, so they get
     the strongest readable pairing in the deck, not the panel
     pairing: near-white chip with near-black ink on dark decks,
     the reverse on light decks. Contrast clears 12:1 either way,
     which is what "dark labels, hard to read" was missing. */
  PS.labelChipColors = function (th) {
    var bg = (th && th.bgBase) || "#12161f";
    var dark = PS.contrastRatio("#ffffff", bg) > PS.contrastRatio("#000000", bg);
    return dark
      ? { fill: "#fff8ec", ink: "#1d1710" }
      : { fill: "#211a14", ink: "#fff8ec" };
  };

  /* ---------- plan normalization ---------- */
  var STRUCTURE_WORDS = /מבנה|חלק|שכבה|מנגנון|מערכת|אנטומ|לב|מוח|מנוע|תא |אטום|שלד|בניין|גשר|מכונה|structure|anatomy|engine|mechanism|system|layers?|parts?/i;
  var PROCESS_WORDS = /תהליך|שלבים|מחזור|איך .*עובד|זרימה|מסלול|process|cycle|workflow|how .* works|steps/i;
  var COMPARE_WORDS = /מול|השוואה|לפני|אחרי|יתרון|חיסרון|vs\.?|versus|before|after|compare/i;

  function bulletsOf(item) {
    var b = asArray(item && item.bullets).map(clean).filter(Boolean);
    if (!b.length && item && item.kind === "twoCol")
      b = asArray(item.right).concat(asArray(item.left)).map(clean).filter(Boolean);
    return b;
  }

  /* Synthesize a sensible plan when the model did not return one, so
     older decks and weak model output still get a visual story. */
  function synthesizePlan(item, index) {
    var kind = (item && item.kind) || "bullets";
    var head = clean(item && (item.heading || item.caption || item.big)) || "";
    var bullets = bulletsOf(item);
    var text = head + " " + bullets.join(" ");
    var type = "annotated-diagram";
    if (kind === "chart") type = "data-story";
    else if (kind === "twoCol" || COMPARE_WORDS.test(text)) type = "comparison";
    else if (PROCESS_WORDS.test(text) && bullets.length >= 3) type = "process-flow";
    else if (STRUCTURE_WORDS.test(text) && bullets.length >= 3) type = "layered-build";
    else if (kind === "section" || kind === "quote" || kind === "stat") type = "hero-image";
    else if (index % 3 === 2 && bullets.length >= 3) type = "layered-build";

    var scene = String((item && item.illustrationPrompt) || "").trim() ||
      "a concrete scene that shows: " + head;
    var steps;
    if (type === "hero-image" || type === "data-story") {
      steps = [{ title: head, caption: bullets[0] || "", scene: scene, labels: [] }];
    } else if (type === "comparison") {
      var right = asArray(item && item.right).map(clean).filter(Boolean);
      var left = asArray(item && item.left).map(clean).filter(Boolean);
      steps = [
        { title: "לפני", caption: right[0] || bullets[0] || "",
          scene: scene + ", the first state", labels: [] },
        { title: "אחרי", caption: left[0] || bullets[1] || "",
          scene: scene + ", the second state, same framing", labels: [] }
      ];
    } else {
      var source = bullets.length ? bullets : [head];
      steps = source.slice(0, 4).map(function (b, i) {
        return {
          title: b.split(/[,:;]/)[0].slice(0, 42),
          caption: b,
          scene: scene + ", stage " + (i + 1) + " of the build",
          labels: type === "annotated-diagram"
            ? [{ text: b.split(/[,:;]/)[0].slice(0, 34),
                 x: 0.3 + (i % 2) * 0.4, y: 0.25 + i * 0.18,
                 side: i % 2 ? "left" : "right" }]
            : []
        };
      });
      if (type === "annotated-diagram") {
        /* one image, labels arrive one per step */
        steps = steps.map(function (s) {
          return { title: s.title, caption: s.caption, scene: scene, labels: s.labels };
        });
      }
    }
    return { type: type, baseScene: scene, steps: steps };
  }

  PS.normalizeVisualPlan = function (item, index) {
    var raw = item && item.visualPlan;
    if (!raw || typeof raw !== "object" || !asArray(raw.steps).length)
      raw = synthesizePlan(item || {}, index || 0);
    var type = PS.VISUAL_PLAN_TYPES.indexOf(raw.type) >= 0 ? raw.type : "annotated-diagram";
    var baseScene = String(raw.baseScene || (item && item.illustrationPrompt) || "").trim() ||
      "a concrete scene that shows: " + clean(item && item.heading);
    var maxSteps = type === "comparison" ? 2
      : type === "hero-image" ? 1
      : type === "annotated-diagram" ? 5
      : type === "data-story" ? 8 : 4;
    var steps = asArray(raw.steps).slice(0, maxSteps).map(function (s, i) {
      s = s || {};
      return {
        title: clean(s.title) || ("שלב " + (i + 1)),
        caption: clean(s.caption),
        scene: String(s.scene || "").trim(),
        labels: asArray(s.labels).slice(0, 3).map(function (l) {
          l = l || {};
          return {
            text: clean(l.text).slice(0, 60),
            x: clamp01(l.x, 0.5),
            y: clamp01(l.y, 0.5),
            side: ["right", "left", "top", "bottom"].indexOf(l.side) >= 0
              ? l.side : (clamp01(l.x, 0.5) < 0.5 ? "left" : "right")
          };
        }).filter(function (l) { return l.text; })
      };
    });
    if (!steps.length)
      steps = [{ title: clean(item && item.heading), caption: "", scene: "", labels: [] }];
    /* data-story steps are the data points themselves, so each click
       lights exactly one more bar / point / slice */
    if (type === "data-story" && item && asArray(item.chartData).length) {
      steps = asArray(item.chartData).slice(0, 8).map(function (d) {
        return { title: clean(d.label || "-"), caption: String(d.value),
                 scene: "", labels: [] };
      });
    }
    /* A one-step layered build is just a picture: promote it so the
       audience actually watches something assemble. */
    if ((type === "layered-build" || type === "exploded-view" ||
         type === "process-flow") && steps.length < 2) {
      var synth = synthesizePlan(item || {}, index || 0);
      if (synth.steps.length >= 2) { steps = synth.steps; type = synth.type; }
      else type = "annotated-diagram";
    }
    return { type: type, baseScene: baseScene, steps: steps,
      subject: { heading: clean(item && (item.heading || item.caption || item.big)),
                 imageQuery: String((item && item.imageQuery) || "").trim() } };
  };

  /* How many generated images a plan needs. Annotated and hero plans
     reuse one image while labels / zoom carry the story, which keeps
     a Codex deck build from taking all evening. */
  PS.visualPlanImageCount = function (plan) {
    if (!plan) return 1;
    if (plan.type === "data-story") return 0;
    if (plan.type === "hero-image" || plan.type === "annotated-diagram") return 1;
    return Math.max(1, Math.min(4, plan.steps.length));
  };
  PS.visualPlanStepCount = function (plan) {
    return plan && plan.steps ? Math.max(1, plan.steps.length) : 1;
  };

  /* ---------- layer prompts ---------- */
  /* The non-negotiables learned from real decks: ONE complete scene,
     never a grid of cropped panels; the whole subject inside the
     frame with empty margins; and no text of any size inside the
     image, because labels are added by the system as large Hebrew
     text anchored to the parts. A tiny English "Stage 1" baked into
     the illustration is a failure, not a label. */
  PS.ILLUSTRATION_RULES = [
    "ONE single continuous scene only. Never a grid, collage, comic strip, storyboard, contact sheet, split screen, before/after panels side by side, or multiple small pictures in one image.",
    "The entire subject is fully inside the frame with generous empty margins on all four sides (at least 12% of the frame). Nothing is cropped or cut off at any edge: no half engines, no clipped parts, no subject touching the border.",
    "Absolutely no text of any size anywhere in the image: no labels, no captions, no stage names, no letters, numbers, signs, logos or watermark, not even tiny annotations. Part labels are added separately by the system as large Hebrew text.",
    "The image must clearly show exactly what this slide explains, readable at a glance from across a room: one dominant subject, parts visually distinct, no clutter competing with it.",
    "Literal and recognisable: draw the real object or scene the slide is about, with correct real-world appearance. Never an abstract composition, never a metaphor made of shapes, and never an unrelated object: no circuit boards, gears, light bulbs or generic technology imagery unless the slide itself is about that exact thing."
  ];
  /* Tie the image to THIS slide's content in words the image model
     cannot drift away from: the heading, the concrete subject, and
     an explicit ban on stock-metaphor imagery. */
  PS.illustrationRelevanceLines = function (item) {
    item = item || {};
    var head = clean(item.heading || item.caption || item.big || "");
    var subject = String(item.imageQuery || "").trim();
    var lines = [];
    if (head) lines.push("This slide explains: \"" + head +
      "\". The illustration must depict that exact subject, literally.");
    if (subject) lines.push("The main recognisable subject in the frame is: " +
      subject + ". If a viewer cannot name it at a glance, the image failed.");
    lines.push("Do not substitute a generic metaphor (abstract shapes, glowing orbs, circuit patterns, gears, city skylines) for the real subject.");
    return lines;
  };
  /* Every layer shares the base composition verbatim. Cumulative
     types list everything already present, then name the one new
     component, so the model rebuilds the same scene with one addition
     instead of inventing a new picture each time. */
  PS.visualLayerPrompts = function (plan, data, th) {
    data = data || {};
    var brief = data.styleBrief || (th && th.styleBrief) || null;
    var style = String(data.visualStyle ||
      (brief && brief.illustrationStyle) || "").trim() ||
      "flat editorial illustration, clean shapes, soft consistent shadows";
    var count = PS.visualPlanImageCount(plan);
    var prompts = [];
    for (var i = 0; i < count; i++) {
      var step = plan.steps[Math.min(i, plan.steps.length - 1)] || {};
      var lines = [
        "Create one original illustration for a presentation slide.",
        "Base composition, identical in every layer of this sequence: " + plan.baseScene,
        "Style, consistent across the whole deck: " + style + "."
      ];
      if (brief && PS.styleBriefPromptLines)
        lines = lines.concat(PS.styleBriefPromptLines(brief, th));
      else
        lines.push("Palette: background tones that sit well with accent " + th.accent +
          " and secondary " + th.accent2 + ". Muted, tasteful, not neon, no purple-indigo gradient.");
      lines.push("Fixed camera: same viewpoint, same framing, same background, same subject position and scale in every layer. Only the named change differs.");
      if (plan.type === "layered-build") {
        var present = plan.steps.slice(0, i).map(function (s) { return s.title; })
          .filter(Boolean);
        lines.push("This is layer " + (i + 1) + " of " + count +
          " of a structure being assembled step by step.");
        if (present.length)
          lines.push("Already assembled and must stay exactly as before: " +
            present.join("; ") + ".");
        lines.push("Now add exactly one new component: " +
          (step.scene || step.title) + ". Nothing else changes.");
        if (i < count - 1)
          lines.push("Later components are NOT present yet. Leave clean empty space where they will attach.");
      } else if (plan.type === "exploded-view") {
        lines.push("Exploded technical view, stage " + (i + 1) + " of " + count +
          ": the parts separate further along one clear axis, evenly spaced, " +
          "still aligned so the assembly order is obvious. " + (step.scene || step.title));
      } else if (plan.type === "process-flow") {
        lines.push("Stage " + (i + 1) + " of " + count + " of one continuous process: " +
          (step.scene || step.title) +
          ". Same setting and subject as the other stages, only the action advances.");
      } else if (plan.type === "comparison") {
        lines.push(i === 0
          ? "First state of a before/after comparison: " + (step.scene || step.title)
          : "Second state of the same before/after comparison, identical framing: " +
            (step.scene || step.title));
      } else {
        lines.push("Scene: " + (step.scene || plan.baseScene));
        if (plan.type === "annotated-diagram")
          lines.push("Leave calm empty margins around the subject; labels will be added later as real text, so keep the parts visually distinct and uncluttered.");
      }
      lines = lines.concat(PS.ILLUSTRATION_RULES);
      if (plan.subject && PS.illustrationRelevanceLines)
        lines = lines.concat(PS.illustrationRelevanceLines(plan.subject));
      lines.push(
        "No abstract 3D glass shapes, no generic geometric blobs, no sparkles or magic effects.",
        "Correct anatomy and mechanics. Avoid close-ups of hands and fingers. Consistent light direction, shadows and reflections.",
        "Landscape composition, subject centered in the safe area with calm empty margins where labels will sit."
      );
      prompts.push(lines.join("\n"));
    }
    return prompts;
  };

  /* ---------- slide construction ---------- */
  var M = 96, R = 1184;
  function add(slide, type, props) {
    var el = PS.newElement(type, props);
    el.z = slide.elements.length + 1;
    slide.elements.push(el);
    return el;
  }

  /* Visual-story composition: headline on the grid, a large visual
     stage, and a right rail where step captions arrive one by one.
     Labels sit on the stage with leader lines to their anchor point.
     Frame geometry is returned on the visual element itself, so the
  /* Label chip placement: chips live in the left/right margin band
     of the image canvas, never over the subject. The anchor dot
     sits on the part itself and a clean solid leader line connects
     chip edge to dot. Positions are fractions of the image canvas,
     so chip, line and dot share the image coordinate system and
     move with it under the reveal transform. */
  function labelPosition(label, chipW, chipH, frame, placed) {
    var side = label.side === "left" || label.side === "right" ? label.side
      : (label.x < 0.5 ? "left" : "right");
    var halfW = (chipW / 2) / frame.w, halfH = (chipH / 2) / frame.h;
    var inset = 14 / frame.w;
    var x = side === "left" ? halfW + inset : 1 - halfW - inset;
    var y = Math.max(halfH + 0.02, Math.min(1 - halfH - 0.02, label.y));
    /* de-overlap chips on the same side by walking down, then up */
    placed = placed || [];
    for (var guard = 0; guard < 24; guard++) {
      var hit = placed.some(function (p) {
        return p.side === side &&
          Math.abs(p.y - y) * frame.h < (p.h + chipH) / 2 + 10;
      });
      if (!hit) break;
      y += (chipH + 12) / frame.h;
      if (y > 1 - halfH - 0.02) y = halfH + 0.02 + guard * 0.01;
    }
    return { x: x, y: y, side: side };
  }
  PS.visualLabelPosition = labelPosition;

  /* The displayed image rect inside its frame (contain, never
     cropped). Labels and leaders are positioned inside this rect,
     so an anchor at (0.5, 0.55) is on the same part of the subject
     whatever aspect ratio the generator returned. */
  PS.visualCanvasRect = function (frameW, frameH, imgW, imgH) {
    if (!imgW || !imgH) return { x: 0, y: 0, w: frameW, h: frameH };
    var scale = Math.min(frameW / imgW, frameH / imgH);
    var w = Math.round(imgW * scale), h = Math.round(imgH * scale);
    return { x: Math.round((frameW - w) / 2), y: Math.round((frameH - h) / 2),
             w: w, h: h };
  };
  /* Reveal transform, applied to the whole image canvas (picture,
     label chips, leader lines and anchor dots together), so a label
     can never detach from its part while the image moves. The push
     is small and the prompt guarantees empty margins, so the
     subject itself is never cropped by it. */
  PS.visualStepScale = function (plan, step) {
    if (!plan || plan.type === "data-story") return 1;
    if (plan.type === "hero-image") return 1.035;
    var s = Math.max(0, Math.min(4, step || 0));
    return 1 + s * 0.011;
  };

  /* Visual-story composition: headline on the grid, a large visual
     stage, and a right rail where step captions arrive one by one.
     Step text is de-duplicated against the headline, measured, and
     fitted into the rail; labels are large Hebrew chips in the
     image margins, anchored to their parts. */
  PS.buildVisualSlide = function (th, item, plan) {
    var slide = PS.newSlide("visual-" + plan.type);
    slide.visualPlan = plan;
    var head = clean(item.heading || item.caption || item.big || "נקודות מרכזיות");
    var ink = th.ink;
    var muted = PS.contrastMuted(th.bgBase || "#12161f", th.muted);
    var accentInk = PS.contrastInk(th.bgBase || "#12161f", [th.accent], 3);
    var art = th.art || {};

    /* De-duplicate step text against the headline and each other:
       a step that restates the title becomes its caption's first
       clause, or a plain step name, never an echo. */
    plan.steps.forEach(function (step, i) {
      if (PS.isHeadingRepeat && PS.isHeadingRepeat(head, step.title)) {
        var fromCaption = clean(step.caption).split(/[,:;]/)[0].trim();
        step.title = (fromCaption && !PS.isHeadingRepeat(head, fromCaption))
          ? fromCaption.slice(0, 42) : "שלב " + (i + 1);
      }
      if (step.caption && PS.isHeadingRepeat &&
          (PS.isHeadingRepeat(head, step.caption) || step.caption === step.title))
        step.caption = "";
      step.labels = (step.labels || []).filter(function (label) {
        return label.text && !(PS.isHeadingRepeat &&
          PS.isHeadingRepeat(head, label.text));
      });
    });

    /* chrome */
    add(slide, "shape", { shape: "rect", x: M, y: 64, w: R - M, h: 2,
      fill: th.hairline, anim: { type: "fade", delay: 0, duration: 800 } });
    add(slide, "shape", { shape: "rect", x: R - (art.ruleW || 84), y: 62,
      w: art.ruleW || 84, h: 6, fill: th.accent, radius: 3,
      anim: { type: "slide", delay: 60, duration: 650 } });
    add(slide, "shape", { shape: "rect", x: M, y: 648, w: R - M, h: 1,
      fill: th.hairline, anim: { type: "fade", delay: 0, duration: 800 } });
    var kickerText = PS.VISUAL_PLAN_LABELS[plan.type] || "";
    add(slide, "text", { text: kickerText,
      role: "kicker", x: R - 520, y: 82, w: 520, h: 30,
      fontSize: PS.fitFontSize ? PS.fitFontSize(kickerText,
        { base: 19, min: 15, width: 520, maxLines: 1, weight: 800 }) : 19,
      fontWeight: 800, color: accentInk, align: "right",
      fontFamily: th.bodyFont, lineHeight: 1.3,
      anim: { type: "fade", delay: 90, duration: 650 } });
    var headBase = Math.round(62 * (art.headScale || 1));
    var headSize = PS.fitFontSize ? PS.fitFontSize(head,
      { base: headBase, min: 36, width: 1088, maxLines: 2,
        maxHeight: 104, lineHeight: 1.14, weight: art.headWeight || 900 })
      : headBase;
    var headH = PS.textBlockHeight ? PS.textBlockHeight(head, headSize, 1088, 1.14, 900) : 72;
    add(slide, "text", { text: head, role: "heading", x: R - 1088, y: 114,
      w: 1088, h: Math.max(48, headH + 6), fontSize: headSize,
      fontWeight: art.headWeight || 900, color: ink,
      align: "right", fontFamily: th.displayFont, lineHeight: 1.14,
      anim: { type: "rise", delay: 140, duration: 780 } });

    /* stage + rail geometry */
    var frame = { x: M, y: 232, w: 700, h: 372 };
    var railX = 836, railW = R - railX;
    if (plan.type === "hero-image") frame = { x: M, y: 228, w: 1088, h: 396 };
    add(slide, "shape", { shape: "rect", x: frame.x - 14, y: frame.y - 14,
      w: frame.w + 28, h: frame.h + 28, fill: th.card,
      radius: (art.radius || 10) + 4,
      role: "visualBacking", anim: { type: "fade", delay: 120, duration: 800 } });

    var visual = add(slide, "visual", {
      role: "visualStory", x: frame.x, y: frame.y, w: frame.w, h: frame.h,
      radius: art.radius || 10, shadow: true, plan: plan, layers: [],
      bg: th.panel,
      labelFill: PS.labelChipColors(th).fill,
      labelInk: PS.labelChipColors(th).ink,
      labelAccent: accentInk,
      chartType: (item && item.chartType) || "bar",
      chartData: asArray(item && item.chartData).map(function (d) {
        return { label: clean(d.label || "-"), value: +d.value };
      }).filter(function (d) { return isFinite(d.value); }).slice(0, 8),
      color: ink, accent: th.accent,
      anim: { type: "fade", delay: 200, duration: 900 }
    });

    /* step captions in the rail, revealed with their step. Each
       step is measured: title and caption sizes shrink together
       until the whole rail fits between the stage top and footer,
       so captions can never collide with the next step. */
    if (plan.type !== "hero-image") {
      var railTop = frame.y, railBottom = 632;
      var titleSize = 23, captionSize = 19, blocks = [];
      function measureRail() {
        blocks = plan.steps.map(function (step) {
          var titleH = PS.textBlockHeight(step.title, titleSize, railW - 76, 1.25, 800);
          var captionH = step.caption
            ? PS.textBlockHeight(step.caption, captionSize, railW, 1.32) : 0;
          return { titleH: titleH, captionH: captionH,
                   total: titleH + (captionH ? captionH + 6 : 0) };
        });
        var gap = 18;
        return blocks.reduce(function (a, b) { return a + b.total; }, 0) +
          gap * Math.max(0, blocks.length - 1);
      }
      while ((titleSize > 18 || captionSize > 15) &&
             measureRail() > railBottom - railTop) {
        if (titleSize > 18) titleSize -= 1;
        if (captionSize > 15) captionSize -= 1;
      }
      var usedH = measureRail();
      var gapH = blocks.length > 1
        ? Math.max(14, Math.min(30,
            Math.floor((railBottom - railTop - usedH) / (blocks.length - 1)) + 18))
        : 0;
      var railY = railTop + Math.max(0,
        Math.floor((railBottom - railTop - usedH -
          gapH * Math.max(0, blocks.length - 1) + 18 * Math.max(0, blocks.length - 1)) / 2));
      plan.steps.forEach(function (step, i) {
        var y = railY;
        add(slide, "text", {
          text: String(i + 1).padStart(2, "0"), role: "stepNumber",
          x: R - 64, y: y, w: 64, h: 40, fontSize: 30, fontWeight: 900,
          color: accentInk, align: "right", fontFamily: th.displayFont,
          lineHeight: 1, revealStep: i,
          anim: { type: "fade", delay: 0, duration: 500 }
        });
        add(slide, "text", {
          text: step.title, role: "stepTitle",
          x: railX, y: y + 2, w: railW - 76, h: blocks[i].titleH + 4,
          fontSize: titleSize, fontWeight: 800, color: ink, align: "right",
          fontFamily: th.bodyFont, lineHeight: 1.25, revealStep: i,
          anim: { type: "rise", delay: 0, duration: 550 }
        });
        if (step.caption)
          add(slide, "text", {
            text: step.caption, role: "stepCaption",
            x: railX, y: y + blocks[i].titleH + 8, w: railW,
            h: blocks[i].captionH + 4,
            fontSize: captionSize, fontWeight: 500, color: muted, align: "right",
            fontFamily: th.bodyFont, lineHeight: 1.32, revealStep: i,
            anim: { type: "fade", delay: 0, duration: 550 }
          });
        railY += blocks[i].total + gapH;
      });
      /* progress ticks under the stage */
      plan.steps.forEach(function (step, i) {
        add(slide, "shape", {
          shape: "rect", role: "stepTick",
          x: frame.x + frame.w - (i + 1) * 54, y: frame.y + frame.h + 20,
          w: 42, h: 5, radius: 2, fill: th.accent, revealStep: i,
          anim: { type: "fade", delay: 0, duration: 450 }
        });
      });
    }

    /* Labels: large Hebrew chips in the image margin band. The
       element stays in slide.elements as editable data, but render
       draws it inside the image canvas (see render.js), anchored
       by visualRelX/Y + anchorX/Y fractions of the image itself. */
    var placedLabels = [];
    plan.steps.forEach(function (step, i) {
      step.labels.forEach(function (label, labelIndex) {
        var fontSize = 24;
        var w = Math.max(132, Math.min(268, label.text.length * 15 + 44));
        if (PS.fitFontSize)
          fontSize = PS.fitFontSize(label.text, { base: 24, min: 17,
            width: w - 34, maxLines: 2, maxHeight: 62, lineHeight: 1.2, weight: 800 });
        var lines = PS.estTextLines ? PS.estTextLines(label.text, fontSize, w - 34, 800) : 1;
        var h = lines > 1 ? 62 : 46;
        var rel = labelPosition(label, w, h, frame, placedLabels);
        placedLabels.push({ side: rel.side, y: rel.y, h: h });
        var el = add(slide, "text", {
          text: label.text, role: "visualLabel",
          x: Math.round(frame.x + rel.x * frame.w - w / 2),
          y: Math.round(frame.y + rel.y * frame.h - h / 2),
          w: w, h: h, fontSize: fontSize, fontWeight: 800,
          color: visual.labelInk, fill: visual.labelFill, align: "center",
          fontFamily: th.bodyFont, lineHeight: 1.2, revealStep: i,
          anchorX: label.x, anchorY: label.y,
          visualRelX: rel.x, visualRelY: rel.y,
          labelStep: i, labelIndex: labelIndex,
          radius: Math.min(12, (art.radius || 10) + 2),
          anim: { type: "zoom", delay: 0, duration: 500 }
        });
        el.labelSide = rel.side;
      });
    });
    slide.visualElementId = visual.id;
    return slide;
  };

  /* Keep the plan's label copy in sync with the editable chip
     element, so reordering steps or exporting never resurrects
     stale label text or anchor points. */
  PS.syncVisualLabel = function (slide, el) {
    var visual = PS.slideVisualElement(slide);
    if (!visual || !visual.plan || !el) return false;
    var step = visual.plan.steps[el.labelStep];
    var label = step && step.labels && step.labels[el.labelIndex];
    if (!label) return false;
    label.text = el.text;
    label.x = el.anchorX;
    label.y = el.anchorY;
    label.side = el.labelSide || label.side;
    return true;
  };

  PS.slideVisualElement = function (slide) {
    if (!slide) return null;
    for (var i = 0; i < slide.elements.length; i++)
      if (slide.elements[i].type === "visual") return slide.elements[i];
    return null;
  };
  PS.slideStepCount = function (slide) {
    var visual = PS.slideVisualElement(slide);
    if (visual && visual.plan) return PS.visualPlanStepCount(visual.plan);
    var max = 0;
    (slide ? slide.elements : []).forEach(function (el) {
      if (typeof el.revealStep === "number") max = Math.max(max, el.revealStep + 1);
    });
    return Math.max(1, max);
  };

  /* Fill generated layer images into the visual element. Missing
     layers reuse the previous image, so the reveal still plays as a
     masked push-in instead of breaking. */
  PS.applyVisualLayers = function (slide, srcs, credit) {
    var visual = PS.slideVisualElement(slide);
    if (!visual) return false;
    var layers = [], last = "";
    (srcs || []).forEach(function (src) {
      if (src) last = src;
      layers.push(last);
    });
    visual.layers = layers.filter(Boolean);
    if (credit) visual.credit = credit;
    return visual.layers.length > 0;
  };

  /* Reorder steps in the editor: swap plan steps and the revealStep
     of every element tied to them, plus layer images when the plan
     generates one image per step. */
  PS.moveVisualStep = function (slide, from, to) {
    var visual = PS.slideVisualElement(slide);
    if (!visual || !visual.plan) return false;
    var steps = visual.plan.steps;
    if (from < 0 || to < 0 || from >= steps.length || to >= steps.length || from === to)
      return false;
    var tmp = steps[from]; steps[from] = steps[to]; steps[to] = tmp;
    if (visual.layers && visual.layers.length === steps.length) {
      var lt = visual.layers[from];
      visual.layers[from] = visual.layers[to];
      visual.layers[to] = lt;
    }
    slide.elements.forEach(function (el) {
      if (el.revealStep === from) el.revealStep = to;
      else if (el.revealStep === to) el.revealStep = from;
      if (el.role === "visualLabel") el.labelStep = el.revealStep;
    });
    return true;
  };
})();
