from dashboard.backend.data_quality import build_quality_report

THRESHOLDS = {"watch": .5, "concern": .7, "high": .85}


def sample():
    return ([{"lake": "lake_a", "date": "2026-09-18", "status": "assessed", "band": "watch",
              "risk_score": .6, "observability": .8}],
            [{"lake": "lake_a", "lat": "30.9", "lon": "79.7"}])


def report(w, c):
    return build_quality_report(w, c, THRESHOLDS)


def test_clean_data():
    w, c = sample()
    r = report(w, c)
    assert r["summary"]["quality_score"] == 100
    assert not r["issues"]


def test_missing_coordinates_warning():
    w, c = sample()
    c[0].update(lat="", lon="")
    r = report(w, c)
    assert r["summary"]["warnings"] == 1
    assert r["summary"]["errors"] == 0


def test_invalid_values():
    w, c = sample()
    w[0].update(risk_score=1.2, observability=-.1, date="2026-02-30")
    c[0]["lat"] = 95
    assert report(w, c)["summary"]["errors"] == 4


def test_duplicates_and_unmatched_reference():
    w, c = sample()
    w.append(dict(w[0]))
    c.append({"lake": "other", "lat": 31, "lon": 78})
    c.append(dict(c[0]))
    r = report(w, c)
    assert r["summary"]["errors"] == 2
    assert r["summary"]["warnings"] == 1


def test_abstention_is_not_invalid():
    w, c = sample()
    w[0].update(status="cannot_assess", band="cannot_assess", risk_score=None)
    assert report(w, c)["summary"]["quality_score"] == 100


def test_threshold_mismatch_is_review_warning():
    w, c = sample()
    w[0]["band"] = "high"
    r = report(w, c)
    assert r["summary"]["warnings"] == 1
    assert r["summary"]["errors"] == 0


def test_empty_data_and_score_accounting():
    r = report([], [])
    s = r["summary"]
    assert s["errors"] == 2
    assert s["total_checks"] == s["passed_checks"] + s["warnings"] + s["errors"]
    assert s["quality_score"] == 0


def test_missing_fields_and_nonfinite_values():
    w, c = sample()
    del w[0]["date"]
    w[0]["risk_score"] = float("nan")
    r = report(w, c)
    assert r["summary"]["errors"] == 2
