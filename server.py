# Tool shop program - offline server.
# Runs with plain Python 3 (no extra packages). Data is kept in data/shop.db (SQLite).
# Open http://localhost:8080 in the browser on this PC, or http://<this-PC-address>:8080 on a phone
# connected to the same router.

import json
import os
import shutil
import sqlite3
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
BACKUPS = os.path.join(ROOT, "backups")
DB = os.path.join(DATA, "shop.db")
WEB = os.path.join(HERE, "web")
SEED = os.path.join(ROOT, "seed", "items.json")
PHOTOS = os.path.join(ROOT, "invoice-photos")  # copy phone photos here by USB cable or flash drive
OCR_EXE = os.path.join(ROOT, "ocr", "tesseract.exe" if os.name == "nt" else "tesseract")
IMG_EXT = (".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp")
PORT = int(os.environ.get("SHOP_PORT", "8080"))
KEEP_BACKUPS = 2  # Nidaa: keep the newest copy and one before it, nothing more
VERSION = 40  # the screens check this, so they can ask for a restart after an update

LOCK = threading.Lock()  # one write at a time
TOKENS = set()  # opened Profile sessions (kept in memory only)


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def log(msg):
    try:
        os.makedirs(DATA, exist_ok=True)
        with open(os.path.join(DATA, "log.txt"), "a", encoding="utf-8") as f:
            f.write(now() + "  " + msg + "\n")
    except OSError:
        pass


SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS categories (code TEXT PRIMARY KEY, en TEXT, ar TEXT);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  cat TEXT,
  name TEXT NOT NULL,
  en TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  model TEXT DEFAULT '',
  qty REAL DEFAULT 0,
  cost REAL,
  price REAL,
  currency TEXT DEFAULT 'USD',
  location TEXT DEFAULT '',
  barcode TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  active INTEGER DEFAULT 1,
  updated TEXT
);
CREATE TABLE IF NOT EXISTS cost_history (
  id INTEGER PRIMARY KEY, item_id INTEGER, cost REAL, currency TEXT,
  date TEXT, supplier TEXT DEFAULT '', note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, item_id INTEGER, change REAL, qty_after REAL,
  reason TEXT, invoice_id INTEGER, date TEXT, note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, kind TEXT, date TEXT, customer TEXT DEFAULT '',
  note TEXT DEFAULT '', total_usd REAL DEFAULT 0, total_lbp REAL DEFAULT 0, rate REAL
);
CREATE TABLE IF NOT EXISTS invoice_lines (
  id INTEGER PRIMARY KEY, invoice_id INTEGER, item_id INTEGER, name TEXT,
  qty REAL, price REAL, currency TEXT, cost REAL
);
CREATE INDEX IF NOT EXISTS ix_moves_item ON stock_moves(item_id);
CREATE INDEX IF NOT EXISTS ix_cost_item ON cost_history(item_id);
CREATE INDEX IF NOT EXISTS ix_lines_inv ON invoice_lines(invoice_id);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', note TEXT DEFAULT '', created TEXT
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, customer_id INTEGER, amount REAL, currency TEXT, date TEXT, note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_pay_cust ON payments(customer_id);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, supplier TEXT DEFAULT '', ref TEXT DEFAULT '', date TEXT, photo TEXT DEFAULT '',
  total_usd REAL DEFAULT 0, total_lbp REAL DEFAULT 0, paper_total TEXT DEFAULT '', note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ocr_fix (
  wrong TEXT PRIMARY KEY, right TEXT, times INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS purchase_lines (
  id INTEGER PRIMARY KEY, purchase_id INTEGER, item_id INTEGER, name TEXT, qty REAL, cost REAL, currency TEXT, action TEXT
);
"""

DEFAULT_SETTINGS = {"shop_name": "Tool shop", "shop_name_ar": "محل العدة والأدوات الصحية", "lbp_rate": "89500", "low_stock": "5"}


def connect(path=DB):
    con = sqlite3.connect(path, timeout=10, check_same_thread=False, factory=ShopCon)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=FULL")  # written to disk before we say "saved"
    con.execute("PRAGMA foreign_keys=ON")
    return con


def db_ok(path):
    try:
        con = sqlite3.connect(path)
        r = con.execute("PRAGMA integrity_check").fetchone()[0]
        n = con.execute("SELECT count(*) FROM items").fetchone()[0]
        con.close()
        return r == "ok" and n >= 0
    except Exception:
        return False


def backup(reason="auto"):
    """Copy the database to the backups folder (takes about a second)."""
    try:
        os.makedirs(BACKUPS, exist_ok=True)
        name = "shop-" + datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + reason + ".db"
        dest = sqlite3.connect(os.path.join(BACKUPS, name))
        src = sqlite3.connect(DB)
        src.backup(dest)
        dest.close()
        src.close()
        files = sorted(f for f in os.listdir(BACKUPS) if f.startswith("shop-") and f.endswith(".db"))
        keep = set(files[-KEEP_BACKUPS:])
        for f in files:
            if f not in keep:
                os.remove(os.path.join(BACKUPS, f))
        return name
    except Exception as e:  # a failed backup must never stop a sale
        log("backup failed: %r" % e)
        return None


def self_repair():
    """If the data file is damaged, restore the newest good backup."""
    if not os.path.exists(DB) or db_ok(DB):
        return
    log("database damaged, restoring from backup")
    bad = DB + ".damaged-" + datetime.now().strftime("%Y%m%d-%H%M%S")
    shutil.move(DB, bad)
    for ext in ("-wal", "-shm"):
        if os.path.exists(DB + ext):
            shutil.move(DB + ext, bad + ext)
    if os.path.isdir(BACKUPS):
        for f in sorted(os.listdir(BACKUPS), reverse=True):
            p = os.path.join(BACKUPS, f)
            if f.endswith(".db") and db_ok(p):
                shutil.copy2(p, DB)
                log("restored " + f)
                print("Data file was damaged. Restored from backup " + f)
                return
    print("Data file was damaged and no backup was found. Starting fresh from the item list.")


RESET_FILE = os.path.join(ROOT, "RESET TEST DATA.txt")
KEEP_SETTINGS = []


def reset_test_data():
    """Start clean from the Excel item list. Keeps settings (rate, PIN, shop map) and a copy of the old data."""
    global KEEP_SETTINGS
    stamp = datetime.now().strftime("%Y-%m-%d %H%M")
    keep = os.path.join(ROOT, "old test data (before reset)")
    os.makedirs(keep, exist_ok=True)
    if os.path.exists(DB):
        src = sqlite3.connect(DB)
        dst = sqlite3.connect(os.path.join(keep, "shop before reset %s.db" % stamp))
        src.backup(dst)
        dst.close()
        try:
            KEEP_SETTINGS = [tuple(r) for r in src.execute("SELECT key, value FROM settings WHERE key != 'sync_key'")]
        except sqlite3.Error:
            KEEP_SETTINGS = []
        src.close()
        try:
            for ext in ("", "-wal", "-shm"):
                if os.path.exists(DB + ext):
                    os.remove(DB + ext)
        except OSError:
            print("  The program is already open in another black window. Close all black windows, then open Start shop.bat again.")
            print("  البرنامج مفتوح بشباك تاني. سكّر كل الشبابيك السودا وافتح من جديد")
            input("  Press Enter to close. ")
            sys.exit(1)
    if os.path.isdir(BACKUPS):  # old backups hold the test data: move them away so self-repair never brings it back
        old = os.path.join(keep, "old backups")
        os.makedirs(old, exist_ok=True)
        for f in os.listdir(BACKUPS):
            shutil.move(os.path.join(BACKUPS, f), os.path.join(old, f))
    os.remove(RESET_FILE)
    log("reset: started clean from the item list, old data kept in " + keep)
    print("  Clean start: test data removed. Items and prices are back as in the Excel list.")
    print("  The old data is kept in the folder: old test data (before reset)")


def init():
    os.makedirs(DATA, exist_ok=True)
    load_device()
    if os.path.exists(RESET_FILE):
        reset_test_data()
    os.makedirs(PHOTOS, exist_ok=True)
    self_repair()
    fresh = not os.path.exists(DB)
    con = connect()
    con.executescript(SCHEMA)
    cols = [r[1] for r in con.execute("PRAGMA table_info(invoices)")]
    if "customer_id" not in cols:  # update an older data file
        con.execute("ALTER TABLE invoices ADD COLUMN customer_id INTEGER")
        con.execute("ALTER TABLE invoices ADD COLUMN pay TEXT DEFAULT 'cash'")
    if "paid_date" not in [r[1] for r in con.execute("PRAGMA table_info(invoices)")]:
        con.execute("ALTER TABLE invoices ADD COLUMN paid_date TEXT")
    for k, v in DEFAULT_SETTINGS.items():
        con.execute("INSERT OR IGNORE INTO settings VALUES (?,?)", (k, v))
    for k, v in KEEP_SETTINGS:  # after a reset: keep the rate, PIN and shop map
        con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (k, v))
    con.commit()
    sync_setup(con)
    if not DEVICE.get("fresh") and (fresh or con.execute("SELECT count(*) FROM items").fetchone()[0] == 0):
        load_seed(con)
    fix_map_g1_counter(con)
    fix_map_g1_stairs(con)
    fix_map_g1_stand(con)
    fix_map_g1_board(con)
    # Nidaa, 18 Dec: a category for the Harden brand (different kinds of items, one brand)
    if not con.execute("SELECT 1 FROM categories WHERE code='HRD'").fetchone() and con.execute("SELECT count(*) FROM categories").fetchone()[0]:
        con.execute("INSERT INTO categories VALUES ('HRD','Harden (brand)','هاردن Harden')")
        con.commit()
    import_harden_list(con)
    if os.path.exists(os.path.join(ROOT, "RESET PIN.txt")):
        con.execute("DELETE FROM settings WHERE key IN ('pin_hash','pin_salt')")
        con.commit()
        os.remove(os.path.join(ROOT, "RESET PIN.txt"))
        print("  The Profile PIN was removed. Choose a new one in Profile.")
    con.close()
    backup("start")


def fix_map_g1_counter(con):
    """Nidaa, 18 Dec: in Garage 1 the counter (الكونتوار) and براغي have ONE level only (level 1, no floor).
    Runs once; the map keeps its old or new format, so Garage 2 is not touched."""
    if con.execute("SELECT 1 FROM settings WHERE key='fix_g1_counter_1218'").fetchone():
        return
    r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
    if r:
        try:
            m = json.loads(r[0])
        except ValueError:
            m = None
        g1 = None
        if isinstance(m, dict) and isinstance(m.get("maps"), list):
            g1 = next((g for g in m["maps"] if g.get("id") == "g1"), None)
            shapes = g1.get("shapes") if g1 else None
        elif isinstance(m, dict):
            shapes = m.get("shapes")
        else:
            shapes = None
        if isinstance(shapes, list):
            used = {x.get("letter") for x in shapes if x.get("kind") == "shelf"}
            for x in shapes:
                name = x.get("name") or ""
                if x.get("kind") == "counter" and "كونتوار" in name:
                    x["kind"] = "shelf"
                    x["letter"] = next(ch for ch in "LMNOPQRSTUVWXYZ" if ch not in used)
                    used.add(x["letter"])
                    x["color"] = x.get("color") or "#475569"
                if x.get("kind") == "shelf" and ("كونتوار" in name or "براغي" in name):
                    x["levels"] = 1
                    x["nofloor"] = True
            con.execute("INSERT OR REPLACE INTO settings VALUES ('shop_map',?)", (json.dumps(m, ensure_ascii=False),))
    con.execute("INSERT OR REPLACE INTO settings VALUES ('fix_g1_counter_1218','done')")
    con.commit()


def fix_map_g1_stairs(con):
    """Nidaa, 19 Dec (photos): in Garage 1 the stairs run along the left wall from the front up to the
    upper floor at the back; تحت الدرج stands UNDER the stairs and ورا الدرج BEHIND them (not to their right).
    Runs once and only moves shapes that still have those names; the map keeps its format."""
    if con.execute("SELECT 1 FROM settings WHERE key='fix_g1_stairs_1219'").fetchone():
        return
    r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
    if r:
        try:
            m = json.loads(r[0])
        except ValueError:
            m = None
        shapes = None
        if isinstance(m, dict) and isinstance(m.get("maps"), list):
            g1 = next((g for g in m["maps"] if g.get("id") == "g1"), None)
            shapes = g1.get("shapes") if g1 else None
        elif isinstance(m, dict):
            shapes = m.get("shapes")
        if isinstance(shapes, list):
            for x in shapes:
                name = x.get("name") or ""
                if x.get("kind") == "stairs":
                    x.update(x=18, y=230, w=110, h=290)
                elif x.get("kind") == "shelf" and "تحت الدرج" in name:
                    x.update(x=18, y=230, w=110, h=100)
                elif x.get("kind") == "shelf" and "ورا الدرج" in name:
                    x.update(x=18, y=80, w=110, h=150)
            con.execute("INSERT OR REPLACE INTO settings VALUES ('shop_map',?)", (json.dumps(m, ensure_ascii=False),))
    con.execute("INSERT OR REPLACE INTO settings VALUES ('fix_g1_stairs_1219','done')")
    con.commit()


def fix_map_g1_stand(con):
    """Nidaa, 19 Dec: the walkway between Garage 1's middle stand (ستاند النص) and the back shelves is too
    narrow to walk in. Runs once: moves the stand forward so about 1 m is left behind it."""
    if con.execute("SELECT 1 FROM settings WHERE key='fix_g1_stand_1219'").fetchone():
        return
    r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
    if r:
        try:
            m = json.loads(r[0])
        except ValueError:
            m = None
        shapes = None
        if isinstance(m, dict) and isinstance(m.get("maps"), list):
            g1 = next((g for g in m["maps"] if g.get("id") == "g1"), None)
            shapes = g1.get("shapes") if g1 else None
        elif isinstance(m, dict):
            shapes = m.get("shapes")
        if isinstance(shapes, list):
            for x in shapes:
                if x.get("kind") == "shelf" and "ستاند النص" in (x.get("name") or "") and (x.get("y") or 0) < 170:
                    bottom = (x.get("y") or 0) + (x.get("h") or 0)
                    x["y"] = 170
                    x["h"] = max(150, min(bottom, 435) - 170)
            con.execute("INSERT OR REPLACE INTO settings VALUES ('shop_map',?)", (json.dumps(m, ensure_ascii=False),))
    con.execute("INSERT OR REPLACE INTO settings VALUES ('fix_g1_stand_1219','done')")
    con.commit()


def fix_map_g1_board(con):
    """Nidaa, 19 Dec: Garage 1's display board (لوحة العرض) continues left to the corner of the upper floor
    by the stairs. Runs once."""
    if con.execute("SELECT 1 FROM settings WHERE key='fix_g1_board_1219'").fetchone():
        return
    r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
    if r:
        try:
            m = json.loads(r[0])
        except ValueError:
            m = None
        shapes = None
        if isinstance(m, dict) and isinstance(m.get("maps"), list):
            g1 = next((g for g in m["maps"] if g.get("id") == "g1"), None)
            shapes = g1.get("shapes") if g1 else None
        elif isinstance(m, dict):
            shapes = m.get("shapes")
        if isinstance(shapes, list):
            for x in shapes:
                if x.get("kind") == "shelf" and "لوحة العرض" in (x.get("name") or "") and (x.get("x") or 0) > 130:
                    right = (x.get("x") or 0) + (x.get("w") or 0)
                    x["x"] = 130
                    x["w"] = max(100, right - 130)
            con.execute("INSERT OR REPLACE INTO settings VALUES ('shop_map',?)", (json.dumps(m, ensure_ascii=False),))
    con.execute("INSERT OR REPLACE INTO settings VALUES ('fix_g1_board_1219','done')")
    con.commit()


HARDEN_LIST = os.path.join(ROOT, "seed", "harden-price-list-2026-09.json")


def import_harden_list(con):
    """Nidaa, 20 Dec: add every item of the Harden price list (September 2026) to the category Harden,
    with its own Harden code and English name. The list price is the selling price; cost = price x 0.7.
    Runs once, on the computer only (the phones get the items by Sync). Codes already used are skipped."""
    if DEVICE.get("base") or not os.path.exists(HARDEN_LIST):
        return
    if con.execute("SELECT 1 FROM settings WHERE key='import_harden_1220'").fetchone():
        return
    with open(HARDEN_LIST, encoding="utf-8") as f:
        rows = json.load(f)
    t = now()
    added = 0
    with LOCK, con:
        for r in rows:
            code = (r.get("code") or "").strip()
            if not code or con.execute("SELECT 1 FROM items WHERE code=?", (code,)).fetchone():
                continue
            price = round(float(r["price"]), 2)
            cost = round(price * 0.7, 2)
            cur = con.execute(
                "INSERT INTO items (code,cat,name,en,brand,model,qty,cost,price,currency,notes,updated)"
                " VALUES (?,?,?,?,?,?,0,?,?,?,?,?)",
                (code, "HRD", r["name"], r["name"], "Harden", "", cost, price, "USD", "Harden price list Sep 2026", t))
            con.execute("INSERT INTO cost_history (item_id,cost,currency,date,supplier,note) VALUES (?,?,?,?,?,?)",
                        (cur.lastrowid, cost, "USD", t, "Harden", "Harden price list Sep 2026 (price x 0.7)"))
            added += 1
        con.execute("INSERT OR REPLACE INTO settings VALUES ('import_harden_1220','done')")
    log("added %d Harden items from the price list" % added)


def load_seed(con):
    if not os.path.exists(SEED):
        return
    with open(SEED, encoding="utf-8") as f:
        seed = json.load(f)
    t = now()
    with con:
        for c in seed["categories"]:
            con.execute("INSERT OR REPLACE INTO categories VALUES (?,?,?)", (c["code"], c["en"], c["ar"]))
        ids = {}
        for it in seed["items"]:
            cur = con.execute(
                "INSERT INTO items (code,cat,name,en,brand,model,qty,cost,price,currency,notes,updated)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (it["code"], it["cat"], it["name"], it["en"], it["brand"], it["model"], it["qty"],
                 it["cost"], it["price"], it["currency"], it["notes"], t))
            ids[it["code"]] = cur.lastrowid
            con.execute("INSERT INTO stock_moves (item_id,change,qty_after,reason,date,note) VALUES (?,?,?,?,?,?)",
                        (cur.lastrowid, it["qty"], it["qty"], "start", t, "From the Excel list"))
            if it["cost"] is not None:
                con.execute("INSERT INTO cost_history (item_id,cost,currency,date,note) VALUES (?,?,?,?,?)",
                            (cur.lastrowid, it["cost"], it["currency"], t, "From the Excel list"))
        for h in seed.get("cost_history", []):
            if h["code"] in ids:
                con.execute("INSERT INTO cost_history (item_id,cost,currency,date,note) VALUES (?,?,?,?,?)",
                            (ids[h["code"]], h["cost"], "USD", "", h["note"] or "Older cost"))
    log("loaded %d items from the list" % len(seed["items"]))


# ---------- data helpers ----------

ITEM_FIELDS = ("code", "cat", "name", "en", "brand", "model", "price", "currency", "location", "barcode", "notes")


def pin_hash(pin, salt):
    import hashlib
    return hashlib.sha256((salt + ":" + pin).encode("utf-8")).hexdigest()


def check_pin(con, pin):
    s = settings(con)
    if not s.get("pin_hash"):
        return False
    return pin_hash(str(pin or ""), s.get("pin_salt", "")) == s["pin_hash"]


def local_ips():
    import socket
    first, ips = [], set()
    try:  # the address of the network card that goes to the router (no data is sent)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        first.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            if not ip.startswith("127."):
                ips.add(ip)
    except Exception:
        pass
    return first + sorted(ips - set(first))


SEEN = set()


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def settings(con):
    return {r["key"]: r["value"] for r in con.execute("SELECT * FROM settings")}


def public_settings(con):
    return {k: v for k, v in settings(con).items() if not k.startswith("pin_") and k != "shop_map"}


def num(v, default=None):
    if v is None or v == "":
        return default
    try:
        return float(v)
    except (TypeError, ValueError):
        raise ValueError("Not a number: %r" % v)


def next_code(con, cat):
    cat = cat or "OTH"
    n = 0
    for (c,) in con.execute("SELECT code FROM items WHERE code LIKE ?", (cat + "-%",)):
        try:
            n = max(n, int(c.split("-")[1]))
        except (IndexError, ValueError):
            pass
    return "%s-%03d" % (cat, n + 1)


def move(con, item_id, change, reason, invoice_id=None, note=""):
    con.execute("UPDATE items SET qty = qty + ?, updated=? WHERE id=?", (change, now(), item_id))
    q = con.execute("SELECT qty FROM items WHERE id=?", (item_id,)).fetchone()[0]
    con.execute("INSERT INTO stock_moves (item_id,change,qty_after,reason,invoice_id,date,note) VALUES (?,?,?,?,?,?,?)",
                (item_id, change, q, reason, invoice_id, now(), note))


# ---------- sync: phone <-> computer, merge both ways (no internet, over the USB cable) ----------
# Every change is written in sync_log (which row, when, from which device). Sync swaps the changes
# both ways: new rows from both sides are kept, the same row changed on both sides = newest wins,
# stock is always the sum of all stock moves, a code used twice gets the next free code.
SYNC_TABLES = {  # table -> key column
    "items": "id", "cost_history": "id", "stock_moves": "id", "invoices": "id", "invoice_lines": "id",
    "customers": "id", "payments": "id", "purchases": "id", "purchase_lines": "id",
    "settings": "key", "categories": "code", "ocr_fix": "wrong",
}
ID_RANGE = 100000000  # each device makes its own numbers: computer 1.., phone 100000001.., so they never clash
DEVICE_FILE = os.path.join(DATA, "device.json")
DEVICE = {}


def load_device():
    """Who am I: the computer (numbers from 1) or a phone (its own block of numbers)."""
    import random
    import uuid
    global DEVICE
    if os.path.exists(DEVICE_FILE):
        with open(DEVICE_FILE, encoding="utf-8") as f:
            DEVICE = json.load(f)
        return DEVICE
    phone = os.path.exists(os.path.join(ROOT, "PHONE")) or "ANDROID_ROOT" in os.environ
    DEVICE = {"id": uuid.uuid4().hex[:12], "name": "Phone" if phone else "Computer",
              "base": random.randint(1, 90) * ID_RANGE if phone else 0}
    if phone and not os.path.exists(DB):
        DEVICE["fresh"] = True  # a new phone app: it waits for the computer's data at the first Sync
    save_device()
    return DEVICE


def save_device():
    os.makedirs(DATA, exist_ok=True)
    with open(DEVICE_FILE, "w", encoding="utf-8") as f:
        json.dump(DEVICE, f)


class ShopCon(sqlite3.Connection):
    """Gives every new row a number from this device's own block."""
    import re as _re
    _INS = _re.compile(r"\s*INSERT INTO (\w+) \(([^)]*)\)\s*VALUES \(", _re.S)

    def execute(self, sql, params=()):
        m = self._INS.match(sql)
        if m and SYNC_TABLES.get(m.group(1)) == "id" and "id" not in [c.strip() for c in m.group(2).split(",")]:
            t, base = m.group(1), DEVICE.get("base", 0)
            r = sqlite3.Connection.execute(self, "SELECT max(id) FROM %s WHERE id > ? AND id < ?" % t, (base, base + ID_RANGE)).fetchone()
            nid = (r[0] or base) + 1
            sql = "INSERT INTO %s (id,%s) VALUES (?," % (t, m.group(2)) + sql[m.end():]
            params = (nid,) + tuple(params)
        return sqlite3.Connection.execute(self, sql, params)


SYNC_SCHEMA = """
CREATE TABLE IF NOT EXISTS sync_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT, rid TEXT, origin TEXT, at TEXT, UNIQUE(tbl, rid));
CREATE TABLE IF NOT EXISTS sync_state (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS sync_peers (device TEXT PRIMARY KEY, name TEXT, recv_upto INTEGER DEFAULT 0, addr TEXT, last TEXT);
"""


def sync_setup(con):
    con.executescript(SYNC_SCHEMA)
    for k, v in (("me", DEVICE["id"]), ("applying", "0"), ("from", ""), ("at", ""), ("mute", "0")):
        con.execute("INSERT OR REPLACE INTO sync_state VALUES (?,?)", (k, v))
    if not con.execute("SELECT 1 FROM settings WHERE key='sync_key'").fetchone():
        import secrets
        con.execute("INSERT INTO settings VALUES ('sync_key',?)", (secrets.token_hex(16),))
    origin = "(SELECT CASE WHEN (SELECT v FROM sync_state WHERE k='applying')='1' THEN (SELECT v FROM sync_state WHERE k='from') ELSE (SELECT v FROM sync_state WHERE k='me') END)"
    at = "(SELECT CASE WHEN (SELECT v FROM sync_state WHERE k='applying')='1' THEN (SELECT v FROM sync_state WHERE k='at') ELSE strftime('%Y-%m-%d %H:%M:%f','now') END)"
    on = "(SELECT v FROM sync_state WHERE k='mute')='0'"
    for t, key in SYNC_TABLES.items():
        for ev, ref in (("INSERT", "NEW"), ("UPDATE", "NEW"), ("DELETE", "OLD")):
            con.execute("DROP TRIGGER IF EXISTS sync_%s_%s" % (t, ev.lower()))
            con.execute("CREATE TRIGGER sync_%s_%s AFTER %s ON %s WHEN %s BEGIN "
                        "INSERT OR REPLACE INTO sync_log (tbl,rid,origin,at) VALUES ('%s', CAST(%s.%s AS TEXT), %s, %s); END"
                        % (t, ev.lower(), ev, t, on, t, ref, key, origin, at))
    con.commit()


def _row(con, t, rid):
    key = SYNC_TABLES[t]
    r = con.execute("SELECT * FROM %s WHERE %s=?" % (t, key), (int(rid) if key == "id" else rid,)).fetchone()
    return dict(r) if r else None


def sync_changes(con, after, not_origin):
    out = []
    for r in con.execute("SELECT * FROM sync_log WHERE seq > ? AND origin != ? ORDER BY seq", (after, not_origin)):
        if r["tbl"] == "settings" and r["rid"] in ("pin_session",):
            continue
        out.append({"t": r["tbl"], "id": r["rid"], "at": r["at"], "o": r["origin"], "row": _row(con, r["tbl"], r["rid"])})
    top = con.execute("SELECT max(seq) FROM sync_log").fetchone()[0] or 0
    return out, top


def sync_apply(con, changes):
    """Put the other device's changes in. Newest change of a row wins; stock and codes are fixed after."""
    stats = {"new": 0, "changed": 0, "kept_mine": 0}
    touched_items = set()
    cols_of = {t: [c[1] for c in con.execute("PRAGMA table_info(%s)" % t)] for t in SYNC_TABLES}
    # items first, others after, so lines always find their item
    order = {"categories": 0, "items": 1, "customers": 2}
    changes = sorted(changes, key=lambda c: (order.get(c["t"], 3), c["at"]))
    renames = []
    st = lambda k, v: con.execute("UPDATE sync_state SET v=? WHERE k=?", (v, k))
    for c in changes:
        t = c["t"]
        if t not in SYNC_TABLES:
            continue
        key = SYNC_TABLES[t]
        mine = con.execute("SELECT at FROM sync_log WHERE tbl=? AND rid=?", (t, str(c["id"]))).fetchone()
        if mine and mine["at"] > c["at"]:
            stats["kept_mine"] += 1
            continue
        st("applying", "1"); st("from", c["o"]); st("at", c["at"])
        kv = int(c["id"]) if key == "id" else c["id"]
        exists = con.execute("SELECT 1 FROM %s WHERE %s=?" % (t, key), (kv,)).fetchone()
        if c["row"] is None:
            con.execute("DELETE FROM %s WHERE %s=?" % (t, key), (kv,))
        else:
            row = {k: v for k, v in c["row"].items() if k in cols_of[t]}
            if t == "items":
                want = row["code"]
                row["code"] = "~sync~%s" % row["id"]  # the real code is set after, so two items never fight
                renames.append((row["id"], want))
                touched_items.add(row["id"])
            if t == "stock_moves":
                touched_items.add(row.get("item_id"))
            if exists:
                con.execute("UPDATE %s SET %s WHERE %s=?" % (t, ",".join(k + "=?" for k in row), key), list(row.values()) + [kv])
            else:
                con.execute("INSERT INTO %s (%s) VALUES (%s)" % (t, ",".join(row), ",".join("?" * len(row))), list(row.values()))
        stats["changed" if exists else "new"] += 1
    st("applying", "1")
    for iid, want in sorted(renames):
        cur = con.execute("SELECT at FROM sync_log WHERE tbl='items' AND rid=?", (str(iid),)).fetchone()
        st("at", cur["at"] if cur else datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S.%f")[:23])
        clash = con.execute("SELECT id FROM items WHERE code=? AND id!=?", (want, iid)).fetchone()
        if clash:
            st("applying", "0")  # a local change, so the other device gets the new code too
            cat = con.execute("SELECT cat FROM items WHERE id=?", (iid,)).fetchone()[0]
            want = next_code(con, cat)
            stats.setdefault("renamed", []).append(want)
        con.execute("UPDATE items SET code=? WHERE id=?", (want, iid))
        st("applying", "1")
    st("applying", "0")
    # stock = the sum of every stock move from both devices
    st("mute", "1")
    for iid in touched_items:
        if iid is not None:
            con.execute("UPDATE items SET qty=(SELECT coalesce(sum(change),0) FROM stock_moves WHERE item_id=?) WHERE id=?", (iid, iid))
    st("mute", "0")
    merge_same_customers(con)
    return stats


def merge_same_customers(con):
    """The same customer opened on both devices becomes one (lowest number kept)."""
    seen = {}
    for r in con.execute("SELECT id, name FROM customers ORDER BY id").fetchall():
        k = norm_ar(r["name"]).strip()
        if k in seen:
            keep = seen[k]
            con.execute("UPDATE invoices SET customer_id=? WHERE customer_id=?", (keep, r["id"]))
            con.execute("UPDATE payments SET customer_id=? WHERE customer_id=?", (keep, r["id"]))
            con.execute("DELETE FROM customers WHERE id=?", (r["id"],))
        else:
            seen[k] = r["id"]


def sync_check_key(con, key):
    import hmac
    mine = con.execute("SELECT value FROM settings WHERE key='sync_key'").fetchone()
    if not mine or not hmac.compare_digest(str(mine[0]), str(key or "")):
        raise PermissionError("This device belongs to another shop")


def sync_hello(con, b):
    if DEVICE.get("fresh"):  # new phone app with no shop data yet: the computer will send a full copy
        return {"device": DEVICE["id"], "name": DEVICE["name"], "recv_upto": 0, "version": VERSION, "fresh": True}
    sync_check_key(con, b.get("key"))
    p = con.execute("SELECT recv_upto FROM sync_peers WHERE device=?", (b.get("device"),)).fetchone()
    return {"device": DEVICE["id"], "name": DEVICE["name"], "recv_upto": p[0] if p else 0, "version": VERSION}


def sync_push(con, b):
    """The other device sends its changes; we take them and answer with ours."""
    sync_check_key(con, b.get("key"))
    dev = b.get("device")
    with LOCK, con:
        stats = sync_apply(con, b.get("changes") or [])
        con.execute("INSERT INTO sync_peers (device,name,recv_upto,last) VALUES (?,?,?,?) ON CONFLICT(device) DO UPDATE SET name=excluded.name, recv_upto=excluded.recv_upto, last=excluded.last",
                    (dev, b.get("name", ""), int(b.get("top") or 0), now()))
        mine, top = sync_changes(con, int(b.get("recv_upto") or 0), dev)
    backup("sync")
    return {"changes": mine, "top": top, "stats": stats, "device": DEVICE["id"], "name": DEVICE["name"]}


def db_snapshot():
    """A copy of the shop data for another device (its list of synced devices emptied)."""
    import tempfile
    tmp = os.path.join(tempfile.gettempdir(), "shop-copy-%d.db" % os.getpid())
    if os.path.exists(tmp):
        os.remove(tmp)
    src, dst = sqlite3.connect(DB), sqlite3.connect(tmp)
    src.backup(dst)
    dst.execute("DELETE FROM sync_peers")
    dst.commit()
    src.close()
    dst.close()
    with open(tmp, "rb") as f:
        data = f.read()
    os.remove(tmp)
    return data


def sync_clone_in(b):
    """On a new phone app only: take the computer's full shop data, once."""
    import base64
    if not DEVICE.get("fresh"):
        raise PermissionError("This phone already has shop data")
    raw = base64.b64decode(b.get("db") or "")
    tmp = os.path.join(DATA, "copy-from-computer.db")
    with open(tmp, "wb") as f:
        f.write(raw)
    src = sqlite3.connect(tmp)
    try:
        if src.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or src.execute("SELECT count(*) FROM items").fetchone()[0] == 0:
            raise ValueError("The copy from the computer is damaged. Press Sync again.")
        with LOCK:
            dst = sqlite3.connect(DB, timeout=30)
            src.backup(dst)
            dst.close()
    finally:
        src.close()
        os.remove(tmp)
    DEVICE.pop("fresh", None)
    save_device()
    con = connect()
    sync_setup(con)
    n = con.execute("SELECT count(*) FROM items").fetchone()[0]
    con.close()
    backup("first-copy")
    log("phone got the computer's data: %d items" % n)
    return {"ok": True, "items": n}


IPHONE_CODE = {}  # a short code shown on the computer, so a NEW iPhone can take the shop data once


def iphone_code():
    import secrets
    IPHONE_CODE.clear()
    IPHONE_CODE.update(code="%06d" % secrets.randbelow(1000000), until=time.time() + 15 * 60, tries=0)
    return {"code": IPHONE_CODE["code"], "minutes": 15, "ips": local_ips()}


def iphone_pair(b):
    """A new iPhone sends the code from the computer's screen and gets a full copy of the shop data."""
    import base64
    import hmac
    if not IPHONE_CODE or time.time() > IPHONE_CODE["until"] or IPHONE_CODE["tries"] >= 5:
        IPHONE_CODE.clear()
        raise PermissionError("The code is old. On the computer press 'Add an iPhone' again. · الرمز قديم")
    if not hmac.compare_digest(IPHONE_CODE["code"], str(b.get("code") or "").strip()):
        IPHONE_CODE["tries"] += 1
        raise PermissionError("Wrong code. Look at the computer screen. · الرمز غلط")
    IPHONE_CODE.clear()
    log("a new iPhone took the shop data")
    return {"db": base64.b64encode(db_snapshot()).decode("ascii")}


def make_phone_copy():
    """shop-phone.zip in "phone system": the program + a copy of the shop data, for the phone's first setup."""
    import tempfile
    import zipfile
    out = os.path.join(ROOT, "phone system")
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(os.path.join(HERE, "phone")):
        shutil.copy(os.path.join(HERE, "phone", f), os.path.join(out, f))
    tmp = os.path.join(tempfile.gettempdir(), "shop-phone-copy.db")
    if os.path.exists(tmp):
        os.remove(tmp)
    src, dst = sqlite3.connect(DB), sqlite3.connect(tmp)
    src.backup(dst)
    dst.execute("DELETE FROM sync_peers")
    dst.commit()
    src.close()
    dst.close()
    zpath = os.path.join(out, "shop-phone.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for folder in ("app", "seed", os.path.join("ocr", "tessdata")):
            base = os.path.join(ROOT, folder)
            for dirpath, dirs, files in os.walk(base):
                dirs[:] = [d for d in dirs if d != "__pycache__"]
                for f in files:
                    full = os.path.join(dirpath, f)
                    z.write(full, os.path.relpath(full, ROOT).replace(os.sep, "/"))
        z.write(tmp, "data/shop.db")
        z.writestr("PHONE", "this copy is for the phone")
    os.remove(tmp)
    return {"ok": True, "folder": out, "size_mb": round(os.path.getsize(zpath) / 1048576, 1)}


def _post(url, data, timeout=30):
    import urllib.request
    req = urllib.request.Request(url, data=json.dumps(data, ensure_ascii=False).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def sync_candidates(con):
    """Where can the other device be? Last address first, then the cable / hotspot networks."""
    import socket
    out = [r[0] for r in con.execute("SELECT addr FROM sync_peers WHERE addr != '' ORDER BY last DESC")]
    mine = set(local_ips())
    for probe in ("192.168.42.1", "192.168.43.1", "172.20.10.1", "192.168.49.1", "10.0.0.1", "192.168.1.1", "192.168.0.1"):
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect((probe, 9))
            mine.add(s.getsockname()[0])
            s.close()
        except OSError:
            pass
    nets = sorted({ip.rsplit(".", 1)[0] for ip in mine if ip and not ip.startswith("127.")})
    for net in nets:
        out += ["%s.%d" % (net, i) for i in range(1, 255) if "%s.%d" % (net, i) not in mine]
    seen, res = set(), []
    for a in out:
        if a not in seen:
            seen.add(a)
            res.append(a)
    return res


OTHER_SHOP = []  # addresses that answered "this device belongs to another shop"


def find_peer(con, key):
    import urllib.error
    from concurrent.futures import ThreadPoolExecutor
    del OTHER_SHOP[:]
    cands = sync_candidates(con)
    first = cands[:1]
    for a in first:  # last known address: try it alone first
        try:
            h = _post("http://%s:%d/api/sync/hello" % (a, PORT), {"key": key, "device": DEVICE["id"]}, timeout=3)
            return a, h
        except urllib.error.HTTPError as e:
            if e.code == 403:
                OTHER_SHOP.append(a)
        except Exception:
            pass

    def ask(a):
        try:
            return a, _post("http://%s:%d/api/sync/hello" % (a, PORT), {"key": key, "device": DEVICE["id"]}, timeout=1.5)
        except urllib.error.HTTPError as e:
            if e.code == 403:
                OTHER_SHOP.append(a)
            return None
        except Exception:
            return None
    with ThreadPoolExecutor(64) as ex:
        for r in ex.map(ask, cands[1:]):
            if r and r[1].get("device") != DEVICE["id"]:
                return r
    return None, None


def sync_now(con):
    """The Sync button: find the other device on the cable, swap changes both ways."""
    key = con.execute("SELECT value FROM settings WHERE key='sync_key'").fetchone()[0]
    addr, hello = find_peer(con, key)
    if not addr and OTHER_SHOP:
        raise ValueError("The phone was found, but it still has the old data from before the clean start. "
                         "On the phone: Settings → Apps → المحل Shop → Storage → Clear data (or uninstall and install the app again). "
                         "Then open the app and press Sync here again. · التلفون فيه الداتا القديمة: امسح داتا التطبيق ورجاع زامن")
    if not addr:
        raise ValueError("The other device was not found. Check: cable connected, USB tethering ON on the phone, "
                         "and the shop program open on both. · ما لقينا الجهاز التاني")
    if hello.get("fresh"):  # a new phone app: give it all the shop data first
        import base64
        _post("http://%s:%d/api/sync/clone" % (addr, PORT), {"db": base64.b64encode(db_snapshot()).decode("ascii")}, timeout=300)
        hello = _post("http://%s:%d/api/sync/hello" % (addr, PORT), {"key": key, "device": DEVICE["id"]}, timeout=10)
    dev = hello["device"]
    with LOCK:
        mine, top = sync_changes(con, int(hello.get("recv_upto") or 0), dev)
        p = con.execute("SELECT recv_upto FROM sync_peers WHERE device=?", (dev,)).fetchone()
    res = _post("http://%s:%d/api/sync/push" % (addr, PORT),
                {"key": key, "device": DEVICE["id"], "name": DEVICE["name"], "changes": mine, "top": top,
                 "recv_upto": p[0] if p else 0}, timeout=300)
    with LOCK, con:
        stats = sync_apply(con, res.get("changes") or [])
        con.execute("INSERT INTO sync_peers (device,name,recv_upto,addr,last) VALUES (?,?,?,?,?) ON CONFLICT(device) DO UPDATE SET name=excluded.name, recv_upto=excluded.recv_upto, addr=excluded.addr, last=excluded.last",
                    (dev, res.get("name", ""), int(res.get("top") or 0), addr, now()))
    backup("sync")
    return {"ok": True, "other": res.get("name", ""), "sent": len(mine), "got": len(res.get("changes") or []),
            "here": stats, "there": res.get("stats", {}), "version_other": hello.get("version")}


# ---------- API ----------

def api(method, path, body, headers=None):
    headers = headers or {}
    con = connect()
    try:
        parts = [p for p in path.split("/") if p][1:]  # drop "api"
        if method == "GET" and parts == ["boot"]:
            return {
                "settings": public_settings(con),
                "categories": rows(con.execute("SELECT * FROM categories ORDER BY rowid")),
                "items": rows(con.execute(
                    "SELECT id,code,cat,name,en,brand,model,qty,price,currency,location,barcode,"
                    " NOT EXISTS (SELECT 1 FROM stock_moves m WHERE m.item_id=items.id) AS never FROM items WHERE active=1")),
                "ips": local_ips(),
                "version": VERSION,
                "fresh": bool(DEVICE.get("fresh")),
            }
        if method == "GET" and len(parts) == 2 and parts[0] == "item":
            iid = int(parts[1])
            it = con.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
            if not it:
                return 404, {"error": "Item not found"}
            it = dict(it)
            base = it["code"].rsplit("-", 1)[0] if it["code"].count("-") >= 2 else it["code"]
            it["brands"] = rows(con.execute(
                "SELECT id,code,brand,qty,price,currency FROM items WHERE active=1 AND (code=? OR code LIKE ?) ORDER BY code",
                (base, base + "-%")))
            it["costs"] = rows(con.execute("SELECT * FROM cost_history WHERE item_id=? ORDER BY id DESC", (iid,)))
            it["moves"] = rows(con.execute("SELECT * FROM stock_moves WHERE item_id=? ORDER BY id DESC LIMIT 30", (iid,)))
            return it
        if method == "POST" and parts == ["item"]:
            return save_item(con, body)
        if method == "POST" and len(parts) == 3 and parts[0] == "item" and parts[2] == "count":
            iid = int(parts[1])
            new_qty = num(body.get("qty"))
            if new_qty is None:
                raise ValueError("Write the quantity you counted")
            with LOCK, con:
                old = con.execute("SELECT qty FROM items WHERE id=?", (iid,)).fetchone()[0]
                move(con, iid, new_qty - old, "count", note=body.get("note", ""))
                if body.get("location") is not None:
                    con.execute("UPDATE items SET location=? WHERE id=?", (body["location"], iid))
            return {"ok": True}
        if method == "POST" and len(parts) == 3 and parts[0] == "item" and parts[2] in ("delete", "restore"):
            # never really erased: the item is hidden, old invoices and costs keep it, and it can come back
            with LOCK, con:
                con.execute("UPDATE items SET active=?, updated=? WHERE id=?", (0 if parts[2] == "delete" else 1, now(), int(parts[1])))
            backup("item%s-%s" % (parts[1], parts[2]))
            return {"ok": True}
        if method == "GET" and parts == ["deleted"]:
            return rows(con.execute("SELECT id,code,name,brand,qty,updated FROM items WHERE active=0 ORDER BY updated DESC"))
        if method == "POST" and len(parts) == 3 and parts[0] == "item" and parts[2] == "place":
            loc = str(body.get("location") or "").strip()[:40]
            with LOCK, con:
                con.execute("UPDATE items SET location=?, updated=? WHERE id=?", (loc, now(), int(parts[1])))
            return {"ok": True, "location": loc}
        if method == "POST" and parts == ["invoice"]:
            return save_invoice(con, body)
        if method == "GET" and parts == ["invoices"]:
            return rows(con.execute(
                "SELECT i.*, (SELECT count(*) FROM invoice_lines l WHERE l.invoice_id=i.id) AS lines"
                " FROM invoices i WHERE coalesce(pay,'cash')='cash' OR paid_date IS NOT NULL"
                " ORDER BY coalesce(paid_date, date) DESC LIMIT 100"))
        if method == "POST" and len(parts) == 3 and parts[0] == "invoice" and parts[2] == "edit":
            return edit_invoice(con, int(parts[1]), body)
        if method == "GET" and len(parts) == 2 and parts[0] == "invoice":
            inv = con.execute("SELECT * FROM invoices WHERE id=?", (int(parts[1]),)).fetchone()
            if not inv:
                return 404, {"error": "Invoice not found"}
            inv = dict(inv)
            inv["lines"] = rows(con.execute("SELECT l.*, COALESCE(i.notes,'') AS notes FROM invoice_lines l"
                                            " LEFT JOIN items i ON i.id=l.item_id WHERE l.invoice_id=?", (inv["id"],)))
            return inv
        if method == "GET" and parts == ["stock"]:
            return rows(con.execute(
                "SELECT id,code,cat,name,brand,qty,cost,price,currency,location FROM items WHERE active=1 ORDER BY code"))
        if method == "POST" and parts == ["settings"]:
            with LOCK, con:
                for k in ("shop_name", "shop_name_ar", "lbp_rate", "low_stock"):
                    if k in body:
                        if k == "lbp_rate" and (num(body[k]) or 0) <= 0:
                            raise ValueError("The dollar rate must be a number above 0")
                        con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (k, str(body[k])))
            return public_settings(con)
        if method == "POST" and parts == ["sync", "clone"]:
            return sync_clone_in(body)
        if method == "POST" and parts == ["sync", "hello"]:
            return sync_hello(con, body)
        if method == "POST" and parts == ["sync", "push"]:
            return sync_push(con, body)
        if method == "POST" and parts == ["sync", "now"]:
            return sync_now(con)
        if method == "GET" and parts == ["sync", "status"]:
            return {"device": DEVICE, "peers": rows(con.execute("SELECT device,name,addr,last FROM sync_peers ORDER BY last DESC")),
                    "waiting": con.execute("SELECT count(*) FROM sync_log WHERE origin=?", (DEVICE["id"],)).fetchone()[0]}
        if method == "POST" and parts == ["sync", "iphone-code"]:
            return iphone_code()
        if method == "POST" and parts == ["sync", "pair"]:
            return iphone_pair(body)
        if method == "POST" and parts == ["sync", "phone-copy"]:
            return make_phone_copy()
        if method == "GET" and parts == ["map"]:
            r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
            return {"map": json.loads(r[0]) if r else None}
        if method == "POST" and parts == ["map"]:
            maps = body.get("maps")
            if maps is None and isinstance(body.get("shapes"), list):
                maps = [{"id": "g1", "name": "Garage 1", "shapes": body["shapes"]}]
            if not isinstance(maps, list) or not maps or len(maps) > 20 or \
                    any(not isinstance(g, dict) or not isinstance(g.get("shapes"), list) or len(g["shapes"]) > 300 for g in maps):
                raise ValueError("The map could not be saved")
            with LOCK, con:
                con.execute("INSERT OR REPLACE INTO settings VALUES ('shop_map',?)", (json.dumps({"maps": maps}, ensure_ascii=False),))
            backup("map")
            return {"ok": True}
        if method == "POST" and parts == ["phone-export"]:
            return phone_export(con)
        if method == "GET" and parts == ["customers"]:
            return customers_list(con)
        if method == "POST" and parts == ["customer"]:
            return save_customer(con, body)
        if method == "GET" and len(parts) == 2 and parts[0] == "customer":
            return customer_file(con, int(parts[1]))
        if method == "POST" and parts == ["payment"]:
            cid = int(body.get("customer_id") or 0)
            amt = num(body.get("amount"))
            cur_ = body.get("currency") or "USD"
            if not con.execute("SELECT 1 FROM customers WHERE id=?", (cid,)).fetchone():
                raise ValueError("Customer not found")
            if not amt or amt <= 0:
                raise ValueError("Write the amount paid")
            if cur_ not in ("USD", "LBP"):
                raise ValueError("Currency must be USD or LBP")
            with LOCK, con:
                con.execute("INSERT INTO payments (customer_id,amount,currency,date,note) VALUES (?,?,?,?,?)",
                            (cid, amt, cur_, now(), body.get("note", "")))
            backup("payment")
            return {"ok": True}
        if method == "POST" and len(parts) == 3 and parts[0] == "invoice" and parts[2] == "paid":
            iid = int(parts[1])
            inv = con.execute("SELECT * FROM invoices WHERE id=?", (iid,)).fetchone()
            if not inv or inv["pay"] != "credit" or inv["kind"] != "sale":
                raise ValueError("This is not a داين invoice")
            if inv["paid_date"]:
                raise ValueError("This invoice is already paid")
            t = now()
            with LOCK, con:
                con.execute("UPDATE invoices SET paid_date=? WHERE id=?", (t, iid))
                for amt, cur_ in ((inv["total_usd"], "USD"), (inv["total_lbp"], "LBP")):
                    if amt:
                        con.execute("INSERT INTO payments (customer_id,amount,currency,date,note) VALUES (?,?,?,?,?)",
                                    (inv["customer_id"], amt, cur_, t, "Invoice #%d paid" % iid))
            backup("paid%d" % iid)
            return {"ok": True}
        if method == "GET" and parts == ["photos"]:
            return list_photos()
        if method == "POST" and parts == ["photo-remove"]:
            return remove_photo(con, body)
        if method == "POST" and parts == ["ocr"]:
            return ocr(con, body)
        if method == "POST" and parts == ["purchase"]:
            return save_purchase(con, body)
        if method == "GET" and parts == ["purchases"]:
            return rows(con.execute("SELECT p.*, (SELECT count(*) FROM purchase_lines l WHERE l.purchase_id=p.id) AS lines"
                                    " FROM purchases p ORDER BY id DESC LIMIT 100"))
        if method == "POST" and len(parts) == 3 and parts[0] == "purchase" and parts[2] == "edit":
            return edit_purchase(con, int(parts[1]), body)
        if method == "GET" and len(parts) == 2 and parts[0] == "purchase":
            pu = con.execute("SELECT * FROM purchases WHERE id=?", (int(parts[1]),)).fetchone()
            if not pu:
                return 404, {"error": "Not found"}
            pu = dict(pu)
            pu["lines"] = rows(con.execute("SELECT * FROM purchase_lines WHERE purchase_id=?", (pu["id"],)))
            return pu
        if method == "GET" and parts == ["pin"]:
            return {"set": bool(settings(con).get("pin_hash"))}
        if method == "POST" and parts == ["pin", "set"]:
            pin = str(body.get("pin") or "")
            if not (len(pin) == 4 and pin.isdigit()):
                raise ValueError("The PIN must be exactly 4 numbers")
            if settings(con).get("pin_hash") and not check_pin(con, body.get("old_pin")):
                raise ValueError("The old PIN is wrong")
            import secrets
            salt = secrets.token_hex(8)
            with LOCK, con:
                con.execute("INSERT OR REPLACE INTO settings VALUES ('pin_salt',?)", (salt,))
                con.execute("INSERT OR REPLACE INTO settings VALUES ('pin_hash',?)", (pin_hash(pin, salt),))
            return {"ok": True}
        if method == "POST" and parts == ["pin", "open"]:
            if not check_pin(con, body.get("pin")):
                time.sleep(1)
                raise ValueError("Wrong PIN · الرقم غلط")
            import secrets
            tok = secrets.token_hex(16)
            TOKENS.add(tok)
            return {"token": tok}
        if method == "GET" and parts == ["profile"]:
            if headers.get("X-Pin") not in TOKENS:
                return 403, {"error": "Enter your PIN to open Profile"}
            return profile(con)
        if method == "POST" and parts == ["backup"]:
            name = backup("manual")
            return {"ok": bool(name), "file": name}
        return 404, {"error": "Unknown request"}
    finally:
        con.close()


def save_item(con, b):
    iid = b.get("id")
    price = num(b.get("price"))
    currency = b.get("currency") or "USD"
    if currency not in ("USD", "LBP"):
        raise ValueError("Currency must be USD or LBP")
    if not (b.get("name") or "").strip():
        raise ValueError("The item needs a name")
    with LOCK, con:
        if iid:
            old = con.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
            if not old:
                raise ValueError("Item not found")
            fields = {k: b[k] for k in ITEM_FIELDS if k in b and k != "code"}
            fields["price"] = price
            fields["currency"] = currency
            fields["updated"] = now()
            con.execute("UPDATE items SET " + ",".join(k + "=?" for k in fields) + " WHERE id=?",
                        list(fields.values()) + [iid])
        else:
            code = (b.get("code") or "").strip() or next_code(con, b.get("cat"))
            old = con.execute("SELECT name FROM items WHERE code=?", (code,)).fetchone()
            if old:
                raise ValueError("هالكود %s موجود من قبل، الصنف: %s" % (code, old[0]))
            cur = con.execute(
                "INSERT INTO items (code,cat,name,en,brand,model,qty,price,currency,location,barcode,notes,updated)"
                " VALUES (?,?,?,?,?,?,0,?,?,?,?,?,?)",
                (code, b.get("cat") or "OTH", b["name"].strip(), b.get("en", ""), b.get("brand", ""), b.get("model", ""),
                 price, currency, b.get("location", ""), b.get("barcode", ""), b.get("notes", ""), now()))
            iid = cur.lastrowid
            q = num(b.get("qty"), 0)
            if q:
                move(con, iid, q, "start", note="New item")
        new_cost = num(b.get("new_cost"))
        if new_cost is not None:
            # costs are never overwritten: each one is added to the history, newest is used for profit
            con.execute("UPDATE items SET cost=? WHERE id=?", (new_cost, iid))
            con.execute("INSERT INTO cost_history (item_id,cost,currency,date,supplier,note) VALUES (?,?,?,?,?,?)",
                        (iid, new_cost, b.get("cost_currency") or currency, now(), b.get("supplier", ""),
                         b.get("cost_note", "")))
    return {"ok": True, "id": iid}


def balances(con):
    """What each customer owes, per currency: credit sales minus credit refunds minus payments."""
    bal = {}
    for r in con.execute("SELECT customer_id, kind, sum(total_usd) u, sum(total_lbp) l, max(date) d FROM invoices"
                         " WHERE pay='credit' AND customer_id IS NOT NULL GROUP BY customer_id, kind"):
        s = 1 if r["kind"] == "sale" else -1
        b = bal.setdefault(r["customer_id"], {"usd": 0.0, "lbp": 0.0, "last": ""})
        b["usd"] += s * (r["u"] or 0)
        b["lbp"] += s * (r["l"] or 0)
        b["last"] = max(b["last"], r["d"] or "")
    for r in con.execute("SELECT customer_id, currency, sum(amount) a, max(date) d FROM payments GROUP BY customer_id, currency"):
        b = bal.setdefault(r["customer_id"], {"usd": 0.0, "lbp": 0.0, "last": ""})
        b["usd" if r["currency"] == "USD" else "lbp"] -= r["a"] or 0
        b["last"] = max(b["last"], r["d"] or "")
    for b in bal.values():
        b["usd"] = round(b["usd"], 2)
        b["lbp"] = round(b["lbp"])
    return bal


def customers_list(con):
    bal = balances(con)
    out = []
    for c in rows(con.execute("SELECT * FROM customers ORDER BY name")):
        b = bal.get(c["id"], {"usd": 0, "lbp": 0, "last": ""})
        c.update(b)
        out.append(c)
    return out


def save_customer(con, b):
    name = (b.get("name") or "").strip()
    if not name:
        raise ValueError("Write the customer's name")
    with LOCK, con:
        if b.get("id"):
            con.execute("UPDATE customers SET name=?, phone=?, note=? WHERE id=?",
                        (name, b.get("phone", ""), b.get("note", ""), int(b["id"])))
            cid = int(b["id"])
        else:
            cid = con.execute("INSERT INTO customers (name,phone,note,created) VALUES (?,?,?,?)",
                              (name, b.get("phone", ""), b.get("note", ""), now())).lastrowid
    return {"ok": True, "id": cid}


def customer_file(con, cid):
    c = con.execute("SELECT * FROM customers WHERE id=?", (cid,)).fetchone()
    if not c:
        return 404, {"error": "Customer not found"}
    c = dict(c)
    c.update(balances(con).get(cid, {"usd": 0, "lbp": 0, "last": ""}))
    ev = []
    for inv in rows(con.execute("SELECT * FROM invoices WHERE customer_id=? AND pay='credit'", (cid,))):
        inv["type"] = inv["kind"]
        inv["lines"] = rows(con.execute(
            "SELECT l.name,l.qty,l.price,l.currency,l.item_id,COALESCE(i.notes,'') AS notes FROM invoice_lines l"
            " LEFT JOIN items i ON i.id=l.item_id WHERE l.invoice_id=?", (inv["id"],)))
        ev.append(inv)
    for p in rows(con.execute("SELECT * FROM payments WHERE customer_id=?", (cid,))):
        p["type"] = "payment"
        ev.append(p)
    ev.sort(key=lambda e: (e["date"], e["type"] == "payment"))
    u = lb = 0.0
    for e in ev:
        if e["type"] == "payment":
            if e["currency"] == "USD":
                u -= e["amount"]
            else:
                lb -= e["amount"]
        else:
            s = 1 if e["type"] == "sale" else -1
            u += s * (e["total_usd"] or 0)
            lb += s * (e["total_lbp"] or 0)
        e["bal_usd"] = round(u, 2)
        e["bal_lbp"] = round(lb)
    c["events"] = ev
    return c


def profile(con):
    """Money numbers for the Profile page. Lira lines are turned into dollars with the rate of that invoice."""
    today = datetime.now().strftime("%Y-%m-%d")
    month = today[:7]
    q = ("SELECT i.date, i.kind, i.rate, l.item_id, l.name, l.qty, l.price, l.currency, l.cost"
         " FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.date >= ?")
    since = "0000"
    year = today[:4]
    days, items, yitems = {}, {}, {}
    no_cost = 0
    for r in con.execute(q, (since,)):
        s = 1 if r["kind"] == "sale" else -1
        rate = r["rate"] or 89500
        k = 1.0 / rate if r["currency"] == "LBP" else 1.0
        sale = s * r["qty"] * r["price"] * k
        cost = s * r["qty"] * (r["cost"] or 0) * k
        d = r["date"][:10]
        dd = days.setdefault(d, {"sales": 0.0, "cost": 0.0, "profit": 0.0, "unknown": 0})
        dd["sales"] += sale
        if r["cost"] is None:
            dd["unknown"] += 1
            if d[:7] == month:
                no_cost += 1
        else:
            dd["cost"] += cost
            dd["profit"] += sale - cost
        if d[:4] == year:
            yi = yitems.setdefault(r["item_id"], {"id": r["item_id"], "name": r["name"], "qty": 0.0, "sales": 0.0, "profit": 0.0, "known": True})
            yi["qty"] += s * r["qty"]
            yi["sales"] += sale
            if r["cost"] is None:
                yi["known"] = False
            else:
                yi["profit"] += sale - cost
        if d[:7] == month:
            it = items.setdefault(r["item_id"], {"id": r["item_id"], "name": r["name"], "qty": 0.0, "sales": 0.0, "profit": 0.0, "known": True})
            it["qty"] += s * r["qty"]
            it["sales"] += sale
            if r["cost"] is None:
                it["known"] = False
            else:
                it["profit"] += sale - cost
    cur_rate = num(settings(con).get("lbp_rate"), 89500)
    # money paid to suppliers (supplier invoices), in dollars; lira at today's rate
    for r in con.execute("SELECT date, total_usd, total_lbp FROM purchases"):
        d = (r["date"] or "")[:10]
        if not d:
            continue
        dd = days.setdefault(d, {"sales": 0.0, "cost": 0.0, "profit": 0.0, "unknown": 0})
        dd["bought"] = dd.get("bought", 0.0) + (r["total_usd"] or 0) + (r["total_lbp"] or 0) / (cur_rate or 89500)
    def total(pred):
        t = {"sales": 0.0, "cost": 0.0, "profit": 0.0, "bought": 0.0}
        for d, v in days.items():
            if pred(d):
                for x in t:
                    t[x] += v.get(x, 0.0)
        t["after_buying"] = t["sales"] - t["bought"]
        return {k: round(v, 2) for k, v in t.items()}
    stock = {r["id"]: dict(r) for r in con.execute("SELECT id, code, name, qty, cost, price, currency FROM items WHERE active=1")}
    il = [v for v in items.values() if v["qty"] > 0]
    for v in il:
        v["stock"] = stock.get(v["id"], {}).get("qty")
    top_qty = sorted(il, key=lambda v: -v["qty"])[:10]
    top_profit = sorted([v for v in il if v["known"]], key=lambda v: -v["profit"])[:10]
    tips = []
    for v in top_qty[:10]:
        st = v.get("stock")
        if st is not None and st <= max(2, v["qty"] * 0.5):
            tips.append({"kind": "reorder", "id": v["id"], "name": v["name"], "text": "Sells well (%s this month) but only %s left. Buy more." % (fmt(v["qty"]), fmt(st))})
    for v in top_profit[:5]:
        tips.append({"kind": "push", "id": v["id"], "name": v["name"], "text": "Gives you the most profit ($%.2f this month). Keep it in stock and show it to customers." % v["profit"]})
    nocost_sold = [v for v in items.values() if not v["known"]][:10]
    for v in nocost_sold:
        tips.append({"kind": "cost", "id": v["id"], "name": v["name"], "text": "Sold, but its cost is not known, so profit can't be counted. Add the cost with Edit."})
    neg = con.execute("SELECT count(*) FROM items WHERE active=1 AND qty < 0").fetchone()[0]
    if neg:
        tips.append({"kind": "count", "id": None, "name": "", "text": "%d items show less than 0 in stock. Count them (Stock, Only 0 or less)." % neg})
    stock_val = sum((s["qty"] or 0) * (s["cost"] or 0) / (cur_rate if s["currency"] == "LBP" else 1)
                    for s in stock.values() if (s["qty"] or 0) > 0)
    series = []
    for i in range(29, -1, -1):
        d = datetime.fromtimestamp(datetime.now().timestamp() - i * 86400).strftime("%Y-%m-%d")
        v = days.get(d, {"sales": 0, "profit": 0})
        series.append({"date": d, "sales": round(v["sales"], 2), "profit": round(v["profit"], 2)})
    months = {}
    for d, v in days.items():
        m = months.setdefault(d[:7], {"month": d[:7], "sales": 0.0, "cost": 0.0, "profit": 0.0, "bought": 0.0})
        for x in ("sales", "cost", "profit", "bought"):
            m[x] += v.get(x, 0.0)
    for m in months.values():
        m["after_buying"] = m["sales"] - m["bought"]
    mlist = sorted(({k: (round(v, 2) if k != "month" else v) for k, v in m.items()} for m in months.values()), key=lambda m: m["month"], reverse=True)
    best_month = max(mlist, key=lambda m: m["profit"]) if mlist else None
    yl = [v for v in yitems.values() if v["qty"] > 0 and v["known"]]
    for v in yl:
        v["stock"] = stock.get(v["id"], {}).get("qty")
    top_profit_year = sorted(yl, key=lambda v: -v["profit"])[:10]
    return {
        "today": total(lambda d: d == today), "month": total(lambda d: d[:7] == month),
        "year": total(lambda d: d[:4] == year), "all": total(lambda d: True),
        "months": mlist[:24], "best_month": best_month, "top_profit_year": top_profit_year,
        "days": series, "top_qty": top_qty, "top_profit": top_profit, "tips": tips,
        "no_cost_lines": no_cost, "stock_value": round(stock_val, 2),
        "recent_sales": rows(con.execute("SELECT id, kind, date, customer, total_usd, total_lbp, coalesce(pay,'cash') AS pay, paid_date"
                                         " FROM invoices ORDER BY date DESC LIMIT 40")),
        "recent_buys": rows(con.execute("SELECT p.id, p.date, p.supplier, p.ref, p.total_usd, p.total_lbp,"
                                        " (SELECT count(*) FROM purchase_lines l WHERE l.purchase_id=p.id) AS lines"
                                        " FROM purchases p ORDER BY p.date DESC LIMIT 40")),
    }


# ---------- supplier invoices: photo -> text -> draft ----------

AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩٫٬", "0123456789.,")


def list_photos():
    out = []
    if os.path.isdir(PHOTOS):
        for f in os.listdir(PHOTOS):
            if f.lower().endswith(IMG_EXT):
                st = os.stat(os.path.join(PHOTOS, f))
                out.append({"name": f, "size": st.st_size, "date": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M")})
    out.sort(key=lambda x: x["date"], reverse=True)
    return {"folder": PHOTOS, "photos": out, "ocr": os.path.exists(OCR_EXE) or bool(shutil.which("tesseract"))}


def remove_photo(con, b):
    """A wrong photo goes into invoice-photos/removed (not deleted, in case it was needed)."""
    p = safe_photo(b.get("file"))
    name = os.path.basename(p)
    used = con.execute("SELECT id FROM purchases WHERE photo=?", (name,)).fetchone()
    if used:
        raise ValueError("This photo belongs to saved supplier invoice #%d, so it stays. · هالصورة لفاتورة محفوظة" % used["id"])
    dest = os.path.join(PHOTOS, "removed")
    os.makedirs(dest, exist_ok=True)
    target = os.path.join(dest, name)
    if os.path.exists(target):
        target = os.path.join(dest, datetime.now().strftime("%H%M%S-") + name)
    shutil.move(p, target)
    return {"ok": True}


def phone_maps(raw):
    m = json.loads(raw) if raw else {}
    if isinstance(m.get("maps"), list):
        return m["maps"]
    return [{"id": "g1", "name": "Garage 1", "shapes": m.get("shapes") or []}]


def phone_export(con):
    """One file with prices and places (no costs) to copy to the phone. Works with no connection."""
    st = settings(con)
    r = con.execute("SELECT value FROM settings WHERE key='shop_map'").fetchone()
    data = {
        "shop": st.get("shop_name_ar") or st.get("shop_name") or "",
        "date": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "rate": num(st.get("lbp_rate"), 89500) or 89500,
        "cats": rows(con.execute("SELECT code, ar, en FROM categories ORDER BY rowid")),
        "items": rows(con.execute("SELECT code,cat,name,en,brand,price,currency,location FROM items WHERE active=1 ORDER BY code")),
        "maps": phone_maps(r[0] if r else None),
    }
    with open(os.path.join(WEB, "phone-template.html"), encoding="utf-8") as f:
        html = f.read()
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = html.replace("/*DATA*/null", blob)
    folder = os.path.join(ROOT, "for-phone")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "prices.html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(html)
    return {"ok": True, "path": path, "items": len(data["items"]), "size_kb": round(len(html.encode("utf-8")) / 1024)}


def safe_photo(name):
    name = os.path.basename(name or "")
    p = os.path.join(PHOTOS, name)
    if not name or not name.lower().endswith(IMG_EXT) or not os.path.isfile(p):
        raise ValueError("Photo not found")
    return p


def norm_ar(s):
    import re
    s = (s or "").lower().translate(AR_DIGITS)
    s = re.sub("[\u064B-\u0652\u0640]", "", s)
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي"), ("ؤ", "و"), ("ئ", "ي")):
        s = s.replace(a, b)
    s = re.sub(r"(\d)\s*[x×*]\s*(\d)", r"\1*\2", s)
    return re.sub(r"\s+", " ", s).strip()


WIN_OCR_PS = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTaskG = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) { $t = $asTaskG.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SHOP_OCR_IMG)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
$w = $dec.PixelWidth; $h = $dec.PixelHeight
$scale = [Math]::Min(3.0, $max / [double][Math]::Max($w, $h))
$tr = New-Object Windows.Graphics.Imaging.BitmapTransform
$tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
$tr.ScaledWidth = [uint32][Math]::Floor($w * $scale); $tr.ScaledHeight = [uint32][Math]::Floor($h * $scale)
$bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
$langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
$out = New-Object System.Collections.ArrayList
foreach ($want in @('ar', 'en')) {
  $tag = $langs | Where-Object { $_ -like "$want*" } | Select-Object -First 1
  if (-not $tag) { continue }
  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language $tag))
  $res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $li = 0
  foreach ($line in $res.Lines) { $li++; foreach ($wd in $line.Words) { $r = $wd.BoundingRect; [void]$out.Add(@{ t = $wd.Text; x = $r.X; y = $r.Y; w = $r.Width; h = $r.Height; l = $want; li = $li }) } }
}
@{ langs = $langs; words = $out } | ConvertTo-Json -Depth 4 -Compress
"""


def windows_ocr(path):
    """Windows' own text reader (built into Windows 10 and 11, signed by Microsoft)."""
    import base64
    import json as _json
    import subprocess
    enc = base64.b64encode(WIN_OCR_PS.encode("utf-16-le")).decode("ascii")
    env = dict(os.environ, SHOP_OCR_IMG=os.path.abspath(path))
    r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc],
                       capture_output=True, env=env, timeout=180, creationflags=0x08000000)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace")[-600:])
    d = _json.loads(r.stdout.decode("utf-8-sig", "replace").strip() or "{}")
    words = d.get("words") or []
    if isinstance(words, dict):
        words = [words]
    return words, d.get("langs") or []


