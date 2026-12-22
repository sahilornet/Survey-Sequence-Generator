import os
from functools import lru_cache
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from defusedxml import ElementTree as ET
from sequencing import valid

EMPTY = {'type':'FeatureCollection','features':[]}

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('KML redirects are disabled.')


def parse_kml(data):
    root = ET.fromstring(data)
    features = []
    def ring(el):
        coord = el.find('.//{*}coordinates')
        if coord is None or not coord.text: return None
        pts = []
        for token in coord.text.split():
            parts = token.split(',')
            if len(parts)<2: raise ValueError('Invalid KML coordinate')
            p = [float(parts[0]),float(parts[1])]
            if not valid(*p): raise ValueError('Invalid KML coordinate')
            pts.append(p)
        if pts and pts[0] != pts[-1]: pts.append(pts[0])
        return pts if len(pts)>=4 and len(set(map(tuple,pts)))>=3 else None
    for polygon in root.findall('.//{*}Polygon'):
        outer = polygon.find('{*}outerBoundaryIs')
        if outer is None: continue
        exterior = ring(outer)
        if not exterior: continue
        holes = [ring(inner) for inner in polygon.findall('{*}innerBoundaryIs')]
        features.append({'type':'Feature','properties':{},'geometry':{'type':'Polygon',
                          'coordinates':[exterior]+[h for h in holes if h]}})
    if not features: raise ValueError('No polygon boundaries found in KML.')
    return {'type':'FeatureCollection','features':features}


@lru_cache(maxsize=64)
def fetch_kml(url):
    parsed = urlsplit(url)
    allow = {s.strip().lower() for s in os.getenv('KML_ALLOWED_HOSTS','').split(',') if s.strip()}
    if parsed.scheme != 'http' or not parsed.hostname or parsed.hostname.lower() not in allow or parsed.username or parsed.password or parsed.port not in (None,443):
        raise ValueError('KML URL must be HTTP on an approved host.')
    with build_opener(NoRedirect()).open(Request(url,headers={'User-Agent':'SurveyGIS/1.0'}),timeout=8) as response:
        data = response.read(5*1024*1024+1)
        if len(data)>5*1024*1024: raise ValueError('KML exceeds 5 MB.')
    return parse_kml(data)


def demo_boundary(ward):
    x,y = (73.112,18.991) if ward=='1' else (73.125,19.008)
    ring = [[x+dx,y+dy] for dx,dy in [(-.004,-.0034),(.0038,-.0032),(.0045,.001),(.0037,.004),(-.003,.0042),(-.0045,.001),(-.004,-.0034)]]
    return {'type':'FeatureCollection','features':[{'type':'Feature','properties':{},'geometry':{'type':'Polygon','coordinates':[ring]}}]}
