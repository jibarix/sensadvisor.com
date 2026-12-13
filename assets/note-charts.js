// Market Notes charts: a hover/tap box and a "Show the numbers" table, built only from
// the <title> labels each chart already carries. Nothing is computed or added to the data.
// Loaded after </article>, so the reviewed article text (and its certificate hash) is untouched.
// If this script fails, the charts keep their native <title> tooltips.
(function () {
  'use strict';
  var SVGNS = 'http://www.w3.org/2000/svg';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  // Charts whose labels describe something other than the plotted value: point the button
  // at the note's own table instead of building one.
  var USE_TABLE = [
    { figure: /^Figure 1\. How much smaller the chosen model's average miss/, table: /^Table 1\. /, name: 'Table 1' }
  ];
  var NUM = /^[-+\u2212]?\d[\d.,]*%?$/;

  var css =
    '.nc-tip{position:fixed;z-index:60;max-width:300px;padding:8px 10px;' +
    'background:var(--paper);color:var(--ink);border:1px solid var(--rule);box-shadow:0 2px 10px rgba(0,0,0,.15);' +
    'font:12.5px/1.45 var(--sans);display:none}' +
    '.nc-tip.on{display:block}.nc-tip b{display:block;font:600 12px var(--mono);margin-bottom:2px}' +
    '.nc-tip .nc-n{color:var(--dim);font-size:11.5px;margin-top:2px}' +
    '.chart .nc-t{cursor:pointer}' +
    '.chart .nc-t.nc-on[fill=transparent]{fill:var(--rule);fill-opacity:.55}' +
    '.chart .nc-t.nc-on:not([fill=transparent]){stroke:var(--ink);stroke-width:1.5}' +
    '.nc-btn{font:11px var(--mono);letter-spacing:.04em;text-transform:uppercase;background:none;' +
    'border:1px solid var(--rule);color:var(--ink);padding:5px 10px;margin-top:10px;cursor:pointer}' +
    '.nc-btn:focus-visible{outline:2px solid var(--ink);outline-offset:2px}' +
    '.nc-box{margin-top:10px;max-height:380px;overflow:auto;max-width:720px}' +
    '.nc-box:focus-visible,.nc-target .scroll:focus-visible{outline:2px solid var(--ink);outline-offset:2px}' +
    '.nc-target{scroll-margin-top:100px}' +
    '.nc-tbl{border-collapse:collapse;font:12.5px var(--sans);width:100%}' +
    '.nc-tbl th{font:11px var(--mono);letter-spacing:.04em;color:var(--dim);font-weight:400;position:sticky;top:0;background:var(--paper)}' +
    '.nc-tbl tbody th{font:inherit;color:var(--ink);position:static;text-align:left}' +
    '.nc-tbl th,.nc-tbl td{padding:4px 12px 4px 0;border-bottom:1px solid var(--rule);text-align:right;vertical-align:top}' +
    '.nc-tbl th:first-child,.nc-tbl td:first-child,.nc-tbl td.nc-l{text-align:left}' +
    '.nc-tbl td.nc-n{color:var(--dim);text-align:left;font-size:11.5px}' +
    '.nc-foot{font:11px var(--mono);color:var(--dim);margin-top:6px}' +
    '@media print{.nc-tip,.nc-btn,.nc-box{display:none!important}}';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function xOf(m) { return parseFloat(m.getAttribute('x') || m.getAttribute('cx') || '0'); }

  // "label: rest (note)" -> {label, rest, note}
  function split(t) {
    var note = '', m = t.match(/^([\s\S]*?)\s*\(([^()]*)\)\s*$/);
    if (m) { t = m[1]; note = m[2]; }
    var i = t.indexOf(': ');
    if (i < 0) return { label: t, rest: '', note: note };
    return { label: t.slice(0, i), rest: t.slice(i + 2), note: note };
  }
  function pairs(rest) {
    var out = [], parts = rest.split(', ');
    for (var i = 0; i < parts.length; i++) {
      var q = parts[i].match(/^([^\d;]*[^\d;\s])\s+([-+\u2212]?\d[\d.,]*%?)$/);
      if (!q) return null;
      out.push([q[1], q[2]]);
    }
    return out;
  }

  // Figure 2 of the EPS note labels months by initial (J, F, M...). Spell them out when each
  // group has exactly 12 marks whose initials, left to right, read JFMAMJJASOND.
  function spellMonths(items) {
    var groups = {}, ok = true;
    items.forEach(function (it) {
      var m = it.p.label.match(/^([JFMASOND]), (.+)$/);
      if (!m) { ok = false; return; }
      (groups[m[2]] = groups[m[2]] || []).push(it);
    });
    if (!ok) return;
    Object.keys(groups).forEach(function (k) {
      var g = groups[k].slice().sort(function (a, b) { return xOf(a.mark) - xOf(b.mark); });
      if (g.length !== 12 || g.map(function (it) { return it.p.label[0]; }).join('') !== 'JFMAMJJASOND') return;
      g.forEach(function (it, i) { it.p.label = MONTHS[i] + ', ' + k; });
    });
  }

  function init() {
    var st = el('style'); st.textContent = css; document.head.appendChild(st);
    var tip = el('div', 'nc-tip'); tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip);
    var on = [], cur = null, timer = 0, pinned = false;

    function hide() {
      clearTimeout(timer);
      cur = null; pinned = false;
      tip.classList.remove('on');
      on.forEach(function (m) { m.classList.remove('nc-on'); });
      on = [];
    }
    // Leaving a mark waits a moment so the pointer can move onto the box to read it.
    // A click pins the box: it then stays put until Escape, a click elsewhere or a scroll.
    function hideSoon() { if (!pinned) { clearTimeout(timer); timer = setTimeout(hide, 300); } }
    tip.addEventListener('pointerenter', function () { clearTimeout(timer); });
    tip.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideSoon(); });
    tip.addEventListener('click', function (e) { e.stopPropagation(); });
    function show(group, x, y) {
      hide();
      cur = group;
      on = group.marks;
      on.forEach(function (m) { m.classList.add('nc-on'); });
      tip.textContent = '';
      tip.appendChild(el('b', null, group.head));
      group.lines.forEach(function (l) { tip.appendChild(el('div', null, l)); });
      if (group.note) tip.appendChild(el('div', 'nc-n', group.note));
      tip.classList.add('on');
      var w = tip.offsetWidth, h = tip.offsetHeight, left = x + 14, top = y - h - 12;
      if (left + w > innerWidth - 8) left = x - w - 14;
      if (top < 8) top = y + 16;
      tip.style.left = Math.max(8, left) + 'px';
      tip.style.top = Math.min(top, innerHeight - h - 8) + 'px';
    }

    function enhance(svg) {
      var fig = svg.closest('figure');
      var marks = Array.prototype.filter.call(svg.querySelectorAll('title'), function (t) {
        return t.parentNode !== svg;
      }).map(function (t) { return t.parentNode; });
      if (!fig || !marks.length) return;

      var items = marks.map(function (m) {
        return { mark: m, text: m.querySelector('title').textContent.trim(), p: null };
      });
      items.forEach(function (it) { it.p = split(it.text); });

      // Mode: "series" when every label is "period, series: number"; "pairs" when every
      // rest reads "name number, name number"; otherwise "text" (shown as written).
      var mode = items.every(function (it) { return NUM.test(it.p.rest) && !it.p.note; }) ? 'series'
        : items.every(function (it) { return it.p.rest && pairs(it.p.rest); }) ? 'pairs' : 'text';
      if (mode === 'pairs') spellMonths(items);

      var groups = [], byKey = {};
      items.forEach(function (it) {
        var key, g, line;
        if (mode === 'series') {
          var c = it.p.label.indexOf(', ');
          key = c < 0 ? it.p.label : it.p.label.slice(0, c);
          it.series = c < 0 ? 'Value' : it.p.label.slice(c + 2);
          line = it.series + ': ' + it.p.rest;
        } else if (mode === 'pairs') {
          key = it.p.label;
          it.pairs = pairs(it.p.rest);
          line = null;
        } else {
          key = it.p.label;
          line = it.p.rest;
        }
        g = byKey[key];
        if (!g) { g = byKey[key] = { head: key, marks: [], lines: [], note: it.p.note, items: [] }; groups.push(g); }
        g.marks.push(it.mark); g.items.push(it);
        if (line) g.lines.push(line);
        if (it.pairs) it.pairs.forEach(function (q) { g.lines.push(q[0] + ': ' + q[1]); });
      });

      // Interaction. Native titles are removed only now, once the replacement is ready.
      // Hit areas of neighbouring points can overlap (GAAP Figure 1: about 3 units apart,
      // radius 6), so the group comes from the mark whose centre is nearest the pointer,
      // among the marks under it, not from whichever mark was painted last.
      var all = [];
      groups.forEach(function (g) { g.marks.forEach(function (m) { m.ncGroup = g; all.push(m); }); });
      function pick(e) {
        var best = null, bd = Infinity;
        all.forEach(function (m) {
          var r = m.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
          var dx = e.clientX - (r.left + r.right) / 2, dy = e.clientY - (r.top + r.bottom) / 2, d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = m; }
        });
        return (best || e.currentTarget).ncGroup;
      }
      all.forEach(function (m) {
        var t = m.querySelector('title'); if (t) m.removeChild(t);
        m.classList.add('nc-t');
        m.addEventListener('pointermove', function (e) {
          if (e.pointerType !== 'mouse' || pinned) return;
          var g = pick(e);
          if (g !== cur) show(g, e.clientX, e.clientY); else clearTimeout(timer);
        });
        m.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideSoon(); });
        m.addEventListener('click', function (e) {
          e.stopPropagation();
          var g = pick(e);
          if (g === cur && pinned) hide(); else { show(g, e.clientX, e.clientY); pinned = true; }
        });
      });

      // "Show the numbers"
      var cap = fig.querySelector('figcaption'), capText = cap ? cap.textContent.trim() : '';
      var btn = el('button', 'nc-btn'); btn.type = 'button';
      for (var i = 0; i < USE_TABLE.length; i++) {
        if (!USE_TABLE[i].figure.test(capText)) continue;
        var rule = USE_TABLE[i], target = null;
        document.querySelectorAll('figcaption').forEach(function (fc) {
          if (!target && rule.table.test(fc.textContent.trim())) target = fc.closest('figure');
        });
        if (!target) return;
        // The chart's labels give the raw misses without their unit; show the table's own row
        // (every column, with its header) instead, and keep the label if no row matches.
        var heads = Array.prototype.map.call(target.querySelectorAll('thead th'), function (c) { return c.textContent.trim(); });
        Array.prototype.forEach.call(target.querySelectorAll('tbody tr'), function (tr) {
          var cells = Array.prototype.map.call(tr.cells, function (c) { return c.textContent.trim(); });
          var g = byKey[cells[0]];
          if (!g || cells.length !== heads.length) return;
          g.lines = []; g.note = '';
          for (var j = 1; j < cells.length; j++) if (cells[j]) g.lines.push(heads[j] + ': ' + cells[j]);
        });
        target.classList.add('nc-target');
        // Let keyboard readers scroll a wide table sideways on narrow screens.
        Array.prototype.forEach.call(target.querySelectorAll('.scroll'), function (sc) {
          if (sc.hasAttribute('tabindex')) return;
          sc.tabIndex = 0;
          sc.setAttribute('role', 'region');
          sc.setAttribute('aria-label', rule.name);
        });
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        btn.textContent = 'The numbers: ' + rule.name;
        btn.addEventListener('click', function () {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        fig.appendChild(btn);
        return;
      }

      var box = el('div', 'nc-box'); box.hidden = true;
      box.id = 'nc-' + Math.random().toString(36).slice(2, 9);
      var figName = (capText.match(/^(Figure \d+)\./) || [])[1];
      box.tabIndex = 0;
      box.setAttribute('role', 'region');
      box.setAttribute('aria-label', 'The numbers' + (figName ? ' for ' + figName : ''));
      var tbl = el('table', 'nc-tbl'), hr = tbl.createTHead().insertRow(), tb = tbl.createTBody();
      function th(t) { var c = el('th', null, t); c.scope = 'col'; hr.appendChild(c); }
      function rowHead(r, t) { var c = el('th', null, t); c.scope = 'row'; r.appendChild(c); }
      var hasNote = groups.some(function (g) { return g.note; });
      if (mode === 'series') {
        var cols = [];
        items.forEach(function (it) { if (cols.indexOf(it.series) < 0) cols.push(it.series); });
        th(''); cols.forEach(th);
        groups.forEach(function (g) {
          var r = tb.insertRow(); rowHead(r, g.head);
          cols.forEach(function (c) {
            var hit = g.items.filter(function (it) { return it.series === c; });
            r.insertCell().textContent = hit.length ? hit.map(function (it) { return it.p.rest; }).join(' / ') : '\u2014';
          });
        });
      } else if (mode === 'pairs') {
        var keys = [];
        items.forEach(function (it) { it.pairs.forEach(function (q) { if (keys.indexOf(q[0]) < 0) keys.push(q[0]); }); });
        th(''); keys.forEach(th); if (hasNote) th('');
        groups.forEach(function (g) {
          var r = tb.insertRow(); rowHead(r, g.head);
          keys.forEach(function (k) {
            var v = '\u2014';
            g.items.forEach(function (it) { it.pairs.forEach(function (q) { if (q[0] === k) v = q[1]; }); });
            r.insertCell().textContent = v;
          });
          if (hasNote) { var c = r.insertCell(); c.className = 'nc-n'; c.textContent = g.note || ''; }
        });
      } else {
        groups.forEach(function (g) {
          g.items.forEach(function (it) {
            var r = tb.insertRow(); rowHead(r, it.p.label);
            var c = r.insertCell(); c.className = 'nc-l';
            c.textContent = it.p.rest + (it.p.note ? ' (' + it.p.note + ')' : '');
          });
        });
        hr.parentNode.removeChild(hr);
      }
      box.appendChild(tbl);
      box.appendChild(el('div', 'nc-foot', 'Values as labelled in the chart. Points without a label are not listed; see the caption.'));
      btn.textContent = 'Show the numbers';
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', box.id);
      btn.addEventListener('click', function () {
        box.hidden = !box.hidden;
        btn.setAttribute('aria-expanded', String(!box.hidden));
        btn.textContent = box.hidden ? 'Show the numbers' : 'Hide the numbers';
      });
      fig.appendChild(btn);
      fig.appendChild(box);
    }

    document.querySelectorAll('article figure svg.chart').forEach(function (svg) {
      try { enhance(svg); } catch (err) { if (window.console) console.warn('note-charts:', err); }
    });
    document.addEventListener('click', hide);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    addEventListener('scroll', hide, { passive: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