def words_to_text(words):
    """Put the words back into rows (same height on the page), right-to-left for Arabic rows."""
    import re
    words = sorted(words, key=lambda w: w["y"] + w["h"] / 2)
    rows = []
    for w in words:
        cy = w["y"] + w["h"] / 2
        for row in rows:
            if abs(row["cy"] - cy) <= max(row["h"], w["h"]) * 0.6:
                row["w"].append(w)
                row["cy"] = sum(x["y"] + x["h"] / 2 for x in row["w"]) / len(row["w"])
                break
        else:
            rows.append({"cy": cy, "h": w["h"], "w": [w]})
    out = []
    for row in rows:
        text = " ".join(x["t"] for x in row["w"])
        arabic = len(re.findall("[\u0600-\u06FF]", text)) > len(re.findall("[A-Za-z]", text))
        ws = sorted(row["w"], key=lambda x: x["x"], reverse=arabic)
        if arabic:  # numbers sit left of the name in an Arabic row: keep name first, numbers after
            ws = [x for x in ws if not re.fullmatch(r"[\d.,٠-٩٫٬]+", x["t"])] + \
                 sorted([x for x in ws if re.fullmatch(r"[\d.,٠-٩٫٬]+", x["t"])], key=lambda x: -x["x"])
        out.append(" ".join(x["t"] for x in ws))
    return "\n".join(out)


