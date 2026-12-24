#!/usr/bin/env python3
"""Builds index.html (one self-contained page) from the files in src/ and vendor/.

    python3 src/build.py "0.9.1 (2026-12-10)"
"""
import base64, datetime, gzip, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
version = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().isoformat()

core = read("src", "core.js")
core = core[: core.index('if (typeof module !== "undefined")')]          # the tail only exports for tests under Node
ui, css, body = read("src", "ui.js"), read("src", "style.css"), read("src", "body.html")
glue = read("vendor", "libredwg-web.js").replace("export default createModule;", "window.__dwgFactory = createModule;")
assert "</script" not in glue and "window.__dwgFactory" in glue
wasm = base64.b64encode(gzip.compress(open(os.path.join(ROOT, "vendor", "libredwg-web.wasm"), "rb").read(), 9, mtime=0)).decode()

html = f"""<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>מתכנן חימום תת־רצפתי</title>
<meta name="claude:search" content="מתכנן חימום תת־רצפתי: כלי לתכנון מערכת חימום רצפתי מבוססת מים על תוכנית בית מקובץ DWG, DXF או PDF. מזהים חדרים, ממקמים סעפת, פורסים מעגלי Bypass ומעגלי חדרים על רשת של 5 ס״מ, ובודקים אורכים, ספיקות וכתב כמויות. המסך מציג שרטוט קומה עם צנרת צבעונית ולוח צד בשבעה שלבים. Underfloor heating (UFH) loop layout planner, hydronic radiant floor design tool.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Hebrew:wght@400;500;600&display=swap">
<style>
{css}
</style>
</head>
<body>
{body}
<script type="application/json" id="sample"></script>
<script type="text/plain" id="dwgwasm">{wasm}</script>
<script type="module">
{glue}
</script>
<script>
"use strict";
const WEB = true, APP_VERSION = "{version}";
{core}
{ui}
</script>
</body>
</html>
"""
open(os.path.join(ROOT, "index.html"), "w", encoding="utf-8").write(html)
print("index.html", len(html.encode()), "bytes, version", version)
