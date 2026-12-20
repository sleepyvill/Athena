import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { root } from '../src/paths.js';

if (process.platform !== 'linux') throw new Error('This launcher is for Linux.');
const apps = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'applications');
mkdirSync(apps, { recursive: true });
const file = join(apps, 'athena-local.desktop');
if (existsSync(file) && !readFileSync(file, 'utf8').includes('X-Athena-Local=true'))
  throw new Error('Another launcher uses this filename.');
const quote = (value) => '"' + value.replaceAll('%', '%%').replace(/["$\x60\\]/g, '\\\\$&') + '"';
writeFileSync(
  file,
  `[Desktop Entry]
Type=Application
Name=Athena
Comment=Talk to your local voice assistant
Path=${root}
Icon=${join(root, 'public/icon-512.png')}
Exec=${quote(process.execPath)} ${quote(join(root, 'src/server.js'))} --open
Terminal=false
Categories=Utility;
X-Athena-Local=true
`
);
console.log('Installed', file);
