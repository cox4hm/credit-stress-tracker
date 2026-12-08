/* Credit Stress Tracker dashboard — vanilla JS + Chart.js */
"use strict";

const charts = {};
const { COLORS, getJSON, el, fmt, fmtChange, unitSuffix, ordinal, startDateFor } = {
  ...CST,
  startDateFor(range) {
    const d = new Date();
    if (range === "1y") d.setFullYear(d.getFullYear() - 1);
    else if (range === "5y") d.setFullYear(d.getFullYear() - 5);
    else return range;
    return d.toISOString().slice(0, 10);
  },
};

/* ------------------------------------------------------------------ charts */
function drawChart(id, datasets, { type = "line", events = false, yTitle = "", zero = false } = {}) {
  if (charts[id]) charts[id].destroy();
  const options = CST.baseOptions({ yTitle, legend: datasets.length > 1 });
  options.plugins.eventLines = { enabled: events };
  options.plugins.zeroLine = { enabled: zero };
  options.plugins.recessionBands = { enabled: true };
  if (type === "bar") options.plugins.recessionBands.enabled = false;
  charts[id] = new Chart(document.getElementById(id), {
    type,
    data: { datasets },
    plugins: [CST.recessionBands, CST.eventLines, CST.zeroLine],
    options,
  });
}

const line = CST.line;

async function loadCharts(range) {
  const start = startDateFor(range);
  const q = (codes) => getJSON(`/api/series?codes=${codes}&start=${start}`);
  const [stress, spreads, disp, rates, stressIdx, homes, pcdr] = await Promise.all([
    getJSON(`/api/stress?start=${start}`),
    q("BAA10Y,BAMLH0A0HYM2,BAMLC0A0CM"),
    getJSON(`/api/dispersion?start=${start}`),
    q("FEDFUNDS,DGS10,MORTGAGE30US,T10Y2Y"),
    q("STLFSI4"),
    q("DRSFRMACBS,DRCCLACBS,UNRATE"),
    q("FITCH_PCDR"),
  ]);

  drawChart("chart-stress", [line("Stress score (0–100)", stress, COLORS.amber)],
            { events: true, yTitle: "score" });
  drawChart("chart-spreads", [
    line("Baa corporate (since 1986)", spreads.BAA10Y, COLORS.amber),
    line("High-yield / junk", spreads.BAMLH0A0HYM2, COLORS.red),
    line("Investment grade", spreads.BAMLC0A0CM, COLORS.blue),
  ], { events: true, yTitle: "% over Treasuries" });
  drawChart("chart-dispersion", [line("CCC minus BB spread", disp, COLORS.red)],
            { events: true, yTitle: "percentage points" });
  drawChart("chart-rates", [
    line("Fed policy rate", rates.FEDFUNDS, COLORS.amber, { stepped: true }),
    line("10-year Treasury", rates.DGS10, COLORS.blue),
    line("30-year mortgage", rates.MORTGAGE30US, COLORS.purple),
  ], { yTitle: "%" });
  drawChart("chart-curve", [line("10-year minus 2-year yield", rates.T10Y2Y, COLORS.amber)],
            { yTitle: "percentage points", zero: true });
  drawChart("chart-stressindex", [line("St. Louis Fed stress index", stressIdx.STLFSI4, COLORS.amber)],
            { events: true, yTitle: "index (0 = normal)", zero: true });
  drawChart("chart-households", [
    line("Mortgages 30+ days late", homes.DRSFRMACBS, COLORS.amber, { stepped: true }),
    line("Credit cards 30+ days late", homes.DRCCLACBS, COLORS.blue, { stepped: true }),
    line("Unemployment", homes.UNRATE, COLORS.purple),
  ], { yTitle: "%" });
  drawChart("chart-pcdr", [
    { label: "Default rate % (TTM)", data: CST.toPoints(pcdr.FITCH_PCDR || []),
      backgroundColor: COLORS.red, borderColor: COLORS.red },
  ], { type: "bar", yTitle: "%" });
}

