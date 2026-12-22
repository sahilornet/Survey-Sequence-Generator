"""All geographic ordering and sequence allocation lives here, not in the UI."""
from math import cos, radians, hypot, isfinite
import hashlib
import json


def valid(lon, lat):
    return (isinstance(lon, (int, float)) and isinstance(lat, (int, float))
            and isfinite(lon) and isfinite(lat) and -180 <= lon <= 180
            and -90 <= lat <= 90 and (lon, lat) != (0, 0))


def snapshot(rows):
    data = sorted(rows, key=lambda r: r['id'])
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':'),
                                     ensure_ascii=False).encode()).hexdigest()


def build_plan(rows, pocket, mode, route, ids, max_distance=None):
    """Assign smallest available positive ward-wide numbers; never touch out-of-scope rows."""
    scoped = [r for r in rows if r['active'] and (pocket is None or r['pocket_id'] == pocket)]
    good = {r['id']: r for r in scoped if valid(r['lon'], r['lat'])}
    skipped = len(scoped) - len(good)
    ordered = []
    if mode == 'connect':
        if not ids or len(set(ids)) != len(ids) or any(i not in good for i in ids):
            raise ValueError('Select unique, mapped societies in the current filter.')
        ordered = [(good[i], None, None) for i in ids]
    elif mode == 'route':
        if len(route) < 2 or any(not valid(*p) for p in route):
            raise ValueError('Draw a route with at least two valid vertices.')
        # Local equirectangular metric projection; suitable for city-scale routes.
        lon0, lat0 = route[0]
        mx = 111195.08 * cos(radians(lat0))
        my = 111195.08
        def xy(lon, lat): return ((lon-lon0)*mx, (lat-lat0)*my)
        segments = []
        chain = 0.0
        for a, b in zip(route, route[1:]):
            ax, ay = xy(*a); bx, by = xy(*b)
            dx, dy = bx-ax, by-ay
            length = hypot(dx, dy)
            if length > 0.001:
                segments.append((ax, ay, dx, dy, length, chain))
                chain += length
        if not segments:
            raise ValueError('Route must have non-zero length.')
        for r in good.values():
            x, y = xy(r['lon'], r['lat'])
            best = (float('inf'), float('inf'))
            for ax, ay, dx, dy, length, start in segments:
                t = max(0, min(1, ((x-ax)*dx+(y-ay)*dy)/(length*length)))
                candidate = (hypot(x-ax-t*dx, y-ay-t*dy), start+t*length)
                if candidate < best: best = candidate
            distance, along = best
            if max_distance is None or distance <= max_distance:
                ordered.append((r, along, distance))
        ordered.sort(key=lambda item: (item[1], item[2], item[0]['id']))
    else:
        raise ValueError('Unknown sequencing mode.')
    if not ordered:
        raise ValueError('No eligible societies match this route or selection.')
    target_ids = {r['id'] for r, _, _ in ordered}
    reserved = {r['sequence_no'] for r in rows if r['id'] not in target_ids
                and r['sequence_no'] is not None and r['sequence_no'] > 0}
    n = 1
    result = []
    for r, along, distance in ordered:
        while n in reserved: n += 1
        result.append({'id': r['id'], 'name': r['name'], 'old_sequence': r['sequence_no'],
                       'sequence_no': n, 'along_m': round(along, 1) if along is not None else None,
                       'distance_m': round(distance, 1) if distance is not None else None})
        n += 1
    return {'items': result, 'unmapped': skipped, 'excluded': len(good)-len(ordered),
            'reserved_count': len(reserved), 'snapshot': snapshot(rows)}
