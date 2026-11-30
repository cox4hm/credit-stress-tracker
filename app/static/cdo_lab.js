/* Build-a-CDO: one-factor Gaussian copula (Vasicek large-pool) tranche model.
   Everything runs in the browser; no data needed.

   For a market "state" Z ~ N(0,1), the share of loans that default is
       DR(Z) = Φ( (Φ⁻¹(PD) − √ρ · Z) / √(1 − ρ) )
   and the pool loses (1 − recovery) · DR(Z). We evaluate 4,000 evenly spaced
   quantiles of Z (no randomness, so the picture doesn't flicker). */
"use strict";

window.CDOLab = (() => {
  const RECOVERY = 0.40;
  const N = 4000;
  const TRANCHES = [  // attach / detach as share of the pool, top of tower first
    { key: "super", name: "Super senior", rating: "AAA", a: 0.15, d: 1.00, weight: 3.2 },
    { key: "senior", name: "Senior", rating: "AA–A", a: 0.07, d: 0.15, weight: 1.6 },
    { key: "mezz", name: "Mezzanine", rating: "BBB", a: 0.03, d: 0.07, weight: 1.3 },
    { key: "equity", name: "Equity", rating: "unrated", a: 0.00, d: 0.03, weight: 1.1 },
  ];

  /* ---------- normal distribution helpers ---------- */
  function normCdf(x) {
    // Abramowitz & Stegun 7.1.26 via erf, |error| < 1.5e-7
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
                  + 0.254829592) * t * Math.exp(-(x * x) / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  function normInv(p) {
    // Acklam's rational approximation, relative error < 1.2e-9
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.3577518672690, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const lo = 0.02425, hi = 1 - lo;
    let q, r;
    if (p < lo) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
             ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p > hi) {
      q = Math.sqrt(-2 * Math.log(1 - p));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
              ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
           (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }

  const Z = Array.from({ length: N }, (_, i) => normInv((i + 0.5) / N));

  /* ---------- the model ---------- */
  function simulate(pd, rho) {
    const k = normInv(pd);
    const sr = Math.sqrt(rho), s1 = Math.sqrt(1 - rho);
    const losses = Z.map((z) => (1 - RECOVERY) * normCdf((k - sr * z) / s1));
    const tranches = TRANCHES.map((t) => {
      let el = 0, hit = 0, wiped = 0;
      for (const L of losses) {
        const part = Math.min(Math.max(L - t.a, 0), t.d - t.a) / (t.d - t.a);
        el += part;
        if (part > 0) hit++;
        if (part >= 0.999) wiped++;
      }
      return { ...t, expectedLoss: el / N, pHit: hit / N, pWiped: wiped / N };
    });
    const sorted = [...losses].sort((x, y) => x - y);
    return {
      losses,
      tranches,
      meanLoss: losses.reduce((s, x) => s + x, 0) / N,
      p95: sorted[Math.floor(0.95 * N)],
      p99: sorted[Math.floor(0.99 * N)],
    };
  }

  /* ---------- rendering ---------- */
  const pct = (x, d = 1) => (100 * x).toFixed(d) + "%";

  function oneIn(p) {
    if (p <= 0) return "practically never (less than 1 in 4,000 scenarios)";
    if (p >= 0.5) return `in ${pct(p, 0)} of scenarios`;
    return `in about 1 of every ${Math.round(1 / p).toLocaleString()} scenarios`;
  }

  function renderTower(result) {
    const tower = document.getElementById("tower");
    tower.replaceChildren();
    for (const t of result.tranches) {
      const block = document.createElement("div");
      block.className = "block block-" + t.key;
      block.style.flexGrow = t.weight;
      if (t.pWiped > 0.25) block.classList.add("shaky");
      if (t.pWiped > 0.6) block.classList.add("toppled");

      const fill = document.createElement("div");
      fill.className = "block-fill";
      fill.style.height = pct(Math.min(t.expectedLoss, 1), 2);
      if (t.expectedLoss < 0.0005) fill.style.borderTopWidth = "0";

      const label = document.createElement("div");
      label.className = "block-label";
      const name = document.createElement("strong");
      name.textContent = `${t.name} · ${t.rating}`;
      const range = document.createElement("span");
      range.className = "block-range";
      range.textContent = `absorbs losses from ${pct(t.a, 0)} to ${pct(t.d, 0)} of the pool`;
      const stat = document.createElement("span");
      stat.className = "block-stat";
      stat.textContent = `expected loss ${pct(t.expectedLoss)} · any hit ${pct(t.pHit)}`;
      label.append(name, range, stat);
      block.append(fill, label);
      tower.append(block);
    }
    document.getElementById("pool-stats").textContent =
      `Whole pool: average loss ${pct(result.meanLoss)} · bad year (1 in 20) ${pct(result.p95)} · ` +
      `disaster (1 in 100) ${pct(result.p99)}`;
  }

  function renderDistribution(result) {
    const svg = document.getElementById("dist");
    const W = 300, H = 170, padL = 30, padB = 26, padT = 8, padR = 6;
    const maxLoss = 1 - RECOVERY, bins = 40;  // worst case: every loan defaults
    const counts = new Array(bins).fill(0);
    for (const L of result.losses) counts[Math.min(bins - 1, Math.floor(L / maxLoss * bins))]++;
    const maxC = Math.max(...counts);
    const bw = (W - padL - padR) / bins;
    const ns = "http://www.w3.org/2000/svg";
    svg.replaceChildren();

    const add = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el);
      return el;
    };
    // tranche bands in the background
    for (const t of TRANCHES) {
      const x0 = padL + (Math.min(t.a, maxLoss) / maxLoss) * (W - padL - padR);
      const x1 = padL + (Math.min(t.d, maxLoss) / maxLoss) * (W - padL - padR);
      add("rect", { x: x0, y: padT, width: Math.max(0, x1 - x0), height: H - padT - padB,
                    class: "band band-" + t.key });
    }
    counts.forEach((c, i) => {
      const h = maxC ? (c / maxC) * (H - padT - padB) : 0;
      add("rect", { x: padL + i * bw + 0.5, y: H - padB - h, width: Math.max(bw - 1, 0.5), height: h, class: "bar" });
    });
    add("line", { x1: padL, y1: H - padB, x2: W - padR, y2: H - padB, class: "axis" });
    for (const tick of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]) {
      const x = padL + (tick / maxLoss) * (W - padL - padR);
      const anchor = tick === 0 ? "start" : tick >= maxLoss - 1e-9 ? "end" : "middle";
      const t = add("text", { x, y: H - 8, "text-anchor": anchor, class: "tick" });
      t.textContent = pct(tick, 0);
    }
    const lbl = add("text", { x: W - padR, y: padT + 10, "text-anchor": "end", class: "tick" });
    lbl.textContent = "pool loss →";
  }

  function narrate(pd, rho, result) {
    const top = result.tranches[0], mezz = result.tranches[2];
    const corr = rho < 0.15 ? "mostly fail independently" : rho < 0.4 ? "tend to fail in clusters" : "tend to fail all at once";
    return `If each loan has a ${pct(pd, 1)} chance of defaulting and loans ${corr}, ` +
      `the "AAA" super-senior slice takes a loss ${oneIn(top.pHit)}, ` +
      `and the BBB mezzanine slice is wiped out ${oneIn(mezz.pWiped)}.`;
  }

  /* ---------- wiring ---------- */
  let todayPd = null;

  function update() {
    const pd = Number(document.getElementById("pd").value) / 100;
    const rho = Number(document.getElementById("rho").value);
    document.getElementById("pd-val").textContent = pct(pd, 1);
    document.getElementById("rho-val").textContent = rho.toFixed(2);
    const result = simulate(pd, rho);
    renderTower(result);
    renderDistribution(result);
    document.getElementById("cdo-narration").textContent = narrate(pd, rho, result);
  }

  function setPreset(name) {
    const presets = {
      assumed: [5, 0.05],
      actual: [25, 0.5],
      today: [todayPd !== null ? todayPd : 20, 0.25],
    };
    const [pd, rho] = presets[name];
    document.getElementById("pd").value = pd;
    document.getElementById("rho").value = rho;
    update();
  }

  /** Called by app.js once the latest high-yield (or Baa) spread is known.
      Converts an annual spread into a rough 5-year default probability:
      hazard ≈ spread / (1 − recovery);  PD₅ = 1 − e^(−5·hazard). */
  function setTodayFromSpread(spreadPct) {
    if (spreadPct === null || spreadPct === undefined) return;
    const hazard = (spreadPct / 100) / (1 - RECOVERY);
    const pd5 = 1 - Math.exp(-5 * hazard);
    todayPd = Math.min(40, Math.max(0.5, Math.round(pd5 * 200) / 2));
    const btn = document.querySelector('[data-preset="today"]');
    if (btn) btn.title = `Implied by a ${spreadPct.toFixed(2)}% spread: about ${todayPd}% over 5 years`;
  }

  function init() {
    document.getElementById("pd").addEventListener("input", update);
    document.getElementById("rho").addEventListener("input", update);
    document.querySelectorAll("[data-preset]").forEach((b) =>
      b.addEventListener("click", () => setPreset(b.dataset.preset)));
    update();
  }

  return { init, simulate, setTodayFromSpread, normCdf, normInv };
})();
