// Pallas energy & mood: a visible, mechanical reason for Pallas to speak less or nap.
// Drains on proactive utterances, recovers with quiet time, lifts when the user talks.
const MAX = 100;
const MIN_SPEAK = 25;
const PROACTIVE_COST = 8;
const CHAT_GAIN = 4;

export function moodOf(energy) {
  if (energy >= 70) return 'bright';
  if (energy >= 45) return 'calm';
  if (energy >= MIN_SPEAK) return 'restless';
  return 'drowsy';
}

export function createPallas({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.pallas ??= { energy: MAX, interactions: 0, lastTick: +clock(), lastProactive: 0 });
  if (!Number.isFinite(data.energy)) data.energy = MAX;
  if (!Number.isFinite(data.lastTick)) data.lastTick = +clock();

  function recover(now) {
    const minutes = Math.max(0, (now - data.lastTick) / 60000);
    if (minutes < 1) return false;
    // One point back every two quiet minutes, capped at 100.
    const gain = Math.floor(minutes / 2);
    const next = Math.min(MAX, data.energy + gain);
    const changed = next !== data.energy || now - data.lastTick >= 120000;
    data.energy = next;
    data.lastTick = now;
    return changed;
  }
  function snapshot() {
    const now = +clock();
    const minutes = Math.max(0, (now - data.lastTick) / 60000);
    const energy = Math.min(MAX, data.energy + Math.floor(minutes / 2));
    return { energy, mood: moodOf(energy), interactions: data.interactions, canSpeak: energy >= MIN_SPEAK };
  }
  return {
    state: snapshot,
    interaction() {
      const now = +clock();
      recover(now);
      data.energy = Math.min(MAX, data.energy + CHAT_GAIN);
      data.interactions++;
      data.lastTick = now;
      save();
      return snapshot();
    },
    proactive() {
      const now = +clock();
      recover(now);
      data.energy = Math.max(0, data.energy - PROACTIVE_COST);
      data.lastProactive = now;
      data.lastTick = now;
      save();
      return snapshot();
    },
    gate() {
      const s = snapshot();
      return { allow: s.energy >= MIN_SPEAK, energy: s.energy, mood: s.mood };
    }
  };
}
