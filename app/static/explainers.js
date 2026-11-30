/* Plain-English explainers ("Pause & explain" cutaways) and glossary.
   Edit freely: every chart's explanation lives here, not in the HTML. */
"use strict";

window.EXPLAINERS = {
  thenvsnow: {
    title: "Where today sits between \"fine\" and \"2008\"",
    analogy: "Picture a road with two signposts. The first says \"early 2007, everything feels normal.\" " +
             "The second says \"the worst moment of the crisis.\" Each bar shows how far down that road " +
             "an indicator has travelled today.",
    points: [
      "0% means the indicator looks like early 2007, before anyone was panicking.",
      "100% means it's as bad as its worst reading between mid-2007 and 2009.",
      "Only indicators with data from that era appear here, so the comparison is apples to apples.",
    ],
    watch: "Several bars creeping past 30–40% at the same time matters more than one bar spiking alone.",
  },

  stress: {
    title: "One number for \"how worried is the market?\"",
    analogy: "Think of a house with a smoke detector in every room. One beeping detector might be burnt " +
             "toast. Every detector beeping at once means you leave the house. The stress score listens to " +
             "all the detectors together.",
    points: [
      "Each indicator is ranked against its own history: 0 is its calmest day on record, 100 its worst.",
      "The score is a weighted average of those ranks, recalculated by the database every day.",
      "Late 2008 scores in the 90s. Below 40 is calm; 60+ means several alarms are going off together.",
    ],
    watch: "Fast climbs matter more than the level. The score rose for months before Lehman failed.",
  },

  spreads: {
    title: "The \"you might not pay me back\" surcharge",
    analogy: "If the government borrows at 4% and a shaky company has to pay 9%, that extra 5% is the " +
             "spread. It's what lenders charge for the risk of not getting their money back, like a higher " +
             "deposit for a tenant with a patchy rental history.",
    points: [
      "Baa = companies at the bottom of \"investment grade\". Its history goes back to the 1980s, so it shows 2008.",
      "High-yield (junk) and investment-grade spreads come from ICE indexes; FRED only shares recent years of those.",
      "Spreads tend to move before stocks do. Bond investors are usually the first to get nervous.",
    ],
    watch: "In late 2008 the Baa spread roughly tripled from its early-2007 level within about a year.",
  },

  dispersion: {
    title: "When lenders start choosing who they trust",
    analogy: "A teacher announces a surprise test. The students who studied barely react. The ones who " +
             "didn't start sweating. CCC-rated companies are the students who didn't study; BB-rated " +
             "companies are the ones who mostly did.",
    points: [
      "This line is the CCC spread minus the BB spread.",
      "A rising gap means lenders are punishing the weakest borrowers first.",
      "That's often the opening scene: trouble starts at the bottom and works its way up.",
    ],
    watch: "If this gap widens and then BB and investment-grade spreads start rising too, stress is spreading.",
  },

  rates: {
    title: "What it costs to borrow",
    analogy: "Interest rates are the price of money. The Fed sets the price of an overnight loan; markets " +
             "set the price of a 10-year loan; your mortgage rate is built on top of both. When the price " +
             "of money jumps, everyone who has to borrow again feels it.",
    points: [
      "Fed policy rate: the overnight rate the Federal Reserve targets. It went from 1% to over 5% in 2004–06.",
      "10-year Treasury: the benchmark for mortgages and long-term corporate loans.",
      "30-year mortgage rate: what a new home buyer actually pays.",
    ],
    watch: "Companies and households that borrowed cheaply and must refinance at today's rates are where the strain shows up.",
  },

  curve: {
    title: "Why a \"backwards\" yield curve makes people nervous",
    analogy: "A 10-year lease usually costs more per month than a 2-year one, because the landlord is " +
             "locked in longer. Lending works the same way. When short-term loans pay MORE than long-term " +
             "ones, the curve is \"inverted\". The market is betting rates will have to fall, usually " +
             "because something in the economy breaks.",
    points: [
      "The line is the 10-year Treasury yield minus the 2-year yield. Below zero = inverted.",
      "It inverted in 2000, 2006 and 2022. The first two were followed by recessions (gray bands).",
      "The warning usually comes early: a year or two before the trouble, not during it.",
    ],
    watch: "The curve often turns positive again just before a recession starts, as the Fed begins cutting.",
  },

  stressindex: {
    title: "The market's thermometer",
    analogy: "The St. Louis Fed blends 18 market readings (interest rates, spreads, volatility) into one " +
             "temperature. Zero is normal weather. Above zero, something is running a fever.",
    points: [
      "Above zero = more stress than average; below zero = calmer than average.",
      "It peaked above 8 in late 2008 and near 4 in March 2020.",
      "It's weekly and reacts within days, so it's one of the fastest lights on this page.",
    ],
    watch: "A spike that fades in weeks (2020) is different from one that keeps building for a year (2007–08).",
  },

  households: {
    title: "How credit trouble reaches kitchen tables",
    analogy: "Markets get the headlines, but a credit crisis becomes real when families miss payments. " +
             "Credit cards usually slip first, because people pay the mortgage before the card. " +
             "Job losses turn a slowdown into a wave of missed payments.",
    points: [
      "Mortgage and credit-card lines: share of balances at banks that are 30+ days past due (quarterly).",
      "Unemployment: share of people looking for work who can't find it (monthly).",
      "In 2008 markets panicked first; unemployment and mortgage delinquencies peaked a year or more later.",
    ],
    watch: "Card delinquencies rising while unemployment is still low points to stretched budgets, not job losses.",
  },

  heatmap: {
    title: "Twenty-six years of warning lights in one picture",
    analogy: "Each row is one warning light. Each thin column is one month. The brighter the cell, the more " +
             "stressed that light was compared with every other month since 2000. A crisis is when the " +
             "whole column lights up at once.",
    points: [
      "Every light is ranked against its own history, so a bright cell means \"unusual for this indicator\".",
      "Some lights are flipped so brighter always means worse: an inverted yield curve and falling home prices glow.",
      "The bar along the bottom counts how many lights were above their 80th percentile that month.",
    ],
    watch: "In 2008 the lights came on in order: the yield curve, then home prices, then markets, then jobs. Look for the same staircase.",
  },

  movers: {
    title: "Where every light sits, and which way it just moved",
    analogy: "Think of a class ranking. The dot is where an indicator ranks today among all its readings " +
             "on record; the hollow ring is where it ranked a week (or one release) earlier.",
    points: [
      "Right side = more stressed than most of its history. Left side = calmer.",
      "Daily and weekly data are compared with a week earlier; monthly and quarterly data with the previous release.",
      "The ICE junk-bond spreads only have three years of free history, so their ranks are against those three years.",
    ],
    watch: "Several dots jumping right in the same week matters more than any single big move.",
  },

  overlay: {
    title: "Laying today on top of 2006–2009",
    analogy: "Like holding this year's growth chart next to last year's: same scale, same number of months, " +
             "so you can see at a glance whether today is following the same path.",
    points: [
      "Gray: January 2006 to December 2009, the run-up, the crash and the aftermath. The dashed line marks Lehman.",
      "Amber: the most recent 48 months of each indicator.",
      "Each small chart has its own scale, shared by both lines.",
    ],
    watch: "Amber lines that start to bend the way the gray ones did in 2007 deserve a closer look.",
  },

  pcdr: {
    title: "Lending that happens behind closed doors",
    analogy: "Banks lend in a glass house where regulators can look in. Private credit funds lend in a house " +
             "with the curtains drawn. This monthly number from Fitch is one of the few peeks through the window.",
    points: [
      "Private credit = loans to companies made by investment funds instead of banks (roughly a $2 trillion market).",
      "Fitch counts as defaults the quiet ones too: paying interest with IOUs (PIK) or getting extensions under stress.",
      "Funds' own reported default rates are often much lower, and that gap is itself a warning sign.",
    ],
    watch: "Enter each new Fitch release on the Admin page. A climbing line with no public price to check it against is the 2007-style worry.",
  },

  cdo: {
    title: "Why the 'AAA' slices fell anyway",
    analogy: "Stack a tower of blocks. Each block is a slice of the loan pool. Losses eat the tower from the " +
             "bottom up: the equity block goes first, then the mezzanine, and so on. The top block gets a AAA " +
             "rating because it seems impossible for losses to reach that high.",
    points: [
      "Default chance = how likely each loan is to go bad. Correlation = whether loans go bad one at a time or all together.",
      "Low correlation: a few loans fail here and there and the bottom blocks soak it up. The top is safe.",
      "High correlation: in the bad scenarios, loans fail together, and losses can reach the top of the tower.",
      "Try it: at a 5% default chance, slide correlation from 0.05 to 0.5. The average pool loss doesn't change, but the AAA slice goes from essentially never being hit to being hit in about 1 of every 20 scenarios.",
    ],
    watch: "This is a simplified one-factor model (the same family that was used to rate CDOs), for learning only.",
  },
};

