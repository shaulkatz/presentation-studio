/* Media: built-in SVG icon/illustration library, charts, free image
   search (Wikimedia Commons, no key), and AI image generation.
   Icons are hand-drawn vector paths in code — no external dependency,
   so they work offline, in print, and in the standalone export. */
(function () {
  /* 24x24 stroke icons. Each value: [Hebrew label, inner SVG markup]. */
  PS.ICONS = {
    heart: ["לב", '<path d="M12 20.5C7 16.5 3.5 13.2 3.5 9.3 3.5 6.4 5.7 4.5 8.2 4.5c1.6 0 3 .8 3.8 2.1.8-1.3 2.2-2.1 3.8-2.1 2.5 0 4.7 1.9 4.7 4.8 0 3.9-3.5 7.2-8.5 11.2z"/>'],
    brain: ["מוח", '<path d="M9 4a3 3 0 0 0-3 3c-1.7.4-3 1.9-3 3.7 0 1 .4 1.9 1 2.6C3.4 14.6 4 16.4 5.5 17.3 6.2 19 7.8 20 9.5 20c.9 0 1.7-.3 2.5-.8V5.6C11.4 4.6 10.3 4 9 4z"/><path d="M15 4a3 3 0 0 1 3 3c1.7.4 3 1.9 3 3.7 0 1-.4 1.9-1 2.6.6 1.3 0 3.1-1.5 4C17.8 19 16.2 20 14.5 20c-.9 0-1.7-.3-2.5-.8"/>'],
    bolt: ["ברק / חשמל", '<path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/>'],
    battery: ["סוללה", '<rect x="2.5" y="8" width="17" height="8" rx="2"/><path d="M22 11v2"/><path d="M6 11v2M9.5 11v2M13 11v2"/>'],
    bulb: ["נורה / רעיון", '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 1 3.6 10.8c-.6.5-1.1 1.1-1.3 1.9l-.2.8H9.9l-.2-.8c-.2-.8-.7-1.4-1.3-1.9A6 6 0 0 1 12 3z"/>'],
    chart: ["גרף", '<path d="M4 4v16h16"/><path d="M8 16v-5M12 16V8M16 16v-8M20 16V6"/>'],
    clock: ["שעון / זמן", '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'],
    people: ["אנשים / צוות", '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 15c2.2.2 3.7 1.6 4.2 4"/>'],
    money: ["כסף", '<circle cx="12" cy="12" r="9"/><path d="M12 6v12M15 8.5c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.2 0 3.4 6 1.7 6 4.3 0 1.3-1.3 2.2-3 2.2-1.4 0-2.6-.6-3.2-1.7"/>'],
    globe: ["גלובוס / עולם", '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.6 4 5.7 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.7-4-9s1.3-6.4 4-9z"/>'],
    book: ["ספר / לימוד", '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.7A1.7 1.7 0 0 0 5 19.7z"/><path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5A1.5 1.5 0 0 1 5 19.5z"/>'],
    flask: ["מבחנה / מעבדה", '<path d="M10 3h4M10.5 3v5.2L5 18a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5.5-9.8V3"/><path d="M7.5 14h9"/>'],
    dna: ["DNA", '<path d="M7 3c0 6 10 6 10 12M17 3c0 6-10 6-10 12M7 21c0-2 .7-3.4 1.8-4.5M17 21c0-2-.7-3.4-1.8-4.5M8.5 6h7M8.5 18h7M9.8 9.5h4.4M9.8 14.5h4.4"/>'],
    magnet: ["מגנט", '<path d="M6 3v9a6 6 0 0 0 12 0V3"/><path d="M6 3h4.5v6H6zM13.5 3H18v6h-4.5z"/>'],
    circuit: ["מעגל חשמלי", '<rect x="9" y="9" width="6" height="6" rx="1"/><path d="M12 9V4M12 20v-5M9 12H4M20 12h-5"/><circle cx="12" cy="3.5" r="1.3"/><circle cx="12" cy="20.5" r="1.3"/><circle cx="3.5" cy="12" r="1.3"/><circle cx="20.5" cy="12" r="1.3"/>'],
    atom: ["אטום", '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="10" ry="4.2"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(120 12 12)"/>'],
    arrow: ["חץ / התקדמות", '<path d="M4 19 19 4M9 4h10v10"/>'],
    target: ["מטרה", '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>'],
    star: ["כוכב", '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>'],
    shield: ["מגן / בטיחות", '<path d="M12 3 5 5.5v5c0 4.8 3 8.3 7 10 4-1.7 7-5.2 7-10v-5z"/><path d="m9 11.5 2.2 2.2L15.5 9.5"/>'],
    phone: ["טלפון", '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>'],
    computer: ["מחשב", '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M9.5 20.5h5M12 16.5v4"/>'],
    tree: ["עץ / טבע", '<path d="M12 21v-6"/><path d="M12 15 6.5 9.5M12 12l5-5"/><circle cx="12" cy="7" r="4.5"/>'],
    leaf: ["עלה / סביבה", '<path d="M5 19C5 10 11 4.5 20 4c.5 9-5 15-13 15"/><path d="M5 19c2-5 5.5-8.5 10-10.5"/>'],
    sun: ["שמש / אנרגיה", '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>'],
    drop: ["טיפה / מים", '<path d="M12 3.5C12 3.5 5.5 10.5 5.5 15a6.5 6.5 0 0 0 13 0C18.5 10.5 12 3.5 12 3.5z"/>'],
    fire: ["אש / חום", '<path d="M12 3c1 3.5-3.5 5.5-3.5 9a3.5 3.5 0 0 0 7 0c0-1.5-.7-2.6-1.5-3.8 2.3 1.2 3.8 3.3 3.8 5.8a5.8 5.8 0 0 1-11.6 0C6.2 8.5 11 6.5 12 3z"/>'],
    gear: ["גלגל שיניים / מנגנון", '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>'],
    check: ["אישור / הצלחה", '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.5 9"/>'],
    rocket: ["רקטה / צמיחה", '<path d="M12 15c5-3.5 6.5-8.5 6.5-12.5C14.5 2.5 9.5 4 6 9l-2.5 6.5L9 13c.8 1 1.8 1.7 3 2z"/><circle cx="14" cy="7" r="1.8"/><path d="M6 15c-1.5 1-2.5 3-3 6 3-.5 5-1.5 6-3"/>'],
    microscope: ["מיקרוסקופ", '<path d="M10 3l5 7M8.5 5.5l3-3 5 7-3 3zM12 13v3a5 5 0 0 0 5 5M5 21h14M8 17.5h7"/>'],
    pill: ["תרופה", '<rect x="3.5" y="8.5" width="17" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="m8.5 8.5 7 7"/>'],
    pulse: ["דופק / אק״ג", '<path d="M3 12h4l2.5-6 4 11 2.5-5H21"/>'],
    thermometer: ["מדחום / חום", '<path d="M10 4a2 2 0 0 1 4 0v9.3a4.5 4.5 0 1 1-4 0z"/><circle cx="12" cy="17.5" r="1.6"/>'],
    virus: ["נגיף / חיידק", '<circle cx="12" cy="12" r="4.5"/><path d="M12 7.5V4M12 20v-3.5M7.5 12H4M20 12h-3.5M8.8 8.8 6.3 6.3M17.7 17.7l-2.5-2.5M15.2 8.8l2.5-2.5M6.3 17.7l2.5-2.5"/><circle cx="12" cy="3.5" r="1.2"/><circle cx="12" cy="20.5" r="1.2"/><circle cx="3.5" cy="12" r="1.2"/><circle cx="20.5" cy="12" r="1.2"/>'],
    scale: ["מאזניים / איזון", '<path d="M12 4v13M7 20h10M12 6H5m7 0h7"/><path d="M5 6 2.8 12a3.4 3.4 0 0 0 4.4 0L5 6zM19 6l-2.2 6a3.4 3.4 0 0 0 4.4 0L19 6z"/>'],
    wifi: ["רשת / תקשורת", '<path d="M3 9.5a13 13 0 0 1 18 0M6 13a8.5 8.5 0 0 1 12 0M9 16.4a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1.2"/>'],
    lock: ["מנעול / אבטחה", '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.5" r="1.4"/>'],
    search: ["חיפוש / מחקר", '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5.5 5.5"/>'],
    calendar: ["לוח שנה / תכנון", '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
    pin: ["מיקום", '<path d="M12 21s-6.5-5.5-6.5-11A6.5 6.5 0 0 1 12 3.5 6.5 6.5 0 0 1 18.5 10C18.5 15.5 12 21 12 21z"/><circle cx="12" cy="10" r="2.4"/>'],
    trophy: ["גביע / הישג", '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4a3 3 0 0 0 3.2 4.5M17 5h3a3 3 0 0 1-3.2 4.5M12 14v3M8.5 20.5h7M10 17h4l.7 3.5H9.3z"/>'],
    warning: ["אזהרה", '<path d="M12 4 2.8 20h18.4z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".9"/>'],
    eye: ["עין / ראייה", '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.2"/>'],
    syringe: ["מזרק / חיסון", '<path d="m14 4 6 6M17.5 2.5l4 4M15 7l2 2-7.5 7.5H6v-3.5zM6 16.5 3 21M9 10l2 2"/>'],
    graduation: ["לימודים / תואר", '<path d="m12 5 10 4.5L12 14 2 9.5z"/><path d="M6.5 11.5V16c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-4.5M22 9.5V16"/>'],
    briefcase: ["עבודה / עסקים", '<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M9 7.5V6a3 3 0 0 1 3-3 3 3 0 0 1 3 3v1.5M3 13h18"/>'],
    house: ["בית", '<path d="m4 11 8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5"/>'],
    car: ["רכב / תחבורה", '<path d="M4 16.5 5.8 9A2 2 0 0 1 7.7 7.5h8.6A2 2 0 0 1 18.2 9L20 16.5M4 16.5h16M4 16.5V19h2.5v-2M20 16.5V19h-2.5v-2"/><circle cx="7.5" cy="14" r="1.1"/><circle cx="16.5" cy="14" r="1.1"/>'],
    plane: ["מטוס / טיול", '<path d="M21 4 10.5 14.5M21 4l-6.8 17-3.7-6.5L4 10.8z"/>'],
    mountain: ["הר / אתגר", '<path d="m3 19 6.5-10L14 15l2.5-3.5L21 19z"/><circle cx="17.5" cy="5.5" r="1.8"/>'],
    waves: ["גלים / ים", '<path d="M2.5 9c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 4-2.2 4-2.2M2.5 14.5c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 4-2.2 4-2.2M2.5 20c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0"/>'],
    key: ["מפתח / פתרון", '<circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3M16.5 6.5l3 3M13.8 9.2l2.2 2.2"/>'],
    mail: ["דואר / הודעה", '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>'],
    stethoscope: ["סטטוסקופ", '<path d="M6 3v5a4 4 0 0 0 8 0V3M6 3H4.8M6 3h1.2M14 3h-1.2M14 3h1.2M10 12v3.5a5 5 0 0 0 10 0V13"/><circle cx="20" cy="10.5" r="2.2"/>']
  };
  PS.ICON_NAMES = Object.keys(PS.ICONS);

  PS.iconSvg = function (name, color) {
    var icon = PS.ICONS[name] || PS.ICONS.star;
    return '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" ' +
      'stroke="' + (color || "#d4a94e") + '" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      icon[1] + "</svg>";
  };

  /* ---------- charts (pure SVG, theme palette) ---------- */
  PS.CHART_PALETTE = ["#d9a94f", "#8fa8c8", "#7fae9d", "#c96f4a", "#a3b18a",
    "#0b8a89", "#c0392b", "#7d8aa5", "#b08968", "#5b8e7d"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  PS._esc = esc;

  /* el: {chartType, chartTitle, chartData:[{label,value}], color, w, h} */
  PS.chartSvg = function (el, revealCount) {
    /* data-story: only the first revealCount data points are lit;
       the rest wait as faint ghosts until their step arrives */
    var reveal = revealCount == null ? Infinity : revealCount;
    var data = (el.chartData || []).filter(function (d) {
      return d && isFinite(+d.value);
    }).slice(0, 10);
    if (!data.length) data = [{ label: "א", value: 1 }];
    var W = Math.max(200, el.w || 560), H = Math.max(160, el.h || 380);
    var ink = el.color || "#f4f1e8";
    var titleH = el.chartTitle ? 46 : 10;
    var out = ['<svg viewBox="0 0 ' + W + " " + H + '" width="100%" height="100%" ' +
      'font-family="Heebo,Assistant,sans-serif" aria-hidden="true">'];
    if (el.chartTitle) {
      out.push('<text x="' + W / 2 + '" y="32" text-anchor="middle" font-size="27" ' +
        'font-weight="800" fill="' + ink + '">' + esc(el.chartTitle) + "</text>");
    }
    var max = Math.max.apply(null, data.map(function (d) { return Math.abs(+d.value); }).concat([1]));

    if (el.chartType === "pie") {
      var total = data.reduce(function (s, d) { return s + Math.abs(+d.value); }, 0) || 1;
      var cx = W * 0.36, cy = titleH + (H - titleH) / 2;
      var r = Math.min(W * 0.3, (H - titleH) / 2 - 14);
      var angle = -Math.PI / 2;
      data.forEach(function (d, i) {
        var frac = Math.abs(+d.value) / total;
        var a2 = angle + frac * Math.PI * 2;
        var x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
        var x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
        var large = frac > 0.5 ? 1 : 0;
        var color = PS.CHART_PALETTE[i % PS.CHART_PALETTE.length];
        var sliceOpacity = i < reveal ? 1 : 0.13;
        if (frac >= 0.999) {
          out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + color + '" fill-opacity="' + sliceOpacity + '"/>');
        } else {
          out.push('<path d="M' + cx + " " + cy + " L" + x1.toFixed(1) + " " + y1.toFixed(1) +
            " A" + r + " " + r + " 0 " + large + " 1 " + x2.toFixed(1) + " " + y2.toFixed(1) +
            ' Z" fill="' + color + '" fill-opacity="' + sliceOpacity + '" stroke="rgba(0,0,0,.18)" stroke-width="1.5"/>');
        }
        angle = a2;
      });
      /* donut hole */
      out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.52) +
        '" fill="rgba(0,0,0,0)"/>');
      var ly = titleH + 34;
      data.forEach(function (d, i) {
        var color = PS.CHART_PALETTE[i % PS.CHART_PALETTE.length];
        var pct = Math.round(Math.abs(+d.value) / total * 100);
        out.push('<rect x="' + (W - 218) + '" y="' + (ly - 15) + '" width="17" height="17" rx="4" fill="' + color + '"/>');
        out.push('<text x="' + (W - 228) + '" y="' + ly + '" text-anchor="end" font-size="20" fill="' + ink + '" fill-opacity="' + (i < reveal ? 1 : 0.3) + '">' +
          esc(d.label) + " · " + pct + "%</text>");
        ly += 36;
      });
    } else {
      var padL = 56, padR = 26, padB = 46;
      var plotW = W - padL - padR, plotH = H - titleH - padB;
      var baseY = titleH + plotH;
      /* gridlines */
      for (var g = 0; g <= 4; g++) {
        var gy = baseY - plotH * g / 4;
        out.push('<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy +
          '" stroke="' + ink + '" stroke-opacity="' + (g === 0 ? 0.6 : 0.13) + '" stroke-width="1.4"/>');
        out.push('<text x="' + (padL - 9) + '" y="' + (gy + 6) + '" text-anchor="end" font-size="16" fill="' + ink + '" fill-opacity=".65">' +
          esc(Math.round(max * g / 4 * 10) / 10) + "</text>");
      }
      var slot = plotW / data.length;
      if (el.chartType === "line") {
        var pts = data.map(function (d, i) {
          var x = padL + slot * (i + 0.5);
          var y = baseY - plotH * Math.abs(+d.value) / max;
          return [x, y];
        });
        var lineColor = el.accent || PS.CHART_PALETTE[0];
        out.push('<path d="M' + pts.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" L") +
          " L" + pts[pts.length - 1][0].toFixed(1) + " " + baseY + " L" + pts[0][0].toFixed(1) + " " + baseY +
          ' Z" fill="' + lineColor + '" fill-opacity=".18"/>');
        out.push('<polyline points="' + pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") +
          '" fill="none" stroke="' + lineColor + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>');
        pts.forEach(function (p, i) {
          var lit = i < reveal;
          out.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i === reveal - 1 ? 10 : 7) + '" fill="' + lineColor + '" fill-opacity="' + (lit ? 1 : 0.2) + '" stroke="#fff" stroke-width="2.5"/>');
          if (lit) out.push('<text x="' + p[0] + '" y="' + (p[1] - 16) + '" text-anchor="middle" font-size="19" font-weight="700" fill="' + ink + '">' + esc(data[i].value) + "</text>");
          out.push('<text x="' + p[0] + '" y="' + (baseY + 30) + '" text-anchor="middle" font-size="19" fill="' + ink + '" fill-opacity="' + (lit ? 1 : 0.35) + '">' + esc(data[i].label) + "</text>");
        });
      } else { /* bar */
        var barW = Math.min(96, slot * 0.56);
        var accent = el.accent || PS.CHART_PALETTE[0];
        data.forEach(function (d, i) {
          var bh = plotH * Math.abs(+d.value) / max;
          var x = padL + slot * i + (slot - barW) / 2;
          var isMax = Math.abs(+d.value) === max;
          var lit = i < reveal;
          var active = i === reveal - 1;
          out.push('<rect x="' + x.toFixed(1) + '" y="' + (baseY - bh).toFixed(1) + '" width="' + barW +
            '" height="' + Math.max(3, bh).toFixed(1) + '" rx="4" fill="' +
            (active || isMax ? accent : ink) + '" fill-opacity="' +
            (!lit ? 0.1 : active || isMax ? 1 : 0.26) + '"/>');
          if (lit) out.push('<text x="' + (x + barW / 2) + '" y="' + (baseY - bh - 13) + '" text-anchor="middle" font-size="22" font-weight="800" fill="' + ink + '">' + esc(d.value) + "</text>");
          out.push('<text x="' + (x + barW / 2) + '" y="' + (baseY + 32) + '" text-anchor="middle" font-size="20" font-weight="600" fill="' + ink + '" fill-opacity="' + (lit ? 0.82 : 0.3) + '">' + esc(d.label) + "</text>");
        });
      }
    }
    out.push("</svg>");
    return out.join("");
  };

  PS.parseChartData = function (text) {
    return String(text || "").split("\n").map(function (line) {
      var m = line.trim().match(/^(.*?)[\s:：,=]+(-?\d+(?:\.\d+)?)\s*%?$/);
      if (!m) return null;
      return { label: m[1].trim() || "—", value: parseFloat(m[2]) };
    }).filter(Boolean).slice(0, 10);
  };
  PS.chartDataText = function (data) {
    return (data || []).map(function (d) { return d.label + ": " + d.value; }).join("\n");
  };

  /* ---------- free image search: Wikimedia Commons (no key, CORS *) ---------- */
  PS.searchFreeImages = function (query, limit) {
    var q = String(query || "").trim();
    if (!q) return Promise.reject(new Error("כתבו מה לחפש — עדיף באנגלית, למשל: electricity pylon"));
    var url = "https://commons.wikimedia.org/w/api.php?action=query" +
      "&generator=search&gsrnamespace=6&gsrlimit=" + (limit || 24) +
      "&gsrsearch=" + encodeURIComponent(q + " filetype:bitmap") +
      "&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=900&format=json&origin=*";
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("החיפוש נכשל (" + res.status + "). נסו שוב.");
      return res.json();
    }).then(function (data) {
      var pages = data && data.query && data.query.pages;
      if (!pages) return [];
      return Object.keys(pages).map(function (k) { return pages[k]; })
        .filter(function (p) { return p.imageinfo && p.imageinfo[0] && p.imageinfo[0].thumburl; })
        .sort(function (a, b) { return (a.index || 0) - (b.index || 0); })
        .map(function (p) {
          var info = p.imageinfo[0];
          var meta = info.extmetadata || {};
          var license = meta.LicenseShortName ? meta.LicenseShortName.value : "";
          return {
            title: String(p.title || "").replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
            thumb: info.thumburl,
            url: info.thumburl,
            page: info.descriptionurl || "",
            credit: "Wikimedia Commons" + (license ? " · " + license : "")
          };
        });
    }).catch(function (err) {
      if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
        throw new Error("אין חיבור לרשת או שהחיפוש נחסם. בדקו את החיבור ונסו שוב.");
      throw err;
    });
  };

  /* Relevance gate for automatic fallback photos. Wikimedia search
     happily returns a circuit-board photo for a temperature slide;
     an unrelated picture is worse than an honest icon. The title
     must share a significant word with the query (stemmed lightly),
     otherwise the image is rejected. */
  var STOP_WORDS = { the: 1, and: 1, with: 1, from: 1, image: 1, photo: 1,
    picture: 1, illustration: 1, diagram: 1, view: 1, close: 1, up: 1 };
  function significantWords(text) {
    return String(text || "").toLowerCase().split(/[^a-z]+/)
      .filter(function (w) { return w.length >= 4 && !STOP_WORDS[w]; })
      .map(function (w) { return w.replace(/(ing|ers|er|es|s)$/, ""); });
  }
  PS.freeImageRelevant = function (query, title) {
    var q = significantWords(query), t = significantWords(title);
    if (!q.length || !t.length) return false;
    return q.some(function (w) {
      return t.some(function (x) {
        return x === w || x.indexOf(w) === 0 || w.indexOf(x) === 0;
      });
    });
  };

  /* One best RELEVANT free image for automatic AI-build visuals;
     null when nothing relevant exists, so callers fall back to an
     icon instead of an unrelated photo. */
  PS.findFreeImage = function (query) {
    if (!query) return Promise.resolve(null);
    var timeout = new Promise(function (resolve) {
      setTimeout(function () { resolve(null); }, 7000);
    });
    return Promise.race([
      PS.searchFreeImages(query, 12).then(function (r) {
        var hit = (r || []).filter(function (img) {
          return PS.freeImageRelevant(query, img.title);
        })[0];
        return hit || null;
      }).catch(function () { return null; }),
      timeout
    ]);
  };

  /* ---------- AI image generation (Gemini image model, paid/quota) ---------- */
  PS.aiGenerateImage = function (opts) {
    var key = String(opts.apiKey || "").trim();
    var prompt = String(opts.prompt || "").trim();
    var model = String(opts.model || "").trim() || PS.DEFAULT_IMAGE_MODEL || "gemini-nano-banana-3";
    if (model === PS.OLD_IMAGE_MODEL) model = PS.DEFAULT_IMAGE_MODEL;
    if (!key) return Promise.reject(new Error(
      "חסר מפתח Gemini. הוסיפו מפתח במחולל המצגת ← בנייה חכמה (AI), ואז חזרו לכאן."));
    if (!prompt) return Promise.reject(new Error("כתבו תיאור לתמונה."));

    function attemptOnce() {
      var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 90000) : null;
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(model) + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"] }
        })
      }).then(function (res) {
        if (timer) clearTimeout(timer);
        return res;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (err && err.name === "AbortError")
          throw new Error("יצירת האיור לקחה יותר מדי זמן ועצרה.");
        throw err;
      }).then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            var msg = body && body.error && body.error.message;
            var err;
            if (res.status === 500 || res.status === 503)
              err = new Error("שרתי Google עמוסים כרגע (שגיאה " + res.status + "), גם אחרי כמה ניסיונות חוזרים. " +
                "זו תקלת עומס זמנית בצד Google, לא בעיית מפתח. חכו כמה דקות ונסו שוב.");
            else if (res.status === 429)
              err = new Error("יצירת האיורים נדחתה (429): למודל " + model + " אין שכבה חינמית, " +
                "והוא עולה כ־0.034 דולר לתמונה. צריך להפעיל חיוב בפרויקט של המפתח ב־Google AI Studio, " +
                "או שהמכסה נגמרה.");
            else if (res.status === 400 || res.status === 403 || res.status === 404)
              err = new Error("מודל האיורים לא זמין למפתח הזה (" + model + ", שגיאה " + res.status + "). " +
                "למודל הזה אין שכבה חינמית (כ־0.034 דולר לתמונה), אז כנראה צריך להפעיל חיוב " +
                "בפרויקט של המפתח ב־Google AI Studio." +
                (msg ? " פרטי Google: " + msg : ""));
            else
              err = new Error("יצירת התמונה נכשלה (" + res.status + ")." + (msg ? " " + msg : ""));
            err.status = res.status;
            throw err;
          });
        }
        return res.json();
      }).then(function (data) {
        var parts = data && data.candidates && data.candidates[0] &&
          data.candidates[0].content && data.candidates[0].content.parts || [];
        for (var i = 0; i < parts.length; i++) {
          var inline = parts[i].inlineData || parts[i].inline_data;
          if (inline && inline.data)
            return "data:" + (inline.mimeType || inline.mime_type || "image/png") +
              ";base64," + inline.data;
        }
        throw new Error("המודל לא החזיר תמונה. נסו תיאור אחר או מודל אחר.");
      });
    }

    /* Transient overload (429/500/503) retries with growing waits
       before the caller falls back to a free photo / icon. */
    var run = (PS.withTransientRetry)
      ? PS.withTransientRetry(attemptOnce, {
          delays: opts.retryDelays,
          onRetry: typeof opts.onRetry === "function" ? opts.onRetry : function () {}
        })
      : attemptOnce();
    return run.catch(function (err) {
      if ((err && (err.name === "TypeError" || /fetch failed|failed to fetch|networkerror|load failed/i.test(String(err.message || "")))))
        throw new Error("אין חיבור לרשת או שהבקשה נחסמה. בדקו את החיבור ונסו שוב.");
      throw err;
    });
  };
})();

