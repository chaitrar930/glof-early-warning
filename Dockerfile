FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    GLOFNET_EVENTS_DB=/app/runtime/research_events.sqlite3
WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --upgrade pip && python -m pip install -r requirements.txt
RUN groupadd --gid 10001 glofnet && useradd --uid 10001 --gid 10001 --create-home glofnet
COPY --chown=glofnet:glofnet . .
RUN mkdir -p /app/runtime && chown glofnet:glofnet /app/runtime
USER glofnet
EXPOSE 8000
HEALTHCHECK --interval=20s --timeout=5s --start-period=60s --retries=5 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/summary', timeout=4).close()"]
CMD ["python", "-m", "uvicorn", "dashboard.backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
