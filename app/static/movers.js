/* "What moved": every scored indicator's rank in its own history, now vs. a week (or one release) ago. */
"use strict";

window.Movers = (() => {
  const { el, svg, ordinal, monthName, fmtValue, getJSON } = CST;

  function compared(r) {
    if (!r.prior_date) return "first reading";
    if (r.frequency === "daily" || r.frequency === "weekly") {
      return `vs. ${CST.MONTHS[Number(r.prior_date.slice(5, 7)) - 1]} ${Number(r.prior_date.slice(8, 10))}`;
    }
    return `${monthName(r.latest_date)} vs. ${monthName(r.prior_date)}`;
  }

  function sentence(rows) {
    const moved = rows.filter((r) => r.stress_rank_prior !== null)
      .map((r) => ({ r, d: r.stress_rank - r.stress_rank_prior }))
      .filter((x) => Math.abs(x.d) >= 5)
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
      .slice(0, 3);
    if (!moved.length) return "Nothing moved more than 5 points this time. A quiet stretch.";
    const bits = moved.map(({ r, d }) =>
      `${r.name.replace(/ \(OAS\)$/, "")} ${d > 0 ? "rose" : "fell"} ${Math.round(Math.abs(d))} points ` +
      `to its ${ordinal(r.stress_rank)} percentile`);
    const last = bits.pop();
    return "Biggest moves: " + (bits.length ? bits.join(", ") + " and " + last : last) + ".";
  }

  function row(r) {
    const li = el("li", { class: "mv-row" });
    const name = el("div", { class: "mv-name" });
    name.append(el("a", { href: `/indicator/${r.code}` }, r.name));
    const meta = el("div", { class: "muted small" }, fmtValue(r.latest, r.unit, r.measure) + " · " + compared(r));
    if (r.first_date && Number(r.first_date.slice(0, 4)) >= 2015) {
      meta.append(el("span", { class: "mv-flag" }, ` · ranked against ${r.first_date.slice(0, 4)}–now only`));
    }
    name.append(meta);

    // 0-100 track: ring = before, dot = now, line between them
    const W = 300, H = 24, x = (v) => 6 + (W - 12) * v / 100;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "mv-track", role: "img",
      "aria-label": `${ordinal(r.stress_rank)} percentile now` +
                    (r.stress_rank_prior !== null ? `, ${ordinal(r.stress_rank_prior)} before` : "") });
    s.append(svg("line", { x1: x(0), x2: x(100), y1: H / 2, y2: H / 2, class: "mv-axis" }));
    for (const t of [50, 80]) s.append(svg("line", { x1: x(t), x2: x(t), y1: 5, y2: H - 5, class: "mv-tick" }));
    if (r.stress_rank_prior !== null) {
      s.append(svg("line", { x1: x(r.stress_rank_prior), x2: x(r.stress_rank), y1: H / 2, y2: H / 2, class: "mv-move" }));
      s.append(svg("circle", { cx: x(r.stress_rank_prior), cy: H / 2, r: 4.5, class: "mv-before" }));
    }
    s.append(svg("circle", { cx: x(r.stress_rank), cy: H / 2, r: 5.5, class: "mv-now" }));

    const d = r.stress_rank_prior === null ? null : r.stress_rank - r.stress_rank_prior;
    const change = el("div", { class: "mv-change" });
    change.append(el("span", { class: "mv-rank" }, ordinal(r.stress_rank)));
    if (d !== null && Math.abs(d) >= 0.5) {
      change.append(el("span", { class: "mv-delta" },
        `${d > 0 ? "▲" : "▼"} ${Math.round(Math.abs(d))} pts ${d > 0 ? "more stress" : "calmer"}`));
    } else {
      change.append(el("span", { class: "mv-delta muted" }, "■ no change"));
    }
    li.append(name, s, change);
    return li;
  }

  async function init() {
    const box = document.getElementById("movers");
    if (!box) return;
    const rows = (await getJSON("/api/movers")).filter((r) => r.dir !== 0 && r.stress_rank !== null);
    document.getElementById("movers-summary").textContent = sentence(rows);
    const ul = el("ul", { class: "mv-list" });
    const scale = el("li", { class: "mv-row mv-scale", "aria-hidden": "true" });
    const W = 300, x = (v) => 6 + (W - 12) * v / 100;
    const ruler = svg("svg", { viewBox: `0 0 ${W} 24`, class: "mv-track mv-ruler" });
    [[0, "calmest", "start"], [50, "50th", "middle"], [80, "80th", "middle"], [100, "worst", "end"]]
      .forEach(([v, t, anchor]) => ruler.append(svg("text", { x: x(v), y: 16, "text-anchor": anchor }, t)));
    scale.append(el("span"), ruler, el("span"));
    ul.append(scale);
    rows.forEach((r) => ul.append(row(r)));
    box.replaceChildren(ul);
  }

  return { init };
})();
