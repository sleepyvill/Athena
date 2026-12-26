// Action receipts: local audit summary and export with content hash.
import { createHash } from 'node:crypto';

export function summarizeReceipts(db) {
  const list = Array.isArray(db.receipts) ? db.receipts : [];
  const summary = {
    total: list.length,
    ok: 0,
    failed: 0,
    bySource: {},
    byScope: {},
    verified: { confirmed: 0, accepted: 0, failed: 0, blocked: 0 }
  };
  for (const r of list) {
    if (r.ok) summary.ok++;
    else summary.failed++;
    const source = String(r.source || 'unknown');
    const scope = String(r.scope || 'unknown');
    summary.bySource[source] = (summary.bySource[source] || 0) + 1;
    summary.byScope[scope] = (summary.byScope[scope] || 0) + 1;
    const verdict = String(r.verified || (r.ok ? 'accepted' : 'failed'));
    summary.verified[verdict] = (summary.verified[verdict] || 0) + 1;
  }
  return summary;
}

export function exportReceipts(db, { format = 'ndjson', clock = () => new Date() } = {}) {
  const list = Array.isArray(db.receipts) ? db.receipts : [];
  const clean = list.map((r) => ({
    id: r.id,
    at: r.at,
    source: r.source || 'unknown',
    scope: r.scope || 'host',
    label: String(r.label || '').slice(0, 200),
    ok: Boolean(r.ok),
    verified: r.verified || (r.ok ? 'accepted' : 'failed'),
    ...(r.detail ? { detail: String(r.detail).slice(0, 300) } : {})
  }));
  const data =
    format === 'json'
      ? JSON.stringify({ exportedAt: new Date(+clock()).toISOString(), count: clean.length, receipts: clean }, null, 2) + '\n'
      : clean.map((r) => JSON.stringify(r)).join('\n') + (clean.length ? '\n' : '');
  const sha256 = createHash('sha256').update(data).digest('hex');
  const day = new Date(+clock()).toISOString().slice(0, 10);
  return {
    count: clean.length,
    format: format === 'json' ? 'json' : 'ndjson',
    sha256,
    filename: 'athena-receipts-' + day + (format === 'json' ? '.json' : '.ndjson'),
    data
  };
}

export function formatReceiptsSummary(summary) {
  if (!summary.total) return 'No action receipts yet.';
  const topScopes = Object.entries(summary.byScope)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => k + ' ×' + v)
    .join(', ');
  return (
    summary.total +
    ' action' +
    (summary.total === 1 ? '' : 's') +
    ': ' +
    summary.ok +
    ' ok, ' +
    summary.failed +
    ' failed' +
    (topScopes ? '; top scopes: ' + topScopes : '') +
    '.'
  );
}
