/* Source files for a new deck: article, notes, document.
   Text is extracted in the browser, nothing is uploaded anywhere.
   Supported: txt/md/csv/json/html/rtf, docx (zip + document.xml),
   pdf (FlateDecode text streams, best effort).

   Extraction runs in a Web Worker, never on the page thread.
   Budgeted, yielding extraction on the main thread still froze
   Chrome on a real article ("page unresponsive"): one
   pathological PDF stream can keep a synchronous scan busy far
   longer than any yield interval. So the whole extractor is a
   self-contained factory (createSourceExtractor) that is
   serialised into a Blob worker; the File itself is posted to
   the worker, progress comes back as messages, and cancel,
   timeout or a silent-worker watchdog terminate the worker
   outright. The page stays responsive no matter what the file
   contains. The same factory is the in-process fallback for
   environments without Worker/Blob-URL support (tests, very old
   browsers), still under budgets: one stream at a time,
   image/font/metadata streams skipped from their dictionary,
   capped streamed decompression, linear bounded text scanning,
   and a bounded raw-text budget. A long article is NOT kept
   head-only: extraction scans far enough to reach the discussion
   and conclusions, then keeps a 30k excerpt made of the opening,
   conclusion/discussion/domain passages and the ending, because
   an article whose conclusions are divided by domain loses its
   heart when only the first pages survive. */
