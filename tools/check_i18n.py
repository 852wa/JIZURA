"""Check translation modules (and English): every English glossary key is translated and no Japanese is left on the page.
usage: python3 tools/check_i18n.py [all|en|zh-Hant|zh-Hans|ko|id|vi]"""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); os.chdir(ROOT)
from app import english as E, i18n

ALIASES = {'zh-hant': 'zh-Hant', 'zh-hans': 'zh-Hans'}
ALL_CODES = ['en', 'zh-Hant', 'zh-Hans', 'ko', 'id', 'vi']
args = sys.argv[1:]
codes = ALL_CODES if not args or args == ['all'] else [ALIASES.get(a.lower(), a) for a in args]

kana = re.compile(r'[぀-ヿ]')
han = re.compile(r'[㐀-鿿]')
allowed = {'字面', '日本語', '繁體中文', '简体中文', '태'}
read = lambda p: open(p, encoding='utf-8').read()

def strip_comments(text):
    text = re.sub(r'/\*.*?\*/', lambda m: '\n' * m.group(0).count('\n'), text, flags=re.S)
    return text

def check_code(code):
    bad = 0
    if code == 'en':
        loc_body = E.localize_body
        loc_js = E.localize_js
    else:
        m = i18n.module(code)
        if m is None:
            print(f'{code}: unknown edition (choose from {", ".join(ALL_CODES)})')
            return 1
        for sec in ('BODY', 'UI', 'EXPORT'):
            miss = [k for k in getattr(E, sec) if k not in getattr(m, sec)]
            if miss:
                bad += len(miss)
                print(code, sec, 'missing', len(miss), miss[:10])
        for k in ('STYLES', 'MOODS', 'SAMPLE', 'TITLE', 'DESCRIPTION'):
            if not getattr(m, k, None):
                bad += 1
                print(code, 'missing', k)
        loc_body = lambda s: i18n.localize_body(code, s)
        loc_js = lambda s, fn: i18n.localize_js(code, s, fn)

    def left(text, name):
        nonlocal bad
        cleaned = strip_comments(text)
        for i, l in enumerate(cleaned.split('\n')):
            l2 = re.sub(r'//.*$', '', l)
            l3 = l2
            for a in allowed:
                l3 = l3.replace(a, '')
            l3 = l3.replace('/bold|太|black', '')           # font weight guess regex
            hit = kana.search(l3) or (code not in ('zh-Hant', 'zh-Hans') and han.search(l3))
            if hit:
                bad += 1
                print(code, name, i + 1, l2.strip()[:160])

    left(loc_body(read('app/body.html')), 'body')
    left(loc_js(read('src/12_ui.js'), 'src/12_ui.js'), '12_ui')
    left(loc_js(read('src/11_export.js'), 'src/11_export.js'), '11_export')
    print(f'{code}: OK' if not bad else f'{code}: {bad} problems')
    return bad

total_bad = sum(check_code(c) for c in codes)
sys.exit(1 if total_bad else 0)
