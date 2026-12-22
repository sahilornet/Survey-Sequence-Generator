import os
import threading
from contextlib import contextmanager
from copy import deepcopy

DEMO = os.getenv('APP_MODE', 'demo').lower() == 'demo'
WARD_SQL = """SELECT ward_id, ward_name, ward_name_mar, kml_file_url
 FROM dbo.ward_master WHERE is_active=1 ORDER BY ward_name"""
ROW_SQL = """SELECT society_id, pocket_id, society_name_eng, society_name_mar,
 longitude, latitude, area, is_active, sequence_no FROM dbo.society_master"""


def number(value):
    try:
        n = float(value)
        return n if __import__('math').isfinite(n) else None
    except (ValueError, TypeError, OverflowError): return None


def row_dict(r):
    return dict(id=str(r[0]), pocket_id=None if r[1] is None else str(r[1]),
                name=r[2] or r[3] or ('Society '+str(r[0])), name_mar=r[3],
                lon=number(r[4]), lat=number(r[5]), area=None if r[6] is None else str(r[6]), active=bool(r[7]),
                sequence_no=None if r[8] is None else int(r[8]))


def ward_dict(r):
    return dict(id=str(r[0]), name=r[1] or str(r[0]), name_mar=r[2], kml_url=r[3])


DEMO_WARDS = [{'id':'1','name':'Ward 01 · Panvel','name_mar':'प्रभाग १','kml_url':None},
              {'id':'2','name':'Ward 02 · New Panvel','name_mar':'प्रभाग २','kml_url':None}]
DEMO_ROWS = {}
for w, (cx, cy) in [('1',(73.112,18.991)),('2',(73.125,19.008))]:
    offsets = [(-.003,-.002),(-.0015,-.0024),(.0004,-.002),(.002,-.0015),(.003,.0001),
               (.0015,.001),(-.0005,.0005),(-.0025,.0012),(-.0017,.0029),(.0004,.003),
               (.0023,.003),(.0034,.002)]
    DEMO_ROWS[w] = [dict(id=f'{w}{i+1:03}',pocket_id='A' if i<6 else 'B',
        name=f'{name} (Demo)',name_mar=None,lon=cx+dx,lat=cy+dy,area='Sample area',active=True,
        sequence_no=i+1 if i<3 else None) for i,((dx,dy),name) in enumerate(zip(offsets,
        ['Lakeview','Green Avenue','Palm Court','Shree Heights','Park Vista','Lotus Residency',
         'Sapphire','Orchid Enclave','Sunrise','Cedar Park','Hill View','Silver Nest']))]
LOCK = threading.RLock()


def connect():
    import pyodbc
    value = os.environ.get('SQL_CONNECTION_STRING')
    if not value: raise RuntimeError('SQL_CONNECTION_STRING is required in SQL mode.')
    return pyodbc.connect(value, autocommit=False, timeout=10)


def wards():
    if DEMO: return deepcopy(DEMO_WARDS)
    with closing_connection() as con:
        return [ward_dict(r) for r in con.cursor().execute(WARD_SQL).fetchall()]


@contextmanager
def closing_connection():
    con = connect()
    try: yield con
    finally: con.close()


def check_unique(rows):
    if len({r['id'] for r in rows}) != len(rows):
        raise ValueError('society_id is not unique within this ward; contact the database administrator.')
    return rows


def read_rows(ward):
    if DEMO:
        with LOCK: return deepcopy(DEMO_ROWS.get(ward, []))
    with closing_connection() as con:
        return check_unique([row_dict(r) for r in con.cursor().execute(ROW_SQL+' WHERE ward_id=?',ward).fetchall()])


class Conflict(Exception): pass


def save(ward, make_plan, expected):
    """Recompute and compare preview under transaction; atomically apply two-phase renumbering."""
    if DEMO:
        with LOCK:
            rows = DEMO_ROWS.get(ward, [])
            from sequencing import snapshot
            if snapshot(rows) != expected: raise Conflict('Ward data changed. Generate a fresh preview.')
            plan = make_plan(rows)
            changes = {i['id']:i['sequence_no'] for i in plan['items']}
            for r in rows:
                if r['id'] in changes: r['sequence_no'] = changes[r['id']]
            return len(changes)
    with closing_connection() as con:
        try:
            cur = con.cursor()
            cur.execute('SET XACT_ABORT ON; SET LOCK_TIMEOUT 10000;')
            # UPDLOCK/HOLDLOCK protects the snapshot from concurrent inserts/updates.
            rows = check_unique([row_dict(r) for r in cur.execute(
                ROW_SQL+' WITH (UPDLOCK,HOLDLOCK) WHERE ward_id=?',ward).fetchall()])
            from sequencing import snapshot
            if snapshot(rows) != expected: raise Conflict('Ward data changed. Generate a fresh preview.')
            plan = make_plan(rows)
            changed = [i for i in plan['items'] if i['old_sequence'] != i['sequence_no']]
            max_no = max([0]+[r['sequence_no'] or 0 for r in rows]+[i['sequence_no'] for i in plan['items']])
            if max_no + len(changed) > 2147483647: raise ValueError('Sequence exceeds SQL int range.')
            query = 'UPDATE dbo.society_master SET sequence_no=? WHERE ward_id=? AND society_id=? AND is_active=1'
            # Stage above current maximum, allowing swaps under a ward-level unique index.
            for j, i in enumerate(changed,1):
                cur.execute(query,max_no+j,ward,i['id'])
                if cur.rowcount != 1: raise Conflict('A society changed during save.')
            for i in changed:
                cur.execute(query,i['sequence_no'],ward,i['id'])
                if cur.rowcount != 1: raise Conflict('A society changed during save.')
            con.commit()
            return len(plan['items'])
        except Exception:
            con.rollback(); raise
