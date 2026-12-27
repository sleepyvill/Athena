// Owner-only host feature operations extracted from hub.js (phase 1): receipts, clipboard,
// timeline, docs, aliases, vault, focus, dnd, letters, watchwords, almanac, memory search,
// pallas energy and acorns. Each returns undefined when the op is not handled here.
import { randomUUID } from 'node:crypto';
import { check, InputError } from './devices.js';
import { summarizeReceipts, exportReceipts } from './receipts.js';
import { ingestFolder } from './docs.js';
import { discoverEntities } from './ha.js';
import { searchMemory } from './memorysearch.js';
import { buildSettingsSnapshot, validateSnapshot } from './snapshot.js';

export function createHostOps({
  db,
  save,
  clock,
  state,
  capture,
  clipboard,
  aliases,
  groups,
  vault,
  letters,
  acorns,
  watchwords,
  governor,
  pallas,
  almanac,
  checkAlmanac,
  skills,
  routines,
  applyProfile,
  selfCheck
}) {
  const nowMs = () => (clock ? +clock() : Date.now());
  return {
    async handle(id, op, body) {
      if (op === 'receipts') {
        if (body.action === 'summary') return summarizeReceipts(db);
        if (body.action === 'export')
          return exportReceipts(db, {
            format: body.format === 'json' ? 'json' : 'ndjson',
            clock: clock ? () => clock() : () => new Date()
          });
        return { receipts: db.receipts.slice(-50), summary: summarizeReceipts(db) };
      }
      if (op === 'snapshot') {
        if (body.action === 'export') {
          return {
            snapshot: buildSettingsSnapshot({
              db,
              aliases,
              groups,
              watchwords,
              skills: typeof skills === 'function' ? skills() : [],
              routines: Array.isArray(routines) ? routines : [],
              clock: clock ? () => clock() : () => new Date()
            })
          };
        }
        if (body.action === 'import') {
          let parsed;
          try {
            parsed = validateSnapshot(body.snapshot);
          } catch (e) {
            throw new InputError(e.message || 'Invalid settings snapshot.');
          }
          const skipped = ['devices', 'groups', 'routines', 'model', 'secrets'];
          if (body.dryRun === true) return { preview: { counts: parsed.counts, skipped }, imported: false };
          const now = nowMs();
          if (typeof applyProfile === 'function') applyProfile(parsed.profile);
          else db.profile = parsed.profile;
          db.aliases = parsed.aliases
            .map((a) => ({ id: randomUUID(), from: a.from, to: a.to, created: now }))
            .sort((a, b) => b.from.length - a.from.length);
          db.watchwords ??= { items: [], hits: [] };
          db.watchwords.items = parsed.watchwords.map((keyword) => ({
            id: randomUUID(),
            keyword,
            created: now,
            firedAt: 0
          }));
          if (!Array.isArray(db.watchwords.hits)) db.watchwords.hits = [];
          db.skillPermissions = { ...parsed.skillPermissions };
          save();
          return { imported: true, counts: parsed.counts, skipped, state: state(id) };
        }
        throw new InputError('Unknown snapshot action.');
      }
      if (op === 'selfcheck') {
        if (body.action !== 'run') throw new InputError('Unknown selfcheck action.');
        return { report: typeof selfCheck === 'function' ? selfCheck() : null };
      }
      if (op === 'clipboard') {
        if (body.action === 'list' || body.action === 'search')
          return {
            items: clipboard.list(body.action === 'search' ? body.q : ''),
            enabled: db.profile.clipboardHistory === true
          };
        if (body.action === 'clear') {
          clipboard.clear();
          return { items: [] };
        }
        throw new InputError('Unknown clipboard action.');
      }
      if (op === 'timeline') {
        if (body.action === 'recent')
          return { items: capture().timelineRecent({ since: Number(body.since) || 0, limit: body.limit || 20 }) };
        if (body.action === 'search')
          return { items: capture().timelineSearch(body.q, { limit: body.limit || 20 }) };
        if (body.action === 'clear') return { cleared: capture().timelineClear() };
        throw new InputError('Unknown timeline action.');
      }
      if (op === 'docs') {
        if (body.action === 'import') {
          const report = await ingestFolder(body.path, { capture: capture(), space: 'shared' }).catch((e) => {
            throw new InputError(e.message || 'Import failed.');
          });
          save();
          return { ...report, inbox: capture().count({ space: 'shared' }) };
        }
        throw new InputError('Unknown docs action.');
      }
      if (op === 'ha') {
        if (body.action !== 'discover') throw new InputError('Unknown ha action.');
        const entities = await discoverEntities({ url: body.url, token: body.token }).catch((e) => {
          throw new InputError(e.message || 'Home Assistant discovery failed.');
        });
        return { entities };
      }
      if (op === 'aliases') {
        try {
          if (body.action === 'add') return { item: aliases.add(body.from, body.to), state: state(id) };
          if (body.action === 'remove') {
            if (body.id) aliases.remove(body.id);
            else aliases.removeByFrom(body.from || '');
            return state(id);
          }
          if (body.action === 'clear') {
            aliases.clear();
            return state(id);
          }
        } catch (e) {
          throw new InputError(e.message || 'Alias request failed.');
        }
        return { aliases: aliases.list() };
      }
      if (op === 'vault') {
        if (body.action === 'setPath') {
          const path = (() => {
            try {
              return vault.setPath(body.path);
            } catch (e) {
              throw new InputError(e.message || 'Invalid vault path.');
            }
          })();
          return { path, auto: vault.isAuto(), state: state(id) };
        }
        if (body.action === 'setAuto') {
          try {
            vault.setAuto(body.enabled === true);
          } catch (e) {
            throw new InputError(e.message || 'Set a vault folder path first.');
          }
          return { path: vault.getPath(), auto: vault.isAuto(), state: state(id) };
        }
        if (body.action === 'auto') return vault.autoMirror(clock ? clock() : new Date());
        if (body.action === 'export') {
          try {
            return vault.exportNow();
          } catch (e) {
            throw new InputError(e.message || 'Vault export failed.');
          }
        }
        return { path: vault.getPath(), auto: vault.isAuto() };
      }
      if (op === 'focus') {
        const receipts = db.focusReceipts || [];
        if (body.action === 'list') return { receipts: [...receipts].reverse() };
        return { receipt: receipts[receipts.length - 1] || null };
      }
      if (op === 'dnd') {
        const now = nowMs();
        if (body.action === 'on') {
          const minutes = Number(body.minutes ?? 60);
          check(Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440, 'Quiet mode can last from 1 minute to 24 hours.');
          db.dndUntil = now + Math.round(minutes) * 60000;
          save();
        } else if (body.action === 'off') {
          db.dndUntil = 0;
          save();
        }
        const until = Number(db.dndUntil) || 0;
        return { active: until > now, until: until > now ? until : 0 };
      }
      if (op === 'letters') {
        if (body.action === 'write')
          return { entry: letters.write({ date: body.date ? new Date(body.date) : undefined, force: body.force === true }) };
        if (body.action === 'remove') {
          letters.remove(body.id);
          return state(id);
        }
        if (body.action === 'list') return { letters: letters.list({ limit: body.limit || 12 }) };
        return { letter: letters.latest(), letters: letters.list({ limit: 12 }) };
      }
      if (op === 'watchwords') {
        if (body.action === 'add') return { item: watchwords.add(body.keyword), state: state(id) };
        if (body.action === 'remove') {
          const word = (db.watchwords?.items || []).find((w) => w.id === body.id);
          if (word) watchwords.remove(word.id);
          return state(id);
        }
        if (body.action === 'clear') {
          watchwords.clear();
          return state(id);
        }
        return { items: watchwords.list(), hits: watchwords.hits({ limit: 20 }) };
      }
      if (op === 'almanac') {
        if (body.action === 'clear') {
          almanac.clear();
          return state(id);
        }
        if (body.action === 'poll') return { created: await checkAlmanac(), notes: almanac.list({ limit: 5 }) };
        return { notes: almanac.list({ limit: 20 }), ...almanac.state() };
      }
      if (op === 'memorySearch') {
        return { results: searchMemory(db, String(body.q || ''), { limit: body.limit || 10 }) };
      }
      if (op === 'pallas') {
        if (body.action === 'interact') return pallas.interaction();
        if (body.action === 'proactive') return pallas.proactive();
        return pallas.state();
      }
      if (op === 'acorns') {
        if (body.action === 'bury') {
          const condition =
            body.condition ||
            (body.days !== undefined ? { type: 'days', days: Number(body.days) } : { type: 'days', days: 1 });
          return { acorn: acorns.bury(String(body.text || ''), condition) };
        }
        if (body.action === 'dig') return acorns.dig(body.id);
        if (body.action === 'due') return { released: acorns.due() };
        if (body.action === 'phrase') return { released: acorns.phrase(String(body.text || '')) };
        if (body.action === 'checkLoops') return { released: acorns.checkLoops() };
        if (body.action === 'remove') {
          acorns.remove(body.id);
          return state(id);
        }
        return { acorns: acorns.list() };
      }
      if (op === 'proactive') {
        if (body.action === 'configure') return governor.configure(body);
        if (body.action === 'outcome') return governor.record(body.id, body.outcome);
        return governor.state();
      }
      return undefined;
    }
  };
}