def read_words(path):
    """Words with their place on the photo, plus the plain text."""
    import subprocess
    if os.name == "nt":
        try:
            words, langs = windows_ocr(path)
            if not any(l.startswith("ar") for l in langs):
                log("windows ocr has no Arabic, languages: %s" % langs)
            one = [w for w in words if w.get("l") == ("ar" if any(x.get("l") == "ar" for x in words) else "en")]
            return words, words_to_text(one)
        except Exception as e:  # e.g. very old Windows: try the bundled reader
            log("windows ocr failed: %r" % e)
    exe = OCR_EXE if os.path.exists(OCR_EXE) else shutil.which("tesseract")
    if not exe:
        raise ValueError("The text reader (ocr folder) is missing. You can still type the invoice by hand.")
    env = dict(os.environ)
    td = os.path.join(ROOT, "ocr", "tessdata")
    if os.path.isdir(td):
        env["TESSDATA_PREFIX"] = td
    kw = {}
    if os.name == "nt":
        kw["creationflags"] = 0x08000000  # no extra black window
    try:
        r = subprocess.run([exe, path, "stdout", "-l", "ara+eng", "--psm", "11", "-c", "tessedit_create_tsv=1"], capture_output=True, env=env, timeout=180, **kw)
    except OSError as e:
        log("tesseract blocked: %r" % e)
        raise ValueError("Windows blocked the text reader (Smart App Control). You can still type the lines by hand. · ويندوز منع قارئ النص")
    if r.returncode != 0:
        log("ocr failed: %r" % r.stderr[-400:])
        raise ValueError("The photo could not be read. Try a clearer, straight photo, or type the lines by hand.")
    words = []
    for ln in r.stdout.decode("utf-8", "replace").splitlines()[1:]:
        c = ln.split("\t")
        if len(c) >= 12 and c[0] == "5" and c[11].strip():
            words.append({"t": c[11], "x": int(c[6]), "y": int(c[7]), "w": int(c[8]), "h": int(c[9]),
                          "li": "%s.%s.%s" % (c[2], c[3], c[4])})
    return words, words_to_text(words)


