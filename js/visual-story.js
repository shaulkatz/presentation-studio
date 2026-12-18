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
    return { type: type, baseScene: baseScene, steps: steps };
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
  /* Every layer shares the base composition verbatim. Cumulative
     types list everything already present, then name the one new
     component, so the model rebuilds the same scene with one addition
     instead of inventing a new picture each time. */
  PS.visualLayerPrompts = function (plan, data, th) {
    var style = String((data && data.visualStyle) || "").trim() ||
      "flat editorial illustration, clean shapes, soft consistent shadows";
    var count = PS.visualPlanImageCount(plan);
    var prompts = [];
    for (var i = 0; i < count; i++) {
      var step = plan.steps[Math.min(i, plan.steps.length - 1)] || {};
      var lines = [
        "Create one original illustration for a presentation slide.",
        "Base composition, identical in every layer of this sequence: " + plan.baseScene,
        "Style, consistent across the whole deck: " + style + ".",
        "Palette: background tones that sit well with accent " + th.accent +
          " and secondary " + th.accent2 + ". Muted, tasteful, not neon, no purple-indigo gradient.",
        "Fixed camera: same viewpoint, same framing, same background, same subject position and scale in every layer. Only the named change differs."
      ];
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
      lines.push(
        "One clear subject, directly relevant to the scene. No abstract 3D glass shapes, no generic geometric blobs, no sparkles or magic effects.",
        "Absolutely no text, letters, numbers, signs, logos or watermark anywhere in the image. Labels are added separately.",
        "Correct anatomy and mechanics. Avoid close-ups of hands and fingers. Consistent light direction, shadows and reflections.",
        "Landscape composition with breathing room around the subject."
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
     editor can move/resize the whole story as one object. */
  PS.buildVisualSlide = function (th, item, plan) {
    var slide = PS.newSlide("visual-" + plan.type);
    slide.visualPlan = plan;
    var head = clean(item.heading || item.caption || item.big || "נקודות מרכזיות");
    var ink = th.ink;
    var muted = PS.contrastMuted(th.bgBase || "#12161f", th.muted);
    var accentInk = PS.contrastInk(th.bgBase || "#12161f", [th.accent], 3);

    /* chrome */
    add(slide, "shape", { shape: "rect", x: M, y: 64, w: R - M, h: 2,
      fill: th.hairline, anim: { type: "fade", delay: 0, duration: 800 } });
    add(slide, "shape", { shape: "rect", x: R - 84, y: 62, w: 84, h: 6,
      fill: th.accent, radius: 3, anim: { type: "slide", delay: 60, duration: 650 } });
    add(slide, "shape", { shape: "rect", x: M, y: 648, w: R - M, h: 1,
      fill: th.hairline, anim: { type: "fade", delay: 0, duration: 800 } });
    add(slide, "text", { text: PS.VISUAL_PLAN_LABELS[plan.type] || "",
      role: "kicker", x: R - 520, y: 86, w: 520, h: 30, fontSize: 19,
      fontWeight: 800, color: accentInk, align: "right",
      fontFamily: th.bodyFont, lineHeight: 1.3,
      anim: { type: "fade", delay: 90, duration: 650 } });
    var headSize = head.length > 42 ? 46 : head.length > 28 ? 54 : 62;
    add(slide, "text", { text: head, role: "heading", x: R - 1088, y: 118,
      w: 1088, h: 96, fontSize: headSize, fontWeight: 900, color: ink,
      align: "right", fontFamily: th.displayFont, lineHeight: 1.14,
      anim: { type: "rise", delay: 140, duration: 780 } });

    /* stage + rail geometry */
    var frame = { x: M, y: 232, w: 700, h: 372 };
    var railX = 836, railW = R - railX;
    if (plan.type === "hero-image") {
      frame = { x: M, y: 224, w: 1088, h: 400 };
    }
    if (plan.type === "data-story") {
      frame = { x: M, y: 232, w: 700, h: 372 };
    }
    /* stage backing panel, contrast-safe by construction */
    add(slide, "shape", { shape: "rect", x: frame.x - 14, y: frame.y - 14,
      w: frame.w + 28, h: frame.h + 28, fill: th.card, radius: 14,
      role: "visualBacking", anim: { type: "fade", delay: 120, duration: 800 } });

    var visual = add(slide, "visual", {
      role: "visualStory", x: frame.x, y: frame.y, w: frame.w, h: frame.h,
      radius: 10, shadow: true, plan: plan, layers: [],
      chartType: (item && item.chartType) || "bar",
      chartData: asArray(item && item.chartData).map(function (d) {
        return { label: clean(d.label || "-"), value: +d.value };
      }).filter(function (d) { return isFinite(d.value); }).slice(0, 8),
      color: ink, accent: th.accent,
      anim: { type: "fade", delay: 200, duration: 900 }
    });

    /* step captions in the rail, revealed with their step */
    if (plan.type !== "hero-image") {
      plan.steps.forEach(function (step, i) {
        var y = frame.y + i * 98;
        if (y > 600) return;
        add(slide, "text", {
          text: String(i + 1).padStart(2, "0"), role: "stepNumber",
          x: R - 64, y: y, w: 64, h: 40, fontSize: 30, fontWeight: 900,
          color: accentInk, align: "right", fontFamily: th.displayFont,
          lineHeight: 1, revealStep: i,
          anim: { type: "fade", delay: 0, duration: 500 }
        });
        add(slide, "text", {
          text: step.title, role: "stepTitle",
          x: railX, y: y + 2, w: railW - 76, h: 62,
          fontSize: 23, fontWeight: 800, color: ink, align: "right",
          fontFamily: th.bodyFont, lineHeight: 1.25, revealStep: i,
          anim: { type: "rise", delay: 0, duration: 550 }
        });
        if (step.caption && step.caption !== step.title)
          add(slide, "text", {
            text: step.caption, role: "stepCaption",
            x: railX, y: y + 58, w: railW, h: 38,
            fontSize: 19, fontWeight: 500, color: muted, align: "right",
            fontFamily: th.bodyFont, lineHeight: 1.3, revealStep: i,
            anim: { type: "fade", delay: 0, duration: 550 }
          });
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

    /* labels: real editable text elements, positioned relative to
       the frame so moving the frame carries them along */
    var placedLabels = [];
    plan.steps.forEach(function (step, i) {
      step.labels.forEach(function (label) {
        var w = Math.max(120, Math.min(240, label.text.length * 13 + 36));
        var rel = labelPosition(label, w, frame);
        /* nudge chips apart so labels never cover each other */
        for (var guard = 0; guard < 8; guard++) {
          var cx = frame.x + rel.x * frame.w, cy = frame.y + rel.y * frame.h;
          var hit = placedLabels.some(function (p) {
            return Math.abs(p.x - cx) < (p.w + w) / 2 + 10 &&
                   Math.abs(p.y - cy) < 46;
          });
          if (!hit) break;
          rel.y += 50 / frame.h;
          if (rel.y > 0.94) rel.y = 0.08 + guard * 0.02;
        }
        placedLabels.push({ x: frame.x + rel.x * frame.w,
          y: frame.y + rel.y * frame.h, w: w });
        var el = add(slide, "text", {
          text: label.text, role: "visualLabel",
          x: frame.x + rel.x * frame.w, y: frame.y + rel.y * frame.h,
          w: w, h: 40, fontSize: 21, fontWeight: 800,
          color: PS.contrastInk(th.panel, [th.panelInk], 4.5),
          fill: th.panel, align: "center", fontFamily: th.bodyFont,
          lineHeight: 1.2, revealStep: i,
          anchorX: label.x, anchorY: label.y,
          visualRelX: rel.x, visualRelY: rel.y,
          anim: { type: "zoom", delay: 0, duration: 500 }
        });
        el.labelSide = label.side;
      });
    });
    slide.visualElementId = visual.id;
    return slide;
  };

  /* Where the label chip sits, as a fraction of the frame: offset
     from its anchor toward the requested side, kept inside. */
  function labelPosition(label, chipW, frame) {
    var dx = label.side === "left" ? -0.20 : label.side === "right" ? 0.20 : 0;
    var dy = label.side === "top" ? -0.16 : label.side === "bottom" ? 0.16 : -0.05;
    var halfW = (chipW / 2) / frame.w, halfH = 20 / frame.h;
    return {
      x: Math.max(halfW + 0.01, Math.min(1 - halfW - 0.01, label.x + dx)),
      y: Math.max(halfH + 0.01, Math.min(1 - halfH - 0.01, label.y + dy))
    };
  }
  PS.visualLabelPosition = labelPosition;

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
    });
    return true;
  };
})();
