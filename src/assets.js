// Asset index for the public directory: rescans when the directory changes or a
// requested file disappears, so newly added public files never 404 on a running host.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function createAssetIndex(publicDir, extras = {}) {
  let map = new Map();
  let signature;
  function scan() {
    let names = [];
    try {
      names = readdirSync(publicDir)
        .filter((name) => !name.startsWith('.'))
        .sort();
    } catch {
      names = [];
    }
    const nextSignature = names.join('|');
    if (nextSignature === signature) return false;
    signature = nextSignature;
    map = new Map();
    for (const name of names) {
      const file = join(publicDir, name);
      try {
        if (statSync(file).isFile()) map.set('/' + name, file);
      } catch {}
    }
    for (const [path, file] of Object.entries(extras)) map.set(path, file);
    return true;
  }
  scan();
  return {
    refresh: scan,
    get(path) {
      let file = map.get(path);
      if (file && existsSync(file)) return file;
      scan();
      file = map.get(path);
      return file && existsSync(file) ? file : undefined;
    },
    has(path) {
      return Boolean(this.get(path));
    },
    entries: () => [...map.entries()],
    size: () => map.size
  };
}
