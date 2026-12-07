"""Validate the latest watch-list snapshot and lake coordinate reference data."""
from collections import Counter
from datetime import date, datetime, timezone
import math

BANDS = {"high", "concern", "watch", "ok", "cannot_assess"}
REQUIRED = {"lake", "date", "status", "band", "risk_score", "observability"}


def missing(value):
    return value is None or (isinstance(value, str) and not value.strip())


def number(value):
    if missing(value) or isinstance(value, bool):
        return None
    try:
        n = float(value)
        return n if math.isfinite(n) else None
    except (TypeError, ValueError, OverflowError):
        return None


def in_range(value, low, high):
    n = number(value)
    return n is not None and low <= n <= high


def lake_key(value):
    return value.strip().lower() if isinstance(value, str) else ""


def valid_date(value):
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        try:
            datetime.fromisoformat(value.replace("Z", "+00:00"))
            return True
        except ValueError:
            return False


def build_quality_report(watchlist, coordinates, thresholds):
    """Report pass/warning/error counts; skipped checks are not in the denominator."""
    if not isinstance(watchlist, list) or not isinstance(coordinates, list):
        raise ValueError("Watch-list and coordinates must be arrays of records")
    if not isinstance(thresholds, dict):
        raise ValueError("Model thresholds must be an object")
    limits = [number(thresholds.get(b)) for b in ("watch", "concern", "high")]
    if any(n is None for n in limits) or not 0 <= limits[0] < limits[1] < limits[2] <= 1:
        raise ValueError("Invalid model risk thresholds")
    watch, concern, high = limits
    checks = {}
    issues = []

    def check(dataset, rule, lake, outcome="pass", message=""):
        key = (dataset, rule)
        result = checks.setdefault(key, {"dataset": dataset, "check": rule,
                                         "passed": 0, "warnings": 0, "errors": 0})
        result[{"pass": "passed", "warning": "warnings", "error": "errors"}[outcome]] += 1
        if outcome != "pass":
            issues.append({"dataset": dataset, "lake": lake, "check": rule,
                           "severity": outcome, "message": message})

    for dataset, rows in (("watchlist", watchlist), ("coordinates", coordinates)):
        check(dataset, "Dataset non-empty", "—", "pass" if rows else "error",
              "Dataset contains no records.")

    coord_keys = set()
    for i, row in enumerate(coordinates, 1):
        if not isinstance(row, dict):
            check("coordinates", "Record schema", f"row {i}", "error", "Expected an object.")
            continue
        key = lake_key(row.get("lake"))
        label = key or f"row {i}"
        absent = {"lake", "lat", "lon"} - row.keys()
        check("coordinates", "Record schema", label, "error" if absent else "pass",
              "Missing fields: " + ", ".join(sorted(absent)))
        check("coordinates", "Lake identifier", label, "pass" if key else "error",
              "Lake identifier is missing or invalid.")
        if key:
            check("coordinates", "Unique lake", label, "error" if key in coord_keys else "pass",
                  "Duplicate lake identifier.")
            coord_keys.add(key)
        if {"lat", "lon"} <= row.keys():
            lat, lon = row["lat"], row["lon"]
            if missing(lat) and missing(lon):
                check("coordinates", "Coordinate validity", label, "warning", "Both coordinates are missing; lake cannot be mapped.")
            elif not in_range(lat, -90, 90) or not in_range(lon, -180, 180):
                check("coordinates", "Coordinate validity", label, "error", "Missing, non-numeric or out-of-range coordinate.")
            else:
                check("coordinates", "Coordinate validity", label)

    seen = set()
    for i, row in enumerate(watchlist, 1):
        if not isinstance(row, dict):
            check("watchlist", "Record schema", f"row {i}", "error", "Expected an object.")
            continue
        key = lake_key(row.get("lake"))
        label = key or f"row {i}"
        absent = REQUIRED - row.keys()
        check("watchlist", "Record schema", label, "error" if absent else "pass",
              "Missing fields: " + ", ".join(sorted(absent)))
        check("watchlist", "Lake identifier", label, "pass" if key else "error",
              "Lake identifier is missing or invalid.")
        if key:
            check("watchlist", "Unique lake", label, "error" if key in seen else "pass",
                  "Duplicate lake in the latest snapshot.")
            seen.add(key)
            check("watchlist", "Coordinate reference", label, "pass" if key in coord_keys else "warning",
                  "No matching lake in the coordinate dataset.")
        if "date" in row:
            check("watchlist", "Observation date", label, "pass" if valid_date(row["date"]) else "error",
                  "Expected a valid ISO date or datetime.")
        band, status = row.get("band"), row.get("status")
        band_valid = isinstance(band, str) and band in BANDS
        if "band" in row:
            check("watchlist", "Risk category", label, "pass" if band_valid else "error", "Unknown or missing risk category.")
        if "status" in row:
            status_valid = isinstance(status, str) and bool(status.strip())
            check("watchlist", "Assessment status", label, "pass" if status_valid else "error", "Missing or invalid assessment status.")
            if status_valid and band_valid:
                consistent = (status == "assessed") == (band != "cannot_assess")
                check("watchlist", "Status/category agreement", label, "pass" if consistent else "error",
                      "Assessment status disagrees with risk category.")
        if "observability" in row:
            obs = row["observability"]
            outcome = "warning" if missing(obs) else "pass" if in_range(obs, 0, 1) else "error"
            check("watchlist", "Observability range", label, outcome, "Observability is missing or outside [0, 1].")
        if "risk_score" in row:
            score = row["risk_score"]
            if status == "assessed":
                valid = in_range(score, 0, 1)
                check("watchlist", "Risk score range", label, "pass" if valid else "error", "Assessed record needs a finite score in [0, 1].")
                if valid and band_valid and band != "cannot_assess":
                    n = number(score)
                    expected = "high" if n >= high else "concern" if n >= concern else "watch" if n >= watch else "ok"
                    # Do not rewrite model output: rounding or model policy may explain mismatches.
                    check("watchlist", "Threshold/category agreement", label,
                          "pass" if band == expected else "warning",
                          f"Reported {band}; score {n:g} implies {expected} under published thresholds. Review model policy or rounding.")
            elif band == "cannot_assess":
                check("watchlist", "Abstention score", label, "pass" if missing(score) else "warning",
                      "Cannot-assess record contains a score; review its interpretation.")
            elif not missing(score):
                check("watchlist", "Risk score range", label, "pass" if in_range(score, 0, 1) else "error",
                      "Risk score is outside [0, 1].")

    # Reference records not used in this snapshot are reported separately.
    for key in sorted(coord_keys - seen):
        check("coordinates", "Watch-list reference", key, "warning", "Coordinate record has no corresponding watch-list lake.")
    for key in sorted(coord_keys & seen):
        check("coordinates", "Watch-list reference", key)

    summary = Counter()
    for result in checks.values():
        result["total"] = result["passed"] + result["warnings"] + result["errors"]
        for field in ("passed", "warnings", "errors", "total"):
            summary[field] += result[field]
    total = summary["total"]
    score = round(100 * summary["passed"] / total, 2) if total else None
    issues.sort(key=lambda item: (item["severity"] != "error", item["dataset"], item["lake"], item["check"]))
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scope": "Latest watch-list snapshot and lake coordinate reference; not full historical data",
        "summary": {"watchlist_rows": len(watchlist), "coordinate_rows": len(coordinates),
                    "total_checks": total, "passed_checks": summary["passed"],
                    "warnings": summary["warnings"], "errors": summary["errors"], "quality_score": score},
        "checks": list(checks.values()), "issues": issues,
    }
