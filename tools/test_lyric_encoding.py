#!/usr/bin/env python3
"""Lyric files in UTF-8, Shift_JIS and GBK / GB18030 must all be read without mojibake (needs node)."""
import base64
import json
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
ZH = '[00:12.34]月亮代表我的心\n[00:15.00]你问我爱你有多深，我爱你有几分'
JA = '[00:12.34]夜明けの空に、君を探す\n[00:15.00]カタカナと漢字「まじり」の歌詞'
CASES = [
    ('zh', ZH, ['utf-8', 'utf-8-sig', 'gbk', 'gb18030']),
    ('zh short', '[00:01.00]爱', ['utf-8', 'gbk']),
    ('zh one line', '晚安', ['gbk']),
    ('zh with rare characters', '[00:01.00]徘徊在寂寞的街头，憔悴的蝴蝶', ['gbk']),
    ('zh with latin', '[ti:Hello]\n[ar:周杰伦]\n[00:01.00]Hello 你好 baby', ['gbk']),
    ('zh traditional in gbk', '[00:01.00]愛你一萬年，永遠不會變', ['gbk']),
    ('ja song in gbk', '[00:01.00]君の名は。さくら', ['gbk']),
    ('zh srt', '1\r\n00:00:01,000 --> 00:00:03,000\r\n海阔天空\r\n', ['gbk']),
    ('ja', JA, ['utf-8', 'cp932']),
    ('ja kanji only', '[00:01.00]花鳥風月\n[00:02.00]東京', ['cp932']),
    ('ja kanji short', '永遠', ['cp932']),
    ('ja kana short', 'さくら', ['cp932']),
    ('ja half-width kana', '[00:01.00]ﾊﾛｰ ﾜｰﾙﾄﾞ\n[00:02.00]君に届け、この歌', ['cp932']),
    ('ja half-width kana only', 'ｱｲｳ', ['cp932']),
    ('ascii', '[00:01.00]Hello', ['ascii']),
]
rows = [{'name': f'{n} / {enc}', 'want': t, 'b64': base64.b64encode(t.encode(enc)).decode()} for n, t, encs in CASES for enc in encs]
JS = r'''
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(process.argv[1], 'utf8');
const a = src.indexOf('J.guessLyricEncoding ='), b = src.indexOf('};', src.indexOf('J.decodeLyricBytes =')) + 2;
const J = {}; vm.runInNewContext(src.slice(a, b), { J, TextDecoder, Uint8Array });
let bad = 0;
for (const r of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  const got = J.decodeLyricBytes(Uint8Array.from(Buffer.from(r.b64, 'base64')));
  if (got !== r.want) { bad++; console.log('FAIL', r.name, JSON.stringify(got)); } else console.log('ok  ', r.name);
}
process.exit(bad ? 1 : 0);
'''
p = subprocess.run(['node', '-e', JS, str(ROOT / 'src' / '11_export.js')], input=json.dumps(rows), text=True, encoding='utf-8')
raise SystemExit(p.returncode)
