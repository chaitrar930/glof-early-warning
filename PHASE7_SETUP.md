# GLOFNet Phase 7: local Docker, integration testing, CI and optional image delivery

Extract at project root. Review existing files before copying; do not replace an existing customized Dockerfile, compose.yaml, .dockerignore or workflows without merging. No existing application file is modified by this package.

## Run local checks (PowerShell)

```powershell
.\.venv\Scripts\python.exe -m pytest evaluation/test_data_quality.py evaluation/test_research_events.py -v
.\.venv\Scripts\python.exe scripts/run_integration.py
```

The integration runner creates a separate server on a temporary local port and isolates SQLite writes in a temporary directory. It assumes `dashboard.backend.main:app` and existing Phase 2–6 files and routes. It checks real HTTP responses and static assets, not browser rendering. It does not run the original expensive pipeline tests; use `python -m pytest` for the original suite as appropriate. Missing local outputs must be restored or generated using the original project instructions. Do not ignore errors to make CI green.

## Run Docker (requires Docker Desktop running with Linux containers)

```powershell
docker version
docker compose version
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
.\.venv\Scripts\python.exe scripts/smoke_test.py
```

Open http://127.0.0.1:8000. If port 8000 is occupied, stop the original Python server, or use `$env:GLOFNET_PORT = '8001'` before Compose and pass `--base-url http://127.0.0.1:8001` to smoke_test.py. The health check is always on container port 8000.

Docker uses its own named volume `research_data`; the local Windows SQLite records are not migrated automatically. Use the dashboard to import and acknowledge an event, then `docker compose restart` and confirm records persist. `docker compose down` preserves the volume. Never use `down -v` for records you want to retain. The CI workflow uses `down -v` only on its disposable runner.

## GitHub

Review `git status` and `git diff`. Commit the Dockerfile, compose.yaml, .dockerignore, scripts and workflows, and push to YOUR authorized repository/branch. Ensure all required model outputs, data, Plotly bundle and phase files are tracked and permitted for redistribution. LFS objects must be available to the runner. `.dockerignore` excludes runtime data and common secret files but is not a comprehensive secret scanner. Inspect the Docker context for private files before any registry publication.

The CI workflow runs on push/PR/manual dispatch. It checks Python/JS syntax, the Phase 5/6 unit tests, real API integration, container startup, and persistent event records. It deliberately fails on missing inputs and API failures. Actual data warnings/errors are reported by the quality engine and are not used as a release gate. The delivery workflow is optional and manual: only run it on your default branch after obtaining team/data redistribution permissions. It pushes the tested image tagged by commit SHA to GHCR; it does not deploy a public service. Your repository/org must allow package publishing. The local app has no authentication and contains endpoints that execute pipeline commands; do not expose it to public networks. The port is bound to loopback for local use.

Leaflet and map tiles still require browser internet access. This package does not train a model, install Docker Desktop, change your Git remotes, or configure cloud hosting.
