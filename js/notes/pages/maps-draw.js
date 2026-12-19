/* Halin, maps page: the drawing of the planets.
   One program of the graphics processor draws both the globe and the flat
   map, from the same pictures, so both are equally sharp at the same scale.
   A picture of the whole planet, 2048 pixels wide, is always present. Over it
   come tiles of 1024 pixels with 4 more on each side: level 1 is 4096 pixels
   around the planet, level 2 is 8192 and level 3 is 16384. They are scripts,
   js/notes/maps/<planet>/<layer>/<level>/<x>_<y>.js, so that they also load
   from a disk, where a page may not read the pixels of an image file.
   Each pixel of the screen asks for the level that matches its scale:
   - more texels than pixels: the two nearest levels are blended, and several
     readings are averaged along the direction in which the texels crowd
     together, as they do near the globe's rim and the poles;
   - more pixels than texels: an upscaler draws a smooth curve through sixteen
     texels and then steepens the edges in it, so coasts stay sharp lines.
   Without a graphics processor, or in a browser that keeps WebGL switched off,
   the page itself runs the same program on the same tiles: the same levels,
   readings, upscaler, light and haze, so a map at rest looks the same either
   way. In motion it does less work: the flat map is copied into place from
   its tiles and the globe is drawn with fewer pixels where the computer is
   slow. The full picture is worked out at rest, a few milliseconds at a time,
   and then replaces the first one.
   The canvas follows the pixels of the screen it is on, up to the limit of the
   chosen resolution. */
