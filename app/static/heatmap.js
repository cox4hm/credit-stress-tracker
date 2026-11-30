/* The heat map: every warning light, every month since 2000. */
"use strict";

window.HeatMap = (() => {
  const { el, svg, fmt, ordinal, monthName, fmtValue, getJSON } = CST;
  const HOT = 80; // a light counts as "on" at or above its 80th percentile

  // One hue (amber), dim to bright: on a dark page, brighter = more stressed.
  const STOPS = [
    [0, [31, 39, 34]], [0.25, [52, 55, 38]], [0.5, [98, 80, 39]],
    [0.7, [152, 106, 40]], [0.85, [208, 140, 44]], [1, [255, 199, 84]],
  ];
  function color(heat) {
    const t = Math.max(0, Math.min(1, heat / 100));
    for (let i = 1; i < STOPS.length; i++) {
      const [t1, c1] = STOPS[i];
      const [t0, c0] = STOPS[i - 1];
      if (t <= t1) {
        const f = (t - t0) / (t1 - t0);
        const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * f));
        return `rgb(${c[0]},${c[1]},${c[2]})`;
      }
    }
    return "rgb(255,199,84)";
  }

  let data = null;
  let recessions = [];

  function lightsOn(i) {
    let on = 0, total = 0;
    for (const r of data.rows) {
      const h = r.heat[i];
      if (h === null) continue;
      total++;
      if (h >= HOT) on++;
    }
    return { on, total };
  }

  function latestIndex(row) {
    for (let i = row.heat.length - 1; i >= 0; i--) if (row.heat[i] !== null) return i;
    return -1;
  }

  function summary() {
    const n = data.months.length;
    const latest = data.rows
      .map((r) => ({ r, i: latestIndex(r) }))
      .filter((x) => x.i >= 0)
      .map((x) => ({ ...x, heat: x.r.heat[x.i] }))
      .sort((a, b) => b.heat - a.heat);
    const hotNow = latest.filter((x) => x.heat >= HOT).length;
    let worst = { on: -1, i: 0 };
    for (let i = 0; i < n; i++) {
      if (data.months[i] < "2007-01" || data.months[i] > "2010-12") continue;
      const { on } = lightsOn(i);
      if (on > worst.on) worst = { on, i };
    }
    const top = latest.slice(0, 2);
    const parts = [];
    if (top.length) {
      parts.push("Brightest right now: " + top.map((x) =>
        `${x.r.label.replace(/ \(.*\)$/, "").toLowerCase()} (${ordinal(x.heat)} percentile, ${monthName(data.months[x.i])})`)
        .join(" and ") + ".");
    }
    parts.push(`${hotNow} of ${latest.length} lights are above their ${HOT}th percentile today` +
               (worst.on >= 0 ? `; at the worst of 2008 it was ${worst.on} (${monthName(data.months[worst.i])}).` : "."));
    return parts.join(" ");
  }

  function buildRow(row) {
    const n = data.months.length;
    const s = svg("svg", { viewBox: `0 0 ${n} 1`, preserveAspectRatio: "none", class: "hm-cells",
                           "aria-hidden": "true" });
    row.heat.forEach((h, i) => {
      if (h === null) return;
      s.append(svg("rect", { x: i, y: 0, width: 1.04, height: 1, fill: color(h) }));
    });
    return s;
  }

  function buildLightsRow() {
    const n = data.months.length;
    const max = data.rows.length;
    const s = svg("svg", { viewBox: `0 0 ${n} ${max}`, preserveAspectRatio: "none", class: "hm-cells",
                           "aria-hidden": "true" });
    for (let i = 0; i < n; i++) {
      const { on } = lightsOn(i);
      if (on) s.append(svg("rect", { x: i, y: max - on, width: 1.04, height: on, class: "hm-lightbar" }));
    }
    return s;
  }

  function buildRecessionRow() {
    const n = data.months.length;
    const s = svg("svg", { viewBox: `0 0 ${n} 1`, preserveAspectRatio: "none", class: "hm-cells",
                           "aria-hidden": "true" });
    const index = (iso) => data.months.indexOf(iso.slice(0, 7));
    for (const [a, b] of recessions) {
      let i0 = index(a), i1 = index(b);
      if (i0 < 0 && a.slice(0, 7) < data.months[0]) i0 = 0;
      if (i1 < 0 && b.slice(0, 7) > data.months[n - 1]) i1 = n - 1;
      if (i0 < 0 || i1 < 0) continue;
      s.append(svg("rect", { x: i0, y: 0, width: i1 - i0 + 1, height: 1, class: "hm-recession" }));
    }
    return s;
  }

  function buildAxis() {
    const n = data.months.length;
    const axis = el("div", { class: "hm-axis", "aria-hidden": "true" });
    const first = Number(data.months[0].slice(0, 4));
    const last = Number(data.months[n - 1].slice(0, 4));
    for (let y = first; y <= last; y++) {
      if ((y - first) % 2 && y !== last) continue;
      const i = data.months.indexOf(`${y}-01`);
      if (i < 0) continue;
      if (n - i < 18 && y !== last) continue; // keep the last label clear of the one before
      const tick = el("span", {}, String(y));
      tick.style.left = (i / n * 100) + "%";
      axis.append(tick);
    }
    return axis;
  }

  function render(box) {
    box.replaceChildren();
    if (!data.months.length) {
      box.append(el("p", { class: "muted" }, "No data yet. The heat map fills in after the first data load."));
      return;
    }
    document.getElementById("heatmap-summary").textContent = summary();

    const labels = el("div", { class: "hm-labels" });
    const matrix = el("div", { class: "hm-matrix" });

    labels.append(el("div", { class: "hm-label hm-thin muted" }, "Recessions"));
    const rec = el("div", { class: "hm-row hm-thin", "data-kind": "recession" });
    rec.append(buildRecessionRow());
    matrix.append(rec);

    let group = null;
    data.rows.forEach((r, k) => {
      const first = r.group !== group;
      group = r.group;
      const lab = el("div", { class: "hm-label" + (first ? " hm-group-start" : "") });
      if (first) lab.append(el("span", { class: "hm-group" }, r.group));
      lab.append(el("a", { href: `/indicator/${r.code}`, title: r.name }, r.label));
      labels.append(lab);
      const row = el("div", { class: "hm-row" + (first ? " hm-group-start" : ""), "data-row": String(k) });
      row.append(buildRow(r));
      matrix.append(row);
    });

    labels.append(el("div", { class: "hm-label hm-tall" }, `Lights above ${HOT}th pct`));
    const lights = el("div", { class: "hm-row hm-tall", "data-kind": "lights" });
    lights.append(buildLightsRow());
    matrix.append(lights);

    labels.append(el("div", { class: "hm-label hm-axis-label" }));
    matrix.append(buildAxis());

    const cross = el("div", { class: "hm-cross", hidden: "" });
    const tip = el("div", { class: "hm-tip", role: "status", hidden: "" });
    matrix.append(cross, tip);

    const wrap = el("div", { class: "hm-wrap" });
    const scroller = el("div", { class: "hm-scroll" });
    scroller.append(matrix);
    wrap.append(labels, scroller);
    box.append(wrap);

    attachHover(matrix, cross, tip);
  }

  function attachHover(matrix, cross, tip) {
    const n = data.months.length;
    function show(ev) {
      const box = matrix.getBoundingClientRect();
      const x = ev.clientX - box.left;
      const i = Math.max(0, Math.min(n - 1, Math.floor(x / box.width * n)));
      const rowEl = ev.target.closest("[data-row], [data-kind]");
      cross.hidden = false;
      cross.style.left = ((i + 0.5) / n * 100) + "%";

      const month = data.months[i];
      const lines = [el("strong", {}, monthName(month))];
      if (rowEl && rowEl.dataset.row !== undefined) {
        const r = data.rows[Number(rowEl.dataset.row)];
        const h = r.heat[i];
        lines.push(el("div", {}, r.label));
        if (h === null) lines.push(el("div", { class: "muted" }, "No data for this month"));
        else {
          lines.push(el("div", {}, fmtValue(r.value[i], r.unit, r.measure)));
          lines.push(el("div", { class: "muted" }, `More stressed than ${Math.round(h)}% of months since 2000`));
        }
      } else {
        const { on, total } = lightsOn(i);
        lines.push(el("div", {}, `${on} of ${total} lights above their ${HOT}th percentile`));
        const hot = data.rows.filter((r) => r.heat[i] !== null && r.heat[i] >= HOT).map((r) => r.label);
        if (hot.length) lines.push(el("div", { class: "muted" }, hot.join(", ")));
      }
      tip.replaceChildren(...lines);
      tip.hidden = false;
      const tipW = tip.offsetWidth;
      const left = Math.min(Math.max(x + 14, 0), box.width - tipW - 4);
      tip.style.left = (x + 14 + tipW > box.width ? x - tipW - 14 : left) + "px";
      tip.style.top = Math.max(0, ev.clientY - box.top - 10) + "px";
    }
    function hide() { cross.hidden = true; tip.hidden = true; }
    matrix.addEventListener("mousemove", show);
    matrix.addEventListener("mouseleave", hide);
    matrix.addEventListener("click", (ev) => {
      const rowEl = ev.target.closest("[data-row]");
      if (rowEl) location.href = `/indicator/${data.rows[Number(rowEl.dataset.row)].code}`;
    });
  }

  function renderLegend() {
    const lg = document.getElementById("heatmap-legend");
    if (!lg) return;
    const bar = el("span", { class: "hm-legend-bar" });
    bar.style.background = `linear-gradient(90deg, ${[0, 20, 40, 60, 80, 100].map(color).join(",")})`;
    lg.replaceChildren(
      el("span", { class: "muted small" }, "Calmest month since 2000"), bar,
      el("span", { class: "muted small" }, "Most stressed"),
      el("span", { class: "hm-legend-missing" }), el("span", { class: "muted small" }, "No data"),
    );
  }

  async function init() {
    const box = document.getElementById("heatmap");
    if (!box) return;
    [data, recessions] = await Promise.all([getJSON("/api/heatmap"), getJSON("/api/recessions")]);
    renderLegend();
    render(box);
  }

  return { init, color };
})();
