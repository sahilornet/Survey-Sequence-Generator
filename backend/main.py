import os
import logging
from pathlib import Path
from typing import Literal
from dotenv import load_dotenv
load_dotenv(Path(__file__).with_name('.env'))
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import repository as repo
from sequencing import build_plan, valid
from boundaries import fetch_kml, demo_boundary, EMPTY

app = FastAPI(title='Survey Sequence GIS', version='1.0')
log = logging.getLogger('uvicorn.error')

class PlanRequest(BaseModel):
    ward_id: str = Field(min_length=1,max_length=100)
    pocket_id: str | None = Field(default=None,max_length=100)
    mode: Literal['route','connect']
    route: list[tuple[float,float]] = Field(default_factory=list,max_length=1000)
    ids: list[str] = Field(default_factory=list,max_length=20000)
    max_distance: float | None = Field(default=None,gt=0,le=100000)

class SaveRequest(PlanRequest):
    snapshot: str = Field(pattern=r'^[a-f0-9]{64}$')


def get_ward(ward):
    w = next((w for w in repo.wards() if w['id']==ward),None)
    if not w: raise HTTPException(404,'Active ward not found.')
    return w


def error(exc):
    if isinstance(exc,HTTPException): raise exc
    if isinstance(exc,repo.Conflict): raise HTTPException(409,str(exc))
    if isinstance(exc,ValueError): raise HTTPException(400,str(exc))
    log.exception('GIS API request failed')
    raise HTTPException(500,'Database or server error. Check server logs.')


@app.get('/api/wards')
def wards():
    try: return {'mode':'demo' if repo.DEMO else 'sql','wards':[{k:v for k,v in w.items() if k!='kml_url'} for w in repo.wards()]}
    except Exception as e: error(e)


@app.get('/api/wards/{ward}/societies')
def societies(ward:str):
    try:
        get_ward(ward)
        rows = repo.read_rows(ward)
        return {'societies':[dict(r,mapped=valid(r['lon'],r['lat'])) for r in rows if r['active']]}
    except Exception as e: error(e)


@app.get('/api/wards/{ward}/boundary')
def boundary(ward:str):
    try: w = get_ward(ward)
    except Exception as e: error(e)
    if repo.DEMO: return {'geojson':demo_boundary(ward),'warning':None}
    if not w['kml_url']: return {'geojson':EMPTY,'warning':'No KML URL configured for this ward.'}
    try: return {'geojson':fetch_kml(w['kml_url']),'warning':None}
    except Exception:
        log.exception('KML could not be loaded')
        return {'geojson':EMPTY,'warning':'Ward boundary unavailable. Check KML URL, allowlist and polygon content.'}


def planner(req):
    return lambda rows: build_plan(rows,req.pocket_id,req.mode,req.route,req.ids,req.max_distance)


@app.post('/api/sequence/preview')
def preview(req:PlanRequest):
    try:
        get_ward(req.ward_id)
        return planner(req)(repo.read_rows(req.ward_id))
    except Exception as e: error(e)


@app.post('/api/sequence/save')
def save(req:SaveRequest):
    try:
        get_ward(req.ward_id)
        count = repo.save(req.ward_id,planner(req),req.snapshot)
        return {'saved':count,'mode':'demo' if repo.DEMO else 'sql'}
    except Exception as e: error(e)


DIST = Path(__file__).resolve().parent.parent/'frontend'/'dist'
if DIST.exists(): app.mount('/',StaticFiles(directory=DIST,html=True),name='frontend')
