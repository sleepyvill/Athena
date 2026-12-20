import { randomUUID } from 'node:crypto';
import { activityOf, activityLabels } from './learning.js';
import { gameTimer } from '../public/game-time.js';

export function matchesGame(app, names) {
  const name = app.toLowerCase().replace(/\.exe$/, '');
  return (
    /^(?:steam_app_\d+|robloxplayerbeta|minecraft|valorant-win64-shipping|cs2|dota2|gta5|rocketleague|overwatch|eldenring|terraria|league of legends|fortniteclient-win64-shipping|genshinimpact|r5apex|hl2)$/.test(
      name
    ) ||
    names
      .toLowerCase()
      .split(',')
      .some((t) => t.trim() && app.toLowerCase().includes(t.trim()))
  );
}

// One clock per PC. Only the category and elapsed time outlive a sample.
// Desktop and tab captions are read from their expiring slots, never copied into the profile.
export function createBreaks({
  profile,
  foreground,
  observe,
  endObservation,
  clock = () => new Date()
}) {
  const now = () => +clock();
  let views = () => ({}),
    generation = 0,
    interval,
    tick,
    pending,
    lastActive,
    current,
    sampledAt,
    notify,
    fallback,
    busy;
  let elapsed = 0;
  function reset() {
    clearTimeout(fallback);
    generation++;
    elapsed = lastActive = sampledAt = 0;
    pending = current = undefined;
    tick = gameTimer(profile().minutes);
    endObservation('apps');
  }
  reset();
  function status() {
    const fresh = now() - sampledAt < 45000 && now() >= sampledAt;
    if (pending && now() >= pending.expires) pending = undefined;
    return {
      enabled: profile().breaks,
      activity: fresh ? current || '' : '',
      elapsed: now() - lastActive < 300000 ? elapsed : 0,
      due: pending?.id
    };
  }
  function claim(id) {
    if (!id || status().due !== id) return {};
    clearTimeout(fallback);
    const { reply } = pending;
    pending = undefined;
    return { reply };
  }
  async function sample() {
    const p = profile();
    if (busy || !p.breaks) return;
    busy = true;
    const version = generation;
    const record = observe('apps');
    try {
      let app = '';
      try {
        app = await foreground();
      } catch {
        /* Screen-only desktops are supported too. */
      }
      if (version !== generation) return;
      const time = now();
      const { screen, camera } = views();
      const locked =
        /^(?:lockapp|loginwindow|logonui|hyprlock|swaylock|i3lock|kscreenlocker_greet|screensaver)(?:\.exe)?$/i.test(
          app
        );
      const gaming = !!app && matchesGame(app, p.games);
      const focused = gaming ? 'gaming' : activityOf(app, 'apps');
      record?.(locked ? '' : gaming ? 'athena-game' : app);
      const visible = activityOf(screen, 'screen');
      const category =
        focused && focused !== 'web' ? focused : visible || focused || activityOf(camera, 'camera');
      current = locked ? '' : activityLabels[category] || (app ? 'PC use' : '');
      sampledAt = time;
      const active = !locked && (p.gamesOnly ? category === 'gaming' : !!current);
      if (locked) pending = undefined;
      if (lastActive && (time - lastActive >= 300000 || time < lastActive)) {
        tick = gameTimer(p.minutes);
        pending = undefined;
      }
      if (active) lastActive = time;
      const { due, minutesPlayed } = tick(active, time);
      elapsed = minutesPlayed;
      if (due) {
        const duration = p.minutes + (p.minutes === 1 ? ' minute' : ' minutes');
        const line =
          category === 'gaming'
            ? 'Save your progress and take five before the next round.'
            : 'Time to look away from the screen and stretch for a few minutes.';
        pending = {
          id: randomUUID(),
          expires: time + 120000,
          reply: 'That’s ' + duration + (p.gamesOnly ? ' of gaming. ' : ' of activity. ') + line
        };
        // Give an open page the first opportunity to speak. A suspended or closed
        // tab must not prevent the desktop from showing a reminder.
        if (notify) {
          const due = pending;
          clearTimeout(fallback);
          fallback = setTimeout(async () => {
            if (!claim(due.id).reply) return;
            try {
              await notify();
            } catch {
              if (generation === version && !pending && now() < due.expires) pending = due;
            }
          }, 18000);
          fallback.unref();
        }
      }
    } finally {
      busy = false;
    }
  }
  function start(onMissed) {
    if (interval) return;
    notify = onMissed;
    const run = () => sample().catch(() => {});
    run();
    interval = setInterval(run, 10000);
    interval.unref();
  }
  return {
    sample,
    status,
    claim,
    start,
    reset,
    setViews(read) {
      views = read;
    },
    stop() {
      clearInterval(interval);
      interval = undefined;
      reset();
    }
  };
}
