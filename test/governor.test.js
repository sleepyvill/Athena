import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernor } from '../src/governor.js';

test('governor: quiet hours, urgency bypass and min gap', () => {
  let now = new Date(2026, 11, 27, 23, 0);
  const db = {};
  const g = createGovernor({ db, clock: () => now });
  const quiet = g.allow({ category: 'insight', urgency: 1 });
  assert.equal(quiet.allow, false);
  assert.equal(quiet.reason, 'quiet');
  assert.equal(g.allow({ category: 'reminder', urgency: 2 }).allow, true);
  assert.equal(g.allow({ category: 'alert', urgency: 3 }).allow, true, 'critical bypasses quiet');
  now = new Date(2026, 11, 28, 9, 0);
  const first = g.allow({ category: 'insight', urgency: 1 });
  assert.equal(first.allow, true);
  const gap = g.allow({ category: 'suggestion', urgency: 1 });
  assert.equal(gap.allow, false);
  assert.equal(gap.reason, 'gap');
  now = new Date(2026, 11, 28, 9, 12);
  assert.equal(g.allow({ category: 'insight', urgency: 1 }).allow, true);
});

test('governor: daily budget and three ignore auto-mute', () => {
  let now = new Date(2026, 11, 28, 10, 0);
  const db = {};
  const g = createGovernor({ db, clock: () => now });
  g.configure({ budget: { greeting: 1, insight: 1 } });
  const one = g.allow({ category: 'greeting', urgency: 1 });
  assert.equal(one.allow, true);
  now = new Date(2026, 11, 28, 10, 20);
  const two = g.allow({ category: 'greeting', urgency: 1 });
  assert.equal(two.allow, false);
  assert.equal(two.reason, 'budget');
  // Three consecutive ignored insights mute the category for 24h.
  for (let i = 0; i < 3; i++) {
    g.configure({ budget: { insight: 10 }, minGapMin: 0 });
    now = new Date(2026, 11, 28, 11 + i, 0);
    const r = g.allow({ category: 'insight', urgency: 1 });
    assert.equal(r.allow, true);
    assert.equal(g.record(r.id, 'ignored').muted, i === 2);
  }
  const muted = g.allow({ category: 'insight', urgency: 1 });
  assert.equal(muted.allow, false);
  assert.equal(muted.reason, 'muted');
  now = new Date(2026, 11, 29, 11, 30);
  assert.equal(g.configure({ unmute: 'insight' }).mutedUntil.insight, undefined);
  assert.equal(g.allow({ category: 'insight', urgency: 1 }).allow, true);
});

test('governor: configure validation and state', () => {
  const db = {};
  const g = createGovernor({ db, clock: () => new Date(2026, 11, 28, 12, 0) });
  assert.throws(() => g.configure({ quietStart: '25:00' }), /HH:MM/);
  assert.throws(() => g.configure({ minGapMin: -1 }), /minGapMin/);
  const s = g.configure({ quietStart: '23:00', quietEnd: '06:30', enabled: true });
  assert.equal(s.quietStart, '23:00');
  assert.equal(s.quietEnd, '06:30');
  const ok = g.allow({ category: 'insight' });
  g.record(ok.id, 'accepted');
  const st = g.state();
  assert.equal(st.today.insight.shown, 1);
  assert.equal(st.today.insight.accepted, 1);
  assert.equal(g.record('missing', 'ignored'), null);
  assert.throws(() => g.record(ok.id, 'weird'), /Unknown outcome/);
});
