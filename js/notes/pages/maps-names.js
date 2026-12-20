/* Halin, maps page: borders and names, drawn over the planet.
   The names work as on a web map. Everything about a name is settled before
   it is drawn: the place on the ground it is fixed to, how it is broken into
   lines, the side of the dot it stands on, and the zoom level from which it
   shows. Levels are steps of the scale, two for each doubling. Moving the map
   changes none of this, so a name moves with the ground as if painted on it,
   and a name that shows at one level shows at every closer one, in the same
   place.
   The globe and the flat map are settled apart. On the globe the middle of an
   area is the middle on the sphere, distances are measured along the sphere,
   and a name counts as in view while its place faces the reader. On the flat
   map the same things are measured on the sheet.
   Names are settled in order of importance: sites, states, seas, capitals,
   nations, landscapes, towns, relief. Relief has a switch of its own and comes
   last, so it never moves another name. Each takes the first level at which it fits
   beside all the more important ones. Since names keep their size while the
   ground grows, names that are clear of each other at one level stay clear at
   every closer one.
   An area, such as an ocean or a state, has one name near its middle, away
   from coasts and towns. Its own place always comes first. While that place is
   behind the globe or off the screen, and the area still fills a good part of
   the view, the name is set in the middle of the part in view once the map is
   at rest.
   The projections and the clipping of borders at the horizon and at the edge
   of the map are those of d3-geo, as are
   the distances, the centers of mass and the grid. */
