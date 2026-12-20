/* Local Codex companion client + free illustration providers.
 *
 * Planning (companion v2): when the companion is running and Codex
 * is logged in, Codex plans the whole deck (story, free-hand style,
 * per-slide composition and visual plan, content) and the studio
 * only mediates and renders. Gemini/OpenAI API planning is the
 * fallback when the companion is off, old, or Codex is out of quota.
 *
 * Illustration chain (user preference: Codex creates the images,
 * it is good at image generation; do not swap the source to make
 * it faster, shorten the Codex path instead):
 *   1. Local companion -> Muse image generation, minimal
 *      effort, one 1024x576 image, own queue, 90s ceiling.
 *   2. Only if Codex fails: Cloudflare Workers AI free allowance.
 *   3. Existing Wikimedia photo / icon fallback (handled in ai.js).
 *
 * Cloudflare credentials stay in this browser's localStorage. They are
 * sent only to Cloudflare, to the user's own local companion proxy, or
 * not at all when the optional Cloudflare Worker proxy is configured.
 */
(function () {
  PS.COMPANION_URL = "http://127.0.0.1:17321";
  /* Must match the cache-buster in index.html. Sent on every
     companion call so the server can refuse a long build from a
     phone page left open across a self-update (stale JS still
     orchestrates in the phone browser and dies on disconnect)
     and tell it to refresh once instead. */
  PS.STUDIO_PAGE_VERSION = "20261221-45";
  /* Client wait budgets for long Codex calls. They must outlive
     the companion's own run budgets (20 minutes for a thinking
     stage/plan, 30 for writing the whole deck document) plus
     time queued behind another text job, or the client aborts a
     stage the computer would have finished. The old 11-minute
     client cap sat on top of a 10-minute server cap and killed
     stage 4 of a 12-slide build ~28 minutes in. */
  PS.CODEX_STAGE_TIMEOUT_MS = 35 * 60 * 1000;
  PS.CODEX_BUILD_TIMEOUT_MS = 45 * 60 * 1000;
  PS.CLOUDFLARE_MODELS = [
    { id: "@cf/black-forest-labs/flux-1-schnell",
      label: "FLUX.1 schnell (מהיר, הכי הרבה איורים ביום)" },
    { id: "@cf/black-forest-labs/flux-2-klein-4b",
      label: "FLUX.2 klein 4B (חזק יותר, פחות איורים ביום)" },
    { id: "@cf/black-forest-labs/flux-2-klein-9b",
      label: "FLUX.2 klein 9B (חזק, מעט איורים ביום)" },
    { id: "@cf/leonardo/phoenix-1.0",
      label: "Leonardo Phoenix 1.0 (חזק, מעט איורים ביום)" }
  ];
  PS.DEFAULT_CLOUDFLARE_MODEL = PS.CLOUDFLARE_MODELS[0].id;

  /* Codex build model/effort are explicit studio settings, not
     whatever a particular Codex chat happened to use last. The
     user's chosen default is GPT-6.3 Astra on high. The empty id
     is an intentional choice: let the local Codex configuration
     decide. Scoped edits keep their fast effort and illustrations
     keep the minimal-effort image path; this effort setting is
     for learning, narrative, design thinking, final HTML design
     and whole-deck planning. */
  PS.CODEX_MODELS = [
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra — ברירת מחדל, איכות ועיצוב" },
    { id: "gpt-6.2-astra", label: "GPT-6.2 Astra — הדור הקודם" },
    { id: "", label: "ברירת המחדל של Codex במחשב" }
  ];
  PS.DEFAULT_CODEX_MODEL = "gpt-6.3-astra";
  PS.CODEX_EFFORTS = [
    { id: "low", label: "low — מהיר יותר, חשיבה קלה" },
    { id: "medium", label: "medium — מאוזן" },
    { id: "high", label: "high — ברירת מחדל, עומק ואיכות" },
    { id: "xhigh", label: "xhigh — עמוק במיוחד, אטי יותר" },
    { id: "max", label: "max — מקסימום חשיבה, הכי אטי" }
  ];
  PS.DEFAULT_CODEX_EFFORT = "high";
  PS.normalizeCodexModel = function (model) {
    if (model === undefined || model === null)
      return PS.DEFAULT_CODEX_MODEL;
    return String(model).trim();
  };
  PS.normalizeCodexEffort = function (effort) {
    var value = String(effort || "").trim().toLowerCase();
    return PS.CODEX_EFFORTS.some(function (e) { return e.id === value; })
      ? value : PS.DEFAULT_CODEX_EFFORT;
  };
  PS.codexModelLabel = function (model) {
    var id = PS.normalizeCodexModel(model);
    if (!id) return "Codex (ברירת המחדל במחשב)";
    var known = PS.CODEX_MODELS.filter(function (m) {
      return m.id === id;
    })[0];
    return known ? known.label.split(" — ")[0] : id;
  };

  var STORAGE = {
    accountId: "presentation-studio-cloudflare-account-id",
    token: "presentation-studio-cloudflare-token",
    model: "presentation-studio-cloudflare-model",
    workerUrl: "presentation-studio-cloudflare-worker-url",
    codexModel: "presentation-studio-codex-model",
    codexEffort: "presentation-studio-codex-effort"
  };

  function storageGet(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }
  function storageSet(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch (e) { /* storage unavailable */ }
  }

  PS.loadFreeIllustrationSettings = function () {
    return {
      cloudflareAccountId: storageGet(STORAGE.accountId),
      cloudflareToken: storageGet(STORAGE.token),
      cloudflareModel: storageGet(STORAGE.model) || PS.DEFAULT_CLOUDFLARE_MODEL,
      cloudflareWorkerUrl: storageGet(STORAGE.workerUrl)
    };
  };
  PS.saveFreeIllustrationSettings = function (settings) {
    settings = settings || {};
    storageSet(STORAGE.accountId, String(settings.cloudflareAccountId || "").trim());
    storageSet(STORAGE.token, String(settings.cloudflareToken || "").trim());
    storageSet(STORAGE.model, String(settings.cloudflareModel || "").trim());
    storageSet(STORAGE.workerUrl, String(settings.cloudflareWorkerUrl || "").trim());
  };
  PS.loadCodexSettings = function () {
    var model = storageGet(STORAGE.codexModel);
    /* A stored empty string is the explicit local-default choice;
       distinguish it from "never saved" so Astra remains the
       first-run default without overriding that choice later. */
    var hasModel = false;
    try {
      hasModel = localStorage.getItem(STORAGE.codexModel) !== null;
    } catch (e) { /* storage unavailable */ }
    return {
      codexModel: hasModel ? model : PS.DEFAULT_CODEX_MODEL,
      codexEffort: PS.normalizeCodexEffort(storageGet(STORAGE.codexEffort))
    };
  };
  PS.saveCodexSettings = function (settings) {
    settings = settings || {};
    try {
      localStorage.setItem(STORAGE.codexModel,
        PS.normalizeCodexModel(settings.codexModel));
      localStorage.setItem(STORAGE.codexEffort,
        PS.normalizeCodexEffort(settings.codexEffort));
    } catch (e) { /* storage unavailable */ }
  };

  function providerError(message, code, status) {
    var err = new Error(message);
    err.code = code || "FREE_ILLUSTRATION_FAILED";
    if (status) err.status = status;
    return err;
  }

  function fetchWithTimeout(url, options, ms, timeoutMessage) {
    options = options || {};
    /* Public HTTPS page -> loopback companion is Private Network
       Access in Chrome. Naming the target address space lets
       the browser run its PNA preflight instead of failing the
       fetch outright; other browsers ignore the unknown field. */
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(String(url))) {
      options.targetAddressSpace = "loopback";
      options.cache = "no-store";
    }
    /* Phone remote: companion calls carry the pairing token.
       Only companion-shaped URLs get it, never a third party. */
    if (/:17321\//.test(String(url))) {
      options.headers = Object.assign({}, options.headers || {},
        { "x-ps-studio-version": PS.STUDIO_PAGE_VERSION });
      if (PS.remoteToken) {
        var remoteToken = PS.remoteToken();
        if (remoteToken)
          options.headers["x-ps-remote-token"] = remoteToken;
      }
    }
    var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = null;
    var timedOut = false;
    var externalSignal = options.signal || null;
    function onExternalAbort() { if (controller) controller.abort(); }
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(function () {
        timedOut = true;
        controller.abort();
      }, ms);
      /* Caller cancel (editor cancel button) aborts the fetch,
         which closes the companion request, which kills the
         Codex child on the server instead of leaving a zombie
         job blocking the queue for minutes. */
      if (externalSignal) {
        if (externalSignal.aborted) controller.abort();
        else if (externalSignal.addEventListener)
          externalSignal.addEventListener("abort", onExternalAbort);
      }
    }
    function cleanup() {
      if (timer) clearTimeout(timer);
      if (externalSignal && externalSignal.removeEventListener)
        externalSignal.removeEventListener("abort", onExternalAbort);
    }
    return fetch(url, options).then(function (res) {
      cleanup();
      return res;
    }, function (err) {
      cleanup();
      if (err && err.name === "AbortError") {
        if (timedOut)
          throw providerError(timeoutMessage || "הבקשה לקחה יותר מדי זמן ועצרה.", "TIMEOUT");
        throw providerError("הבקשה בוטלה.", "ABORTED");
      }
      throw err;
    });
  }

  function dataUriFromPayload(data, providerLabel) {
    if (data && data.ok && typeof data.image === "string" && data.image.length > 1000) {
      return "data:" + (data.mime || "image/png") + ";base64," + data.image;
    }
    throw providerError(
      (data && data.error) || (providerLabel + " לא החזיר תמונה תקינה."),
      (data && data.code) || "NO_IMAGE");
  }

  function readJsonResponse(res, providerLabel) {
    return res.json().catch(function () { return null; }).then(function (data) {
      if (!res.ok) {
        throw providerError(
          (data && data.error) || (providerLabel + " נכשל (שגיאה " + res.status + ")."),
          (data && data.code) || "PROVIDER_FAILED", res.status);
      }
      return dataUriFromPayload(data, providerLabel);
    });
  }

  /* Short health probe. Returns null when the companion is not running,
     so smart build can move straight to Cloudflare. */
  PS.checkCompanion = function (opts) {
    opts = opts || {};
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    /* Some browsers/antivirus setups block one loopback spelling
       and not the other. Probe both, remember the one that
       answered for every later companion call. */
    var bases = [base];
    if (/127\.0\.0\.1/.test(base)) bases.push(base.replace("127.0.0.1", "localhost"));
    else if (/localhost/.test(base)) bases.push(base.replace("localhost", "127.0.0.1"));
    function probe(b) {
      return fetchWithTimeout(b + "/health", { method: "GET" },
        opts.timeoutMs || 5000, "השרת המקומי לא ענה בזמן.")
        .then(function (res) {
          if (!res.ok) return null;
          return res.json().catch(function () { return null; });
        })
        .then(function (data) {
          return data && data.service === "presentation-studio-companion"
            ? data : null;
        })
        .catch(function () { return null; });
    }
    function attempt(left) {
      var chain = Promise.resolve(null);
      bases.forEach(function (b) {
        chain = chain.then(function (health) {
          if (health) return health;
          return probe(b).then(function (found) {
            if (found) PS.COMPANION_URL = b;
            return found;
          });
        });
      });
      return chain.then(function (health) {
        /* /health is instant on a current companion (cached,
           background refresh). Retries still cover a server
           that is just starting or an old companion whose
           health shells out to the Codex CLI. */
        if (!health && left > 0) return attempt(left - 1);
        return health;
      });
    }
    return attempt(Math.max(0,
      typeof opts.retries === "number" ? opts.retries : 1));
  };

  /* Companion capability checks. A v1 companion has no /plan and no
     capabilities block: planning must fall back to the API model and
     the user must be told to download the new companion folder. */
  PS.companionPlanReady = function (health) {
    return !!(health && health.capabilities && health.capabilities.plan &&
      health.codex && (health.codex.planningReady || health.codex.ready));
  };
  PS.companionNeedsUpdate = function (health) {
    return !!(health && !(health.capabilities && health.capabilities.plan));
  };
  PS.COMPANION_UPDATE_HINT =
    "השרת המקומי שפועל אצלכם הוא גרסה ישנה בלי תכנון ב־Codex. " +
    "הורידו את תיקיית companion החדשה מהריפו, סגרו את החלון הישן, " +
    "הריצו companion/start-companion.bat מהתיקייה החדשה והשאירו אותו פתוח. " +
    "בינתיים התכנון עובר למודל ה־API.";
  /* From-scratch HTML building is companion v3. A v2 companion can
     plan and illustrate, but cannot build a whole deck as HTML. */
  PS.companionScratchReady = function (health) {
    return !!(health && health.capabilities && health.capabilities.buildHtml &&
      health.codex && (health.codex.planningReady || health.codex.ready));
  };
  PS.COMPANION_SCRATCH_UPDATE_HINT =
    "השרת המקומי שפועל אצלכם הוא גרסה ישנה בלי בנייה מאפס ב־Codex. " +
    "הורידו את תיקיית companion החדשה מהריפו, סגרו את החלון הישן, " +
    "הריצו companion/start-companion.bat מהתיקייה החדשה והשאירו אותו פתוח. " +
    "בינתיים הבנייה מאפס עוברת למודל ה־API.";
  /* Companion v10 adds the staged build (/stage) and explicit
     Codex model selection. An older companion can still edit and
     illustrate, but it cannot honour "Astra 6.3 on high" or the
     four separate build stages, so a whole-deck build must say
     so and use the staged API path instead of silently building
     in one call on an unknown model. */
  PS.companionStagedBuildReady = function (health) {
    return !!(health && health.capabilities &&
      health.capabilities.buildHtml &&
      health.capabilities.stagedBuild &&
      health.capabilities.codexModel &&
      health.codex && (health.codex.planningReady || health.codex.ready));
  };
  PS.COMPANION_STAGED_UPDATE_HINT =
    "השרת המקומי שפועל הוא גרסה ישנה בלי בנייה בשלבים ובלי בחירת " +
    "מודל Codex. הריצו update-companion.bat בתיקיית companion כדי " +
    "לעדכן לגרסה 18, והשאירו את החלון פתוח. בינתיים הבנייה " +
    "בשלבים עוברת למודל ה־API.";
  /* Why Codex cannot build/edit from scratch right now, in words
     the user can act on, or null when it can. The old generic
     "server is old" message hid the real cause (probe timeout,
     Codex not found, not logged in) behind a Gemini fallback. */
  PS.companionScratchBlocker = function (health) {
    if (health && health.pairingRequired)
      return "הטלפון עוד לא צומד למחשב. הקלידו את קוד הצימוד " +
        "שמופיע בחלון השרת על המחשב";
    if (!health)
      return "השרת המקומי לא ענה לבדיקת הבריאות (החלון סגור, או שהוא " +
        "עדיין מתעורר). הריצו companion/start-companion.bat והשאירו אותו פתוח";
    if (!health.capabilities || !health.capabilities.buildHtml)
      return "השרת המקומי שפועל הוא גרסה ישנה בלי בנייה ועריכה מאפס " +
        "ב־Codex (צריך companion v3). סגרו את החלון הישן והריצו " +
        "companion/start-companion.bat מהתיקייה החדשה";
    if (!health.codex || !health.codex.found)
      return "השרת המקומי פועל, אבל Codex CLI לא נמצא במחשב";
    if (!health.codex.loggedIn)
      return "השרת המקומי פועל, אבל Codex לא מחובר לחשבון";
    return null;
  };

  /* Ask local Codex to plan the whole deck. Resolves with the
     structured outline object; rejects with a Hebrew providerError
     (quota / not logged in / timeout / bad plan) so the caller can
     fall back to Gemini. */
  PS.planWithCodex = function (prompt, opts) {
    opts = opts || {};
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    var body = typeof prompt === "string" ? { prompt: prompt } : (prompt || {});
    if (opts.model !== undefined)
      body = Object.assign({}, body, { model: opts.model });
    if (opts.effort)
      body = Object.assign({}, body, { effort: opts.effort });
    return fetchWithTimeout(base + "/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: opts.signal
    }, opts.timeoutMs || PS.CODEX_STAGE_TIMEOUT_MS,
      "תכנון המצגת ב־Codex לקח יותר מדי זמן ועצר.")
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok || !data || !data.ok || !data.data ||
              typeof data.data !== "object") {
            throw providerError(
              (data && data.error) ||
                (res.status === 404
                  ? PS.COMPANION_UPDATE_HINT
                  : "Codex המקומי לא הצליח לתכנן את המצגת (שגיאה " + res.status + ")."),
              (data && data.code) ||
                (res.status === 404 ? "COMPANION_OLD" : "CODEX_PLAN_FAILED"),
              res.status);
          }
          return data.data;
        });
      })
      .catch(function (err) {
        if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
          throw providerError(
            "החיבור לשרת המקומי על המחשב נקטע. ודאו שהמחשב דולק, לא במצב שינה, וחלון השרת פתוח, ונסו שוב.",
            "COMPANION_UNAVAILABLE");
        throw err;
      });
  };

  /* Ask local Codex to build the whole deck from scratch as one
     standalone HTML document, or (mode "element"/"slide") to
     apply a scoped edit and return only that fragment, so a
     one-element change does not re-emit the whole deck.
     Resolves with the HTML text. */
  PS.buildHtmlWithCodex = function (prompt, opts) {
    opts = opts || {};
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    var body = typeof prompt === "string" ? { prompt: prompt } : (prompt || {});
    if (opts.mode) body = Object.assign({}, body, { mode: opts.mode });
    if (opts.model !== undefined)
      body = Object.assign({}, body, { model: opts.model });
    if (opts.effort) body = Object.assign({}, body, { effort: opts.effort });
    var fragment = body.mode === "element" || body.mode === "slide";
    return fetchWithTimeout(base + "/build-html", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: opts.signal
    }, opts.timeoutMs || (fragment
        ? PS.CODEX_STAGE_TIMEOUT_MS : PS.CODEX_BUILD_TIMEOUT_MS),
      "בניית המצגת מאפס ב־Codex לקחה יותר מדי זמן ועצרה.")
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok || !data || !data.ok || typeof data.html !== "string" ||
              data.html.length < (fragment ? 10 : 200)) {
            throw providerError(
              (data && data.error) ||
                (res.status === 404
                  ? PS.COMPANION_SCRATCH_UPDATE_HINT
                  : "Codex המקומי לא הצליח לבנות את המצגת מאפס (שגיאה " + res.status + ")."),
              (data && data.code) ||
                (res.status === 404 ? "COMPANION_OLD" : "CODEX_BUILD_FAILED"),
              res.status);
          }
          return data.html;
        });
      })
      .catch(function (err) {
        if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
          throw providerError(
            "החיבור לשרת המקומי על המחשב נקטע. ודאו שהמחשב דולק, לא במצב שינה, וחלון השרת פתוח, ונסו שוב.",
            "COMPANION_UNAVAILABLE");
        throw err;
      });
  };

  /* One thinking stage of the staged build: learn the material,
     plot the narrative, or think through the design. Each stage
     is a separate Codex run on the selected model/effort, and its
     written output is fed into the next stage. The fourth stage
     is the HTML design itself through /build-html. Quality
     controls run afterwards and are not one of these stages. */
  PS.thinkWithCodex = function (prompt, opts) {
    opts = opts || {};
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    var body = typeof prompt === "string" ? { prompt: prompt } : (prompt || {});
    if (opts.stage) body = Object.assign({}, body, { stage: opts.stage });
    if (opts.model !== undefined)
      body = Object.assign({}, body, { model: opts.model });
    if (opts.effort)
      body = Object.assign({}, body, { effort: opts.effort });
    return fetchWithTimeout(base + "/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: opts.signal
    }, opts.timeoutMs || PS.CODEX_STAGE_TIMEOUT_MS,
      "שלב החשיבה בבניית המצגת ב־Codex לקח יותר מדי זמן ועצר.")
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok || !data || !data.ok ||
              typeof data.text !== "string" || data.text.trim().length < 80) {
            throw providerError(
              (data && data.error) ||
                (res.status === 404
                  ? PS.COMPANION_STAGED_UPDATE_HINT
                  : "Codex המקומי לא השלים את שלב החשיבה (שגיאה " +
                    res.status + ")."),
              (data && data.code) ||
                (res.status === 404 ? "COMPANION_OLD" : "CODEX_STAGE_FAILED"),
              res.status);
          }
          return data.text;
        });
      })
      .catch(function (err) {
        if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
          throw providerError(
            "החיבור לשרת המקומי על המחשב נקטע. ודאו שהמחשב דולק, לא במצב שינה, וחלון השרת פתוח, ונסו שוב.",
            "COMPANION_UNAVAILABLE");
        throw err;
      });
  };

  /* ---- background blending ----
     A generated subject on a white rectangle pasted over a green
     slide looks glued on. Two defences: (1) the prompt asks for
     the slide's exact solid background colour (or transparency),
     (2) a uniform border-connected background is keyed out to
     transparency after generation, so no foreign rectangle can
     survive whatever the provider returned. A real scene photo
     (non-uniform border) is left untouched. */
  /* mode "match": the replaced element HAD a background, so the
     new image keeps a background in exactly that colour.
     mode "none" (default): the element had NO background, so the
     subject is isolated with no rectangle at all; generation on
     the exact slide colour is only a fallback that gets keyed
     out to transparency afterwards. */
  PS.illustrationBackgroundLine = function (bg, mode) {
    bg = String(bg || "").trim();
    if (mode === "match" && bg)
      return "Background: the ENTIRE background must be one flat " +
        "solid colour, exactly " + bg + ", edge to edge, matching " +
        "the background of the element being replaced. No white or " +
        "foreign rectangle, no gradient, vignette, texture, floor " +
        "line, horizon or shadow box.";
    if (bg)
      return "Background: NO background rectangle. Isolated subject " +
        "on a fully transparent background if supported; otherwise " +
        "on one flat solid colour, exactly " + bg + " (the slide " +
        "colour behind it), edge to edge, with no gradient, " +
        "vignette, texture, floor line, horizon, backdrop or shadow " +
        "box, so it blends into the slide with no visible rectangle.";
    return "Background: NO background rectangle. Isolated subject on " +
      "a fully transparent background if supported, otherwise one " +
      "flat solid colour with no gradient, vignette, texture, floor " +
      "line or shadow box, so the subject blends into the slide " +
      "with no visible rectangle.";
  };
  /* Same quality bar for every provider. The free fallback
     used to get the bare brief and came out pale and washed
     out next to Codex images; now Codex, Cloudflare and any
     other generator all receive the same vivid, detailed,
     high-contrast standard. */
  PS.illustrationQualityLine = function () {
    /* Subordinate to the brief on purpose: generic "rich fine
       detail, professional illustration" wording used to pull a
       handmade-material brief (plasticine heart) back into a
       realistic anatomical render. Quality means quality
       WITHIN the exact material/style the brief demands. */
    return "Quality, within the brief's exact material and " +
      "style and never overriding it: vivid saturated colours, " +
      "strong contrast and clear subject definition. Never " +
      "pale, washed out, faded, blurry or low contrast, and " +
      "never more realistic than the brief asks for.";
  };
  function withBackground(prompt, opts) {
    /* The brief itself goes FIRST: it carries the user's exact
       request, and what the user asked for is what they get.
       Quality/background lines are short and follow it; the
       whole prompt stays well under Cloudflare's 2048-char
       truncation for replacement briefs. */
    return String(prompt || "") + "\n" +
      PS.illustrationQualityLine() + "\n" +
      PS.illustrationBackgroundLine(opts && opts.backgroundColor,
        opts && opts.backgroundMode);
  }
  /* "#14532d" / "rgb(20,83,45)" -> [20,83,45], else null. */
  PS.parseCssColor = function (value) {
    var s = String(value || "").trim();
    var hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      var h = hex[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16)];
    }
    var rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    return null;
  };
  /* Pure pixel keying (testable without canvas): if the border is
     one near-uniform colour, flood from the edges through similar
     pixels and make them transparent, feathering the rim. Mutates
     data only when it decides to key. */
  /* opts.keepRgb: the element HAD a background in this colour.
     A generated background close to it is kept as the matching
     background; a foreign one (the white rectangle a free
     fallback returned over a green slide) is keyed out to
     transparency instead of being pasted on. */
  PS.keyOutUniformBackground = function (data, width, height, opts) {
    var total = width * height;
    if (!data || data.length < total * 4 || total < 16)
      return { changed: false, fraction: 0 };
    function px(i) { return [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]; }
    var border = [];
    for (var x = 0; x < width; x++) { border.push(x); border.push((height - 1) * width + x); }
    for (var y = 1; y < height - 1; y++) { border.push(y * width); border.push(y * width + width - 1); }
    var channels = [[], [], []];
    border.forEach(function (i) {
      if (data[i * 4 + 3] < 250) return;
      var c = px(i);
      channels[0].push(c[0]); channels[1].push(c[1]); channels[2].push(c[2]);
    });
    if (channels[0].length < border.length * 0.6)
      return { changed: false, fraction: 0 }; /* already transparent */
    var bg = channels.map(function (list) {
      list.sort(function (a, b) { return a - b; });
      return list[Math.floor(list.length / 2)];
    });
    function dist(i) {
      var dr = data[i * 4] - bg[0], dg = data[i * 4 + 1] - bg[1],
          db = data[i * 4 + 2] - bg[2];
      return Math.sqrt(dr * dr + dg * dg + db * db);
    }
    var uniform = 0;
    border.forEach(function (i) { if (dist(i) <= 56) uniform++; });
    if (uniform < border.length * 0.6)
      return { changed: false, fraction: 0 }; /* a real scene, keep it */
    if (opts && opts.keepRgb) {
      var kr = bg[0] - opts.keepRgb[0], kg = bg[1] - opts.keepRgb[1],
          kb = bg[2] - opts.keepRgb[2];
      if (Math.sqrt(kr * kr + kg * kg + kb * kb) <= 48)
        return { changed: false, fraction: 0, matched: true };
    }
    var seen = new Uint8Array(total), stack = [];
    border.forEach(function (i) {
      if (!seen[i] && dist(i) <= 64) { seen[i] = 1; stack.push(i); }
    });
    var keyed = 0;
    while (stack.length) {
      var i = stack.pop(); keyed++;
      var cx = i % width, cy = (i / width) | 0;
      var nb = [cx > 0 ? i - 1 : -1, cx < width - 1 ? i + 1 : -1,
                cy > 0 ? i - width : -1, cy < height - 1 ? i + width : -1];
      for (var k = 0; k < 4; k++) {
        var j = nb[k];
        if (j >= 0 && !seen[j] && data[j * 4 + 3] >= 250 && dist(j) <= 64) {
          seen[j] = 1; stack.push(j);
        }
      }
    }
    var fraction = keyed / total;
    if (fraction < 0.02 || fraction > 0.97)
      return { changed: false, fraction: fraction };
    for (var n = 0; n < total; n++) {
      if (seen[n]) { data[n * 4 + 3] = 0; continue; }
      /* feather: rim pixels close to the background colour fade */
      var d = dist(n);
      if (d <= 96) {
        var cx2 = n % width, cy2 = (n / width) | 0;
        var nearKeyed = (cx2 > 0 && seen[n - 1]) ||
          (cx2 < width - 1 && seen[n + 1]) ||
          (cy2 > 0 && seen[n - width]) ||
          (cy2 < height - 1 && seen[n + width]);
        if (nearKeyed)
          data[n * 4 + 3] = Math.round(255 * Math.max(0, (d - 64) / 32));
      }
    }
    return { changed: true, fraction: fraction,
      background: "rgb(" + bg.join(",") + ")" };
  };
  /* Canvas wrapper: data URI in, transparent PNG data URI out when
     a uniform background was keyed; original src otherwise (and
     whenever canvas/Image are unavailable, e.g. tests). */
  PS.blendIllustrationBackground = function (src, opts) {
    src = String(src || "");
    opts = opts || {};
    /* Every provider goes through the same blending, including
       the free fallback: a Wikimedia URL that could not be
       embedded is still loaded (CORS-open) and keyed, instead
       of being pasted on with its white rectangle. Element had
       a background: a generated background matching that colour
       is kept; a foreign one is keyed to transparency. */
    if (!/^(data:image\/|https?:\/\/)/i.test(src) ||
        typeof document === "undefined" || !document.createElement ||
        typeof Image === "undefined")
      return Promise.resolve(src);
    return new Promise(function (resolve) {
      var img = new Image();
      if (/^https?:\/\//i.test(src)) img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var scale = Math.min(1, 1024 / Math.max(img.width, img.height, 1));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext("2d");
          if (!ctx) return resolve(src);
          ctx.drawImage(img, 0, 0, w, h);
          var imageData = ctx.getImageData(0, 0, w, h);
          var result = PS.keyOutUniformBackground(imageData.data, w, h, {
            keepRgb: opts.backgroundMode === "match"
              ? PS.parseCssColor(opts.backgroundColor) : null
          });
          if (!result.changed) return resolve(src);
          ctx.putImageData(imageData, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch (e) { resolve(src); }
      };
      img.onerror = function () { resolve(src); };
      img.src = src;
    });
  };

  /* Codex is the image creator. One image is a ~20s job on the
     fast path (own queue, minimal effort, 1024x576); 90s is the
     ceiling, sent to the companion too so the server kills a
     stuck child at the same moment instead of running to the
     old 5-minute text-job timeout. */
  PS.CODEX_ILLUSTRATION_TIMEOUT_MS = 90000;
  /* Failures a second Codex attempt can fix. Quota, login,
     missing binary, an unavailable companion, abort and a
     full timeout are final: retrying them only burns time
     before the same fallback. */
  PS.codexIllustrationRetryable = function (err) {
    return !!(err && {
      CODEX_NO_IMAGE: 1,
      CODEX_IMAGE_GENERATION_UNAVAILABLE: 1,
      CODEX_FAILED: 1,
      NO_IMAGE: 1,
      PROVIDER_FAILED: 1
    }[err.code]);
  };
  PS.generateCodexIllustration = function (prompt, opts) {
    opts = opts || {};
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    var timeoutMs = opts.timeoutMs || PS.CODEX_ILLUSTRATION_TIMEOUT_MS;
    function attempt() {
      return fetchWithTimeout(base + "/illustrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: withBackground(prompt, opts),
          timeoutMs: timeoutMs }),
        signal: opts.signal
      }, timeoutMs + 15000,
        "יצירת האיור ב־Codex לקחה יותר מ־" +
          Math.round(timeoutMs / 1000) + " שניות ועצרה.")
        .then(function (res) { return readJsonResponse(res, "Codex מקומי"); })
        .then(function (src) {
          return PS.blendIllustrationBackground(src, opts);
        })
        .catch(function (err) {
          if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
            throw providerError(
              "החיבור לשרת המקומי על המחשב נקטע. ודאו שהמחשב דולק, לא במצב שינה, וחלון השרת פתוח, ונסו שוב.",
              "COMPANION_UNAVAILABLE");
          throw err;
        });
    }
    /* Codex tries again before any free fallback. A current
       companion already retries inside the server with the
       feature forced on; this second browser attempt covers
       an older companion and transient failures between the
       two, so one bad run never demotes the slide to a pale
       fallback image. */
    return attempt().catch(function (err) {
      if (!PS.codexIllustrationRetryable(err) || opts.retries === 0)
        throw err;
      if (typeof opts.onRetry === "function") opts.onRetry(err);
      return attempt();
    });
  };

  /* Cloudflare truncates prompts at 2048 chars. Keep the head
     (the user's exact request, which dominates) AND the tail
     (quality/background rules) instead of slicing the tail off. */
  PS.truncateIllustrationPrompt = function (prompt, max) {
    var text = String(prompt || "");
    max = max || 2048;
    if (text.length <= max) return text;
    var head = Math.floor(max * 0.68);
    var tail = max - head - 5;
    return text.slice(0, head) + "\n...\n" + text.slice(-tail);
  };
  function cloudflarePayload(prompt, settings) {
    return {
      prompt: PS.truncateIllustrationPrompt(prompt, 2048),
      model: settings.cloudflareModel || PS.DEFAULT_CLOUDFLARE_MODEL
    };
  }

  function generateViaWorker(prompt, settings, opts) {
    var url = String(settings.cloudflareWorkerUrl || "").trim().replace(/\/$/, "");
    return fetchWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cloudflarePayload(withBackground(prompt, opts), settings))
    }, 120000, "יצירת האיור ב־Cloudflare לקחה יותר מדי זמן ועצרה.")
      .then(function (res) { return readJsonResponse(res, "Cloudflare"); });
  }

  function generateViaCompanionProxy(prompt, settings, opts) {
    var base = String(opts.companionUrl || PS.COMPANION_URL).replace(/\/$/, "");
    var payload = cloudflarePayload(withBackground(prompt, opts), settings);
    payload.accountId = String(settings.cloudflareAccountId || "").trim();
    payload.token = String(settings.cloudflareToken || "").trim();
    return fetchWithTimeout(base + "/cloudflare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }, 120000, "יצירת האיור ב־Cloudflare לקחה יותר מדי זמן ועצרה.")
      .then(function (res) { return readJsonResponse(res, "Cloudflare"); });
  }

  function generateDirect(prompt, settings, opts) {
    var accountId = String(settings.cloudflareAccountId || "").trim();
    var token = String(settings.cloudflareToken || "").trim();
    var model = settings.cloudflareModel || PS.DEFAULT_CLOUDFLARE_MODEL;
    var url = "https://api.cloudflare.com/client/v4/accounts/" +
      encodeURIComponent(accountId) + "/ai/run/" + model;
    var options;
    if (model.indexOf("flux-2-") >= 0 && typeof FormData !== "undefined") {
      var form = new FormData();
      form.append("prompt", PS.truncateIllustrationPrompt(withBackground(prompt, opts), 2048));
      form.append("width", "1024");
      form.append("height", "1024");
      options = {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: form
      };
    } else {
      var payload = { prompt: PS.truncateIllustrationPrompt(withBackground(prompt, opts), 2048) };
      if (/flux-1-schnell$/.test(model)) payload.steps = 8; /* schnell max: 4 steps came out pale */
      options = {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      };
    }
    return fetchWithTimeout(url, options, 120000,
      "יצירת האיור ב־Cloudflare לקחה יותר מדי זמן ועצרה.")
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (res.ok && data && data.result && typeof data.result.image === "string") {
            return "data:image/jpeg;base64," + data.result.image;
          }
          var detail = data && data.errors && data.errors[0] && data.errors[0].message;
          var code = res.status === 401 || res.status === 403 ? "CLOUDFLARE_AUTH"
            : res.status === 429 ? "CLOUDFLARE_QUOTA"
            : res.status === 404 ? "CLOUDFLARE_MODEL_NOT_FOUND"
            : "CLOUDFLARE_FAILED";
          var message = code === "CLOUDFLARE_AUTH"
            ? "טוקן Cloudflare לא התקבל. בדקו שיש לו הרשאת Workers AI וש־Account ID נכון."
            : code === "CLOUDFLARE_QUOTA"
              ? "מכסת Cloudflare Workers AI היומית נגמרה. היא מתחדשת בחצות UTC."
              : "Cloudflare לא הצליח ליצור את האיור (שגיאה " + res.status + ")." +
                (detail ? " " + detail : "");
          throw providerError(message, code, res.status);
        });
      })
      .catch(function (err) {
        if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || ""))))) {
          throw providerError(
            "הדפדפן חסם קריאה ישירה ל־Cloudflare (CORS). הפעילו את השרת המקומי, " +
            "או הגדירו כתובת Worker Proxy בהגדרות.",
            "CLOUDFLARE_CORS");
        }
        throw err;
      });
  }

  PS.cloudflareConfigured = function (settings) {
    settings = settings || {};
    return !!String(settings.cloudflareWorkerUrl || "").trim() ||
      (!!String(settings.cloudflareAccountId || "").trim() &&
       !!String(settings.cloudflareToken || "").trim());
  };

  /* opts.companionAvailable tells us the local proxy route is usable.
     A configured Worker wins, then the local proxy (avoids CORS),
     then a direct browser call as the last Cloudflare route. */
  PS.generateCloudflareIllustration = function (prompt, settings, opts) {
    settings = settings || {};
    opts = opts || {};
    if (!PS.cloudflareConfigured(settings)) {
      return Promise.reject(providerError(
        "Cloudflare לא מוגדר. הוסיפו Account ID וטוקן Workers AI בהגדרות הבנייה החכמה.",
        "CLOUDFLARE_NOT_CONFIGURED"));
    }
    var job = String(settings.cloudflareWorkerUrl || "").trim()
      ? generateViaWorker(prompt, settings, opts)
      : opts.companionAvailable
        ? generateViaCompanionProxy(prompt, settings, opts)
        : generateDirect(prompt, settings, opts);
    return job.then(function (src) {
      return PS.blendIllustrationBackground(src, opts);
    });
  };
})();