window.GLOSSARY = [
  ["Spread", "The extra interest a borrower pays over the government's rate. Bigger spread = lenders are more worried."],
  ["Basis point (bp)", "One hundredth of a percentage point. 100 bp = 1%."],
  ["Tranche", "A slice of a loan pool with its own place in line for payments and losses. French for \"slice\"."],
  ["CDO", "Collateralized debt obligation: a pool of debts cut into tranches and sold to investors."],
  ["CDS", "Credit default swap: insurance-like contract that pays out if a borrower defaults. Also used to bet on defaults."],
  ["Synthetic CDO", "A CDO built from CDS contracts instead of actual loans or bonds."],
  ["Correlation", "How much things fail together. The hidden variable that sank 2008-era CDOs."],
  ["Investment grade", "Ratings BBB-/Baa3 and above. Below that is high-yield, a.k.a. junk."],
  ["Yield curve", "Interest rates across loan lengths. Inverted = short-term rates above long-term ones."],
  ["Private credit", "Corporate loans made by investment funds rather than banks, with little public pricing."],
  ["PIK", "Payment in kind: paying interest with more debt instead of cash. Under stress, a quiet default."],
  ["Bespoke tranche", "A single custom slice of credit risk built for one buyer, the post-2008 descendant of the CDO."],
];