(function () {
  "use strict";
  var AW = 720, AH = 360;
  /* rank orders the names; from is the scale, in pixels for one degree, from which a point shows */
  var KIND = {
    site:         { rank: 0, from: 0,   font: "600 {}px", size: 11.5, caps: false, space: 0,    fill: "#ffd9b8", halo: "rgba(20,24,28,0.9)",  dot: "probe" },
    state:        { rank: 1, font: "600 {}px", size: 13,   caps: true,  space: 0.14, fill: "#f8f2e8", halo: "rgba(20,24,28,0.6)" },
    "state-small":{ rank: 2, font: "600 {}px", size: 11,   caps: true,  space: 0.12, fill: "#f8f2e8", halo: "rgba(20,24,28,0.6)" },
    sea:          { rank: 3, font: "italic 400 {}px", size: 12.5, caps: false, space: 0.08, fill: "#b4d4f5", halo: "rgba(10,20,34,0.65)" },
    nation:       { rank: 4.5, from: 0, font: "600 {}px", size: 10.5, caps: true,  space: 0.1,  fill: "#ffe7a6", halo: "rgba(24,18,4,0.85)" },
    capital:      { rank: 4, from: 0,   font: "600 {}px", size: 12,   caps: false, space: 0,    fill: "#ffffff", halo: "rgba(20,24,28,0.85)", dot: "capital" },
    range:        { rank: 5, from: 4.5, font: "italic 500 {}px", size: 11.5, caps: false, space: 0.06, fill: "#e6d6bc", halo: "rgba(30,24,18,0.65)" },
    town:         { rank: 6, from: 7,   font: "400 {}px", size: 11.5, caps: false, space: 0,    fill: "#f2f2f2", halo: "rgba(20,24,28,0.85)", dot: "town" },
    relief:       { rank: 7, from: 0,   font: "italic 500 {}px", size: 11.5, caps: false, space: 0.06, fill: "#e6d6bc", halo: "rgba(30,24,18,0.9)" }
  };
  window.HalinMapNames = function (nv, lv, wake) {
    var geo = window.HalinD3, nx = nv.getContext("2d"), lx = lv.getContext("2d"), clock = 0, D = null, list = [], cover = [], area = null, kindOf = [], lines = [], marks = [], plan = "", R = 1;

    function decode(a) {
      var out = new Uint8Array(AW * AH), i = 0;
      a.split(" ").forEach(function (x) { var p = x.split(","), n = parseInt(p[1], 36); out.fill(parseInt(p[0], 36), i, i += n); });
      return out;
    }
    /* borders: runs of steps of a hundredth of a degree, kept as lines of d3-geo, with the middle and the reach of each on the sphere */
    function unpack(l) {
      /* a long step is cut into steps of one degree, so it bends with the globe */
      var g = [], x = l[0], y = l[1], n, t, k, i, r = 1, sx = 0, sy = 0, sz = 0, box = [1e9, 1e9, -1e9, -1e9];
      g.push([x / 100, y / 100]);
      for (n = 2; n < l.length; n += 2) { k = Math.ceil(Math.max(Math.abs(l[n]), Math.abs(l[n + 1])) / 100) || 1; for (t = 1; t <= k; t++) g.push([(x + l[n] * t / k) / 100, (y + l[n + 1] * t / k) / 100]); x += l[n]; y += l[n + 1]; }
      var p = g.map(function (q) {
        var a = q[0] * Math.PI / 180, b = q[1] * Math.PI / 180, v = [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; sx += v[0]; sy += v[1]; sz += v[2];
        box = [Math.min(box[0], q[0]), Math.min(box[1], q[1]), Math.max(box[2], q[0]), Math.max(box[3], q[1])]; return v;
      });
      var m = Math.hypot(sx, sy, sz) || 1, c = [sx / m, sy / m, sz / m];
      for (i = 0; i < p.length; i++) r = Math.min(r, p[i][0] * c[0] + p[i][1] * c[1] + p[i][2] * c[2]);
      return { line: { type: "LineString", coordinates: g }, box: box, c: c, reach: Math.acos(Math.max(-1, Math.min(1, r))) };
    }

    /* ---- the picture of a name ---- */
    function font(k, z) { return k.font.replace("{}", (k.size * z).toFixed(2)) + " system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"; }
    function sized(t, k, z) { nx.font = font(k, z); if ("letterSpacing" in nx) nx.letterSpacing = (k.space * k.size * z).toFixed(2) + "px"; return nx.measureText(t).width - ("letterSpacing" in nx ? k.space * k.size * z : 0); }
    /* the ways to write a name: in one line or in more, broken after a space or a hyphen, as evenly as it can be; an area also has them in two smaller sizes, for narrow ground */
    function shapes(text, k, many) {
      var w = text.match(/[^\s-]+-?|-/g), glue = [], out = [], best, at = 0;
      w.forEach(function (x) { at = text.indexOf(x, at) + x.length; glue.push(text[at] === " " ? " " : ""); });
      function row(i, j) { var t = ""; for (; i < j; i++) t += w[i] + (i < j - 1 ? glue[i] : ""); return t; }
      (many ? [1, 0.86, 0.74] : [1]).forEach(function (z) {
        function wide(a) { return Math.max.apply(null, a.map(function (t) { return sized(t, k, z); })); }
        function cut(i, left, done) {
          if (left === 1) { var a = done.concat(row(i, w.length)); if (!best || wide(a) < wide(best)) best = a; return; }
          for (var j = i + 1; j <= w.length - left + 1; j++) cut(j, left - 1, done.concat(row(i, j)));
        }
        for (var n = 1; n <= (many ? Math.min(6, w.length) : 1); n++) { best = null; cut(0, n, []); out.push({ rows: best, w: wide(best), h: k.size * z * (0.95 + 1.18 * (n - 1)), z: z, pic: null }); }
      });
      return out;
    }
    function picture(s, k) {
      if (s.pic && s.ratio === R) return s.pic;
      var m = 4, c = document.createElement("canvas"), size = k.size * s.z, lead = size * 1.18; s.ratio = R; s.m = m;
      c.width = Math.ceil((s.w + 2 * m) * R); c.height = Math.ceil((s.h + 2 * m) * R);
      var x = c.getContext("2d"); x.scale(R, R); x.font = font(k, s.z); if ("letterSpacing" in x) x.letterSpacing = (k.space * size).toFixed(2) + "px";
      x.lineJoin = "round"; x.lineWidth = 3; x.textBaseline = "alphabetic";
      ["strokeText", "fillText"].forEach(function (f) {
        x.strokeStyle = k.halo; x.fillStyle = k.fill;
        s.rows.forEach(function (t, i) { x[f](t, m + (s.w - sized(t, k, s.z)) / 2, m + size * 0.8 + lead * i); });
      });
      return (s.pic = c);
    }

    /* ---- where the names stand ---- */
    var G = 6, seen = { w: 0, h: 0 }, ids = null, comp = null, weight = null;
    function idAt(p) { var x = Math.floor((p[0] + 180) * 2) % AW; return area[Math.max(0, Math.min(AH - 1, Math.floor((90 - p[1]) * 2))) * AW + (x < 0 ? x + AW : x)]; }
    function survey(view) {
      var w = Math.ceil(view.W / G), h = Math.ceil(view.H / G), n = w * h, i, x, y, p;
      if (seen.w !== w || seen.h !== h) { seen = { w: w, h: h }; ids = new Uint8Array(n); comp = new Int32Array(n); weight = new Float32Array(n); }
      for (y = i = 0; y < h; y++) for (x = 0; x < w; x++, i++) {
        p = view.unproject((x + 0.5) * G, (y + 0.5) * G); ids[i] = 0; weight[i] = 0;
        if (!p || p[2] < 0.16) continue;
        ids[i] = idAt(p); weight[i] = p[2];
      }
      /* the connected parts of each area in view */
      comp.fill(-1); var parts = [], stack = [];
      for (i = 0; i < n; i++) {
        if (comp[i] >= 0 || !ids[i]) continue;
        var part = { id: ids[i], n: 0, s: 0, x: 0, y: 0, at: i, cells: [] }, no = parts.length; parts.push(part); comp[i] = no; stack.push(i);
        while (stack.length) {
          var j = stack.pop(), cx = j % w, cy = (j - cx) / w, g = weight[j]; part.n++; part.s += g; part.x += g * (cx + 0.5) * G; part.y += g * (cy + 0.5) * G; part.cells.push(j);
          if (cx > 0 && comp[j - 1] < 0 && ids[j - 1] === part.id) { comp[j - 1] = no; stack.push(j - 1); }
          if (cx < w - 1 && comp[j + 1] < 0 && ids[j + 1] === part.id) { comp[j + 1] = no; stack.push(j + 1); }
          if (cy > 0 && comp[j - w] < 0 && ids[j - w] === part.id) { comp[j - w] = no; stack.push(j - w); }
          if (cy < h - 1 && comp[j + w] < 0 && ids[j + w] === part.id) { comp[j + w] = no; stack.push(j + w); }
        }
        part.x /= part.s; part.y /= part.s;
      }
      return parts;
    }
    function cellAt(x, y) { var a = Math.floor(x / G), b = Math.floor(y / G); return a < 0 || b < 0 || a >= seen.w || b >= seen.h ? -1 : b * seen.w + a; }
    /* sums over rectangles of squares: how many belong to the area, and how many to another country; for a sea, how many are anything but water */
    function sums(id, sea) {
      var w = seen.w + 1, h = seen.h + 1, own = new Int32Array(w * h), other = new Int32Array(w * h);
      for (var y = 1; y < h; y++) for (var x = 1, a = 0, b = 0; x < w; x++) {
        var v = ids[(y - 1) * seen.w + x - 1]; if (v === id) a++; else if (!v ? sea || weight[(y - 1) * seen.w + x - 1] === 0 : kindOf[v] !== "sea") b++;
        own[y * w + x] = own[(y - 1) * w + x] + a; other[y * w + x] = other[(y - 1) * w + x] + b;
      }
      return function (x0, y0, x1, y1) {
        var a = Math.floor(x0 / G), b = Math.floor(y0 / G), c = Math.ceil(x1 / G), d = Math.ceil(y1 / G); if (a < 0 || b < 0 || c > seen.w || d > seen.h) return null;
        var f = function (s) { return s[d * w + c] - s[b * w + c] - s[d * w + a] + s[b * w + a]; }; return [f(own), f(other), (c - a) * (d - b)];
      };
    }
    function boxOf(x, y, s, pad) { return [x - s.w / 2 - pad, y - s.h / 2 - pad, x + s.w / 2 + pad, y + s.h / 2 + pad]; }
    function hits(a, b) { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; }
    function clash(b, taken) { for (var i = 0; i < taken.length; i++) if (hits(b, taken[i])) return true; return false; }
    var SPOTS = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 1], [-1, -1], [-1, 1]];
    function beside(s, i) { var a = SPOTS[i], g = a[0] && a[1] ? 4 : 6; return [a[0] * (g + s.w / 2), a[1] * (a[0] ? 2 + s.h / 2 : 5 + s.h / 2)]; }

    /* ---- what is settled before drawing, once for the flat map and once for the globe ---- */
    var RAD = Math.PI / 180, plans = {}, LAST = 16;
    function scaleOf(level) { return Math.pow(2, level / 2); }
    /* the plan of a view, settled once for each quarter step of its widest scale */
    function planOf(view) {
      var b = Math.pow(2, Math.floor(4 * Math.log(view.least) / Math.LN2 + 1e-6) / 4), key = (view.flat ? "flat" : "globe") + b.toFixed(3);
      return [key, plans[key] || (plans[key] = settle(view.flat, levelOf(b), b))];
    }
    function levelOf(scale) { return Math.floor(2 * Math.log(scale) / Math.LN2 + 1e-6); }
    function turned(x) { return x - 360 * Math.round(x / 360); }
    /* the ground around a place, seen from right above it: the projection of the map with that place in the middle */
    function above(flat, at, s) {
      return flat ? geo.geoEquirectangular().precision(0).rotate([-at[0], 0]).scale(s / RAD).translate([0, at[1] * s]) : geo.geoOrthographic().precision(0).rotate([-at[0], -at[1]]).scale(s / RAD).translate([0, 0]).clipAngle(90);
    }
    /* from that place to another in pixels, or nothing when it is behind the globe */
    function away(flat, p, a, b) { return !flat && geo.geoDistance(a, b) > 1.47 ? null : p(b); }
    /* the ground x pixels right of and y pixels below that place */
    function under(flat, p, x, y) {
      if (!flat && Math.hypot(x, y) > 0.99 * p.scale()) return null;
      var q = p.invert([x, y]); return Math.abs(q[1]) > 90 ? null : q;
    }
    function spread(f, flat, y0, y1) {      /* each square takes the distance to the nearest one that starts at less */
      var x, y, i, l, v, h, e;
      for (var r = 0; r < 2; r++) {
        for (y = y0; y <= y1; y++) { h = 0.42 * (flat ? 1 : Math.max(0.02, Math.cos((90 - (y + 0.5) / 2) * RAD))); e = Math.sqrt(1 + h * h); for (x = 0; x < AW; x++) { i = y * AW + x; l = x ? i - 1 : i + AW - 1; v = Math.min(f[i], f[l] + h); if (y > y0) v = Math.min(v, f[i - AW] + 1, f[l - AW] + e); f[i] = v; } }
        for (y = y1; y >= y0; y--) { h = 0.42 * (flat ? 1 : Math.max(0.02, Math.cos((90 - (y + 0.5) / 2) * RAD))); e = Math.sqrt(1 + h * h); for (x = AW - 1; x >= 0; x--) { i = y * AW + x; l = x < AW - 1 ? i + 1 : i - AW + 1; v = Math.min(f[i], f[l] + h); if (y < y1) v = Math.min(v, f[i + AW] + 1, f[l + AW] + e); f[i] = v; } }
      }
      return f;
    }
    /* the middle of an area: the place nearest to its center of mass, taken on the sphere for the globe and on the sheet for the flat map, that has a good part of the greatest distance from the edge the area offers; the other places follow from near to far */
    function middle(flat, n, t) {
      if (n.home && (!flat || Math.abs(n.home[1]) < 85)) return [n.home];
      var id = n.a, N = AW * AH, d = new Float32Array(N), x, y, i, v, y0 = AH, y1 = -1;
      for (i = 0; i < N; i++) if (area[i] === id) { y = Math.floor(i / AW); if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (y1 < 0) return [];
      y0 = Math.max(0, y0 - 1); y1 = Math.min(AH - 1, y1 + 1);
      /* for a sea, the next sea is a softer edge than the coast */
      for (i = y0 * AW; i < (y1 + 1) * AW; i++) { v = area[i]; d[i] = v === id ? 1e6 : n.coast && kindOf[v] === "sea" ? 9 : 0; }
      if (flat || y0) for (x = 0; x < AW; x++) d[y0 * AW + x] = Math.min(d[y0 * AW + x], y0 ? 1e6 : 1);
      if (flat || y1 < AH - 1) for (x = 0; x < AW; x++) d[y1 * AW + x] = Math.min(d[y1 * AW + x], y1 < AH - 1 ? 1e6 : 1);
      spread(d, flat, y0, y1);
      /* the center of mass: on the sphere that of points spread evenly over the area, on the sheet with the mean latitude of the squares */
      var even = [], all = [], most = 0, rest, mid;
      for (y = y0; y <= y1; y++) { var skip = flat ? 1 : 1 / Math.max(0.01, Math.cos((90 - (y + 0.5) / 2) * RAD)); for (var f = 0; f < AW; f += skip) if (area[y * AW + (f | 0)] === id) even.push([((f | 0) + 0.5) / 2 - 180, 90 - (y + 0.5) / 2]); }
      mid = geo.geoCentroid({ type: "MultiPoint", coordinates: even }); if (!isFinite(mid[0])) mid = [D.lon0, 0];
      if (flat && Math.abs(mid[1]) > 80) mid[0] = D.lon0;        /* an area around a pole is a band on the sheet */
      if (flat) mid[1] = even.reduce(function (a, q) { return a + q[1]; }, 0) / even.length;
      for (y = y0; y <= y1; y++) for (x = 0; x < AW; x++) {
        i = y * AW + x; if (area[i] !== id) continue;
        var q = Math.min(d[i], 1.7 * t[i] + 1), lo = (x + 0.5) / 2 - 180, la = 90 - (y + 0.5) / 2; if (q > most) most = q;
        all.push([lo, la, q, flat ? Math.hypot(turned(lo - mid[0]), la - mid[1]) : geo.geoDistance([lo, la], mid) / RAD, x, y]);
      }
      var best = null; all.forEach(function (c) { if (c[2] >= 0.6 * most && (!best || c[3] < best[3])) best = c; });
      rest = all.filter(function (c) { return c[4] % 5 === 0 && c[5] % 5 === 0 && c[2] >= 0.3 * most && c[3] < best[3] + 14; }).sort(function (p, q) { return p[3] - q[3]; }).slice(0, 160);
      return [best].concat(rest);
    }
    /* whether a name at a place lies on ground it may lie on: nearly all of it on its own area, or, for a sea, all of it on water and clear of the coast */
    function l0rows(l) { return Math.min(3, l.s[l.s.length - 1].rows.length); }
    function lies(flat, l, pr, s, tight) {
      var n = l.n;
      var gx = n.coast ? 12 : 1, gy = n.coast ? 8 : 0, own = 0, other = 0, all = 0, w = s.w / 2 * (n.coast ? 1 : tight ? 1.03 : flat ? 1.12 : s.rows.length < l0rows(l) ? 1.4 : 1) + gx, h = s.h / 2 + gy, nx = Math.ceil(w / 4), ny = Math.max(2, Math.ceil(h / 4));
      if ([[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]].filter(function (q) { var p = under(flat, pr, q[0] * w, q[1] * h); return !p || idAt(p) !== n.a; }).length > (n.coast ? 3 : 1)) return false;
      for (var j = -ny; j <= ny; j++) for (var i = -nx; i <= nx; i++) {
        var p = under(flat, pr, i / nx * w, j / ny * h), v = p ? idAt(p) : -1; all++;
        if (v === n.a) own++; else if (n.coast ? kindOf[v] !== "sea" : v < 0 || (v && kindOf[v] !== "sea")) other++;
      }
      return n.coast ? other === 0 && own > 0.5 * all : own > 0.86 * all && other < 0.05 * all;
    }
    function settle(flat, first, base) {         /* first: the level of the widest view; base: its scale */
      function at0(k) { return Math.max(base, scaleOf(k)); }
      var done = [], out = new Map(), towns = new Float32Array(AW * AH).fill(1e6);
      list.forEach(function (l) { if (!l.n.a && l.k.dot) towns[Math.max(0, Math.min(AH - 1, Math.floor((90 - l.n.lat) * 2))) * AW + ((Math.floor((l.n.lon + 180) * 2) % AW) + AW) % AW] = 0; });
      spread(towns, flat, 0, AH - 1);
      /* clear at its own first level or at that of the other, whichever is closer in, and therefore at every later one */
      function clear(at, boxes, level) {
        return done.every(function (o) {
          var v = away(flat, above(flat, at, at0(Math.max(level, o.from))), at, o.at); if (!v) return true;
          return boxes.every(function (b) { return o.boxes.every(function (c) { return !hits(b, [c[0] + v[0], c[1] + v[1], c[2] + v[0], c[3] + v[1]]); }); });
        });
      }
      list.forEach(function (l) {
        var n = l.n, at, k, i, o, b, spots, places; if (n.ring) return;
        if (n.a) {
          places = l.places = middle(flat, n, towns); if (!places.length) return;
          /* the middle itself in the widest view, or the place nearest to it where the widest view has room, or the middle from a closer level on */
          var line = function (at, k, z) {
            b = [boxOf(0, 0, l.s[z], 3)]; if (!lies(flat, l, above(flat, at, at0(k)), l.s[z], true) || !clear(at, b, k)) return false;
            o = { at: [at[0], at[1]], from: k, shape: z, dx: 0, dy: 0, boxes: b }; done.push(o); out.set(l, o); return true;
          };
          var fits = function (at, k) {
            var pr = above(flat, at, at0(k));
            for (i = 0; i < l.s.length && l.s[i].z === 1; i++) {
              b = [boxOf(0, 0, l.s[i], 3)]; if (!lies(flat, l, pr, l.s[i]) || !clear(at, b, k)) continue;
              o = { at: [at[0], at[1]], from: k, shape: i, dx: 0, dy: 0, boxes: b }; done.push(o); out.set(l, o); return true;
            }
            return false;
          };
          /* around a pole the flat map stretches the ground from side to side, so a name in one line, if need be a little smaller, is tried before one in several */
          if (flat && Math.abs(places[0][1]) > 60) for (var rows = 1; rows < 3; rows++) for (var z = 0; z < l.s.length; z++) if (l.s[z].rows.length === rows && l.s[z].z > 0.8) for (k = 0; k < places.length; k++) if (line(places[k], first, z)) return;
          if (fits(places[0], first)) return;
          for (k = 1; k < places.length; k++) if (fits(places[k], first)) return;
          for (k = first + 1; k <= LAST; k++) if (fits(places[0], k)) return;
          return;
        }
        /* the name of a nation stays on the middle of its country, and shows from the first scale at which it has room there */
        at = [n.lon, n.lat]; spots = l.k.dot ? SPOTS.map(function (x, i) { return beside(l.s[0], i); }) : n.k === "relief" ? [[0, 0], [0, 15], [0, -15]] : [[0, 0]];
        for (k = Math.max(first, Math.ceil(2 * Math.log(Math.max(1, l.k.from)) / Math.LN2)); k <= LAST; k++) for (i = 0; i < spots.length; i++) {
          b = [boxOf(spots[i][0], spots[i][1], l.s[0], 2)]; if (l.k.dot) b.push([-4, -4, 4, 4]); if (!clear(at, b, k)) continue;
          o = { at: at, from: k, shape: 0, dx: spots[i][0], dy: spots[i][1], boxes: b }; done.push(o); out.set(l, o); return;
        }
      });
      /* a name that had to be broken into lines is written in one from the first closer level on at which that has room beside all the others */
      if (flat) list.forEach(function (l) {
        var o = out.get(l), k, b; if (!o || !l.n.a || l.s[o.shape].rows.length === 1 || l.s[0].rows.length !== 1) return; b = [boxOf(0, 0, l.s[0], 3)];
        var polar = Math.abs(o.at[1]) > 60, spots = [o.at].concat(polar ? (l.places || []).slice(0, 80) : []);
        for (k = o.from + (polar ? 0 : 1); k <= o.from + 8 && k <= LAST; k++) for (var n = 0; n < spots.length; n++) {
          var at = spots[n]; if (!lies(flat, l, above(flat, at, at0(k)), l.s[0], polar)) continue;
          if (!done.every(function (p) {
            if (p === o) return true;
            return [p, p.wide].every(function (w) {
              if (!w) return true; var v = away(flat, above(flat, at, at0(Math.max(k, w.from))), at, w.at);
              return !v || b.every(function (c) { return w.boxes.every(function (d) { return !hits(c, [d[0] + v[0], d[1] + v[1], d[2] + v[0], d[3] + v[1]]); }); });
            });
          })) continue;
          o.wide = { at: [at[0], at[1]], from: k, shape: 0, dx: 0, dy: 0, boxes: b }; return;
        }
      });
      return out;
    }

    /* ---- the name of an area whose own place is out of view ---- */
    function guest(view, l, parts, taken) {
      var part = null, gap = 0; parts.forEach(function (p) { if (p.id === l.n.a && (!part || p.s > part.s)) part = p; });
      if (!part || part.n * G * G < 1500) return null;
      var sum = sums(l.n.a, l.n.coast), cx = part.x, cy = part.y, W = view.W, H = view.H;
      function fits(x, y, s, own, foreign) {
        var b = boxOf(x, y, s, 2); if (b[0] < 4 || b[1] < 4 || b[2] > W - 4 || b[3] > H - 4 || clash(b, taken) || clash(b, cover)) return false;
        var r = sum(Math.max(0, b[0] - gap), Math.max(0, b[1] - gap * 0.7), Math.min(seen.w * G, b[2] + gap), Math.min(seen.h * G, b[3] + gap * 0.7));
        return !!r && r[0] >= own * r[2] && r[1] <= foreign * r[2];
      }
      function find(own, foreign, z) {
        for (var i = 0; i < l.s.length; i++) {
          var s = l.s[i], best = null; if (s.z !== z || part.n * G * G < 0.8 * s.w * s.h) continue;
          if (cellAt(cx, cy) >= 0 && ids[cellAt(cx, cy)] === l.n.a && fits(cx, cy, s, own, foreign)) return { x: cx, y: cy, shape: i };
          for (var j = 0; j < part.cells.length; j++) {
            var c = part.cells[j], x = (c % seen.w + 0.5) * G, y = (Math.floor(c / seen.w) + 0.5) * G, cost = Math.hypot(x - cx, y - cy);
            if ((!best || cost < best.cost) && fits(x, y, s, own, foreign)) best = { x: x, y: y, shape: i, cost: cost };
          }
          if (best) return best;
        }
        return null;
      }
      var g = null;
      if (l.n.coast) [26, 16, 9].some(function (v) { gap = v; return (g = find(1, 0, 1) || find(0.35, 0, 1) || find(1, 0, 0.86) || find(0.35, 0, 0.86)); });
      else g = find(1, 0, 1) || find(1, 0, 0.86) || find(0.8, 0.06, 1) || find(0.7, 0.08, 0.86) || find(0.6, 0.12, 0.74);
      if (!g) return null;
      var p = view.unproject(g.x, g.y); return p && { at: [p[0], p[1]], shape: g.shape, dx: 0, dy: 0, room: part.n * G * G };
    }

    /* ---- borders and the grid of the flat map ---- */
    function drawLines(view, border) {
      lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, lv.width, lv.height); lx.setTransform(R, 0, 0, R, 0, 0);
      var W = view.W, H = view.H;
      if (view.flat) {
        lx.beginPath(); lx.lineWidth = 1; lx.strokeStyle = "rgba(255,255,255,0.13)";
        geo.geoPath(view.proj, lx)(geo.geoGraticule().step([30, 30]).extent([[-180, -90], [180, 90]])());
        lx.stroke();
      }
      if (!border || !lines.length) return;
      var fine = view.scale > 9 ? 1 : 0, path = geo.geoPath(view.proj, lx);
      var a = view.lon * RAD, b = view.lat * RAD, to = [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)], far = Math.hypot(W, H) / 2, span = view.flat || far >= view.r ? Math.PI / 2 : Math.asin(far / view.r), hh = H / 2 / view.scale;
      function seen(o) {
        if (view.flat) return o.box[3] >= view.lat - hh && o.box[1] <= view.lat + hh;
        return Math.acos(Math.max(-1, Math.min(1, o.c[0] * to[0] + o.c[1] * to[1] + o.c[2] * to[2]))) <= span + o.reach + 0.02;
      }
      function stroke(set, width, color) { lx.beginPath(); set.forEach(function (o) { if (seen(o)) path(o.line); }); lx.lineWidth = width; lx.strokeStyle = color; lx.stroke(); }
      lx.lineJoin = lx.lineCap = "round";
      stroke(lines[fine] || lines[0], Math.min(1.5, 0.75 + view.scale * 0.02), "rgba(248,242,230,0.9)");
      /* the countries that are marked get an outline of their own, dark under bright */
      if (marks.length) { var t = Math.min(2.2, 1.1 + view.scale * 0.03); stroke(marks[fine] || marks[0], t + 1.6, "rgba(26,18,2,0.55)"); stroke(marks[fine] || marks[0], t, "#ffd25e"); }
    }

    /* a name that belongs to a band around the whole planet, as the clouds of a gas giant have: it stands in the middle of the view from side to side, on the middle of the part of its band that is in view, as long as the band is wide enough for it */
    function around(view, l) {
      var n = l.n, reach = view.flat ? view.H / 2 / view.scale : Math.min(78, Math.asin(Math.min(1, view.H / 2 / view.r)) / RAD), hi = Math.min(n.top, view.lat + reach), lo = Math.max(n.low, view.lat - reach); if (hi <= lo) return null;
      var a = view.project(view.lon, hi), b = view.project(view.lon, lo); if (!a || !b || b[1] - a[1] < l.s[0].h * 0.95) return null;
      var w = l.band || (l.band = { at: [0, 0], from: 0, shape: 0, dx: 0, dy: 0 }); w.at = [view.lon, (hi + lo) / 2]; return w;
    }

    /* ---- one frame ---- */
    var last = "", l0 = "", moved = 0, rested = "", busy = false;
    function wipe() { [nx, lx].forEach(function (x) { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, nv.width, nv.height); }); }
    /* how well a name stands at a place: 3 all of it in view, 2 most of it, 1 some of it, 0 none. On the globe the place must face the reader, and a name that reaches over the rim is not all in view. */
    function stand(view, l, o, p) {
      if (!p || (!view.flat && p[2] < 0.1)) return 0;
      var s = l.s[o.shape], x = p[0] + o.dx, y = p[1] + o.dy, W = view.W, H = view.H, a = s.w / 2, b = s.h / 2;
      if (x + a <= 0 || x - a >= W || y + b <= 0 || y - b >= H) return 0;
      if (l.n.a && clash([x - a, y - b, x + a, y + b], cover)) return 1;
      var rim = view.flat ? 0 : Math.hypot(Math.abs(x - W / 2) + a, Math.abs(y - H / 2) + b) / view.r;
      if (x - a >= 2 && x + a <= W - 2 && y - b >= 2 && y + b <= H - 2 && (view.flat || (p[2] > 0.3 && rim < 0.98))) return 3;
      return x - a * 0.5 >= 0 && x + a * 0.5 <= W && y - b * 0.5 >= 0 && y + b * 0.5 <= H && (view.flat || (p[2] > 0.16 && rim < 1.02)) ? 2 : 1;
    }
    function step(view, dt, on, calm) {
      if (!D) return false;
      clock += dt;
      var key = [view.flat, view.lon, view.lat, view.scale, view.W, view.H, R, on.names, on.pol, on.relief].join(), still = key === l0;
      if (still && !busy && rested === key) return false;           /* nothing has changed and nothing is under way */
      if (key !== plan) { drawLines(view, on.pol && D.levels.pol); plan = key; }
      var got = planOf(view), mode = got[0], set = got[1], k = levelOf(view.scale);
      if (last !== mode) { list.forEach(function (l) { l.guest = l.drawn = null; l.o = 0; l.own = l.on = false; }); last = mode; rested = ""; moved = -1e9; }
      else if (!still) { moved = clock; rested = ""; }
      l0 = key;
      var rest = clock - moved > 220, want = [], taken = [], fade = calm ? 1 : dt / 160;
      function free(l, o, p) {
        /* while the map moves, a name that shows may come a little closer to another than one that does not, so nothing flickers; at rest one rule holds for all */
        var s = l.s[o.shape], pad = rest ? 0 : l.on && l.drawn === o ? -1 : 3; return !clash(boxOf(p[0] + o.dx, p[1] + o.dy, s, pad), taken) && !(l.k.dot && clash([p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3], taken));
      }
      /* Once the map is at rest the names depend on the view alone, whatever the way to it: the places given to names before are given up and found again. */
      var fresh = rest && rested !== key;
      if (fresh) list.forEach(function (l) { l.old = l.guest; l.guest = null; l.own = false; });
      /* in order of importance, each name takes its own place, or the one it was given while that is out of view, or none */
      list.forEach(function (l) {
        var shown = (l.n.k === "relief" ? on.relief : on.names) && (!l.n.pol || on.pol), o = shown && (l.n.ring ? around(view, l) : set.get(l)), p, q = 0, g, h = 0, gp; l.way = null;
        if (!shown) { l.guest = null; l.own = false; return; }
        if (o && k < o.from) o = null;
        if (o && o.wide && k >= o.wide.from) o = o.wide;
        if (o) { p = view.project(o.at[0], o.at[1]); q = stand(view, l, o, p); if (q && !free(l, o, p)) q = 0; }
        if (!l.n.a) { if (q) { l.way = o; l.p = p; } }
        else {
          l.own = q === 3 || (q === 2 && (rest || l.own));
          if (l.own) l.guest = null;
          g = l.guest; if (g) { gp = view.project(g.at[0], g.at[1]); h = stand(view, l, g, gp); if (h < 2 || !free(l, g, gp) || Math.abs(k - g.level) > 1) { g = l.guest = null; h = 0; } }
          if (l.own) { l.way = o; l.p = p; } else if (g) { l.way = g; l.p = gp; } else if (q > 1 || (q && view.flat)) { l.way = o; l.p = p; }
          if (!l.own) want.push(l);
        }
        if (l.way) { var s = l.s[l.way.shape]; taken.push(boxOf(l.p[0] + l.way.dx, l.p[1] + l.way.dy, s, 0)); if (l.k.dot) taken.push([l.p[0] - 3, l.p[1] - 3, l.p[0] + 3, l.p[1] + 3]); }
      });
      /* once the map is at rest, each area in view without its own place gets one in the middle of its part of the view */
      var again = false;
      if (fresh) {
        rested = key;
        if (want.length) {
          var parts = survey(view);
          want.forEach(function (l) {
            var boxes = []; list.forEach(function (m) { if (m === l || !m.way || (m.n.a && !m.own && !m.guest)) return; boxes.push(boxOf(m.p[0] + m.way.dx, m.p[1] + m.way.dy, m.s[m.way.shape], 3)); if (m.k.dot) boxes.push([m.p[0] - 5, m.p[1] - 5, m.p[0] + 5, m.p[1] + 5]); });
            var g = guest(view, l, parts, boxes), p, old = l.old; if (!g) return;
            p = view.project(g.at[0], g.at[1]); if (!p) return;
            /* the same place as before, to the width of a letter, is the same name, which then does not fade */
            var was = old && old.shape === g.shape && view.project(old.at[0], old.at[1]); if (was && Math.hypot(p[0] - was[0], p[1] - was[1]) < 8) { old.at = g.at; g = old; }
            g.level = k; l.guest = l.way = g; l.p = p; again = true;
          });
        }
      }
      /* drawing: a name is never in two places, so the old one goes before the new one comes */
      nx.setTransform(1, 0, 0, 1, 0, 0); nx.clearRect(0, 0, nv.width, nv.height); busy = again;
      list.forEach(function (l) {
        var w = l.way, p = l.p, goal = 0;
        if (w && (l.drawn === w || l.o <= 0)) { l.drawn = w; goal = 1; } else if (l.drawn && l.o > 0) { w = l.drawn; p = view.project(w.at[0], w.at[1]); if (!stand(view, l, w, p)) l.o = 0; } else w = null;
        if (goal) l.o = Math.min(1, l.o + fade); else l.o = Math.max(0, l.o - 2 * fade);
        l.on = goal === 1; if (l.o < goal || (!goal && l.o > 0) || (l.way && l.way !== l.drawn)) busy = true;
        if (!w || l.o <= 0 || !p) { l.x = null; if (l.o <= 0) l.drawn = l.way ? l.drawn : null; return; }
        var s = l.s[w.shape], x = p[0] + w.dx, y = p[1] + w.dy, face = view.flat ? 1 : Math.min(1, (p[2] - 0.08) / 0.12), im = picture(s, l.k);
        l.x = x; l.y = y; l.shape = w.shape;
        nx.setTransform(R, 0, 0, R, 0, 0); nx.globalAlpha = l.o * Math.max(0, face);
        if (l.k.dot) {
          var e = l.k.dot; nx.beginPath(); nx.arc(p[0], p[1], e === "capital" ? 3.4 : 2.6, 0, 6.2832); nx.fillStyle = e === "probe" ? "#e0884a" : "#ffffff"; nx.fill(); nx.lineWidth = e === "capital" ? 1.6 : 1.2; nx.strokeStyle = "#20252a"; nx.stroke();
          if (e === "capital") { nx.beginPath(); nx.arc(p[0], p[1], 1.2, 0, 6.2832); nx.fillStyle = "#20252a"; nx.fill(); }
        }
        nx.setTransform(1, 0, 0, 1, 0, 0); nx.drawImage(im, Math.round((x - s.w / 2 - s.m) * R), Math.round((y - s.h / 2 - s.m) * R));
      });
      nx.globalAlpha = 1; return busy || rested !== key;
    }
    /* a browser may take the memory of a canvas back and return it empty */
    [nv, lv].forEach(function (c) { c.addEventListener("contextrestored", function () { plan = l0 = ""; if (wake) wake(); }); });
    return {
      show: function (data) {
        D = data; plan = last = l0 = rested = ""; busy = false; plans = {}; area = data.areas ? decode(data.areas) : new Uint8Array(AW * AH); kindOf = [];
        lines = (data.borders || []).map(function (set) { return set.map(unpack); }); marks = (data.marks || []).map(function (set) { return set.map(unpack); });
        list = data.names.map(function (n) { var k = KIND[n.k] || KIND.town, t = k.caps ? n.t.toUpperCase() : n.t; if (n.a) kindOf[n.a] = n.k; return { n: n, k: k, s: shapes(t, k, !!n.a), o: 0, on: false, shape: 0, x: null, y: null, p: null, way: null, guest: null, drawn: null, own: false }; })
          .sort(function (a, b) { return a.k.rank - b.k.rank; });
      },
      clear: function () { D = null; list = []; plan = l0 = ""; wipe(); },
      cover: function (boxes) { cover = boxes; l0 = ""; },
      size: function (w, h, ratio) { if (R !== ratio) plan = l0 = ""; R = ratio; [nv, lv].forEach(function (c) { if (c.width !== Math.round(w * R) || c.height !== Math.round(h * R)) { c.width = Math.round(w * R); c.height = Math.round(h * R); plan = l0 = ""; } }); },
      step: step,
      report: function () { return list.map(function (l) { return { t: l.n.t, a: l.n.a || 0, o: l.o, x: l.x, y: l.y, on: l.on, way: !!l.way, guest: !!l.guest, own: l.own, pol: !!l.n.pol, at: l.drawn && l.drawn.at, w: l.s[l.shape].w, h: l.s[l.shape].h }; }); },
      prepare: planOf,
      settled: function (flat, base) { var m = settle(flat, levelOf(base), base); return list.map(function (l) { var o = m.get(l); return [l.n.t, o ? o.from : null, o && o.at.map(Math.round), o && l.s[o.shape].rows.join("/")]; }); }
    };
  };
})();
