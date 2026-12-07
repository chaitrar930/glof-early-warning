# Portfolio and interview notes

## Resume project entry

**GLOFNet — Glacial Risk Intelligence Platform** | Python, FastAPI, SQLite, JavaScript, Docker, GitHub Actions

- Extended a team-built satellite-based research monitoring system covering 42 Himalayan glacial lakes and 15,120 scheduled observation windows, adding an interactive Leaflet map and Plotly analytics.
- Implemented a Python data-quality validator with schema, uniqueness, numerical validity and cross-dataset reference checks, exposed through REST APIs and exportable reports.
- Developed a SQLite research event register with idempotent ingestion, unique constraints, acknowledgement tracking and persistent audit records.
- Containerized the application with Docker Compose and configured automated unit and API integration tests and GitHub Actions build workflows.

Only claim successful hosted CI execution after checking the actual Actions results. Describe the original Isolation Forest model as team work and distinguish personal extensions from inherited functionality.

## Interview summary

GLOFNet extends our team's GEWS academic research system. I focused on the engineering around the original model: integrating lake coordinates with assessment outputs, exposing structured validation results, and creating an idempotent SQLite ingestion and review workflow. I packaged the application in Docker and configured automated tests and CI to improve reproducibility. The platform is research-only: anomaly scores do not represent flood probabilities, and missing observations must not be confused with safety.

## Screenshot checklist

Save current screenshots under `docs/screenshots/`:

- `overview.png` — overview, navigation and KPI cards
- `geospatial-map.webp` — supplied development image; replace with a fresh full-screen screenshot showing attribution if possible
- `analytics.png` — risk distribution and driver frequency
- `data-quality.png` — validator results and issue table
- `research-events.png` — event register and audit history (use non-sensitive demo notes)
- `ci.png` — real successful GitHub Actions run, after pushing

Link additional screenshots in README only after the corresponding files exist. Keep maps attributed to OpenStreetMap contributors. Do not expose local database contents, credentials or private notes.
