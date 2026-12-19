/* Source files for a new deck: article, notes, document.
   Text is extracted in the browser, nothing is uploaded anywhere.
   Supported: txt/md/csv/json/html/rtf, docx (zip + document.xml),
   pdf (FlateDecode text streams, best effort). */
(function () {
  var MAX_PER_FILE = 30000, MAX_TOTAL = 70000;
  function clean(t) {
    return String(t || "").replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function stripHtml(t) {
    return clean(String(t).replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
  }
  function stripRtf(t) {
    return clean(String(t).replace(/\\par[d]?\b/g, "\n")
      .replace(/\\'([0-9a-f]{2})/gi, function (m, h) {
        return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\\[a-z]+-?\d* ?/gi, "").replace(/[{}]/g, ""));
  }
  function inflate(bytes, format) {
    if (typeof DecompressionStream === "undefined")
      return Promise.reject(new Error("no-decompression"));
    var stream = new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream(format));
    return new Response(stream).arrayBuffer();
  }
  /* Minimal zip reader: local file headers, stored or deflated. */
  function unzipEntry(buf, wanted) {
    var view = new DataView(buf), bytes = new Uint8Array(buf), at = 0;
    while (at + 30 <= bytes.length) {
      if (view.getUint32(at, true) !== 0x04034b50) break;
      var method = view.getUint16(at + 8, true);
      var size = view.getUint32(at + 18, true);
      var nameLen = view.getUint16(at + 26, true);
      var extraLen = view.getUint16(at + 28, true);
      var name = new TextDecoder().decode(
        bytes.slice(at + 30, at + 30 + nameLen));
      var dataAt = at + 30 + nameLen + extraLen;
      if (name === wanted) {
        var data = bytes.slice(dataAt, dataAt + size);
        if (method === 0) return Promise.resolve(data.buffer);
        if (method === 8) return inflate(data, "deflate-raw");
        return Promise.reject(new Error("zip-method"));
      }
      at = dataAt + size;
    }
    return Promise.reject(new Error("zip-entry-missing"));
  }
  function docxText(buf) {
    return unzipEntry(buf, "word/document.xml").then(function (xmlBuf) {
      var xml = new TextDecoder().decode(xmlBuf);
      return clean(xml.replace(/<w:p[ >][\s\S]*?(?=<w:p[ >]|$)/g,
          function (p) { return p + "\n"; })
        .replace(/<w:tab[^>]*\/>/g, "\t")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">").replace(/&quot;/g, '"'));
    });
  }
  function pdfText(buf) {
    var bytes = new Uint8Array(buf);
    var raw = new TextDecoder("latin1").decode(bytes);
    var jobs = [], re = /stream\r?\n([\s\S]*?)\r?\nendstream/g, m;
    function textFrom(content) {
      var out = [], tm;
      var tre = /\((?:\\.|[^()\\])*\)\s*Tj|\[(?:\([^)]*\)|[^\]])*\]\s*TJ/g;
      while ((tm = tre.exec(content)) !== null) {
        var chunk = tm[0];
        var parts = chunk.match(/\((?:\\.|[^()\\])*\)/g) || [];
        out.push(parts.map(function (p) {
          return p.slice(1, -1).replace(/\\([()\\])/g, "$1")
            .replace(/\\n/g, "\n");
        }).join(""));
      }
      return out.join("\n");
    }
    while ((m = re.exec(raw)) !== null) {
      (function (streamText, at) {
        var start = raw.indexOf(streamText, at);
        var data = bytes.slice(start, start + streamText.length);
        jobs.push(inflate(data, "deflate")
          .then(function (b) {
            return textFrom(new TextDecoder("latin1").decode(b)); })
          .catch(function () { return textFrom(streamText); }));
      })(m[1], m.index);
    }
    if (!jobs.length) return Promise.resolve(textFrom(raw));
    return Promise.all(jobs).then(function (parts) {
      return clean(parts.filter(Boolean).join("\n"));
    });
  }
  var MAX_MEDIA_BYTES = 12 * 1024 * 1024;
  function mediaSource(file, kind) {
    if (file.size > MAX_MEDIA_BYTES)
      return Promise.reject(new Error("הקובץ " + file.name +
        " גדול מ־12MB. למצגת עצמאית אחת כדאי קובץ קטן יותר."));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve({ name: file.name, kind: kind, chars: 0,
          mediaDataUri: reader.result,
          text: (kind === "video" ? "סרטון" : "קובץ קול") +
            " שהמשתמש העלה כמקור: " + file.name +
            ". שבץ אותו במצגת במקום המתאים לסיפור עם התגית " +
            (kind === "video"
              ? '<video data-source-media="' + file.name + '" controls></video>'
              : '<audio data-source-media="' + file.name + '" controls></audio>') +
            " בלי src, המערכת תטמיע את הקובץ עצמו. בנה סביבו את ההסבר: " +
            "מה לצפות או להאזין לו לפני ואחרי." });
      };
      reader.onerror = function () { reject(new Error("קריאת הקובץ נכשלה")); };
      reader.readAsDataURL(file);
    });
  }
  PS.extractSourceText = function (file) {
    var name = (file && file.name) || "מקור";
    var ext = (name.split(".").pop() || "").toLowerCase();
    if (/^(mp4|webm|mov|m4v)$/.test(ext) ||
        /^video\//.test(file.type || "")) return mediaSource(file, "video");
    if (/^(mp3|wav|m4a|ogg|aac)$/.test(ext) ||
        /^audio\//.test(file.type || "")) return mediaSource(file, "audio");
    var read = ext === "docx" || ext === "pdf"
      ? file.arrayBuffer() : file.text();
    return Promise.resolve(read).then(function (data) {
      if (ext === "docx") return docxText(data);
      if (ext === "pdf") return pdfText(data);
      if (ext === "html" || ext === "htm") return stripHtml(data);
      if (ext === "rtf") return stripRtf(data);
      if (["txt", "md", "csv", "json", "text", ""].indexOf(ext) >= 0)
        return clean(data);
      throw new Error("סוג קובץ לא נתמך: " + name +
        ". אפשר txt, md, pdf, docx, html, csv, סרטון וקול.");
    }).then(function (text) {
      text = clean(text);
      if (text.length < 20)
        throw new Error("לא הצלחתי לקרוא טקסט מהקובץ " + name +
          ". אם זה PDF סרוק, העלו גרסת טקסט או docx.");
      var truncated = text.length > MAX_PER_FILE;
      return { name: name, chars: text.length, truncated: truncated,
        text: truncated ? text.slice(0, MAX_PER_FILE) : text };
    });
  };
  /* ---- source reliability control ----
     The user wants content only from reliable, good sources, true
     and accurate, with a source citation on the slides and any
     claim without an anchor marked. Uploaded files are assessed
     from visible signals (journal/guideline/institution/DOI vs
     blog/forum/social/opinion); the assessment travels into the
     prompt with a stable id per source ([S1], [S2]...) so the
     model cites by id and the audit below can verify every
     citation really points at an uploaded source. A citation the
     model invented is worse than none. */
  var STRONG_SIGNALS = [
    [/doi\s*[:.]|10\.\d{4,}\//i, "DOI"],
    [/\bPMID\b|pubmed/i, "PubMed"],
    [/peer[- ]review|שפיט|ביקורת עמיתים/i, "ביקורת עמיתים"],
    [/\b(journal|nejm|lancet|jama|bmj|nature|science|cell)\b|כתב עת/i, "כתב עת"],
    [/guideline|הנחיות קליניות|קווים מנחים/i, "הנחיות קליניות"],
    [/\b(WHO|CDC|FDA|EMA|NICE|AHA|ACC|ESC|AAO)\b|ארגון הבריאות העולמי|משרד הבריאות/i, "גוף רשמי"],
    [/university|אוניברסיט|בית חולים|hospital|medical center|מרכז רפואי/i, "מוסד אקדמי/רפואי"],
    [/meta-?analysis|systematic review|randomi[sz]ed|סקירה שיטתית|מטא-אנליזה/i, "מחקר מסכם"],
    [/abstract|methods|results|conclusion|תקציר|שיטות|תוצאות|מסקנות/i, "מבנה מאמר"],
    [/references|bibliography|מקורות|ביבליוגרפיה/i, "רשימת מקורות"]
  ];
  var WEAK_SIGNALS = [
    [/blog|בלוג/i, "בלוג"],
    [/forum|פורום|reddit|quora/i, "פורום"],
    [/facebook|instagram|tiktok|twitter|פייסבוק|אינסטגרם/i, "רשת חברתית"],
    [/opinion|דעה אישית|לדעתי|אני חושב/i, "דעה אישית"],
    [/sponsored|פרסומת|ממומן|קנו עכשיו/i, "תוכן שיווקי"],
    [/anonymous|אנונימי|מקור לא ידוע/i, "אנונימי"]
  ];
  PS.assessSourceReliability = function (source) {
    source = source || {};
    if (source.mediaDataUri || source.kind === "video" ||
        source.kind === "audio")
      return { level: "unknown", label: "מדיה שהועלתה, תוכן לא נבדק",
        reasons: ["אין תמלול, האמינות תלויה במקור ההקלטה"] };
    var hay = String(source.name || "") + "\n" +
      String(source.text || "").slice(0, 8000);
    var strong = [], weak = [];
    STRONG_SIGNALS.forEach(function (pair) {
      if (pair[0].test(hay)) strong.push(pair[1]); });
    WEAK_SIGNALS.forEach(function (pair) {
      if (pair[0].test(hay)) weak.push(pair[1]); });
    var hasYear = /\b(19|20)\d{2}\b/.test(hay);
    var hasAuthor = /(et al|מחברים|author)/i.test(hay);
    if (hasYear) strong.push("שנה");
    if (hasAuthor) strong.push("מחברים");
    var score = strong.length * 2 - weak.length * 2;
    var level = score >= 4 ? "high" : score >= 1 ? "medium"
      : weak.length ? "low" : "unknown";
    var label = { high: "מקור חזק", medium: "מקור סביר",
      low: "מקור חלש, זהירות", unknown: "אמינות לא ידועה" }[level];
    return { level: level, label: label, score: score,
      reasons: strong.concat(weak.map(function (w) {
        return "סימן חלש: " + w; })) };
  };
  PS.sourceId = function (index) { return "S" + (index + 1); };

  /* Reliability + citation rules, shared by every build prompt,
     with or without uploaded sources: facts only from reliable
     sources, no invented citations, a visible citation on every
     factual slide, and an unanchored claim is omitted or marked,
     never presented as established fact. */
  PS.reliabilityPromptLines = function (sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    var lines = [
      "אמינות, דיוק וציטוט מקורות, מחייב:",
      "- תוכן עובדתי מגיע רק ממקורות אמינים וטובים: הנחיות קליניות, כתבי עת שפיטים, גופים רשמיים (WHO, משרד הבריאות, איגודים מקצועיים), ספרי לימוד ומוסדות אקדמיים. בלוג, פורום, רשת חברתית, דעה אישית או תוכן שיווקי אינם בסיס לטענה עובדתית, ואם זה כל מה שיש, הטענה מסומנת כלא מאומתת או מושמטת.",
      "- אמיתי ומדויק לפני הכול: אל תמציא עובדות, מספרים, סטטיסטיקות, מינונים, שמות מחקרים, מחברים, שנים, כתבי עת או DOI. מספר שאינך בטוח בו לא נכתב כעובדה; עדיף טווח זהיר עם מקור, או להשמיט. ציטוט מדויק מהמקור, לא שכתוב שמשנה משמעות.",
      "- בכל שקף עובדתי, ובמיוחד שקף עם מספר, אחוז, מינון, המלצה או טענה רפואית, שים ציטוט מקור גלוי וקטן בתחתית השקף, מעוצב מהפלטה של המצגת: <cite class=\"source-cite\" data-source-ref=\"S1\">מקור: שם המקור</cite>. הטענה עצמה או האלמנט שמכיל אותה נושא data-source-ref של אותו מקור, כך שכל טענה מעוגנת במקור שלה.",
      "- טענה בלי עוגן מקור לא מוצגת כעובדה: או השמט אותה, או סמן אותה בגלוי על השקף כ\"ללא עוגן מקור, לבדיקה\" וגם בהערות הדובר. \"מחקרים מראים\" ו\"מומחים טוענים\" בלי שם מקור הם טענה בלי עוגן.",
      "- בשקף הסיום, בתוך מספר השקופיות שנדרש, רשימת מקורות קומפקטית של המקורות שצוטטו במצגת."
    ];
    if (sources.length) {
      lines.push("- המקורות שהועלו ממוספרים [S1], [S2] וכן הלאה, עם הערכת אמינות. צטט רק במזהים האלה, data-source-ref=\"S1\" למשל, ואל תמציא מזהה שלא קיים. מקור חלש או לא ידוע אינו בסיס יחיד לטענה; העדף את המקור החזק, ואם טענה נשענת רק על מקור חלש, סמן אותה כלא מאומתת.");
      if (scope === "only")
        lines.push("- במצב רק מתוך המקורות: כל טענה עובדתית מעוגנת במקור שהועלה, בלי יוצא מן הכלל. מה שלא במקורות לא נכנס, גם אם אתה יודע אותו.");
      else
        lines.push("- הרחבה מעבר למקורות שהועלו מותרת רק מידע אמין מהסוג שלמעלה, עם ציטוט גלוי בשם הגוף או ההנחיה, למשל <cite class=\"source-cite\" data-source-ref=\"ext\">מקור: WHO</cite>, ובהערות הדובר ציין מה מהמקור שהועלה ומה הרחבה. בלי שם מקור אמין, זו טענה בלי עוגן.");
    } else {
      lines.push("- לא הועלו מקורות: כל מספר, סטטיסטיקה או המלצה מקצועית נושאים ציטוט גלוי בשם מקור אמין שאתה בטוח בו, למשל <cite class=\"source-cite\" data-source-ref=\"ext\">מקור: הנחיות ESC</cite>. אם אינך בטוח במקור, השמט את המספר או סמן את הטענה כ\"ללא עוגן מקור, לבדיקה\". אל תמציא ציטוט שנראה אמיתי.");
    }
    return lines;
  };

  function slideBodies(html) {
    var src = String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ");
    var starts = [], re = /<section\b[^>]*>/gi, m;
    while ((m = re.exec(src)) !== null) {
      var cls = m[0].match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
      if (/\bdata-slide\b/i.test(m[0]) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
        starts.push({ at: m.index, end: m.index + m[0].length });
    }
    return starts.map(function (s, i) {
      var bodyEnd = i + 1 < starts.length ? starts[i + 1].at : src.length;
      var close = src.lastIndexOf("</section>", bodyEnd);
      return { index: i, body: src.slice(s.end,
        close > s.end ? close : bodyEnd) };
    });
  }
  function visibleText(body) {
    return String(body || "")
      .replace(/<aside\b[^>]*class=["'][^"']*notes[^"']*["'][\s\S]*?<\/aside>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim();
  }
  /* Deterministic anchor audit: factual claims (numbers, percents,
     doses, years, directives, vague attribution) on a slide with
     no valid citation are unanchored; a citation pointing at a
     source id that was never uploaded is an invented citation. */
  PS.auditSourceAnchors = function (html, sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    var known = {};
    sources.forEach(function (s, i) { known[PS.sourceId(i)] = s.name; });
    var issues = [], unanchored = [], invalidRefs = [];
    var citedSlides = 0, factualSlides = 0;
    slideBodies(html).forEach(function (slide) {
      var body = slide.body, text = visibleText(body);
      var refs = [], rm;
      var refRe = /data-source-ref\s*=\s*(["'])([^"']+)\1/gi;
      while ((rm = refRe.exec(body)) !== null) refs.push(rm[2].trim());
      var cites = body.match(/<cite\b[^>]*>[\s\S]*?<\/cite>/gi) || [];
      var citeText = cites.map(visibleText).join(" ");
      var validRef = refs.some(function (r) {
        return known[r] || r === "ext"; });
      refs.forEach(function (r) {
        if (/^S\d+$/i.test(r) && !known[r.toUpperCase()])
          invalidRefs.push({ slideIndex: slide.index, ref: r });
      });
      var namedSource = sources.some(function (s) {
        var stem = String(s.name || "").replace(/\.[^.]+$/, "");
        return stem.length > 3 && citeText.indexOf(stem) >= 0; });
      /* with uploaded sources, a cite anchors only by a real id,
         the ext marker, or the source's own name; a free-text cite
         naming nothing uploaded is not an anchor. With no uploads,
         a named reliable body in the cite is the anchor. */
      var anchored = validRef || namedSource ||
        (!sources.length && cites.length > 0 &&
          citeText.replace(/מקור\s*:?/g, "").trim().length > 2);
      if (anchored) citedSlides++;
      var claims = [];
      text.split(/(?<=[.!?。])\s+|\s{2,}/).forEach(function (chunk) {
        var c = chunk.trim();
        if (c.length < 8) return;
        if (/\d+\s*(%|אחוז|מ״ג|מ"ג|mg|מ״ל|ml|שנים|ימים|שעות|דקות|מקרים|חולים)/i.test(c) ||
            /\b(19|20)\d{2}\b/.test(c) ||
            /(מחקרים מראים|מומחים טוענים|studies show|research shows)/i.test(c) ||
            /(חובה|אסור|מומלץ|יש לתת|יש לבצע|must|should|recommended)/i.test(c) &&
              /\d/.test(c))
          claims.push(c.slice(0, 90));
      });
      var vague = /(מחקרים מראים|מומחים טוענים|studies show|research shows)/i.test(text);
      if (claims.length) factualSlides++;
      if (claims.length && !anchored)
        unanchored.push({ slideIndex: slide.index,
          claims: claims.slice(0, 3), vague: vague });
    });
    if (invalidRefs.length)
      issues.push({ code: "invented-citation",
        msg: "ציטוטי מקור מומצאים: " + invalidRefs.map(function (r) {
          return r.ref + " בשקופית " + (r.slideIndex + 1); }).join(", ") +
          ", מזהים שלא הועלו כמקור. צטט רק מקורות קיימים או הסר את הציטוט" });
    if (unanchored.length)
      issues.push({ code: "unanchored-claim",
        msg: unanchored.length + " שקופיות עם טענות עובדתיות בלי עוגן מקור (" +
          unanchored.map(function (u) {
            return "שקופית " + (u.slideIndex + 1) + ": \"" +
              u.claims[0] + "\""; }).join("; ") +
          "). הוסף ציטוט מקור גלוי <cite class=\"source-cite\" " +
          "data-source-ref=\"S1\">מקור: שם</cite> בתחתית השקף, או השמט " +
          "את הטענה, או סמן אותה בגלוי כ\"ללא עוגן מקור, לבדיקה\"" });
    return { issues: issues, unanchored: unanchored,
      invalidRefs: invalidRefs, citedSlides: citedSlides,
      factualSlides: factualSlides };
  };

  /* Last line of defence: a claim that survived the repair pass
     still unanchored gets a visible badge on its slide, so it is
     never presented as established fact. Idempotent. */
  PS.markUnanchoredClaims = function (html, sources, scope) {
    var audit = PS.auditSourceAnchors(html, sources, scope);
    if (!audit.unanchored.length)
      return { html: String(html || ""), marked: 0, audit: audit };
    var src = String(html || "");
    var starts = [], re = /<section\b[^>]*>/gi, m;
    var clean = src.replace(/<script[\s\S]*?<\/script>/gi, function (b) {
      return b.replace(/<section/gi, "<x-section"); });
    while ((m = re.exec(clean)) !== null) {
      var cls = m[0].match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
      if (/\bdata-slide\b/i.test(m[0]) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
        starts.push(m.index);
    }
    var badge = '<div class="ps-unanchored" data-ps-unanchored="1" ' +
      'style="position:absolute;bottom:18px;inset-inline-start:22px;' +
      'z-index:60;font-size:15px;font-weight:700;padding:6px 12px;' +
      'border-radius:999px;background:rgba(180,83,9,.92);color:#fff;' +
      'box-shadow:0 4px 14px rgba(0,0,0,.35)">⚠ טענה ללא עוגן מקור, ' +
      'לבדיקה</div>';
    var marked = 0, out = src;
    audit.unanchored.slice().reverse().forEach(function (u) {
      var at = starts[u.slideIndex];
      if (at == null) return;
      var nextAt = starts[u.slideIndex + 1];
      var sliceEnd = nextAt == null ? out.length : nextAt;
      var close = out.lastIndexOf("</section>", sliceEnd);
      if (close <= at) return;
      if (out.slice(at, close).indexOf("data-ps-unanchored") >= 0) return;
      out = out.slice(0, close) + badge + out.slice(close);
      marked++;
    });
    return { html: out, marked: marked, audit: audit };
  };

  PS.sourcesPromptLines = function (sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    if (!sources.length) return [];
    var total = 0, blocks = [];
    sources.forEach(function (s, i) {
      if (total >= MAX_TOTAL) return;
      var text = s.text.slice(0, MAX_TOTAL - total);
      total += text.length;
      var rel = PS.assessSourceReliability(s);
      blocks.push("--- מקור [" + PS.sourceId(i) + "]: " + s.name +
        " (" + rel.label +
        (rel.reasons.length ? "; " + rel.reasons.join(", ") : "") +
        ") ---\n" + text);
    });
    var rule = scope === "only"
      ? "בנה את המצגת רק מתוך המקורות שלמטה: כל עובדה, מספר וטענה חייבים לבוא מהם. אם משהו לא במקורות, אל תמציא אותו. אפשר לארגן, להסביר ולחבר בין חלקי המקור, אבל לא להוסיף ידע חיצוני."
      : "המקורות שלמטה הם הבסיס למצגת: העובדות והמספרים מהם קודמים, ואפשר להרחיב מעבר להם בידע נוסף, דוגמאות והקשר, כל עוד אין סתירה למקור. ציין בהערות הדובר מה הגיע מהמקור ומה הרחבה.";
    return ["מקורות שהמשתמש העלה:", rule]
      .concat(PS.reliabilityPromptLines(sources, scope))
      .concat([blocks.join("\n\n"), "--- סוף המקורות ---"]);
  };
})();
