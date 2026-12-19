/* Self-review stage, run after every smart build by default.
 *
 * Two passes:
 * 1. Deterministic design/layout audit, no model involved: text
 *    overflow and overlap (generator.js audit), heading/body
 *    duplication, label anchoring (chip in the image margin band,
 *    anchor on the part, large Hebrew type), contrast of headings
 *    and label chips, and illustration configuration (single scene,
 *    contain fit, no baked-in text rules in every prompt). What can
 *    be fixed mechanically is fixed here.
 * 2. Content review by the same model that built the outline:
 *    accuracy, heading duplication, clarity and sequence. It returns
 *    bounded text replacements only, which are validated and applied
 *    in place so generated illustration layers survive.
 *
 * The review never fails the build: a model error leaves the deck
 * as built, with the deterministic fixes already applied, and the
 * summary says so plainly. */
(function () {
  function clean(v) {
    return PS.cleanAiText ? PS.cleanAiText(v) : String(v == null ? "" : v).trim();
  }

  /* ---------- deterministic design audit ---------- */
  /* Recolour a deck built with palette A onto palette B by exact
     colour mapping, so a style fix after the build actually shows. */
  function recolorDeck(deck, oldTh, newTh) {
    var map = {};
    [["bgBase"], ["ink"], ["accent"], ["accent2"], ["panel"],
     ["panelInk"], ["kicker"]].forEach(function (pair) {
      var k = pair[0];
      if (oldTh[k] && newTh[k] && oldTh[k] !== newTh[k]) map[oldTh[k]] = newTh[k];
    });
    deck.slides.forEach(function (slide) {
      slide.elements.forEach(function (el) {
        ["color", "fill", "bg", "labelFill", "labelInk"].forEach(function (k) {
          if (el[k] && map[el[k]]) el[k] = map[el[k]];
        });
        /* label chips are self-contained pairings; the contrast
           pass below re-checks them against the new theme */
        if (el.type === "visual" && PS.labelChipColors) {
          var c2 = PS.labelChipColors(newTh);
          el.labelFill = c2.fill; el.labelInk = c2.ink;
        }
      });
    });
  }

  function auditDesign(deck, items) {
    var issues = [], fixes = [];
    var th = PS.THEMES[deck.theme] || PS.THEMES.cinematic;
    /* style that did not change: free-hand mode must produce a
       palette visibly distinct from every fixed theme. A clone is
       re-registered through the distinctness enforcement and the
       deck is recoloured onto it. */
    if (deck.styleMode === "free" && PS.freeStyleDistinctness) {
      var palette = { background: th.bgBase, accent: th.accent };
      var check = PS.freeStyleDistinctness(palette);
      if (!th.freeStyle || !check.distinct) {
        issues.push({ slide: 1, kind: "style-unchanged",
          detail: "הסגנון החופשי זהה לערכה קבועה" +
            (check.nearest ? " (" + check.nearest + ")" : "") });
        if (PS.registerFreeTheme) {
          var reg = PS.registerFreeTheme(deck.styleBrief || null,
            { title: deck.title });
          recolorDeck(deck, th, reg.theme);
          deck.theme = reg.key;
          deck.styleBrief = reg.brief;
          th = reg.theme;
          fixes.push("הסגנון החופשי הובחן מהערכות הקבועות: " + reg.brief.name);
        }
      }
    }
    /* bold free-hand audit: adjacent slides must not repeat one
       composition, the illustration must dominate its slide, and
       headline type must have presence. The builder enforces all
       three; this catches regressions and hand-edited decks. */
    if (deck.styleMode === "free") {
      var prevComp = "";
      deck.slides.forEach(function (slide, slideIndex) {
        var comp = slide.composition || "";
        if (comp && comp === prevComp && comp !== "hero")
          issues.push({ slide: slideIndex + 1, kind: "composition-repeat",
            detail: "אותה קומפוזיציה כמו השקף הקודם (" + comp + ")" });
        if (comp) prevComp = comp;
        var vis = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
        if (vis && vis.plan && vis.plan.type !== "data-story" &&
            vis.w * vis.h < 1280 * 720 * 0.27)
          issues.push({ slide: slideIndex + 1, kind: "illustration-too-small",
            detail: "האיור קטן מדי ביחס לשקף" });
        slide.elements.forEach(function (el) {
          if (el.role === "heading" && (el.fontSize || 0) < 50)
            issues.push({ slide: slideIndex + 1, kind: "headline-too-small",
              detail: "כותרת בלי נוכחות (" + el.fontSize + "px)" });
        });
      });
    }
    deck.slides.forEach(function (slide, slideIndex) {
      var visual = PS.slideVisualElement ? PS.slideVisualElement(slide) : null;
      var heading = null;
      slide.elements.forEach(function (el) {
        if (el.role === "heading" || el.role === "coverTitle") heading = el;
      });
      slide.elements.forEach(function (el) {
        if (el.type !== "text" || !el.text) return;
        /* heading/body duplication */
        if (heading && el !== heading &&
            ["rowText", "listText", "lead", "stepTitle", "stepCaption", "caption"]
              .indexOf(el.role) >= 0 &&
            PS.isHeadingRepeat && PS.isHeadingRepeat(heading.text, el.text)) {
          issues.push({ slide: slideIndex + 1, kind: "heading-repeat",
            detail: el.role + " חוזר על הכותרת" });
          if (el.role === "stepCaption" || el.role === "caption") {
            el.text = "";
            fixes.push("נמחק כיתוב שחזר על כותרת שקף " + (slideIndex + 1));
          } else if (el.role === "stepTitle") {
            el.text = "שלב " + ((el.revealStep || 0) + 1);
            fixes.push("כותרת שלב שחזרה על הכותרת הוחלפה בשקף " + (slideIndex + 1));
          }
        }
        /* contrast: headings and body on the deck background,
           label chips on their own fill */
        if (PS.contrastRatio && el.color) {
          var bg = el.role === "visualLabel" ? (el.fill || th.panel) : th.bgBase;
          /* labels over busy images need far more than body text */
          var min = el.role === "visualLabel" ? 7
            : (el.fontSize || 24) >= 30 ? 3 : 4.5;
          if (bg && PS.contrastRatio(el.color, bg) < min &&
              el.role !== "ghost" && el.role !== "credit") {
            issues.push({ slide: slideIndex + 1, kind: "contrast",
              detail: (el.role || "text") + " בניגודיות נמוכה" });
            if (el.role === "visualLabel" && PS.labelChipColors) {
              var chipColors = PS.labelChipColors(th);
              el.fill = chipColors.fill; el.color = chipColors.ink;
            } else {
              el.color = PS.contrastInk(bg, [el.color], min);
            }
            fixes.push("תוקנה ניגודיות טקסט בשקף " + (slideIndex + 1));
          }
        }
        /* label anchoring: chip in a margin band, anchor on the
           part, type large enough to read */
        if (el.role === "visualLabel" && visual) {
          var chipHalfW = (el.w / 2) / visual.w;
          var inMargin = el.visualRelX <= chipHalfW + 0.06 ||
            el.visualRelX >= 1 - chipHalfW - 0.06;
          if (!inMargin) {
            issues.push({ slide: slideIndex + 1, kind: "label-over-image",
              detail: "תווית \"" + el.text + "\" יושבת על האיור" });
            var side = el.anchorX < 0.5 ? "left" : "right";
            el.labelSide = side;
            el.visualRelX = side === "left" ? chipHalfW + 14 / visual.w
              : 1 - chipHalfW - 14 / visual.w;
            el.visualRelY = Math.max(0.08, Math.min(0.92, el.anchorY));
            el.x = Math.round(visual.x + el.visualRelX * visual.w - el.w / 2);
            el.y = Math.round(visual.y + el.visualRelY * visual.h - el.h / 2);
            if (PS.syncVisualLabel) PS.syncVisualLabel(slide, el);
            fixes.push("תווית \"" + el.text + "\" הועברה לשולי התמונה");
          }
          if ((el.fontSize || 0) < 17) {
            issues.push({ slide: slideIndex + 1, kind: "label-too-small",
              detail: "תווית \"" + el.text + "\" קטנה מדי" });
            el.fontSize = 20;
            el.w = Math.max(el.w, Math.min(268, el.text.length * 14 + 44));
            fixes.push("הוגדלה תווית \"" + el.text + "\"");
          }
          if (el.anchorX < 0.02 || el.anchorX > 0.98 ||
              el.anchorY < 0.02 || el.anchorY > 0.98) {
            el.anchorX = Math.max(0.02, Math.min(0.98, el.anchorX));
            el.anchorY = Math.max(0.02, Math.min(0.98, el.anchorY));
            if (PS.syncVisualLabel) PS.syncVisualLabel(slide, el);
            fixes.push("נקודת הצבעה של \"" + el.text + "\" הוחזרה לתוך התמונה");
          }
        }
      });
      /* illustration configuration: layers exist, fit is contain
         by construction in render/export, plan is a single scene */
      if (visual && visual.plan && visual.plan.type !== "data-story" &&
          !(visual.layers && visual.layers.length)) {
        issues.push({ slide: slideIndex + 1, kind: "missing-illustration",
          detail: "שקף בלי שכבת איור" });
      }
      /* unrelated fallback photo: title shares nothing with the
         query it was fetched for -> remove it, honest icon instead */
      if (visual && visual.imageSource === "wikimedia" &&
          visual.layers && visual.layers.length &&
          PS.freeImageRelevant &&
          !PS.freeImageRelevant(visual.imageQueryUsed || "", visual.imageTitle || "")) {
        issues.push({ slide: slideIndex + 1, kind: "unrelated-illustration",
          detail: "תמונת גיבוי לא קשורה לתוכן השקף" });
        visual.layers = [];
        visual.credit = "";
        var itemForIcon = items && items[slideIndex - 1];
        visual.icon = (itemForIcon && itemForIcon.icon) || visual.icon || "star";
        fixes.push("הוסרה תמונה לא קשורה משקף " + (slideIndex + 1));
      }
      /* abstract scene plan: shapes instead of the real subject */
      if (visual && visual.plan &&
          /abstract|geometric shapes|glowing orb|gradient blob|metaphor/i
            .test(String(visual.plan.baseScene || ""))) {
        issues.push({ slide: slideIndex + 1, kind: "abstract-illustration",
          detail: "תכנון האיור מופשט ולא מראה את הנושא עצמו" });
      }
    });
    /* layout audit, then repair, then re-audit for the report */
    var before = [];
    deck.slides.forEach(function (slide, i) {
      (PS.auditSlideLayout ? PS.auditSlideLayout(slide) : []).forEach(function (issue) {
        before.push({ slide: i + 1, kind: issue.kind, detail: issue.text });
      });
    });
    if (before.length && PS.repairDeckLayout) {
      PS.repairDeckLayout(deck);
      var after = 0;
      deck.slides.forEach(function (slide) {
        after += (PS.auditSlideLayout ? PS.auditSlideLayout(slide) : []).length;
      });
      issues = issues.concat(before);
      if (after < before.length)
        fixes.push("תוקנו " + (before.length - after) +
          " ליקויי פריסה (גלישת טקסט, חפיפות או יציאה מהשקף)");
      if (after > 0)
        fixes.push("נשארו " + after + " ליקויי פריסה לבדיקה ידנית בעורך");
    }
    return { issues: issues, fixes: fixes };
  }
  PS.auditDeckDesign = auditDesign;

  /* ---------- content review prompt ---------- */
  PS.buildReviewPrompt = function (deck, items) {
    var lines = [
      "אתה עורך ביקורת עצמית למצגת שנבנתה זה עתה. עבור על התוכן ומצא ליקויים אמיתיים בלבד:",
      "דיוק עובדתי (טעות ברורה, לא ניסוח אחר), כפילות בין כותרת לגוף או בין שקפים, בהירות (משפט לא מובן, מונח לא מוסבר), רצף (שקף במקום לא נכון, קפיצה לוגית), ורלוונטיות איור: סצנה מופשטת או לא קשורה לתוכן השקף היא ליקוי (kind: visual).",
      "אל תמציא ליקויים כדי למלא מכסה. אם שקף תקין, אל תיגע בו. תיקון הוא החלפת טקסט בלבד, באותה שפה ובאורך דומה או קצר יותר, בלי מקף ארוך ובלי אימוג'י.",
      "כותרת שקף: " + JSON.stringify(deck.title),
      "השקפים (אינדקס מתחיל ב־0 לשקפי התוכן):"
    ];
    (items || []).slice(0, 38).forEach(function (item, i) {
      var parts = ["[" + i + "] " + clean(item.heading || item.caption || item.big || "")];
      var bullets = (item.bullets || []).map(clean).filter(Boolean);
      if (bullets.length) parts.push("נקודות: " + bullets.join(" | "));
      var plan = item._visualPlan || item.visualPlan;
      if (plan && plan.baseScene) parts.push("סצנת איור: " + plan.baseScene);
      if (plan && plan.steps) parts.push("שלבים: " + plan.steps.map(function (s) {
        return clean(s.title) + (s.caption ? " (" + clean(s.caption) + ")" : "");
      }).join(" | "));
      lines.push(parts.join("\n"));
    });
    lines.push(
      "החזר אך ורק JSON תקין במבנה הזה, בלי טקסט נוסף:",
      '{"issues":[{"slide":0,"kind":"accuracy|duplication|clarity|sequence","detail":"מה הליקוי, במשפט אחד"}],' +
      '"fixes":[{"slide":0,"heading":"כותרת מתוקנת או ריק","bullets":["נקודה מתוקנת"],"stepTitles":["כותרת שלב"],"stepCaptions":["כיתוב שלב"]}]}',
      "בכל fix החזר רק שדות שמשתנים. bullets/stepTitles/stepCaptions הם הרשימה המלאה המתוקנת לאותו שקף, באותו מספר פריטים כמו המקור."
    );
    return lines.join("\n");
  };

  /* Apply bounded text replacements in place. Lengths must match
     the originals, strings are cleaned and capped, and anything
     that would reintroduce a heading repeat is dropped. */
  function applyContentFixes(deck, items, review) {
    var applied = [];
    var fixes = (review && Array.isArray(review.fixes)) ? review.fixes : [];
    fixes.slice(0, 38).forEach(function (fix) {
      if (!fix || typeof fix !== "object") return;
      var i = parseInt(fix.slide, 10);
      var item = items && items[i];
      var slide = deck.slides[i + 1];
      if (!item || !slide) return;
      var headingEl = null;
      slide.elements.forEach(function (el) {
        if (el.role === "heading") headingEl = el;
      });
      if (fix.heading && clean(fix.heading) &&
          clean(fix.heading) !== clean(item.heading)) {
        item.heading = clean(fix.heading).slice(0, 110);
        if (headingEl) headingEl.text = item.heading;
        applied.push("תוקנה כותרת שקף " + (i + 2));
      }
      function replaceList(field, values, roles) {
        if (!Array.isArray(values) || !values.length) return;
        var original = (item[field] || []).map(clean).filter(Boolean);
        var next = values.map(clean).filter(Boolean).slice(0, 6);
        if (!original.length || next.length !== original.length) return;
        if (next.join("|") === original.join("|")) return;
        next = PS.dedupeAgainstHeading
          ? PS.dedupeAgainstHeading(clean(item.heading || ""), next) : next;
        if (next.length !== original.length) return;
        item[field] = next;
        var targets = slide.elements.filter(function (el) {
          return roles.indexOf(el.role) >= 0;
        }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
        targets.slice(0, next.length).forEach(function (el, k) { el.text = next[k]; });
        applied.push("תוקן תוכן שקף " + (i + 2));
      }
      replaceList("bullets", fix.bullets, ["rowText", "listText", "lead"]);
      var plan = item._visualPlan || item.visualPlan;
      if (plan && Array.isArray(plan.steps)) {
        [["stepTitles", "title", "stepTitle"],
         ["stepCaptions", "caption", "stepCaption"]].forEach(function (spec) {
          var values = fix[spec[0]];
          if (!Array.isArray(values) || values.length !== plan.steps.length) return;
          var next = values.map(clean);
          var changed = false;
          plan.steps.forEach(function (step, k) {
            if (next[k] && next[k] !== clean(step[spec[1]]) &&
                !(PS.isHeadingRepeat &&
                  PS.isHeadingRepeat(clean(item.heading || ""), next[k]))) {
              step[spec[1]] = next[k].slice(0, 160);
              changed = true;
            }
          });
          if (!changed) return;
          slide.elements.forEach(function (el) {
            if (el.role === spec[2] && typeof el.revealStep === "number" &&
                plan.steps[el.revealStep])
              el.text = plan.steps[el.revealStep][spec[1]];
          });
          applied.push("תוקנו שלבי שקף " + (i + 2));
        });
      }
    });
    return applied;
  }
  PS.applyContentReview = applyContentFixes;

  /* Main entry. opts.callModel(prompt) -> Promise<json> is injected
     by aiBuildDeck so provider, fallback chain and heartbeat are
     shared with the outline build. */
  PS.selfReviewDeck = function (deck, items, data, opts) {
    opts = opts || {};
    var onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    var design = auditDesign(deck, items);
    var review = {
      designIssues: design.issues,
      contentIssues: [],
      fixes: design.fixes.slice(),
      contentReviewed: false
    };
    function finish() {
      if (PS.repairDeckLayout) PS.repairDeckLayout(deck);
      var found = review.designIssues.length + review.contentIssues.length;
      var summary;
      if (!found && !review.fixes.length)
        summary = "ביקורת עצמית: לא נמצאו ליקויים בתוכן או בעיצוב.";
      else
        summary = "ביקורת עצמית: נמצאו " + found + " ליקויים" +
          (review.fixes.length
            ? ", תוקנו אוטומטית: " + review.fixes.slice(0, 4).join("; ") +
              (review.fixes.length > 4 ? " ועוד " + (review.fixes.length - 4) : "")
            : "") + ".";
      if (!review.contentReviewed)
        summary += " ביקורת התוכן במודל לא הושלמה, בדיקות העיצוב והפריסה כן רצו.";
      deck.review = review;
      deck.reviewSummary = summary;
      onStatus(summary);
      return deck;
    }
    if (typeof opts.callModel !== "function") return Promise.resolve(finish());
    onStatus("ביקורת עצמית: המודל עובר על התוכן, דיוק, כפילויות, בהירות ורצף…");
    return Promise.resolve()
      .then(function () { return opts.callModel(PS.buildReviewPrompt(deck, items)); })
      .then(function (result) {
        review.contentReviewed = true;
        if (result && Array.isArray(result.issues))
          review.contentIssues = result.issues.slice(0, 38).map(function (issue) {
            return { slide: (parseInt(issue.slide, 10) || 0) + 2,
                     kind: clean(issue.kind) || "clarity",
                     detail: clean(issue.detail).slice(0, 200) };
          }).filter(function (issue) { return issue.detail; });
        var applied = applyContentFixes(deck, items, result || {});
        review.fixes = review.fixes.concat(applied);
        return finish();
      }, function () {
        return finish();
      });
  };
})();
