import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Map, MapPin, Route, MousePointer2, Layers3, RotateCcw, ArrowLeftRight, Undo2, Trash2, Check, Search, ChevronLeft, ChevronRight, Save, LocateFixed, PanelTop, LoaderCircle, AlertCircle, X, ListOrdered, RefreshCw, Crosshair, Database, CircleHelp, ArrowRight } from 'lucide-react';
import './styles.css';

const EMPTY = { type: 'FeatureCollection', features: [] };
const feature = (geometry, properties = {}) => ({ type: 'Feature', geometry, properties });
const collection = features => ({ type: 'FeatureCollection', features });
const url = path => `/api${path}`;
async function api(path, body, signal) {
  const res = await fetch(url(path), { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal });
  const data = await res.json();
  if (!res.ok) throw Error(typeof data.detail === 'string' ? data.detail : 'Invalid request. Check the selected filters and route.');
  return data;
}
const pretty = v => v == null ? '—' : v;
function IconButton({ icon: Icon, label, children, ...props }) { return <button title={label} aria-label={label} {...props}><Icon size={16} strokeWidth={1.8} />{children}</button> }
function MapView({ rows, boundary, showBoundary, route, connected, mode, active, preview, focus, onMapClick, fitKey, onReady }) {
  const container = useRef(null), map = useRef(null), latest = useRef(null), lastFit = useRef(null);
  const [ready, setReady] = useState(false), [mapError, setMapError] = useState('');
  latest.current = { onMapClick, active, mode, onReady };
  useEffect(() => {
    const m = new maplibregl.Map({ container: container.current, style: import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty', center: [73.115, 19.0], zoom: 12, attributionControl: true, maxZoom: 21 });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('load', () => {
      ['boundary', 'societies', 'route', 'vertices'].forEach(id => m.addSource(id, { type: 'geojson', data: EMPTY }));
      m.addLayer({ id: 'ward-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#157a75', 'fill-opacity': 0.12 } });
      m.addLayer({ id: 'ward-outline', type: 'line', source: 'boundary', paint: { 'line-color': '#0e7774', 'line-width': 2.5, 'line-dasharray': [3, 1.5] } });
      m.addLayer({ id: 'route-shadow', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7 } });
      m.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0f766e', 'line-width': 4 } });
      m.addLayer({ id: 'points', type: 'circle', source: 'societies', paint: { 'circle-radius': ['case', ['==', ['get', 'selected'], true], 13, ['has', 'label'], 11, 6], 'circle-color': ['case', ['==', ['get', 'selected'], true], '#0f766e', ['==', ['get', 'planned'], true], '#0f766e', ['has', 'label'], '#476879', '#ffffff'], 'circle-stroke-width': 2, 'circle-stroke-color': ['case', ['has', 'label'], '#ffffff', '#476879'] } });
      // Use the base style's glyphs for numbered point labels.
      m.addLayer({ id: 'point-labels', type: 'symbol', source: 'societies', filter: ['has', 'label'], layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff' } });
      m.addLayer({ id: 'route-vertices', type: 'circle', source: 'vertices', paint: { 'circle-radius': 4, 'circle-color': '#ffffff', 'circle-stroke-color': '#0f766e', 'circle-stroke-width': 2 } });
      setReady(true); setMapError(''); latest.current.onReady?.();
    });
    m.on('error', e => { if (!m.isStyleLoaded()) setMapError('Basemap is unavailable. Check your network or map style URL.'); });
    m.on('click', e => {
      if (!m.getLayer('points')) return;
      const hit = m.queryRenderedFeatures(e.point, { layers: ['points'] })[0];
      latest.current.onMapClick([e.lngLat.lng, e.lngLat.lat], hit?.properties?.id ?? null);
    });
    const ro = new ResizeObserver(() => m.resize()); ro.observe(container.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    if (!ready) return; const m = map.current;
    m.getSource('boundary').setData(showBoundary ? boundary : EMPTY);
  }, [ready, boundary, showBoundary]);
  const planned = useMemo(() => new window.Map((preview?.items || []).map(i => [i.id, i.sequence_no])), [preview]);
  const connectedOrder = useMemo(() => new window.Map(connected.map((id, i) => [id, i + 1])), [connected]);
  useEffect(() => {
    if (!ready) return;
    map.current.getSource('societies').setData(collection(rows.filter(r => r.mapped).map(r => {
      const seq = planned.get(r.id) ?? connectedOrder.get(r.id) ?? r.sequence_no;
      return feature({ type: 'Point', coordinates: [r.lon, r.lat] }, { id: r.id, selected: connectedOrder.has(r.id) || focus?.id === r.id, planned: planned.has(r.id), ...(seq != null ? { label: String(seq) } : {}) });
    })));
  }, [ready, rows, planned, connectedOrder, focus]);
  const path = useMemo(() => { if (mode === 'route') return route; const lookup = new window.Map(rows.map(r => [r.id, r])); return connected.map(id => lookup.get(id)).filter(Boolean).map(r => [r.lon, r.lat]); }, [mode, route, connected, rows]);
  useEffect(() => {
    if (!ready) return;
    map.current.getSource('route').setData(path.length > 1 ? collection([feature({ type: 'LineString', coordinates: path })]) : EMPTY);
    map.current.getSource('vertices').setData(mode === 'route' ? collection(path.map(p => feature({ type: 'Point', coordinates: p }))) : EMPTY);
    map.current.getCanvas().style.cursor = active ? 'crosshair' : '';
  }, [ready, path, active, mode]);
  const fit = () => {
    const m = map.current; if (!m) return; let bounds = new maplibregl.LngLatBounds();
    const extend = p => bounds.extend(p);
    if (showBoundary) boundary.features.forEach(f => { if (f.geometry.type === 'Polygon') f.geometry.coordinates[0].forEach(extend); });
    rows.filter(r => r.mapped).forEach(r => extend([r.lon, r.lat]));
    if (!bounds.isEmpty()) m.fitBounds(bounds, { padding: 70, maxZoom: 17, duration: 650 });
  };
  useEffect(() => { if (!ready || lastFit.current === fitKey || (!rows.length && !boundary.features.length)) return; lastFit.current = fitKey; fit(); }, [ready, fitKey, rows, boundary]);
  useEffect(() => { if (ready && focus?.mapped) map.current.easeTo({ center: [focus.lon, focus.lat], zoom: Math.max(map.current.getZoom(), 16), duration: 500 }); }, [focus, ready]);
  return <div className="map-wrap"><div className="map-canvas" ref={container} />{!ready && <div className="map-loading"><LoaderCircle className="spin" size={28} /><span>{mapError || 'Loading GIS basemap…'}</span></div>}
    <div className="map-top"><div className="map-chip"><span className={'dot ' + (active ? 'live' : '')} />{active ? (mode === 'route' ? 'Drawing route' : 'Connecting societies') : 'Explore map'}</div><IconButton className="map-chip" icon={LocateFixed} label="Fit ward to view" onClick={fit} /></div>
    <div className="map-legend"><span><i className="legend-area" />Ward boundary</span><span><i className="legend-point" />Society</span><span><i className="legend-seq" />Sequence</span><span><i className="legend-line" />Route</span></div>
  </div>;
}
function App() {
  const [wards, setWards] = useState([]), [dbMode, setDbMode] = useState(''), [ward, setWard] = useState('');
  const [all, setAll] = useState([]), [boundary, setBoundary] = useState(EMPTY), [boundaryWarning, setBoundaryWarning] = useState('');
  const [pocketOn, setPocketOn] = useState(false), [pocket, setPocket] = useState(''), [showBoundary, setShowBoundary] = useState(true);
  const [mode, setMode] = useState('route'), [drawing, setDrawing] = useState(false), [route, setRoute] = useState([]), [connected, setConnected] = useState([]), [distance, setDistance] = useState('');
  const [preview, setPreview] = useState(null), [busy, setBusy] = useState(''), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [focus, setFocus] = useState(null), [search, setSearch] = useState(''), [page, setPage] = useState(0), [confirm, setConfirm] = useState(false), [reload, setReload] = useState(0);
  const rev = useRef(0);
  const invalidate = () => { rev.current++; setPreview(null); setNotice(''); };
  const reset = () => { invalidate(); setRoute([]); setConnected([]); setDrawing(false); setFocus(null); setPage(0); };
  useEffect(() => { const c = new AbortController(); api('/wards', null, c.signal).then(d => { setWards(d.wards); setDbMode(d.mode); setWard(current => d.wards.some(w => w.id === current) ? current : (d.wards[0]?.id || '')); if (!d.wards.length) setLoading(false); }).catch(e => { if (e.name !== 'AbortError') { setError(e.message); setLoading(false); } }); return () => c.abort(); }, [reload]);
  useEffect(() => {
    if (!ward) return; const c = new AbortController(); setLoading(true); setAll([]); setBoundary(EMPTY); setBoundaryWarning('');
    api(`/wards/${encodeURIComponent(ward)}/societies`, null, c.signal).then(d => setAll(d.societies)).catch(e => { if (e.name !== 'AbortError') setError(e.message); }).finally(() => { if (!c.signal.aborted) setLoading(false); });
    api(`/wards/${encodeURIComponent(ward)}/boundary`, null, c.signal).then(d => { setBoundary(d.geojson); setBoundaryWarning(d.warning || ''); }).catch(e => { if (e.name !== 'AbortError') setBoundaryWarning('Ward boundary unavailable.'); });
    return () => c.abort();
  }, [ward, reload]);
  const pockets = useMemo(() => [...new Set(all.map(r => r.pocket_id).filter(p => p !== null))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [all]);
  const rows = useMemo(() => all.filter(r => !pocketOn || !pocket || r.pocket_id === pocket), [all, pocketOn, pocket]);
  const mapped = rows.filter(r => r.mapped).length, sequenced = rows.filter(r => r.sequence_no != null && r.sequence_no > 0).length;
  const planMap = useMemo(() => new window.Map((preview?.items || []).map(i => [i.id, i])), [preview]);
  const visible = useMemo(() => { const q = search.trim().toLowerCase(); return [...rows].filter(r => !q || `${r.name} ${r.name_mar || ''} ${r.id} ${r.pocket_id || ''}`.toLowerCase().includes(q)).sort((a, b) => (planMap.get(a.id)?.sequence_no ?? (preview ? Infinity : a.sequence_no ?? Infinity)) - (planMap.get(b.id)?.sequence_no ?? (preview ? Infinity : b.sequence_no ?? Infinity)) || a.name.localeCompare(b.name)); }, [rows, search, planMap, preview]);
  const pageCount = Math.max(1, Math.ceil(visible.length / 100));
  useEffect(() => { setPage(p => Math.min(p, pageCount - 1)); }, [pageCount]);
  const chooseWard = id => { reset(); setWard(id); setPocket(''); setPocketOn(false); setError(''); if (!id) { setAll([]); setBoundary(EMPTY); setBoundaryWarning(''); setLoading(false); } };
  const changeMode = m => { reset(); setMode(m); };
  const onMapClick = (point, id) => {
    if (busy || loading) return;
    const row = id && rows.find(r => r.id === id);
    if (!drawing) { if (row) setFocus(row); return; }
    if (mode === 'connect') { if (connected.length >= 20000) { setError('Selection limit reached. Use a pocket filter.'); return; } if (row && !connected.includes(id)) { invalidate(); setConnected(prev => [...prev, id]); } }
    else { if (route.length >= 1000) { setError('Route has reached the 1,000 vertex limit.'); return; } invalidate(); setRoute(prev => [...prev, row ? [row.lon, row.lat] : point]); }
  };
  const request = () => ({ ward_id: ward, pocket_id: pocketOn && pocket ? pocket : null, mode, route, ids: connected, max_distance: mode === 'route' && distance !== '' ? Number(distance) : null });
  const canGenerate = !!ward && !loading && !busy && (mode === 'route' ? route.length >= 2 : connected.length >= 1) && (!pocketOn || !!pocket) && (mode !== 'route' || distance === '' || (Number(distance) > 0 && Number(distance) <= 100000));
  async function generate() {
    if (!canGenerate) return; setBusy('preview'); setDrawing(false); setError(''); setNotice(''); setPreview(null); const version = ++rev.current;
    try { const result = await api('/sequence/preview', request()); if (version === rev.current) { setPreview(result); setPage(0); setNotice(`${result.items.length} societies ready to update.`); } } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  async function save() {
    setConfirm(false); if (!preview || busy) return; setBusy('save'); setError('');
    try { const d = await api('/sequence/save', { ...request(), snapshot: preview.snapshot }); setAll(prev => prev.map(r => planMap.has(r.id) ? { ...r, sequence_no: planMap.get(r.id).sequence_no } : r)); setPreview(null); setNotice(`${d.saved} societies saved${dbMode === 'demo' ? ' to demo session' : ' to SQL Server'}.`); }
    catch (e) { setError(e.message); setPreview(null); } finally { setBusy(''); }
  }
  const vertices = mode === 'route' ? route.length : connected.length;
  const disabled = loading || !!busy || !ward;
  return <div className="app"><header className="topbar"><div className="brand"><div className="brand-icon"><Map size={23} /></div><div><strong>Survey<span>GIS</span></strong><small>PANVEL · SURVEY OPERATIONS</small></div></div><div className="header-right"><span className="status"><span className={'dot ' + (dbMode ? 'live' : '')} />{dbMode === 'demo' ? 'Demo workspace' : dbMode === 'sql' ? 'SQL Server mode' : 'Connecting'}</span><span className="header-divider" /><span className="user-icon"><Database size={17} /></span><span className="header-name">Sequence manager<small>Survey 2026</small></span></div></header>
    <main className="workspace"><div className="page-heading"><div><div className="eyebrow">SURVEY MANAGEMENT / GIS</div><h1>Society sequencing</h1><p>Define the survey path, preview the order and publish sequence numbers.</p></div><IconButton className="secondary" icon={RefreshCw} label="Reload ward data" disabled={!!busy || loading} onClick={() => { reset(); setError(''); setReload(x => x + 1); }}>Reload data</IconButton></div>
      {dbMode === 'demo' && <div className="demo-banner"><AlertCircle size={16} /> Sample data only. Changes stay in this demo session; connect SQL Server to use real societies.</div>}
      {error && <div role="alert" className="message error"><AlertCircle size={18} /><span>{error}</span><IconButton icon={X} label="Dismiss error" onClick={() => setError('')} /></div>}
      <section className="metrics"><Metric icon={MapPin} title="Societies in scope" value={rows.length} caption="Active records" /><Metric icon={Crosshair} title="Mapped locations" value={mapped} caption={`${rows.length - mapped} without valid GPS`} /><Metric icon={Check} title="Saved sequences" value={sequenced} caption={`${rows.length - sequenced} pending`} /><Metric icon={ListOrdered} title="Preview ready" value={preview?.items.length ?? 0} caption={preview ? 'Not yet published' : 'Generate to preview'} /></section>
      <div className="editor"><aside className="panel controls"><div className="panel-head"><div className="panel-kicker">01 / CONFIGURE</div><h2>Map controls</h2></div><div className="panel-body"><label>Ward <span className="required">*</span><select value={ward} disabled={!!busy} onChange={e => chooseWard(e.target.value)}><option value="">Select ward</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <div className="toggle-row"><div><strong>Pocket filter</strong><small>Restrict the update scope</small></div><button className={'switch ' + (pocketOn ? 'on' : '')} role="switch" aria-checked={pocketOn} aria-label="Pocket filter" disabled={disabled} onClick={() => { reset(); setPocketOn(!pocketOn); setPocket(!pocketOn ? pockets[0] || '' : ''); }}><span /></button></div>
        {pocketOn && <label className="appear">Pocket<select value={pocket} disabled={disabled} onChange={e => { reset(); setPocket(e.target.value); }}><option value="">Select pocket</option>{pockets.map(p => <option value={p} key={p}>Pocket {p}</option>)}</select></label>}
        <div className="toggle-row"><div><strong>Ward boundary</strong><small>Show KML polygon</small></div><button className={'switch ' + (showBoundary ? 'on' : '')} role="switch" aria-checked={showBoundary} aria-label="Ward boundary" onClick={() => setShowBoundary(!showBoundary)}><span /></button></div>
        {boundaryWarning && <p className="warning-text">{boundaryWarning}</p>}
        <div className="section-line" /><div className="panel-kicker">02 / DEFINE ROUTE</div><h3>Sequencing method</h3><div className="mode-options"><button className={mode === 'route' ? 'mode selected' : 'mode'} disabled={disabled} onClick={() => changeMode('route')}><Route size={20} /><span><strong>Draw route</strong><small>Order along a line</small></span>{mode === 'route' && <Check size={15} />}</button><button className={mode === 'connect' ? 'mode selected' : 'mode'} disabled={disabled} onClick={() => changeMode('connect')}><MousePointer2 size={20} /><span><strong>Connect points</strong><small>Exact click order</small></span>{mode === 'connect' && <Check size={15} />}</button></div>
        {mode === 'route' && <label className="appear">Max distance from route (m)<input type="number" min="1" max="100000" placeholder="All mapped societies" value={distance} disabled={disabled} onChange={e => { invalidate(); setDistance(e.target.value); }} /></label>}
        <IconButton className={drawing ? 'primary outline' : 'primary'} icon={drawing ? Check : mode === 'route' ? Route : MousePointer2} label={drawing ? 'Finish drawing' : 'Start drawing'} disabled={disabled || (pocketOn && !pocket)} onClick={() => setDrawing(!drawing)}>{drawing ? 'Finish drawing' : mode === 'route' ? 'Start drawing' : 'Start connecting'}</IconButton>
        <div className="route-actions"><IconButton className="icon-only" icon={Undo2} label="Undo last point" disabled={disabled || !vertices} onClick={() => { invalidate(); mode === 'route' ? setRoute(r => r.slice(0, -1)) : setConnected(r => r.slice(0, -1)); }} /><IconButton className="icon-only" icon={ArrowLeftRight} label="Reverse order" disabled={disabled || vertices < 2} onClick={() => { invalidate(); mode === 'route' ? setRoute(r => [...r].reverse()) : setConnected(r => [...r].reverse()); }} /><IconButton className="icon-only" icon={Trash2} label="Clear route" disabled={disabled || !vertices} onClick={reset} /><span>{vertices} {mode === 'route' ? 'vertices' : 'selected'}</span></div><p className="hint"><CircleHelp size={15} />{mode === 'route' ? 'Click on the map to add route vertices. Start at the first survey location.' : 'Click society markers in your desired visiting order.'}</p>
        <div className="section-line" /><div className="panel-kicker">03 / REVIEW & PUBLISH</div><IconButton className="primary" icon={busy === 'preview' ? LoaderCircle : (preview || sequenced) ? RotateCcw : ListOrdered} label="Generate or regenerate sequence" disabled={!canGenerate} onClick={generate}>{busy === 'preview' ? 'Generating…' : (preview || sequenced) ? 'Regenerate sequence' : 'Generate sequence'}</IconButton><IconButton className="save-btn" icon={busy === 'save' ? LoaderCircle : Save} label="Save sequence" disabled={!preview || !!busy} onClick={() => setConfirm(true)}>{busy === 'save' ? 'Saving…' : 'Save to database'}</IconButton><p className="hint">Updates require a preview and confirmation. Other societies are not changed.</p></div></aside>
        <section className="panel map-panel"><div className="map-header"><div><h2><Layers3 size={19} /> Ward GIS map</h2><small>{wards.find(w => w.id === ward)?.name || 'Select a ward'} · {mapped} mapped</small></div><span className="map-badge">LIVE MAP</span></div><div className="map-body"><MapView rows={rows} boundary={boundary} showBoundary={showBoundary} route={route} connected={connected} mode={mode} active={drawing} preview={preview} focus={focus} onMapClick={onMapClick} fitKey={`${ward}:${pocketOn ? pocket : ''}:${reload}:${showBoundary ? boundary.features.length : 0}`} />{loading && <div className="loading-overlay"><div className="loader-card"><LoaderCircle className="spin" size={30} /><strong>Loading ward data</strong><small>Preparing society locations</small></div></div>}</div><div className="map-footer"><span><span className="dot live" /> WGS 84 · GPS coordinates</span><span>{drawing ? 'Click to add a point' : 'Pan & zoom to explore'}</span></div></section>
        <aside className="panel results"><div className="panel-head"><div className="panel-kicker">04 / INSPECT</div><h2>{preview ? 'Sequence preview' : 'Society register'}</h2><p>{preview ? `${preview.items.length} proposed updates` : `${rows.length} societies in current scope`}</p></div><div className="result-body"><div className="search"><Search size={17} /><input aria-label="Search societies" placeholder="Search society or ID" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></div>{notice && <div className="message success"><Check size={16} /><span>{notice}</span></div>}{preview && <div className="preview-summary"><strong>Review before saving</strong><span>{preview.unmapped} unmapped · {preview.excluded} not selected</span><span>{preview.reserved_count} existing sequence slots reserved outside selection.</span></div>}
          <div className="table-head"><span>SEQ.</span><span>SOCIETY / POCKET</span><span>GPS</span></div><div className="society-list">{visible.slice(page * 100, (page + 1) * 100).map(r => { const item = planMap.get(r.id); return <button className={'society-row ' + (focus?.id === r.id ? 'focused' : '')} key={r.id} onClick={() => setFocus(r)}><span className={'sequence ' + (item ? 'proposed' : '')}>{pretty(item?.sequence_no ?? r.sequence_no)}</span><span className="society-name"><strong>{r.name}</strong><small>#{r.id} · Pocket {pretty(r.pocket_id)}</small>{item && <small>Was {pretty(item.old_sequence)}{item.distance_m != null ? ` · ${item.distance_m} m from route` : ''}</small>}</span><span title={r.mapped ? 'Valid GPS' : 'Missing or invalid GPS'} className={'gps ' + (r.mapped ? 'good' : 'bad')}><MapPin size={15} /></span></button> })}{!visible.length && <div className="empty"><MapPin size={26} /><strong>No societies found</strong><small>Try another ward or search.</small></div>}</div><div className="pager"><span>{visible.length ? `${page * 100 + 1}–${Math.min((page + 1) * 100, visible.length)} of ${visible.length}` : '0 records'}</span><IconButton icon={ChevronLeft} label="Previous page" disabled={page === 0} onClick={() => setPage(p => p - 1)} /><IconButton icon={ChevronRight} label="Next page" disabled={page + 1 >= pageCount} onClick={() => setPage(p => p + 1)} /></div></div></aside></div>
      <footer>Panvel Survey 2026 <span>•</span> GIS sequence workspace <span>•</span> Review changes before publishing</footer></main>
    {confirm && <div className="modal-backdrop" onClick={() => setConfirm(false)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={e => e.stopPropagation()}><div className="modal-icon"><Save size={26} /></div><h2 id="confirm-title">Publish sequence numbers?</h2><p>This will update {preview.items.length} societies in the selected scope{dbMode === 'demo' ? ' (demo only)' : ''}. All other rows remain unchanged.</p><div className="modal-actions"><button className="secondary" onClick={() => setConfirm(false)}>Cancel</button><IconButton icon={Save} className="primary" label="Confirm save" onClick={save}>Confirm & save</IconButton></div></div></div>}
  </div>;
}
function Metric({ icon: Icon, title, value, caption }) { return <div className="metric"><div className="metric-icon"><Icon size={21} strokeWidth={1.7} /></div><div><span>{title}</span><strong>{value}</strong><small>{caption}</small></div></div> }
createRoot(document.getElementById('root')).render(<App />);
