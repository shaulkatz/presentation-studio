/* Export / import: standalone HTML deck, JSON backup, print. */
(function () {
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function safeName(title) {
    return (title || "presentation").replace(/[\\/:*?"<>|]/g, "").trim().replace(/\s+/g, "-") || "presentation";
  }

  PS.exportJSON = function () {
    download(safeName(PS.state.deck.title) + ".json",
      JSON.stringify(PS.state.deck, null, 2), "application/json");
    PS.toast("קובץ הגיבוי הורד");
  };

  PS.importJSON = function (file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var deck = JSON.parse(reader.result);
        if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) throw new Error("bad deck");
        if (deck.kind === "html" && typeof deck.html !== "string") throw new Error("bad deck");
        PS.pushHistory();
        PS.state.deck = deck;
        PS.state.slideIndex = 0;
        PS.state.selectedId = null;
        PS.renderAll(); PS.autosave();
        PS.toast("המצגת יובאה בהצלחה");
      } catch (e) {
        PS.toast("הקובץ אינו מצגת תקינה");
      }
    };
    reader.readAsText(file);
  };

  PS.printDeck = function () {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      PS.toast("מצגת מאפס מדפיסים מהקובץ העצמאי: ייצאו HTML ופתחו אותו בדפדפן להדפסה");
      return;
    }
    var area = document.getElementById("printArea");
    area.innerHTML = "";
    PS.state.deck.slides.forEach(function (slide, i) {
      var node = PS.renderSlide(slide, PS.state.deck, {
        index: i, total: PS.state.deck.slides.length
      });
      var holder = document.createElement("div");
      holder.style.position = "relative";
      holder.style.width = "1280px";
      holder.style.height = "720px";
      holder.style.overflow = "hidden";
      holder.appendChild(node);
      area.appendChild(holder);
    });
    setTimeout(function () { window.print(); }, 60);
  };

  /* One self-contained HTML file that opens in any browser with
     no server and no internet: external fonts and links are
     stripped, external images are embedded as data URIs when the
     browser can fetch them, and anything unreachable becomes a
     labelled placeholder instead of a broken hole. */
  PS.makeOfflineHtml = function (html) {
    var out = String(html || "");
    out = out.replace(/<link\b[^>]*>/gi, "");
    out = out.replace(/@import[^;]+;/gi, "");
    out = out.replace(/url\(\s*(["']?)(?:https?:)?\/\/[^)]*\)/gi, "none");
    out = out.replace(/\s(?:src|href)\s*=\s*(["'])\/\/[^"']*\1/gi, "");
    var urls = [];
    out.replace(/<img\b[^>]*\ssrc\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi,
      function (m, q, url) { if (urls.indexOf(url) < 0) urls.push(url); return m; });
    function embed(url) {
      if (typeof fetch !== "function") return Promise.resolve(null);
      return fetch(url).then(function (res) {
        if (!res.ok) throw new Error("fetch");
        return res.blob();
      }).then(function (blob) {
        return new Promise(function (resolve) {
          var reader = new FileReader();
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = function () { resolve(null); };
          reader.readAsDataURL(blob);
        });
      }).catch(function () { return null; });
    }
    return Promise.all(urls.map(embed)).then(function (dataUris) {
      urls.forEach(function (url, i) {
        if (dataUris[i]) out = out.split(url).join(dataUris[i]);
      });
      out = out.replace(/<img\b([^>]*)>/gi, function (m, attrs) {
        var src = attrs.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
        if (!src || /^data:/i.test(src[2])) return m;
        var alt = (attrs.match(/\salt\s*=\s*(["'])(.*?)\1/i) || [])[2] || "תמונה";
        return '<div role="img" aria-label="' + alt.replace(/"/g, "&quot;") +
          '" style="min-height:180px;display:flex;align-items:center;' +
          'justify-content:center;border:2px dashed currentColor;' +
          'border-radius:16px;padding:24px;text-align:center;font-size:20px">' +
          alt.replace(/</g, "&lt;") + "</div>";
      });
      /* system font stacks so Hebrew renders everywhere offline */
      out = out.replace(/font-family\s*:\s*([^;}]+)/gi, function (m, stack) {
        if (/sans-serif|serif|monospace/i.test(stack)) return m;
        return "font-family:" + stack + ",'Segoe UI',Arial,sans-serif";
      });
      return out;
    });
  };

  /* Standalone single-file HTML: deck JSON + embedded renderer. */
  PS.exportStandalone = function () {
    if (PS.isHtmlDeck && PS.isHtmlDeck(PS.state.deck)) {
      PS.toast("מכין קובץ אחד שעובד בלי אינטרנט…");
      return PS.makeOfflineHtml(PS.finalizeScratchHtml(PS.state.deck.html))
        .then(function (html) {
          download(safeName(PS.state.deck.title) + ".html", html,
            "text/html;charset=utf-8");
          PS.toast("מצגת HTML עצמאית הורדה, נפתחת בכל מחשב בלי אינטרנט");
        });
    }
    var deck = PS.clone(PS.state.deck);
    (deck.slides || []).forEach(function (slide) {
      if (PS.slideNotesWithCredits)
        slide.notes = PS.slideNotesWithCredits(slide);
      slide.elements = (slide.elements || []).filter(function (el) {
        return el.role !== "credit"; });
    });
    var theme = PS.THEMES[deck.theme];
    if (theme && theme.freeStyle && PS.freeThemeCssVars)
      deck.freeVars = PS.freeThemeCssVars(theme);
    var json = JSON.stringify(deck).replace(/</g, "\\u003c");
    var html = "<!DOCTYPE html>\n<html lang=\"he\" dir=\"rtl\">\n<head>\n<meta charset=\"UTF-8\">\n" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
      "<title>" + escapeHtml(deck.title) + "</title>\n" +
      "" +
      "<style>" + STANDALONE_CSS + "</style>\n</head>\n<body>\n" +
      "<div id=\"stage\"></div>\n" +
      "<div id=\"notes\" class=\"hidden\"></div>\n" +
      "<div id=\"hud\"><span id=\"counter\"></span>" +
      "<div id=\"progress\"><div id=\"fill\"></div></div>" +
      "<span class=\"hint\">← → ניווט · N הערות · F מסך מלא</span></div>\n" +
      "<script>var DECK = " + json + ";\n" + standaloneMediaJs() + STANDALONE_JS + "<\/script>\n</body>\n</html>";
    return PS.makeOfflineHtml(html).then(function (offline) {
      download(safeName(deck.title) + ".html", offline,
        "text/html;charset=utf-8");
      PS.toast("מצגת HTML עצמאית הורדה, נפתחת בכל מחשב בלי אינטרנט");
    });
  };

  function escapeHtml(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  var STANDALONE_CSS = [
    "*{box-sizing:border-box}html,body{height:100%}body{margin:0;background:#000;overflow:hidden;",
    "font-family:'Heebo',sans-serif;display:grid;place-items:center;cursor:pointer}",
    ".hidden{display:none!important}",
    ".slide{position:absolute;left:0;top:0;width:1280px;height:720px;overflow:hidden;flex:none;",
    "font-family:var(--font-body);color:var(--ink);background:var(--bg)}",
    ".slide .el{position:absolute;box-sizing:border-box;transform-origin:center}",
    ".el-inner{width:100%;height:100%;box-sizing:border-box;transform-origin:center}",
    ".el-text{white-space:pre-wrap;word-break:break-word}",
    ".el-image img{width:100%;height:100%;object-fit:cover;display:block;border-radius:inherit}",
    ".el-icon svg,.el-chart svg{width:100%;height:100%;display:block}",
    ".el-text[data-role=heading],.el-text[data-role=coverTitle],.el-text[data-role=quote]{text-wrap:balance}",
    ".slide-num{position:absolute;bottom:30px;right:96px;font-size:15px;font-weight:600;",
    "letter-spacing:.14em;font-variant-numeric:tabular-nums;color:var(--faint,var(--muted));z-index:999}",
    ".slide-progress{position:absolute;bottom:0;left:0;height:4px;background:var(--accent);z-index:999}",
    ".theme-cinematic{--bg:radial-gradient(1100px 640px at 88% -12%,rgba(217,169,79,.13),rgba(217,169,79,0) 58%),radial-gradient(900px 700px at -10% 112%,rgba(74,96,140,.20),rgba(74,96,140,0) 60%),linear-gradient(168deg,#1a1f2b,#12161f 52%,#0c0f16);",
    "--ink:#f5f0e6;--muted:rgba(245,240,230,.64);--faint:rgba(245,240,230,.40);--accent:#d9a94f;",
    "--font-display:'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif;--font-body:'Heebo','Assistant','Noto Sans Hebrew',sans-serif}",
    ".theme-editorial{--bg:radial-gradient(1000px 600px at 100% 0%,rgba(192,57,43,.06),rgba(192,57,43,0) 55%),linear-gradient(172deg,#fbf7ec,#f6efe0 58%,#efe5d0);--ink:#191612;",
    "--muted:rgba(25,22,18,.62);--faint:rgba(25,22,18,.42);--accent:#c0392b;",
    "--font-display:'Frank Ruhl Libre','Playfair Display','Noto Serif Hebrew',serif;--font-body:'Assistant','Heebo','Noto Sans Hebrew',sans-serif}",
    ".theme-vibrant{--bg:radial-gradient(900px 620px at 105% -8%,rgba(242,193,78,.20),rgba(242,193,78,0) 56%),radial-gradient(1000px 760px at -12% 110%,rgba(226,112,58,.34),rgba(226,112,58,0) 62%),linear-gradient(155deg,#123c36,#17544a 54%,#0f332e);--ink:#fffaf0;",
    "--muted:rgba(255,250,240,.78);--faint:rgba(255,250,240,.5);--accent:#f2c14e;--font-display:'Rubik','Heebo','Noto Sans Hebrew',sans-serif;--font-body:'Rubik','Heebo','Noto Sans Hebrew',sans-serif}",
    ".theme-clinical{--bg:radial-gradient(1000px 600px at 92% -10%,rgba(11,138,137,.10),rgba(11,138,137,0) 56%),linear-gradient(168deg,#fff,#f2f8f8 55%,#e6f1f2);--ink:#0e2e3a;",
    "--muted:rgba(14,46,58,.62);--faint:rgba(14,46,58,.42);--accent:#0b8a89;--font-display:'Heebo','Assistant','Noto Sans Hebrew',sans-serif;--font-body:'Heebo','Assistant','Noto Sans Hebrew',sans-serif}",
    ".el-visual{position:relative;width:100%;height:100%;overflow:hidden;background:rgba(0,0,0,.18)}",
    ".visual-canvas{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:center center;transition:transform 1.15s cubic-bezier(.22,1,.36,1)}",
    ".visual-layer{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;opacity:0;clip-path:inset(0 0 100% 0);transition:opacity .85s ease,clip-path 1s cubic-bezier(.22,1,.36,1)}",
    ".visual-layer.is-visible{opacity:1;clip-path:inset(0 0 0 0)}",
    ".visual-layer.is-active{z-index:3}",
    ".visual-comparison .visual-layer[data-layer-index='1']{clip-path:inset(0 0 0 100%)}",
    ".visual-comparison .visual-layer[data-layer-index='1'].is-visible{clip-path:inset(0 0 0 0)}",
    ".visual-seam{position:absolute;top:0;bottom:0;left:50%;width:4px;background:var(--accent);opacity:0;transition:opacity .6s ease .35s;z-index:4}",
    ".visual-seam.is-visible{opacity:.9}",
    ".visual-empty{position:absolute;inset:18%;opacity:.5}.visual-empty svg{width:100%;height:100%}",
    ".visual-chart{width:100%;height:100%;padding:10px 18px;box-sizing:border-box}.visual-chart svg{width:100%;height:100%}",
    ".visual-label-chip{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;text-align:center;border-radius:10px;padding:7px 14px;box-sizing:border-box;line-height:1.2;box-shadow:0 12px 26px -12px rgba(0,0,0,.55);border:1.5px solid rgba(255,255,255,.4);z-index:6}",
    ".visual-label-chip.reveal-hidden{transform:translate(-50%,-38%)}",
    ".visual-leaders{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:5}",
    ".visual-leader-line{stroke:var(--accent);stroke-width:2.5;stroke-linecap:round;vector-effect:non-scaling-stroke}",
    ".visual-leader-halo{fill:none;stroke:rgba(255,255,255,.9);stroke-width:2;vector-effect:non-scaling-stroke}",
    ".visual-leader-dot{fill:var(--accent);stroke:rgba(255,255,255,.95);stroke-width:2.5;vector-effect:non-scaling-stroke}",
    ".reveal-item{transition:opacity .55s ease,transform .65s cubic-bezier(.22,1,.36,1)}",
    ".reveal-hidden{opacity:0!important;transform:translateY(26px);pointer-events:none}",
    ".visual-leader.reveal-hidden{transform:none}.reveal-past{opacity:.58}",
    ".visual-label-chip.reveal-past,.el[data-role=stepTick].reveal-past{opacity:.85}",
    ".el[data-role=stepNumber].reveal-active{transform:scale(1.18)}",
    "@keyframes ps-fade{from{opacity:0}to{opacity:1}}",
    "@keyframes ps-rise{from{opacity:0;transform:translateY(46px)}to{opacity:1;transform:translateY(0)}}",
    "@keyframes ps-slide{from{opacity:0;transform:translateX(70px)}to{opacity:1;transform:translateX(0)}}",
    "@keyframes ps-zoom{from{opacity:0;transform:scale(.82)}to{opacity:1;transform:scale(1)}}",
    "@keyframes ps-blur{from{opacity:0;filter:blur(14px)}to{opacity:1;filter:blur(0)}}",
    ".animating .el[data-anim=fade]{animation:ps-fade both}",
    ".animating .el[data-anim=rise]{animation:ps-rise both}",
    ".animating .el[data-anim=slide]{animation:ps-slide both}",
    ".animating .el[data-anim=zoom]{animation:ps-zoom both}",
    ".animating .el[data-anim=blur]{animation:ps-blur both}",
    "@keyframes tr-fade{from{opacity:0}to{opacity:1}}",
    "@keyframes tr-slide{from{opacity:0;transform:translateX(-60px)}to{opacity:1;transform:translateX(0)}}",
    "@keyframes tr-zoom{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:scale(1)}}",
    ".tr-fade{animation:tr-fade .55s ease both}.tr-slide{animation:tr-slide .55s cubic-bezier(.22,1,.36,1) both}",
    ".tr-zoom{animation:tr-zoom .55s cubic-bezier(.22,1,.36,1) both}",
    "#hud{position:fixed;bottom:0;left:0;right:0;display:flex;align-items:center;gap:16px;",
    "padding:14px 22px;color:rgba(255,255,255,.75);font-size:13px;pointer-events:none;",
    "background:linear-gradient(0deg,rgba(0,0,0,.55),transparent)}",
    "#progress{flex:1;height:3px;background:rgba(255,255,255,.22);border-radius:3px;overflow:hidden}",
    "#fill{height:100%;background:#d4a94e;transition:width .45s ease}.hint{opacity:.65}",
    "#notes{position:fixed;bottom:58px;inset-inline-start:22px;max-width:480px;max-height:40vh;",
    "overflow-y:auto;background:rgba(12,13,18,.92);color:#f0ead8;border:1px solid rgba(212,169,78,.5);",
    "border-radius:14px;padding:16px 20px;font-size:16px;line-height:1.75;white-space:pre-wrap;cursor:default}"
  ].join("\n");

  function standaloneMediaJs() {
    var icons = {};
    PS.ICON_NAMES.forEach(function (n) { icons[n] = PS.ICONS[n][1]; });
    return "var ICONS=" + JSON.stringify(icons) + ";\n" +
      "var CHART_PALETTE=" + JSON.stringify(PS.CHART_PALETTE) + ";\n" +
      "function escHtml(s){return String(s==null?'':s).replace(/&/g,'&amp;')" +
      ".replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;')}\n" +
      "function iconSvg(name,color){return '<svg viewBox=\"0 0 24 24\" width=\"100%\" height=\"100%\" fill=\"none\" stroke=\"'+" +
      "(color||'#d4a94e')+'\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\">'+" +
      "(ICONS[name]||ICONS.star)+'</svg>'}\n" +
      "var chartSvg=" + PS.chartSvg.toString()
        .replace(/PS\.CHART_PALETTE/g, "CHART_PALETTE")
        .replace(/esc\(/g, "escHtml(") + ";\n";
  }

  var STANDALONE_JS = [
    "var idx=0,step=0,slideNode=null;",
    "function visualEl(slide){for(var i=0;i<slide.elements.length;i++)if(slide.elements[i].type==='visual')return slide.elements[i];return null}",
    "function stepCount(){var v=visualEl(DECK.slides[idx]);return v&&v.plan&&v.plan.steps?Math.max(1,v.plan.steps.length):1}",
    "function layerStep(plan,i){return plan&&(plan.type==='annotated-diagram'||plan.type==='hero-image')?0:i}",
    "function stepScale(plan,st){if(!plan||plan.type==='data-story')return 1;if(plan.type==='hero-image')return 1.035;return 1+Math.max(0,Math.min(4,st||0))*0.011}",
    "function labelsOf(slide){return slide.elements.filter(function(el){return el.role==='visualLabel'&&typeof el.anchorX==='number'})}",
    "function visualHtml(el,cur,slide){var plan=el.plan||{type:'hero-image',steps:[]};",
    " if(plan.type==='data-story')return '<div class=\"el-visual visual-data-story\" style=\"border-radius:'+(el.radius||0)+'px\"><div class=\"visual-chart\">'+chartSvg(el,cur+1)+'</div></div>';",
    " var layers=(el.layers&&el.layers.length)?el.layers:(el.src?[el.src]:[]);",
    " var h='<div class=\"el-visual visual-'+plan.type+'\" style=\"border-radius:'+(el.radius||0)+'px'+(el.bg?';background:'+el.bg:'')+(el.shadow?';box-shadow:0 24px 48px -18px rgba(0,0,0,.42)':'')+'\">';",
    " h+='<div class=\"visual-canvas\" style=\"transform:scale('+stepScale(plan,cur)+')\">';",
    " if(!layers.length)h+='<div class=\"visual-empty\">'+iconSvg(el.icon||'gear',el.accent||undefined)+'</div>';",
    " layers.forEach(function(src,i){var st=layerStep(plan,i);",
    "  h+='<img class=\"visual-layer'+(st<=cur?' is-visible':'')+(st===cur?' is-active':'')+(st<cur?' is-past':'')+'\" data-layer-step=\"'+st+'\" data-layer-index=\"'+i+'\" src=\"'+src+'\" alt=\"\">'});",
    " if(plan.type==='comparison'&&layers.length>1)h+='<div class=\"visual-seam'+(cur>=1?' is-visible':'')+'\"></div>';",
    " var labels=labelsOf(slide);",
    " if(labels.length){h+='<svg class=\"visual-leaders\" viewBox=\"0 0 '+el.w+' '+el.h+'\" preserveAspectRatio=\"none\">';",
    "  labels.forEach(function(l){var rc=l.revealStep>cur?'reveal-hidden':l.revealStep===cur?'reveal-active':'reveal-past';",
    "   h+='<g class=\"visual-leader reveal-item '+rc+'\" data-reveal-step=\"'+l.revealStep+'\">'+",
    "   '<line class=\"visual-leader-line\" data-label-id=\"'+l.id+'\"></line>'+",
    "   '<circle class=\"visual-leader-halo\" data-label-id=\"'+l.id+'\" r=\"13\"></circle>'+",
    "   '<circle class=\"visual-leader-dot\" data-label-id=\"'+l.id+'\" r=\"7\"></circle></g>'});",
    "  h+='</svg>';",
    "  labels.forEach(function(l){var rc=l.revealStep>cur?'reveal-hidden':l.revealStep===cur?'reveal-active':'reveal-past';",
    "   h+='<div class=\"visual-label-chip reveal-item '+rc+'\" data-reveal-step=\"'+l.revealStep+'\" data-label-id=\"'+l.id+'\" dir=\"'+dir(l.text)+'\" style=\"left:'+(l.visualRelX*100)+'%;top:'+(l.visualRelY*100)+'%;width:'+l.w+'px;min-height:'+l.h+'px;font-size:'+(l.fontSize||24)+'px;font-weight:'+(l.fontWeight||800)+';color:'+(l.color||el.labelInk||'#fff')+';background:'+(l.fill||el.labelFill||'#1b2130')+';border-radius:'+(l.radius||10)+'px\">'+escHtml(l.text)+'</div>'});}",
    " h+='</div>';",
    " return h+'</div>'}",
    "function layoutLeaders(canvas,el,labels,cw,ch){labels.forEach(function(l){var ax=l.anchorX*cw,ay=l.anchorY*ch,cx=l.visualRelX*cw,cy=l.visualRelY*ch;",
    " var edgeX=cx+(ax>=cx?l.w/2:-l.w/2);",
    " canvas.querySelectorAll('[data-label-id=\"'+l.id+'\"]').forEach(function(n){",
    "  if(n.tagName==='line'){n.setAttribute('x1',edgeX);n.setAttribute('y1',cy);n.setAttribute('x2',ax);n.setAttribute('y2',ay)}",
    "  else if(n.tagName==='circle'){n.setAttribute('cx',ax);n.setAttribute('cy',ay)}})});",
    " var svg=canvas.querySelector('.visual-leaders');if(svg)svg.setAttribute('viewBox','0 0 '+cw+' '+ch)}",
    "function fitVisual(slide){var vis=visualEl(slide);if(!vis||!slideNode)return;",
    " var canvas=slideNode.querySelector('.visual-canvas');if(!canvas)return;",
    " var labels=labelsOf(slide);layoutLeaders(canvas,vis,labels,vis.w,vis.h);",
    " var img=canvas.querySelector('.visual-layer');if(!img)return;",
    " function fit(){if(!img.naturalWidth)return;var sc=Math.min(vis.w/img.naturalWidth,vis.h/img.naturalHeight);",
    "  var w=Math.round(img.naturalWidth*sc),hh=Math.round(img.naturalHeight*sc);",
    "  canvas.style.left=Math.round((vis.w-w)/2)+'px';canvas.style.top=Math.round((vis.h-hh)/2)+'px';",
    "  canvas.style.width=w+'px';canvas.style.height=hh+'px';layoutLeaders(canvas,vis,labels,w,hh)}",
    " if(img.complete&&img.naturalWidth)fit();else img.addEventListener('load',fit)}",
    "function applyStep(){if(!slideNode)return;var slide=DECK.slides[idx];",
    " slideNode.querySelectorAll('[data-reveal-step]').forEach(function(n){var s2=parseInt(n.dataset.revealStep,10);",
    "  n.classList.toggle('reveal-hidden',s2>step);n.classList.toggle('reveal-active',s2===step);n.classList.toggle('reveal-past',s2<step)});",
    " slideNode.querySelectorAll('.visual-layer').forEach(function(img){var s2=parseInt(img.dataset.layerStep,10);",
    "  img.classList.toggle('is-visible',s2<=step);img.classList.toggle('is-active',s2===step);img.classList.toggle('is-past',s2<step)});",
    " var seam=slideNode.querySelector('.visual-seam');if(seam)seam.classList.toggle('is-visible',step>=1);",
    " var canvas=slideNode.querySelector('.visual-canvas');var vis2=visualEl(slide);",
    " if(canvas&&vis2)canvas.style.transform='scale('+stepScale(vis2.plan,step)+')';",
    " var v=visualEl(slide);if(v&&v.plan&&v.plan.type==='data-story'){var c=slideNode.querySelector('.visual-chart');if(c)c.innerHTML=chartSvg(v,step+1)}",
    " counter()}",
    "function dir(t){return /[\\u0590-\\u05FF\\u0600-\\u06FF]/.test(t||'')?'rtl':'ltr'}",
    "function render(slide,i){var vis=visualEl(slide);",
    " var root=document.createElement('div');",
    " root.className='slide theme-'+(DECK.theme||'cinematic')+' animating';",
    " root.setAttribute('dir','rtl');",
    " if(DECK.styleBrief&&DECK.freeVars){Object.keys(DECK.freeVars).forEach(function(k){root.style.setProperty(k,DECK.freeVars[k])})}",
    " slide.elements.slice().sort(function(a,b){return a.z-b.z}).forEach(function(el){",
    "  if(el.role==='visualLabel'&&vis)return;",
    "  var node=document.createElement('div');node.className='el';",
    "  node.dataset.anim=(el.anim&&el.anim.type)||'none';if(el.role)node.dataset.role=el.role;",
    "  if(typeof el.revealStep==='number'){node.dataset.revealStep=el.revealStep;node.classList.add('reveal-item');",
    "   node.classList.add(el.revealStep>step?'reveal-hidden':el.revealStep===step?'reveal-active':'reveal-past')}",
    "  node.style.left=el.x+'px';node.style.top=el.y+'px';",
    "  node.style.width=el.w+'px';node.style.height=el.h+'px';node.style.zIndex=el.z;",
    "  if(el.anim&&el.anim.type!=='none'&&typeof el.revealStep!=='number'){node.style.animationDelay=(el.anim.delay||0)+'ms';",
    "   node.style.animationDuration=(el.anim.duration||700)+'ms'}",
    "  var inner=document.createElement('div');inner.className='el-inner';",
    "  inner.style.transform='rotate('+(el.rotation||0)+'deg)';",
    "  inner.style.opacity=el.opacity==null?1:el.opacity;",
    "  if(el.type==='text'){inner.classList.add('el-text');if(el.role)inner.dataset.role=el.role;inner.textContent=el.text||'';",

    "   inner.setAttribute('dir',dir(el.text));inner.style.fontSize=el.fontSize+'px';",
    "   inner.style.fontWeight=el.fontWeight;inner.style.lineHeight=el.lineHeight;",
    "   inner.style.textAlign=el.align;if(el.color)inner.style.color=el.color;",
    "   if(el.fontFamily)inner.style.fontFamily=el.fontFamily}",
    "  else if(el.type==='shape'){inner.style.background=el.fill||'#d4a94e';",
    "   inner.style.borderRadius=el.shape==='circle'?'50%':el.shape==='line'?'999px':(el.radius||0)+'px'}",
    "  else if(el.type==='image'){inner.classList.add('el-image');inner.style.overflow='hidden';",
    "   inner.style.borderRadius=(el.radius||0)+'px';",
    "   if(el.shadow)inner.style.boxShadow='0 24px 48px -18px rgba(0,0,0,.42)';",
    "   var img=document.createElement('img');img.src=el.src;",
    "   img.style.objectFit=el.fit==='contain'?'contain':'cover';inner.appendChild(img)}",
    "  else if(el.type==='media'){inner.classList.add('el-media');inner.style.overflow='hidden';",
    "   inner.innerHTML='<'+(el.kind==='audio'?'audio':'video')+' controls src=\"'+el.src+'\" style=\"width:100%;height:100%;object-fit:contain;background:#000\"></'+(el.kind==='audio'?'audio':'video')+'>'}",
    "  else if(el.type==='icon'){inner.classList.add('el-icon');",
    "   inner.innerHTML=iconSvg(el.icon,el.color||undefined)}",
    "  else if(el.type==='chart'){inner.classList.add('el-chart');",
    "   inner.innerHTML=chartSvg(el)}",
    "  else if(el.type==='visual'){inner.innerHTML=visualHtml(el,step,slide)}",
    "  node.appendChild(inner);root.appendChild(node)});",
    " var num=document.createElement('div');num.className='slide-num';",
    " num.textContent=(i+1)+' / '+DECK.slides.length;root.appendChild(num);",
    " var prog=document.createElement('div');prog.className='slide-progress';",
    " prog.style.width=((i+1)/DECK.slides.length*100)+'%';root.appendChild(prog);",
    " return root}",
    "function show(){var stage=document.getElementById('stage');stage.innerHTML='';",
    " var scale=Math.min(innerWidth/1280,innerHeight/720);",
    " var holder=document.createElement('div');",
    " holder.style.width=1280*scale+'px';holder.style.height=720*scale+'px';",
    " holder.style.position='relative';holder.style.overflow='hidden';",
    " var tr=DECK.transition||'fade';if(tr!=='none')holder.classList.add('tr-'+tr);",
    " step=Math.max(0,Math.min(stepCount()-1,step));",
    " var node=render(DECK.slides[idx],idx);slideNode=node;",
    " node.style.transform='scale('+scale+')';node.style.transformOrigin='top left';",
    " holder.appendChild(node);stage.appendChild(holder);fitVisual(DECK.slides[idx]);",
    " counter();",
    " document.getElementById('fill').style.width=((idx+1)/DECK.slides.length*100)+'%';",
    " document.getElementById('notes').textContent=DECK.slides[idx].notes||'אין הערות דובר לשקף הזה.'}",
    "function counter(){document.getElementById('counter').textContent=(idx+1)+' / '+DECK.slides.length+(stepCount()>1?' · שלב '+(step+1)+'/'+stepCount():'')}",
    "function go(d){var n=DECK.slides.length;",
    " if(d>0){if(step<stepCount()-1){step++;applyStep();return}if(idx<n-1){idx++;step=0;show()}}",
    " else{if(step>0){step--;applyStep();return}if(idx>0){idx--;step=stepCount()-1;show()}}}",
    "document.addEventListener('click',function(e){",
    " if(e.target.id==='notes')return;go(e.clientX<innerWidth*0.22?-1:1)});",
    "document.addEventListener('keydown',function(e){",
    " if(e.key==='ArrowLeft'||e.key===' '||e.key==='PageDown'){e.preventDefault();go(1)}",
    " else if(e.key==='ArrowRight'||e.key==='PageUp'){e.preventDefault();go(-1)}",
    " else if(e.key==='Home'){idx=0;step=0;show()}",
    " else if(e.key==='End'){idx=DECK.slides.length-1;step=stepCount()-1;show()}",
    " else if(e.key.toLowerCase()==='n')document.getElementById('notes').classList.toggle('hidden');",
    " else if(e.key.toLowerCase()==='f'){if(document.fullscreenElement)document.exitFullscreen();",
    "  else document.documentElement.requestFullscreen()}});",
    "addEventListener('resize',show);show();"
  ].join("\n");
})();