def match_items(con, text):
    """Best existing items for a line of text (by shared words and letters)."""
    import difflib
    import re
    q = norm_ar(text)
    split = lambda s: set(w for w in re.split(r"[\s*]+", s) if w and (len(w) > 1 or w.isdigit()))
    qt = split(q)
    if not qt:
        return []
    scored = []
    for r in con.execute("SELECT id, code, cat, name, en, brand, qty, cost, price, currency FROM items WHERE active=1"):
        h = norm_ar((r["name"] or "") + " " + (r["en"] or "") + " " + (r["brand"] or ""))
        ht = split(h)
        common = len(qt & ht)
        if not common:
            continue
        s = common / max(len(qt), 1) * 0.6 + difflib.SequenceMatcher(None, q, norm_ar(r["name"])).ratio() * 0.4
        scored.append((s, dict(r)))
    scored.sort(key=lambda x: -x[0])
    return [dict(it, score=round(s, 2)) for s, it in scored[:4]]


def parse_line(line):
    import re
    l = re.sub("[\u200e\u200f\u202a-\u202e]", "", line.translate(AR_DIGITS))
    toks = re.sub(r"[|_=:;\[\]{}()$€£#]+", " ", l).split()
    nums = []
    while toks and re.fullmatch(r"\d+(?:[.,]\d+)?", toks[-1]):  # the numbers at the end of the line
        nums.insert(0, float(toks.pop().replace(",", ".")))
    name = " ".join(toks).strip()
    qty = cost = total = None
    # numbers that look like quantity x price = total
    for i in range(len(nums)):
        for j in range(len(nums)):
            for k in range(len(nums)):
                if len({i, j, k}) < 3:
                    continue
                a, b, c = nums[i], nums[j], nums[k]
                if a > 0 and b > 0 and c > 0 and abs(a * b - c) <= max(0.02 * c, 0.01) and float(a).is_integer():
                    qty, cost, total = a, b, c
                    break
            if qty:
                break
        if qty:
            break
    if qty is None and len(nums) >= 2:  # read left to right: quantity, price, total
        qty, cost = nums[-3:][0], nums[-3:][1]
        total = nums[-1] if len(nums) >= 3 else None
    return name, qty, cost, total


