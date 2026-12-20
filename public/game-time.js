// Only count continuous pairs of matching observations. Ignore suspended browser gaps.
export function gameTimer(minutes) {
  let elapsed = 0,
    last = 0;
  return (gaming, now = Date.now()) => {
    if (gaming && last && now > last && now - last < 60000) elapsed += now - last;
    last = gaming ? now : 0;
    const due = elapsed >= minutes * 60000;
    if (due) elapsed = 0;
    return { due, minutesPlayed: Math.floor(elapsed / 60000) };
  };
}