/* ---------- media UI wiring (picker panels) ---------- */
(function () {
  var $ = function (id) { return document.getElementById(id); };

  PS.initMedia = function () {
    /* icon picker */
    var grid = $("iconGrid");
    if (grid) {
      grid.innerHTML = PS.ICON_NAMES.map(function (name) {
        return '<button class="icon-cell" data-icon="' + name + '" title="' +
          PS.ICONS[name][0] + '"><span class="icon-cell-art">' +
          PS.iconSvg(name, "#e9c46a") + '</span><span class="icon-cell-label">' +
          PS.ICONS[name][0] + "</span></button>";
      }).join("");
      grid.addEventListener("click", function (e) {
        var btn = e.target.closest ? e.target.closest("[data-icon]") : null;
        if (!btn) return;
        PS.addIcon(btn.dataset.icon);
        $("iconModal").classList.add("hidden");
        PS.toast("האייקון נוסף — אפשר לגרור ולשנות צבע וגודל");
      });
    }
    if ($("iconBtn")) $("iconBtn").addEventListener("click", function () {
      $("iconModal").classList.remove("hidden");
    });

    /* chart picker */
    if ($("chartBtn")) $("chartBtn").addEventListener("click", function () {
      $("chartModal").classList.remove("hidden");
    });
    document.querySelectorAll("[data-chart]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        PS.addChart(btn.dataset.chart);
        $("chartModal").classList.add("hidden");
        PS.toast("הגרף נוסף — ערכו את הנתונים בפאנל המאפיינים");
      });
    });

    /* free image search */
    function runImageSearch() {
      var q = $("imageQuery").value.trim();
      var err = $("imageSearchError"), box = $("imageResults");
      err.classList.add("hidden");
      box.innerHTML = '<div class="search-status">⏳ מחפש תמונות…</div>';
      PS.searchFreeImages(q, 24).then(function (results) {
        if (!results.length) {
          box.innerHTML = '<div class="search-status">לא נמצאו תמונות. נסו מילים אחרות באנגלית.</div>';
          return;
        }
        box.innerHTML = "";
        results.forEach(function (r) {
          var cell = document.createElement("button");
          cell.className = "image-cell";
          cell.title = r.title + " · " + r.credit;
          var img = document.createElement("img");
          img.src = r.thumb;
          img.alt = r.title;
          img.loading = "lazy";
          var cap = document.createElement("span");
          cap.textContent = r.title;
          cell.appendChild(img);
          cell.appendChild(cap);
          cell.addEventListener("click", function () {
            PS.addImage(r.url, r.credit);
            $("imageSearchModal").classList.add("hidden");
            PS.toast("התמונה נוספה לשקף");
          });
          box.appendChild(cell);
        });
      }).catch(function (e) {
        box.innerHTML = "";
        err.textContent = e.message;
        err.classList.remove("hidden");
      });
    }
    if ($("imageSearchBtn")) $("imageSearchBtn").addEventListener("click", function () {
      $("imageSearchModal").classList.remove("hidden");
      $("imageQuery").focus();
    });
    if ($("imageSearchGo")) $("imageSearchGo").addEventListener("click", runImageSearch);
    if ($("imageQuery")) $("imageQuery").addEventListener("keydown", function (e) {
      if (e.key === "Enter") runImageSearch();
    });

    /* AI image */
    if ($("aiImageBtn")) $("aiImageBtn").addEventListener("click", function () {
      var slide = PS.currentSlide();
      var heading = "";
      if (slide && slide.elements) {
        var texts = slide.elements.filter(function (el) { return el.type === "text"; });
        texts.sort(function (a, b) { return (b.fontSize || 0) - (a.fontSize || 0); });
        if (texts.length) heading = texts[0].text.split("\n")[0];
      }
      if (heading && !$("aiImagePrompt").value)
        $("aiImagePrompt").value = "איור מקצועי ונקי למצגת בנושא: " + heading;
      $("aiImageModal").classList.remove("hidden");
    });
    if ($("aiImageGo")) $("aiImageGo").addEventListener("click", function () {
      var btn = $("aiImageGo"), err = $("aiImageError");
      var prompt = $("aiImagePrompt").value.trim();
      err.classList.add("hidden");
      if (!prompt) { err.textContent = "כתבו מה ליצור."; err.classList.remove("hidden"); return; }
      btn.disabled = true;
      btn.textContent = "⏳ Codex יוצר תמונה…";
      /* Codex from the subscription first, like every illustration
         in the studio. Paid Gemini only if Codex is unavailable
         and a key exists in settings. */
      var codex = PS.generateCodexIllustration
        ? PS.generateCodexIllustration(prompt, {
            onRetry: function () { btn.textContent = "⏳ מנסה שוב ב־Codex…"; } })
        : Promise.reject(new Error("Codex לא זמין"));
      codex.catch(function (codexErr) {
        if (!PS.aiLoadKey("gemini")) throw codexErr;
        btn.textContent = "⏳ Codex לא זמין, עובר לגיבוי…";
        return PS.aiGenerateImage({
          apiKey: PS.aiLoadKey("gemini"), prompt: prompt,
          model: $("aiImageModel") ? $("aiImageModel").value : undefined
        });
      }).then(function (src) {
        PS.addImage(src, "נוצר ב־AI");
        $("aiImageModal").classList.add("hidden");
        PS.toast("התמונה נוצרה ונוספה לשקף");
      }).catch(function (e) {
        err.textContent = e.message;
        err.classList.remove("hidden");
      }).then(function () {
        btn.disabled = false;
        btn.textContent = "צור תמונה";
      });
    });

    /* close buttons + backdrop for the new modals */
    ["iconModal", "chartModal", "imageSearchModal", "aiImageModal"].forEach(function (id) {
      var modal = $(id);
      if (!modal) return;
      modal.addEventListener("click", function (e) {
        if (e.target === modal) modal.classList.add("hidden");
      });
      modal.querySelectorAll("[data-close]").forEach(function (btn) {
        btn.addEventListener("click", function () { modal.classList.add("hidden"); });
      });
    });
  };
})();