# ---- fixing words the reader got slightly wrong (بلاستمك -> بلاستيك) ----
# letters that look alike in print: same shape, only the dots differ, or often mixed up by readers
_SHAPE = {}
for grp in ("بتثنيىئ", "جحخ", "دذ", "رز", "سش", "صض", "طظ", "عغ", "فق", "هة", "اأإآ", "وؤ", "يم", "لا", "كل"):
    for ch in grp:
        _SHAPE.setdefault(ch, set()).update(grp)


def _wdist(a, b):
    """Edit distance where look-alike letters cost little."""
    prev = [i * 1.0 for i in range(len(b) + 1)]
    for i, ca in enumerate(a, 1):
        cur = [float(i)]
        for j, cb in enumerate(b, 1):
            sub = 0.0 if ca == cb else (0.35 if cb in _SHAPE.get(ca, ()) else 1.0)
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + sub))
        prev = cur
    return prev[-1]


def vocab(con):
    """Every word used in your item names, brands and categories, with how often."""
    import re
    words = {}
    for r in con.execute("SELECT name, brand FROM items WHERE active=1 UNION ALL SELECT ar, '' FROM categories"):
        for w in re.split(r"[\s*/()\-.,]+", "%s %s" % (r[0] or "", r[1] or "")):
            if len(w) >= 2:
                words[w] = words.get(w, 0) + 1
    return words


def fix_words(con, name, voc=None):
    """Snap each misread Arabic word to the closest word from your items (and your own past fixes)."""
    import re
    voc = voc if voc is not None else vocab(con)
    learned = {r[0]: r[1] for r in con.execute("SELECT wrong, right FROM ocr_fix")}
    out = []
    for w in name.split():
        core = w.strip("\"'.,:;()")
        if core in learned:
            out.append(w.replace(core, learned[core]))
            continue
        if len(core) < 3 or core in voc or not re.fullmatch("[\u0621-\u064A]+", core):
            out.append(w)
            continue
        best, bd, bf = None, 9.0, 0
        for v, f in voc.items():
            if abs(len(v) - len(core)) > 2 or not re.fullmatch("[\u0621-\u064A]+", v):
                continue
            d = _wdist(core, v)
            if d < bd or (d == bd and f > bf):
                best, bd, bf = v, d, f
        limit = 0 if len(core) <= 3 else (1.2 if len(core) <= 5 else 1.8)  # short words: too risky to guess
        out.append(w.replace(core, best) if best and bd <= limit else w)
    return " ".join(out)


def learn_fix(con, read, final):
    """Remember words that were corrected by hand, so the same mistake is fixed next time."""
    import difflib
    import re
    a, b = (read or "").split(), (final or "").split()
    if not a or not b:
        return
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b).get_opcodes():
        if op != "replace" or i2 - i1 != j2 - j1:
            continue
        for x, y in zip(a[i1:i2], b[j1:j2]):
            if x != y and re.fullmatch("[\u0621-\u064A]{3,}", x) and re.fullmatch("[\u0621-\u064A]{3,}", y) and _wdist(x, y) <= 2.2:
                con.execute("INSERT INTO ocr_fix (wrong,right) VALUES (?,?) ON CONFLICT(wrong) DO UPDATE SET right=excluded.right, times=times+1", (x, y))


def guess_line(con, name):
    import re
    look = re.sub(r'"\s*(\d+(?:\s+\d/\d)?)|(\d+(?:\s+\d/\d)?)\s*"', lambda m: " " + (m.group(1) or m.group(2)) + " انش ", name)
    look = re.sub(r"(\d)\s*[xX×]\s*(?=\d)", r"\1*", look)  # 5x4 is written 5*4 in the list
    cands = match_items(con, look)
    sure = cands and cands[0]["score"] >= 0.6 and (len(cands) == 1 or cands[0]["score"] - cands[1]["score"] >= 0.05)
    best = cands[0] if sure else None
    votes = {}
    for c in cands:  # guess the category from the items with the closest names
        votes[c["cat"]] = votes.get(c["cat"], 0) + c["score"]
    cat = max(votes, key=votes.get) if votes else "OTH"
    return {"cat": cat, "item_id": best["id"] if best else None, "candidates": cands}


# --- reading the invoice as a table: rows and columns from word positions ---
import re as _re
from difflib import SequenceMatcher as _SM

_AR_DIG = str.maketrans("٠١٢٣٤٥٦٧٨٩٫٬", "0123456789.,")
_HEAD = {
    "name": ["الصنف", "البيان", "الاسم", "المادة", "الماده", "الوصف", "item", "description", "product"],
    "qty": ["الكمية", "الكميه", "العدد", "qty", "quantity"],
    "price": ["الافرادي", "الإفرادي", "السعر", "الافرادى", "سعر", "price", "unit"],
    "total": ["الاجمالي", "الإجمالي", "المجموع", "القيمة", "القيمه", "total", "amount"],
}
_FOOT = ("المجموع", "مجموع", "الحسم", "الصافي", "رصيد", "total", "subtotal", "discount", "بالارقام", "فقط", "امضاء", "إمضاء")


def num_of(t):
    """'15,00' -> 15.0, '170.16' -> 170.16, '2.00)' -> 2.0; None if the word is not a number."""
    s = t.translate(_AR_DIG).strip(" |_\u2014-=)(][:;`~\u200e\u200f")
    if not s or '"' in s or "'" in s:
        return None
    if not s or not _re.fullmatch(r"[\d.,]+", s) or not _re.search(r"\d", s):
        return None
    if "," in s and "." not in s and _re.fullmatch(r"\d+,\d{1,2}", s):
        s = s.replace(",", ".")
    s = s.replace(",", "")
    if s.count(".") > 1:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _is_ar(t):
    return bool(_re.search("[؀-ۿ]", t))


def merge_engines(words):
    """Arabic reader for Arabic words, English reader for Latin words and numbers."""
    ar = [w for w in words if w.get("l") == "ar"]
    en = [w for w in words if w.get("l") == "en"]
    if not ar or not en:
        return words

    def over(a, b):
        ix = min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"])
        iy = min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"])
        return ix > 0 and iy > 0 and ix * iy > 0.3 * min(a["w"] * a["h"], b["w"] * b["h"])
    out = [w for w in ar]
    for e in en:
        if _is_ar(e["t"]) or not _re.search(r"[A-Za-z0-9]", e["t"]):
            continue
        hits = [a for a in out if over(a, e)]
        if any(_is_ar(a["t"]) for a in hits):
            continue  # Arabic text there: the English reader saw it wrong
        for a in hits:
            out.remove(a)
        out.append(e)
    return out


