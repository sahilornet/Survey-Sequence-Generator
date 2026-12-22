# SurveyGIS — Panvel Society Sequence Manager

A local-first React + MapLibre GIS screen backed by FastAPI (Python) and Microsoft SQL Server. No Streamlit. The default demo mode uses two fictional wards, 24 fictional societies and synthetic boundaries near Panvel. It never contacts your database. Demo writes are in memory and are lost when the API process restarts.

## Start the application (Windows / PowerShell)

Prerequisites: Python 3.11–3.13, Node.js 22.12+ (or 20.19+), npm, and network access to install packages and load the basemap. For live SQL mode, install Microsoft ODBC Driver 18 for SQL Server and ensure the database is reachable.

1. Extract the ZIP. Open PowerShell inside `survey-sequence/backend`:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

2. In a second PowerShell window, open `survey-sequence/frontend`:

```powershell
npm install
npm run dev
```

3. Open **http://localhost:5173**. Try drawing a line or connecting points, previewing, reversing and saving. API docs: http://127.0.0.1:8000/docs.

For Linux/macOS, use `python3 -m venv .venv`, `.venv/bin/python -m pip install -r requirements.txt`, `cp .env.example .env`, and `.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000`.

For a single local server after development, run `npm install` and `npm run build` in `frontend`; restart FastAPI from `backend`. The built application is served at http://127.0.0.1:8000. The Vite development proxy and production mounting avoid cross-origin API calls. The frontend dependencies are semver ranges; npm generates a lock file on first installation. Commit that lock file for reproducible deployments.

## Connect to your SQL Server

Edit `backend/.env` (do not share it or commit it):

```dotenv
APP_MODE=sql
SQL_CONNECTION_STRING=DRIVER={ODBC Driver 18 for SQL Server};SERVER=YOUR_SERVER;DATABASE=panvel_survey_2026;Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=no;
KML_ALLOWED_HOSTS=your-approved-kml-host.example.com
```

For SQL authentication, replace `Trusted_Connection=yes;` with `UID=YOUR_USER;PWD=YOUR_PASSWORD;`. Use a valid trusted server certificate. Restart the API after any `.env` change. The database user needs SELECT on the two tables and UPDATE on `dbo.society_master.sequence_no`. Test on a database copy before enabling real writes.

The repository uses your provided table names and columns, `dbo.ward_master` and `dbo.society_master`, with the database selected in the connection string. The ward list and map only show `is_active=1` records. Pockets are derived from active societies because no pocket master table was provided. The application assumes `ward_id`, `society_id` and `pocket_id` can be matched from string parameters, `society_id` is unique within a ward, coordinates are numeric WGS84 longitude/latitude, and `sequence_no` is an integer with sufficient range. It does not touch other columns.

`ward_master.kml_file_url` is fetched by the Python backend, not the browser. Set `KML_ALLOWED_HOSTS` to an explicit comma-separated list of trusted HTTPS hostnames. The parser supports plain KML Polygon / MultiGeometry polygon components and holes. It does not support KMZ, NetworkLinks, remote redirects, local paths or private authenticated KML stores out of the box. KML is cached per URL until API restart; missing or invalid boundaries produce a visible warning. Set trusted network egress rules for deployed systems.

## Workflow

- Select a ward. Switch on the optional pocket filter and select a pocket. The ward KML appears as a restrained teal fill and outline.
- **Draw route:** Start drawing and click map positions (or markers to snap to society coordinates). Finish drawing, then generate. Each valid society in the scope is projected to the closest point of the polyline; order is the cumulative distance from the first vertex. Optional maximum distance in metres excludes distant societies. Leave blank to include all mapped societies in the selected scope. This is geographic ordering, not a road-network routing or travelling-salesman optimization. Avoid self-crossing paths if order is ambiguous; exact ties are deterministic by distance then ID.
- **Connect points:** Click each mapped society in the exact desired order. Only clicked societies are included. Undo, reverse, clear or redraw as needed.
- **Generate / regenerate:** Python calculates the proposed numbers; numbered markers and the register reflect them before any database write. Review the proposed values and distance information, then click Save to database and confirm.
- **Numbering policy:** Ward-wide positive sequence numbers are allocated in ascending order, starting at the smallest unused number, preserving sequence numbers of every non-target row in that ward (including inactive and invalid-GPS rows). A pocket or partial-route result can therefore have gaps. Existing duplicates in untouched rows are not repaired. A full ward regeneration starts at 1 only if no reserved slots remain. This policy avoids new duplicates within the ward without modifying out-of-scope societies. Confirm this matches your operational rules before live use.
- The preview holds a snapshot hash of the ward. Save recomputes the plan inside a transaction using SQL Server update/range locks, rejects a stale preview, and rolls back on error. Two-phase temporary sequence values accommodate swaps under an ordinary ward-level unique index. The temporary values must be compatible with your actual SQL constraints, triggers and integer range; global unique sequence constraints or business rules that forbid temporary numbers are not assumed.

## Frontend and performance

- Responsive three-pane GIS workspace, neutral slate and teal palette, loading overlays, transitions, hover and press micro-interactions, reduced-motion support.
- MapLibre GL JS WebGL GeoJSON layers rather than separate DOM markers; batched source updates and map camera transitions.
- Paginated, searchable society register (100 records per page). Marker locations and sequences are loaded once per ward; pocket filtering is in browser memory. KML loads independently and is cached server-side.
- Default basemap is the external OpenFreeMap Liberty style; use your licensed/internal tile provider if necessary by setting `VITE_MAP_STYLE` in `frontend/.env` before build. The configured style must support glyphs (`Noto Sans Regular`) for numbered markers. Internet access is needed for the default basemap, map fonts and optional UI fonts. No society names/IDs are sent to the tile provider by the application, but map tile requests can reveal approximate viewed geographic regions. Keep operational data on your approved network.
- For very large wards, benchmark route preview and database saves on real data. The pure-Python projection is O(number of mapped societies × number of route segments), with a 1,000-vertex API cap. The SQL save uses parameterized updates, not string interpolation. Consider a staging table/table-valued parameter for bulk updates at larger scale. The current performance has not been benchmarked against the live database.

## Database review before deployment

`sql_review.sql` contains optional read-only diagnostics and a commented index suggestion. Review data types, key uniqueness, existing sequence constraints, triggers, indexes and backups. Do not execute schema changes without approval. Authentication and authorization are not included in this local development build. Before making the API reachable by other users, integrate your organization's SSO/access controls, HTTPS, CSRF protection if using cookie authentication, audit trail, request limits, backups and deployment monitoring. Do not expose the write API to the public internet.

## Project files

```
backend/
  main.py          FastAPI endpoints and preview/save validation
  sequencing.py    Pure Python route projection and sequence allocation
  repository.py    SQL Server repository, transaction handling, demo data
  boundaries.py    KML fetching and secure XML parsing
  test_gis.py      Five backend tests
  .env.example     Configuration template
  requirements.txt
frontend/
  src/main.jsx     React interface and MapLibre map controls
  src/styles.css   Responsive styling, loaders and animations
  package.json
  vite.config.js
  index.html
sql_review.sql
```

## Verification status

Five tests passed in the development environment (route order and reverse, pocket scope and reserved slots, distance cutoff, KML holes, demo API save and stale-preview rejection). Run them from `backend` with `python -m pip install pytest httpx` then `python -m pytest -q test_gis.py`. Live SQL Server, actual KML URLs and browser rendering have not been tested. npm registry access was unavailable in the generation environment, so frontend installation and production build could not be verified. After installing dependencies locally, run `npm run build` and perform a full browser smoke test before use. No live database changes were made.
