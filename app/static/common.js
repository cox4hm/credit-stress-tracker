/* Shared helpers for the dashboard and the indicator pages. */
"use strict";

const CST = (() => {
  const COLORS = {
    amber: "#F2B134", red: "#FF5A4F", green: "#3DDC84", blue: "#5DA9F6",
    purple: "#A99BFF", teal: "#2CC9B5", gray: "#8E978F",
  };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  async function getJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  }

  function el(tag, attrs = {}, text = "") {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== "") node.textContent = text;
    return node;
  }

  function svg(tag, attrs = {}, text = "") {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== "") node.textContent = text;
    return node;
  }

  const isNum = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v));
  const fmt = (v, d = 2) => (isNum(v) ? Number(v).toFixed(d) : "–");
  function fmtChange(v, d = 2) {
    if (!isNum(v)) return "–";
    const n = Number(v);
    return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d);
  }
  const unitSuffix = (u) => (u === "percent" ? "%" : "");
  function ordinal(n) {
    const r = Math.round(n), s = ["th", "st", "nd", "rd"], v = r % 100;
    return r + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  /** "2008-09" or "2008-09-15" -> "Sep 2008" */
  function monthName(iso) {
    if (!iso) return "–";
    return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  }
  /** value with unit; measure "yoy_pct" reads as a change */
  function fmtValue(v, unit, measure, d = 2) {
    if (!isNum(v)) return "–";
    if (measure === "yoy_pct") return `${fmtChange(v, 1)}% vs a year earlier`;
    return fmt(v, d) + unitSuffix(unit);
  }
  const toPoints = (rows) => rows.map(([d, v]) => ({ x: Date.parse(d), y: v === null ? null : Number(v) }));
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------------------------------------- Chart.js plugins */
  const state = { events: [], recessions: [] };

  // Gray bands behind the lines for NBER recession months.
  const recessionBands = {
    id: "recessionBands",
    beforeDatasetsDraw(chart, _args, opts) {
      if (!opts || opts.enabled === false || !state.recessions.length) return;
      const { ctx, chartArea, scales } = chart;
      ctx.save();
      ctx.fillStyle = "rgba(236, 234, 226, 0.07)";
      for (const [a, b] of state.recessions) {
        const x0 = Math.max(scales.x.getPixelForValue(Date.parse(a)), chartArea.left);
        const x1 = Math.min(scales.x.getPixelForValue(Date.parse(b)), chartArea.right);
        if (x1 > x0) ctx.fillRect(x0, chartArea.top, x1 - x0, chartArea.bottom - chartArea.top);
      }
      ctx.restore();
    },
  };

  // Dashed vertical lines for events. opts.only = list of dates to limit to.
  const eventLines = {
    id: "eventLines",
    afterDatasetsDraw(chart, _args, opts) {
      if (!opts || !opts.enabled) return;
      const { ctx, chartArea, scales } = chart;
      const list = opts.only ? state.events.filter((e) => opts.only.includes(e.event_date)) : state.events;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.font = "11px system-ui, sans-serif";
      for (const ev of list) {
        const x = scales.x.getPixelForValue(Date.parse(ev.event_date));
        if (x < chartArea.left || x > chartArea.right) continue;
        ctx.strokeStyle = "rgba(236, 234, 226, 0.45)";
        ctx.beginPath();
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
        if (opts.labels) {
          ctx.fillStyle = "#C9CEC6";
          ctx.textAlign = x > chartArea.right - 140 ? "right" : "left";
          ctx.fillText(ev.short || ev.title, x + (ctx.textAlign === "left" ? 5 : -5), chartArea.top + 12);
        }
      }
      ctx.restore();
    },
  };

  // A solid line at y = 0 for series that cross zero.
  const zeroLine = {
    id: "zeroLine",
    beforeDatasetsDraw(chart, _args, opts) {
      if (!opts || !opts.enabled) return;
      const { ctx, chartArea, scales } = chart;
      const y = scales.y.getPixelForValue(0);
      if (y < chartArea.top || y > chartArea.bottom) return;
      ctx.save();
      ctx.strokeStyle = "rgba(236, 234, 226, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();
      ctx.restore();
    },
  };

  // Dashed horizontal threshold lines (warning / critical), labelled at the right.
  const thresholdLines = {
    id: "thresholdLines",
    afterDatasetsDraw(chart, _args, opts) {
      if (!opts || !opts.lines) return;
      const { ctx, chartArea, scales } = chart;
      ctx.save();
      ctx.setLineDash([2, 4]);
      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "right";
      for (const { value, label } of opts.lines) {
        const y = scales.y.getPixelForValue(value);
        if (y < chartArea.top || y > chartArea.bottom) continue;
        ctx.strokeStyle = "rgba(236, 234, 226, 0.4)";
        ctx.beginPath();
        ctx.moveTo(chartArea.left, y);
        ctx.lineTo(chartArea.right, y);
        ctx.stroke();
        ctx.fillStyle = "#C9CEC6";
        ctx.fillText(label, chartArea.right - 4, y - 4);
      }
      ctx.restore();
    },
  };

  /** Common Chart.js options for the dark theme. */
  function baseOptions({ yTitle = "", legend = true } = {}) {
    const text = cssVar("--muted") || "#8E978F";
    const grid = cssVar("--grid") || "rgba(255,255,255,.07)";
    return {
      animation: false, parsing: false, normalized: true, maintainAspectRatio: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      scales: {
        x: { type: "time", time: { tooltipFormat: "MMM d, yyyy" },
             ticks: { color: text, maxTicksLimit: 8 }, grid: { color: grid } },
        y: { title: { display: !!yTitle, text: yTitle, color: text },
             ticks: { color: text }, grid: { color: grid } },
      },
      plugins: {
        legend: { display: legend, labels: { color: cssVar("--text") || "#ECEAE2", boxWidth: 12, boxHeight: 2 } },
        decimation: { enabled: true, algorithm: "lttb", samples: 800 },
        tooltip: { backgroundColor: "#1E2822", borderColor: "#34423A", borderWidth: 1,
                   titleColor: "#ECEAE2", bodyColor: "#ECEAE2" },
      },
      elements: { point: { radius: 0, hoverRadius: 4 }, line: { borderWidth: 2 } },
    };
  }

  const line = (label, rows, color, extra = {}) =>
    ({ label, data: toPoints(rows || []), borderColor: color, backgroundColor: color, ...extra });

  async function loadContext() {
    const [events, recessions] = await Promise.all([getJSON("/api/events"), getJSON("/api/recessions")]);
    state.events = events;
    state.recessions = recessions;
    return state;
  }

  return {
    COLORS, MONTHS, state, getJSON, el, svg, isNum, fmt, fmtChange, unitSuffix, ordinal, monthName,
    fmtValue, toPoints, cssVar, reducedMotion, recessionBands, eventLines, zeroLine, thresholdLines,
    baseOptions, line, loadContext,
  };
})();
