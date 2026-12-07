# GLOFNet — Glacial Risk Intelligence Platform

**Geospatial intelligence · Data engineering · Anomaly detection · Research decision support**

![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Persistence-003B57?logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Containerized-2496ED?logo=docker&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI_workflow-2088FF?logo=githubactions&logoColor=white)
![Research prototype](https://img.shields.io/badge/Scope-Research_only-orange)

GLOFNet extends the academic [Glacial Early Warning System (GEWS)](https://github.com/Brijesh-001/glof-early-warning) with an interactive geospatial explorer, assessment analytics, backend data validation, persistent research event management and reproducible container-based development.

The platform reads satellite-derived indicators and precomputed anomaly assessments for Himalayan glacial lakes. It supports investigation and prioritization of observations, not operational disaster warnings. Risk scores are not calibrated flood probabilities; **cannot assess does not mean safe**.

## Highlights

| Scope | Dataset snapshot demonstrated |
| --- | --- |
| Lakes in watch-list | 42 |
| Observation windows | 15,120 (42 × 360 scheduled ten-day windows; some lack observations) |
| Geographic records | 42 |
| Lakes with usable coordinate pairs | 41 |
| New validation and event-store unit tests | 17 |

Counts refer to the demonstrated local dataset and may change as inputs change. Observation dates vary between lakes. The geographic references are inherited from GEWS and have not been independently validated.

## Dashboard preview

![GLOFNet geospatial risk explorer with colored lake markers and a selected lake popup](docs/screenshots/geospatial-map.png)

*Actual development screenshot of the geographic explorer. Basemap © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Marker positions and historical model scores are for research use only.*

## Features

| Module | Functionality |
| --- | --- |
| Risk overview | Ranked watch-list, lake-name search, band filtering, CSV export and historical assessment plots |
| Geospatial explorer | Leaflet/OpenStreetMap, color-coded markers, geographic search, band filters, lake details and historical charts; unmapped records are explicitly counted |
| Risk analytics | Distribution of assessment bands, top-ten assessed lakes, reported driver frequencies, observability scatter plot and relative observation freshness |
| Data intelligence | Existing signal coverage, transformed time series, terrain data and data inventory |
| Data quality | Python validation of completeness, uniqueness, ranges, dates, consistency and cross-dataset references; issue filtering and JSON export |
| Research events | Import High/Concern assessments into SQLite, prevent duplicate imports, acknowledge records, store review notes, view audit history and export CSV |
| Model insights and evaluation | Existing Isolation Forest scoring, fusion configuration, detector comparison, ablation and historical evaluation |
| System health | Manual execution of the existing test suite; separate automated integration and unit tests |
| DevOps | Docker image, Compose persistent volume, GitHub Actions test/build workflow and optional manual image delivery |

## Architecture

```mermaid
flowchart TD
    A[Satellite-derived lake datasets] --> B[Existing GEWS scoring and evaluation]
    B --> C[Committed assessment outputs]
    A --> D[Geographic reference CSV]
    C --> E[FastAPI backend]
    D --> E
    E --> F[Python data quality validator]
    E --> G[Research event ingestion]
    G --> H[(SQLite events and audit history)]
    F --> I[Quality report API]
    H --> J[Event management API]
    E --> K[Watch-list and historical APIs]
    I --> L[GLOFNet dashboard]
    J --> L
    K --> L
    L --> M[Leaflet and OpenStreetMap]
    L --> N[Plotly charts]
```

The original scoring pipeline produces assessment outputs. The new application modules consume those outputs rather than retraining the detector. The analytics tab calculates descriptive statistics from the watch-list snapshot in the browser. The data quality module validates records server-side. The SQLite event store maintains review state independently of the model outputs.

### Engineering design decisions

- **Idempotent ingestion:** a unique key `(lake, observation date, risk band)` prevents repeated imports from creating duplicate events.
- **Persistent reviews:** acknowledgements and audit records survive application restarts. Reimporting an identical key preserves its original assessment snapshot and review state; a changed band creates a distinct record.
- **Explicit missingness:** missing coordinates are reported rather than guessed, and abstention is not converted to a low-risk score.
- **Quality reporting:** pass rate = passed checks / executed checks × 100; this is not prediction accuracy. Validation currently covers the watch-list and geographic reference snapshots, not the full historical cube.
- **Reproducibility:** container health checks, isolated database integration tests and a GitHub Actions workflow support consistent builds.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Backend | Python 3.11, FastAPI, Uvicorn |
| Data and ML | NumPy, Pandas, SciPy, Scikit-learn, Isolation Forest (inherited GEWS model) |
| Persistence | SQLite, SQL |
| Frontend | HTML, CSS, JavaScript, Plotly.js |
| Mapping | Leaflet.js, OpenStreetMap |
| Testing | pytest, HTTP integration smoke tests |
| DevOps | Docker, Docker Compose, GitHub Actions |

## Getting started

Use an authorized checkout of this project. The data/model output files and any required Git LFS assets must be present.

### Windows — local Python

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe dashboard/run.py
```

### Linux / macOS — local Python

```bash
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python dashboard/run.py
```

Open <http://127.0.0.1:8000>. API documentation is at <http://127.0.0.1:8000/docs>.

### Docker

With Docker Engine and Compose running, stop any local application already using port 8000, then run:

```bash
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
```

The Compose service is bound to localhost. The named `research_data` volume persists the container's SQLite database. The local Python database and Docker database are separate. To stop the service while preserving its volume, use `docker compose down` (do not add `-v` unless you intentionally want to delete the database).

The map requires internet access to load Leaflet and OpenStreetMap tiles.

## API reference

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/summary` | Dataset and model summary |
| GET | `/api/watchlist` | Latest available assessment per lake |
| GET | `/api/coordinates` | Geographic reference records |
| GET | `/api/lakes/{lake}/scores` | Historical assessment series |
| GET | `/api/data/overview` | Signal coverage and inventory |
| GET | `/api/model` | Model insights |
| GET | `/api/evaluation` | Historical evaluation results |
| GET | `/api/quality` | Backend validation report |
| GET | `/api/events` | Stored event register |
| POST | `/api/events/sync` | Import eligible watch-list events |
| POST | `/api/events/{event_id}/acknowledge` | Record a review (`{"note":"..."}`) |
| GET | `/api/events/{event_id}/audit` | Event audit history |

## Project structure

```text
.
├── .github/workflows/
│   ├── glofnet-ci.yml
│   └── glofnet-delivery.yml
├── dashboard/
│   ├── backend/
│   │   ├── main.py
│   │   ├── data_quality.py
│   │   └── research_events.py
│   ├── frontend/
│   │   ├── index.html
│   │   ├── styles.css
│   │   ├── app.js
│   │   └── map.js
│   └── run.py
├── data/
│   └── lake_coordinates.csv
├── models/
├── evaluation/
│   ├── test_data_quality.py
│   └── test_research_events.py
├── scripts/
│   ├── run_integration.py
│   └── smoke_test.py
├── docs/screenshots/
├── runtime/              # generated locally; ignored by Git
├── Dockerfile
├── compose.yaml
├── requirements.txt
└── README.md
```

## Tests and CI

Run the new unit tests and isolated API integration tests:

```bash
python -m pytest evaluation/test_data_quality.py evaluation/test_research_events.py -v
python scripts/run_integration.py
```

Use the virtual environment's Python executable on Windows if activation is unavailable. With the app running, execute `python scripts/smoke_test.py` for read-only API checks. The integration runner uses an isolated temporary database for write tests.

The `GLOFNet CI` workflow installs dependencies, checks source syntax, runs tests, builds the Docker image and verifies event persistence across a container restart. A separate manually triggered workflow can deliver a tested image to GitHub Container Registry if redistribution is authorized. The actual CI results are available in the repository's Actions tab after a push; no public deployment is implied.

## Dashboard Screenshots

### Risk Overview
![Overview](docs/screenshots/overview.png)

### Risk Analytics
![Analytics](docs/screenshots/analytics.png)

### Data Quality
![Data Quality](docs/screenshots/data-quality.png)

### Research Events
![Research Events](docs/screenshots/research-events.png)

## Scope and limitations

- This is an academic research prototype, not a public early-warning service or a replacement for official disaster-management procedures.
- Model scores are relative anomaly assessments, not probabilities of flooding. Historical evaluation is limited and does not establish operational predictive reliability.
- Missing or stale observations restrict interpretation. The data freshness dashboard uses relative age against the newest watch-list date rather than real-time sensor availability.
- The event register is an internal review workflow, not an emergency notification system. Acknowledgement does not establish lake safety.
- The data quality engine currently validates snapshot datasets on demand, not scheduled full-cube ingestion.
- Administrative APIs and event updates are not authenticated; keep the application local or in a controlled environment. Do not expose it to the public internet without authorization and security controls.

## Credits and contributions

**Original project:** [GEWS — Glacial Early Warning System](https://github.com/Brijesh-001/glof-early-warning), by Aman Kumar, Keerti T Naik, Hitesh Jain, Brijesh Niranjan K, and Chaitra R, Department of Artificial Intelligence and Machine Learning, Dayananda Sagar College of Engineering, Bengaluru, India.

**GLOFNet extension — Chaitra R:** responsive dashboard and filtering/export features, geographic explorer, watch-list analytics, data quality module, SQLite research event management, integration tests, Docker packaging and CI workflow. The inherited dataset and machine learning pipeline remain credited to the original team. AI-assisted development was used in implementing and documenting the extension.

## Permissions

The upstream repository does not currently identify a license. No new license is asserted over inherited code, model outputs or datasets. Obtain the necessary team and dataset redistribution permissions before sharing this extension publicly or distributing its container image. Retain original attribution and applicable notices.
