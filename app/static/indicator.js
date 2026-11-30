/* One indicator, in depth: its whole history since 2000, where it stands, and what it means. */
"use strict";

(() => {
  const { el, fmt, fmtChange, unitSuffix, ordinal, monthName, getJSON, COLORS } = CST;
  const code = document.body.dataset.code;
  let info = null;
  let chart = null;

  const isYoy = () => info.measure === "yoy_pct";
  const dir = () => (info.series.stress_direction || info.series.heat_direction || 0);
  function show(v, d = 2) {
    if (v === null || v === undefined) return "–";
    return isYoy() ? `${fmtChange(v, 1)}%` : fmt(v, d) + unitSuffix(info.series.unit);
  }

  function stat(label, value, sub) {
    const box = el("div", { class: "ind-stat" });
    box.append(el("div", { class: "ind-stat-label" }, label), el("div", { class: "ind-stat-value" }, value));
    if (sub) box.append(el("div", { class: "muted small" }, sub));
    return box;
  }

  function worst(w) {
    if (!w) return null;
    return dir() === -1 ? { v: w.min, d: w.min_date } : { v: w.max, d: w.max_date };
  }

  function renderHeader() {
    const s = info.series;
    document.title = `${s.name} · Credit Stress Tracker`;
    document.getElementById("ind-name").textContent = s.name;
    const meta = document.getElementById("ind-meta");
    const freq = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly" }[s.frequency];
    meta.replaceChildren(document.createTextNode(`${freq} · `));
    if (s.source === "FRED") {
      meta.append(el("a", { href: `https://fred.stlouisfed.org/series/${s.code}`, target: "_blank", rel: "noopener" },
                     `FRED series ${s.code}`));
    } else {
      meta.append(document.createTextNode("Entered by hand from Fitch Ratings press releases"));
    }
    if (isYoy()) meta.append(document.createTextNode(" · shown as % change over 12 months"));

    const L = info.latest;
    const stats = document.getElementById("ind-stats");
    stats.replaceChildren();
    if (L) {
      const rank = L.stress_rank;
      const sub = dir() === 0
        ? `higher than ${Math.round(L.pct_latest)}% of readings since ${L.first_date.slice(0, 4)}`
        : `more stressed than ${Math.round(rank)}% of readings since ${L.first_date.slice(0, 4)}`;
      stats.append(stat(`Latest, ${monthName(L.latest_date)}`, show(L.latest), sub));
    }
    const c08 = worst(info.stats.crisis_2008);
    if (c08) stats.append(stat(dir() === 0 ? "2007–09 high" : "Worst of 2007–09", show(c08.v), monthName(c08.d)));
    const c20 = worst(info.stats.covid_2020);
    if (c20) stats.append(stat(dir() === 0 ? "2020 high" : "Worst of 2020", show(c20.v), monthName(c20.d)));
    if (info.stats.median !== null) stats.append(stat("Typical (median)", show(info.stats.median), "since 2000"));
    if (s.warn_level !== null && !isYoy()) {
      stats.append(stat("Warning / critical", `${fmt(s.warn_level, 2)} / ${fmt(s.crit_level, 2)}`,
                        s.rationale || ""));
    }

    const text = document.getElementById("ind-explainer");
    text.replaceChildren(el("p", {}, s.explainer || s.description || ""));
    if (s.explainer && s.description && s.description !== s.explainer) {
      text.append(el("p", { class: "muted" }, s.description));
    }
  }

  function renderAlerts() {
    const ul = document.getElementById("ind-alerts");
    ul.replaceChildren();
    if (!info.alerts.length) {
      ul.append(el("li", { class: "muted" }, "No threshold crossings on record."));
      return;
    }
    for (const a of info.alerts) {
      const li = el("li");
      li.append(el("span", { class: `badge level-${a.level}` }, a.level),
                el("span", {}, ` ${a.previous_level} → ${a.level} at ${fmt(a.value)} `),
                el("span", { class: "muted small" }, a.obs_date));
      ul.append(li);
    }
  }

  function drawChart(range) {
    const all = info.history.map(([d, v]) => ({ x: Date.parse(d), y: v === null ? null : Number(v) }));
    let min;
    if (range === "5y") { const d = new Date(); d.setFullYear(d.getFullYear() - 5); min = d.getTime(); }
    else if (range === "2007") min = Date.parse("2006-01-01");
    const options = CST.baseOptions({ yTitle: isYoy() ? "% change over a year" : info.series.unit === "percent" ? "%" : info.series.unit, legend: false });
    options.scales.x.min = min;
    if (range === "2007") options.scales.x.max = Date.parse("2010-12-31");
    options.plugins.recessionBands = { enabled: true };
    options.plugins.eventLines = { enabled: true };
    options.plugins.zeroLine = { enabled: true };
    const s = info.series;
    options.plugins.thresholdLines = (!isYoy() && s.warn_level !== null)
      ? { lines: [{ value: Number(s.warn_level), label: "warning" }, { value: Number(s.crit_level), label: "critical" }] }
      : { lines: [] };
    const type = s.source === "MANUAL" ? "bar" : "line";
    if (chart) chart.destroy();
    chart = new Chart(document.getElementById("chart-indicator"), {
      type,
      data: { datasets: [{ label: s.name, data: all, borderColor: COLORS.amber, backgroundColor: COLORS.amber,
                           stepped: s.frequency === "quarterly" }] },
      plugins: [CST.recessionBands, CST.eventLines, CST.zeroLine, CST.thresholdLines],
      options,
    });
    const first = info.history[0];
    document.getElementById("ind-chart-note").textContent = first
      ? `${info.history.length} points from ${monthName(first[0])}` +
        (s.frequency === "daily" ? " (weekly averages of daily data)" : "") +
        ". Gray bands are recessions; dashed lines are events from the timeline."
      : "No data yet.";
  }

  async function init() {
    try {
      [info] = await Promise.all([getJSON(`/api/indicator/${encodeURIComponent(code)}`), CST.loadContext()]);
    } catch (err) {
      document.querySelector("main").prepend(el("div", { class: "flash flash-error" }, `Couldn't load data: ${err.message}`));
      return;
    }
    renderHeader();
    renderAlerts();
    if (window.Chart) drawChart("all");
    document.querySelectorAll(".range button").forEach((btn) => btn.addEventListener("click", () => {
      document.querySelectorAll(".range button").forEach((b) => b.classList.toggle("active", b === btn));
      drawChart(btn.dataset.range);
    }));
  }

  init();
})();
