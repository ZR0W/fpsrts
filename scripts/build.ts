// Builds the page into dist/: strips the types from client/ and shared/, and copies three.js and the fonts next to them.
// No bundler: browsers load the modules directly, and the game never fetches anything from the internet.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';

const root = join(import.meta.dirname, '..'), dist = join(root, 'dist'), three = join(root, 'node_modules/three'), fonts = join(root, 'node_modules/@fontsource/chakra-petch/files');
const out = new Map<string, string | Buffer>(), IMPORT = /(\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\2/g;

/** point an import at the file the browser will load */
function link(from: string, spec: string) {
  const to = spec === 'three' ? 'vendor/three.module.js' : spec.startsWith('three/addons/') ? `vendor/addons/${spec.slice(13)}` : spec.startsWith('.') ? join(dirname(from), spec).split(sep).join('/').replace(/\.ts$/, '.js') : null;
  if (!to) throw new Error(`${from}: cannot use "${spec}" in the browser`);
  if (to.startsWith('vendor/addons/')) addon(to);
  const r = relative(dirname(from), to).split(sep).join('/'); return r.startsWith('.') ? r : `./${r}`;
}
const relink = (name: string, code: string) => code.replace(IMPORT, (_m, a: string, q: string, spec: string) => `${a}${q}${link(name, spec)}${q}`);
function addon(name: string) { if (out.has(name)) return; out.set(name, ''); out.set(name, relink(name, readFileSync(join(three, 'examples/jsm', name.slice('vendor/addons/'.length)), 'utf8'))); }
function sources(dir: string) {
  for (const n of readdirSync(join(root, dir))) {
    const f = `${dir}/${n}`; if (statSync(join(root, f)).isDirectory()) sources(f);
    else if (n.endsWith('.ts')) out.set(f.replace(/\.ts$/, '.js'), relink(f, stripTypeScriptTypes(readFileSync(join(root, f), 'utf8'))));
  }
}

process.removeAllListeners('warning'); process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
sources('client'); sources('shared');
for (const f of ['three.module.js', 'three.core.js']) out.set(`vendor/${f}`, readFileSync(join(three, 'build', f)));
const faces = [500, 700].map(w => { const f = `chakra-petch-latin-${w}-normal.woff2`; out.set(`client/${f}`, readFileSync(join(fonts, f))); return `@font-face{font-family:"Chakra Petch";font-weight:${w};font-display:swap;src:url("./${f}") format("woff2")}`; });
out.set('client/style.css', `${faces.join('\n')}\n${readFileSync(join(root, 'client/style.css'), 'utf8')}`);

// images, models and sounds go in client/public; the page finds them with fileUrl()
function assets(dir: string) { for (const n of readdirSync(join(root, 'client/public', dir))) { const f = dir ? `${dir}/${n}` : n, at = join(root, 'client/public', f); if (statSync(at).isDirectory()) assets(f); else out.set(`files/${f}`, readFileSync(at)); } }
if (existsSync(join(root, 'client/public'))) assets('');

// everything sits under a folder named after its contents, so browsers can cache it for good and still notice a new build
const hash = createHash('sha256'); for (const [n, b] of [...out].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(n).update(b);
const base = `assets/${hash.digest('hex').slice(0, 12)}`;
rmSync(dist, { recursive: true, force: true });
for (const [n, b] of out) { const f = join(dist, base, n); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b); }
writeFileSync(join(dist, 'index.html'), readFileSync(join(root, 'client/index.html'), 'utf8').replace('./main.ts', `/${base}/client/main.js`).replace('./style.css', `/${base}/client/style.css`));
console.log(`Built ${out.size} files into dist/`);
