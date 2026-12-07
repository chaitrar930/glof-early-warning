"""Local research event register. Scores are not flood probabilities."""
import math
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path


def utc_now():
    return datetime.now(timezone.utc).isoformat()


class EventNotFound(LookupError):
    pass


class EventStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    @contextmanager
    def connection(self):
        conn = sqlite3.connect(self.path, timeout=15)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute('PRAGMA foreign_keys=ON')
            conn.executescript('''
                CREATE TABLE IF NOT EXISTS research_events (
                    id INTEGER PRIMARY KEY,
                    lake TEXT NOT NULL,
                    observation_date TEXT NOT NULL,
                    band TEXT NOT NULL CHECK(band IN ('high','concern')),
                    risk_score REAL NOT NULL CHECK(risk_score BETWEEN 0 AND 1),
                    driver TEXT NOT NULL,
                    observability REAL CHECK(observability BETWEEN 0 AND 1),
                    created_at TEXT NOT NULL,
                    acknowledged_at TEXT,
                    review_note TEXT NOT NULL DEFAULT '',
                    UNIQUE(lake, observation_date, band)
                );
                CREATE TABLE IF NOT EXISTS event_audit (
                    id INTEGER PRIMARY KEY,
                    event_id INTEGER NOT NULL REFERENCES research_events(id),
                    action TEXT NOT NULL CHECK(action IN ('created','acknowledged')),
                    recorded_at TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX IF NOT EXISTS idx_event_audit_event ON event_audit(event_id,id);
            ''')
            with conn:
                yield conn
        finally:
            conn.close()

    @staticmethod
    def normalized(row):
        lake = row.get('lake')
        if not isinstance(lake, str) or not lake.strip():
            raise ValueError('missing lake identifier')
        raw_date = row.get('date')
        if not isinstance(raw_date, str):
            raise ValueError('missing observation date')
        # Accept dates or ISO timestamps; keep the calendar day from the source.
        day = date.fromisoformat(raw_date[:10])
        if raw_date != day.isoformat():
            datetime.fromisoformat(raw_date.replace('Z', '+00:00'))
        def fraction(value):
            if isinstance(value, bool):
                raise ValueError('boolean is not a score')
            number = float(value)
            if not math.isfinite(number) or not 0 <= number <= 1:
                raise ValueError('value outside [0,1]')
            return number
        score = fraction(row.get('risk_score'))
        obs = row.get('observability')
        obs = None if obs is None or obs == '' else fraction(obs)
        return (lake.strip().lower(), day.isoformat(), row['band'], score,
                str(row.get('driver') or ''), obs)

    def sync(self, rows):
        if not isinstance(rows, list):
            raise ValueError('watch-list must be an array')
        counts = dict(source_rows=len(rows), eligible=0, inserted=0, existing=0, excluded=0, invalid=0)
        with self.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            for row in rows:
                if not isinstance(row, dict):
                    counts['invalid'] += 1
                    continue
                if row.get('status') != 'assessed' or row.get('band') not in ('high','concern'):
                    counts['excluded'] += 1
                    continue
                try:
                    values = self.normalized(row)
                except (ValueError, TypeError, OverflowError):
                    counts['invalid'] += 1
                    continue
                counts['eligible'] += 1
                now = utc_now()
                cur = conn.execute('''INSERT INTO research_events
                    (lake,observation_date,band,risk_score,driver,observability,created_at)
                    VALUES (?,?,?,?,?,?,?) ON CONFLICT(lake,observation_date,band) DO NOTHING''', (*values, now))
                if cur.rowcount:
                    conn.execute('INSERT INTO event_audit(event_id,action,recorded_at) VALUES (?,?,?)',
                                 (cur.lastrowid, 'created', now))
                    counts['inserted'] += 1
                else:
                    counts['existing'] += 1
        return counts

    def list_events(self):
        with self.connection() as conn:
            rows = [dict(r) for r in conn.execute('''SELECT * FROM research_events
                ORDER BY acknowledged_at IS NOT NULL, CASE band WHEN 'high' THEN 0 ELSE 1 END,
                observation_date DESC, risk_score DESC, id DESC''')]
        for row in rows:
            row['status'] = 'acknowledged' if row['acknowledged_at'] else 'pending'
        return rows

    def acknowledge(self, event_id, note=''):
        if not isinstance(note, str) or len(note) > 1000:
            raise ValueError('note must be a string of at most 1000 characters')
        with self.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            row = conn.execute('SELECT * FROM research_events WHERE id=?', (event_id,)).fetchone()
            if row is None:
                raise EventNotFound(event_id)
            if row['acknowledged_at'] is None:
                now = utc_now()
                conn.execute('UPDATE research_events SET acknowledged_at=?, review_note=? WHERE id=?',
                             (now, note.strip(), event_id))
                conn.execute('INSERT INTO event_audit(event_id,action,recorded_at,note) VALUES (?,?,?,?)',
                             (event_id, 'acknowledged', now, note.strip()))
            result = dict(conn.execute('SELECT * FROM research_events WHERE id=?', (event_id,)).fetchone())
        result['status'] = 'acknowledged'
        return result

    def audit(self, event_id):
        with self.connection() as conn:
            if conn.execute('SELECT 1 FROM research_events WHERE id=?', (event_id,)).fetchone() is None:
                raise EventNotFound(event_id)
            return [dict(r) for r in conn.execute('SELECT * FROM event_audit WHERE event_id=? ORDER BY id', (event_id,))]
