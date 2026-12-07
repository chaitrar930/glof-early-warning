
// GLOFNet — Geospatial Risk Explorer

let riskMap = null;
let markerLayer = null;
let mapRequest = 0;

async function loadRiskMap() {

  if (typeof L === "undefined") {
    throw new Error("Leaflet could not load. Check your internet connection.");
  }

  const [coordinates, watchlist] = await Promise.all([
  api("/api/coordinates"),
  api("/api/watchlist")
]);

  // Join model assessments with geographic coordinates.

  const coordinateIndex = new Map(
    coordinates.map((row) => [
      row.lake.trim().toLowerCase(),
      row
    ])
  );

  const mappedLakes = [];

  for (const assessment of watchlist) {

    const coordinate = coordinateIndex.get(
      assessment.lake.trim().toLowerCase()
    );

    if (!coordinate) continue;

    if (
      coordinate.lat == null ||
      coordinate.lon == null ||
      String(coordinate.lat).trim() === "" ||
      String(coordinate.lon).trim() === ""
    ) continue;

    const lat = Number(coordinate.lat);
    const lon = Number(coordinate.lon);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) continue;

    mappedLakes.push({
      ...assessment,
      lat,
      lon
    });
  }

  const missing = watchlist.length - mappedLakes.length;

  kpis("map-kpis", [
    [watchlist.length, "Monitored lakes"],
    [mappedLakes.length, "Mapped lakes"],
    [mappedLakes.filter(r => r.band === "high").length,
      "Mapped high-risk assessments"],
    [missing, "Missing coordinates"]
  ]);

  // Initialize map.

  if (riskMap) riskMap.remove();

  riskMap = L.map("risk-map").setView([31, 82], 5);

  L.tileLayer(
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }
  ).addTo(riskMap);

  markerLayer = L.layerGroup().addTo(riskMap);

  const search = document.getElementById("map-search");
  const filter = document.getElementById("map-filter");

  function renderMarkers(fit = false) {

    markerLayer.clearLayers();

    const query = search.value.trim()
      .toLowerCase()
      .replaceAll("_", " ");

    const selectedBand = filter.value;

    const visible = mappedLakes.filter(row => {

      const name = row.lake
        .toLowerCase()
        .replaceAll("_", " ");

      return name.includes(query) &&
        (selectedBand === "all" ||
          row.band === selectedBand);
    });

    const bounds = [];

    for (const row of visible) {

      const marker = L.circleMarker(
        [row.lat, row.lon],
        {
          radius: 8,
          color: "#ffffff",
          weight: 1,
          fillColor: bandColor(row.band),
          fillOpacity: 0.9
        }
      );

      // Use textContent for safe rendering.

      const popup = document.createElement("div");

      const lines = [
        row.lake.replaceAll("_", " "),
        `Status: ${BAND_LABEL[row.band] || row.band}`,
        `Risk score: ${fmt(row.risk_score, 2)}`,
        `Date: ${row.date}`,
        `Driver: ${row.driver || "Unavailable"}`
      ];

      lines.forEach((line, index) => {

        const element = document.createElement(
          index === 0 ? "strong" : "div"
        );

        element.textContent = line;
        popup.appendChild(element);
      });

      marker.bindPopup(popup);

      marker.on("click", () => {
        showMapLake(row);
      });

      marker.addTo(markerLayer);
      bounds.push([row.lat, row.lon]);
    }

    document.getElementById("map-count").textContent =
      `Showing ${visible.length} of ${mappedLakes.length} mapped lakes · ${missing} without coordinates`;

    if (fit && bounds.length) {

      riskMap.fitBounds(bounds, {
        padding: [35, 35],
        maxZoom: 11
      });
    }
  }

  search.oninput = () => renderMarkers();
  filter.onchange = () => renderMarkers(true);

  document.getElementById("map-reset").onclick = () => {

    search.value = "";
    filter.value = "all";

    renderMarkers(true);
  };

  renderMarkers(true);

  setTimeout(() => {
    riskMap.invalidateSize();
  }, 200);
}


// Selected lake information and historical scores

async function showMapLake(row) {

  const request = ++mapRequest;

  const detail =
    document.getElementById("map-lake-detail");

  detail.replaceChildren();

  const fields = [
    ["Lake", row.lake.replaceAll("_", " ")],
    ["Risk category", BAND_LABEL[row.band] || row.band],
    ["Risk score", fmt(row.risk_score, 2)],
    ["Latitude", row.lat.toFixed(4)],
    ["Longitude", row.lon.toFixed(4)],
    ["Risk driver", row.driver || "Unavailable"],
    ["Visibility", row.observability == null
      ? "Unavailable"
      : `${Math.round(row.observability * 100)}%`],
    ["Observation date", row.date]
  ];

  fields.forEach(([label, value]) => {

    const element = document.createElement("div");
    element.className = "map-detail-row";

    const name = document.createElement("span");
    name.textContent = label;

    const val = document.createElement("strong");
    val.textContent = value;

    element.append(name, val);
    detail.appendChild(element);
  });

  const chart = document.getElementById("map-history");

  Plotly.purge(chart);
  chart.textContent = "Loading historical assessments...";

  try {

    const history = await api(
      `/api/lakes/${encodeURIComponent(row.lake)}/scores`
    );

    // Ignore old requests when another lake is selected.

    if (request !== mapRequest) return;

    chart.textContent = "";

    await plot("map-history", [
      {
        x: history.map(r => r.date),
        y: history.map(r =>
          r.status === "assessed" ? r.risk_score : null
        ),
        type: "scatter",
        mode: "lines+markers",
        name: "Risk score",
        connectgaps: false,
        line: { color: css("--accent"), width: 2 },
        marker: {
          size: 5,
          color: history.map(r => bandColor(r.band))
        }
      }
    ], {
      yaxis: {
        range: [0, 1.05],
        title: "Risk score",
        gridcolor: css("--line")
      }
    });

  } catch (error) {

    if (request !== mapRequest) return;

    chart.textContent =
      `Unable to load history: ${error.message}`;
  }
}
