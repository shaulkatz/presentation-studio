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
  PS.sourcesPromptLines = function (sources, scope) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    if (!sources.length) return [];
    var total = 0, blocks = [];
    sources.forEach(function (s) {
      if (total >= MAX_TOTAL) return;
      var text = s.text.slice(0, MAX_TOTAL - total);
      total += text.length;
      blocks.push("--- מקור: " + s.name + " ---\n" + text);
    });
    var rule = scope === "only"
      ? "בנה את המצגת רק מתוך המקורות שלמטה: כל עובדה, מספר וטענה חייבים לבוא מהם. אם משהו לא במקורות, אל תמציא אותו. אפשר לארגן, להסביר ולחבר בין חלקי המקור, אבל לא להוסיף ידע חיצוני."
      : "המקורות שלמטה הם הבסיס למצגת: העובדות והמספרים מהם קודמים, ואפשר להרחיב מעבר להם בידע נוסף, דוגמאות והקשר, כל עוד אין סתירה למקור. ציין בהערות הדובר מה הגיע מהמקור ומה הרחבה.";
    return ["מקורות שהמשתמש העלה:", rule,
      blocks.join("\n\n"), "--- סוף המקורות ---"];
  };
})();
