/* Halin, maps page: one map program for every planet of the story.
   Choose a planet, a view (globe, flat map or the data of the planet) and a
   style; switch the political layer and the names on and off.
   This script holds the controls, the view and the loading phase;
   maps-draw.js draws the planets and maps-names.js the borders and names.
   Two parts of D3 do the map work. d3-zoom reads the mouse, the wheel, the
   fingers and the double clicks and keeps the zoom and the place; d3-geo holds
   the two projections, the orthographic one for the globe and the
   equirectangular one for the flat map, each with its own rule for where a
   place falls and which lines are in view. Both reach the same largest scale.
   The wheel belongs to the page or to the map, for a whole gesture at a time:
   one that begins while the pointer has not yet moved on the map scrolls the
   page, so the page scrolls past the map; once the pointer has moved on the
   map, the wheel zooms it. At the widest view a new turn outward scrolls the
   page again. In full-page mode the wheel always zooms.
   A change of planet goes through a loading phase: the old planet leaves the
   screen, the script and the pictures of the new one load, and then the planet
   appears. A later choice always replaces an earlier one.
   The size and the pixels of the screen are read again at every change: of the
   window, of the zoom of the browser, of full-page mode, and of the screen the
   window is on.
   The rounding of the scale bar and the full-page control are adapted from
   MapLibre GL JS; see ../vendor/LICENSES.txt.
   Map resolution, under the gear on the map, sets how many pixels are drawn and how sharp
   the tiles may become. */
