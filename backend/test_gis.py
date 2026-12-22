import os
os.environ['APP_MODE']='demo'
from fastapi.testclient import TestClient
from main import app
from sequencing import build_plan
from boundaries import parse_kml


def row(id,lon,lat,seq=None,pocket='A',active=True):
    return dict(id=id,name=id,lon=lon,lat=lat,sequence_no=seq,pocket_id=pocket,active=active)


def test_order_and_reverse():
    rows=[row('b',73.102,19),row('a',73.101,19),row('c',73.103,19)]
    path=[(73.1,19),(73.104,19)]
    for route,expected in [(path,['a','b','c']),(path[::-1],['c','b','a'])]:
        p=build_plan(rows,None,'route',route,[])
        assert [i['id'] for i in p['items']]==expected
        assert [i['sequence_no'] for i in p['items']]==[1,2,3]


def test_pocket_and_reserved_slots():
    rows=[row('a',73.1,19,5),row('b',73.2,19,1,'B'),row('c',73.3,19,2,'A',False),row('d',None,None,3)]
    p=build_plan(rows,'A','connect',[],['a'])
    assert p['items'][0]['sequence_no']==4 and p['unmapped']==1


def test_distance_limit():
    rows=[row('a',73.101,19),row('b',73.101,19.002)]
    p=build_plan(rows,None,'route',[(73.1,19),(73.102,19)],[],50)
    assert [i['id'] for i in p['items']]==['a'] and p['excluded']==1


def test_kml_polygon_holes():
    kml=b'''<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>73,19 74,19 74,20 73,19</coordinates></LinearRing></outerBoundaryIs><innerBoundaryIs><LinearRing><coordinates>73.2,19.1 73.3,19.1 73.3,19.2 73.2,19.1</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark></kml>'''
    assert len(parse_kml(kml)['features'][0]['geometry']['coordinates'])==2


def test_api_save_and_conflict():
    with TestClient(app) as client:
        assert client.get('/api/wards').json()['mode']=='demo'
        assert client.get('/api/wards/1/boundary').json()['geojson']['features']
        before=client.get('/api/wards/1/societies').json()['societies']
        ids=[before[1]['id'],before[0]['id']]
        request=dict(ward_id='1',pocket_id='A',mode='connect',ids=ids)
        plan=client.post('/api/sequence/preview',json=request).json()
        assert [i['id'] for i in plan['items']]==ids
        saved=client.post('/api/sequence/save',json={**request,'snapshot':plan['snapshot']})
        assert saved.status_code==200
        after=client.get('/api/wards/1/societies').json()['societies']
        for r in before:
            actual=next(a for a in after if a['id']==r['id'])
            if r['id'] not in ids: assert actual['sequence_no']==r['sequence_no']
        assert client.post('/api/sequence/save',json={**request,'snapshot':plan['snapshot']}).status_code==409