/* ------------------------------------------------------------------- gauge */
function drawGauge(score) {
  const svg = document.getElementById("gauge");
  const ns = "http://www.w3.org/2000/svg";
  const cx = 110, cy = 112, r = 88;
  const pt = (v, rad = r) => {
    const a = Math.PI * (1 - v / 100);
    return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)];
  };
  const arc = (v0, v1) => {
    const [x0, y0] = pt(v0), [x1, y1] = pt(v1);
    return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
  };
  [...svg.querySelectorAll(":not(title)")].forEach((n) => n.remove());
  const zones = [[0, 40, "zone-calm"], [40, 60, "zone-elevated"], [60, 80, "zone-high"], [80, 100, "zone-severe"]];
  for (const [a, b, cls] of zones) {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", arc(a + 0.6, b - 0.6));
    p.setAttribute("class", "zone " + cls);
    svg.append(p);
  }
  for (const [v, label] of [[0, "0"], [40, "40"], [60, "60"], [80, "80"], [100, "100"]]) {
    const [x, y] = pt(v, r - 20);
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", x); t.setAttribute("y", y + 4);
    t.setAttribute("text-anchor", "middle"); t.setAttribute("class", "gauge-tick");
    t.textContent = label;
    svg.append(t);
  }
  if (score !== null && score !== undefined) {
    const [x, y] = pt(Math.max(0, Math.min(100, score)), r - 6);
    const needle = document.createElementNS(ns, "line");
    needle.setAttribute("x1", cx); needle.setAttribute("y1", cy);
    needle.setAttribute("x2", x); needle.setAttribute("y2", y);
    needle.setAttribute("class", "needle");
    const hub = document.createElementNS(ns, "circle");
    hub.setAttribute("cx", cx); hub.setAttribute("cy", cy); hub.setAttribute("r", 5);
    hub.setAttribute("class", "hub");
    svg.append(needle, hub);
  }
}

/* --------------------------------------------------------------- narration */
function narration(summary) {
  const by = Object.fromEntries(summary.latest.map((r) => [r.code, r]));
  const s = summary.stress;
  const bits = [];
  if (s.score !== null) {
    const mood = { Calm: "mostly calm", Elevated: "uneasy", High: "rattled", Severe: "in full panic" }[s.label] || "hard to read";
    bits.push(`The composite stress score is ${fmt(s.score, 0)} out of 100: the market is ${mood}.`);
    if (s.score_30d_ago !== null) {
      const d = s.score - s.score_30d_ago;
      bits.push(Math.abs(d) < 3 ? "That's about where it was a month ago."
        : d > 0 ? `That's up ${fmt(d, 0)} points in a month.` : `That's down ${fmt(-d, 0)} points in a month.`);
    }
  }
  const hy = by.BAMLH0A0HYM2 || by.BAA10Y;
  if (hy) bits.push(`Risky companies are paying ${fmt(hy.value)}% more than the government to borrow` +
                    (hy.hist_percentile !== null ? `, higher than on ${fmt(hy.hist_percentile, 0)}% of days on record.` : "."));
  if (by.FITCH_PCDR) {
    const rec = by.FITCH_PCDR.hist_percentile >= 100 ? ", the highest since the series began" : "";
    bits.push(`Meanwhile, Fitch counts ${fmt(by.FITCH_PCDR.value, 1)}% of private-credit borrowers in default${rec}.`);
  }
  return bits.join(" ") || "No data yet. Run the loader.";
}

/* ----------------------------------------------------------------- ticker */
function renderTicker(summary, alerts) {
  const track = document.getElementById("ticker");
  track.replaceChildren();
  const items = [];
  for (const r of summary.latest) {
    const up = (r.change_prev || 0) > 0, down = (r.change_prev || 0) < 0;
    const item = el("a", { class: "tick-item", href: `/indicator/${r.code}` });
    item.append(el("span", { class: "tick-code" }, r.code),
                el("span", { class: "tick-val" }, fmt(r.value) + unitSuffix(r.unit)),
                el("span", { class: up ? "tick-up" : down ? "tick-down" : "tick-flat" },
                   (up ? "▲" : down ? "▼" : "■") + " " + fmtChange(r.change_prev)));
    items.push(item);
  }
  if (alerts.length) {
    const a = alerts[0];
    items.push(el("span", { class: "tick-item tick-alert" },
                  `BREAKING · ${a.code} moved ${a.previous_level} → ${a.level} (${a.obs_date})`));
  }
  // Two copies side by side so the scroll loops seamlessly.
  for (let copy = 0; copy < 2; copy++) {
    const group = el("span", { class: "tick-group", "aria-hidden": copy ? "true" : "false" });
    items.forEach((it) => group.append(it.cloneNode(true)));
    track.append(group);
  }
}