(function () {
  "use strict";
  var root = document.querySelector(".mp-app");
  if (!root || !window.HalinMapDraw || !window.HalinD3) return;
  var DATA = window.HalinMaps = window.HalinMaps || {}, K = window.KeepTheLife || {}, RAD = Math.PI / 180, MOST = 110, D3 = window.HalinD3;      /* MOST: the largest scale, in pixels of the page for one degree */
  var KM = { ornesh: 6500, sirna: 3100, kesera: 5600, iiler: 7400, heroina: 64000, tailes: 21000, toi: 8282, earth: 6371 };      /* radius of each planet */
  var B = function (s) { return root.querySelector(s); };
  var stage = B(".mp-stage"), nv = B(".mp-names"), lv = B(".mp-lines"), load = B(".mp-load"), loadText = B(".mp-load-text"), retry = B(".mp-retry"), proj = B(".mp-proj"), bar = B(".mp-scale"), credit = B(".mp-credit"), full = B("[data-full]");
  var sel = B(".mp-planet-select"), info = B(".mp-info");
  var btn = { globe: B("[data-mode=globe]"), map: B("[data-mode=map]"), data: B("[data-mode=data]"), phys: B("[data-style=phys]"), elev: B("[data-style=elev]"),
    pol: B("[data-layer=political]"), names: B("[data-layer=names]"), relief: B("[data-layer=relief]") };
  var st = { planet: null, mode: "globe", data: false, style: "phys", pol: true, names: true, relief: false, lon: 0, lat: 0, gz: 1, z: 1 };
  var d = null, W = 0, H = 0, real = null;
  var pen = window.HalinMapDraw(B(".mp-canvas"), { wake: function () { dirty = true; wake(); } }), cv = pen.canvas, names = window.HalinMapNames(nv, lv, function () { wake(); });
  function calm() { return !!(K.reducedMotion && K.reducedMotion()); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function turn360(x) { return x - 360 * Math.round(x / 360); }

  /* ---- the view: where the ground falls on the screen, and back ----
     Both directions work in CSS pixels; a place on the globe also says how
     squarely it faces the reader, from 1 in the middle to 0 at the rim. */
  function radius(z) { return Math.min(W, H) / 2 * 0.93 * (z || st.gz); }
  function most() { return Math.max(1, MOST / RAD / radius(1)); }       /* the globe zooms in as far as the flat map does */
  function mostFlat() { return Math.max(fitZoom(), MOST * 360 / W); }
  function fitZoom() { return Math.max(1, 2 * H / W); }
  function flatView() {
    var s = W * st.z / 360, lon = st.lon, lat = st.lat, ratio = cv.width / W;
    var p = D3.geoEquirectangular().precision(0).rotate([-lon, 0]).scale(s / RAD).translate([W / 2, H / 2 + lat * s]).clipExtent([[-20, -20], [W + 20, H + 20]]);
    function back(x, y) { var q = p.invert([x, y]); return Math.abs(q[1]) > 90 ? null : [q[0], q[1], 1]; }
    return { flat: true, W: W, H: H, lon: lon, lat: lat, scale: s, least: W * fitZoom() / 360, r: 360 * s * ratio, c: [(lon + 180) / 360, (90 - lat) / 180], style: st.style, pol: st.pol, proj: p,
      project: function (lo, la) { var q = p([lo, la]); return [q[0], q[1], 1]; },
      unproject: back, ground: function (x, y) { var q = back(x / ratio, y / ratio); return q && [(q[0] + 180) / 360, (90 - q[1]) / 180]; } };
  }
  function globeView() {
    var r = radius(), lon = st.lon, lat = st.lat, ratio = cv.width / W;
    var p = D3.geoOrthographic().precision(0).rotate([-lon, -lat]).scale(r).translate([W / 2, H / 2]).clipAngle(90);
    function back(x, y) {
      var m = ((x - W / 2) * (x - W / 2) + (y - H / 2) * (y - H / 2)) / r / r; if (m >= 1) return null;
      var q = p.invert([x, y]); return q && isFinite(q[0]) && isFinite(q[1]) ? [q[0], q[1], Math.sqrt(1 - m)] : null;
    }
    return { flat: false, W: W, H: H, lon: lon, lat: lat, scale: r * RAD, least: radius(1) * RAD, r: r, c: [lon * RAD, lat * RAD], style: st.style, pol: st.pol, proj: p,
      project: function (lo, la) { var c = Math.cos(D3.geoDistance([lo, la], [lon, lat])), q; if (c <= 0) return null; q = p([lo, la]); return [q[0], q[1], c]; },
      unproject: back, ground: function (x, y) { var q = back(x / ratio, y / ratio); return q && [(q[0] + 180) / 360, (90 - q[1]) / 180]; } };
  }
  function view() { return st.mode === "map" ? flatView() : globeView(); }
  function keep() {
    if (st.mode === "map") { var h = H / 2 / (W * st.z / 360); st.lat = h >= 90 ? 0 : clamp(st.lat, h - 90, 90 - h); }
    else st.lat = clamp(st.lat, -90, 90);
    st.lon = turn360(st.lon);
  }

  /* ---- d3-zoom: the zoom and the place ----
     On the flat map its transform is the map itself: the sheet is W wide and
     half as high at zoom 1, endless from west to east and closed at the poles.
     On the globe the transform gives the zoom, and its shifts turn the sphere;
     while the zoom changes, the ground under the pointer stays under it. */
  var before = D3.zoomIdentity, quiet = false, pad = D3.select(cv);
  var zoomer = D3.zoom().filter(mine).clickDistance(4)
    .wheelDelta(function (e) { return clamp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002) * (e.ctrlKey || e.metaKey ? 10 : 1), -0.5, 0.5); })
    .on("start", function (e) { if (e.sourceEvent && e.sourceEvent.type === "mousedown") cv.classList.add("mp-held"); })
    .on("end", function () { cv.classList.remove("mp-held"); })
    .on("zoom", function (e) { if (!quiet && d) moved(e.transform, e.sourceEvent); });
  function moved(t, event) {
    if (st.mode === "map") { st.z = t.k; var s = W * t.k / 360; st.lon = (W / 2 - t.x) / s - 180; st.lat = 90 - (H / 2 - t.y) / s; }
    else {
      var p = event && cv.contains(event.target) ? D3.pointers(event, cv) : [], at = p.length ? [0, 1].map(function (i) { return p.reduce(function (a, q) { return a + q[i]; }, 0) / p.length; }) : [W / 2, H / 2], f = t.k / before.k;
      if (f !== 1) {
        var g = view().unproject(at[0], at[1]); st.gz = t.k;
        for (var i = 0, n; i < 4 && g && Math.abs(st.lat) < 75 && Math.abs(g[1]) < 82 && (n = view().unproject(at[0], at[1])); i++) { st.lon += turn360(g[0] - n[0]); st.lat = clamp(st.lat + g[1] - n[1], -80, 80); }
      }
      var k = 1 / RAD / radius(); st.lon -= (t.x - at[0] + (at[0] - before.x) * f) * k / Math.max(0.25, Math.cos(st.lat * RAD)); st.lat += (t.y - at[1] + (at[1] - before.y) * f) * k;
    }
    before = t; keep(); draw();
  }
  /* gives d3-zoom the place that the page has chosen, with the limits of the view */
  function place() {
    if (!W) return; keep(); quiet = true; var s = W * st.z / 360;
    zoomer.extent([[0, 0], [W, H]]).scaleExtent(st.mode === "map" ? [fitZoom(), mostFlat()] : [1, most()]).translateExtent(st.mode === "map" ? [[-Infinity, 0], [Infinity, W / 2]] : [[-Infinity, -Infinity], [Infinity, Infinity]]);
    before = st.mode === "map" ? D3.zoomIdentity.translate(W / 2 - (st.lon + 180) * s, H / 2 - (90 - st.lat) * s).scale(st.z) : D3.zoomIdentity.scale(st.gz);
    pad.call(zoomer.transform, before); quiet = false; draw();
  }
  function zoomBy(f) { if (d) zoomer.scaleBy(calm() ? pad : pad.transition().duration(220), f); }

  /* ---- one loop draws everything, for as long as something moves ---- */
  var queued = false, ticket = 0, dirty = false, running = false, then = 0;
  function draw() { dirty = true; wake(); }
  function wake() { if (!queued) { queued = true; ticket = requestAnimationFrame(frame); } }
  function frame(now) {
    var dt = running ? clamp(now - then, 1, 250) : 16, still = calm(), more = false; if (queued) cancelAnimationFrame(ticket); queued = false; then = now;
    if (!d || st.data || !W) return;
    keep();
    var v = view();
    if (dirty) {
      dirty = false; var dev = st.mode === "globe" ? Object.assign({}, v, { r: v.r * cv.width / W }) : v;
      if (pen.draw(dev, now, still)) { dirty = true; more = true; }
    }
    if (names.step(v, dt, { names: st.names, pol: st.pol, relief: st.relief }, still)) more = true;
    scaleBar(v);
    running = more;        /* the time between two frames counts in full while something moves, so names come as fast on a slow computer */
    if (more) wake(); else suit(v);
  }
  /* until the reader chooses a resolution, a graphics processor that is too slow for the present one gets the next lower one; measured at rest, once for each size of the map */
  var chosen = false, measured = 0;
  function suit(v) {
    if (chosen || pen.soft || W * H <= measured * 1.2 || !pen.settled()) return; measured = W * H;
    var now = st.quality, t = pen.time(Object.assign({}, v, v.flat ? {} : { r: v.r * cv.width / W })); if (t > 22 && now !== "low") { measured = 0; quality(now === "high" ? "medium" : "low"); }
  }
  function home() { st.lon = d.lon0; st.lat = d.lat0; st.gz = 1; st.z = W ? fitZoom() : 1; place(); }
  /* the size of the stage in pixels of the page, and in pixels of the screen where the browser tells them */
  function size() {
    var w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return false;
    var box = real && Math.abs(real.w - w) < 1.01 && Math.abs(real.h - h) < 1.01 && Math.abs(real.dw / real.w / (window.devicePixelRatio || 1) - 1) < 0.05 ? real : null; if (box) { w = box.w; h = box.h; }
    var g = st.gz, rel = W ? st.z / fitZoom() : 1; W = w; H = h;
    pen.fit(w, h, box ? box.dw : 0, box ? box.dh : 0);
    var r = Math.min(3, Math.max(1, window.devicePixelRatio || 1), Math.sqrt(16e6 / (w * h))); if (box && box.dw / w <= 3 && box.dw * box.dh <= 16e6) r = Math.max(1, box.dw / w);
    names.size(w, h, r);
    /* the names of areas keep clear of the buttons, the scale bar and the sources */
    var at = stage.getBoundingClientRect(), f = w / (at.width || w); names.cover(Array.prototype.map.call(stage.querySelectorAll(".mp-ctl, .mp-scale, .mp-credit"), function (e) { var b = e.getBoundingClientRect(); return b.width ? [(b.left - at.left) * f - 6, (b.top - at.top) * f - 6, (b.right - at.left) * f + 6, (b.bottom - at.top) * f + 6] : [0, 0, 0, 0]; }));
    /* the globe keeps its zoom and the flat map its zoom against the widest view, so that a change there and back again changes nothing */
    st.gz = clamp(g, 1, most()); st.z = clamp(rel * fitZoom(), fitZoom(), mostFlat()); dirty = true; place(); return true;
  }

  /* ---- the scale bar: a round length at the middle of the view ---- */
  var barText = "";
  function round(n) { var p = Math.pow(10, Math.floor(Math.log(n) / Math.LN10 + 1e-9)), q = n / p; return p * (q >= 5 ? 5 : q >= 3 ? 3 : q >= 2 ? 2 : 1); }
  function scaleBar(v) {
    var a = v.unproject(W / 2 - 20, H / 2), b = v.unproject(W / 2 + 20, H / 2), kmPx = a && b ? KM[st.planet] * D3.geoDistance(a, b) / 40 : 0; if (!(kmPx > 0)) return; var n = round(kmPx * Math.min(110, W * 0.3)), px = n / kmPx, t = n.toLocaleString("en") + " km";
    if (t + px.toFixed(1) === barText || !isFinite(px)) return; barText = t + px.toFixed(1);
    bar.style.width = px.toFixed(1) + "px"; bar.textContent = t;
  }

  /* ---- the information panel ---- */
  var TAG = { s: ["tag-s", "stated"], d: ["tag-d", "derived"], a: ["tag-a", "added"], r: ["tag-r", "sourced"] };
  function showInfo() {
    var h = '<h3 class="mp-info-title">' + d.title + '</h3><dl class="mp-facts">';
    d.info.forEach(function (row) {
      var t = TAG[row[2]] || TAG.a;
      h += "<div><dt>" + row[0] + ' <span class="tag ' + t[0] + '">' + t[1] + "</span></dt><dd>" + row[1] + "</dd></div>";
    });
    info.innerHTML = h + "</dl>";
  }
  /* a group without a button on show goes, and the line before it */
  function tidy() {
    root.querySelectorAll(".mp-tools .mp-group.mp-maponly").forEach(function (g) {
      var none = !Array.prototype.some.call(g.children, function (b) { return !b.hidden; }), line = g.previousElementSibling; g.hidden = none; if (line && line.classList.contains("tool-sep")) line.hidden = none;
    });
  }
  function press(b, on) { if (b) b.setAttribute("aria-pressed", on ? "true" : "false"); }
  var PROJ = { globe: "Projection: orthographic, the planet as seen from far away.",
    map: "Projection: equirectangular (plate carr\u00e9e). One degree has the same length everywhere, so scale is true along the equator and the meridians, and shapes widen toward the poles." };
  function sync() {
    press(btn.globe, !st.data && st.mode === "globe"); press(btn.map, !st.data && st.mode === "map"); press(btn.data, st.data);
    root.classList.toggle("mp-data", st.data); root.classList.toggle("mp-flat", st.mode === "map");
    proj.textContent = PROJ[st.mode] + (pen.blind ? " This browser hides the pixels of pictures, and the globe is drawn from them. It returns when this page is allowed to read canvas data or to use WebGL." : ""); size();
    press(btn.phys, st.style === "phys"); press(btn.elev, st.style === "elev"); press(btn.pol, st.pol); press(btn.names, st.names); press(btn.relief, st.relief);
    if (!d) return;
    btn.elev.hidden = !d.base.elev; btn.elev.textContent = (d.styles && d.styles.elev) || "Elevation";
    btn.pol.hidden = !d.base.pol; btn.pol.textContent = d.polname || "Political"; btn.names.hidden = !d.names.some(function (n) { return n.k !== "relief"; }); btn.relief.textContent = d.relname || "Relief"; btn.relief.hidden = !d.names.some(function (n) { return n.k === "relief"; });
    btn.phys.hidden = btn.elev.hidden; tidy();        /* a planet with one style needs no choice of style */
  }

  /* ---- the loading phase ---- */
  var turn = 0, scripts = {};
  function script(name) {
    if (DATA[name]) return Promise.resolve();
    return scripts[name] || (scripts[name] = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = "../js/notes/maps/" + name + ".js";
      s.onload = function () { if (DATA[name]) ok(); else { delete scripts[name]; no(new Error(name)); } };
      s.onerror = function () { delete scripts[name]; s.remove(); no(new Error(name)); };
      document.head.appendChild(s);
    }));
  }
  function picture(src) { return new Promise(function (ok, no) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = no; im.src = src; }); }
  var CREDIT = { earth: "Natural Earth, NASA, NOAA" };
  function choose(name) {
    var my = ++turn, title = sel.options[sel.selectedIndex].text.split(",")[0];
    d = null; st.planet = name; pen.clear(); names.clear();
    root.classList.remove("mp-failed"); root.classList.add("mp-loading"); root.setAttribute("aria-busy", "true");
    load.hidden = false; loadText.textContent = "Loading " + title + "..."; retry.hidden = true;
    script(name).then(function () {
      if (my !== turn) return null;
      var D = DATA[name], kinds = Object.keys(D.base);
      return Promise.all(kinds.map(function (k) { return picture(D.base[k]); })).then(function (got) {
        if (my !== turn) return;
        var pics = {}; kinds.forEach(function (k, i) { pics[k] = got[i]; });
        d = D; credit.textContent = CREDIT[name] || ""; credit.hidden = !CREDIT[name]; if (!d.base[st.style]) st.style = "phys";
        pen.show(name, D, pics); names.show(D); sync(); home(); if (W && !st.data) names.prepare(view()); showInfo(); draw();
        root.classList.remove("mp-loading"); root.removeAttribute("aria-busy"); load.hidden = true;
      });
    }).catch(function (e) {
      if (my !== turn) return;
      if (window.console) console.warn("maps: " + (e && e.message || name));
      root.classList.remove("mp-loading"); root.classList.add("mp-failed"); root.removeAttribute("aria-busy");
      loadText.textContent = title + " did not load."; retry.hidden = false;
    });
  }
  retry.addEventListener("click", function () { choose(sel.value); });

  /* ---- the wheel ----
     onMap: the pointer has moved on the map, or pressed it, since the page last
     scrolled under it. A run of wheel events less than a quarter of a second
     apart is one gesture and keeps its first answer, so a page in motion never
     turns into a zoom, and a zoom that reaches the widest view never lets the
     page jump. */
  var onMap = false, seenAt = null, gesture = null, wheelAt = -1e9;
  function mine(e) {
    if (!d) return false;
    if (e.type !== "wheel") return !e.ctrlKey && !e.button;
    var now = performance.now(), gap = now - wheelAt, pinch = e.ctrlKey || e.metaKey; wheelAt = now;
    if (gap > 250 || !gesture || pinch) {
      var least = st.mode === "globe" ? st.gz <= 1.0001 : st.z <= fitZoom() * 1.0001;
      gesture = isFull() || pinch || (onMap && !(e.deltaY > 0 && least) && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) ? "map" : "page";
    }
    if (gesture === "page") return false;
    e.preventDefault(); return e.deltaY !== 0;
  }
  cv.addEventListener("pointerdown", function () { onMap = true; });
  cv.addEventListener("pointerleave", function () { onMap = false; seenAt = null; });
  cv.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse") return;
    if (!seenAt) { seenAt = [e.clientX, e.clientY]; return; }
    if (Math.hypot(e.clientX - seenAt[0], e.clientY - seenAt[1]) > 3) { seenAt = [e.clientX, e.clientY]; if (performance.now() - wheelAt > 160 || gesture !== "page") onMap = true; }
  });
  window.addEventListener("scroll", function () { if (!isFull() && gesture !== "map") { onMap = false; seenAt = null; } }, { passive: true });
  pad.call(zoomer);
  cv.addEventListener("keydown", function (e) {
    if (!d || e.ctrlKey || e.metaKey || e.altKey) return;
    var go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], k;
    if (go) { k = D3.zoomTransform(cv).k; zoomer.translateBy(pad, -80 * go[0] / k, 80 * go[1] / k); }
    else if (e.key === "+" || e.key === "=") zoomBy(1.6); else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.6); else if (e.key === "0" || e.key === "Home") home(); else return;
    e.preventDefault();
  });
  btn.data.addEventListener("click", function () { st.data = true; sync(); });
  /* a change between globe and flat map keeps the middle and the scale */
  function turnTo(mode) {
    var from = st.mode, s = from === "globe" ? radius() * RAD : W * st.z / 360; st.data = false; st.mode = mode; sync();
    if (from !== mode && W) { if (mode === "globe") st.gz = clamp(s / RAD / radius(1), 1, most()); else st.z = clamp(s * 360 / W, fitZoom(), mostFlat()); }
    place();
  }
  btn.globe.addEventListener("click", function () { turnTo("globe"); });
  btn.map.addEventListener("click", function () { turnTo("map"); });
  btn.phys.addEventListener("click", function () { st.style = "phys"; sync(); draw(); });
  btn.elev.addEventListener("click", function () { st.style = "elev"; sync(); draw(); });
  btn.pol.addEventListener("click", function () { st.pol = !st.pol; sync(); draw(); });
  btn.relief.addEventListener("click", function () { st.relief = !st.relief; sync(); draw(); });
  btn.names.addEventListener("click", function () { st.names = !st.names; sync(); draw(); });
  root.querySelectorAll("[data-zoom]").forEach(function (b) {
    b.addEventListener("click", function () {
      var v = b.getAttribute("data-zoom"); if (!d) return;
      if (v === "reset") home(); else zoomBy(v === "in" ? 1.6 : 1 / 1.6);
    });
  });
  sel.addEventListener("change", function () { choose(sel.value); });

  /* ---- full-page mode: the map program covers the page, and the rest of the page waits under it ---- */
  var under = null;
  function isFull() { return !!under; }
  function setFull(on) {
    if (on === isFull()) return;
    if (on) {
      under = { x: window.scrollX, y: window.scrollY, still: [] };
      for (var el = root; el && el !== document.body; el = el.parentElement) Array.prototype.forEach.call(el.parentElement.children, function (s) { if (s !== el && !s.inert && s.tagName !== "SCRIPT") { s.inert = true; under.still.push(s); } });
    }
    root.classList.toggle("mp-full", on); document.documentElement.classList.toggle("mp-locked", on);
    full.setAttribute("aria-pressed", on ? "true" : "false"); full.setAttribute("aria-label", on ? "Leave full page" : "Full page"); full.title = on ? "Leave full page (Esc)" : "Full page";
    if (!on) { var back = under; under = null; back.still.forEach(function (s) { s.inert = false; }); window.scrollTo({ left: back.x, top: back.y, behavior: "instant" }); }
    onMap = on; gesture = null; seenAt = null; resized();
  }
  full.addEventListener("click", function () { setFull(!isFull()); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && isFull() && !e.defaultPrevented) { e.preventDefault(); setFull(false); full.focus({ preventScroll: true }); } });

  /* ---- the resolution, under the gear on the map ---- */
  var res = B(".mp-res"), steps = Array.prototype.slice.call(document.querySelectorAll("[data-map-quality]"));
  function quality(name) {
    if (!steps.some(function (b) { return b.getAttribute("data-map-quality") === name; })) name = "high";
    steps.forEach(function (b) { press(b, b.getAttribute("data-map-quality") === name); });
    st.quality = name; pen.quality(name); size(); draw();
  }
  steps.forEach(function (b) { b.addEventListener("click", function () { var n = b.getAttribute("data-map-quality"); chosen = true; quality(n); if (K.save) K.save("mapResolution", n); res.open = false; res.firstElementChild.focus({ preventScroll: true }); }); });
  document.addEventListener("pointerdown", function (e) { if (res.open && !res.contains(e.target)) res.open = false; }, true);
  res.addEventListener("keydown", function (e) { if (e.key === "Escape" && res.open) { e.preventDefault(); res.open = false; res.firstElementChild.focus({ preventScroll: true }); } });

  /* a browser that restores the page may bring back another choice in the list than the planet on screen */
  window.addEventListener("pageshow", function () { if (sel.value !== st.planet) choose(sel.value); });
  /* the notice about WebGL can be hidden, and brought back in Settings */
  var glSet = document.querySelector(".mp-gl-set");
  function notice(on) { root.querySelectorAll("[data-gl]").forEach(function (e) { e.hidden = !on || e.getAttribute("data-gl") !== pen.why; }); glSet.hidden = !pen.why; press(glSet, on); glSet.textContent = "WebGL notice: " + (on ? "on" : "off"); if (K.save && on !== noticed) K.save("webglNotice", on ? "1" : "0"); noticed = on; }
  var noticed = !(K.load && K.load("webglNotice") === "0"); notice(noticed);
  glSet.addEventListener("click", function () { notice(!noticed); });
  root.querySelectorAll(".mp-gl-x").forEach(function (b) { b.addEventListener("click", function () { notice(false); cv.focus({ preventScroll: true }); }); });
  if (pen.blind) { st.mode = "map"; btn.globe.disabled = true; }
  root.classList.add("mp-live");
  chosen = !!(K.load && K.load("mapResolution")); quality((K.load && K.load("mapResolution")) || "high"); sync();
  /* ---- the screen ----
     A new size is drawn in the same frame in which the page is laid out, so the
     map never shows empty. A window that moves to a screen with other pixels, or
     a page that is zoomed, changes the ratio of the two kinds of pixels, which
     is watched for as well. */
  function resized() { if (size() && d && !st.data) { keep(); frame(performance.now()); } }
  function watch(box) {
    new ResizeObserver(function (got) {
      var e = got[got.length - 1], c = e.contentRect, p = e.devicePixelContentBoxSize && e.devicePixelContentBoxSize[0];
      real = p && c.width ? { w: c.width, h: c.height, dw: p.inlineSize, dh: p.blockSize } : null; resized();
    }).observe(stage, { box: box });
  }
  if (window.ResizeObserver) { try { watch("device-pixel-content-box"); } catch (x) { watch("content-box"); } }
  window.addEventListener("resize", resized);
  var pixel = null;
  function newScreen() {
    if (pixel) pixel.removeEventListener("change", otherScreen);
    pixel = window.matchMedia ? window.matchMedia("(resolution: " + (window.devicePixelRatio || 1) + "dppx)") : null;
    if (pixel && pixel.addEventListener) pixel.addEventListener("change", otherScreen); else pixel = null;
  }
  function otherScreen() { real = null; newScreen(); resized(); }
  newScreen();
  document.addEventListener("visibilitychange", function () { if (!document.hidden) draw(); });
  choose(sel.value);
})();