(function () {
  "use strict";
  var BASE = 2048, SIZE = 1024, EDGE = 4, FULL = SIZE + 2 * EDGE, ROWS = 14, RAD = Math.PI / 180;
  var QUALITY = {
    low:    { dpr: 1,   least: 0, level: 1, up: 0, taps: 2,  slots: [12, 8],  bias: -0.25, most: 1.8e6 },
    medium: { dpr: 1.5, least: 0, level: 2, up: 1, taps: 4,  slots: [20, 12], bias: 0,     most: 4.5e6 },
    high:   { dpr: 2,   least: 0, level: 3, up: 1, taps: 8,  slots: [32, 16], bias: 0,     most: 9e6 },
    max:    { dpr: 3,   least: 2, level: 3, up: 1, taps: 16, slots: [56, 24], bias: 0.5,   most: 16e6 }
  };
  var VERT = "#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
uniform vec2 S, c; uniform float r, flatMap, mxC, mxP, upq, taps, bias, polA; uniform vec3 bg; uniform vec4 air;
uniform sampler2D B0, B1, T; uniform sampler2DArray A0, A1; out vec4 o;
vec4 arr(int k, vec3 q) { return k == 0 ? textureLod(A0, q, 0.) : textureLod(A1, q, 0.); }
vec4 base(int k, vec2 uv, float l) { return k == 0 ? textureLod(B0, uv, l) : textureLod(B1, uv, l); }
/* the tile of a level under a point, where the point falls in it, and its place in memory, -1 while it loads */
int cell(int k, vec2 uv, int l, out vec2 x, out float a) {
  vec2 q = vec2(fract(uv.x), clamp(uv.y, 0., .9999999)) * vec2(2 << l, 1 << l); ivec2 t = min(ivec2(q), ivec2((2 << l) - 1, (1 << l) - 1));
  x = (q - vec2(t)) * ${SIZE}. + ${EDGE}.;
  vec4 p = texelFetch(T, ivec2(t.x, (1 << l) - 2 + t.y + ${ROWS} * k), 0); a = p.g; return int(p.r * 255. + .5) - 1;
}
vec4 at(int k, vec2 uv, int l) {
  vec4 s = vec4(0.); float rem = 1.;
  for (int i = l; i > 0; i--) {
    vec2 x; float a; int g = cell(k, uv, i, x, a);
    if (g >= 0) { s += rem * a * arr(k, vec3(x / ${FULL}., float(g))); rem *= 1. - a; if (rem < .004) return s; }
  }
  return s + rem * base(k, uv, 0.);
}
vec4 tap(int k, int g, vec2 x) { return g < 0 ? base(k, x / vec2(${BASE}., ${BASE / 2}.), 0.) : arr(k, vec3(x / ${FULL}., float(g))); }
/* a smooth curve through the sixteen nearest texels */
vec4 soft(int k, int g, vec2 x) {
  vec2 p = x - .5, f = fract(p); p -= f; vec2 e = 1. - f, w0 = e * e * e / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3;
  vec2 u = p - .5 + w1 / a, v = p + 1.5 + w3 / b;
  return (tap(k, g, u) * a.x + tap(k, g, vec2(v.x, u.y)) * b.x) * a.y + (tap(k, g, vec2(u.x, v.y)) * a.x + tap(k, g, v) * b.x) * b.y;
}
/* a curve that passes through the texels and keeps their contrast */
vec4 crisp(int k, int g, vec2 x) {
  vec2 p = floor(x - .5) + .5, f = x - p, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2, m = p + w2 / w, a = p - 1., b = p + 2.;
  vec4 s = (tap(k, g, a) * w0.x + tap(k, g, vec2(m.x, a.y)) * w.x + tap(k, g, vec2(b.x, a.y)) * w3.x) * w0.y
         + (tap(k, g, vec2(a.x, m.y)) * w0.x + tap(k, g, m) * w.x + tap(k, g, vec2(b.x, m.y)) * w3.x) * w.y
         + (tap(k, g, vec2(a.x, b.y)) * w0.x + tap(k, g, vec2(m.x, b.y)) * w.x + tap(k, g, b) * w3.x) * w3.y;
  return clamp(s, 0., 1.);
}
float lum(vec4 v) { return dot(v, vec4(.3, .55, .15, .35)); }
vec4 upscale(int k, int g, vec2 x, float m) {
  if (upq < .5 || k == 1) return soft(k, g, x);
  float e = lum(soft(k, g, x + vec2(1., 0.))), w = lum(soft(k, g, x - vec2(1., 0.))), n = lum(soft(k, g, x - vec2(0., 1.))), s = lum(soft(k, g, x + vec2(0., 1.))), q = lum(soft(k, g, x));
  vec2 d = vec2(e - w, s - n) * .5; float l = length(d);
  if (l > .002) {
    d /= l; float lap = lum(soft(k, g, x + d)) + lum(soft(k, g, x - d)) - 2. * q;
    x -= d * clamp(lap / (l + .006) * 1.3, -1., 1.) * .7 * smoothstep(.012, .05, l) * smoothstep(1., 2.6, m);
  }
  return mix(crisp(k, g, x), soft(k, g, x), .25);
}
vec4 big(int k, vec2 uv, int l, float m) {
  for (int i = l; i > 0; i--) {
    vec2 x; float a; int g = cell(k, uv, i, x, a);
    if (g >= 0) { vec4 s = upscale(k, g, x, m); return a > .99 ? s : mix(at(k, uv, i - 1), s, a); }
    m *= 2.;
  }
  return upscale(k, -1, uv * vec2(${BASE}., ${BASE / 2}.), m);
}
vec4 look(int k, vec2 uv, vec2 a, vec2 b, float mx) {
  float la = length(a * vec2(${BASE}., ${BASE / 2}.)), lb = length(b * vec2(${BASE}., ${BASE / 2}.)); vec2 M = la > lb ? a : b;
  float ma = max(la, lb), mi = max(min(la, lb), 1e-6), n = clamp(ceil(ma / mi - .25), 1., taps), l = -log2(ma / n) + bias;
  if (l >= mx && n < 1.5) return big(k, uv, int(mx), exp2(l - bias - mx));
  vec4 s = vec4(0.); l = clamp(l, -3., mx); float lo = floor(l); int N = int(n);
  for (int i = 0; i < N; i++) {
    vec2 u = uv + M * ((float(i) + .5) / n - .5);
    s += l <= 0. ? base(k, u, -l) : l >= mx ? at(k, u, int(mx)) : mix(at(k, u, int(lo)), at(k, u, int(lo) + 1), l - lo);
  }
  return s / n;
}
vec3 ground(vec2 uv, vec2 a, vec2 b) {
  vec3 col = look(0, uv, a, b, mxC).rgb;
  if (polA > 0.) { vec4 v = look(1, uv, a, b, mxP); col = col * (1. - polA * v.a) + v.rgb * polA; }
  return col;
}
/* graphics processors work out angles roughly, by as much as half a texel here; one step of correction puts the ground exactly under its names and borders */
float angle(float y, float x) { float t = atan(y, x); return t + (y * cos(t) - x * sin(t)) / max(length(vec2(x, y)), 1e-9); }
void main() {
  vec2 px = gl_FragCoord.xy - S * .5;
  if (flatMap > .5) {
    vec2 uv = vec2(c.x + px.x / r, c.y - px.y * 2. / r); float e = min(uv.y, 1. - uv.y) * r * .5 + .5;
    o = vec4(e <= 0. ? bg : mix(bg, ground(vec2(uv.x, clamp(uv.y, 0., 1.)), vec2(1. / r, 0.), vec2(0., -2. / r)), clamp(e, 0., 1.)), 1.); return;
  }
  vec2 q = px / r; float m = length(q); vec3 L = normalize(vec3(-.45, .35, .82)); float H = .025 + .045 * air.a;
  vec3 col = vec3(0.); float in1 = clamp((1. - m) * r + .5, 0., 1.);
  if (in1 > 0.) {
    vec2 k = m > .9995 ? q / m * .9995 : q; float Z = sqrt(1. - dot(k, k)), sl = sin(c.y), cl = cos(c.y);
    float sp = clamp(Z * sl + k.y * cl, -1., 1.), den = Z * cl - k.y * sl, cp2 = max(k.x * k.x + den * den, 1e-9), cp = sqrt(cp2);
    vec2 uv = vec2((c.x + angle(k.x, den)) / 6.28318531 + .5, .5 - angle(sp, cp) / 3.14159265);
    /* how the point on the ground moves when the pixel moves by one to the right and by one up */
    vec2 dz = -k / Z, dl = vec2(den - k.x * dz.x * cl, -k.x * (dz.y * cl - sl)) / cp2, dp = vec2(dz.x * sl, dz.y * sl + cl) / cp;
    vec2 a = vec2(dl.x / 6.28318531, -dp.x / 3.14159265) / r, b = vec2(dl.y / 6.28318531, -dp.y / 3.14159265) / r;
    float sh = max(0., dot(vec3(k, Z), L)) * .7 + .36;
    col = mix(ground(uv, a, b), air.rgb, air.a * .85 * pow(1. - Z, 2.6)) * sh;
  }
  float x = max(0., m - 1.) / H; vec3 sky = bg;
  if (x < 1. && air.a > 0.) sky += air.rgb * (.25 + .45 * air.a) * exp(-3. * x) * (1. - smoothstep(.7, 1., x)) * (.25 + .75 * max(0., dot(vec3(q / max(m, 1e-4), 0.), L) * .6 + .5));
  o = vec4(mix(sky, col, in1), 1.);
}`;

  window.HalinMapDraw = function (cv, hooks) {
    var gl = null, pr = null, U = {}, q = QUALITY.high, two = null, planet = null, D = null, pics = {}, base = {}, arrays = [], count = [0, 0], table = null, bytes = new Uint8Array(16 * 2 * ROWS * 4);
    var tiles = {}, slots = [[], []], busy = 0, queue = [], frame = 0, side = 8192, NAMES = ["B0", "B1", "T", "A0", "A1"];

    /* ---- the graphics processor ---- */
    function build() {
      gl = cv.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
      if (!gl) return false;
      pr = gl.createProgram();
      [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(function (x) {
        var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(pr, s);
      });
      gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      ["S", "c", "r", "flatMap", "mxC", "mxP", "upq", "taps", "bias", "polA", "bg", "air"].concat(NAMES).forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
      NAMES.forEach(function (n, i) { gl.uniform1i(U[n], i); });
      table = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, table);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      var lim = gl.getParameter(gl.MAX_VIEWPORT_DIMS); side = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 8192, lim ? lim[0] : 8192, lim ? lim[1] : 8192);
      base = {}; arrays = []; memory(); return true;
    }
    /* room for the tiles; when the device has too little of it, half as many */
    function memory() {
      tiles = {}; queue = [];
      if (!gl) { count = q.slots.slice(); slots = count.map(function (n) { var a = []; while (a.length < n) a.push(null); return a; }); job = null; stamp++; return; }
      arrays.forEach(function (t) { gl.deleteTexture(t); }); arrays = [];
      q.slots.forEach(function (n, i) {
        while (gl.getError() && !gl.isContextLost()) { /* older errors are cleared first */ }
        for (; ; n = n >> 1) {
          var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
          gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, FULL, FULL, n);
          [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D_ARRAY, p[0], p[1]); });
          if (n <= 2 || gl.isContextLost() || gl.getError() === gl.NO_ERROR) { arrays[i] = t; count[i] = n; slots[i] = []; for (var j = 0; j < n; j++) slots[i].push(null); break; }
          gl.deleteTexture(t);
        }
      });
    }
    function whole(im) {
      var t = gl.createTexture(), x = gl.getExtension("EXT_texture_filter_anisotropic");
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return t;
    }

    /* ---- the tiles ---- */
    function pump() {
      while (busy < 4 && queue.length) fetchTile(queue.shift());
    }
    function fetchTile(t) {
      if (tiles[t.key] !== t || t.state !== "wait") return pump();
      var s = document.createElement("script"), over = false; t.state = "load"; busy++;
      function end(ok) {
        if (over) return; over = true; busy--; s.remove(); clearTimeout(timer);
        if (!ok && tiles[t.key] === t) { t.tries++; t.state = "idle"; t.after = Date.now() + Math.min(30000, 500 * Math.pow(2, t.tries)); t.uri = null; }
        hooks.wake(); pump();
      }
      var timer = setTimeout(function () { end(false); }, 30000);
      t.got = function (uri) {
        var im = new Image();
        im.onload = function () { if (tiles[t.key] === t) { t.im = im; t.state = "here"; } end(true); };
        im.onerror = function () { end(false); };
        im.src = uri;
      };
      s.onload = function () { if (!t.told) end(false); };
      s.onerror = function () { end(false); };
      s.src = "../js/notes/maps/" + t.key + ".js" + (t.tries ? "?" + t.tries : "");
      document.head.appendChild(s);
    }
    window.HalinTile = function (key, uri) { var t = tiles[key]; if (t && t.got) { t.told = true; t.got(uri); } };

    /* which tiles the view needs: the screen is read on a raster of points, and each point names the tiles of its level and of the coarser ones under it */
    function need(view, layer, mx, k) {
      var W = cv.width, H = cv.height, step = 44, out = {}, n = 0, e = 1;
      for (; mx > 0; mx--) {
        out = {}; n = 0;
        for (var y = step / 2; y < H + step / 2; y += step) for (var x = step / 2; x < W + step / 2; x += step) {
          var X = Math.min(x, W - 1), Y = Math.min(y, H - 1), p = view.ground(X, Y); if (!p) continue;
          var a = view.ground(X + e, Y) || view.ground(X - e, Y), b = view.ground(X, Y + e) || view.ground(X, Y - e); if (!a || !b) continue;
          var ax = a[0] - p[0], bx = b[0] - p[0]; ax -= Math.round(ax); bx -= Math.round(bx);
          var la = Math.hypot(ax * BASE, (a[1] - p[1]) * BASE / 2), lb = Math.hypot(bx * BASE, (b[1] - p[1]) * BASE / 2), ma = Math.max(la, lb), mi = Math.max(Math.min(la, lb), 1e-6);
          var lod = -Math.log(ma / Math.max(1, Math.min(q.taps, Math.ceil(ma / mi - 0.25)))) / Math.LN2 + q.bias, top = Math.max(0, Math.min(mx, Math.ceil(lod - 0.02)));
          var far = Math.hypot(X - W / 2, Y - H / 2);
          for (var l = top; l > 0; l--) {
            var nx = 2 << l, ny = 1 << l, tx = Math.floor((p[0] - Math.floor(p[0])) * nx) % nx, ty = Math.min(ny - 1, Math.floor(p[1] * ny)), key = planet + "/" + layer + "/" + l + "/" + tx + "_" + ty;
            if (!out[key]) { out[key] = { key: key, l: l, x: tx, y: ty, far: far, k: k }; n++; } else if (far < out[key].far) out[key].far = far;
          }
        }
        if (n <= count[k]) break;
      }
      return Object.keys(out).map(function (i) { return out[i]; }).sort(function (a, b) { return a.l - b.l || a.far - b.far; });
    }
    function place(k) {         /* an empty place, or the one left unused for longest */
      var best = -1, old = Infinity;
      for (var i = 0; i < count[k]; i++) { var t = slots[k][i]; if (!t) return i; if (t.used < frame && t.used < old) { old = t.used; best = i; } }
      if (best >= 0) { var o = slots[k][best]; delete tiles[o.key]; slots[k][best] = null; }
      return best;
    }
    function tend(view, now, calm) {
      var more = false, uploads = 0, ask = [], lists = [need(view, view.style, levelOf(view.style), 0), view.pol && base.pol ? need(view, "pol", levelOf("pol"), 1) : []];
      bytes.fill(0); if (!gl) grids = [0, 1].map(function () { return [null, {}, {}, {}]; });
      lists.forEach(function (list, k) {
        list.forEach(function (w) {
          var t = tiles[w.key];
          if (!t) t = tiles[w.key] = { key: w.key, k: k, state: "idle", tries: 0, after: 0, slot: -1 };
          t.used = frame;
          if ((t.state === "idle" || t.state === "wait") && t.tries < 8) { if (Date.now() >= t.after) { t.state = "wait"; ask.push(t); } else more = true; }
          if (t.state === "here") {
            if (uploads < 2) {
              var s = place(k);
              if (s >= 0 && !gl) { t.state = "ready"; t.slot = s; slots[k][s] = t; uploads++; stamp++; }
              else if (s >= 0) {
                gl.activeTexture(gl.TEXTURE3 + k); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, k === 1);
                gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, s, FULL, FULL, 1, gl.RGBA, gl.UNSIGNED_BYTE, t.im);
                t.im = null; t.state = "ready"; t.slot = s; t.born = now; slots[k][s] = t; uploads++;
              }
            } else more = true;
          }
          if (t.state === "ready") {
            if (!gl) { grids[k][w.l][w.y * (2 << w.l) + w.x] = t; return; }
            var a = calm ? 1 : Math.min(1, (now - t.born) / 220 + 0.02), i = ((1 << w.l) - 2 + w.y + ROWS * k) * 64 + w.x * 4;
            bytes[i] = t.slot + 1; bytes[i + 1] = Math.round(a * 255); bytes[i + 3] = 255; if (a < 1) more = true;
          }
        });
      });
      /* tiles that were asked for and are no longer in view leave the line */
      Object.keys(tiles).forEach(function (key) { var t = tiles[key]; if (t.used !== frame && (t.state === "idle" || t.state === "wait" || t.state === "here")) delete tiles[key]; });
      queue = ask; pump(); if (!gl) return more;
      gl.activeTexture(gl.TEXTURE2); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 16, 2 * ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return more;
    }
    function levelOf(layer) { return Math.min(q.level, (D.levels && D.levels[layer]) || 0); }

    /* ---- one picture ---- */
    function draw(view, now, calm) {
      if (!D) return false;
      if (!gl) { frame++; var wait = tend(view, now, calm); return drawSoft(view, now) || wait; }
      if (gl.isContextLost()) return false;
      frame++; var more = tend(view, now, calm), air = D.air || [0, 0, 0, 0], pol = view.pol && base.pol;
      gl.viewport(0, 0, cv.width, cv.height);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, base[view.style] || base.phys);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, base.pol || base.phys);
      gl.uniform2f(U.S, cv.width, cv.height); gl.uniform2f(U.c, view.c[0], view.c[1]); gl.uniform1f(U.r, view.r); gl.uniform1f(U.flatMap, view.flat ? 1 : 0);
      gl.uniform1f(U.mxC, levelOf(view.style)); gl.uniform1f(U.mxP, levelOf("pol")); gl.uniform1f(U.upq, q.up); gl.uniform1f(U.taps, q.taps); gl.uniform1f(U.bias, q.bias);
      gl.uniform1f(U.polA, pol ? D.polalpha : 0); gl.uniform3f(U.bg, 16 / 255, 19 / 255, 22 / 255); gl.uniform4f(U.air, air[0] / 255, air[1] / 255, air[2] / 255, air[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return more;
    }

    /* ---- without a graphics processor ---- */
    var grids = [], job = null, stamp = 0, shown = "", lastKey = "", restAt = 0, coarse = 2, quick = 0, copied = -1, small = null, INK = (255 << 24 | 22 << 16 | 19 << 8 | 16) >>> 0, sum = [0, 0, 0, 0];
    /* the pixels of a picture; where it is clear its colors are already weakened to match */
    function pixels(im) {
      var c = document.createElement("canvas"), w = c.width = im.naturalWidth, h = c.height = im.naturalHeight, x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0);
      var d = x.getImageData(0, 0, w, h).data, i, a; c.width = c.height = 0;
      for (i = 0; i < d.length; i += 4) if ((a = d[i + 3]) < 255) { d[i] = d[i] * a / 255; d[i + 1] = d[i + 1] * a / 255; d[i + 2] = d[i + 2] * a / 255; }
      return { w: w, h: h, d: d };
    }
    /* a browser that guards against fingerprinting gives back other pixels than were drawn */
    function readable() {
      try {
        var c = document.createElement("canvas"), x = c.getContext("2d"), d, i; c.width = c.height = 16; x.fillStyle = "#c86432"; x.fillRect(0, 0, 16, 16); d = x.getImageData(0, 0, 16, 16).data;
        for (i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 200) > 6 || Math.abs(d[i + 1] - 100) > 6 || Math.abs(d[i + 2] - 50) > 6) return false;
        return true;
      } catch (e) { return false; }
    }
    /* the whole picture, and the same at a half, a quarter and an eighth of its size */
    function sheets(im) {
      if (api.blind) { var one = []; one.im = im; return one; }
      var out = [pixels(im)]; out.im = im;
      for (var n = 1; n < 4; n++) {
        var p = out[n - 1], w = p.w >> 1, h = p.h >> 1, d = new Uint8ClampedArray(w * h * 4), s = p.d;
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var i = (y * w + x) * 4, j = (2 * y * p.w + 2 * x) * 4, k = j + p.w * 4; for (var c = 0; c < 4; c++) d[i + c] = (s[j + c] + s[j + 4 + c] + s[k + c] + s[k + 4 + c] + 2) >> 2; }
        out.push({ w: w, h: h, d: d });
      }
      return out;
    }
    /* the picture that holds a place: the tile of a level or the next coarser picture that is there. spot gets the place in it, counted in texels from the middle of the first. */
    var spot = { d: null, w: 0, h: 0, x: 0, y: 0, tile: false, down: 0 };
    function find(k, whole, l, u, v) {
      var t, w, h, x, y, i, j; spot.down = 0; u -= Math.floor(u); if (v < 0) v = 0; else if (v > 0.9999999) v = 0.9999999;
      for (; l > 0; l--, spot.down++) {
        w = 2 << l; h = 1 << l; x = u * w; y = v * h; i = x | 0; j = y | 0; t = grids[k][l][j * w + i];
        if (t) { spot.d = (t.px || (t.px = pixels(t.im))).d; spot.x = (x - i) * SIZE + EDGE - 0.5; spot.y = (y - j) * SIZE + EDGE - 0.5; spot.w = spot.h = FULL; spot.tile = true; return; }
      }
      t = whole[Math.min(3, -l)]; spot.d = t.d; spot.w = t.w; spot.h = t.h; spot.x = u * t.w - 0.5; spot.y = v * t.h - 0.5; spot.tile = false;
    }
    /* adds one reading of a layer at a place */
    function take(k, whole, l, u, v) {
      find(k, whole, l, u, v); var d = spot.d, w = spot.w, h = spot.h, x = spot.x, y = spot.y, i, j, m, n; if (y < 0) y = 0; else if (y > h - 1.001) y = h - 1.001;
      var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, E = fx * fy;
      if (spot.tile) { i = (y0 * w + x0) * 4; j = i + 4; } else { i = (y0 * w + (x0 < 0 ? w - 1 : x0)) * 4; j = (y0 * w + (x0 + 1) % w) * 4; }
      m = i + w * 4; n = j + w * 4;
      sum[0] += d[i] * A + d[j] * B + d[m] * C + d[n] * E; sum[1] += d[i + 1] * A + d[j + 1] * B + d[m + 1] * C + d[n + 1] * E; sum[2] += d[i + 2] * A + d[j + 2] * B + d[m + 2] * C + d[n + 2] * E; sum[3] += d[i + 3] * A + d[j + 3] * B + d[m + 3] * C + d[n + 3] * E;
    }
    /* the upscaler of the graphics program, for a place where a texel covers more than a pixel: a smooth curve through sixteen texels, whose slope and bend tell how far the place moves away from the middle of an edge, and then a curve that keeps the contrast */
    var sx4 = new Float64Array(4), sy4 = new Float64Array(4), dx4 = new Float64Array(4), dy4 = new Float64Array(4), ex4 = new Float64Array(4), ey4 = new Float64Array(4);
    function curve(f, o) { var e = 1 - f; o[0] = e * e * e / 6; o[1] = (4 - 6 * f * f + 3 * f * f * f) / 6; o[3] = f * f * f / 6; o[2] = 1 - o[0] - o[1] - o[3]; }
    function step4(a, b, x) { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }
    function sharp(k, whole, mx, u, v, m) {
      find(k, whole, mx, u, v); var d = spot.d, w = spot.w, h = spot.h, x = spot.x, y = spot.y, tile = spot.tile, X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, a, b, i, r, c, p;
      function at(c, r) { if (!tile) { c = c < 0 ? c + w : c >= w ? c - w : c; } r = r < 0 ? 0 : r > h - 1 ? h - 1 : r; return (r * w + c) * 4; }
      curve(fx, sx4); curve(fy, sy4);
      if (k === 1 || !q.up) { for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) { i = at(X - 1 + c, Y - 1 + r); p = sx4[c] * sy4[r]; sum[0] += d[i] * p; sum[1] += d[i + 1] * p; sum[2] += d[i + 2] * p; sum[3] += d[i + 3] * p; } return; }
      m *= 1 << spot.down; a = 1 - fx; b = 1 - fy;
      dx4[0] = -a * a / 2; dx4[1] = fx * (1.5 * fx - 2); dx4[3] = fx * fx / 2; dx4[2] = -dx4[0] - dx4[1] - dx4[3]; dy4[0] = -b * b / 2; dy4[1] = fy * (1.5 * fy - 2); dy4[3] = fy * fy / 2; dy4[2] = -dy4[0] - dy4[1] - dy4[3];
      ex4[0] = a; ex4[1] = 3 * fx - 2; ex4[2] = 1 - 3 * fx; ex4[3] = fx; ey4[0] = b; ey4[1] = 3 * fy - 2; ey4[2] = 1 - 3 * fy; ey4[3] = fy;
      var gx = 0, gy = 0, xx = 0, xy = 0, yy = 0, l;
      for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) { i = at(X - 1 + c, Y - 1 + r); l = (0.3 * d[i] + 0.55 * d[i + 1] + 0.15 * d[i + 2]) / 255; gx += l * dx4[c] * sy4[r]; gy += l * sx4[c] * dy4[r]; xx += l * ex4[c] * sy4[r]; yy += l * sx4[c] * ey4[r]; xy += l * dx4[c] * dy4[r]; }
      var g = Math.sqrt(gx * gx + gy * gy);
      if (g > 0.002) { gx /= g; gy /= g; p = (gx * gx * xx + 2 * gx * gy * xy + gy * gy * yy) / (g + 0.006) * 1.3; p = (p < -1 ? -1 : p > 1 ? 1 : p) * 0.7 * step4(0.012, 0.05, g) * step4(1, 2.6, m); x -= gx * p; y -= gy * p; X = Math.floor(x); Y = Math.floor(y); fx = x - X; fy = y - Y; }
      curve(fx, sx4); curve(fy, sy4);
      dx4[0] = fx * (-0.5 + fx * (1 - 0.5 * fx)); dx4[1] = 1 + fx * fx * (-2.5 + 1.5 * fx); dx4[2] = fx * (0.5 + fx * (2 - 1.5 * fx)); dx4[3] = fx * fx * (-0.5 + 0.5 * fx); dy4[0] = fy * (-0.5 + fy * (1 - 0.5 * fy)); dy4[1] = 1 + fy * fy * (-2.5 + 1.5 * fy); dy4[2] = fy * (0.5 + fy * (2 - 1.5 * fy)); dy4[3] = fy * fy * (-0.5 + 0.5 * fy);
      var r0 = 0, r1 = 0, r2 = 0;
      for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) { i = at(X - 1 + c, Y - 1 + r); p = 0.75 * dx4[c] * dy4[r] + 0.25 * sx4[c] * sy4[r]; r0 += d[i] * p; r1 += d[i + 1] * p; r2 += d[i + 2] * p; }
      sum[0] += r0 < 0 ? 0 : r0 > 255 ? 255 : r0; sum[1] += r1 < 0 ? 0 : r1 > 255 ? 255 : r1; sum[2] += r2 < 0 ? 0 : r2 > 255 ? 255 : r2; sum[3] += 255;
    }
    /* a layer at a pixel, as the graphics program reads it: the two levels around the right one blended, with as many readings as the texels crowd together */
    function read(k, whole, mx, u, v, a0, a1, b0, b1, taps) {
      sum[0] = sum[1] = sum[2] = sum[3] = 0;
      var la = Math.hypot(a0 * BASE, a1 * BASE / 2), lb = Math.hypot(b0 * BASE, b1 * BASE / 2), ma = Math.max(la, lb), mi = Math.max(Math.min(la, lb), 1e-6), n = Math.max(1, Math.min(taps, Math.ceil(ma / mi - 0.25))), l = -Math.log(ma / n) / Math.LN2 + q.bias;
      if (l >= mx && n === 1) { sharp(k, whole, mx, u, v, Math.pow(2, l - q.bias - mx)); return; }
      l = Math.max(-3, Math.min(mx, l)); var lo = Math.floor(l), t = l - lo, x = la > lb ? a0 : b0, y = la > lb ? a1 : b1, i, e, c;
      if (t > 0.97) { lo++; t = 0; }
      for (i = 0; i < n; i++) { e = (i + 0.5) / n - 0.5; take(k, whole, lo, u + x * e, v + y * e); }
      if (t > 0.03) { c = (1 - t) / t; sum[0] *= c; sum[1] *= c; sum[2] *= c; sum[3] *= c; for (i = 0; i < n; i++) { e = (i + 0.5) / n - 0.5; take(k, whole, lo + 1, u + x * e, v + y * e); } n /= t; }
      sum[0] /= n; sum[1] /= n; sum[2] /= n; sum[3] /= n;
    }
    /* rows of the flat map */
    function sheet(j, y0, y1) {
      var w = j.w, out = j.im.data, view = j.view, r = view.r, t = base[view.style] || base.phys, ov = view.pol ? base.pol : null, P = D.polalpha, mc = levelOf(view.style), mp = levelOf("pol"), bg = [16, 19, 22];
      for (var y = y0; y < y1; y++) {
        var v = view.c[1] + (y + 0.5 - cv.height / 2) * 2 / r, e = Math.max(0, Math.min(1, Math.min(v, 1 - v) * r * 0.5 + 0.5)); if (!e) continue;
        for (var x = 0; x < w; x++) {
          var u = view.c[0] + (x + 0.5 - cv.width / 2) / r, o = (y * w + x) * 4; read(0, t, mc, u, v, 1 / r, 0, 0, -2 / r, j.taps); var r0 = sum[0], r1 = sum[1], r2 = sum[2];
          if (ov) { read(1, ov, mp, u, v, 1 / r, 0, 0, -2 / r, j.taps); var f = 1 - P * sum[3] / 255; r0 = r0 * f + sum[0] * P; r1 = r1 * f + sum[1] * P; r2 = r2 * f + sum[2] * P; }
          out[o] = bg[0] + (r0 - bg[0]) * e; out[o + 1] = bg[1] + (r1 - bg[1]) * e; out[o + 2] = bg[2] + (r2 - bg[2]) * e;
        }
      }
    }
    /* rows y0 to y1 of the globe, f pixels of the canvas to one of the picture */
    function rows(j, y0, y1) {
      var w = j.w, f = j.f, out = j.im.data, view = j.view, R = view.r / f, cx = cv.width / f / 2, cy = cv.height / f / 2, c = view.c, sl = Math.sin(c[1]), cl = Math.cos(c[1]), air = D.air || [0, 0, 0, 0], N = Math.hypot(0.45, 0.35, 0.82), rim = 0.025 + 0.045 * air[3];
      var t = base[view.style] || base.phys, ov = view.pol ? base.pol : null, P = D.polalpha, mc = levelOf(view.style), mp = levelOf("pol"), reach = air[3] ? R * (1 + rim) : R + 1, TURN = 2 * Math.PI;
      for (var y = y0; y < y1; y++) {
        var Y0 = cy - y - 0.5, s = reach * reach - Y0 * Y0; if (s <= 0) continue; s = Math.sqrt(s);
        for (var x = Math.max(0, Math.floor(cx - s)), xe = Math.min(w, Math.ceil(cx + s)); x < xe; x++) {
          var X = (x + 0.5 - cx) / R, Y = Y0 / R, m = Math.sqrt(X * X + Y * Y), o = (y * w + x) * 4, cover = (1 - m) * R + 0.5, r0 = 0, r1 = 0, r2 = 0, s0 = 16, s1 = 19, s2 = 22;
          if (cover > 0) {
            if (cover > 1) cover = 1;
            var kx = X, ky = Y; if (m > 0.9995) { kx *= 0.9995 / m; ky *= 0.9995 / m; }
            var Z = Math.sqrt(1 - kx * kx - ky * ky), sp = Z * sl + ky * cl, den = Z * cl - ky * sl, cp2 = Math.max(kx * kx + den * den, 1e-9), cp = Math.sqrt(cp2), u = (c[0] + Math.atan2(kx, den)) / TURN + 0.5, v = 0.5 - Math.asin(sp > 1 ? 1 : sp < -1 ? -1 : sp) / Math.PI, zx = -kx / Z, zy = -ky / Z, a0 = (den - kx * zx * cl) / cp2 / TURN / R, a1 = -(zx * sl) / cp / Math.PI / R, b0 = -kx * (zy * cl - sl) / cp2 / TURN / R, b1 = -(zy * sl + cl) / cp / Math.PI / R;
            read(0, t, mc, u, v, a0, a1, b0, b1, j.taps); r0 = sum[0]; r1 = sum[1]; r2 = sum[2];
            if (ov) { read(1, ov, mp, u, v, a0, a1, b0, b1, j.taps); var e = 1 - P * sum[3] / 255; r0 = r0 * e + sum[0] * P; r1 = r1 * e + sum[1] * P; r2 = r2 * e + sum[2] * P; }
            var g = air[3] * 0.85 * Math.pow(1 - Z, 2.6), sh = Math.max(0, (-0.45 * kx + 0.35 * ky + 0.82 * Z) / N) * 0.7 + 0.36;
            r0 = (r0 + (air[0] - r0) * g) * sh; r1 = (r1 + (air[1] - r1) * g) * sh; r2 = (r2 + (air[2] - r2) * g) * sh;
          } else cover = 0;
          if (cover < 1 && air[3]) {
            var q0 = Math.max(0, m - 1) / rim; if (q0 < 1) { var h = q0 <= 0.7 ? 1 : 1 - Math.pow((q0 - 0.7) / 0.3, 2) * (3 - 2 * (q0 - 0.7) / 0.3); h *= (0.25 + 0.45 * air[3]) * Math.exp(-3 * q0) * (0.25 + 0.75 * Math.max(0, (-0.45 * X + 0.35 * Y) / N / m * 0.6 + 0.5)); s0 += air[0] * h; s1 += air[1] * h; s2 += air[2] * h; }
          }
          out[o] = r0 * cover + s0 * (1 - cover); out[o + 1] = r1 * cover + s1 * (1 - cover); out[o + 2] = r2 * cover + s2 * (1 - cover);
        }
      }
    }
    /* ---- the turning globe ----
       Light, haze and rim stay where they are on the screen while the sphere
       turns under them, so they are worked out once for each size: the color
       of a pixel is the color of the ground times one number plus another
       color. The ground under a pixel is worked out for every eighth pixel of
       a row and read off a straight line between them, except near the rim
       and the poles, where it bends. */
    var lit = null, mixed = null;
    function light(w, h, f, R) {
      var air = D.air || [0, 0, 0, 0], key = [w, h, f, R, cv.width, cv.height, air].join(); if (lit && lit.key === key) return lit;
      var n = w * h, l = { key: key, z: new Float32Array(n), a: new Float32Array(n), b: new Float32Array(n * 3) }, cx = cv.width / f / 2, cy = cv.height / f / 2, N = Math.hypot(0.45, 0.35, 0.82), rim = 0.025 + 0.045 * air[3];
      for (var y = 0, i = 0; y < h; y++) for (var x = 0; x < w; x++, i++) {
        var X = (x + 0.5 - cx) / R, Y = (cy - y - 0.5) / R, m = Math.sqrt(X * X + Y * Y), cover = Math.max(0, Math.min(1, (1 - m) * R + 0.5)), s = 0, sh = 0, g = 0, Z = -1, q0 = Math.max(0, m - 1) / rim;
        if (cover > 0) { var e = m > 0.9995 ? 0.9995 / m : 1; Z = Math.sqrt(1 - Math.min(m, 0.9995) * Math.min(m, 0.9995)); g = air[3] * 0.85 * Math.pow(1 - Z, 2.6); sh = Math.max(0, (-0.45 * X * e + 0.35 * Y * e + 0.82 * Z) / N) * 0.7 + 0.36; }
        if (cover < 1 && air[3] && q0 < 1) { s = q0 <= 0.7 ? 1 : 1 - Math.pow((q0 - 0.7) / 0.3, 2) * (3 - 2 * (q0 - 0.7) / 0.3); s *= (0.25 + 0.45 * air[3]) * Math.exp(-3 * q0) * (0.25 + 0.75 * Math.max(0, (-0.45 * X + 0.35 * Y) / N / m * 0.6 + 0.5)); }
        l.z[i] = Z; l.a[i] = (1 - g) * sh * cover; for (var c = 0; c < 3; c++) l.b[i * 3 + c] = air[c] * g * sh * cover + ([16, 19, 22][c] + air[c] * s) * (1 - cover);
      }
      return (lit = l);
    }
    /* the whole picture with the political layer already in it */
    function mix(view, n) {
      var ov = view.pol ? base.pol : null, t = base[view.style] || base.phys, key = [planet, view.style, !!ov, n].join(); if (!ov) return t[n]; if (mixed && mixed.key === key) return mixed;
      var a = t[n].d, b = ov[n].d, d = new Uint8ClampedArray(a.length), P = D.polalpha; for (var i = 0; i < a.length; i += 4) { var e = 1 - P * b[i + 3] / 255; d[i] = a[i] * e + b[i] * P; d[i + 1] = a[i + 1] * e + b[i + 1] * P; d[i + 2] = a[i + 2] * e + b[i + 2] * P; }
      return (mixed = { key: key, w: t[n].w, h: t[n].h, d: d });
    }
    function turn(j) {
      var w = j.w, h = j.h, f = j.f, out = j.im.data, view = j.view, R = view.r / f, l = light(w, h, f, R), cx = cv.width / f / 2, cy = cv.height / f / 2, lon = view.c[0], sl = Math.sin(view.c[1]), cl = Math.cos(view.c[1]), TURN = 2 * Math.PI, PI = Math.PI;
      var mid = Math.max(-3, Math.round(-Math.log(BASE / TURN / R) / Math.LN2 + 0.2)), top = Math.max(levelOf(view.style), view.pol && base.pol ? levelOf("pol") : 0), near = Math.min(mid, top) > 0, t = near ? null : mix(view, -Math.min(0, mid)), whole = base[view.style] || base.phys, ov = view.pol ? base.pol : null, mc = levelOf(view.style), mp = levelOf("pol"), P = D.polalpha;
      var d = t && t.d, tw = t && t.w, th = t && t.h, A = l.a, B = l.b, Zs = l.z, u = 0, v = 0, r0, r1, r2;
      function where(x, ky, i) { var kx = (x + 0.5 - cx) / R, Z = Zs[i], sp = Z * sl + ky * cl; u = (lon + Math.atan2(kx, Z * cl - ky * sl)) / TURN + 0.5; v = 0.5 - Math.asin(sp > 1 ? 1 : sp < -1 ? -1 : sp) / PI; }
      for (var y = 0; y < h; y++) {
        var ky = (cy - y - 0.5) / R, s = (R + 1) * (R + 1) - ky * ky * R * R, row = y * w; if (s <= 0) continue; s = Math.sqrt(s);
        for (var x = Math.max(0, Math.floor(cx - s)), xe = Math.min(w, Math.ceil(cx + s)); x < xe;) {
          var i = row + x, run = 1, u0, v0, du = 0, dv = 0; if (Zs[i] < 0) { x++; continue; }
          where(x, ky, i); u0 = u; v0 = v;
          if (x + 8 < xe && Zs[i] > 0.3 && Zs[i + 8] > 0.3) { where(x + 8, ky, i + 8); if (Math.abs(u - u0) < 0.03) { run = 8; du = (u - u0) / 8; dv = (v - v0) / 8; } }
          for (var k = 0; k < run; k++, i++, u0 += du, v0 += dv) {
            if (near) {
              sum[0] = sum[1] = sum[2] = sum[3] = 0; take(0, whole, Math.min(mc, mid), u0, v0); r0 = sum[0]; r1 = sum[1]; r2 = sum[2];
              if (ov) { sum[0] = sum[1] = sum[2] = sum[3] = 0; take(1, ov, Math.min(mp, mid), u0, v0); var e = 1 - P * sum[3] / 255; r0 = r0 * e + sum[0] * P; r1 = r1 * e + sum[1] * P; r2 = r2 * e + sum[2] * P; }
            } else {
              var X = (u0 - Math.floor(u0)) * tw - 0.5, Y = v0 * th - 0.5; if (Y < 0) Y = 0; else if (Y > th - 1.001) Y = th - 1.001;
              var xa = Math.floor(X), ya = Y | 0, fx = X - xa, fy = Y - ya, a = (ya * tw + (xa < 0 ? tw - 1 : xa)) * 4, b = (ya * tw + (xa + 1 >= tw ? 0 : xa + 1)) * 4, c = a + tw * 4, g = b + tw * 4, wd = fx * fy, wb = fx - wd, wc = fy - wd, wa = 1 - fx - wc;
              r0 = d[a] * wa + d[b] * wb + d[c] * wc + d[g] * wd; r1 = d[a + 1] * wa + d[b + 1] * wb + d[c + 1] * wc + d[g + 1] * wd; r2 = d[a + 2] * wa + d[b + 2] * wb + d[c + 2] * wc + d[g + 2] * wd;
            }
            var o = i * 4, q3 = i * 3, al = A[i]; out[o] = r0 * al + B[q3]; out[o + 1] = r1 * al + B[q3 + 1]; out[o + 2] = r2 * al + B[q3 + 2];
          }
          x += run;
        }
      }
      /* the glow around the sphere */
      if ((D.air || [0, 0, 0, 0])[3]) for (var n = 0, N = w * h; n < N; n++) if (Zs[n] < 0) { out[n * 4] = B[n * 3]; out[n * 4 + 1] = B[n * 3 + 1]; out[n * 4 + 2] = B[n * 3 + 2]; }
    }
    function newJob(view, f, taps, key) {
      var w = Math.ceil(cv.width / f), h = Math.ceil(cv.height / f), im = two.createImageData(w, h); new Uint32Array(im.data.buffer).fill(INK);
      return { view: view, f: f, w: w, h: h, im: im, y: 0, taps: taps, key: key };
    }
    function drawSoft(view, now) {
      if (!base.phys || !two) return false;
      var key = [view.flat, view.lon, view.lat, view.r, view.style, view.pol, cv.width, cv.height, planet].join(), full = key + "/" + stamp, t0;
      if (api.blind) { if (shown !== full) { copy(view); shown = full; } return false; }        /* only copying works where pixels are hidden */
      if (key !== lastKey || !shown || (view.flat && copied !== stamp && shown.indexOf("/") < 0)) {               /* in motion: at once, with less work */
        if (key !== lastKey || !shown) restAt = now; lastKey = key; job = null; shown = key;
        if (view.flat) { copied = stamp; copy(view); return true; }
        t0 = performance.now(); var c = newJob(view, coarse, 0, key); turn(c);
        if (!small) small = document.createElement("canvas"); if (small.width !== c.w || small.height !== c.h) { small.width = c.w; small.height = c.h; }
        small.getContext("2d").putImageData(c.im, 0, 0); two.imageSmoothingEnabled = true; two.imageSmoothingQuality = "high"; two.drawImage(small, 0, 0, c.w * c.f, c.h * c.f);
        t0 = performance.now() - t0;
        /* more pixels only where the next step would still leave room in a frame, so the two never take turns */
        if (t0 > 30 && coarse < 5) { coarse++; quick = 0; } else if (coarse > 1 && t0 * coarse * coarse / (coarse - 1) / (coarse - 1) < 15) { if (++quick > 8) { coarse--; quick = 0; } } else quick = 0;
        return true;
      }
      if (shown === full) return false;
      if (now - restAt < 90) return true;
      if (!job || job.key.indexOf(key + "/") !== 0) job = newJob(view, 1, q.taps, full);      /* at rest: every pixel as the graphics program draws it, a few rows at a time */
      t0 = performance.now();
      for (var n = 0; job.y < job.h && n < 64 && performance.now() - t0 < 16; n++) { (view.flat ? sheet : rows)(job, job.y, Math.min(job.h, job.y + 4)); job.y += 4; }
      if (job.y >= job.h) { two.putImageData(job.im, 0, 0); shown = job.key; job = null; return shown !== full; }
      return true;
    }
    /* the flat map: every square of the level that fits the scale, from its tile or from the part of a coarser picture */
    function copy(view) {
      var W = cv.width, H = cv.height, r = view.r, left = view.c[0] * r - W / 2, top = view.c[1] * r / 2 - H / 2;
      two.globalAlpha = 1; two.fillStyle = "#101316"; two.fillRect(0, 0, W, H); two.imageSmoothingEnabled = true; two.imageSmoothingQuality = "high";
      [[0, view.style, 1], view.pol && base.pol ? [1, "pol", D.polalpha] : null].forEach(function (a) {
        if (!a) return;
        var k = a[0], whole = (base[a[1]] || base.phys).im, l = Math.max(1, Math.min(levelOf(a[1]), Math.ceil(Math.log(r / BASE) / Math.LN2 - 0.3))), nx = 2 << l, ny = 1 << l, w = r / nx; two.globalAlpha = a[2];
        for (var y = Math.max(0, Math.floor(top / w)); y < ny && y * w < top + H; y++) for (var x = Math.floor(left / w); x * w < left + W; x++) {
          var x0 = Math.round(x * w - left), x1 = Math.round((x + 1) * w - left), y0 = Math.round(y * w - top), y1 = Math.round((y + 1) * w - top), tx = ((x % nx) + nx) % nx, ty = y, i = l, s = SIZE, ox = 0, oy = 0, t = null;
          for (; i > 0; i--) { t = grids[k][i] && grids[k][i][ty * (2 << i) + tx]; if (t) break; s /= 2; ox = (ox + (tx & 1) * SIZE) / 2; oy = (oy + (ty & 1) * SIZE) / 2; tx >>= 1; ty >>= 1; }
          if (t) two.drawImage(t.im, EDGE + ox, EDGE + oy, s, s, x0, y0, x1 - x0, y1 - y0);
          else { var z = whole.naturalWidth / nx; two.drawImage(whole, (((x % nx) + nx) % nx) * z, y * z, z, z, x0, y0, x1 - x0, y1 - y0); }
        }
      });
      two.globalAlpha = 1;
    }

    /* ---- what the page uses ---- */
    function dress() {
      Object.keys(base).forEach(function (k) { if (gl && base[k] instanceof WebGLTexture) gl.deleteTexture(base[k]); }); base = {};
      Object.keys(pics).forEach(function (k) { base[k] = gl ? whole(pics[k]) : sheets(pics[k]); }); shown = ""; job = null;
    }
    /* the memory of a graphics processor can go at any time: a laptop changes to another one, a driver restarts, a window moves to a screen on another card */
    cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); });
    cv.addEventListener("webglcontextrestored", function () { try { build(); if (D) dress(); } catch (x) { /* the next planet tries again */ } hooks.wake(); });
    cv.addEventListener("contextrestored", function () { shown = lastKey = ""; hooks.wake(); });
    var api = {
      /* the pixels of the canvas for a size of the page: those of the screen, or fewer on a large screen */
      fit: function (w, h, dw, dh) {
        var r = window.devicePixelRatio || 1, want = Math.max(q.least, Math.min(r, q.dpr)), whole = want === r && dw;
        var a = whole ? dw : w * want, b = whole ? dh : h * want, k = Math.min(1, Math.sqrt(q.most / (a * b)), side / a, side / b);
        var box = [Math.max(1, Math.round(a * k)), Math.max(1, Math.round(b * k))]; if (cv.width !== box[0] || cv.height !== box[1]) { cv.width = box[0]; cv.height = box[1]; shown = ""; }
      },
      quality: function (name) { q = QUALITY[name] || QUALITY.high; memory(); shown = ""; hooks.wake(); },
      show: function (name, data, images) { planet = name; D = data; pics = images; tiles = {}; queue = []; slots = slots.map(function (a) { return a.map(function () { return null; }); }); stamp++; dress(); },
      clear: function () { D = null; queue = []; job = null; shown = ""; if (gl && !gl.isContextLost()) { gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(16 / 255, 19 / 255, 22 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); } else if (two) { two.fillStyle = "#101316"; two.fillRect(0, 0, cv.width, cv.height); } },
      draw: draw,
      /* how long the graphics processor takes for one picture, in milliseconds; reading a pixel back makes it finish */
      time: function (view) {
        if (!gl || !D || gl.isContextLost()) return 0;
        var px = new Uint8Array(4), t0; draw(view, performance.now(), true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        t0 = performance.now(); for (var i = 0; i < 3; i++) { draw(view, performance.now(), true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / 3;
      },
      coarse: function () { return gl ? 0 : coarse; },
      settled: function () { return busy === 0 && !queue.length && (!!gl || !D || (!job && (!shown || shown.indexOf("/") > 0))) && Object.keys(tiles).every(function (k) { return tiles[k].state === "ready"; }); }
    };
    try { if (!build()) gl = null; } catch (e) { gl = null; if (window.console) console.warn(e.message); }
    if (!gl) two = cv.getContext("2d", { alpha: false });
    if (!gl && !two) {        /* the first attempt took the canvas, so a fresh one replaces it */
      var fresh = cv.cloneNode(false); cv.parentNode.replaceChild(fresh, cv); cv = fresh; two = cv.getContext("2d", { alpha: false }); api.canvas = fresh;
    }
    if (!gl) {
      memory();
      /* why: WebGL is off, or it runs without a graphics processor */
      try { var probe = document.createElement("canvas").getContext("webgl2"); api.why = probe ? "slow" : "off"; if (probe && probe.getExtension("WEBGL_lose_context")) probe.getExtension("WEBGL_lose_context").loseContext(); } catch (e) { api.why = "off"; }
    }
    api.canvas = cv; api.soft = !gl; api.blind = !gl && !readable();        /* blind: only the flat map can be drawn */
    return api;
  };
})();
