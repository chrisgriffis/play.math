#!/usr/bin/env python3
"""Stamp every thumbs/NAME.jpg reference (and the og.jpg share image) in site/index.html with ?v=<content hash>.
Thumbnails are cached for a week, so a changed image needs a new URL to show up.
Run after replacing any thumbnail; a BVT test fails if a stamp is stale."""
import hashlib, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent / 'site'
html = root / 'index.html'
s = html.read_text()
def stamp(m):
    name = m.group(1)
    h = hashlib.sha1((root / 'thumbs' / name).read_bytes()).hexdigest()[:10]
    return f'thumbs/{name}?v={h}'
s2 = re.sub(r'thumbs/([a-z0-9_-]+\.jpg)(?:\?v=[0-9a-f]+)?', stamp, s)
html.write_text(s2)
og_h = hashlib.sha1((root / 'og.jpg').read_bytes()).hexdigest()[:10]
s2 = re.sub(r'(?<![\w/])og\.jpg(?:\?v=[0-9a-f]+)?|(?<=chrisgriffis\.co/)og\.jpg(?:\?v=[0-9a-f]+)?', f'og.jpg?v={og_h}', s2)
html.write_text(s2)
print('stamped', len(re.findall(r'thumbs/[a-z0-9_-]+\.jpg\?v=', s2)), 'thumbnail references')
