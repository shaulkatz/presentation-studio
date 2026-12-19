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
     and accurate, but the presentation itself stays clean: no
     source, reliability score, citation or unanchored warning is
     visible on a slide. Citations and anchors live only in the
     speaker notes; reliability control stays in the build, the
     audit and the build summary. Uploaded files are assessed
     from visible signals (journal/guideline/institution/DOI vs
     blog/forum/social/opinion); the assessment travels into the
     prompt with a stable id per source ([S1], [S2]...) so the
     model cites by id in the notes and the audit below can verify
     every citation really points at an uploaded source. A citation
     the model invented is worse than none. */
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
     sources, no invented citations, and every citation/anchor in
     the speaker notes only. The visible slide stays clean: no
     source line, no reliability label, no [S1] marker and no
     unanchored badge. Control is reported in the build summary. */
  PS.reliabilityPromptLines = function (sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    var lines = [
      "אמינות, דיוק וציטוט מקורות, מחייב:",
      "- תוכן עובדתי מגיע רק ממקורות אמינים וטובים: הנחיות קליניות, כתבי עת שפיטים, גופים רשמיים (WHO, משרד הבריאות, איגודים מקצועיים), ספרי לימוד ומוסדות אקדמיים. בלוג, פורום, רשת חברתית, דעה אישית או תוכן שיווקי אינם בסיס לטענה עובדתית, ואם זה כל מה שיש, הטענה מסומנת בהערות הדובר כלא מאומתת או מושמטת.",
      "- אמיתי ומדויק לפני הכול: אל תמציא עובדות, מספרים, סטטיסטיקות, מינונים, שמות מחקרים, מחברים, שנים, כתבי עת או DOI. מספר שאינך בטוח בו לא נכתב כעובדה; עדיף טווח זהיר עם עוגן בהערות, או להשמיט. ציטוט מדויק מהמקור, לא שכתוב שמשנה משמעות.",
      "- המצגת עצמה נקייה: על השקף הנראה אין מקור, אין מדד או הערכת אמינות, אין [S1], אין שורת \"מקור:\", אין רשימת מקורות ואין תג \"ללא עוגן\". אל תשים data-source-ref על טענה או אלמנט נראה. כל הציטוטים והעוגנים נמצאים רק בהערות הדובר (<aside class=\"notes\"> במצגת HTML, או שדה notes במתווה).",
      "- בכל שקף עובדתי, ובמיוחד שקף עם מספר, אחוז, מינון, המלצה או טענה רפואית, כתוב בהערות הדובר בלבד את העוגן המדויק של כל טענה, למשל: <cite class=\"source-cite\" data-source-ref=\"S1\">מקור: [S1] שם המקור, הטענה המדויקת שממנו הגיעה</cite>. במתווה כתוב את אותה שורה בתוך notes בלבד.",
      "- טענה בלי עוגן מקור לא מוצגת כעובדה: או השמט אותה, או כתוב בהערות הדובר בלבד \"ללא עוגן מקור, לבדיקה\" ליד הטענה. \"מחקרים מראים\" ו\"מומחים טוענים\" בלי שם מקור בהערות הם טענה בלי עוגן.",
      "- רשימת המקורות המלאה נמצאת רק בהערות הדובר של שקף הסיום, לא על השקף הנראה ולא כשקף נוסף מעבר למספר שנדרש."
    ];
    if (sources.length) {
      lines.push("- המקורות שהועלו ממוספרים [S1], [S2] וכן הלאה, עם הערכת אמינות לבקרת הבנייה בלבד. צטט רק במזהים האלה ורק בהערות הדובר, data-source-ref=\"S1\" למשל בתוך aside.notes, ואל תמציא מזהה שלא קיים. מקור חלש או לא ידוע אינו בסיס יחיד לטענה; העדף את המקור החזק, ואם טענה נשענת רק על מקור חלש, סמן אותה בהערות כלא מאומתת.");
      if (scope === "only")
        lines.push("- במצב רק מתוך המקורות: כל טענה עובדתית מעוגנת בהערות הדובר במקור שהועלה, בלי יוצא מן הכלל. מה שלא במקורות לא נכנס, גם אם אתה יודע אותו.");
      else
        lines.push("- הרחבה מעבר למקורות שהועלו מותרת רק מידע אמין מהסוג שלמעלה, עם ציטוט בהערות הדובר בלבד בשם הגוף או ההנחיה, למשל <cite class=\"source-cite\" data-source-ref=\"ext\">מקור: WHO</cite> בתוך aside.notes, ובהערות ציין מה מהמקור שהועלה ומה הרחבה. בלי שם מקור אמין בהערות, זו טענה בלי עוגן.");
    } else {
      lines.push("- לא הועלו מקורות: כל מספר, סטטיסטיקה או המלצה מקצועית מקבלים עוגן בהערות הדובר בלבד בשם מקור אמין שאתה בטוח בו, למשל <cite class=\"source-cite\" data-source-ref=\"ext\">מקור: הנחיות ESC</cite> בתוך aside.notes. אם אינך בטוח במקור, השמט את המספר או סמן בהערות \"ללא עוגן מקור, לבדיקה\". אל תמציא ציטוט שנראה אמיתי.");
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
  var NOTES_RE = /<aside\b[^>]*class\s*=\s*(["'])[^"']*\bnotes\b[^"']*\1[^>]*>[\s\S]*?<\/aside\s*>/gi;
  function plainText(body) {
    return String(body || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, " ").trim();
  }
  function notesHtml(body) {
    return (String(body || "").match(NOTES_RE) || []).join("\n");
  }
  function visibleHtml(body) {
    return String(body || "").replace(NOTES_RE, " ");
  }
  function visibleText(body) { return plainText(visibleHtml(body)); }
  function sourceRefsIn(html) {
    var refs = [], rm;
    var refRe = /data-source-ref\s*=\s*(["'])([^"']+)\1/gi;
    while ((rm = refRe.exec(String(html || ""))) !== null)
      refs.push(rm[2].trim());
    return refs;
  }
  function sourceCitesIn(html) {
    return String(html || "").match(/<cite\b[^>]*>[\s\S]*?<\/cite\s*>/gi) || [];
  }
  var VISIBLE_SOURCE_TEXT_RE =
    /(?:^|\s)(?:מקור\s*:|מקורות\s*:|רשימת מקורות|טענה ללא עוגן|ללא עוגן מקור|מדד אמינות|הערכת אמינות|מקור חזק|מקור סביר|מקור חלש|אמינות לא ידועה|\[S\d+\])(?:\s|$)/i;

  /* Deterministic anchor audit. A citation anchors a claim only
     from inside aside.notes. Anything source/reliability-shaped on
     the visible slide is its own issue and never counts as an
     anchor, so a model that puts the citation at the bottom of
     the slide cannot pass by doing exactly what the user banned.
     A citation pointing at a source id that was never uploaded is
     an invented citation wherever it sits. */
  PS.auditSourceAnchors = function (html, sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    var known = {};
    sources.forEach(function (s, i) { known[PS.sourceId(i)] = s.name; });
    var issues = [], unanchored = [], invalidRefs = [], visibleMarks = [];
    var citedSlides = 0, factualSlides = 0;
    slideBodies(html).forEach(function (slide) {
      var body = slide.body;
      var notes = notesHtml(body), visible = visibleHtml(body);
      var text = plainText(visible);
      var noteRefs = sourceRefsIn(notes);
      var visibleRefs = sourceRefsIn(visible);
      var noteCites = sourceCitesIn(notes);
      var visibleCites = sourceCitesIn(visible).filter(function (cite) {
        return /source-cite|data-source-ref/i.test(cite) ||
          VISIBLE_SOURCE_TEXT_RE.test(plainText(cite));
      });
      var visibleBadge = /data-ps-unanchored|ps-unanchored/i.test(visible);
      if (visibleRefs.length || visibleCites.length || visibleBadge ||
          VISIBLE_SOURCE_TEXT_RE.test(text))
        visibleMarks.push({ slideIndex: slide.index,
          refs: visibleRefs, cites: visibleCites.length,
          badge: visibleBadge });
      noteRefs.concat(visibleRefs).forEach(function (r) {
        if (/^S\d+$/i.test(r) && !known[r.toUpperCase()])
          invalidRefs.push({ slideIndex: slide.index, ref: r });
      });
      var citeText = noteCites.map(plainText).join(" ");
      var notesText = plainText(notes);
      var validRef = noteRefs.some(function (r) {
        return known[r] || r === "ext"; });
      var namedSource = sources.some(function (s) {
        var stem = String(s.name || "").replace(/\.[^.]+$/, "");
        return stem.length > 3 &&
          (citeText.indexOf(stem) >= 0 || notesText.indexOf(stem) >= 0) &&
          /(מקור|\[S\d+\]|data-source-ref)/i.test(notes);
      });
      /* With uploaded sources, notes anchor only by a real id, the
         ext marker, or the source's own name in a notes citation.
         With no uploads, a named reliable body cited in the notes
         is the anchor. Visible citations never anchor. */
      var anchored = validRef || namedSource ||
        (!sources.length && noteCites.length > 0 &&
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
    if (visibleMarks.length)
      issues.push({ code: "visible-source-mark",
        msg: "מקור, אמינות או עוגן הופיעו על השקף הנראה ב" +
          visibleMarks.map(function (v) {
            return "שקופית " + (v.slideIndex + 1); }).join(", ") +
          ". המצגת חייבת להישאר נקייה: העבר כל ציטוט, [S1], שורת מקור, " +
          "מדד אמינות ותג ללא עוגן להערות הדובר בלבד" });
    if (invalidRefs.length)
      issues.push({ code: "invented-citation",
        msg: "ציטוטי מקור מומצאים: " + invalidRefs.map(function (r) {
          return r.ref + " בשקופית " + (r.slideIndex + 1); }).join(", ") +
          ", מזהים שלא הועלו כמקור. צטט בהערות הדובר רק מקורות קיימים או הסר את הציטוט" });
    if (unanchored.length)
      issues.push({ code: "unanchored-claim",
        msg: unanchored.length + " שקופיות עם טענות עובדתיות בלי עוגן מקור בהערות הדובר (" +
          unanchored.map(function (u) {
            return "שקופית " + (u.slideIndex + 1) + ": \"" +
              u.claims[0] + "\""; }).join("; ") +
          "). הוסף בהערות הדובר בלבד <cite class=\"source-cite\" " +
          "data-source-ref=\"S1\">מקור: שם והטענה שממנו הגיעה</cite> " +
          "בתוך aside.notes, או השמט את הטענה, או סמן בהערות בלבד " +
          "\"ללא עוגן מקור, לבדיקה\". שום דבר מזה לא על השקף הנראה" });
    return { issues: issues, unanchored: unanchored,
      invalidRefs: invalidRefs, visibleMarks: visibleMarks,
      citedSlides: citedSlides, factualSlides: factualSlides };
  };

  function escapeHtmlText(t) {
    return String(t || "").replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function slideStartTags(src) {
    var starts = [], re = /<section\b[^>]*>/gi, m;
    var blocked = [];
    var blockRe = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, bm;
    while ((bm = blockRe.exec(src)) !== null)
      blocked.push([bm.index, bm.index + bm[0].length]);
    while ((m = re.exec(src)) !== null) {
      if (blocked.some(function (b) {
        return m.index >= b[0] && m.index < b[1]; })) continue;
      var cls = m[0].match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i);
      if (/\bdata-slide\b/i.test(m[0]) ||
          (cls && cls[2].split(/\s+/).indexOf("slide") >= 0))
        starts.push({ at: m.index, end: m.index + m[0].length });
    }
    return starts;
  }
  /* Move every structured source/reliability mark off the visible
     slide and into that slide's speaker notes. This is the hard
     guarantee behind the prompt: even if a model (or an older
     saved deck) put a citation line or an unanchored badge on the
     slide, the deck the user presents is clean and the anchor is
     preserved where only the presenter sees it. Idempotent. */
  PS.cleanVisibleSourceCitations = function (html) {
    var src = String(html || "");
    var starts = slideStartTags(src);
    if (!starts.length) return { html: src, moved: 0 };
    var moved = 0, out = "", cursor = 0;
    starts.forEach(function (start, i) {
      var segEnd = i + 1 < starts.length ? starts[i + 1].at : src.length;
      var segment = src.slice(start.at, segEnd);
      var closeAt = segment.toLowerCase().indexOf("</section>");
      var slidePart = closeAt >= 0 ? segment.slice(0, closeAt) : segment;
      var tail = closeAt >= 0 ? segment.slice(closeAt) : "";
      var notes = slidePart.match(NOTES_RE) || [];
      var placeholder = "\u0001PS_NOTES_" + i + "\u0001";
      var notesSeen = 0;
      var visible = slidePart.replace(NOTES_RE, function () {
        return notesSeen++ === 0 ? placeholder : "";
      });
      var carried = [];
      function carry(item) {
        if (item && carried.indexOf(item) < 0) carried.push(item);
      }
      /* visible citation elements move whole into the notes */
      visible = visible.replace(
        /<cite\b[^>]*>[\s\S]*?<\/cite\s*>/gi, function (cite) {
          if (!/source-cite|data-source-ref/i.test(cite) &&
              !VISIBLE_SOURCE_TEXT_RE.test(plainText(cite))) return cite;
          carry(cite); moved++; return "";
        });
      /* old visible unanchored badges become a notes warning */
      visible = visible.replace(
        /<([a-z][\w-]*)\b[^>]*(?:data-ps-unanchored|class\s*=\s*(["'])[^"']*\bps-unanchored\b[^"']*\2)[^>]*>[\s\S]*?<\/\1\s*>/gi,
        function (badge) {
          carry('<p data-ps-unanchored="1">' +
            escapeHtmlText(plainText(badge) ||
              "⚠ טענה ללא עוגן מקור, לבדיקה") + "</p>");
          moved++; return "";
        });
      /* standalone visible source/reliability lines move too */
      visible = visible.replace(
        /<(p|div|span|li|footer|small)\b[^>]*>([^<]{1,240})<\/\1\s*>/gi,
        function (whole, tag, inner) {
          var text = plainText(inner);
          if (!/^(?:⚠\s*)?(?:מקור\s*:|מקורות\s*:|רשימת מקורות\b|טענה ללא עוגן|ללא עוגן מקור|מדד אמינות|הערכת אמינות|מקור חזק\b|מקור סביר\b|מקור חלש\b|אמינות לא ידועה\b|\[S\d+\]\s*:)/i.test(text))
            return whole;
          carry("<p>" + escapeHtmlText(text) + "</p>");
          moved++; return "";
        });
      /* a data-source-ref on a visible element is an anchor in the
         wrong place: preserve it as a notes citation, strip the
         attribute from the slide */
      visible = visible.replace(
        /\sdata-source-ref\s*=\s*(["'])([^"']+)\1/gi,
        function (whole, quote, ref) {
          ref = ref.trim();
          carry('<cite class="source-cite" data-source-ref="' +
            escapeHtmlText(ref) + '">מקור: [' +
            escapeHtmlText(ref) + "]</cite>");
          moved++; return "";
        });
      var notesHtmlAll = notes.join("\n");
      if (carried.length) {
        var additions = carried.filter(function (item) {
          return notesHtmlAll.indexOf(item) < 0; });
        if (notes.length) {
          var first = notes[0];
          var upgraded = first.replace(/<\/aside\s*>$/i,
            (additions.length ? "\n" + additions.join("\n") + "\n" : "") +
            "</aside>");
          notesHtmlAll = upgraded +
            (notes.length > 1 ? "\n" + notes.slice(1).join("\n") : "");
          visible = visible.replace(placeholder, notesHtmlAll);
        } else {
          visible += '\n<aside class="notes">' +
            additions.join("\n") + "</aside>\n";
        }
      } else {
        visible = visible.replace(placeholder, notesHtmlAll);
      }
      out += src.slice(cursor, start.at) + visible + tail;
      cursor = segEnd;
    });
    out += src.slice(cursor);
    return { html: out, moved: moved };
  };

  /* Last line of defence: visible source marks are moved into the
     notes, then a claim still unanchored after the repair pass gets
     its warning in the speaker notes only. The slide stays clean;
     the build summary is where the user hears about it. Idempotent. */
  PS.markUnanchoredClaims = function (html, sources, scope) {
    var cleaned = PS.cleanVisibleSourceCitations(html);
    var audit = PS.auditSourceAnchors(cleaned.html, sources, scope);
    if (!audit.unanchored.length)
      return { html: cleaned.html, marked: 0, moved: cleaned.moved,
        audit: audit };
    var src = cleaned.html;
    var starts = slideStartTags(src);
    var marked = 0, out = src;
    audit.unanchored.slice().reverse().forEach(function (u) {
      var start = starts[u.slideIndex];
      if (!start) return;
      var segEnd = starts[u.slideIndex + 1]
        ? starts[u.slideIndex + 1].at : out.length;
      var segment = out.slice(start.at, segEnd);
      var closeAt = segment.toLowerCase().indexOf("</section>");
      if (closeAt < 0) return;
      var slidePart = segment.slice(0, closeAt);
      if (/data-ps-unanchored/i.test(notesHtml(slidePart))) return;
      var warning = '<p data-ps-unanchored="1">⚠ טענה ללא עוגן מקור, ' +
        "לבדיקה: " + escapeHtmlText(u.claims.join("; ")) + "</p>";
      var notes = slidePart.match(NOTES_RE) || [];
      var nextSlide;
      if (notes.length) {
        var notesSeen = 0;
        nextSlide = slidePart.replace(NOTES_RE, function (block) {
          return notesSeen++ === 0
            ? block.replace(/<\/aside\s*>$/i, "\n" + warning + "\n</aside>")
            : block;
        });
      } else {
        nextSlide = slidePart + '\n<aside class="notes">' + warning +
          "</aside>\n";
      }
      out = out.slice(0, start.at) + nextSlide +
        segment.slice(closeAt) + out.slice(segEnd);
      marked++;
    });
    return { html: out, marked: marked, moved: cleaned.moved,
      audit: PS.auditSourceAnchors(out, sources, scope) };
  };

  /* Reliability in the build summary, never on the slide: what was
     checked, how many factual slides carry a notes anchor, what
     was moved off the visible slide, and what still needs checking. */
  PS.reliabilitySummary = function (audit, sources, moved, marked) {
    audit = audit || {};
    sources = (sources || []).filter(function (s) { return s && s.text; });
    var parts = ["בקרת אמינות: ציטוטים ועוגנים בהערות הדובר בלבד, " +
      "השקפים נקיים ממקור וממדד אמינות"];
    if (sources.length) {
      var labels = sources.map(function (s, i) {
        return "[" + PS.sourceId(i) + "] " +
          PS.assessSourceReliability(s).label; });
      parts.push("מקורות: " + labels.join(", "));
    }
    if (audit.factualSlides)
      parts.push(audit.citedSlides + " מתוך " + audit.factualSlides +
        " שקופיות עובדתיות עם עוגן בהערות");
    else if (audit.citedSlides)
      parts.push(audit.citedSlides +
        " שקופיות עם עוגן מקור בהערות");
    if (moved) parts.push(moved +
      " סימוני מקור הועברו מהשקף להערות הדובר");
    if (marked || (audit.unanchored || []).length)
      parts.push((marked || audit.unanchored.length) +
        " שקופיות עם טענה ללא עוגן סומנו בהערות הדובר לבדיקה");
    if ((audit.invalidRefs || []).length)
      parts.push(audit.invalidRefs.length +
        " ציטוטים למזהה שלא הועלה נמצאו בביקורת");
    return parts.join(". ") + ".";
  };

  /* Structured/template decks: source and reliability lines belong
     in the item notes, never in visible fields. Moves standalone
     source lines out of visible text and strips [S1]-style markers
     from what the audience sees, preserving them in the notes. */
  PS.cleanStructuredSourceMarks = function (item) {
    if (!item || typeof item !== "object") return item;
    var carried = [];
    function carry(line) {
      line = String(line || "").trim();
      if (line && carried.indexOf(line) < 0) carried.push(line);
    }
    function cleanVisible(value) {
      if (typeof value !== "string") return value;
      var kept = [];
      value.split(/\n+/).forEach(function (line) {
        var text = line.trim();
        if (/^(?:⚠\s*)?(?:מקור\s*:|מקורות\s*:|רשימת מקורות\b|טענה ללא עוגן|ללא עוגן מקור|מדד אמינות|הערכת אמינות|מקור חזק\b|מקור סביר\b|מקור חלש\b|אמינות לא ידועה\b|\[S\d+\]\s*:)/i.test(text)) {
          carry(text); return;
        }
        var refs = text.match(/\[S\d+\]/gi) || [];
        refs.forEach(function (r) { carry("מקור: " + r); });
        text = text.replace(/\s*\[S\d+\]/gi, "")
          .replace(/\s*\(מקור:[^)]*\)/gi, function (m) {
            carry(m.trim().replace(/^\(|\)$/g, "")); return ""; })
          .replace(/\s{2,}/g, " ").trim();
        if (text) kept.push(text);
      });
      return kept.join("\n");
    }
    function cleanArray(arr) {
      return (arr || []).map(cleanVisible).filter(function (v) {
        return typeof v !== "string" || v.trim(); });
    }
    ["heading", "caption", "big", "subtitle", "closingHeading",
     "closingText"].forEach(function (key) {
      if (typeof item[key] === "string") item[key] = cleanVisible(item[key]);
    });
    ["bullets", "left", "right"].forEach(function (key) {
      if (Array.isArray(item[key])) item[key] = cleanArray(item[key]);
    });
    if (item.visualPlan && Array.isArray(item.visualPlan.steps))
      item.visualPlan.steps.forEach(function (step) {
        ["title", "caption", "scene"].forEach(function (key) {
          if (typeof step[key] === "string")
            step[key] = cleanVisible(step[key]);
        });
        if (Array.isArray(step.labels))
          step.labels = step.labels.map(function (label) {
            if (label && typeof label.text === "string")
              label.text = cleanVisible(label.text);
            return label;
          });
      });
    if (carried.length) {
      var notes = String(item.notes || "").trim();
      carried.forEach(function (line) {
        if (notes.indexOf(line) < 0)
          notes += (notes ? "\n" : "") + line;
      });
      item.notes = notes;
    }
    return item;
  };

  /* Image/source credit is attribution for the presenter, not
     slide furniture: it lives in the speaker notes. */
  PS.appendSourceCreditToNotes = function (slide, credit) {
    credit = String(credit || "").trim();
    if (!slide || !credit) return slide;
    var line = /^מקור/.test(credit) ? credit : "מקור תמונה: " + credit;
    var notes = String(slide.notes || "").trim();
    if (notes.indexOf(credit) < 0)
      slide.notes = notes ? notes + "\n" + line : line;
    return slide;
  };
  PS.slideNotesWithCredits = function (slide) {
    if (!slide) return "";
    var notes = String(slide.notes || "").trim();
    (slide.elements || []).forEach(function (el) {
      var credit = el && (el.credit ||
        (el.role === "credit" ? el.text : ""));
      credit = String(credit || "").trim();
      if (credit && notes.indexOf(credit) < 0)
        notes += (notes ? "\n" : "") +
          (/^מקור/.test(credit) ? credit : "מקור תמונה: " + credit);
    });
    return notes;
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