def _median(v):
    v = sorted(v)
    return v[len(v) // 2] if v else 0


def table_rows(words):
    """Rows of the invoice table: [{'name','qty','price','total','unit','text'}], or [] if no table is seen."""
    words = [dict(w, cx=w["x"] + w["w"] / 2, cy=w["y"] + w["h"] / 2) for w in merge_engines(words) if str(w["t"]).strip()]
    if len(words) < 6:
        return []
    H = _median([w["h"] for w in words]) or 10
    for w in words:
        w["n"] = num_of(w["t"])
    nums = [w for w in words if w["n"] is not None]
    # 1) numeric columns: number boxes that sit under each other
    cols = []
    for w in sorted(nums, key=lambda w: w["x"]):
        if cols and w["x"] <= cols[-1]["r"] + H * 0.3:
            cols[-1]["w"].append(w)
            cols[-1]["r"] = max(cols[-1]["r"], w["x"] + w["w"])
        else:
            cols.append({"l": w["x"], "r": w["x"] + w["w"], "w": [w]})
    if not cols:
        return []
    big = max(len(c["w"]) for c in cols)
    cols = [c for c in cols if len(c["w"]) >= max(2, big * 0.35)]
    if not cols:
        return []
    # 2) row spacing, measured down the fullest number column (paper can be bent, so no global tilt)
    main = max(cols, key=lambda c: len(c["w"]))
    ys = sorted(w["cy"] for w in main["w"])
    pitch = _median([b - a for a, b in zip(ys, ys[1:]) if b - a > H * 0.3]) or H * 1.5
    tol = max(H * 0.5, pitch * 0.42)
    for w in words:
        w["yy"] = w["cy"]
    letters = [w for w in words if w["n"] is None and _re.search(r"[^\W\d_]", w["t"])]
    rtl = sum(_is_ar(w["t"]) for w in letters) >= len(letters) / 2
    near = max(cols, key=lambda c: c["r"]) if rtl else min(cols, key=lambda c: c["l"])
    # 3) rows: numbers on the same line make a row, then every other word joins the nearest row
    colset = {id(x) for c in cols for x in c["w"]}
    rows = []
    for c in sorted(cols, key=lambda c: -c["r"] if rtl else c["l"]):  # start next to the names, walk across
        for w in sorted(c["w"], key=lambda w: w["cy"]):
            best = min(rows, key=lambda r: abs(r["last"] - w["cy"]), default=None)
            if best is not None and abs(best["last"] - w["cy"]) <= tol and not any(x in c["w"] for x in best["w"]):
                best["w"].append(w)
                best["last"] = w["cy"]
            else:
                rows.append({"w": [w], "num": True, "edge": w["cy"], "last": w["cy"]})
    for r in rows:
        r["y"] = r["edge"]
    loose = []
    groups = {}
    for w in words:  # words the reader put on one line stay together
        if id(w) in colset:
            continue
        key = (w.get("l"), w["li"]) if w.get("li") is not None else id(w)
        groups.setdefault(key, []).append(w)
    for g in groups.values():
        y = sum(w["yy"] for w in g) / len(g)
        r = min(rows, key=lambda r: abs(r["y"] - y))
        if abs(r["y"] - y) <= tol:
            r["w"] += g
        else:
            loose += g
    for w in sorted(loose, key=lambda w: w["yy"]):
        tr = [r for r in rows if not r.get("num") and abs(r["y"] - w["yy"]) <= H * 0.6]
        if tr:
            tr[0]["w"].append(w)
        else:
            rows.append({"y": w["yy"], "w": [w]})
    rows.sort(key=lambda r: r["y"])
    # 4) what each number column means: header words first, otherwise by position
    roles, head_y = {}, None
    for r in rows:
        if r.get("num"):
            continue
        hits = 0
        for w in r["w"]:
            k = norm_ar(w["t"]).lower()
            if len(k) < 3:
                continue
            for role, keys in _HEAD.items():
                if role == "name":
                    continue
                if any(_SM(None, k, norm_ar(h).lower()).ratio() >= 0.75 for h in keys):
                    hits += 1
                    if role == "qty" or role == "total":
                        hits += 0
                    c = min(cols, key=lambda c: abs((c["l"] + c["r"]) / 2 - w["cx"]))
                    if abs((c["l"] + c["r"]) / 2 - w["cx"]) < (c["r"] - c["l"]) + H * 4:
                        roles.setdefault(role, c)
        if hits >= 2 and head_y is None:
            head_y = r["y"]
    order = sorted(cols, key=lambda c: -c["l"]) if rtl else sorted(cols, key=lambda c: c["l"])  # nearest the names first
    if "qty" not in roles:
        roles["qty"] = order[0]
    rest = [c for c in order if c is not roles["qty"] and c not in roles.values()]
    if "total" not in roles and rest and len(order) >= 3:
        roles["total"] = rest.pop()
    if "price" not in roles and rest:
        roles["price"] = rest.pop()
    q = roles["qty"]
    edge = (q["r"] + H * 0.3) if rtl else (q["l"] - H * 0.3)
    colwords = {id(x): role for role, c in roles.items() for x in c["w"]}
    # 5) build the lines
    out, last_y, started = [], None, False
    for r in rows:
        if head_y is not None and r["y"] <= head_y:
            continue
        vals = {}
        for w in r["w"]:
            role = colwords.get(id(w))
            if role and role not in vals:
                vals[role] = w["n"]
        side = [w for w in r["w"] if id(w) not in colwords and ((w["x"] >= edge) if rtl else (w["x"] + w["w"] <= edge))]
        other = [w for w in r["w"] if id(w) not in colwords and w not in side and w["n"] is None]
        name = _ordered(side, rtl)
        low = norm_ar(name).lower()
        if any(f in low for f in _FOOT):
            if out:
                break  # the totals under the table: stop here
            continue
        if not vals:
            if out and name and last_y is not None and r["y"] - last_y < pitch * 0.75:
                out[-1]["name"] += " " + name  # a long name on two lines
            continue
        if not started and len(vals) < 2:
            continue  # above the table (invoice number, date...)
        if not _re.search(r"[^\W\d_]", name):
            continue
        started = True
        out.append({"name": name, "qty": vals.get("qty"), "price": vals.get("price"), "total": vals.get("total"),
                    "unit": " ".join(w["t"] for w in other if _is_ar(w["t"]) or w["t"].isalpha()),
                    "text": " ".join(w["t"] for w in sorted(r["w"], key=lambda w: -w["x"] if rtl else w["x"]))})
        last_y = r["y"]
    return out


def _ordered(ws, rtl):
    """Words of a name in reading order; English runs inside Arabic stay left-to-right."""
    ws = [dict(w, t=w["t"].strip("_|=\u2014")) for w in sorted(ws, key=lambda w: -w["x"] if rtl else w["x"])]
    ws = [w for w in ws if w["t"]]
    if not rtl:
        return " ".join(w["t"] for w in ws).strip()
    out, run = [], []
    for w in ws:
        if _is_ar(w["t"]):
            out += run[::-1] + [w["t"]]
            run = []
        else:
            run.append(w["t"])
    out += run[::-1]
    return _re.sub(r"\s+", " ", " ".join(out).replace("‎", "").replace("‏", "")).strip(" |_—-=")


def line_cost(qty, price, total):
    """Real cost of one piece: total / qty when the invoice gives a discount."""
    if qty and total:
        return round(total / qty, 3)
    return price



def ocr(con, b):
    import base64
    if b.get("data"):  # a photo sent from the screen (file picker)
        raw = base64.b64decode(b["data"].split(",", 1)[-1])
        ext = os.path.splitext(b.get("name") or "photo.jpg")[1].lower()
        ext = ext if ext in IMG_EXT else ".jpg"
        fname = "invoice-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ext
        with open(os.path.join(PHOTOS, fname), "wb") as f:
            f.write(raw)
    else:
        fname = os.path.basename(safe_photo(b.get("file")))
    words, text = read_words(os.path.join(PHOTOS, fname))
    try:  # keep the last reading, to improve the reader later
        with open(os.path.join(DATA, "last-ocr.json"), "w", encoding="utf-8") as f:
            json.dump({"photo": fname, "words": words}, f, ensure_ascii=False)
    except OSError:
        pass
    try:
        rows = table_rows(words)
    except Exception as e:
        log("table reader failed: %r" % e)
        rows = []
    if len(rows) >= 2:
        # the same discount is usually on every line: learn it from the lines that are complete
        ratios = sorted(r["total"] / (r["qty"] * r["price"]) for r in rows
                        if r["qty"] and r["price"] and r["total"] and 0.3 <= r["total"] / (r["qty"] * r["price"]) <= 1.02)
        k = ratios[len(ratios) // 2] if len(ratios) >= 2 else 1.0
        lines, voc = [], vocab(con)
        for r in rows:
            r["name"] = fix_words(con, r["name"], voc)
            q, pr, tot = r["qty"], r["price"], r["total"]
            if not q and pr and tot:  # quantity not read: work it out
                g = tot / (pr * k)
                if abs(g - round(g)) < 0.08 and round(g) > 0:
                    q = r["qty"] = float(round(g))
            cost = line_cost(q, pr, tot)
            if pr and (cost is None or (cost > pr * 1.02 and pr * k * (q or 0) > 0)):
                cost = round(pr * k, 3)  # numbers on this line don't agree: trust the price and the discount
            lines.append(dict(guess_line(con, r["name"]), text=r["text"], name=r["name"], qty=r["qty"],
                              cost=cost, total=r["total"], price=r["price"], unit=r["unit"]))
        return {"photo": fname, "text": text, "lines": lines, "table": True}
    skip = ("total", "المجموع", "مجموع", "الاجمالي", "الإجمالي", "فاتوره", "فاتورة", "tel", "هاتف", "date", "تاريخ")
    lines = []
    for line in text.splitlines():
        s = line.strip()
        if len(s) < 3 or not any(ch.isalpha() for ch in s):
            continue
        if any(w in norm_ar(s) for w in skip):
            continue
        name, qty, cost, total = parse_line(s)
        if qty is None and cost is None:  # titles, addresses: no numbers at the end
            continue
        name = fix_words(con, name)
        lines.append(dict(guess_line(con, name), text=s, name=name, qty=qty, cost=cost, total=total))
    return {"photo": fname, "text": text, "lines": lines}


def save_purchase(con, b):
    lines = b.get("lines") or []
    if not lines:
        raise ValueError("The supplier invoice is empty")
    t = now()
    supplier = (b.get("supplier") or "").strip()
    with LOCK, con:
        pid = con.execute("INSERT INTO purchases (supplier,ref,date,photo,paper_total,note) VALUES (?,?,?,?,?,?)",
                          (supplier, b.get("ref", ""), t, b.get("photo", ""), str(b.get("paper_total") or ""), b.get("note", ""))).lastrowid
        tu = tl = 0.0
        for ln in lines:
            act = ln.get("action") or "existing"
            if act == "ignore":
                continue
            q = num(ln.get("qty"), 0)
            c = num(ln.get("cost"))
            if q <= 0:
                raise ValueError("Quantity must be more than 0 for " + (ln.get("name") or "a line"))
            if act == "existing":
                it = con.execute("SELECT * FROM items WHERE id=?", (int(ln["item_id"]),)).fetchone()
                if not it:
                    raise ValueError("An item on the invoice no longer exists")
                iid = it["id"]
            else:
                name = (ln.get("name") or "").strip()
                if not name:
                    raise ValueError("A new item needs a name")
                cur_ = ln.get("currency") or "USD"
                if act == "brand":  # new brand under an existing item: same name, own code, own prices
                    if not (ln.get("brand") or "").strip():
                        raise ValueError("Write the name of the new brand · اكتب اسم الماركة")
                    base = con.execute("SELECT * FROM items WHERE id=?", (int(ln["item_id"]),)).fetchone()
                    if not base:
                        raise ValueError("Item not found for the new brand")
                    root = base["code"].rsplit("-", 1)[0] if base["code"].count("-") >= 2 else base["code"]
                    if root == base["code"]:  # first extra brand: the old one becomes -A
                        con.execute("UPDATE items SET code=? WHERE id=?", (root + "-A", base["id"]))
                    used = [r[0][-1] for r in con.execute("SELECT code FROM items WHERE code LIKE ?", (root + "-%",))]
                    letter = next(ch for ch in "BCDEFGHIJKLMNOPQRSTUVWXYZ" if ch not in used)
                    code = root + "-" + letter
                    cat, name, en = base["cat"], base["name"], base["en"]
                else:
                    cat = ln.get("cat") or "OTH"
                    code = (ln.get("code") or "").strip() or next_code(con, cat)
                    old = con.execute("SELECT name FROM items WHERE code=?", (code,)).fetchone()
                    if old:  # Nidaa: a Harden code that is already used
                        raise ValueError("هالكود %s موجود من قبل، الصنف: %s" % (code, old[0]))
                    en = ln.get("en", "")
                iid = con.execute(
                    "INSERT INTO items (code,cat,name,en,brand,qty,price,currency,updated) VALUES (?,?,?,?,?,0,?,?,?)",
                    (code, cat, name, en, (ln.get("brand") or "").strip(), num(ln.get("price")), cur_, t)).lastrowid
            it = con.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
            cur_ = it["currency"] or "USD"
            con.execute("INSERT INTO purchase_lines (purchase_id,item_id,name,qty,cost,currency,action) VALUES (?,?,?,?,?,?,?)",
                        (pid, iid, it["name"], q, c, cur_, act))
            if ln.get("read"):
                learn_fix(con, ln["read"], it["name"])
            move(con, iid, q, "purchase", note="Supplier invoice #%d %s" % (pid, supplier))
            if c is not None:
                # never overwrite old costs: add a line to the history; newest cost is used for profit
                con.execute("UPDATE items SET cost=? WHERE id=?", (c, iid))
                con.execute("INSERT INTO cost_history (item_id,cost,currency,date,supplier,note) VALUES (?,?,?,?,?,?)",
                            (iid, c, cur_, t, supplier, "Supplier invoice #%d%s" % (pid, (" ref " + b["ref"]) if b.get("ref") else "")))
                if cur_ == "LBP":
                    tl += q * c
                else:
                    tu += q * c
        con.execute("UPDATE purchases SET total_usd=?, total_lbp=? WHERE id=?", (tu, tl, pid))
    backup("purchase%d" % pid)
    return {"ok": True, "id": pid, "total_usd": tu, "total_lbp": tl}


def edit_purchase(con, pid, b):
    """Fix a saved supplier invoice: change qty/cost, take lines off, add items, or delete it all.
    Stock is moved by the difference, so nothing is counted twice. New costs go into the cost history."""
    delete_all = bool(b.get("delete"))
    lines = [] if delete_all else (b.get("lines") or [])
    if not delete_all and not lines:
        raise ValueError("The invoice has no lines. To remove it all, press Delete this invoice.")
    t = now()
    with LOCK, con:
        pu = con.execute("SELECT * FROM purchases WHERE id=?", (pid,)).fetchone()
        if not pu:
            raise ValueError("Supplier invoice not found")
        supplier = (b.get("supplier", pu["supplier"]) or "").strip()
        tag = "Fixed supplier invoice #%d %s" % (pid, supplier)
        old = {l["id"]: dict(l) for l in con.execute("SELECT * FROM purchase_lines WHERE purchase_id=?", (pid,))}
        kept = set()

        def new_cost(iid, c, prev, cur_):
            if c is None or (prev is not None and abs(c - prev) < 1e-9):
                return
            it = con.execute("SELECT cost FROM items WHERE id=?", (iid,)).fetchone()
            # only replace the item's cost if it was still the one from this invoice (or empty)
            if it["cost"] is None or prev is None or abs((it["cost"] or 0) - prev) < 1e-9:
                con.execute("UPDATE items SET cost=? WHERE id=?", (c, iid))
            con.execute("INSERT INTO cost_history (item_id,cost,currency,date,supplier,note) VALUES (?,?,?,?,?,?)",
                        (iid, c, cur_, t, supplier, tag))

        for ln in lines:
            q = num(ln.get("qty"), 0)
            c = num(ln.get("cost"))
            lid = int(ln["id"]) if ln.get("id") not in (None, "") else None
            if q <= 0:
                raise ValueError("Quantity must be more than 0 for " + (ln.get("name") or "a line") + ". To take a line off, press ✕.")
            if lid in old:
                o = old[lid]
                kept.add(lid)
                if abs(q - (o["qty"] or 0)) > 1e-9:
                    move(con, o["item_id"], q - (o["qty"] or 0), "purchase", note=tag)
                new_cost(o["item_id"], c, o["cost"], o["currency"] or "USD")
                con.execute("UPDATE purchase_lines SET qty=?, cost=? WHERE id=?", (q, c, lid))
            else:
                it = con.execute("SELECT * FROM items WHERE id=?", (int(ln.get("item_id") or 0),)).fetchone()
                if not it:
                    raise ValueError("An item on the invoice no longer exists")
                cur_ = it["currency"] or "USD"
                con.execute("INSERT INTO purchase_lines (purchase_id,item_id,name,qty,cost,currency,action) VALUES (?,?,?,?,?,?,?)",
                            (pid, it["id"], it["name"], q, c, cur_, "existing"))
                move(con, it["id"], q, "purchase", note=tag)
                new_cost(it["id"], c, it["cost"], cur_)
        for lid, o in old.items():
            if lid not in kept:
                move(con, o["item_id"], -(o["qty"] or 0), "purchase", note=tag + " (line taken off)")
                con.execute("DELETE FROM purchase_lines WHERE id=?", (lid,))
        if delete_all:
            con.execute("DELETE FROM purchases WHERE id=?", (pid,))
        else:
            tu = tl = 0.0
            for l in con.execute("SELECT qty, cost, currency FROM purchase_lines WHERE purchase_id=?", (pid,)):
                if l["cost"] is not None:
                    if l["currency"] == "LBP":
                        tl += l["qty"] * l["cost"]
                    else:
                        tu += l["qty"] * l["cost"]
            con.execute("UPDATE purchases SET supplier=?, ref=?, note=?, total_usd=?, total_lbp=? WHERE id=?",
                        (supplier, (b.get("ref", pu["ref"]) or "").strip(), b.get("note", pu["note"]) or "", tu, tl, pid))
    backup("purchase%d-fix" % pid)
    return {"ok": True, "id": pid, "deleted": delete_all}


def fmt(x):
    return ("%g" % round(x, 2)) if x is not None else "?"


def _fmtq(x):
    x = float(x or 0)
    return str(int(x)) if abs(x - round(x)) < 1e-9 else ("%.3f" % x).rstrip("0").rstrip(".")


def check_stock(con, need):
    """need = {item_id: extra qty to take out}. Selling more than we have is refused (Nidaa): stock never goes below 0."""
    bad = []
    for iid, q in need.items():
        if q <= 1e-9:
            continue
        it = con.execute("SELECT name, qty FROM items WHERE id=?", (iid,)).fetchone()
        if not it:
            continue
        have = max(0.0, float(it["qty"] or 0))
        if q > have + 1e-9:
            bad.append("• %s: بدك %s، وعنا بالمخزن %s بس" % (it["name"], _fmtq(q), _fmtq(have)))
    if bad:
        raise ValueError("ما انحفظت الفاتورة: ما عنا كمية كافية بالمخزن\n" + "\n".join(bad)
                         + "\nنزّل العدد، أو زيد البضاعة عالمخزن أول (شراء).")


def save_invoice(con, b):
    kind = b.get("kind")
    if kind not in ("sale", "refund"):
        raise ValueError("Unknown invoice type")
    lines = b.get("lines") or []
    if not lines:
        raise ValueError("The invoice is empty")
    rate = num(settings(con).get("lbp_rate"), 89500)
    sign = -1 if kind == "sale" else 1
    pay = b.get("pay") or "cash"
    cid = b.get("customer_id") or None
    cname = b.get("customer", "")
    if kind == "sale":
        need = {}
        for ln in lines:
            try:
                need[int(ln["id"])] = need.get(int(ln["id"]), 0) + num(ln.get("qty"), 0)
            except (KeyError, TypeError, ValueError):
                pass
        check_stock(con, need)
    if pay == "credit":
        if not cid and cname.strip():
            r = con.execute("SELECT id FROM customers WHERE lower(trim(name))=lower(trim(?))", (cname,)).fetchone()
            if r:
                cid = r["id"]
            else:  # a new name: make the customer file now
                with LOCK, con:
                    cid = con.execute("INSERT INTO customers (name,created) VALUES (?,?)", (cname.strip(), now())).lastrowid
        if not cid:
            raise ValueError("Write the customer's name for a داين invoice")
        c = con.execute("SELECT name FROM customers WHERE id=?", (int(cid),)).fetchone()
        if not c:
            raise ValueError("Customer not found")
        cname = c["name"]
    with LOCK, con:
        cur = con.execute("INSERT INTO invoices (kind,date,customer,note,rate,customer_id,pay) VALUES (?,?,?,?,?,?,?)",
                          (kind, now(), cname, b.get("note", ""), rate, int(cid) if cid else None, pay))
        inv = cur.lastrowid
        tu = tl = 0.0
        for ln in lines:
            it = con.execute("SELECT * FROM items WHERE id=?", (int(ln["id"]),)).fetchone()
            if not it:
                raise ValueError("An item on the invoice no longer exists")
            q = num(ln.get("qty"), 0)
            p = num(ln.get("price"), 0)
            if q <= 0:
                raise ValueError("Quantity must be more than 0 for " + it["name"])
            cur_ = it["currency"] or "USD"
            con.execute("INSERT INTO invoice_lines (invoice_id,item_id,name,qty,price,currency,cost) VALUES (?,?,?,?,?,?,?)",
                        (inv, it["id"], it["name"], q, p, cur_, it["cost"]))
            if cur_ == "LBP":
                tl += q * p
            else:
                tu += q * p
            move(con, it["id"], sign * q, kind, inv)
        con.execute("UPDATE invoices SET total_usd=?, total_lbp=? WHERE id=?", (tu, tl, inv))
    backup(kind + str(inv))  # copy after every invoice or refund
    return {"ok": True, "id": inv, "total_usd": tu, "total_lbp": tl}


def edit_invoice(con, iid, b):
    """Fix a saved sale or refund: change qty/price, take lines off, add items, or delete it all.
    Stock moves by the difference only. The cost saved on each old line stays (profit stays true)."""
    delete_all = bool(b.get("delete"))
    lines = [] if delete_all else (b.get("lines") or [])
    if not delete_all and not lines:
        raise ValueError("The invoice has no lines. To remove it all, press Delete this invoice.")
    with LOCK, con:
        inv = con.execute("SELECT * FROM invoices WHERE id=?", (iid,)).fetchone()
        if not inv:
            raise ValueError("Invoice not found")
        kind = inv["kind"]
        sign = -1 if kind == "sale" else 1
        tag = "Fixed invoice #%d" % iid
        old = {l["id"]: dict(l) for l in con.execute("SELECT * FROM invoice_lines WHERE invoice_id=?", (iid,))}
        if kind == "sale" and not delete_all:  # only what this fix takes out on top of the old invoice must be in stock
            need = {}
            for o in old.values():
                need[o["item_id"]] = need.get(o["item_id"], 0) - (o["qty"] or 0)
            for ln in lines:
                lid = int(ln["id"]) if ln.get("id") not in (None, "") else None
                iid2 = old[lid]["item_id"] if lid in old else int(ln.get("item_id") or 0)
                need[iid2] = need.get(iid2, 0) + num(ln.get("qty"), 0)
            check_stock(con, need)
        kept = set()
        for ln in lines:
            q = num(ln.get("qty"), 0)
            p = num(ln.get("price"), 0)
            lid = int(ln["id"]) if ln.get("id") not in (None, "") else None
            if q <= 0:
                raise ValueError("Quantity must be more than 0 for " + (ln.get("name") or "a line") + ". To take a line off, press ✕.")
            if p < 0:
                raise ValueError("The price can't be below 0")
            if lid in old:
                o = old[lid]
                kept.add(lid)
                if abs(q - (o["qty"] or 0)) > 1e-9:
                    move(con, o["item_id"], sign * (q - (o["qty"] or 0)), kind, iid, note=tag)
                con.execute("UPDATE invoice_lines SET qty=?, price=? WHERE id=?", (q, p, lid))
            else:
                it = con.execute("SELECT * FROM items WHERE id=?", (int(ln.get("item_id") or 0),)).fetchone()
                if not it:
                    raise ValueError("An item on the invoice no longer exists")
                con.execute("INSERT INTO invoice_lines (invoice_id,item_id,name,qty,price,currency,cost) VALUES (?,?,?,?,?,?,?)",
                            (iid, it["id"], it["name"], q, p, it["currency"] or "USD", it["cost"]))
                move(con, it["id"], sign * q, kind, iid, note=tag)
        for lid, o in old.items():
            if lid not in kept:
                move(con, o["item_id"], -sign * (o["qty"] or 0), kind, iid, note=tag + " (line taken off)")
                con.execute("DELETE FROM invoice_lines WHERE id=?", (lid,))
        if delete_all:
            con.execute("DELETE FROM invoices WHERE id=?", (iid,))
        else:
            tu = tl = 0.0
            for l in con.execute("SELECT qty, price, currency FROM invoice_lines WHERE invoice_id=?", (iid,)):
                if l["currency"] == "LBP":
                    tl += l["qty"] * (l["price"] or 0)
                else:
                    tu += l["qty"] * (l["price"] or 0)
            con.execute("UPDATE invoices SET note=?, total_usd=?, total_lbp=? WHERE id=?",
                        (b.get("note", inv["note"]) or "", tu, tl, iid))
    backup("invoice%d-fix" % iid)
    return {"ok": True, "id": iid, "deleted": delete_all}


# ---------- web server ----------

TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        ip = self.client_address[0]
        if ip not in SEEN and not ip.startswith("127."):
            SEEN.add(ip)
            log("visit from another device " + ip)
            print("  A phone or other device connected: " + ip)

    def send(self, code, data, ctype="application/json; charset=utf-8"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def is_local(self):
        ip = self.client_address[0]
        return ip.startswith("127.") or ip in ("::1", "::ffff:127.0.0.1")

    def handle_api(self, method):
        path = urlparse(self.path).path
        if not self.is_local() and not (method == "POST" and path in ("/api/sync/hello", "/api/sync/push", "/api/sync/clone", "/api/sync/pair")):
            # other devices can only sync (with the shop's secret key), nothing else
            return self.send(403, {"error": "Not allowed from another device"})
        body = {}
        if method == "POST":
            n = int(self.headers.get("Content-Length") or 0)
            try:
                body = json.loads(self.rfile.read(n) or b"{}")
            except ValueError:
                return self.send(400, {"error": "Bad request"})
        try:
            res = api(method, path, body, self.headers)
            if isinstance(res, tuple):
                return self.send(res[0], res[1])
            self.send(200, res)
        except ValueError as e:
            self.send(400, {"error": str(e)})
        except PermissionError as e:
            self.send(403, {"error": str(e)})
        except Exception as e:
            log("error on %s %s: %r" % (method, self.path, e))
            self.send(500, {"error": "Something went wrong. Nothing was saved. (%s)" % e})

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith("/api/"):
            return self.handle_api("GET")
        if not self.is_local() and path != "/iphone-sync.html":  # the iPhone may only open its sync helper page
            return self.send(403, b"Not allowed from another device", "text/plain")
        if path.startswith("/photo/"):
            if not self.is_local():
                return self.send(403, b"Not allowed", "text/plain")
            from urllib.parse import unquote
            try:
                f = safe_photo(unquote(path[7:]))
            except ValueError:
                return self.send(404, b"Not found", "text/plain")
            with open(f, "rb") as fh:
                return self.send(200, fh.read(), "image/png" if f.lower().endswith(".png") else "image/jpeg")
        if path == "/":
            path = "/index.html"
        f = os.path.normpath(os.path.join(WEB, path.lstrip("/")))
        if not f.startswith(WEB) or not os.path.isfile(f):
            return self.send(404, b"Not found", "text/plain")
        with open(f, "rb") as fh:
            self.send(200, fh.read(), TYPES.get(os.path.splitext(f)[1], "application/octet-stream"))

    def do_POST(self):
        if urlparse(self.path).path.startswith("/api/"):
            return self.handle_api("POST")
        self.send(404, b"Not found", "text/plain")


def main():
    init()
    srv = ThreadingHTTPServer((os.environ.get("SHOP_BIND", "0.0.0.0"), PORT), Handler)
    url = "http://localhost:%d" % PORT
    print("")
    print("  Tool shop program is running.  البرنامج شغال")
    print("  Open: " + url)
    print("  Keep this window open. To stop, close this window.")
    print("")
    if "--no-browser" not in sys.argv:
        try:
            import webbrowser
            threading.Timer(1.0, lambda: webbrowser.open(url)).start()
        except Exception:
            pass
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