(function () {
  var MAX_TOTAL = 70000;
  /* Self-contained extraction core. It must not reference anything
     from this outer scope: its source is serialised into the
     worker, and the worker test runs exactly that serialised
     code with no page globals around it. */
  function createSourceExtractor(coreExcerpt) {
  var MAX_PER_FILE = 30000;
  /* Raw scan budget: enough to reach the end of a long article
     (about 40k words) while the kept source stays 30k. The old
     36k early stop kept only the opening pages, so conclusions
     by domain near the end never reached the model at all. */
  var TARGET_TEXT = 240000;
  var MAX_SOURCE_BYTES = 30 * 1024 * 1024;   /* pdf/docx */
  var MAX_TEXT_READ = 1536 * 1024;           /* txt/html/rtf slice */
  var MAX_STREAM_COMPRESSED = 3 * 1024 * 1024;
  var MAX_STREAM_INFLATED = 1536 * 1024;
  var MAX_INFLATED_TOTAL = 6 * 1024 * 1024;
  var MAX_DOCX_XML = 4 * 1024 * 1024;

  function clean(t) {
    return String(t || "").replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function yieldToBrowser() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }
  function cancelledError() {
    var e = new Error("העלאת המקור בוטלה");
    e.name = "AbortError"; e.code = "source-cancelled";
    return e;
  }
  /* One extraction job: progress, cancellation, deadline. */
  function makeJob(options) {
    options = options || {};
    var deadline = Date.now() + (options.timeoutMs || 60000);
    var job = {
      signal: options.signal || null,
      truncated: false,
      check: function () {
        if (job.signal && job.signal.aborted) throw cancelledError();
        if (Date.now() > deadline) {
          var e = new Error("קריאת המקור לקחה יותר מדי זמן ונעצרה. " +
            "נסו קובץ קטן יותר, או גרסת טקסט/docx של המאמר.");
          e.code = "source-timeout"; throw e;
        }
      },
      report: function (phase, percent, message) {
        if (typeof options.onProgress !== "function") return;
        try {
          options.onProgress({ phase: phase,
            percent: percent == null ? null
              : Math.max(0, Math.min(100, Math.round(percent))),
            message: message || "" });
        } catch (e) { /* a broken progress listener must not kill extraction */ }
      },
      /* Yield, then re-check cancellation/deadline. */
      breathe: function () {
        return yieldToBrowser().then(function () { job.check(); });
      }
    };
    return job;
  }

  /* Read a file (or a bounded slice of it) in chunks, reporting
     progress and honouring cancellation, instead of one opaque
     arrayBuffer()/text() that gives the user nothing to look at. */
  function readFileBytes(file, cap, job, phaseLabel) {
    job.check();
    var size = typeof file.size === "number" ? file.size : null;
    var limit = cap || size || MAX_SOURCE_BYTES;
    var target = size == null ? limit : Math.min(size, limit);
    var blob = file;
    if (size != null && size > limit && typeof file.slice === "function")
      blob = file.slice(0, limit);
    if (blob && typeof blob.stream === "function") {
      var reader = blob.stream().getReader();
      var chunks = [], got = 0;
      var onAbort = function () {
        try { reader.cancel(); } catch (e) { /* already closed */ }
      };
      if (job.signal && job.signal.addEventListener)
        job.signal.addEventListener("abort", onAbort, { once: true });
      function step() {
        job.check();
        return reader.read().then(function (r) {
          if (r.done) {
            if (job.signal && job.signal.removeEventListener)
              job.signal.removeEventListener("abort", onAbort);
            job.check();
            var out = new Uint8Array(got), at = 0;
            chunks.forEach(function (c) { out.set(c, at); at += c.length; });
            return out;
          }
          var chunk = r.value;
          if (got + chunk.length > limit)
            chunk = chunk.slice(0, limit - got);
          chunks.push(chunk); got += chunk.length;
          job.report("reading",
            target ? (got / target) * 40 : null,
            phaseLabel || "קורא את הקובץ");
          if (got >= limit) {
            try { reader.cancel(); } catch (e) { /* done anyway */ }
            job.truncated = size == null || size > limit;
            return stepDone();
          }
          return step();
        });
      }
      function stepDone() {
        if (job.signal && job.signal.removeEventListener)
          job.signal.removeEventListener("abort", onAbort);
        var out = new Uint8Array(got), at = 0;
        chunks.forEach(function (c) { out.set(c, at); at += c.length; });
        return out;
      }
      return step().catch(function (err) {
        if (job.signal && job.signal.aborted) throw cancelledError();
        throw err;
      });
    }
    /* Fallback for file-like objects without stream() (tests). */
    var read = typeof blob.arrayBuffer === "function"
      ? blob.arrayBuffer()
      : Promise.resolve(blob.text ? blob.text() : "")
          .then(function (t) { return new TextEncoder().encode(t).buffer; });
    return Promise.resolve(read).then(function (buf) {
      job.check();
      job.report("reading", 40, phaseLabel || "קורא את הקובץ");
      return new Uint8Array(buf);
    });
  }

  function decodeEntities(t) {
    return String(t).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }
  /* Linear tag stripper over a bounded slice, yielding between
     chunks; script/style bodies are skipped, not regex-scanned. */
  function stripHtml(t, job) {
    var src = String(t), lower = src.toLowerCase();
    var out = [], outLen = 0, i = 0;
    function push(t) { if (t) { out.push(t); outLen += t.length; } }
    function step() {
      var until = Math.min(src.length, i + 131072);
      while (i < until) {
        var lt = src.indexOf("<", i);
        if (lt < 0 || lt >= until) { push(src.slice(i, until)); i = until; break; }
        if (lt > i) push(src.slice(i, lt));
        var skip = null;
        if (lower.startsWith("<script", lt)) skip = "</script>";
        else if (lower.startsWith("<style", lt)) skip = "</style>";
        if (skip) {
          var endSkip = lower.indexOf(skip, lt);
          i = endSkip < 0 ? src.length : endSkip + skip.length;
          push(" ");
          continue;
        }
        var gt = src.indexOf(">", lt);
        if (gt < 0) { i = src.length; break; }
        push(" ");
        i = gt + 1;
      }
      job.report("extracting", 40 + (src.length ? (i / src.length) * 55 : 55),
        "מחלץ טקסט");
      if (i < src.length && outLen < TARGET_TEXT)
        return job.breathe().then(step);
      if (i < src.length) job.truncated = true;
      return clean(decodeEntities(out.join("")));
    }
    return step();
  }
  function stripRtf(t) {
    return clean(String(t).replace(/\\par[d]?\b/g, "\n")
      .replace(/\\'([0-9a-f]{2})/gi, function (m, h) {
        return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\\[a-z]+-?\d* ?/gi, "").replace(/[{}]/g, ""));
  }

  /* Streamed, capped inflate: a zip/PDF bomb or a huge image stream
     is cut off at the cap instead of materialising in memory. */
  function inflateCapped(bytes, format, cap, job) {
    if (typeof DecompressionStream === "undefined")
      return Promise.reject(new Error("no-decompression"));
    var reader = new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream(format)).getReader();
    var chunks = [], got = 0, truncated = false;
    var onAbort = function () {
      try { reader.cancel(); } catch (e) { /* already closed */ }
    };
    if (job.signal && job.signal.addEventListener)
      job.signal.addEventListener("abort", onAbort, { once: true });
    function finish() {
      if (job.signal && job.signal.removeEventListener)
        job.signal.removeEventListener("abort", onAbort);
      var out = new Uint8Array(got), at = 0;
      chunks.forEach(function (c) { out.set(c, at); at += c.length; });
      return { bytes: out, truncated: truncated };
    }
    function step() {
      job.check();
      return reader.read().then(function (r) {
        if (r.done) return finish();
        var chunk = r.value;
        if (got + chunk.length > cap) {
          chunk = chunk.slice(0, cap - got);
          truncated = true;
        }
        chunks.push(chunk); got += chunk.length;
        if (truncated || got >= cap) {
          truncated = truncated || got >= cap;
          try { reader.cancel(); } catch (e) { /* done anyway */ }
          return finish();
        }
        return step();
      });
    }
    return step().catch(function (err) {
      if (job.signal && job.signal.aborted) throw cancelledError();
      if (err && (err.code === "source-timeout")) throw err;
      throw err;
    });
  }

  /* Minimal zip reader via the central directory (local headers
     alone lie when a writer uses data descriptors). */
  function unzipEntry(bytes, wanted, job) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    function entryAt(localAt, method, compSize) {
      if (localAt + 30 > bytes.length ||
          view.getUint32(localAt, true) !== 0x04034b50)
        return Promise.reject(new Error("zip-entry-missing"));
      var nameLen = view.getUint16(localAt + 26, true);
      var extraLen = view.getUint16(localAt + 28, true);
      var dataAt = localAt + 30 + nameLen + extraLen;
      var data = bytes.slice(dataAt, dataAt + compSize);
      if (method === 0) return Promise.resolve({ bytes: data, truncated: false });
      if (method === 8)
        return inflateCapped(data, "deflate-raw", MAX_DOCX_XML, job);
      return Promise.reject(new Error("zip-method"));
    }
    /* End of central directory: search the tail for its signature. */
    var tailStart = Math.max(0, bytes.length - 65557);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= tailStart; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd >= 0) {
      var count = view.getUint16(eocd + 10, true);
      var at = view.getUint32(eocd + 16, true);
      for (var n = 0; n < count && at + 46 <= bytes.length; n++) {
        if (view.getUint32(at, true) !== 0x02014b50) break;
        var method = view.getUint16(at + 10, true);
        var compSize = view.getUint32(at + 20, true);
        var nameLen = view.getUint16(at + 28, true);
        var extraLen = view.getUint16(at + 30, true);
        var commentLen = view.getUint16(at + 32, true);
        var localAt = view.getUint32(at + 42, true);
        var name = new TextDecoder().decode(
          bytes.slice(at + 46, at + 46 + nameLen));
        if (name === wanted) return entryAt(localAt, method, compSize);
        at += 46 + nameLen + extraLen + commentLen;
      }
      return Promise.reject(new Error("zip-entry-missing"));
    }
    /* No central directory: walk local headers. */
    var p = 0;
    while (p + 30 <= bytes.length) {
      if (view.getUint32(p, true) !== 0x04034b50) break;
      var m2 = view.getUint16(p + 8, true);
      var size2 = view.getUint32(p + 18, true);
      var nl2 = view.getUint16(p + 26, true);
      var el2 = view.getUint16(p + 28, true);
      var nm2 = new TextDecoder().decode(bytes.slice(p + 30, p + 30 + nl2));
      if (nm2 === wanted) return entryAt(p, m2, size2);
      if (!size2) break; /* data descriptor: cannot walk further */
      p = p + 30 + nl2 + el2 + size2;
    }
    return Promise.reject(new Error("zip-entry-missing"));
  }

  /* Linear document.xml scan, stopping once enough text is in. */
  function docxText(bytes, job) {
    job.report("extracting", 45, "פותח את המסמך");
    return unzipEntry(bytes, "word/document.xml", job).then(function (res) {
      if (res.truncated) job.truncated = true;
      var xml = new TextDecoder().decode(res.bytes);
      var out = [], outLen = 0, i = 0;
      function step() {
        var until = Math.min(xml.length, i + 262144);
        while (i < until && outLen < TARGET_TEXT) {
          var lt = xml.indexOf("<", i);
          if (lt < 0 || lt >= until) {
            var tail = xml.slice(i, until);
            out.push(tail); outLen += tail.length; i = until; break;
          }
          if (lt > i) {
            var text = xml.slice(i, lt);
            out.push(text); outLen += text.length;
          }
          var gt = xml.indexOf(">", lt);
          if (gt < 0) { i = xml.length; break; }
          var tag = xml.slice(lt, gt + 1);
          if (/^<\/w:p[\s>]/.test(tag)) { out.push("\n"); outLen++; }
          else if (/^<w:tab[\s/>]/.test(tag)) { out.push("\t"); outLen++; }
          i = gt + 1;
        }
        job.report("extracting",
          45 + (xml.length ? (i / xml.length) * 50 : 50), "מחלץ טקסט מהמסמך");
        if (i < xml.length && outLen < TARGET_TEXT)
          return job.breathe().then(step);
        if (outLen >= TARGET_TEXT) job.truncated = true;
        return clean(decodeEntities(out.join("")));
      }
      return step();
    });
  }

  function latin1(bytes) { return new TextDecoder("latin1").decode(bytes); }

  /* Parse one PDF literal string starting at content[at] === "(".
     Returns {text, end} with end just past the closing paren. */
  function pdfLiteral(content, at) {
    var out = [], depth = 1, i = at + 1;
    /* Hard cap: a literal that never closes (binary-ish stream,
       broken producer) must not scan to the end of the stream,
       and the caller advances to the cap, so a stream full of
       unmatched parens stays linear instead of quadratic. */
    var limit = Math.min(content.length, at + 65537);
    while (i < limit && depth > 0) {
      var ch = content[i];
      if (ch === "\\") {
        var next = content[i + 1] || "";
        if (next === "n") { out.push("\n"); i += 2; }
        else if (next === "r" || next === "t") { out.push(" "); i += 2; }
        else if (/[0-7]/.test(next)) {
          var oct = content.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0];
          out.push(String.fromCharCode(parseInt(oct, 8) & 0xff));
          i += 1 + oct.length;
        } else { out.push(next); i += 2; }
      } else if (ch === "(") { depth++; out.push(ch); i++; }
      else if (ch === ")") {
        depth--; if (depth > 0) out.push(ch); i++;
      } else { out.push(ch); i++; }
    }
    return { text: out.join(""), end: i };
  }
  function pdfHexText(hex) {
    var cleanHex = hex.replace(/\s+/g, "");
    if (cleanHex.length % 2) cleanHex += "0";
    var bytes = [];
    for (var i = 0; i + 1 < cleanHex.length; i += 2)
      bytes.push(parseInt(cleanHex.slice(i, i + 2), 16));
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      var out = "";
      for (var j = 2; j + 1 < bytes.length; j += 2)
        out += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
      return out;
    }
    return bytes.map(function (b) { return String.fromCharCode(b); }).join("");
  }
  /* Linear scan for text-showing operators. The old regex over a
     whole decompressed stream backtracked catastrophically on
     real articles; this walks the content once and yields. */
  function pdfContentText(content, job, budget) {
    var out = [], outLen = 0, i = 0;
    function push(t) { if (t) { out.push(t); outLen += t.length; } }
    function step() {
      var until = Math.min(content.length, i + 131072);
      while (i < until && outLen < budget) {
        var ch = content[i];
        if (ch === "(") {
          var lit = pdfLiteral(content, i);
          var after = content.slice(lit.end, lit.end + 8);
          if (/^\s*(Tj|'|")/.test(after)) push(lit.text + "\n");
          i = Math.max(lit.end, i + 1);
        } else if (ch === "[") {
          /* TJ array: collect its strings, keep only if TJ follows. */
          var parts = [], j = i + 1, closed = false;
          while (j < content.length && j < i + 65536) {
            if (content[j] === "(") {
              var inner = pdfLiteral(content, j);
              parts.push(inner.text); j = inner.end;
            } else if (content[j] === "]") { closed = true; j++; break; }
            else j++;
          }
          if (closed && /^\s*TJ/.test(content.slice(j, j + 8)))
            push(parts.join("") + "\n");
          i = Math.max(j, i + 1);
        } else if (ch === "<" && content[i + 1] !== "<") {
          var gt = -1;
          for (var h = i + 1; h < Math.min(content.length, i + 8193); h++)
            if (content[h] === ">") { gt = h; break; }
          if (gt > i && gt - i < 8192 &&
              /^[0-9a-fA-F\s]+$/.test(content.slice(i + 1, gt)) &&
              /^\s*(Tj|'|")/.test(content.slice(gt + 1, gt + 9)))
            push(pdfHexText(content.slice(i + 1, gt)) + "\n");
          i = gt > i ? gt + 1 : i + 1;
        } else i++;
      }
      if (i < content.length && outLen < budget)
        return job.breathe().then(step);
      return out.join("");
    }
    return step();
  }

  function pdfText(bytes, job) {
    /* Phase 1: locate stream starts by scanning decoded chunks.
       The whole file is never held as one regex subject. */
    var starts = [];
    var CHUNK = 512 * 1024, overlap = "";
    function scan(at) {
      job.check();
      if (at >= bytes.length) return Promise.resolve();
      var end = Math.min(bytes.length, at + CHUNK);
      var text = overlap + latin1(bytes.slice(at, end));
      var base = at - overlap.length;
      var idx = 0;
      while (true) {
        var found = text.indexOf("stream", idx);
        if (found < 0) break;
        var after = text.slice(found + 6, found + 9);
        var before = text.slice(Math.max(0, found - 3), found);
        if ((after.startsWith("\r\n") || after.startsWith("\n")) &&
            before.indexOf("end") < 0) {
          var dataAt = base + found + 6 + (after.startsWith("\r\n") ? 2 : 1);
          if (!starts.length || starts[starts.length - 1] !== dataAt)
            starts.push(dataAt);
        }
        idx = found + 6;
      }
      overlap = text.slice(-16);
      job.report("extracting", 40 + (end / bytes.length) * 15,
        "סורק את המאמר");
      return job.breathe().then(function () { return scan(end); });
    }
    return scan(0).then(function () {
      if (!starts.length) {
        /* Uncompressed / odd PDF: scan a bounded head only. */
        return pdfContentText(
          latin1(bytes.slice(0, 2 * 1024 * 1024)), job, TARGET_TEXT);
      }
      /* Phase 2: one stream at a time, skipping non-text streams
         from their dictionary. Scan to the end of the article
         within the raw budget: stopping after the first pages
         amputated the discussion and the domain conclusions. */
      var collected = [], collectedLen = 0, inflatedTotal = 0;
      function processStream(n) {
        job.check();
        if (n >= starts.length || collectedLen >= TARGET_TEXT ||
            inflatedTotal >= MAX_INFLATED_TOTAL) {
          if (collectedLen >= TARGET_TEXT) job.truncated = true;
          return Promise.resolve(clean(collected.join("\n")));
        }
        job.report("extracting",
          55 + (starts.length ? (n / starts.length) * 42 : 42),
          "מחלץ טקסט מהמאמר, חלק " + (n + 1) + " מתוך " + starts.length);
        var dataAt = starts[n];
        var dict = latin1(bytes.slice(Math.max(0, dataAt - 2048), dataAt));
        var dictAt = dict.lastIndexOf("<<");
        if (dictAt >= 0) dict = dict.slice(dictAt);
        var skip = /\/Subtype\s*\/Image|\/Type\s*\/XObject|\/FontFile|\/Type\s*\/Metadata|\/Type\s*\/ObjStm|\/Type\s*\/XRef/.test(dict) ||
          (/\/Filter/.test(dict) && !/\/FlateDecode/.test(dict));
        if (skip) return job.breathe().then(function () {
          return processStream(n + 1); });
        var lengthMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
        var declared = lengthMatch ? parseInt(lengthMatch[1], 10) : null;
        var dataEnd;
        if (declared != null && declared >= 0 &&
            dataAt + declared <= bytes.length &&
            latin1(bytes.slice(dataAt + declared,
              dataAt + declared + 24)).indexOf("endstream") >= 0) {
          dataEnd = dataAt + declared;
        } else {
          var searchEnd = Math.min(bytes.length,
            dataAt + MAX_STREAM_COMPRESSED + 16,
            starts[n + 1] || bytes.length);
          var windowText = latin1(bytes.slice(dataAt, searchEnd));
          var endAt = windowText.indexOf("endstream");
          if (endAt < 0) {
            /* Oversized or malformed stream: skip it, never scan on. */
            job.truncated = true;
            return job.breathe().then(function () {
              return processStream(n + 1); });
          }
          dataEnd = dataAt + endAt;
          while (dataEnd > dataAt &&
              (bytes[dataEnd - 1] === 10 || bytes[dataEnd - 1] === 13))
            dataEnd--;
        }
        if (dataEnd - dataAt > MAX_STREAM_COMPRESSED) {
          job.truncated = true;
          return job.breathe().then(function () {
            return processStream(n + 1); });
        }
        var data = bytes.slice(dataAt, dataEnd);
        var cap = Math.min(MAX_STREAM_INFLATED,
          MAX_INFLATED_TOTAL - inflatedTotal);
        var inflated = /\/FlateDecode/.test(dict)
          ? inflateCapped(data, "deflate", cap, job)
              .catch(function (err) {
                if (err && (err.name === "AbortError" ||
                    err.code === "source-timeout")) throw err;
                return { bytes: data, truncated: false };
              })
          : Promise.resolve({ bytes: data, truncated: false });
        return inflated.then(function (res) {
          inflatedTotal += res.bytes.length;
          if (res.truncated) job.truncated = true;
          return pdfContentText(latin1(res.bytes), job,
            Math.min(24000, TARGET_TEXT - collectedLen));
        }).then(function (text) {
          if (text && text.trim()) {
            collected.push(text); collectedLen += text.length;
          }
          return job.breathe();
        }).then(function () { return processStream(n + 1); });
      }
      return processStream(0);
    });
  }

  var MAX_MEDIA_BYTES = 12 * 1024 * 1024;
  function bytesToBase64(bytes) {
    var alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var parts = [], i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      parts.push(alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63] +
        alphabet[(n >> 6) & 63] + alphabet[n & 63]);
    }
    var rest = bytes.length - i;
    if (rest === 1) {
      var n1 = bytes[i] << 16;
      parts.push(alphabet[(n1 >> 18) & 63] + alphabet[(n1 >> 12) & 63] + "==");
    } else if (rest === 2) {
      var n2 = (bytes[i] << 16) | (bytes[i + 1] << 8);
      parts.push(alphabet[(n2 >> 18) & 63] + alphabet[(n2 >> 12) & 63] +
        alphabet[(n2 >> 6) & 63] + "=");
    }
    return parts.join("");
  }
  function mediaSource(file, kind, job) {
    if (file.size > MAX_MEDIA_BYTES)
      return Promise.reject(new Error("הקובץ " + file.name +
        " גדול מ־12MB. למצגת עצמאית אחת כדאי קובץ קטן יותר."));
    return readFileBytes(file, MAX_MEDIA_BYTES, job, "קורא את הקובץ")
      .then(function (bytes) {
        job.check();
        job.report("extracting", 90, "מטמיע את הקובץ");
        var mime = file.type ||
          (kind === "video" ? "video/mp4" : "audio/mpeg");
        var dataUri = "data:" + mime + ";base64," + bytesToBase64(bytes);
        job.check();
        job.report("extracting", 100, "המקור מוכן");
        return { name: file.name, kind: kind, chars: 0,
          mediaDataUri: dataUri,
          text: (kind === "video" ? "סרטון" : "קובץ קול") +
            " שהמשתמש העלה כמקור: " + file.name +
            ". שבץ אותו במצגת במקום המתאים לסיפור עם התגית " +
            (kind === "video"
              ? '<video data-source-media="' + file.name + '" controls></video>'
              : '<audio data-source-media="' + file.name + '" controls></audio>') +
            " בלי src, המערכת תטמיע את הקובץ עצמו. בנה סביבו את ההסבר: " +
            "מה לצפות או להאזין לו לפני ואחרי." };
      });
  }

  /* options: {signal, onProgress({phase,percent,message}), timeoutMs} */
  function extractSourceText(file, options) {
    var job = makeJob(options);
    var name = (file && file.name) || "מקור";
    var ext = (name.split(".").pop() || "").toLowerCase();
    job.report("reading", 0, "מתחיל לקרוא את " + name);
    if (/^(mp4|webm|mov|m4v)$/.test(ext) ||
        /^video\//.test(file.type || ""))
      return mediaSource(file, "video", job);
    if (/^(mp3|wav|m4a|ogg|aac)$/.test(ext) ||
        /^audio\//.test(file.type || ""))
      return mediaSource(file, "audio", job);
    var known = ["docx", "pdf", "html", "htm", "rtf",
      "txt", "md", "csv", "json", "text", ""];
    if (known.indexOf(ext) < 0)
      return Promise.reject(new Error("סוג קובץ לא נתמך: " + name +
        ". אפשר txt, md, pdf, docx, html, csv, סרטון וקול."));
    if ((ext === "pdf" || ext === "docx") &&
        typeof file.size === "number" && file.size > MAX_SOURCE_BYTES)
      return Promise.reject(new Error("הקובץ " + name + " גדול מ־30MB. " +
        "למאמר כמקור מספיק הקובץ עצמו בלי נספחים כבדים, " +
        "או גרסת docx/טקסט."));
    var binary = ext === "docx" || ext === "pdf";
    return readFileBytes(file, binary ? MAX_SOURCE_BYTES : MAX_TEXT_READ,
        job, "קורא את " + name)
      .then(function (bytes) {
        job.check();
        if (typeof file.size === "number" && file.size > bytes.length)
          job.truncated = true;
        if (ext === "docx") return docxText(bytes, job);
        if (ext === "pdf") return pdfText(bytes, job);
        var text = new TextDecoder().decode(bytes);
        if (ext === "html" || ext === "htm") return stripHtml(text, job);
        if (ext === "rtf") return stripRtf(text);
        return clean(text);
      }).then(function (text) {
        job.check();
        text = clean(text);
        if (text.length < 20)
          throw new Error("לא הצלחתי לקרוא טקסט מהקובץ " + name +
            ". אם זה PDF סרוק, העלו גרסת טקסט או docx.");
        var truncated = job.truncated || text.length > MAX_PER_FILE;
        var kept = text.length > MAX_PER_FILE && coreExcerpt
          ? coreExcerpt(text, MAX_PER_FILE)
          : text.slice(0, MAX_PER_FILE);
        job.report("extracting", 100, "המקור מוכן");
        return { name: name, chars: kept.length,
          truncated: truncated, text: kept };
      });
  };
  return extractSourceText;
  }

  /* Worker side: receives the File itself (structured clone),
     posts progress, then one result or error. It never needs to
     be polite about stopping: the page terminates it. */
  function sourceWorkerBootstrap(createExtractor, coreExcerpt) {
    var extract = createExtractor(coreExcerpt);
    self.onmessage = function (e) {
      var d = e.data || {};
      Promise.resolve().then(function () {
        return extract(d.file, { timeoutMs: d.timeoutMs,
          onProgress: function (progress) {
            self.postMessage({ type: "progress", id: d.id,
              progress: progress });
          } });
      }).then(function (result) {
        self.postMessage({ type: "result", id: d.id, result: result });
      }, function (err) {
        self.postMessage({ type: "error", id: d.id, error: {
          name: err && err.name, message: err && err.message,
          code: err && err.code } });
      });
    };
  }
  /* The exact code the worker runs, built from the two functions
     above so the single-file standalone studio needs no extra
     worker file and can never drift from the page code. */
  PS.sourceWorkerCode = function () {
    return "(" + sourceWorkerBootstrap.toString() + ")(" +
      createSourceExtractor.toString() + "," +
      PS.sourceCoreExcerpt.toString() + ");";
  };
  var localExtract = null;
  function extractInProcess(file, options) {
    if (!localExtract) localExtract =
      createSourceExtractor(PS.sourceCoreExcerpt);
    return localExtract(file, options);
  }
  PS.sourceExtractionUsesWorker = function (file) {
    return typeof Worker !== "undefined" &&
      typeof Blob !== "undefined" && file instanceof Blob &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function";
  };
  /* options: {signal, onProgress({phase,percent,message}), timeoutMs}
     A real File/Blob is extracted in a fresh Web Worker. Cancel,
     the hard deadline and a 20s silence watchdog all terminate
     the worker, so even a pathological file that loops forever
     inside extraction cannot freeze the page: worst case the
     user gets a clear Hebrew error and a responsive studio. */
  PS.extractSourceText = function (file, options) {
    options = options || {};
    if (options.useWorker === false ||
        !PS.sourceExtractionUsesWorker(file))
      return extractInProcess(file, options);
    var timeoutMs = options.timeoutMs || 60000;
    return new Promise(function (resolve, reject) {
      var worker = null, url = null, settled = false;
      var hardTimer = null, watchdog = null, sawProgress = false;
      function cleanup() {
        if (hardTimer) clearTimeout(hardTimer);
        if (watchdog) clearTimeout(watchdog);
        if (options.signal && options.signal.removeEventListener)
          options.signal.removeEventListener("abort", onAbort);
        if (worker) { try { worker.terminate(); } catch (e) { /* gone */ } }
        if (url) { try { URL.revokeObjectURL(url); } catch (e) { /* gone */ } }
      }
      function settle(fn, value) {
        if (settled) return;
        settled = true; cleanup(); fn(value);
      }
      function fail(message, name, code) {
        var e = new Error(message);
        if (name) e.name = name;
        if (code) e.code = code;
        settle(reject, e);
      }
      function onAbort() {
        fail("העלאת המקור בוטלה", "AbortError", "source-cancelled");
      }
      function armWatchdog() {
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(function () {
          fail("קריאת המקור נתקעה בתוך הקובץ ונעצרה כדי שהדף לא ייתקע. " +
            "נסו גרסת docx או טקסט של המאמר, או קובץ קטן יותר.",
            "Error", "source-worker-stuck");
        }, 20000);
      }
      if (options.signal && options.signal.aborted) { onAbort(); return; }
      try {
        url = URL.createObjectURL(new Blob([PS.sourceWorkerCode()],
          { type: "text/javascript" }));
        worker = new Worker(url);
      } catch (e) {
        /* Worker construction blocked (rare CSP/old browser):
           budgeted in-process extraction is the fallback. */
        cleanup();
        extractInProcess(file, options).then(resolve, reject);
        return;
      }
      if (options.signal && options.signal.addEventListener)
        options.signal.addEventListener("abort", onAbort, { once: true });
      hardTimer = setTimeout(function () {
        fail("קריאת המקור לקחה יותר מדי זמן ונעצרה. " +
          "נסו קובץ קטן יותר, או גרסת טקסט/docx של המאמר.",
          "Error", "source-timeout");
      }, timeoutMs + 2000);
      armWatchdog();
      worker.onmessage = function (e) {
        var d = e.data || {};
        if (d.type === "progress") {
          sawProgress = true; armWatchdog();
          if (typeof options.onProgress === "function") {
            try { options.onProgress(d.progress); }
            catch (err) { /* listener must not kill extraction */ }
          }
        } else if (d.type === "result") {
          settle(resolve, d.result);
        } else if (d.type === "error") {
          var info = d.error || {};
          fail(info.message || "קריאת המקור נכשלה",
            info.name, info.code);
        }
      };
      worker.onerror = function () {
        if (settled) return;
        if (!sawProgress) {
          /* Worker could not even start (blocked blob worker):
             fall back once to budgeted in-process extraction. */
          settled = true; cleanup();
          extractInProcess(file, options).then(resolve, reject);
        } else {
          fail("קריאת המקור נכשלה בתוך הקובץ. " +
            "נסו גרסת docx או טקסט של המאמר.",
            "Error", "source-worker-error");
        }
      };
      worker.onmessageerror = worker.onerror;
      try {
        worker.postMessage({ id: 1, file: file, timeoutMs: timeoutMs });
      } catch (e) {
        settled = true; cleanup();
        extractInProcess(file, options).then(resolve, reject);
      }
    });
  };

  /* Excerpt that keeps the heart of a long source, not only its
     opening. Conclusions divided by domain usually sit in the
     discussion/conclusion sections near the end; a head-only cut
     presented the methods and silently dropped the point of the
     article. Keep opening + scored conclusion/discussion/domain
     passages + evenly spaced slices through the whole middle +
     ending, inside the same budget: head/core/tail alone still
     amputated whole middle sections (secondary results, subgroup
     findings) that no keyword scored, and the deck then missed
     substantial parts of the article. Self-contained: its source
     is serialised into the extraction worker. */
  PS.sourceCoreExcerpt = function (text, budget) {
    text = String(text || "");
    budget = Math.max(1000, parseInt(budget, 10) || 30000);
    if (text.length <= budget) return text;
    var headBudget = Math.floor(budget * 0.24);
    var coreBudget = Math.floor(budget * 0.38);
    var strataBudget = Math.floor(budget * 0.23);
    var tailBudget = Math.max(0,
      budget - headBudget - coreBudget - strataBudget - 260);
    var patterns = [
      { re: /conclusions?\s+by\s+(domain|field|area|category)|מסקנות\s+לפי\s+(תחום|תחומים|קטגוריה)|לפי\s+תחומים/gi, w: 100, span: 1800 },
      { re: /\b(conclusions?|concluding remarks|take[- ]home|implications?|recommendations?)\b|מסקנות|מסקנה|השלכות|המלצות|משמעות מעשית/gi, w: 70, span: 1400 },
      { re: /\b(discussion|interpretation|limitations?)\b|דיון|פרשנות|מגבלות/gi, w: 45, span: 1100 },
      { re: /\b(domains?|domain[- ]specific|fields?|areas?|categories|subgroups?)\b|תחומים|תחום|קטגוריות|תת[- ]קבוצות/gi, w: 38, span: 1000 },
      { re: /\b(results?|findings?)\b|תוצאות|ממצאים/gi, w: 22, span: 800 }
    ];
    var candidates = [];
    patterns.forEach(function (pat) {
      var m, guard = 0;
      pat.re.lastIndex = 0;
      while ((m = pat.re.exec(text)) !== null && guard++ < 240) {
        var at = m.index;
        var lineStart = text.lastIndexOf("\n", at - 1) + 1;
        var lineEnd = text.indexOf("\n", at);
        if (lineEnd < 0) lineEnd = text.length;
        var line = text.slice(lineStart, lineEnd).trim();
        var headingBonus = line.length > 0 && line.length <= 90 ? 18 : 0;
        var lateBonus = Math.round(24 * at / Math.max(1, text.length));
        var start = Math.max(0, at - 260);
        var end = Math.min(text.length, at + pat.span);
        var windowText = text.slice(start, end);
        var both = /conclusion|מסקנ/i.test(windowText) &&
          /domain|field|area|categor|תחום|קטגור/i.test(windowText);
        candidates.push({ start: start, end: end,
          score: pat.w + headingBonus + lateBonus + (both ? 45 : 0) });
        if (pat.re.lastIndex === at) pat.re.lastIndex++;
      }
    });
    candidates.sort(function (a, b) {
      return b.score - a.score || b.start - a.start; });
    var chosen = [], used = 0;
    candidates.forEach(function (c) {
      if (used >= coreBudget) return;
      var overlap = chosen.some(function (o) {
        var ov = Math.min(c.end, o.end) - Math.max(c.start, o.start);
        return ov > Math.min(c.end - c.start, o.end - o.start) * 0.45;
      });
      if (overlap) return;
      var room = coreBudget - used;
      var end = Math.min(c.end, c.start + room);
      if (end - c.start < 180) return;
      chosen.push({ start: c.start, end: end });
      used += end - c.start;
    });
    chosen.sort(function (a, b) { return a.start - b.start; });
    /* Stratified middle: slices at fixed fractions of the whole
       text, so every stretch of the article is represented even
       when its headings carry no scored keyword. A slice that
       mostly overlaps the head, a chosen core passage or the
       tail is skipped and its budget stays unused rather than
       duplicating text. */
    var strata = [];
    if (strataBudget > 600) {
      var sliceLen = Math.floor(strataBudget / 4);
      [0.3, 0.45, 0.6, 0.75].forEach(function (frac) {
        var start = Math.floor(text.length * frac);
        var end = Math.min(text.length, start + sliceLen);
        var covered = start < headBudget ||
          end > text.length - tailBudget ||
          chosen.some(function (c) {
            var ov = Math.min(end, c.end) - Math.max(start, c.start);
            return ov > (end - start) * 0.5;
          });
        if (!covered && end - start >= 300)
          strata.push(text.slice(start, end).trim());
      });
    }
    var parts = ["[תחילת המקור]\n" + text.slice(0, headBudget)];
    if (strata.length)
      parts.push("[קטעים לאורך המקור, לפי סדר הופעתם]\n" +
        strata.join("\n[...]\n"));
    if (chosen.length)
      parts.push("[לב המקור: מסקנות, דיון ותחומים שנמצאו במקור עצמו]\n" +
        chosen.map(function (c) {
          return text.slice(c.start, c.end).trim(); }).join("\n[...]\n"));
    else if (!strata.length)
      parts.push("[אמצע המקור]\n" + text.slice(
        Math.floor(text.length / 2) - Math.floor(coreBudget / 2),
        Math.floor(text.length / 2) + Math.ceil(coreBudget / 2)));
    if (tailBudget > 300)
      parts.push("[סוף המקור]\n" + text.slice(text.length - tailBudget));
    var out = parts.join("\n\n");
    return out.length <= budget ? out : out.slice(0, budget);
  };

  /* Coverage ledger: the source's own section headings and
     domain/conclusion lines, numbered C1..Cn. Stage 1 must
     account for every item, stage 2 must assign every item to a
     slide, so a whole section of the article cannot silently
     fall between the stages. Headings are detected conservatively
     (short line, known section vocabulary or numbered heading,
     not a sentence); when the source has no detectable headings
     the ledger is empty and the stages rely on the article map. */
  PS.sourceCoverageItems = function (sources) {
    var items = [], seen = {};
    var known = /^(abstract|background|introduction|methods?|materials and methods|study design|participants|population|intervention|exposure|outcomes?|statistical analysis|results?|findings|primary outcome|secondary outcomes?|subgroup|discussion|interpretation|strengths|limitations?|conclusions?|implications?|recommendations?|take[- ]home|references|תקציר|רקע|מבוא|שיטות|שיטה|אוכלוסייה|משתתפים|תוצאים|תוצאות|ממצאים|דיון|פרשנות|חוזקות|מגבלות|מסקנות|השלכות|המלצות|משמעות)/i;
    (sources || []).forEach(function (s, si) {
      if (!s || !s.text) return;
      String(s.text).split("\n").forEach(function (raw) {
        if (items.length >= 36) return;
        var line = raw.replace(/\s+/g, " ").trim()
          .replace(/^#+\s*/, "").replace(/[:：]$/, "");
        if (line.length < 3 || line.length > 90) return;
        if (/[.!?]$/.test(line) && line.split(" ").length > 6) return;
        var numbered = /^\d+(\.\d+)*[.)]?\s+\S/.test(line) &&
          line.split(" ").length <= 9;
        var domainLine =
          /(conclusions?\s+by\s+(domain|field|area|category)|מסקנות\s+לפי\s+תחום)/i
            .test(line);
        if (!known.test(line) && !numbered && !domainLine) return;
        var key = line.toLowerCase();
        if (seen[key]) return;
        seen[key] = 1;
        items.push({ id: "C" + (items.length + 1),
          source: si + 1, label: line });
      });
    });
    return items;
  };
  PS.coveragePromptLines = function (sources) {
    var items = PS.sourceCoverageItems(sources);
    if (!items.length) return [];
    return ["רשימת כיסוי מהמקור עצמו, כל פריט חייב לקבל מענה. " +
      "אסור שחלק שלם של המאמר ייעלם בין השלבים:"]
      .concat(items.map(function (it) {
        return "- [" + it.id + "] (מקור S" + it.source + ") " + it.label;
      }));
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
    var src = String(html || "");
    /* same top-level slide definition as the build gate: nested
       or template slides are not slides the audience reaches */
    var starts = PS.topLevelSlideStarts
      ? PS.topLevelSlideStarts(src) : [];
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
    return PS.topLevelSlideStarts ? PS.topLevelSlideStarts(src) : [];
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

  /* budget: the material stage reads the source in full; the
     design stage already carries the material dossier, so it
     gets a shorter core excerpt for fact-checking instead of
     re-reading everything, which keeps stage 4 faster and its
     attention on the plan. */
  PS.sourcesPromptLines = function (sources, scope, budget) {
    sources = (sources || []).filter(function (s) { return s && s.text; });
    if (!sources.length) return [];
    var cap = Math.max(4000,
      Math.min(MAX_TOTAL, parseInt(budget, 10) || MAX_TOTAL));
    var total = 0, blocks = [];
    sources.forEach(function (s, i) {
      if (total >= cap) return;
      var text = PS.sourceCoreExcerpt(s.text, cap - total);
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
