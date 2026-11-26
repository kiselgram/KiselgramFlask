import csv
import io
import json
import sqlite3
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from werkzeug.security import generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "instance" / "kiselgram.db"
PORT = 5601

HTML_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Kiselgram DB — Excel View</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body { display: flex; flex-direction: column; height: 100vh; background: #f3f3f3; color: #222; }

  /* Top Excel Ribbon */
  .ribbon { background: #107c41; color: white; padding: 8px 16px; display: flex; align-items: center; gap: 12px; }
  .ribbon h1 { font-size: 15px; font-weight: 600; margin-right: auto; }
  .ribbon button { background: rgba(255,255,255,0.18); border: 1px solid rgba(255,255,255,0.3); color: white; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 13px; }
  .ribbon button:hover { background: rgba(255,255,255,0.3); }

  /* Formula / Value Bar */
  .formula-bar { display: flex; align-items: center; background: #fff; border-bottom: 1px solid #d4d4d4; padding: 4px 8px; gap: 8px; }
  .cell-ref { width: 110px; text-align: center; font-size: 12px; font-weight: 600; color: #555; border-right: 1px solid #e0e0e0; padding-right: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fx-label { font-family: Georgia, serif; font-style: italic; font-weight: bold; color: #107c41; padding: 0 4px; }
  #formula-input { flex: 1; border: none; outline: none; font-size: 13px; font-family: monospace; padding: 4px; }

  /* Spreadsheet Grid */
  .grid-container { flex: 1; overflow: auto; background: #fff; }
  table { border-collapse: collapse; width: max-content; min-width: 100%; table-layout: fixed; }
  th, td { border: 1px solid #d4d4d4; padding: 0; min-width: 130px; max-width: 320px; height: 28px; font-size: 13px; }
  th { background: #f8f9fa; font-weight: 600; color: #333; position: sticky; top: 0; z-index: 2; text-align: left; padding: 4px 8px; user-select: none; }
  th .col-type { font-weight: 400; font-size: 10px; color: #888; margin-left: 4px; }
  .row-num { background: #f8f9fa; color: #666; text-align: center; min-width: 45px; max-width: 45px; width: 45px; position: sticky; left: 0; z-index: 1; font-size: 12px; user-select: none; }
  th.row-num { z-index: 3; }

  td input { width: 100%; height: 100%; border: 2px solid transparent; padding: 3px 7px; font-size: 13px; outline: none; background: transparent; }
  td input:focus { border-color: #107c41; background: #f6fff9; }
  tr:hover td:not(.row-num) { background: #f9fbf9; }

  .act-col { min-width: 64px; max-width: 64px; width: 64px; text-align: center; }
  .act-btn { background: none; border: none; cursor: pointer; font-size: 14px; opacity: 0.55; padding: 0 4px; }
  .act-btn:hover { opacity: 1; }
  .dup-btn { color: #107c41; }
  .del-btn { color: #c00; }

  /* Bottom Sheet Tabs */
  .sheet-bar { background: #e6e6e6; border-top: 1px solid #ccc; display: flex; align-items: center; padding: 0 8px; height: 32px; gap: 4px; overflow-x: auto; }
  .sheet-tab { padding: 5px 14px; font-size: 12px; cursor: pointer; border: 1px solid transparent; border-top: none; background: #dcdcdc; color: #444; border-radius: 0 0 4px 4px; }
  .sheet-tab.active { background: #fff; color: #107c41; font-weight: 600; border-color: #ccc; }
  .status { margin-left: auto; font-size: 12px; color: #555; padding-right: 8px; white-space: nowrap; }
</style>
</head>
<body>

<div class="ribbon">
  <h1>📊 Kiselgram DB Editor</h1>
  <button onclick="addRow()">+ Add Row</button>
  <button onclick="exportCSV()">⬇ Export CSV</button>
  <button onclick="loadTable(currentTable)">↻ Refresh</button>
</div>

<div class="formula-bar">
  <div class="cell-ref" id="cell-ref">Ready</div>
  <span class="fx-label">fx</span>
  <input id="formula-input" placeholder="Click any cell to inspect/edit, or type SQL (e.g. SELECT * FROM user) and press Enter..." />
</div>

<div class="grid-container">
  <table id="grid"></table>
</div>

<div class="sheet-bar" id="sheet-bar">
  <div class="status" id="status">Connected</div>
</div>

<script>
let currentTable = null;
let columns = [];
let activeInput = null;

async function init() {
  const res = await fetch('/api/tables');
  const data = await res.json();
  const bar = document.getElementById('sheet-bar');
  const status = document.getElementById('status');
  bar.innerHTML = '';
  data.tables.forEach((t, idx) => {
    const tab = document.createElement('div');
    tab.className = 'sheet-tab' + (idx === 0 ? ' active' : '');
    tab.textContent = t;
    tab.onclick = () => {
      document.querySelectorAll('.sheet-tab').forEach(el => el.classList.remove('active'));
      tab.classList.add('active');
      loadTable(t);
    };
    bar.appendChild(tab);
  });
  bar.appendChild(status);
  if (data.tables.length > 0) loadTable(data.tables[0]);
}

async function loadTable(table) {
  currentTable = table;
  const res = await fetch(`/api/rows?table=${encodeURIComponent(table)}`);
  const data = await res.json();
  columns = data.columns;
  renderGrid(data.columns, data.rows);
  setStatus(`Loaded ${data.rows.length} rows from "${table}"`);
}

function renderGrid(cols, rows) {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';

  // Header
  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  hRow.innerHTML = `<th class="row-num">#</th>` +
    cols.map(c => `<th>${c.name}<span class="col-type">${c.type}${c.pk ? ' PK' : ''}</span></th>`).join('') +
    `<th class="act-col"></th>`;
  thead.appendChild(hRow);
  grid.appendChild(thead);

  // Body
  const tbody = document.createElement('tbody');
  rows.forEach((row, rIdx) => {
    const tr = document.createElement('tr');
    const rowId = row.__rowid__;
    tr.innerHTML = `<td class="row-num">${rIdx + 1}</td>`;

    cols.forEach(col => {
      const td = document.createElement('td');
      const input = document.createElement('input');
      const val = row[col.name];
      input.value = val === null ? '' : val;
      if (val === null) input.placeholder = 'NULL';

      input.onfocus = () => {
        activeInput = input;
        document.getElementById('cell-ref').textContent = `${col.name}:${rIdx + 1}`;
        document.getElementById('formula-input').value = input.value;
      };

      input.oninput = () => {
        document.getElementById('formula-input').value = input.value;
      };

      input.onchange = () => saveCell(rowId, col.name, input.value, input);
      input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };

      td.appendChild(input);
      tr.appendChild(td);
    });

    const actTd = document.createElement('td');
    actTd.className = 'act-col';
    actTd.innerHTML = `
      <button class="act-btn dup-btn" title="Duplicate row" onclick="duplicateRow(${rowId})">⧉</button>
      <button class="act-btn del-btn" title="Delete row" onclick="deleteRow(${rowId})">✕</button>
    `;
    tr.appendChild(actTd);
    tbody.appendChild(tr);
  });
  grid.appendChild(tbody);
}

// Formula bar sync & SQL runner
document.getElementById('formula-input').addEventListener('input', (e) => {
  if (activeInput) activeInput.value = e.target.value;
});
document.getElementById('formula-input').addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    const val = e.target.value.trim();
    if (activeInput && !/^(SELECT|UPDATE|DELETE|INSERT|PRAGMA|ALTER)/i.test(val)) {
      activeInput.dispatchEvent(new Event('change'));
      activeInput.blur();
    } else if (val) {
      const res = await fetch('/api/sql', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({sql: val})
      });
      const data = await res.json();
      if (data.error) setStatus('❌ ' + data.error);
      else {
        setStatus('✅ SQL executed');
        if (currentTable) loadTable(currentTable);
      }
    }
  }
});

async function saveCell(rowid, column, value, inputEl) {
  const res = await fetch('/api/update', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({table: currentTable, rowid, column, value})
  });
  const data = await res.json();
  if (data.error) {
    setStatus('❌ ' + data.error);
  } else {
    if (inputEl && data.value !== undefined) {
      inputEl.value = data.value === null ? '' : data.value;
      if (activeInput === inputEl) {
        document.getElementById('formula-input').value = inputEl.value;
      }
    }
    setStatus(`Saved ${column} (row ${rowid})`);
  }
}

async function addRow() {
  if (!currentTable) return;
  const res = await fetch('/api/insert', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({table: currentTable})
  });
  const data = await res.json();
  if (data.error) setStatus('❌ ' + data.error);
  else loadTable(currentTable);
}

async function duplicateRow(rowid) {
  const res = await fetch('/api/duplicate', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({table: currentTable, rowid})
  });
  const data = await res.json();
  if (data.error) {
    setStatus('❌ ' + data.error);
  } else {
    await loadTable(currentTable);
    setStatus(`Duplicated row ${rowid}`);
  }
}

async function deleteRow(rowid) {
  if (!confirm('Delete this row?')) return;
  const res = await fetch('/api/delete', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({table: currentTable, rowid})
  });
  const data = await res.json();
  if (data.error) setStatus('❌ ' + data.error);
  else loadTable(currentTable);
}

function exportCSV() {
  if (currentTable) window.location = `/api/export?table=${encodeURIComponent(currentTable)}`;
}

function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}

init();
</script>
</body>
</html>
"""

class DBHandler(BaseHTTPRequestHandler):
    PASSWORD_COLS = {"password", "password_hash", "passwd", "pwd"}
    HASH_PREFIXES = ("scrypt:", "pbkdf2:", "$2a$", "$2b$", "$2y$", "$argon2")
    HASH_METHOD = "pbkdf2:sha256:600000"

    def _log(self, level: str, msg: str):
        from datetime import datetime
        ts = datetime.now().strftime("%H:%M:%S")
        print(f"[{ts}] [{level}] {msg}", flush=True)

    def _conn(self):
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        return conn

    def _valid_tables(self, conn):
        cur = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        return [r["name"] for r in cur.fetchall()]

    def _unique_columns(self, conn, table: str) -> set[str]:
        unique_cols = set()
        for idx in conn.execute(f'PRAGMA index_list("{table}")').fetchall():
            if idx["unique"]:
                for info in conn.execute(f'PRAGMA index_info("{idx["name"]}")').fetchall():
                    if info["name"]:
                        unique_cols.add(info["name"])
        return unique_cols

    def _maybe_hash_password(self, col: str, val):
        if val is None or col.lower() not in self.PASSWORD_COLS:
            return val
        val_str = str(val)
        if val_str.startswith(self.HASH_PREFIXES):
            return val_str
        self._log("AUTH", f"Hashing value for '{col}' using {self.HASH_METHOD}")
        return generate_password_hash(val_str, method=self.HASH_METHOD)

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)

        if parsed.path == "/":
            body = HTML_PAGE.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(body)

        elif parsed.path == "/api/tables":
            with self._conn() as conn:
                tables = self._valid_tables(conn)
                self._log("GET", f"Loaded tables ({len(tables)})")
                self._json({"tables": tables})

        elif parsed.path == "/api/rows":
            table = qs.get("table", [""])[0]
            with self._conn() as conn:
                if table not in self._valid_tables(conn):
                    self._log("WARN", f"Invalid table requested: '{table}'")
                    return self._json({"error": "Invalid table"}, 400)
                cols = [dict(r) for r in conn.execute(f'PRAGMA table_info("{table}")').fetchall()]
                rows = [dict(r) for r in conn.execute(f'SELECT rowid AS __rowid__, * FROM "{table}" LIMIT 500').fetchall()]
                self._log("GET", f"Fetched {len(rows)} rows from '{table}'")
                self._json({"columns": cols, "rows": rows})

        elif parsed.path == "/api/export":
            table = qs.get("table", [""])[0]
            with self._conn() as conn:
                if table not in self._valid_tables(conn):
                    self._log("WARN", f"Export failed — invalid table: '{table}'")
                    return self._json({"error": "Invalid table"}, 400)
                cur = conn.execute(f'SELECT * FROM "{table}"')
                output = io.StringIO()
                writer = csv.writer(output)
                writer.writerow([d[0] for d in cur.description])
                writer.writerows(cur.fetchall())
                csv_bytes = output.getvalue().encode("utf-8")
                self._log("EXPORT", f"Exported '{table}.csv' ({len(csv_bytes)} bytes)")
                self.send_response(200)
                self.send_header("Content-Type", "text/csv")
                self.send_header("Content-Disposition", f'attachment; filename="{table}.csv"')
                self.end_headers()
                self.wfile.write(csv_bytes)

    def do_POST(self):
        import uuid
        length = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(length) or "{}")

        try:
            with self._conn() as conn:
                if self.path == "/api/update":
                    table, rowid, col, val = data["table"], data["rowid"], data["column"], data["value"]
                    if table not in self._valid_tables(conn):
                        self._log("WARN", f"Update blocked — invalid table '{table}'")
                        return self._json({"error": "Invalid table"}, 400)
                    valid_cols = [r["name"] for r in conn.execute(f'PRAGMA table_info("{table}")').fetchall()]
                    if col not in valid_cols:
                        self._log("WARN", f"Update blocked — invalid column '{table}.{col}'")
                        return self._json({"error": "Invalid column"}, 400)

                    db_val = None if val == "" else self._maybe_hash_password(col, val)
                    conn.execute(f'UPDATE "{table}" SET "{col}" = ? WHERE rowid = ?', (db_val, rowid))
                    conn.commit()

                    display_val = f"{str(db_val)[:24]}..." if col.lower() in self.PASSWORD_COLS and db_val else repr(db_val)
                    self._log("UPDATE", f"{table}.{col} (rowid={rowid}) -> {display_val}")
                    self._json({"ok": True, "value": db_val})

                elif self.path == "/api/insert":
                    table = data["table"]
                    if table not in self._valid_tables(conn):
                        return self._json({"error": "Invalid table"}, 400)
                    cur = conn.execute(f'INSERT INTO "{table}" DEFAULT VALUES')
                    conn.commit()
                    self._log("INSERT", f"Added empty row to '{table}' (rowid={cur.lastrowid})")
                    self._json({"ok": True})

                elif self.path == "/api/duplicate":
                    table, rowid = data["table"], data["rowid"]
                    if table not in self._valid_tables(conn):
                        return self._json({"error": "Invalid table"}, 400)

                    orig = conn.execute(f'SELECT * FROM "{table}" WHERE rowid = ?', (rowid,)).fetchone()
                    if not orig:
                        return self._json({"error": "Row not found"}, 404)

                    cols_info = conn.execute(f'PRAGMA table_info("{table}")').fetchall()
                    copy_cols = [r["name"] for r in cols_info if r["pk"] == 0]
                    unique_cols = self._unique_columns(conn, table)
                    suffix = uuid.uuid4().hex[:4]

                    values = []
                    for col in copy_cols:
                        val = orig[col]
                        if col in unique_cols and val is not None:
                            if isinstance(val, str):
                                if "@" in val:
                                    local, domain = val.split("@", 1)
                                    val = f"{local}_{suffix}@{domain}"
                                else:
                                    val = f"{val}_{suffix}"
                            elif isinstance(val, int):
                                val = val + int(suffix, 16)
                        values.append(val)

                    if not copy_cols:
                        cur = conn.execute(f'INSERT INTO "{table}" DEFAULT VALUES')
                    else:
                        cols_sql = ", ".join(f'"{c}"' for c in copy_cols)
                        placeholders = ", ".join("?" for _ in copy_cols)
                        cur = conn.execute(
                            f'INSERT INTO "{table}" ({cols_sql}) VALUES ({placeholders})',
                            values,
                        )
                    conn.commit()
                    self._log("DUPLICATE", f"Cloned '{table}' rowid={rowid} -> new rowid={cur.lastrowid} (suffix=_{suffix})")
                    self._json({"ok": True})

                elif self.path == "/api/delete":
                    table, rowid = data["table"], data["rowid"]
                    if table not in self._valid_tables(conn):
                        return self._json({"error": "Invalid table"}, 400)
                    conn.execute(f'DELETE FROM "{table}" WHERE rowid = ?', (rowid,))
                    conn.commit()
                    self._log("DELETE", f"Deleted rowid={rowid} from '{table}'")
                    self._json({"ok": True})

                elif self.path == "/api/sql":
                    sql = data["sql"]
                    cur = conn.execute(sql)
                    conn.commit()
                    self._log("SQL", f"Executed: {sql} (rows affected: {cur.rowcount})")
                    self._json({"ok": True})

        except sqlite3.Error as e:
            self._log("ERROR", f"SQLite error on {self.path}: {e}")
            self._json({"error": str(e)}, 400)

    def log_message(self, format, *args):
        self._log("HTTP", f"{self.address_string()} - {format % args}")

if __name__ == "__main__":
    print(f"📊 Excel DB Editor running at http://127.0.0.1:{PORT}")
    print(f"📁 Database: {DB_PATH}")
    webbrowser.open(f"http://127.0.0.1:{PORT}")
    HTTPServer(("127.0.0.1", PORT), DBHandler).serve_forever()