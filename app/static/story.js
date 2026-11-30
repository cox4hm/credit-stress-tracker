/* How 2008 happened, told with the data on this site. The chart stays put while the text scrolls. */
"use strict";

window.Story = (() => {
  const { el, fmt, monthName, getJSON, COLORS } = CST;
  let S = {};          // code -> [{m: "YYYY-MM", v: Number}]
  let chart = null;
  let current = -1;

  const LABELS = {
    CSUSHPINSA: "Home prices, % change over a year",
    FEDFUNDS: "Fed policy rate %",
    DRSFRMACBS: "Mortgages 30+ days late %",
    STLFSI4: "St. Louis Fed stress index (0 = normal)",
    VIXCLS: "VIX fear gauge",
    BAA10Y: "Baa corporate spread %",
    UNRATE: "Unemployment %",
  };

  /* -------------------------------------------------- data helpers */
  const rows = (code) => S[code] || [];
  const inRange = (code, a, b) => rows(code).filter((p) => p.m >= a && p.m <= b);
  function extreme(code, a, b, pick) {
    const r = inRange(code, a, b);
    if (!r.length) return { m: null, v: null };
    return r.reduce((best, p) => (pick(p.v, best.v) ? p : best));
  }
  const maxIn = (c, a, b) => extreme(c, a, b, (x, y) => x > y);
  const minIn = (c, a, b) => extreme(c, a, b, (x, y) => x < y);
  const at = (c, m) => (rows(c).find((p) => p.m === m) || { v: null }).v;
  const avgIn = (c, a, b) => {
    const r = inRange(c, a, b);
    return r.length ? r.reduce((s, p) => s + p.v, 0) / r.length : null;
  };
  const firstWhere = (c, from, test) => (rows(c).find((p) => p.m >= from && test(p.v)) || { m: null }).m;
  const latest = (c) => rows(c)[rows(c).length - 1] || { m: null, v: null };
  const times = (a, b) => (a && b ? Math.round(a / b) : "–");
  const signed = (v, d = 1) => (v === null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d));

  /* -------------------------------------------------- the steps */
  function steps() {
    const boom = maxIn("CSUSHPINSA", "2001-01", "2006-12");
    const ffLow = minIn("FEDFUNDS", "2003-01", "2004-06");
    const ffHigh = maxIn("FEDFUNDS", "2006-01", "2007-08");
    const turn = firstWhere("CSUSHPINSA", "2006-01", (v) => v < 0);
    const dq05 = at("DRSFRMACBS", "2005-01");
    const dq07 = at("DRSFRMACBS", "2007-10");
    const stlCalm = at("STLFSI4", "2007-06");
    const stlYear = at("STLFSI4", "2008-08");
    const stlPeak = maxIn("STLFSI4", "2007-01", "2010-12");
    const stlRecord = maxIn("STLFSI4", "2000-01", "2099-12");
    const vixPeak = maxIn("VIXCLS", "2007-01", "2010-12");
    const baaPeak = maxIn("BAA10Y", "2007-01", "2010-12");
    const baaCalm = avgIn("BAA10Y", "2007-01", "2007-06");
    const uPeak = maxIn("UNRATE", "2008-01", "2012-12");
    const dqPeak = maxIn("DRSFRMACBS", "2007-01", "2013-12");
    const covid = maxIn("STLFSI4", "2020-01", "2020-12");
    const covidBack = firstWhere("STLFSI4", covid.m || "2020-03", (v) => v < 0);
    const stlNow = latest("STLFSI4");
    const homeNow = latest("CSUSHPINSA");
    const uNow = latest("UNRATE");
    const dqNow = latest("DRSFRMACBS");
    const calmHouseholds = uNow.v !== null && dqNow.v !== null && uNow.v < 5.5 && dqNow.v < 3;
    const homeLow = minIn("CSUSHPINSA", "2007-01", "2012-12");
    const recordNote = stlPeak.m && stlRecord.m === stlPeak.m ? ", still the highest reading since 2000" : "";

    return [
      {
        when: "2000 – 2006", title: "Everyone decides houses only go up",
        text: `Home prices were rising ${fmt(boom.v, 1)}% a year at the height of the boom (${monthName(boom.m)}). ` +
              `Money was cheap: the Fed held its rate near ${fmt(ffLow.v, 1)}% in 2003–04, then raised it to ` +
              `${fmt(ffHigh.v, 2)}% by ${monthName(ffHigh.m)}. That pushed up payments on adjustable-rate ` +
              `mortgages, many of them sold to borrowers who could only afford the low starting rate.`,
        series: ["CSUSHPINSA", "FEDFUNDS"], from: "2000-01", to: "2007-06", y: "%", zero: true,
      },
      {
        when: "2006 – 2007", title: "Prices stop rising, and payments stop coming",
        text: `By ${monthName(turn)} home prices were lower than a year earlier. Owners who had planned to ` +
              `refinance or sell their way out couldn't. Missed mortgage payments climbed from ${fmt(dq05, 1)}% ` +
              `of balances in early 2005 to ${fmt(dq07, 1)}% by late 2007, and they kept climbing.`,
        series: ["CSUSHPINSA", "DRSFRMACBS"], from: "2005-01", to: "2009-12", y: "%", zero: true,
        events: ["2007-04-02"],
      },
      {
        when: "Summer 2007", title: "The cracks reach Wall Street",
        text: `Banks and funds around the world held bonds built from those mortgages. In August 2007 BNP ` +
              `Paribas froze three funds because it could no longer say what they were worth. The St. Louis ` +
              `Fed's stress index went from ${fmt(stlCalm, 2)} (calmer than normal) in June 2007 to ` +
              `${fmt(stlYear, 2)} a year later. Bear Stearns needed a rescue in March 2008.`,
        series: ["STLFSI4"], from: "2006-06", to: "2008-08", y: "index (0 = normal)", zero: true,
        events: ["2007-08-09", "2008-03-16"],
      },
      {
        when: "September 2008", title: "Lehman fails and credit freezes",
        text: `Lehman Brothers filed for bankruptcy on 15 September; the government rescued AIG the next day. ` +
              `The stress index hit ${fmt(stlPeak.v, 1)} in ${monthName(stlPeak.m)}${recordNote}. The VIX fear ` +
              `gauge averaged ${fmt(vixPeak.v, 0)} in ${monthName(vixPeak.m)}, and companies with solid Baa ` +
              `ratings were paying ${fmt(baaPeak.v, 1)} points over Treasuries, about ${times(baaPeak.v, baaCalm)} ` +
              `times their early-2007 spread.`,
        series: ["STLFSI4"], from: "2007-01", to: "2010-06", y: "index (0 = normal)", zero: true,
        events: ["2008-09-15", "2007-09-18"],
      },
      {
        when: "2009 – 2010", title: "Wall Street calms down; Main Street doesn't",
        text: `Markets steadied in 2009, but the damage moved to households. Unemployment peaked at ` +
              `${fmt(uPeak.v, 1)}% in ${monthName(uPeak.m)}. Mortgage delinquencies didn't top out until ` +
              `${monthName(dqPeak.m)}, at ${fmt(dqPeak.v, 1)}%, about ${times(dqPeak.v, dq05)} times their 2005 level. ` +
              `At the bottom, in ${monthName(homeLow.m)}, home prices were down ${fmt(Math.abs(homeLow.v), 1)}% from a year earlier.`,
        series: ["UNRATE", "DRSFRMACBS"], from: "2007-01", to: "2013-12", y: "%",
      },
      {
        when: "2020", title: "A different kind of shock",
        text: `In March 2020 the stress index jumped to ${fmt(covid.v, 1)} as the economy shut down. ` +
              `Then the Fed promised to buy corporate bonds, and the index was back below zero by ` +
              `${monthName(covidBack)}. With no housing bust underneath, the panic didn't turn into a ` +
              `slow-motion credit crisis the way 2008 did.`,
        series: ["STLFSI4"], from: "2019-01", to: "2021-12", y: "index (0 = normal)", zero: true,
        events: ["2020-03-23"],
      },
      {
        when: "Today", title: "Where the story stands now",
        text: `The stress index reads ${fmt(stlNow.v, 2)} for ${monthName(stlNow.m)}: ` +
              `${stlNow.v > 0 ? "more stressed than normal" : "calmer than normal"}. Home prices are ` +
              `${signed(homeNow.v)}% from a year earlier and unemployment is ${fmt(uNow.v, 1)}%. ` +
              (calmHouseholds
                ? `Missed mortgage payments (${fmt(dqNow.v, 1)}%) are nowhere near 2008 levels, so the household side of that story isn't repeating. `
                : `Missed mortgage payments are at ${fmt(dqNow.v, 1)}%, so household strain is worth watching. `) +
              `Check which lights are on in the heat map above, and the private-credit chart below, which has no 2008 to compare with.`,
        series: ["STLFSI4"], from: "2000-01", to: null, y: "index (0 = normal)", zero: true,
        events: ["2008-09-15", "2020-03-23"],
      },
    ];
  }

  /* -------------------------------------------------- chart */
  const PALETTE = [COLORS.amber, COLORS.blue];

  function datasetsFor(step) {
    return step.series.map((code, k) => ({
      label: LABELS[code],
      data: rows(code).map((p) => ({ x: Date.parse(p.m + "-01"), y: p.v })),
      borderColor: PALETTE[k], backgroundColor: PALETTE[k], borderWidth: 2,
      stepped: code === "DRSFRMACBS",
    }));
  }

  function show(i, list) {
    if (i === current || !chart) return;
    current = i;
    const step = list[i];
    chart.data.datasets = datasetsFor(step);
    chart.options.scales.x.min = Date.parse(step.from + "-01");
    chart.options.scales.x.max = step.to ? Date.parse(step.to + "-28") : undefined;
    chart.options.scales.y.title.text = step.y;
    chart.options.plugins.legend.display = step.series.length > 1;
    chart.options.plugins.zeroLine.enabled = !!step.zero;
    chart.options.plugins.eventLines.only = step.events || [];
    chart.update();
    document.getElementById("story-chart-title").textContent = `${step.when}: ${step.title}`;
    document.querySelectorAll(".story-step").forEach((n, k) => n.classList.toggle("active", k === i));
    document.querySelectorAll(".story-dot").forEach((n, k) => n.classList.toggle("active", k === i));
  }

  async function init() {
    const box = document.getElementById("story-steps");
    if (!box || !window.Chart) return;
    const data = await getJSON("/api/story");
    for (const [code, pts] of Object.entries(data.series)) {
      S[code] = pts.map(([m, v]) => ({ m: m.slice(0, 7), v: Number(v) }));
    }
    if (!rows("STLFSI4").length) {
      box.replaceChildren(el("p", { class: "muted" }, "The story needs data back to 2000. Run the loader."));
      return;
    }
    // Short labels for the event lines drawn in the story
    const short = { "2007-04-02": "New Century fails", "2007-08-09": "BNP freezes funds",
                    "2008-03-16": "Bear Stearns", "2008-09-15": "Lehman", "2007-09-18": "Fed starts cutting",
                    "2020-03-23": "Fed backstop" };
    CST.state.events.forEach((e) => { if (short[e.event_date]) e.short = short[e.event_date]; });

    const list = steps();
    const dots = document.getElementById("story-progress");
    box.replaceChildren();
    list.forEach((s, i) => {
      const art = el("article", { class: "story-step", "data-step": String(i) });
      art.append(el("div", { class: "story-when" }, s.when), el("h3", {}, s.title), el("p", {}, s.text));
      box.append(art);
      const dot = el("button", { class: "story-dot", "aria-label": `${s.when}: ${s.title}` });
      dot.addEventListener("click", () => art.scrollIntoView({ behavior: CST.reducedMotion() ? "auto" : "smooth", block: "center" }));
      dots.append(dot);
    });

    const options = CST.baseOptions({ yTitle: list[0].y });
    options.animation = CST.reducedMotion() ? false : { duration: 650, easing: "easeInOutCubic" };
    options.plugins.decimation = { enabled: false };
    options.plugins.recessionBands = { enabled: true };
    options.plugins.zeroLine = { enabled: true };
    options.plugins.eventLines = { enabled: true, labels: true, only: [] };
    chart = new Chart(document.getElementById("chart-story"), {
      type: "line", data: { datasets: [] },
      plugins: [CST.recessionBands, CST.eventLines, CST.zeroLine], options,
    });
    show(0, list);

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) show(Number(e.target.dataset.step), list);
    }, { rootMargin: "-45% 0px -45% 0px" });
    box.querySelectorAll(".story-step").forEach((n) => io.observe(n));
  }

  return { init };
})();
