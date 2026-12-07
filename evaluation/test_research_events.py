from pathlib import Path
import sys
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'dashboard' / 'backend'))
from research_events import EventStore, EventNotFound


def record(**kwargs):
    return dict({'lake':'lake_a','date':'2026-09-08','band':'high','status':'assessed','risk_score':0.91,'driver':'thermal','observability':0.45}, **kwargs)

@pytest.fixture
def store(tmp_path):
    return EventStore(tmp_path/'events.sqlite3')


def test_eligible_and_excluded(store):
    result=store.sync([record(),record(lake='b',band='concern'),record(lake='c',band='watch'),record(lake='d',status='cannot_assess')])
    assert (result['inserted'],result['excluded'])==(2,2)
    assert len(store.list_events())==2


def test_deduplication(store):
    assert store.sync([record(),record()])['inserted']==1
    assert store.sync([record()])['existing']==1
    assert len(store.audit(store.list_events()[0]['id']))==1


def test_distinct_dates_and_bands(store):
    assert store.sync([record(),record(date='2026-09-18'),record(band='concern',risk_score=.75)])['inserted']==3


def test_acknowledge_and_audit(store):
    store.sync([record()]); ident=store.list_events()[0]['id']
    reviewed=store.acknowledge(ident,'Reviewed')
    assert reviewed['status']=='acknowledged' and reviewed['review_note']=='Reviewed'
    assert [r['action'] for r in store.audit(ident)]==['created','acknowledged']
    assert store.acknowledge(ident,'replacement')['review_note']=='Reviewed'
    assert len(store.audit(ident))==2


def test_persistence_and_resync(store):
    store.sync([record()]); ident=store.list_events()[0]['id']; store.acknowledge(ident)
    reopened=EventStore(store.path); reopened.sync([record(risk_score=.95)])
    row=reopened.list_events()[0]
    assert row['status']=='acknowledged' and row['risk_score']==.91


def test_invalid_eligible_records(store):
    result=store.sync([record(risk_score=float('nan')),record(risk_score=1.1),record(date='bad'),record(lake=''),record(observability=-1),record(risk_score=True),None])
    assert result['invalid']==7 and result['inserted']==0


def test_missing_observability(store):
    assert store.sync([record(observability=None)])['inserted']==1
    assert store.list_events()[0]['observability'] is None


def test_unknown_event_and_note_limit(store):
    with pytest.raises(EventNotFound): store.acknowledge(999)
    with pytest.raises(EventNotFound): store.audit(999)
    with pytest.raises(ValueError): store.acknowledge(1,'a'*1001)


def test_empty_and_invalid_source(store):
    assert store.sync([])['inserted']==0
    assert store.list_events()==[]
    with pytest.raises(ValueError): store.sync({})
