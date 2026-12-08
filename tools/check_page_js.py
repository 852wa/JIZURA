"""Syntax-check the inline scripts of built HTML pages with node.
usage: python3 tools/check_page_js.py [page.html ...]   (no args = all built editions)"""
import os, re, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); os.chdir(ROOT)
from app import i18n

pages = sys.argv[1:] or [(f + '/' if f else '') + 'index.html' for _, f, _, _ in i18n.EDITIONS]
all_ok = True
for page in pages:
    if not os.path.exists(page):
        all_ok = False
        print(f'{page}: MISSING (run python3 build.py first)')
        continue
    html = open(page, encoding='utf-8').read()
    ok = True
    for i, sc in enumerate(re.findall(r'<script>(.*?)</script>', html, re.S)):
        with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
            f.write(sc); fn = f.name
        r = subprocess.run(['node', '--check', fn], capture_output=True, text=True)
        os.unlink(fn)
        if r.returncode:
            ok = False; all_ok = False
            print(page, 'script', i, r.stderr[:800])
    print(f'{page}: JS OK' if ok else f'{page}: JS ERRORS')
sys.exit(0 if all_ok else 1)
