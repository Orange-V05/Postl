/*
 * meridian-probe.js — spec 023, Step 0. Measures what Meridian costs and what it hides.
 *
 * Plain browser JS, not bundled. Paste the whole file into the page (Claude Browser
 * JavaScript tool, or the DevTools console). It defines window.meridianProbe and
 * changes nothing in the app. Every run removes its own listeners, observers, timers
 * and frames when it ends, gives the scroll position back, and stops by a hard deadline.
 *
 *   await meridianProbe.all()          check + scrollRun + rulerOverlap, about 15 s
 *   await meridianProbe.check()        { visible, hidden, focused, idleHz, valid, reasons, ... }
 *   await meridianProbe.scrollRun({ pxPerSec: 1200, ms: 4000 })
 *   await meridianProbe.rulerOverlap({ pxPerSec: 1200, ms: 2000 })
 *   meridianProbe.settleRun()          then wheel/touch scroll with the computer tool, then
 *   await meridianProbe.result()       wheel-to-95%, motion settle, overshoot
 *   meridianProbe.hiddenOnScreen({ ms: 6000 })   then route change / tab switch, then
 *   await meridianProbe.result()       longest time any on-screen text was not legible
 *
 * A run is invalid when the page is hidden or idle rAF is under 50 Hz (Chrome pauses
 * rAF in hidden panes). Invalid runs return { valid: false, reasons } and no numbers.
 * Results are plain JSON-safe objects; JSON.stringify(...) them for the report.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var MIN_HZ = 50;
  var TEXT_SEL = 'h1,h2,h3,h4,p,li,label,button,[role=tab],figcaption';
  var CONTROL_SEL = 'button,select,input,textarea,[role=combobox],[role=tab],[role=button]';
  var SKIP_SEL = 'script,style,noscript,template,canvas,svg';

  // ── pure helpers (unit-tested in scripts/meridian-probe.test.ts) ─────────

  function round(n, d) {
    if (n == null || !isFinite(n)) return null;
    var f = Math.pow(10, d == null ? 1 : d);
    return Math.round(n * f) / f;
  }

  /** Linear-interpolated percentile of an ascending array; p in [0, 1]. */
  function percentile(sorted, p) {
    if (!sorted.length) return null;
    if (sorted.length === 1) return sorted[0];
    var idx = (sorted.length - 1) * Math.min(1, Math.max(0, p));
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  /** count / median / p95 / max / mean of the finite values, rounded to 0.1. */
  function stats(values) {
    var v = (values || []).filter(function (x) { return typeof x === 'number' && isFinite(x); });
    v.sort(function (a, b) { return a - b; });
    if (!v.length) return { count: 0, median: null, p95: null, max: null, mean: null };
    var sum = v.reduce(function (a, b) { return a + b; }, 0);
    return {
      count: v.length,
      median: round(percentile(v, 0.5)),
      p95: round(percentile(v, 0.95)),
      max: round(v[v.length - 1]),
      mean: round(sum / v.length)
    };
  }

  /** Percentage of frame intervals longer than 1.5x the idle frame period. */
  function droppedShare(intervals, idlePeriodMs) {
    if (!intervals || !intervals.length || !(idlePeriodMs > 0)) return null;
    var limit = idlePeriodMs * 1.5;
    var n = intervals.filter(function (x) { return x > limit; }).length;
    return round((n / intervals.length) * 100);
  }

  /** Spec 023: invalid if the page is not visible or idle rAF is under 50 Hz. */
  function validity(c) {
    var reasons = [];
    if (!c || c.visible !== 'visible' || c.hidden === true) reasons.push('page not visible (document.hidden): bring the tab to the front and click inside the page');
    if (!c || !(c.idleHz >= MIN_HZ)) reasons.push('idle rAF ' + (c && c.idleHz != null ? c.idleHz : '?') + ' Hz < ' + MIN_HZ + ' Hz');
    return { valid: reasons.length === 0, reasons: reasons };
  }

  /** True when a computed clip-path hides nothing: 'none', '', or an all-zero inset(). */
  function clipIsOpen(v) {
    if (!v || v === 'none') return true;
    var m = /^inset\(([^)]*)\)$/.exec(String(v).trim());
    if (!m) return false;
    var parts = m[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
    return parts.every(function (p) { return parseFloat(p) === 0; });
  }

  /**
   * Settle metrics from per-frame samples [{ t, y, tops: (number|null)[] }].
   * inputT: timestamp of the first wheel/touch/key input, if seen.
   */
  function settleMetrics(samples, inputT, eps, stillFrames) {
    eps = eps == null ? 0.5 : eps;
    stillFrames = stillFrames == null ? 3 : stillFrames;
    var n = samples ? samples.length : 0;
    if (n < 2) return { moved: false };
    var y0 = samples[0].y, yF = samples[n - 1].y, dist = yF - y0;
    var iFirst = -1, iStop = -1, k;
    for (k = 1; k < n; k++) {
      if (samples[k].y !== samples[k - 1].y) { if (iFirst < 0) iFirst = k; iStop = k; }
    }
    if (iFirst < 0 || dist === 0) return { moved: false };
    var t0 = samples[iFirst].t;
    if (typeof inputT === 'number' && isFinite(inputT) && inputT <= t0) t0 = inputT;
    var t95 = null;
    for (k = iFirst; k < n; k++) {
      if ((samples[k].y - y0) / dist >= 0.95) { t95 = samples[k].t; break; }
    }
    var lastMove = iStop;
    for (k = 1; k < n; k++) {
      var a = samples[k - 1].tops || [], b = samples[k].tops || [];
      for (var j = 0; j < b.length; j++) {
        if (a[j] == null || b[j] == null) continue;
        if (Math.abs(b[j] - a[j]) >= eps) { if (k > lastMove) lastMove = k; break; }
      }
    }
    function overshootOf(series) {
      var s = series.filter(function (x) { return x != null; });
      if (s.length < 2) return 0;
      var fin = s[s.length - 1], dir = Math.sign(fin - s[0]), worst = 0;
      if (dir === 0) return 0;
      for (var i = 0; i < s.length; i++) worst = Math.max(worst, dir * (s[i] - fin));
      return worst;
    }
    var over = overshootOf(samples.map(function (s) { return s.y; }));
    var width = samples[0].tops ? samples[0].tops.length : 0;
    for (var e = 0; e < width; e++) {
      over = Math.max(over, overshootOf(samples.map(function (s) { return s.tops ? s.tops[e] : null; })));
    }
    return {
      moved: true,
      distancePx: round(dist),
      wheelTo95Ms: t95 == null ? null : round(t95 - t0),
      scrollDurationMs: round(samples[iStop].t - t0),
      motionSettleMs: round(Math.max(0, samples[lastMove].t - samples[iStop].t)),
      settled: n - 1 - lastMove >= stillFrames,
      overshootPx: round(over)
    };
  }

  /**
   * Non-transparent canvas pixels that fall inside any box (CSS px, padded).
   * data: RGBA bytes for a cw x ch device-pixel region whose top-left is CSS (ox, oy);
   * scale: device pixels per CSS pixel. boxes: [{ left, top, right, bottom, label }].
   */
  function countOverlap(data, cw, ch, scale, ox, oy, boxes, pad) {
    pad = pad == null ? 4 : pad;
    var painted = 0, pixels = 0, hits = {};
    var bx = (boxes || []).map(function (b) {
      return { l: b.left - pad, t: b.top - pad, r: b.right + pad, b: b.bottom + pad, label: b.label || '?' };
    });
    for (var j = 0; j < ch; j++) {
      var y = oy + (j + 0.5) / scale;
      for (var i = 0; i < cw; i++) {
        if (data[(j * cw + i) * 4 + 3] === 0) continue;
        painted++;
        var x = ox + (i + 0.5) / scale;
        for (var q = 0; q < bx.length; q++) {
          var B = bx[q];
          if (x >= B.l && x < B.r && y >= B.t && y < B.b) { pixels++; hits[B.label] = (hits[B.label] || 0) + 1; break; }
        }
      }
    }
    var top = Object.keys(hits).map(function (k) { return { element: k, pixels: hits[k] }; })
      .sort(function (a, b) { return b.pixels - a.pixels; }).slice(0, 5);
    return { painted: painted, pixels: pixels, hits: top };
  }

  var internals = {
    percentile: percentile, stats: stats, droppedShare: droppedShare, validity: validity,
    clipIsOpen: clipIsOpen, settleMetrics: settleMetrics, countOverlap: countOverlap, round: round
  };

  if (!root || typeof root.document === 'undefined') {
    if (root) root.meridianProbe = { version: VERSION, _internals: internals };
    return;
  }

  // ── DOM helpers ────────────────────────────────────────────────────────

  var doc = root.document;
  var now = function () { return root.performance.now(); };

  /** Tracks every listener, observer, timer and frame of one run; dispose() undoes them all. */
  function makeScope() {
    var undo = [];
    var dead = false;
    return {
      get dead() { return dead; },
      add: function (fn) { undo.push(fn); },
      timeout: function (fn, ms) {
        var id = root.setTimeout(function () { if (!dead) fn(); }, ms);
        undo.push(function () { root.clearTimeout(id); });
      },
      frame: function (fn) {
        if (dead) return;
        if (typeof root.requestAnimationFrame !== 'function') { this.timeout(function () { fn(now()); }, 16); return; }
        var id = root.requestAnimationFrame(function (t) { if (!dead) fn(t); });
        undo.push(function () { root.cancelAnimationFrame(id); });
      },
      listen: function (target, type, fn, opts) {
        target.addEventListener(type, fn, opts);
        undo.push(function () { target.removeEventListener(type, fn, opts); });
      },
      dispose: function () {
        dead = true;
        while (undo.length) { try { undo.pop()(); } catch (e) { /* keep cleaning */ } }
      }
    };
  }

  var busy = null;       // name of the run in progress
  var lastResult = null; // promise of the latest started recording

  /** Runs fn(scope) once at a time, with a hard deadline; always disposes the scope. */
  function guarded(name, deadlineMs, fn) {
    if (busy) return Promise.resolve({ error: 'busy: ' + busy + ' is still running; await meridianProbe.result() first' });
    busy = name;
    var scope = makeScope();
    var timer;
    var deadline = new Promise(function (resolve) {
      timer = root.setTimeout(function () { resolve({ error: name + ' hit its ' + deadlineMs + ' ms deadline', valid: false }); }, deadlineMs);
    });
    var work = Promise.resolve().then(function () { return fn(scope); }).catch(function (e) {
      return { error: name + ' failed: ' + (e && e.message ? e.message : String(e)), valid: false };
    });
    return Promise.race([work, deadline]).then(function (r) {
      root.clearTimeout(timer);
      scope.dispose();
      busy = null;
      return r;
    });
  }

  function wait(scope, ms) { return new Promise(function (r) { scope.timeout(r, ms); }); }
  function frames(scope, n) {
    return new Promise(function (r) {
      var left = n;
      var tick = function () { if (--left <= 0) r(); else scope.frame(tick); };
      scope.frame(tick);
      scope.timeout(r, 100 * n + 200); // rAF may be paused; never hang
    });
  }

  function scrollMax() {
    var se = doc.scrollingElement || doc.documentElement;
    return Math.max(0, se.scrollHeight - root.innerHeight);
  }
  function scrollToY(y) {
    try { root.scrollTo({ top: y, left: root.scrollX, behavior: 'instant' }); } catch (e) { root.scrollTo(root.scrollX, y); }
  }

  function describe(el) {
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var t = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return t ? s + ' "' + t + '"' : s;
  }

  function hasOwnText(el) {
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    }
    return false;
  }

  /** Text-bearing elements: the spec's selector list plus any element with its own text. */
  function collectText(scope) {
    var set = new Set();
    var base = scope || doc.body;
    if (!base) return [];
    base.querySelectorAll(TEXT_SEL).forEach(function (el) { set.add(el); });
    var walker = doc.createTreeWalker(base, 1 /* SHOW_ELEMENT */);
    for (var el = walker.currentNode; el; el = walker.nextNode()) {
      if (el.nodeType === 1 && hasOwnText(el)) set.add(el);
    }
    var out = [];
    set.forEach(function (el) {
      if (el.closest(SKIP_SEL)) return;
      // Decoded headings are split into .mrd-w/.mrd-c spans: measure the heading itself.
      var split = el.closest('[data-mrd-split]');
      if (split && split !== el) { el = split; }
      if (el.closest('.mrd-cv')) return;
      out.push(el);
    });
    return Array.from(new Set(out));
  }

  function measurable(el) {
    if (!el.isConnected) return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 2 && r.height <= 2) return false; // sr-only and empty
    var cs = root.getComputedStyle(el);
    return cs.display !== 'none';
  }

  function inViewport(r) { return r.bottom > 0 && r.top < root.innerHeight && r.right > 0 && r.left < root.innerWidth && r.width > 0 && r.height > 0; }

  /** Spec 023 "legible": effective opacity >= 0.8, no clip-path up the tree, no .mrd-c inside. */
  function legible(el) {
    if (!el.isConnected) return false;
    var op = 1;
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = root.getComputedStyle(e);
      if (e === el && cs.visibility === 'hidden') return false;
      op *= parseFloat(cs.opacity);
      if (!clipIsOpen(cs.clipPath)) return false;
      if (op < 0.8) return false;
    }
    return !el.querySelector('.mrd-c');
  }

  function meridianInfo() {
    return {
      hudCanvas: !!doc.querySelector('canvas.mrd-hud'),
      splitHeadings: doc.querySelectorAll('[data-mrd-split]').length,
      decodeSpans: doc.querySelectorAll('.mrd-c').length
    };
  }

  // ── check() ────────────────────────────────────────────────────────────

  function measureIdle(scope) {
    return new Promise(function (resolve) {
      var count = 0, t0 = null, last = null, start = now();
      var tick = function (t) {
        if (t0 === null) t0 = t; else count++;
        last = t;
        if (t - t0 >= 1000) resolve({ frames: count, span: t - t0 });
        else scope.frame(tick);
      };
      scope.frame(tick);
      scope.timeout(function () {
        resolve({ frames: count, span: t0 === null || last === t0 ? now() - start : last - t0 });
      }, 1500);
    });
  }

  function checkWith(scope) {
    return measureIdle(scope).then(function (m) {
      var hz = m.span > 0 ? (m.frames * 1000) / m.span : 0;
      var c = {
        visible: doc.visibilityState,
        hidden: doc.hidden,
        focused: typeof doc.hasFocus === 'function' ? doc.hasFocus() : null,
        idleHz: round(hz),
        idlePeriodMs: hz > 0 ? round(1000 / hz, 2) : null,
        dpr: root.devicePixelRatio || 1,
        vw: root.innerWidth,
        vh: root.innerHeight,
        reducedMotion: !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches),
        path: root.location ? root.location.pathname : null,
        scrollY: Math.round(root.scrollY),
        scrollMax: Math.round(scrollMax()),
        meridian: meridianInfo()
      };
      var v = validity(c);
      c.valid = v.valid;
      c.reasons = v.reasons;
      return c;
    });
  }

  function check() { return guarded('check', 4000, checkWith); }

  // ── scripted scroll (shared by scrollRun and rulerOverlap) ─────────────

  /** Scrolls down at pxPerSec for up to ms (or to the bottom), then back up; onFrame(t, dt) each frame. */
  function drive(scope, pxPerSec, ms, onFrame) {
    return new Promise(function (resolve) {
      var max = scrollMax(), pos = 0, dir = 1, lastT = null, phaseStart = null, downMs = ms;
      scrollToY(0);
      var tick = function (t) {
        if (phaseStart === null) phaseStart = t;
        if (lastT !== null) {
          var dt = Math.min(t - lastT, 100);
          pos = Math.min(max, Math.max(0, pos + (dir * pxPerSec * dt) / 1000));
          scrollToY(Math.round(pos));
          onFrame(t, t - lastT);
        }
        lastT = t;
        var elapsed = t - phaseStart;
        if (dir === 1 && (elapsed >= ms || pos >= max)) { dir = -1; downMs = elapsed; phaseStart = t; }
        else if (dir === -1 && (elapsed >= Math.max(downMs, 1) || pos <= 0)) { resolve({ downMs: round(downMs), reachedPx: Math.round(max) }); return; }
        scope.frame(tick);
      };
      scope.frame(tick);
    });
  }

  function watchHidden(scope) {
    var flag = { hidden: doc.hidden };
    scope.listen(doc, 'visibilitychange', function () { if (doc.hidden) flag.hidden = true; });
    return flag;
  }

  // ── scrollRun() ────────────────────────────────────────────────────────

  function scrollRunWith(scope, opts, checked) {
    var pxPerSec = opts.pxPerSec || 1200, ms = opts.ms || 4000;
    var startY = root.scrollY;
    scope.add(function () { scrollToY(startY); });
    return (checked ? Promise.resolve(checked) : checkWith(scope)).then(function (c) {
      if (!c.valid) return { valid: false, reasons: c.reasons, check: c };
      var hidden = watchHidden(scope);
      scrollToY(0);
      return frames(scope, 2).then(function () {
        var els = collectText().filter(measurable);
        var initial = new Set(els.filter(function (el) { return inViewport(el.getBoundingClientRect()); }));
        var arrival = new Map(), pending = new Set(), times = [], decodeChecked = new Set();
        var decode = { checked: 0, stillSplitAt300ms: 0, examples: [] };
        var io = null;
        if (typeof root.IntersectionObserver === 'function') {
          io = new root.IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
              if (!en.isIntersecting || initial.has(en.target) || arrival.has(en.target)) return;
              arrival.set(en.target, en.time);
              pending.add(en.target);
            });
          });
          els.forEach(function (el) { if (!initial.has(el)) io.observe(el); });
          scope.add(function () { io.disconnect(); });
        }
        var longTasks = [], scrollStart = null, scrollEnd = null;
        try {
          var po = new root.PerformanceObserver(function (list) { list.getEntries().forEach(function (e) { longTasks.push(e); }); });
          po.observe({ type: 'longtask', buffered: false });
          scope.add(function () { po.disconnect(); });
        } catch (e) { longTasks = null; }

        var sweep = function (t) {
          pending.forEach(function (el) {
            var since = t - arrival.get(el);
            if (!decodeChecked.has(el) && since >= 300) {
              decodeChecked.add(el);
              if (el.matches('h1,h2,h3,h4,[data-mrd-split]') || el.querySelector('.mrd-c')) {
                decode.checked++;
                if (el.querySelector('.mrd-c')) { decode.stillSplitAt300ms++; if (decode.examples.length < 3) decode.examples.push(describe(el)); }
              }
            }
            if (legible(el)) { times.push(Math.max(0, since)); pending.delete(el); }
          });
        };

        var intervals = [];
        return drive(scope, pxPerSec, ms, function (t, dt) {
          if (scrollStart === null) scrollStart = t - dt;
          scrollEnd = t;
          intervals.push(dt);
          sweep(t);
        }).then(function (d) {
          // Let reveals that started near the end finish (up to 1.5 s), off the frame record.
          var tailEnd = now() + 1500;
          return new Promise(function (resolve) {
            var tail = function () {
              sweep(now());
              if (!pending.size || now() >= tailEnd) resolve(d); else scope.timeout(tail, 50);
            };
            tail();
          });
        }).then(function (d) {
          var end = now(), worst = [];
          var censored = 0;
          pending.forEach(function (el) { censored++; times.push(end - arrival.get(el)); if (worst.length < 3) worst.push(describe(el)); });
          if (hidden.hidden || doc.hidden) return { valid: false, reasons: ['page became hidden during the run'], check: c };
          var lt = longTasks == null ? null : longTasks.filter(function (e) { return e.startTime >= scrollStart && e.startTime <= scrollEnd; });
          var fs = stats(intervals);
          return {
            valid: true,
            pxPerSec: pxPerSec,
            downMs: d.downMs,
            scrollablePx: d.reachedPx,
            frames: {
              count: fs.count,
              medianMs: fs.median,
              p95Ms: fs.p95,
              maxMs: fs.max,
              meanMs: fs.mean,
              fpsAtMedian: fs.median ? round(1000 / fs.median) : null,
              droppedPct: droppedShare(intervals, c.idlePeriodMs),
              idlePeriodMs: c.idlePeriodMs
            },
            longTasks: lt == null ? { supported: false } : {
              supported: true,
              count: lt.length,
              totalMs: round(lt.reduce(function (a, e) { return a + e.duration; }, 0))
            },
            arrivalToLegible: (function () {
              var s = stats(times);
              return {
                count: s.count, medianMs: s.median, p95Ms: s.p95, maxMs: s.max,
                notLegibleAtEnd: censored, notLegibleExamples: worst,
                onScreenAtStart: initial.size, tracked: els.length
              };
            })(),
            decode: decode,
            check: c
          };
        });
      });
    });
  }

  function scrollRun(opts) {
    opts = opts || {};
    return guarded('scrollRun', 2 * (opts.ms || 4000) + 7000, function (scope) { return scrollRunWith(scope, opts); });
  }

  // ── rulerOverlap() ─────────────────────────────────────────────────────

  function rulerOverlapWith(scope, opts, checked) {
    var pxPerSec = opts.pxPerSec || 1200, ms = opts.ms || 2000, every = opts.every || 4;
    var canvas = doc.querySelector('canvas.mrd-hud');
    if (!canvas) return Promise.resolve({ canvas: false, pixels: 0, note: 'no Meridian HUD canvas on this page' });
    var startY = root.scrollY;
    scope.add(function () { scrollToY(startY); });
    return (checked ? Promise.resolve(checked) : checkWith(scope)).then(function (c) {
      if (!c.valid) return { valid: false, reasons: c.reasons, check: c };
      var hidden = watchHidden(scope);
      var ctx = canvas.getContext('2d');
      if (!ctx) return { canvas: true, error: 'HUD canvas has no 2d context' };
      var candidates = Array.from(new Set(collectText().concat(Array.from(doc.querySelectorAll(CONTROL_SEL)))))
        .filter(function (el) { return !el.closest('.mrd-cv'); });
      var total = { samples: 0, painted: 0, pixels: 0, pixelsOnRevealing: 0 }, hitMap = {};
      var n = 0;
      return drive(scope, pxPerSec, ms, function () {
        if (++n % every) return;
        var vw = root.innerWidth, vh = root.innerHeight;
        var scale = canvas.width / vw || 1;
        var ox = Math.max(0, vw - 160), oy = Math.max(0, vh / 2 - 200);
        var sx = Math.round(ox * scale), sy = Math.round(oy * scale);
        var cw = Math.min(canvas.width - sx, Math.round(160 * scale)), ch = Math.min(canvas.height - sy, Math.round(400 * scale));
        if (cw <= 0 || ch <= 0) return;
        var data;
        try { data = ctx.getImageData(sx, sy, cw, ch).data; } catch (e) { total.error = 'getImageData failed: ' + e.message; return; }
        var band = { left: ox - 4, top: oy - 4, right: vw + 4, bottom: oy + 400 + 4 };
        var legibleBoxes = [], revealingBoxes = [];
        candidates.forEach(function (el) {
          if (!el.isConnected) return;
          var r = el.getBoundingClientRect();
          if (r.width <= 2 || r.height <= 2 || r.right < band.left || r.left > band.right || r.bottom < band.top || r.top > band.bottom) return;
          var box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, label: describe(el) };
          (legible(el) ? legibleBoxes : revealingBoxes).push(box);
        });
        var a = countOverlap(data, cw, ch, scale, ox, oy, legibleBoxes, 4);
        var b = countOverlap(data, cw, ch, scale, ox, oy, revealingBoxes, 4);
        total.samples++;
        total.painted += a.painted;
        total.pixels += a.pixels;
        total.pixelsOnRevealing += b.pixels;
        a.hits.forEach(function (h) { hitMap[h.element] = (hitMap[h.element] || 0) + h.pixels; });
      }).then(function () {
        if (hidden.hidden || doc.hidden) return { valid: false, reasons: ['page became hidden during the run'], check: c };
        return {
          valid: true,
          canvas: true,
          band: 'right 160 px, vertical centre +/- 200 px, 4 px padding',
          samples: total.samples,
          paintedPixelsInBand: total.painted,
          pixels: total.pixels,
          pixelsOnRevealing: total.pixelsOnRevealing,
          hits: Object.keys(hitMap).map(function (k) { return { element: k, pixels: hitMap[k] }; })
            .sort(function (x, y) { return y.pixels - x.pixels; }).slice(0, 5),
          error: total.error || undefined,
          note: 'pixels are device pixels summed over samples; frame times here are not measured (getImageData stalls)'
        };
      });
    });
  }

  function rulerOverlap(opts) {
    opts = opts || {};
    return guarded('rulerOverlap', 2 * (opts.ms || 2000) + 7000, function (scope) { return rulerOverlapWith(scope, opts); });
  }

  // ── all() ──────────────────────────────────────────────────────────────

  function all(opts) {
    opts = opts || {};
    return guarded('all', 20000, function (scope) {
      return checkWith(scope).then(function (c) {
        var head = { probe: VERSION, path: c.path, vw: c.vw, vh: c.vh, dpr: c.dpr, valid: c.valid, check: c };
        if (!c.valid) { head.reasons = c.reasons; return head; }
        return scrollRunWith(scope, { pxPerSec: opts.pxPerSec || 1200, ms: opts.ms || 4000 }, c).then(function (s) {
          head.scroll = s;
          if (s.valid === false) { head.valid = false; head.reasons = s.reasons; return head; }
          return rulerOverlapWith(scope, { pxPerSec: opts.pxPerSec || 1200, ms: opts.rulerMs || 2000 }, c).then(function (r) {
            head.ruler = r;
            if (r.valid === false) { head.valid = false; head.reasons = r.reasons; }
            return head;
          });
        });
      });
    });
  }

  // ── settleRun() / hiddenOnScreen(): start now, user acts, then result() ──

  function settleRunWith(scope, opts) {
    var quietMs = opts.quietMs || 1000, waitMs = opts.waitMs || 12000;
    var hidden = watchHidden(scope);
    var vis = collectText().filter(function (el) { return measurable(el) && inViewport(el.getBoundingClientRect()); });
    vis.sort(function (a, b) { return a.getBoundingClientRect().top - b.getBoundingClientRect().top; });
    var picked = [];
    var step = Math.max(1, vis.length / 20);
    for (var i = 0; i < vis.length && picked.length < 20; i += step) picked.push(vis[Math.floor(i)]);
    var inputT = null;
    var onInput = function (e) { if (inputT === null) inputT = e.timeStamp; };
    ['wheel', 'touchstart', 'keydown'].forEach(function (type) { scope.listen(root, type, onInput, { passive: true, capture: true }); });
    var samples = [];
    var started = now();
    return new Promise(function (resolve) {
      var lastMoveT = null;
      var tick = function (t) {
        var s = { t: t, y: root.scrollY, tops: picked.map(function (el) { return el.isConnected ? el.getBoundingClientRect().top : null; }) };
        var prev = samples[samples.length - 1];
        samples.push(s);
        if (prev) {
          var moved = s.y !== prev.y || s.tops.some(function (v, j) { return v != null && prev.tops[j] != null && Math.abs(v - prev.tops[j]) >= 0.5; });
          if (moved) lastMoveT = t;
        }
        if (lastMoveT !== null && t - lastMoveT >= quietMs) { resolve(); return; }
        if (lastMoveT === null && t - started >= waitMs) { resolve(); return; }
        if (samples.length > 3000) { resolve(); return; }
        scope.frame(tick);
      };
      scope.frame(tick);
    }).then(function () {
      if (hidden.hidden || doc.hidden) return { valid: false, reasons: ['page became hidden during the run'] };
      var m = settleMetrics(samples, inputT);
      m.valid = true;
      m.sampledElements = picked.length;
      m.frames = samples.length;
      if (!m.moved) m.note = 'no scroll seen within ' + waitMs + ' ms; start settleRun(), then scroll';
      return m;
    });
  }

  function settleRun(opts) {
    opts = opts || {};
    if (busy) return { error: 'busy: ' + busy + ' is still running' };
    lastResult = guarded('settleRun', (opts.waitMs || 12000) + 8000, function (scope) { return settleRunWith(scope, opts); });
    return { recording: 'settleRun', next: 'scroll one wheel notch (or a touch flick) now, then: await meridianProbe.result()' };
  }

  function hiddenOnScreenWith(scope, opts) {
    var ms = opts.ms || 6000, every = 100;
    var since = new Map(), episodes = [];
    var start = now();
    var record = function (el, from, to, ongoing) {
      episodes.push({ ms: to - from, element: describe(el), ongoing: !!ongoing });
    };
    return new Promise(function (resolve) {
      var tick = function () {
        var t = now();
        var seen = new Set();
        collectText().forEach(function (el) {
          if (!measurable(el) || !inViewport(el.getBoundingClientRect())) return;
          seen.add(el);
          var ok = legible(el);
          if (!ok && !since.has(el)) since.set(el, t);
          else if (ok && since.has(el)) { record(el, since.get(el), t); since.delete(el); }
        });
        since.forEach(function (from, el) {
          if (!seen.has(el)) { record(el, from, t); since.delete(el); } // removed or scrolled away
        });
        if (t - start >= ms) {
          since.forEach(function (from, el) { record(el, from, t, true); });
          since.clear();
          resolve();
          return;
        }
        scope.timeout(tick, every); // timers, not rAF: keeps measuring in a background pane
      };
      tick();
    }).then(function () {
      episodes.sort(function (a, b) { return b.ms - a.ms; });
      return {
        action: opts.action || null,
        watchedMs: ms,
        resolutionMs: every,
        longestMs: episodes.length ? round(episodes[0].ms) : 0,
        episodes: episodes.length,
        stillHiddenAtEnd: episodes.filter(function (e) { return e.ongoing; }).length,
        worst: episodes.slice(0, 5).map(function (e) { return { ms: round(e.ms), element: e.element, ongoing: e.ongoing }; }),
        documentHidden: doc.hidden,
        note: 'measured from when hiddenOnScreen() started; after a reload, paste the probe at once and start it'
      };
    });
  }

  function hiddenOnScreen(opts) {
    opts = opts || {};
    if (busy) return { error: 'busy: ' + busy + ' is still running' };
    lastResult = guarded('hiddenOnScreen', (opts.ms || 6000) + 4000, function (scope) { return hiddenOnScreenWith(scope, opts); });
    return { recording: 'hiddenOnScreen', next: 'do the action now (route change, tab switch), then: await meridianProbe.result()' };
  }

  function result() {
    return lastResult || Promise.resolve({ error: 'nothing recording; call settleRun() or hiddenOnScreen() first' });
  }

  root.meridianProbe = {
    version: VERSION,
    check: check,
    scrollRun: scrollRun,
    rulerOverlap: rulerOverlap,
    settleRun: settleRun,
    hiddenOnScreen: hiddenOnScreen,
    result: result,
    all: all,
    _internals: internals
  };
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : null);

// Pasted into a page, the last value is this line: proof the probe is loaded.
'meridianProbe ready: await meridianProbe.all()';
