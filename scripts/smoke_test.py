"""HTTP integration checks against a running GLOFNet instance.
Read-only by default. --exercise-events requires a fresh disposable event DB.
"""
import argparse
import json
from html.parser import HTMLParser
from urllib.request import Request, urlopen


class DashboardHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.tabs = set()
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.ids.add(a['id'])
        if tag == 'button' and a.get('data-tab'):
            self.tabs.add(a['data-tab'])
        if tag == 'script' and a.get('src'):
            self.scripts.append(a['src'].split('?')[0].rsplit('/', 1)[-1])


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def run(base_url, exercise_events=False):
    base = base_url.rstrip('/')

    def request(path, data=None):
        options = {} if data is None else {
            'data': json.dumps(data).encode(), 'method': 'POST',
            'headers': {'Content-Type': 'application/json'},
        }
        with urlopen(Request(base + path, **options), timeout=60) as response:
            require(response.status == 200, f'{path}: HTTP {response.status}')
            return response.read()

    def get(path, data=None):
        return json.loads(request(path, data))

    html = DashboardHTML()
    html.feed(request('/').decode('utf-8'))
    tabs = {'watch', 'map', 'analytics', 'quality', 'events', 'data', 'model', 'eval', 'tests'}
    require(tabs <= html.tabs, f'Missing navigation tabs: {tabs - html.tabs}')
    require({'tab-' + t for t in tabs} <= html.ids, 'Missing dashboard sections')
    require({'map.js', 'app.js'} <= set(html.scripts), 'Missing JavaScript imports')
    require(html.scripts.index('map.js') < html.scripts.index('app.js'), 'map.js must load before app.js')
    for path, token in [('/app.js', b'loadEvents'), ('/map.js', b'loadRiskMap'), ('/styles.css', b'#risk-map')]:
        require(token in request(path), f'{path}: missing expected content')
    vendor = request('/vendor/plotly.min.js')
    require(len(vendor) > 10000 and b'Plotly' in vendor, 'Plotly bundle missing or not materialized (check Git LFS)')
    print('PASS: dashboard HTML and static assets')

    summary = get('/api/summary')
    watch = get('/api/watchlist')
    coords = get('/api/coordinates')
    require(isinstance(watch, list) and watch, 'Watch-list must be a nonempty array')
    require(isinstance(coords, list) and coords, 'Coordinates must be a nonempty array')
    require('thresholds' in summary and 'n_lakes' in summary, 'Summary schema changed')
    require(all(isinstance(r, dict) and {'lake', 'band', 'date', 'status'} <= r.keys() for r in watch), 'Watch-list schema changed')
    require(all(isinstance(r, dict) and {'lake', 'lat', 'lon'} <= r.keys() for r in coords), 'Coordinates schema changed')
    from urllib.parse import quote
    history = get('/api/lakes/' + quote(watch[0]['lake'], safe='') + '/scores')
    require(isinstance(history, list) and history, 'Lake history is empty')
    for endpoint, key in [('/api/data/overview', 'totals'), ('/api/model', 'config'), ('/api/evaluation', 'report')]:
        require(key in get(endpoint), f'{endpoint}: missing {key}')
    print(f'PASS: original APIs ({len(watch)} watch-list rows, {len(coords)} coordinates)')

    quality = get('/api/quality')
    q = quality['summary']
    require(q['watchlist_rows'] == len(watch), 'Quality watch-list count mismatch')
    require(q['coordinate_rows'] == len(coords), 'Quality coordinates count mismatch')
    require(q['total_checks'] > 0, 'No validation checks executed')
    require(q['total_checks'] == q['passed_checks'] + q['warnings'] + q['errors'], 'Quality accounting mismatch')
    require(0 <= q['quality_score'] <= 100, 'Invalid quality score')
    require(isinstance(quality['issues'], list) and isinstance(quality['checks'], list), 'Invalid quality report schema')
    print(f"PASS: quality report ({q['total_checks']} checks, {q['warnings']} warnings, {q['errors']} errors; data issues are reported, not hidden)")

    events = get('/api/events')
    require(isinstance(events['events'], list), 'Event list must be an array')
    require(events['summary']['total'] == len(events['events']), 'Event count mismatch')
    print('PASS: research event API')
    if not exercise_events:
        print('Read-only smoke test complete. No events imported or reviewed.')
        return

    require(not events['events'], 'Write test requires an empty disposable database; refusing to modify existing research records')
    first = get('/api/events/sync', {})
    second = get('/api/events/sync', {})
    require(first['source_rows'] == len(watch), 'Sync source count mismatch')
    require(first['eligible'] == first['inserted'] + first['existing'], 'Sync accounting mismatch')
    require(first['existing'] == 0, 'Disposable database was not empty')
    require(second['inserted'] == 0 and second['existing'] == first['inserted'], 'Repeated sync created duplicates or source data changed')
    rows = get('/api/events')['events']
    require(len(rows) == first['inserted'], 'Stored event count mismatch')
    if rows:
        event_id = rows[0]['id']
        endpoint = f'/api/events/{event_id}'
        note = 'Automated integration test (disposable database only).'
        reviewed = get(endpoint + '/acknowledge', {'note': note})
        require(reviewed['status'] == 'acknowledged' and reviewed['review_note'] == note, 'Acknowledgement not recorded')
        get(endpoint + '/acknowledge', {'note': 'Second request must not replace original note'})
        audit = get(endpoint + '/audit')
        require([r['action'] for r in audit] == ['created', 'acknowledged'], 'Unexpected audit trail')
        persisted = next(r for r in get('/api/events')['events'] if r['id'] == event_id)
        require(persisted['review_note'] == note, 'Review note changed or disappeared')
        print('PASS: event import, deduplication, acknowledgement and audit')
    else:
        print('PASS: empty eligible set; acknowledgement exercised by unit tests instead')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    parser.add_argument('--exercise-events', action='store_true', help='Writes sample review to EMPTY disposable database only')
    args = parser.parse_args()
    run(args.base_url, args.exercise_events)
