# Sella una versión en index.html para que las gafas no usen módulos viejos de la caché.
# El importmap redirige cada js/**/*.js a ?v=<versión> (también las importaciones entre módulos)
# y la portada muestra la versión. Ejecutar antes de cada subida:  python tools/version.py
import json, pathlib, re, subprocess, time

raiz = pathlib.Path(__file__).resolve().parent.parent
html = raiz / 'index.html'
try:
    commit = subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], cwd=raiz, capture_output=True, text=True).stdout.strip()
except Exception:
    commit = ''
version = time.strftime('%d%m-%H%M') + (f'-{commit}' if commit else '')

s = html.read_text(encoding='utf-8')
m = re.search(r'<script type="importmap">(.*?)</script>', s, re.S)
mapa = json.loads(m.group(1))
imports = {k: v for k, v in mapa['imports'].items() if not k.startswith('./js/')}
for f in sorted((raiz / 'js').rglob('*.js')):
    rel = f.relative_to(raiz).as_posix()
    imports[f'./{rel}'] = f'./{rel}?v={version}'
mapa['imports'] = imports
s = s[:m.start(1)] + json.dumps(mapa, ensure_ascii=False, separators=(',', ':')) + s[m.end(1):]
s = re.sub(r'<p class="nota" id="version">[^<]*</p>', f'<p class="nota" id="version">versión {version}</p>', s)
html.write_text(s, encoding='utf-8')
print(version)
