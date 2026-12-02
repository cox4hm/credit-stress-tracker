/* "Where the score comes from": the composite stress score split into the points each
   indicator adds, set against the peaks of past crises. */
"use strict";

window.Drivers = (() => {
  const { el, svg, getJSON, fmt } = CST;
  const GROUPS = {
    credit_spread: ["Bond markets", "var(--red)"], private_credit: ["Private credit", "var(--purple)"],
    Markets: ["Markets", "var(--amber)"], markets: ["Markets", "var(--amber)"],
    rates: ["Interest rates", "var(--blue)"], Rates: ["Interest rates", "var(--blue)"],
    Banks: ["Banks and loans", "#2CC9B5"], banks: ["Banks and loans", "#2CC9B5"], loans: ["Banks and loans", "#2CC9B5"],
    Jobs: ["Jobs", "var(--green)"], jobs: ["Jobs", "var(--green)"], economy: ["Jobs", "var(--green)"],
  };
  const group = (g) => GROUPS[g] || [g ? g.replace(/_/g, " ") : "Other", "var(--muted)"];
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pts = (v) => fmt(v, 1);
  const dateText = (iso) => `${CST.MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

  function lede(d) {
    const byGroup = {};
    for (const c of d.components) {
      const [name] = group(c.group);
      byGroup[name] = (byGroup[name] || 0) + c.points;
    }
    const [topGroup, topPts] = Object.entries(byGroup).sort((a, b) => b[1] - a[1])[0];
    const top = d.components[0];
    const share = d.history.share_at_or_below;
    const parts = [
      `Today's ${fmt(d.score, 0)} is built from ${d.components.length} warning lights.`,
      `${topGroup} supply ${pts(topPts)} of the points; ${top.label.replace(/ \(OAS\)$/, "")} alone adds ${pts(top.points)} of a possible ${pts(top.max_points)}.`,
    ];
    if (share !== null) parts.push(`The score has been this high or lower on ${Math.round(share * 100)}% of days since ${d.history.first.slice(0, 4)}.`);
    return parts.join(" ");
  }

  function scoreBar(d) {
    const wrap = el("div", { class: "dr-bar-wrap" });
    const bar = el("div", { class: "dr-bar", role: "img",
      "aria-label": `Score ${fmt(d.score, 0)} of 100, made of ` + d.components.map((c) => `${c.label} ${pts(c.points)}`).join(", ") });
    d.components.forEach((c, i) => {
      const [gname, color] = group(c.group);
      const seg = el("span", { class: "dr-seg", tabindex: "0",
        title: `${c.label}: ${pts(c.points)} points (${gname})` });
      seg.style.background = color;
      seg.style.width = reduced() ? `${c.points}%` : "0%";
      seg.dataset.w = `${c.points}%`;
      seg.style.transitionDelay = `${i * 60}ms`;
      bar.append(seg);
    });
    wrap.append(bar);

    // a ruler under the bar: today, the long-run average and past peaks
    const marks = [{ v: Number(d.score), t: `Today ${fmt(d.score, 0)}`, cls: "now" },
                   { v: Number(d.history.average), t: `Average ${fmt(d.history.average, 0)}`, cls: "avg" },
                   ...d.peaks.map((p) => ({ v: Number(p.score), t: `${p.name.split(" ")[0]} peak ${fmt(p.score, 0)}`, cls: "peak",
                                            title: `${p.name}: peaked at ${fmt(p.score, 0)} in ${dateText(p.date)}` }))];
    const ruler = el("div", { class: "dr-ruler" });
    // stagger labels that would overlap onto a second line
    const sorted = [...marks].sort((a, b) => a.v - b.v);
    let lastV = -99, row = 0;
    for (const m of sorted) {
      row = m.v - lastV < 9 ? 1 - row : 0;
      lastV = m.v;
      const mk = el("span", { class: `dr-mark ${m.cls} row${row}` });
      mk.style.left = `${Math.max(0, Math.min(100, m.v))}%`;
      if (m.title) mk.title = m.title;
      mk.append(el("i"), el("b", {}, m.t));
      ruler.append(mk);
    }
    wrap.append(ruler);
    // small screens: the same marks as one line of text
    wrap.append(el("p", { class: "dr-peaks muted small" },
      [`Average since ${d.history.first.slice(0, 4)}: ${fmt(d.history.average, 0)}`,
       ...d.peaks.map((p) => `${p.name}: ${fmt(p.score, 0)} (${dateText(p.date)})`)].join(" · ")));
    return wrap;
  }

  function table(d) {
    const ul = el("ul", { class: "dr-list" });
    for (const c of d.components) {
      const [gname, color] = group(c.group);
      const li = el("li", { class: "dr-row" });
      const name = el("div", { class: "dr-name" });
      const link = el("a", { href: `/indicator/${c.code}` }, c.label);
      name.append(link, el("div", { class: "muted small" }, `${gname} · ${CST.ordinal(c.pct)} percentile of its history`));
      // how full this indicator's share of the score is
      const cap = el("div", { class: "dr-cap", title: `${pts(c.points)} of a possible ${pts(c.max_points)} points` });
      cap.style.width = `${(100 * c.max_points) / d.components[0].max_points / 1.0}%`;
      const fill = el("span");
      fill.style.width = `${c.max_points ? (100 * c.points) / c.max_points : 0}%`;
      fill.style.background = color;
      cap.append(fill);
      const capBox = el("div", { class: "dr-capbox" });
      capBox.append(cap);
      const num = el("div", { class: "dr-pts num" }, pts(c.points));
      const delta = c.points_30d_ago === null ? null : c.points - c.points_30d_ago;
      const ch = el("div", { class: "dr-delta num " + (delta === null ? "muted" : delta > 0.05 ? "up" : delta < -0.05 ? "down" : "muted") },
        delta === null ? "new" : Math.abs(delta) < 0.05 ? "±0.0" : `${delta > 0 ? "+" : "−"}${pts(Math.abs(delta))}`);
      li.append(name, capBox, num, ch);
      ul.append(li);
    }
    const head = el("li", { class: "dr-row dr-head", "aria-hidden": "true" });
    head.append(el("span", {}, "Indicator"), el("span", {}, "Its share of the score (filled = used)"),
                el("span", { class: "num" }, "Points"), el("span", { class: "num" }, "30 days"));
    ul.prepend(head);
    return ul;
  }

  async function init() {
    const box = document.getElementById("drivers");
    if (!box) return;
    const d = await getJSON("/api/drivers");
    if (!d.date || !d.components.length) {
      document.getElementById("drivers-lede").textContent = "The breakdown appears after the first data load.";
      return;
    }
    document.getElementById("drivers-title").textContent = `Where the ${fmt(d.score, 0)} comes from`;
    document.getElementById("drivers-lede").textContent = lede(d);
    const change = d.prior_score === null ? "" :
      ` The score was ${fmt(d.prior_score, 0)} on ${d.prior_date}, 30 days earlier; the last column shows which lights moved it.`;
    document.getElementById("drivers-note").textContent =
      `Each light is ranked against its own history (0 = calmest reading ever, 100 = worst), and the score is the weighted average. ` +
      `Wider bars carry more weight.${change}`;
    box.replaceChildren(scoreBar(d), table(d));
    if (!reduced()) {
      const io = new IntersectionObserver((ents) => {
        if (!ents.some((e) => e.isIntersecting)) return;
        io.disconnect();
        box.querySelectorAll(".dr-seg").forEach((s) => { s.style.width = s.dataset.w; });
      }, { threshold: 0.2 });
      io.observe(box);
    }
  }

  return { init };
})();