/* ------------------------------------------------------------- then vs now */
async function loadThenVsNow() {
  const rows = await getJSON("/api/then-vs-now");
  const box = document.getElementById("then-vs-now");
  box.replaceChildren();
  if (!rows.length) {
    box.append(el("p", { class: "muted" }, "Needs series with data from 2007–2009. Run the loader."));
    return;
  }
  for (const r of rows) {
    const pctv = r.pct_of_crisis === null ? 0 : r.pct_of_crisis;
    const clamped = Math.max(0, Math.min(110, pctv));
    const row = el("div", { class: "tvn-row" });
    const name = el("div", { class: "tvn-name" });
    name.append(el("div", {}, r.name),
                el("div", { class: "muted small" },
                   `now ${fmt(r.latest)}${unitSuffix(r.unit)} · early 2007 ${fmt(r.calm_2007)} · crisis peak ${fmt(r.peak_crisis)}`));
    const track = el("div", { class: "tvn-track" });
    const fill = el("div", { class: "tvn-fill" });
    fill.style.width = (clamped / 110 * 100) + "%";
    fill.dataset.level = pctv >= 60 ? "high" : pctv >= 30 ? "mid" : "low";
    const peak = el("div", { class: "tvn-peak", title: "2007–09 peak" });
    peak.style.left = (100 / 110 * 100) + "%";
    track.append(fill, peak);
    const label = el("div", { class: "tvn-pct" },
                     pctv < 0 ? "calmer than 2007" : `${fmt(pctv, 0)}% of the way`);
    row.append(name, track, label);
    box.append(row);
  }
}

/* ------------------------------------------------------- summary & lists */
async function loadSummary() {
  const [s, alerts] = await Promise.all([getJSON("/api/summary"), getJSON("/api/alerts?limit=12")]);

  drawGauge(s.stress.score);
  document.getElementById("score").textContent = s.stress.score === null ? "–" : fmt(s.stress.score, 0);
  const label = document.getElementById("score-label");
  label.textContent = s.stress.label;
  label.dataset.level = s.stress.label.toLowerCase();
  document.getElementById("score-meta").textContent = s.stress.date
    ? `As of ${s.stress.date} · built from ${s.stress.components} indicators` : "Run the loader to populate data.";
  document.getElementById("narration").textContent = narration(s);
  if (s.last_run) {
    const n = s.last_run.rows_upserted;
    document.getElementById("last-run").textContent =
      `Last data load: ${s.last_run.finished_at.slice(0, 16).replace("T", " ")} ` +
      `(${s.last_run.status}, ${n} ${n === 1 ? "row" : "rows"} changed).`;
  }

  // Feed today's spread into the CDO lab's "today" preset.
  const by = Object.fromEntries(s.latest.map((r) => [r.code, r]));
  const spread = by.BAMLH0A0HYM2 || by.BAA10Y;
  if (spread && window.CDOLab) CDOLab.setTodayFromSpread(spread.value);

  renderTicker(s, alerts);
  renderAlerts(alerts);

  const tbody = document.querySelector("#latest tbody");
  tbody.replaceChildren();
  for (const r of s.latest) {
    const tr = el("tr");
    const name = el("td");
    const link = el("a", { href: `/indicator/${r.code}` }, r.name);
    name.append(link, el("div", { class: "muted small" }, r.code));
    tr.append(
      name,
      el("td", { class: "num" }, fmt(r.value) + unitSuffix(r.unit)),
      el("td", { class: "num" }, r.obs_date),
      el("td", { class: "num" }, fmtChange(r.change_prev)),
      el("td", { class: "num" }, fmtChange(r.change_1y)),
      el("td", { class: "num", title: `range ${fmt(r.hist_min)}–${fmt(r.hist_max)} over ${r.hist_count} readings` },
         r.hist_percentile === null ? "–" : ordinal(r.hist_percentile) + " pct"),
    );
    const lvl = el("td");
    lvl.append(el("span", { class: `badge level-${r.level}` }, r.level));
    tr.append(lvl);
    tbody.append(tr);
  }
}

function renderAlerts(rows) {
  const ul = document.getElementById("alerts");
  ul.replaceChildren();
  if (!rows.length) ul.append(el("li", { class: "muted" }, "Nothing breaking. Yet."));
  for (const a of rows) {
    const li = el("li");
    li.append(
      el("span", { class: `badge level-${a.level}` }, a.level),
      el("span", {}, ` ${a.name}: ${a.previous_level} → ${a.level} at ${fmt(a.value)} `),
      el("span", { class: "muted small" }, a.obs_date),
    );
    ul.append(li);
  }
}

