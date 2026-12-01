// Today's totals from /calls/history rows - UTC day, matching the server's endedAtDate.
export function todayCallStats(calls) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = calls.filter(c => (c.endedAtDate || (c.endedAt || '').slice(0, 10)) === today);
  
  return {
    calls: rows.length,
    minutes: rows.reduce((sum, c) => sum + Math.floor((c.durationSeconds || c.duration || 0) / 60), 0),
    earnedPaise: rows.reduce((sum, c) => sum + (c.earningPaise || 0), 0),
  };
}