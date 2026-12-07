// GEWS Watch Console — frontend. Every number here comes from the backend API (/api/*),
// which reads the pipeline's committed outputs; nothing is recomputed in the browser.

const BAND_LABEL = { high: "High", concern: "Concern", watch: "Watch", ok: "Low", cannot_assess: "Cannot assess" };
const SIGNALS = ["lake_area_km2", "velocity_trend", "velocity_accel", "sar_backscatter_change", "thermal_index"];
const SIGNAL_LABEL = {
  lake_area_km2: "Lake area (km²)", velocity_trend: "Glacier speed", velocity_accel: "Glacier accel.",
  sar_backscatter_change: "Radar change", thermal_index: "Thermal index",
};

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const bandColor = (b) => css({ high: "--high", concern: "--concern", watch: "--watch", ok: "--ok" }[b] || "--abst");

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const fmt = (v, d = 3) => (v === null || v === undefined || Number.isNaN(v)) ? "—"
  : typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(d)) : v;
const pill = (cls, text) => `<span class="pill ${cls}">${text}</span>`;

function kpis(el, items) {
  document.getElementById(el).innerHTML = items.map(([v, l]) =>
    `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join("");
}

function table(el, rows, cols, opts = {}) {
  const head = `<thead><tr>${cols.map((c) => `<th>${c.label || c.key}</th>`).join("")}</tr></thead>`;
  const body = rows.map((r) => {
    const cells = cols.map((c) => `<td>${c.render ? c.render(r[c.key], r) : fmt(r[c.key], c.digits)}</td>`).join("");
    return `<tr ${opts.onClick ? `class="clickable" data-key="${r[opts.key]}"` : ""}>${cells}</tr>`;
  }).join("");
  const t = document.getElementById(el);
  t.innerHTML = head + `<tbody>${body}</tbody>`;
  if (opts.onClick) t.querySelectorAll("tr.clickable").forEach((tr) =>
    tr.addEventListener("click", () => opts.onClick(tr.dataset.key)));
}

function layout(extra = {}) {
  return Object.assign({
    paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    font: { color: css("--ink"), size: 12 },
    margin: { l: 55, r: 20, t: 10, b: 45 },
    xaxis: { gridcolor: css("--line"), zerolinecolor: css("--line") },
    yaxis: { gridcolor: css("--line"), zerolinecolor: css("--line") },
    legend: { orientation: "h", y: -0.18 },
  }, extra);
}
// plotly.js v3 only accepts title objects, so expand any `title: "text"` shorthand;
// automargin keeps long category labels (lake / test names) from being clipped
function titles(lay) {
  for (const [k, v] of Object.entries(lay)) {
    if (!/^[xy]axis\d*$/.test(k)) continue;
    if (typeof v.title === "string") v.title = { text: v.title };
    v.automargin = true;
  }
  return lay;
}
const plot = (el, data, lay) => {
  data.forEach((t) => { if (t.colorbar && typeof t.colorbar.title === "string") t.colorbar.title = { text: t.colorbar.title }; });
  return Plotly.react(el, data, titles(layout(lay)), { responsive: true, displaylogo: false });
};

let STATE = { thresholds: { watch: 0.5, concern: 0.7, high: 0.85 } };

function thresholdShapes(axis = "y") {
  return Object.entries(STATE.thresholds).map(([b, v]) => ({
    type: "line", xref: "paper", x0: 0, x1: 1, yref: axis, y0: v, y1: v,
    line: { color: bandColor(b), width: 1, dash: "dot" },
  }));
}


// ---------------- GLOFNet Risk Monitoring ----------------

async function loadWatch() {

  const [s, wl] = await Promise.all([
    api("/api/summary"),
    api("/api/watchlist")
  ]);

  STATE.thresholds = s.thresholds;

  document.getElementById("versions").textContent =
    `Model ${s.model_version} · Data ${s.data_version} · Updated ${s.outputs_updated.models}`;

  const b = s.latest_bands;

  kpis("watch-kpis", [
    [s.n_lakes, "Monitored lakes"],
    [b.high ?? 0, "High risk"],
    [b.concern ?? 0, "Concern"],
    [b.watch ?? 0, "Watch status"],
    [b.ok ?? 0, "Low risk"],
    [b.cannot_assess ?? 0, "Cannot assess"],
    [s.n_windows.toLocaleString(), "Observation windows"]
  ]);

  const search = document.getElementById("watch-search");
  const filter = document.getElementById("watch-filter");
  const count = document.getElementById("watch-count");
  const exportBtn = document.getElementById("export-watch");
  const sel = document.getElementById("lake-select");

  let filteredRows = [...wl];

  const columns = [
    {
      key: "lake",
      label: "Lake name"
    },
    {
      key: "band",
      label: "Risk status",
      render: (v) => pill(v, BAND_LABEL[v] || v)
    },
    {
      key: "risk_score",
      label: "Risk score",
      digits: 2
    },
    {
      key: "driver",
      label: "Risk driver"
    },
    {
      key: "observability",
      label: "Visibility",
      render: (v) =>
        v == null ? "—" : `${Math.round(v * 100)}%`
    },
    {
      key: "date",
      label: "Observation date"
    }
  ];

  function highlightSelected() {
    document.querySelectorAll("#watch-table tbody tr")
      .forEach((row) => {
        row.classList.toggle(
          "selected",
          row.dataset.key === sel.value
        );
      });
  }

  function openLake(lake) {
    if (!lake) return;

    sel.value = lake;
    highlightSelected();

    loadLake(lake).catch((err) => {
      document.getElementById("lake-meta").textContent =
        `Unable to load lake details: ${err.message}`;
    });
  }

  function renderWatchTable() {

    const query = search.value.trim().toLowerCase();
    const risk = filter.value;

    filteredRows = wl.filter((row) => {

      const matchesSearch = String(row.lake)
        .replaceAll("_", " ")
        .toLowerCase()
        .includes(query.replaceAll("_", " "));

      const matchesRisk =
        risk === "all" || row.band === risk;

      return matchesSearch && matchesRisk;
    });

    count.textContent =
      `Showing ${filteredRows.length} of ${wl.length} lakes`;

    exportBtn.disabled = filteredRows.length === 0;

    if (filteredRows.length === 0) {

      document.getElementById("watch-table").innerHTML =
        `<tbody>
          <tr>
            <td class="empty-state" colspan="6">
              No lakes match your search or filter.
            </td>
          </tr>
        </tbody>`;

      return;
    }

    table("watch-table", filteredRows, columns, {
      key: "lake",
      onClick: openLake
    });

    highlightSelected();
  }

  // Search and category filters

  search.oninput = renderWatchTable;
  filter.onchange = renderWatchTable;

  // Lake selector

  sel.replaceChildren(
    ...wl.map((r) => new Option(
      r.lake.replaceAll("_", " "),
      r.lake
    ))
  );

  sel.onchange = () => openLake(sel.value);

  // Download current filtered assessments

  exportBtn.onclick = () => {

    const headers = [
      "lake",
      "band",
      "risk_score",
      "driver",
      "observability",
      "date"
    ];

    const escapeCSV = (value) => {

      let text = String(value ?? "");

      // Prevent spreadsheet formula injection
      if (
        typeof value === "string" &&
        /^[\s]*[=+\-@]/.test(text)
      ) {
        text = "'" + text;
      }

      return `"${text.replaceAll('"', '""')}"`;
    };

    const csv = [
      headers.join(","),
      ...filteredRows.map((row) =>
        headers.map((key) =>
          escapeCSV(row[key])
        ).join(",")
      )
    ].join("\r\n");

    const blob = new Blob(
      ["\uFEFF", csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
      `glofnet_assessments_${new Date()
        .toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  renderWatchTable();

  if (wl.length > 0) {
    openLake(wl[0].lake);
  } else {
    document.getElementById("lake-meta").textContent =
      "No lake assessments are available.";
  }
}


async function loadLake(lake) {
  const rows = await api(`/api/lakes/${lake}/scores`);
  const assessed = rows.filter((r) => r.status === "assessed");
  const abst = rows.filter((r) => r.status !== "assessed");
  plot("lake-chart", [
    { x: assessed.map((r) => r.date), y: assessed.map((r) => r.risk_score), type: "scatter", mode: "lines",
      name: "risk", line: { color: css("--muted"), width: 1 }, hoverinfo: "skip" },
    { x: assessed.map((r) => r.date), y: assessed.map((r) => r.risk_score), type: "scatter", mode: "markers",
      name: "assessed window", marker: { size: 5, color: assessed.map((r) => bandColor(r.band)) },
      text: assessed.map((r) => `${BAND_LABEL[r.band]} · ${r.driver || ""}`),
      hovertemplate: "%{x|%d %b %Y}<br>risk %{y:.2f}<br>%{text}<extra></extra>" },
    { x: abst.map((r) => r.date), y: abst.map(() => -0.04), type: "scatter", mode: "markers",
      name: "cannot assess", marker: { symbol: "line-ns-open", size: 8, color: css("--abst") },
      text: abst.map((r) => r.reason), hovertemplate: "%{x|%d %b %Y}<br>cannot assess: %{text}<extra></extra>" },
  ], { yaxis: { range: [-0.08, 1.02], title: "risk score", gridcolor: css("--line") }, shapes: thresholdShapes() });
  const last = rows[rows.length - 1];
  document.getElementById("lake-meta").innerHTML =
    `<b>${rows.length}</b> windows · <b>${assessed.length}</b> assessed · <b>${abst.length}</b> cannot assess · ` +
    `peak risk <b>${fmt(Math.max(...assessed.map((r) => r.risk_score)), 2)}</b> · last window ${last.date.slice(0, 10)}`;
}

// ---------------- Data ----------------
async function loadData() {
  const ov = await api("/api/data/overview");
  const t = ov.totals;
  kpis("data-kpis", [
    [t.lakes, "lakes in data cube"], [t.windows.toLocaleString(), "10-day windows"], [t.dem_lakes, "lakes with DEM"],
    ...SIGNALS.map((s) => [`${t.signal_coverage_pct[s]}%`, `${SIGNAL_LABEL[s]} coverage`]),
  ]);
  const lakes = ov.lakes.map((r) => r.lake);
  plot("coverage-chart", [{
    type: "heatmap", y: lakes, x: SIGNALS.map((s) => SIGNAL_LABEL[s]).concat(["Observability"]),
    z: ov.lakes.map((r) => SIGNALS.map((s) => r[`${s}_coverage_pct`]).concat([Math.round(r.mean_observability * 100)])),
    colorscale: [[0, "#0d131b"], [1, "#4ff0a0"]], zmin: 0, zmax: 100, colorbar: { title: "%" },
    hovertemplate: "%{y}<br>%{x}: %{z}%<extra></extra>",
  }], { margin: { l: 140, r: 10, t: 10, b: 70 }, yaxis: { autorange: "reversed", tickfont: { size: 10 } } });

  table("dem-table", ov.dem, Object.keys(ov.dem[0] || {}).map((k) => ({ key: k, digits: 1 })));
  table("inventory-table", ov.lakes, [
    { key: "lake" }, { key: "windows" }, { key: "start" }, { key: "end" },
    { key: "mean_observability", label: "mean obs.", digits: 2 },
    ...SIGNALS.map((s) => ({ key: `${s}_coverage_pct`, label: `${SIGNAL_LABEL[s]} %`, digits: 1 })),
  ]);

  const sel = document.getElementById("data-lake-select");
  sel.innerHTML = lakes.map((l) => `<option>${l}</option>`).join("");
  sel.value = lakes.includes("south_lhonak") ? "south_lhonak" : lakes[0];
  sel.onchange = () => loadDataLake(sel.value);
  loadDataLake(sel.value);
}

async function loadDataLake(lake) {
  const d = await api(`/api/data/${lake}`);
  const x = d.windows.map((r) => r.window);
  const pal = ["#2f5fd0", "#c2185b", "#00897b", "#ef6c00", "#6a1b9a"];
  const traces = SIGNALS.map((s, i) => ({
    x, y: d.windows.map((r) => r[s]), type: "scatter", mode: "lines+markers", connectgaps: false,
    name: SIGNAL_LABEL[s], line: { color: pal[i], width: 1.2 }, marker: { size: 3 },
    xaxis: "x", yaxis: i ? `y${i + 1}` : "y",
  }));
  const axes = {};
  SIGNALS.forEach((s, i) => { axes[i ? `yaxis${i + 1}` : "yaxis"] = { title: { text: SIGNAL_LABEL[s], font: { size: 10 } }, gridcolor: css("--line") }; });
  plot("signals-chart", traces, Object.assign({ grid: { rows: 5, columns: 1, pattern: "coupled" }, showlegend: false,
    margin: { l: 70, r: 10, t: 10, b: 30 } }, axes));

  const px = d.per_signal.map((r) => r.date);
  plot("persignal-chart", SIGNALS.map((s, i) => ({
    x: px, y: d.per_signal.map((r) => r[`s_${s}`]), type: "scatter", mode: "lines",
    name: SIGNAL_LABEL[s], line: { color: pal[i], width: 1 },
  })), { yaxis: { title: "anomaly score 0–1", gridcolor: css("--line") } });

  table("stats-table", d.stats, Object.keys(d.stats[0]).map((k) => ({ key: k, digits: 3,
    render: k === "signal" ? (v) => SIGNAL_LABEL[v] || v : undefined })));
}

// ---------------- Modelling ----------------
function v2table(rows) {
  const el = document.getElementById("v2-table"), note = document.getElementById("v2-note");
  if (!rows || rows.length < 2) { el.innerHTML = ""; note.textContent = "Run python run_pipeline.py to generate the v1 vs v2 comparison."; return; }
  const [v1, v2] = rows;
  const L = [["event_rank_40d", "South Lhonak rank among lakes, 40 d before burst (1 = highest)"], ["event_rank_180d", "... 180 d before burst"],
    ["event_peak_runup_40d", "South Lhonak peak score, 40 d before burst"], ["lead_wk_watch", "lead time at Watch (weeks)"],
    ["lead_wk_concern", "lead time at Concern (weeks)"], ["lead_wk_high", "lead time at High, sustained (weeks)"],
    ["pct_control_windows_watch", "calm-lake windows at or above Watch (%)"], ["pct_control_windows_concern", "calm-lake windows at or above Concern (%)"],
    ["pct_control_windows_high", "calm-lake windows at or above High (%)"], ["false_alarms_per_lake_year_concern", "false alarms per lake-year (Concern)"],
    ["mean_share_lakes_concern_2019_2020", "share of lakes at Concern in 2019-2020 (common-mode artefact)"]];
  const f = (v) => (v === null || v === undefined || v === "" ? "never" : v);
  el.innerHTML = "<thead><tr><th>Metric</th><th>v1</th><th>v2</th></tr></thead><tbody>" +
    L.map(([k, t]) => `<tr><td>${t}</td><td>${f(v1[k])}</td><td><b>${f(v2[k])}</b></td></tr>`).join("") + "</tbody>";
  note.textContent = "v2 keeps v1's per-signal detectors and changes the fusion: peer-relative scores, corroboration, annual-signal cap, budget calibration. One confirmed outburst cannot prove predictive skill; see models/MODEL_V2_NOTE.md.";
}

async function loadModel() {
  const m = await api("/api/model");
  const c = m.config, bc = m.band_counts;
  const total = Object.values(bc).reduce((a, b) => a + b, 0);
  kpis("model-kpis", [
    [c.detector.replace("_", " "), "production detector"], [c.n_assessed.toLocaleString(), "windows scored"],
    [`p = ${c.p_norm}`, "fusion p-norm"],
    ...Object.entries(bc).map(([b, n]) => [`${(100 * n / total).toFixed(1)}%`, `${BAND_LABEL[b]} windows`]),
  ]);

  v2table(m.v1_vs_v2);
  const det = m.detector_comparison;
  plot("detector-chart", [
    { x: det.map((r) => r.detector), y: det.map((r) => r.peak_runup_southlhonak), type: "bar", name: "peak run-up (South Lhonak)",
      marker: { color: det.map((r) => r.detector === c.detector ? css("--accent") : "#5b8cff") }, text: det.map((r) => r.peak_runup_southlhonak), textposition: "outside" },
    { x: det.map((r) => r.detector), y: det.map((r) => r.false_alarm_pct_other_lakes), type: "scatter", mode: "lines+markers+text",
      name: "false-alarm % (other lakes)", yaxis: "y2", line: { color: css("--high") }, text: det.map((r) => `${r.false_alarm_pct_other_lakes}%`), textposition: "top center" },
  ], { yaxis: { title: "peak run-up", range: [0, 1.1], gridcolor: css("--line") },
       yaxis2: { title: "false-alarm %", overlaying: "y", side: "right", range: [0, 50], showgrid: false }, margin: { l: 55, r: 55, t: 10, b: 45 } });

  const ab = m.ablation;
  plot("ablation-chart", [{
    y: ab.map((r) => r.config.replace("drop_", "drop ").replace("all_signals", "all signals")), x: ab.map((r) => r.peak_runup),
    type: "bar", orientation: "h", text: ab.map((r) => r.peak_runup), textposition: "outside",
    marker: { color: ab.map((r) => r.config === "all_signals" ? css("--accent") : "#5b8cff") },
  }], { xaxis: { range: [0, 1], title: "peak run-up", gridcolor: css("--line") }, margin: { l: 170, r: 30, t: 10, b: 45 } });

  const h = m.risk_histogram, mids = h.edges.slice(0, -1).map((e, i) => (e + h.edges[i + 1]) / 2);
  const bandOf = (v) => v >= c.thresholds.high ? "high" : v >= c.thresholds.concern ? "concern" : v >= c.thresholds.watch ? "watch" : "ok";
  plot("hist-chart", [{ x: mids, y: h.counts, type: "bar", marker: { color: mids.map((v) => bandColor(bandOf(v))) },
    hovertemplate: "risk %{x:.3f}<br>%{y} windows<extra></extra>" }],
    { bargap: 0.05, xaxis: { title: "risk score", gridcolor: css("--line") }, yaxis: { title: "windows", gridcolor: css("--line") } });

  plot("year-chart", ["ok", "watch", "concern", "high", "cannot_assess"].map((b) => ({
    x: m.bands_by_year.map((r) => r.year), y: m.bands_by_year.map((r) => r[b]), type: "bar", name: BAND_LABEL[b],
    marker: { color: bandColor(b) },
  })), { barmode: "stack", yaxis: { title: "windows", gridcolor: css("--line") } });

  const dr = m.top_drivers.slice().reverse();
  plot("driver-chart", [{ y: dr.map((r) => r.driver), x: dr.map((r) => r.count), type: "bar", orientation: "h", marker: { color: css("--accent") } }],
    { margin: { l: 120, r: 20, t: 10, b: 40 }, xaxis: { title: "assessed windows naming this driver", gridcolor: css("--line") } });

  plot("weights-chart", [{ x: Object.keys(c.weights).map((k) => SIGNAL_LABEL[k]), y: Object.values(c.weights), type: "bar",
    marker: { color: "#4ff0a0" }, text: Object.values(c.weights), textposition: "outside" }],
    { yaxis: { range: [0, 0.4], title: "weight", gridcolor: css("--line") }, margin: { l: 55, r: 10, t: 10, b: 40 } });
  document.getElementById("config").innerHTML =
    `Isolation Forest: <b>${c.if_params.n_estimators}</b> trees, max_samples <b>${c.if_params.max_samples}</b>, contamination <b>${c.if_params.contamination}</b> · ` +
    `thresholds watch <b>${c.thresholds.watch}</b> / concern <b>${c.thresholds.concern}</b> / high <b>${c.thresholds.high}</b> · ` +
    `abstain if observability &lt; <b>${c.abstain.obs_floor}</b> or history &lt; <b>${c.abstain.min_history}</b> windows · spec <b>${c.spec}</b>`;

  table("abstain-table", m.abstain_reasons, [{ key: "reason" }, { key: "count" }]);
}

// ---------------- Evaluation ----------------
async function loadEval() {
  const e = await api("/api/evaluation"), r = e.report, lk = e.leak_and_generalisation;
  const lt = r.sikkim_lead_time_weeks;
  kpis("eval-kpis", [
    [lt.watch == null ? "missed" : `${lt.watch} wk`, "lead time at Watch"],
    [lt.concern == null ? "missed" : `${lt.concern} wk`, "lead time at Concern"],
    [lt.high == null ? "never" : `${lt.high} wk`, "lead time at High"],
    [r.false_alarm.watch.per_lake_year, "false alarms / lake-year (Watch)"],
    [`${r.cannot_assess.overall_pct}%`, "windows cannot assess"],
    [lk.leak_check.causal_ok ? "PASS" : "FAIL", "leak check (causal)"],
    [lk.unseen_lake[0].peak_preburst_risk_unseen, "South Lhonak peak, held out"],
  ]);

  const tr = e.sikkim_trajectory;
  const as = tr.filter((x) => x.status === "assessed");
  plot("trajectory-chart", [
    { x: as.map((x) => x.weeks_before), y: as.map((x) => x.risk_score), type: "scatter", mode: "lines+markers", name: "risk",
      marker: { color: as.map((x) => bandColor(x.band)), size: 7 }, line: { color: css("--muted") },
      text: as.map((x) => `${x.date} · ${x.driver || ""}`), hovertemplate: "%{x} wk before<br>risk %{y:.2f}<br>%{text}<extra></extra>" },
    { x: tr.filter((x) => x.status !== "assessed").map((x) => x.weeks_before), y: tr.filter((x) => x.status !== "assessed").map(() => -0.04),
      type: "scatter", mode: "markers", name: "cannot assess", marker: { symbol: "line-ns-open", size: 9, color: css("--abst") } },
  ], { xaxis: { autorange: "reversed", title: "weeks before burst (4 Oct 2023)", gridcolor: css("--line") },
       yaxis: { range: [-0.08, 1.02], title: "risk score", gridcolor: css("--line") }, shapes: thresholdShapes() });

  const sw = e.threshold_sweep;
  plot("sweep-chart", [
    { x: sw.map((x) => x.threshold), y: sw.map((x) => x.sikkim_lead_weeks), type: "scatter", mode: "lines+markers", name: "South Lhonak lead (weeks)",
      line: { color: css("--accent") }, marker: { symbol: sw.map((x) => x.sikkim_detected ? "circle" : "x"), size: 9 } },
    { x: sw.map((x) => x.threshold), y: sw.map((x) => x.control_false_alarms_per_lake_year), type: "scatter", mode: "lines+markers",
      name: "false alarms / lake-year", yaxis: "y2", line: { color: css("--high") } },
  ], { xaxis: { title: "alert threshold", gridcolor: css("--line") }, yaxis: { title: "lead time (weeks)", gridcolor: css("--line") },
       yaxis2: { title: "false alarms / lake-year", overlaying: "y", side: "right", showgrid: false }, margin: { l: 55, r: 55, t: 10, b: 45 } });

  const rows = Object.entries(r.detection).map(([b, d]) => Object.assign({ band: b }, d, r.false_alarm[b],
    { lead: lt[b] }));
  table("detection-table", rows, [
    { key: "band", label: "Band", render: (v) => pill(v, BAND_LABEL[v]) },
    { key: "detected", label: "Event detected", render: (v) => v ? `<span class="good">yes</span>` : `<span class="bad">no</span>` },
    { key: "lead", label: "Lead (wk)", digits: 1 },
    { key: "recall", label: "Recall", digits: 2 }, { key: "precision", label: "Precision", digits: 4 },
    { key: "episodes", label: "FA episodes" }, { key: "per_lake_year", label: "FA / lake-yr", digits: 2 },
    { key: "pct_windows", label: "% windows ≥ band", digits: 1 },
  ]);

  plot("fa-chart", [
    { x: rows.map((x) => BAND_LABEL[x.band]), y: rows.map((x) => x.per_lake_year), type: "bar", name: "per lake-year",
      marker: { color: rows.map((x) => bandColor(x.band)) }, text: rows.map((x) => x.per_lake_year), textposition: "outside" },
    { x: rows.map((x) => BAND_LABEL[x.band]), y: rows.map((x) => x.pct_windows), type: "scatter", mode: "lines+markers",
      name: "% of control windows", yaxis: "y2", line: { color: css("--muted") } },
  ], { yaxis: { title: "false alarms / lake-year", gridcolor: css("--line") },
       yaxis2: { title: "% windows", overlaying: "y", side: "right", showgrid: false, range: [0, 100] }, margin: { l: 55, r: 55, t: 10, b: 45 } });

  const l = lk.leak_check;
  document.getElementById("leak").innerHTML =
    `<p>Pre-event windows compared: <b>${l.pre_event_windows}</b></p>` +
    `<p>Max score difference, full history vs. truncated at the event: <b>${l.max_diff_causal.toExponential(2)}</b></p>` +
    `<p>Causal (no future data leaked backward): ${l.causal_ok ? '<span class="good">PASS</span>' : '<span class="bad">FAIL</span>'}</p>` +
    `<p>Deliberate-leak demo: using future data would shift the mean pre-event score by <b>${l.deliberate_leak_mean_shift.toFixed(3)}</b>, so the check is sensitive enough to catch a real leak.</p>`;

  const ctrl = lk.unseen_lake.filter((x) => x.role === "control"), ev = lk.unseen_lake.find((x) => x.role === "event");
  plot("unseen-chart", [{ x: ctrl.map((x) => x.lake), y: ctrl.map((x) => x.pct_windows_concern_unseen), type: "bar",
    marker: { color: "#5b8cff" }, text: ctrl.map((x) => `${x.pct_windows_concern_unseen}%`), textposition: "outside", name: "control lakes" }],
    { yaxis: { title: "% windows ≥ Concern (held out)", gridcolor: css("--line") }, showlegend: false,
      annotations: [{ xref: "paper", yref: "paper", x: 1, y: 1, xanchor: "right", showarrow: false,
        text: `<b>${ev.lake}</b> (event, held out): peak pre-burst risk <b>${ev.peak_preburst_risk_unseen}</b>` }] });

  table("failure-table", e.failure_cases, [
    { key: "lake" }, { key: "date" }, { key: "risk_score", label: "risk", digits: 2 },
    { key: "band", render: (v) => pill(v, BAND_LABEL[v]) }, { key: "driver" },
  ]);
}

// ---------------- Testing ----------------
async function runTests() {
  const btn = document.getElementById("run-tests"), st = document.getElementById("tests-status");
  btn.disabled = true; st.textContent = "running pytest…";
  try {
    const t = await api("/api/tests/run", { method: "POST" });
    st.textContent = `finished ${new Date().toLocaleTimeString()}`;
    kpis("test-kpis", [
      [t.cases.length, "tests collected"], [`<span class="good">${t.passed}</span>`, "passed"],
      [`<span class="${t.failed ? "bad" : ""}">${t.failed}</span>`, "failed"],
      [`${t.cases.length ? Math.round(100 * t.passed / t.cases.length) : 0}%`, "pass rate"], [`${t.elapsed_s}s`, "wall time"],
    ]);
    table("tests-table", t.cases, [
      { key: "name", label: "Test" }, { key: "outcome", render: (v) => pill(v, v) },
      { key: "time", label: "ms", render: (v) => (v * 1000).toFixed(1) }, { key: "message", render: (v) => v || "" },
    ]);
    const cs = t.cases.slice().reverse();
    plot("tests-chart", [{ y: cs.map((c) => c.name.replace(/^test_/, "")), x: cs.map((c) => c.time * 1000), type: "bar", orientation: "h",
      marker: { color: cs.map((c) => c.outcome === "passed" ? css("--ok") : css("--high")) } }],
      { margin: { l: 260, r: 20, t: 10, b: 40 }, xaxis: { title: "ms", gridcolor: css("--line") } });
    document.getElementById("tests-log").textContent = t.stdout + (t.stderr ? "\n" + t.stderr : "");
  } catch (err) { st.textContent = String(err); }
  btn.disabled = false;
}

async function rerunEval() {
  const btn = document.getElementById("rerun-eval"), st = document.getElementById("rerun-status");
  btn.disabled = true; st.textContent = "running gews_evaluation.py + gews_leak_gen.py…";
  try { await api("/api/pipeline/evaluate", { method: "POST" }); st.textContent = "done, results reloaded"; await loadEval(); }
  catch (err) { st.textContent = String(err); }
  btn.disabled = false;
}


// ---------------- GLOFNet Risk Analytics ----------------

async function loadAnalytics() {

    const rows = await api("/api/watchlist");

    const validNumber = value =>
        value !== null &&
        value !== undefined &&
        value !== "" &&
        Number.isFinite(Number(value));

    const assessed = rows.filter(row =>
        row.status === "assessed" &&
        validNumber(row.risk_score)
    );

    const bands = [
        "high",
        "concern",
        "watch",
        "ok",
        "cannot_assess"
    ];

    const counts = Object.fromEntries(
        bands.map(band => [
            band,
            rows.filter(row => row.band === band).length
        ])
    );


    // 1. Calculate summary metrics

    const mean = values => values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null;

    const averageRisk = mean(
        assessed.map(r => Number(r.risk_score))
    );

    const averageVisibility = mean(
        rows.filter(r => validNumber(r.observability))
            .map(r => Number(r.observability))
    );

    kpis("analytics-kpis", [

        [rows.length, "Monitored lakes"],

        [assessed.length, "Assessed lakes"],

        [counts.high, "High risk"],

        [counts.concern, "Concern"],

        [
            averageRisk === null
                ? "—"
                : averageRisk.toFixed(2),
            "Mean risk score"
        ],

        [
            averageVisibility === null
                ? "—"
                : `${(averageVisibility * 100).toFixed(1)}%`,
            "Mean observability"
        ]

    ]);


    // 2. Risk distribution donut chart

    await plot("analytics-distribution", [{

        type: "pie",

        labels: bands.map(b => BAND_LABEL[b]),

        values: bands.map(b => counts[b]),

        hole: 0.65,

        sort: false,

        marker: {
            colors: bands.map(b => bandColor(b))
        },

        textinfo: "percent",

        hovertemplate:
            "%{label}<br>%{value} lakes<extra></extra>"

    }], {

        margin: { l: 20, r: 20, t: 20, b: 45 },

        annotations: [{
            text: `<b>${rows.length}</b><br>Lakes`,
            x: 0.5,
            y: 0.5,
            showarrow: false,
            font: { size: 20 }
        }]

    });


    // 3. Top 10 risk ranking

    const ranking = [...assessed]
        .sort((a, b) => b.risk_score - a.risk_score)
        .slice(0, 10)
        .reverse();

    await plot("analytics-ranking", [{

        type: "bar",

        orientation: "h",

        x: ranking.map(r => Number(r.risk_score)),

        y: ranking.map(r =>
            r.lake.replaceAll("_", " ")
        ),

        marker: {
            color: ranking.map(r => bandColor(r.band))
        },

        text: ranking.map(r =>
            Number(r.risk_score).toFixed(2)
        ),

        textposition: "auto",

        hovertemplate:
            "%{y}<br>Risk score: %{x:.2f}<extra></extra>"

    }], {

        margin: { l: 150, r: 25, t: 15, b: 45 },

        xaxis: {
            title: "Risk score",
            range: [0, 1.05],
            gridcolor: css("--line")
        }

    });


    // 4. Risk driver frequency analysis

    const driverCounts = new Map();

    assessed.forEach(row => {

        const drivers = String(row.driver || "")
            .split(/\s*[·,;]\s*/)
            .map(driver => driver.trim())
            .filter(Boolean);

        new Set(drivers).forEach(driver => {

            driverCounts.set(
                driver,
                (driverCounts.get(driver) || 0) + 1
            );

        });

    });

    const drivers = [...driverCounts.entries()]
        .sort((a, b) => a[1] - b[1]);

    await plot("analytics-drivers", [{

        type: "bar",

        orientation: "h",

        y: drivers.map(item => item[0]),

        x: drivers.map(item => item[1]),

        marker: {
            color: css("--accent")
        },

        text: drivers.map(item => item[1]),

        textposition: "auto"

    }], {

        margin: { l: 130, r: 25, t: 15, b: 45 },

        xaxis: {
            title: "Number of lakes reporting driver",
            gridcolor: css("--line")
        }

    });


    // 5. Observability versus risk score

    const scatterRows = assessed.filter(row =>
        validNumber(row.observability)
    );

    const traces = bands
        .filter(band => band !== "cannot_assess")
        .map(band => {

            const group = scatterRows.filter(
                row => row.band === band
            );

            return {

                type: "scatter",

                mode: "markers",

                name: BAND_LABEL[band],

                x: group.map(r =>
                    Number(r.observability) * 100
                ),

                y: group.map(r =>
                    Number(r.risk_score)
                ),

                text: group.map(r => r.lake),

                marker: {
                    size: 10,
                    color: bandColor(band),
                    opacity: 0.85
                },

                hovertemplate:
                    "%{text}<br>" +
                    "Visibility: %{x:.1f}%<br>" +
                    "Risk score: %{y:.2f}<extra></extra>"

            };

        });

    await plot("analytics-visibility", traces, {

        xaxis: {
            title: "Observability (%)",
            range: [0, 105],
            gridcolor: css("--line")
        },

        yaxis: {
            title: "Risk score",
            range: [0, 1.05],
            gridcolor: css("--line")
        }

    });


    // 6. Observation freshness monitoring

    const dates = rows
        .map(row => Date.parse(row.date))
        .filter(Number.isFinite);

    const referenceDate = dates.length
        ? Math.max(...dates)
        : null;

    document.getElementById(
        "analytics-reference"
    ).textContent = referenceDate === null

        ? "No valid observation dates available."

        : "Newest available observation: " +
            new Date(referenceDate)
                .toISOString().slice(0, 10);


    const freshness = rows.map(row => {

        const observation = Date.parse(row.date);

        const age =
            referenceDate !== null &&
            Number.isFinite(observation)

                ? Math.floor(
                    (referenceDate - observation) / 86400000
                )

                : null;

        return {

            lake: row.lake,

            date: row.date,

            band: row.band,

            age_days: age,

            freshness: age === null

                ? "Unknown"

                : age === 0

                    ? "Newest"

                    : age <= 20

                        ? "Within 20 days"

                        : "Older than 20 days"

        };

    }).sort((a, b) =>
        (b.age_days ?? -1) - (a.age_days ?? -1)
    );


    table("analytics-freshness", freshness, [

        {
            key: "lake",
            label: "Lake"
        },

        {
            key: "date",
            label: "Observation date"
        },

        {
            key: "band",
            label: "Risk category",
            render: v => pill(v, BAND_LABEL[v] || v)
        },

        {
            key: "age_days",
            label: "Relative age (days)"
        },

        {
            key: "freshness",
            label: "Freshness status"
        }

    ]);

}

// ---------------- GLOFNet Data Quality ----------------
async function loadQuality() {
    const button = document.getElementById("quality-run");
    const download = document.getElementById("quality-download");
    const status = document.getElementById("quality-status");
    const filter = document.getElementById("quality-filter");
    button.disabled = true;
    download.disabled = true;
    status.textContent = "Validating available data...";
    try {
        const report = await api("/api/quality");
        const s = report.summary;
        // Escape report text before passing it to the legacy HTML table helper.
        const safe = value => String(value ?? "—").replace(/[&<>"']/g, c => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        }[c]));
        kpis("quality-kpis", [
            [s.quality_score == null ? "—" : `${s.quality_score.toFixed(2)}%`, "Validation pass rate"],
            [s.watchlist_rows, "Watch-list records"],
            [s.coordinate_rows, "Coordinate records"],
            [s.total_checks, "Executed checks"],
            [s.passed_checks, "Passed checks"],
            [s.warnings, "Warnings"],
            [s.errors, "Errors"]
        ]);
        table("quality-checks", report.checks, [
            { key: "dataset", label: "Dataset", render: safe },
            { key: "check", label: "Validation rule", render: safe },
            { key: "passed", label: "Passed" },
            { key: "warnings", label: "Warnings" },
            { key: "errors", label: "Errors" },
            { key: "total", label: "Executed" }
        ]);
        function renderIssues() {
            const rows = report.issues.filter(r => filter.value === "all" || r.severity === filter.value);
            document.getElementById("quality-count").textContent = `Showing ${rows.length} of ${report.issues.length} issues`;
            if (!rows.length) {
                document.getElementById("quality-issues").innerHTML = '<tbody><tr><td class="empty-state" colspan="5">No matching issues.</td></tr></tbody>';
                return;
            }
            table("quality-issues", rows, [
                { key: "severity", label: "Severity", render: v => pill(v === "error" ? "failed" : "watch", safe(v)) },
                { key: "dataset", label: "Dataset", render: safe },
                { key: "lake", label: "Lake", render: safe },
                { key: "check", label: "Rule", render: safe },
                { key: "message", label: "Details", render: safe }
            ]);
        }
        filter.onchange = renderIssues;
        renderIssues();
        const datasets = ["watchlist", "coordinates"];
        await plot("quality-chart", [
            ["passed", "Passed", css("--ok")],
            ["warnings", "Warnings", css("--watch")],
            ["errors", "Errors", css("--high")]
        ].map(([field, name, color]) => ({
            type: "bar", name, x: datasets,
            y: datasets.map(d => report.checks.filter(r => r.dataset === d).reduce((sum, r) => sum + r[field], 0)),
            marker: { color }
        })), { barmode: "stack", yaxis: { title: "Executed checks", gridcolor: css("--line") } });
        status.textContent = `${report.scope}. Generated ${new Date(report.generated_at).toLocaleString()}.`;
        download.onclick = () => {
            const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `glofnet_quality_${report.generated_at.slice(0, 10)}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
        download.disabled = false;
    } catch (error) {
        status.textContent = `Validation failed: ${error.message}`;
        throw error;
    } finally {
        button.disabled = false;
        button.onclick = () => loadQuality().catch(error => console.error(error));
    }
}

// ---------------- GLOFNet Research Events ----------------
async function loadEvents() {
    const el = id => document.getElementById(id);
    const safe = value => String(value ?? '—').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const status = el('event-status');
    const sync = el('event-sync'), refresh = el('event-refresh'), exp = el('event-export');
    const ack = el('event-ack'), note = el('event-note');
    let rows = [], filtered = [], selected = null, busy = false, revision = 0;
    const setBusy = value => {
        busy = value;
        sync.disabled = refresh.disabled = value;
        exp.disabled = value || !filtered.length;
        ack.disabled = note.disabled = value || !selected || selected.status !== 'pending';
    };
    const text = (v, d=2) => v == null ? '—' : Number(v).toFixed(d);
    const formatTime = v => v ? new Date(v).toLocaleString() : '—';
    function render() {
        const query = el('event-search').value.trim().toLowerCase().replaceAll('_',' ');
        const band = el('event-band').value, review = el('event-review').value;
        filtered = rows.filter(r => r.lake.toLowerCase().replaceAll('_',' ').includes(query) &&
            (band === 'all' || r.band === band) && (review === 'all' || r.status === review));
        el('event-count').textContent = `Showing ${filtered.length} of ${rows.length} stored events`;
        exp.disabled = busy || !filtered.length;
        table('event-table', filtered, [
            {key:'id', label:'ID'}, {key:'lake', label:'Lake', render:safe},
            {key:'observation_date',label:'Observation date',render:safe},
            {key:'band',label:'Risk category',render:v=>pill(v,safe(BAND_LABEL[v] || v))},
            {key:'risk_score',label:'Score',render:v=>text(v)},
            {key:'driver',label:'Driver',render:safe},
            {key:'status',label:'Review',render:v=>pill(v==='acknowledged'?'passed':'watch',safe(v))}
        ], {key:'id',onClick:id=>{if(!busy) selectEvent(Number(id)).catch(e=>{status.textContent=e.message;});}});
        if (!filtered.length) el('event-table').innerHTML = '<tbody><tr><td class="empty-state">No matching events. Import watch-list events to populate the register.</td></tr></tbody>';
        document.querySelectorAll('#event-table tr[data-key]').forEach(tr=>tr.classList.toggle('selected',Number(tr.dataset.key)===selected?.id));
    }
    async function selectEvent(id) {
        const request = ++revision;
        selected = rows.find(r=>r.id===id) || null;
        note.value = '';
        setBusy(busy);
        render();
        if (!selected) {
            el('event-detail').textContent = 'Select a row to review its details.';
            el('event-audit').replaceChildren();
            return;
        }
        const r = selected;
        note.value = r.review_note || '';
        el('event-detail').textContent = `${r.lake} · ${BAND_LABEL[r.band]} · score ${text(r.risk_score)}\nObservation: ${r.observation_date}\nVisibility: ${r.observability == null ? '—' : (r.observability*100).toFixed(1)+'%'}\nDriver: ${r.driver || '—'}\nImported: ${formatTime(r.created_at)}\nAcknowledged: ${formatTime(r.acknowledged_at)}`;
        el('event-audit').replaceChildren();
        const history = await api(`/api/events/${id}/audit`);
        if(request !== revision) return;
        table('event-audit', history, [
            {key:'action',label:'Action',render:safe},
            {key:'recorded_at',label:'Recorded at',render:v=>safe(formatTime(v))},
            {key:'note',label:'Review note',render:safe}
        ]);
    }
    async function reload() {
        const report = await api('/api/events');
        rows = report.events;
        const s = report.summary;
        kpis('event-kpis', [[s.total,'Stored events'],[s.pending,'Pending review'],[s.acknowledged,'Acknowledged'],[s.high,'High events'],[s.concern,'Concern events']]);
        await selectEvent(selected?.id);
    }
    async function action(task) {
        if(busy) return;
        setBusy(true);
        try {await task();} catch(e) {status.textContent = `Error: ${e.message}`; console.error(e);}
        finally {setBusy(false);}
    }
    sync.onclick = ()=>action(async()=>{
        status.textContent='Importing eligible watch-list records...';
        const result=await api('/api/events/sync',{method:'POST'});
        await reload();
        status.textContent=`Imported ${result.inserted} new events; ${result.existing} already stored; ${result.excluded} excluded; ${result.invalid} invalid eligible records.`;
    });
    refresh.onclick=()=>action(async()=>{await reload();status.textContent='Event register refreshed.';});
    ack.onclick=()=>action(async()=>{
        if(!selected || selected.status!=='pending') return;
        const id=selected.id;
        await api(`/api/events/${id}/acknowledge`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:note.value})});
        await reload();
        status.textContent=`Event ${id} acknowledged. Review recorded in audit history.`;
    });
    el('event-search').oninput=render;
    el('event-band').onchange=render;
    el('event-review').onchange=render;
    exp.onclick=()=>{
        const fields=['id','lake','observation_date','band','risk_score','driver','observability','status','created_at','acknowledged_at','review_note'];
        const csv=v=>{let s=String(v??'');if(typeof v==='string' && /^[\s]*[=+\-@]/.test(s)) s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
        const content=[fields.join(','),...filtered.map(r=>fields.map(k=>csv(r[k])).join(','))].join('\r\n');
        const url=URL.createObjectURL(new Blob(['\uFEFF',content],{type:'text/csv;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download='glofnet_research_events.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    setBusy(true);
    try {await reload();status.textContent='Import watch-list events to add eligible assessments. Existing reviews are preserved.';}
    finally {setBusy(false);}
}

// ---------------- GLOFNet Navigation ----------------


// ---------------- GLOFNet Navigation ----------------

const loaders = {

    watch: loadWatch,

    map: loadRiskMap,

    data: loadData,

    events: loadEvents,

    model: loadModel,

    quality: loadQuality,

    eval: loadEval,

    tests: async () => {
        document.getElementById("tests-status").textContent =
            "Click Run test suite to check system health.";
    }

};

// Support analytics if Phase 4 has already been added.

if (typeof loadAnalytics === "function") {
    loaders.analytics = loadAnalytics;
}

const loaded = {};
const loading = {};


// Wait until the browser updates the layout.

function waitForLayout() {

    return new Promise(resolve => {
        requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
        });
    });

}


// Main navigation function

async function show(tab) {

    if (!Object.hasOwn(loaders, tab)) {
        tab = "watch";
    }

    // Update sidebar navigation

    document.querySelectorAll("#tabs button[data-tab]")
        .forEach(button => {

            const active = button.dataset.tab === tab;

            button.classList.toggle("active", active);

            if (active) {
                button.setAttribute("aria-current", "page");
            } else {
                button.removeAttribute("aria-current");
            }

        });


    // Show only the selected dashboard section

    document.querySelectorAll("main > section.tab")
        .forEach(section => {

            const active = section.id === `tab-${tab}`;

            section.classList.toggle("active", active);

            section.style.display =
                active ? "block" : "none";

        });


    history.replaceState(null, "", `#${tab}`);


    // Ensure the map container has dimensions

    if (tab === "map") {

        const container =
            document.getElementById("risk-map");

        container.style.setProperty(
            "height", "520px", "important"
        );

        container.style.setProperty(
            "display", "block", "important"
        );

        container.style.width = "100%";

    }


    // Wait for the selected section to become visible

    await waitForLayout();


    // Load dashboard data

    if (!loaded[tab] && !loading[tab]) {

        loading[tab] = true;

        try {

            console.log(`Loading GLOFNet tab: ${tab}`);

            await loaders[tab]();

            loaded[tab] = true;

        } catch (error) {

            loaded[tab] = false;

            console.error(
                `Failed to load ${tab}:`,
                error
            );

            alert(error.message);

        } finally {

            loading[tab] = false;

        }

    }


    // Resize charts and geographic map

    await waitForLayout();

    window.dispatchEvent(new Event("resize"));

    if (
        tab === "map" &&
        document.getElementById("tab-map")
            .classList.contains("active") &&
        typeof riskMap !== "undefined" &&
        riskMap
    ) {

        riskMap.invalidateSize();

        console.log("Map initialized successfully");

        console.log(
            "Map height:",
            document.getElementById("risk-map").offsetHeight
        );

    }

}


// Initialize navigation and event listeners

function initializeDashboard() {

    document.querySelectorAll("#tabs button[data-tab]")
        .forEach(button => {

            button.addEventListener("click", () => {
                show(button.dataset.tab);
            });

        });

    document.getElementById("run-tests")
        ?.addEventListener("click", runTests);

    document.getElementById("rerun-eval")
        ?.addEventListener("click", rerunEval);


    // Optional analytics refresh

    document.getElementById("refresh-analytics")
        ?.addEventListener("click", async () => {

            try {
                await loadAnalytics();
            } catch (error) {
                console.error(error);
                alert(error.message);
            }

        });


    // Open the requested page automatically

    const initialTab =
        location.hash.slice(1) || "watch";

    show(initialTab);

}


// Start only after the HTML is ready

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initializeDashboard
    );

} else {

    initializeDashboard();

}
