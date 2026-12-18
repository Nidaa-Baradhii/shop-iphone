"""Runs the shop program (the same server.py as the computer) inside the iPhone's browser.
The data file lives in the browser's storage on the iPhone; it syncs with the computer through a helper page."""
import json
import os
import random
import sqlite3
import uuid

import server as S

S.local_ips = lambda: []
S.BACKUPS = os.path.join(S.DATA, "backups")


def _connect(path=S.DB):
    con = sqlite3.connect(path, timeout=10, check_same_thread=False, factory=S.ShopCon)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=DELETE")  # the browser's file system has no shared memory for WAL
    con.execute("PRAGMA foreign_keys=ON")
    return con


S.connect = _connect


def start():
    os.makedirs(S.DATA, exist_ok=True)
    if not os.path.exists(S.DEVICE_FILE):
        # numbers 9100000000.. so they never clash with the computer (1..) or the Android phone (block 1..90)
        dev = {"id": uuid.uuid4().hex[:12], "name": "iPhone", "base": random.randint(91, 99) * S.ID_RANGE}
        if not os.path.exists(S.DB):
            dev["fresh"] = True
        with open(S.DEVICE_FILE, "w") as f:
            json.dump(dev, f)
    S.init()
    return "ok"


def call(method, path, body, pin):
    try:
        b = json.loads(body) if body else {}
        res = S.api(method, path, b, {"X-Pin": pin} if pin else {})
        if isinstance(res, tuple):
            return json.dumps({"status": res[0], "data": res[1]}, ensure_ascii=False)
        return json.dumps({"status": 200, "data": res}, ensure_ascii=False)
    except PermissionError as e:
        return json.dumps({"status": 403, "data": {"error": str(e)}}, ensure_ascii=False)
    except ValueError as e:
        return json.dumps({"status": 400, "data": {"error": str(e)}}, ensure_ascii=False)
    except Exception as e:
        S.log("error on %s %s: %r" % (method, path, e))
        return json.dumps({"status": 500, "data": {"error": "Something went wrong. Nothing was saved. (%s)" % e}}, ensure_ascii=False)


def _key(con):
    return con.execute("SELECT value FROM settings WHERE key='sync_key'").fetchone()[0]


def take_copy(db_b64):
    return json.dumps(S.sync_clone_in({"db": db_b64}))


def sync_begin():
    con = S.connect()
    try:
        return json.dumps({"key": _key(con), "device": S.DEVICE["id"], "name": S.DEVICE["name"], "fresh": bool(S.DEVICE.get("fresh"))})
    finally:
        con.close()


def sync_push_body(hello_json):
    hello = json.loads(hello_json)
    con = S.connect()
    try:
        dev = hello["device"]
        with S.LOCK:
            mine, top = S.sync_changes(con, int(hello.get("recv_upto") or 0), dev)
            p = con.execute("SELECT recv_upto FROM sync_peers WHERE device=?", (dev,)).fetchone()
        return json.dumps({"key": _key(con), "device": S.DEVICE["id"], "name": S.DEVICE["name"], "changes": mine,
                           "top": top, "recv_upto": p[0] if p else 0}, ensure_ascii=False)
    finally:
        con.close()


def sync_finish(hello_json, res_json, addr, sent):
    hello, res = json.loads(hello_json), json.loads(res_json)
    con = S.connect()
    try:
        with S.LOCK, con:
            stats = S.sync_apply(con, res.get("changes") or [])
            con.execute("INSERT INTO sync_peers (device,name,recv_upto,addr,last) VALUES (?,?,?,?,?) ON CONFLICT(device) DO UPDATE SET name=excluded.name, recv_upto=excluded.recv_upto, addr=excluded.addr, last=excluded.last",
                        (hello["device"], res.get("name", ""), int(res.get("top") or 0), addr, S.now()))
    finally:
        con.close()
    S.backup("sync")
    return json.dumps({"ok": True, "other": res.get("name", ""), "sent": sent, "got": len(res.get("changes") or []),
                       "here": stats, "there": res.get("stats", {}), "version_other": hello.get("version")})