async function loadEvents() {
  const { events } = await CST.loadContext();
  const ul = document.getElementById("events");
  ul.replaceChildren();
  for (const e of events) {
    const li = el("li");
    li.append(el("strong", { class: "mono" }, e.event_date + " "), el("span", {}, e.title));
    if (e.description) li.append(el("div", { class: "muted small" }, e.description));
    if (e.source_url) li.append(" ", el("a", { href: e.source_url, target: "_blank", rel: "noopener" }, "source"));
    ul.append(li);
  }
}

/* --------------------------------------------------------- explainers */
function setupExplainers() {
  document.querySelectorAll(".pause-btn").forEach((btn) => {
    const key = btn.dataset.explain;
    const box = document.getElementById("explain-" + key);
    const ex = (window.EXPLAINERS || {})[key];
    if (!box || !ex) { btn.remove(); return; }

    const head = el("div", { class: "cutaway-head" });
    head.append(el("span", { class: "cutaway-tag" }, "Paused"), el("strong", {}, ex.title));
    const analogy = el("p", { class: "cutaway-analogy" }, ex.analogy);
    const ul = el("ul");
    ex.points.forEach((p) => ul.append(el("li", {}, p)));
    const watch = el("p", { class: "cutaway-watch" });
    watch.append(el("span", { class: "eyebrow" }, "What to watch "), document.createTextNode(ex.watch));
    const close = el("button", { class: "cutaway-close", "aria-label": "Resume" }, "Resume ▶");
    close.addEventListener("click", () => toggle(false));
    box.append(head, analogy, ul, watch, close);

    function toggle(open) {
      box.hidden = !open;
      btn.textContent = open ? "Resume ▶" : "Pause & explain";
      btn.setAttribute("aria-expanded", String(open));
    }
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", () => toggle(box.hidden));
  });

  const dl = document.getElementById("glossary");
  for (const [term, def] of window.GLOSSARY || []) dl.append(el("dt", {}, term), el("dd", {}, def));
}

/* -------------------------------------------------------------------- init */
function showError(err) {
  console.error(err);
  document.querySelector("main").prepend(el("div", { class: "flash flash-error" }, `Couldn't load data: ${err.message}`));
}

/* ------------------------------------------------------------------ how it works */
const PIPES = {
  daily: [
    { name: "FRED", tag: "The source",
      what: "The Federal Reserve Bank of St. Louis publishes thousands of economic data series for free. This tracker reads the credit-market ones: bond spreads, interest rates, missed payments and a financial stress index. Fitch's private-credit default rate has no free feed, so it's entered by hand on the admin page.",
      tech: "FRED REST API" },
    { name: "Morning download", tag: "Every day",
      what: "A scheduler pulls every series each morning and re-reads the last 45 days, because FRED sometimes revises recent numbers.",
      tech: "Python, requests",
      fact: (d) => d.run ? `Last load finished ${d.run.finished_at.slice(0, 10)} (${d.run.status}).` : "" },
    { name: "Database", tag: "Keeps every reading",
      what: "PostgreSQL stores one row per reading. A trigger raises an alert the moment a light crosses its warning or critical level, and a materialized view works out the stress score for every day since 2000.",
      tech: "PostgreSQL: triggers, window functions, materialized views",
      fact: (d) => d.drivers && d.drivers.history ? `Scoring ${Number(d.drivers.history.days).toLocaleString()} days since ${String(d.drivers.history.first).slice(0, 4)}.` : "" },
    { name: "API", tag: "Answers the page",
      what: "A small web app answers each chart and panel with its own request.",
      tech: "Flask and gunicorn in Docker, on an Azure server, with HTTPS from Caddy" },
    { name: "This page", tag: "What you see",
      what: "Line charts use Chart.js. The gauge, heat map, movers, then-versus-now bars and the CDO tower are drawn with hand-written code.",
      tech: "JavaScript, Chart.js, SVG" },
  ],
  score: [
    { name: "The lights", tag: "What's measured",
      what: "Each warning light is one data series that rose before or during past crises: what risky companies pay to borrow, the yield curve, missed loan payments, unemployment and the Fed's own stress index.",
      tech: "FRED series",
      fact: (d) => d.drivers && d.drivers.components ? `${d.drivers.components.length} lights feed today's score.` : "" },
    { name: "Rank", tag: "Against its own past",
      what: "Each reading is ranked against that light's own history since 2000. A rank of 90 means it's higher than on 90% of past days. That puts a rate, a spread and a percentage on the same scale.",
      tech: "SQL percent_rank()" },
    { name: "Point the right way", tag: "Up isn't always bad",
      what: "For most lights, higher means more stress. For a few, like the yield curve, lower is the warning sign, so their rank is flipped.",
      tech: "A direction setting for each series" },
    { name: "Weigh and average", tag: "One number",
      what: "The ranks are averaged, with heavier weights on the credit spreads that moved first in 2008. The result is the 0 to 100 stress score.",
      tech: "Weighted average in SQL",
      fact: (d) => d.drivers && d.drivers.score != null ? `Today's score: ${Math.round(d.drivers.score)} (${d.drivers.label}).` : "" },
    { name: "Compare", tag: "With past crises",
      what: "The same math runs on every day since 2000, so today's score can be set next to the peaks of past crises.",
      tech: "Materialized view of daily scores",
      fact: (d) => d.drivers && d.drivers.peaks && d.drivers.peaks.length
        ? "Peaks: " + d.drivers.peaks.map((p) => `${p.name} ${Math.round(p.score)}`).join(", ") + "." : "" },
  ],
};

