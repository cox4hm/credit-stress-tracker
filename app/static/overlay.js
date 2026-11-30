/* Then and now: 2006–2009 (gray) under the latest 48 months (amber), one small chart per indicator. */
"use strict";

window.Overlay = (() => {
  const { el, svg, fmt, fmtChange, unitSuffix, monthName, getJSON } = CST;
  const W = 260, H = 120, PAD = { l: 34, r: 10, t: 10, b: 20 };
  const LEHMAN = 32; // Sep 2008 is month 33 of Jan 2006 – Dec 2009

  function addMonths(iso, n) {
    const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + n;
    const d = new Date(Date.UTC(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1));
    return d.toISOString().slice(0, 7);
  }

  function ticks(lo, hi) {
    const span = hi - lo || 1;
    const raw = span / 3;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
    return out;
  }

  function path(values, x, y) {
    let d = "", pen = false;
    values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      d += (pen ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1);
      pen = true;
    });
    return d;
  }

  function lastIndex(vals) {
    for (let i = vals.length - 1; i >= 0; i--) if (vals[i] !== null) return i;
    return -1;
  }

  function panel(s) {
    const all = [...s.then, ...s.now].filter((v) => v !== null).map(Number);
    const card = el("figure", { class: "ov-panel" });
    const title = el("figcaption");
    title.append(el("a", { href: `/indicator/${s.code}` }, s.label.replace(/ \(.*\)$/, "")),
                 el("span", { class: "muted small" }, s.measure === "yoy_pct" ? " % change over a year" : s.unit === "percent" ? " %" : ""));
    card.append(title);
    if (!all.length) { card.append(el("p", { class: "muted small" }, "No data")); return card; }

    let lo = Math.min(...all), hi = Math.max(...all);
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad; hi += pad;
    const x = (i) => PAD.l + (W - PAD.l - PAD.r) * i / 47;
    const y = (v) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));

    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "ov-chart", role: "img",
      "aria-label": `${s.label}: 2006 to 2009 compared with ${monthName(s.now_start)} to ${monthName(s.now_end)}` });
    for (const t of ticks(lo, hi)) {
      g.append(svg("line", { x1: PAD.l, x2: W - PAD.r, y1: y(t), y2: y(t), class: t === 0 ? "ov-zero" : "ov-gridline" }));
      g.append(svg("text", { x: PAD.l - 5, y: y(t) + 3.5, class: "ov-tick", "text-anchor": "end" }, String(t)));
    }
    ["2006", "2007", "2008", "2009"].forEach((yr, k) =>
      g.append(svg("text", { x: x(k * 12), y: H - 5, class: "ov-tick" }, yr)));
    g.append(svg("line", { x1: x(LEHMAN), x2: x(LEHMAN), y1: PAD.t, y2: H - PAD.b, class: "ov-lehman" }));
    g.append(svg("path", { d: path(s.then, x, y), class: "ov-then" }));
    g.append(svg("path", { d: path(s.now, x, y), class: "ov-now" }));
    const li = lastIndex(s.now);
    if (li >= 0) g.append(svg("circle", { cx: x(li), cy: y(s.now[li]), r: 3, class: "ov-now-dot" }));

    // hover: both values for the same month position
    const cross = svg("line", { y1: PAD.t, y2: H - PAD.b, class: "ov-cross", visibility: "hidden" });
    g.append(cross);
    const readout = el("div", { class: "ov-readout small" });
    const nowText = li < 0 ? "–" : s.measure === "yoy_pct"
      ? `${fmtChange(s.now[li], 1)}%` : fmt(s.now[li]) + unitSuffix(s.unit);
    const reset = () => {
      cross.setAttribute("visibility", "hidden");
      readout.replaceChildren(el("span", { class: "ov-key-now" },
        li < 0 ? "No recent data" : `Latest, ${monthName(addMonths(s.now_start, li))}: ${nowText}`));
    };
    g.addEventListener("mousemove", (ev) => {
      const box = g.getBoundingClientRect();
      const px = (ev.clientX - box.left) / box.width * W;
      const i = Math.max(0, Math.min(47, Math.round((px - PAD.l) / (W - PAD.l - PAD.r) * 47)));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i));
      cross.setAttribute("visibility", "visible");
      const v = (arr) => (arr[i] === null ? "–" : fmt(arr[i], s.unit === "percent" || s.measure === "yoy_pct" ? 2 : 1));
      readout.replaceChildren(
        el("span", { class: "ov-key-then" }, `${monthName(addMonths(s.then_start, i))}: ${v(s.then)}`),
        el("span", { class: "ov-key-now" }, `${monthName(addMonths(s.now_start, i))}: ${v(s.now)}`),
      );
    });
    g.addEventListener("mouseleave", reset);
    reset();
    card.append(g, readout);
    return card;
  }

  async function init() {
    const box = document.getElementById("overlay");
    if (!box) return;
    const rows = await getJSON("/api/overlay");
    box.replaceChildren(...rows.map(panel));
    const any = rows.find((r) => r.now_end);
    const cap = document.getElementById("overlay-now-range");
    if (cap && any) cap.textContent = `${monthName(any.now_start)} – ${monthName(any.now_end)}`;
  }

  return { init };
})();