const HOW = { route: "daily", pick: 0, wired: false, data: {} };
function renderHow() {
  const pipe = document.getElementById("pipe"), detail = document.getElementById("pipe-detail");
  if (!pipe) return;
  const steps = PIPES[HOW.route];
  pipe.dataset.route = HOW.route;
  pipe.replaceChildren(...steps.map((s, i) => {
    const b = el("button", { type: "button", class: "pipe-step", "aria-pressed": String(i === HOW.pick) });
    b.append(el("span", { class: "pipe-n" }, String(i + 1)), el("b", {}, s.name), el("small", {}, s.tag));
    b.addEventListener("click", () => { HOW.pick = i; renderHow(); pipe.querySelectorAll("button")[i].focus(); });
    const li = el("li"); li.append(b); return li;
  }));
  const s = steps[HOW.pick];
  const fact = s.fact ? s.fact(HOW.data) : "";
  const kids = [el("h3", {}, `${HOW.pick + 1}. ${s.name}`), el("p", {}, s.what)];
  if (fact) kids.push(el("p", { class: "pipe-fact" }, fact));
  const built = el("p", { class: "muted small" }); built.append(el("b", {}, "Built with: "), s.tech);
  kids.push(built);
  detail.replaceChildren(...kids);
  if (!HOW.wired) {
    HOW.wired = true;
    document.querySelectorAll("#how-route button").forEach((b) => b.addEventListener("click", () => {
      HOW.route = b.dataset.v; HOW.pick = 0;
      document.querySelectorAll("#how-route button").forEach((x) => {
        x.setAttribute("aria-pressed", String(x === b)); x.classList.toggle("active", x === b);
      });
      renderHow();
    }));
  }
  const d = HOW.data.drivers;
  if (d && d.score != null) {
    document.getElementById("stand-now").textContent = `Live, updating every morning from FRED: a score of ` +
      `${Math.round(d.score)} (${d.label}) from ${d.components.length} warning lights as of ${d.date}.`;
  }
}

document.querySelectorAll(".range button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".range button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    loadCharts(btn.dataset.start).catch(showError);
  });
});

(async () => {
  setupExplainers();
  drawGauge(null);
  renderHow();
  Promise.all([getJSON("/api/drivers"), getJSON("/api/summary")])
    .then(([drivers, summary]) => { HOW.data = { drivers, run: summary.last_run }; renderHow(); })
    .catch(() => {});
  if (window.CDOLab) CDOLab.init();
  try {
    await loadEvents();
    await Promise.all([loadSummary(), loadThenVsNow()]);
    if (window.HeatMap) HeatMap.init().catch(showError);
    if (window.Drivers) Drivers.init().catch(showError);
    if (window.Movers) Movers.init().catch(showError);
    if (window.Overlay) Overlay.init().catch(showError);
    if (window.Story) Story.init().catch(showError);
    if (window.Chart) await loadCharts("2000-01-01");
    else showError(new Error("chart library didn't load (are you offline?)"));
  } catch (err) {
    showError(err);
  }
})();
