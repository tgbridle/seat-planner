// A plan described by names only (no ids), so a plan saved by an old version
// can be compared with the same plan opened in today's app. It runs inside
// the page, on any version: page.evaluate(`(${DESCRIBE_PLAN})(store.plan)`).
const DESCRIBE_PLAN = `(p) => {
  const all = p.tables.flatMap(t => t.seats || []).concat(p.unseated || []).filter(Boolean);
  const name = id => (all.find(g => g.id === id) || {}).name;
  const notes = list => Object.fromEntries(list.filter(g => g && g.note).map(g => [g.name, g.note]));
  return {
    eventName: p.eventName,
    tables: p.tables.map(t => ({
      name: t.name,
      shape: t.shape || 'rect',
      seats: (t.seats || []).map(g => (g ? g.name : null)),
      notes: notes(t.seats || []),
      ends: t.ends || null,
    })),
    unseated: (p.unseated || []).map(g => g.name),
    unseatedNotes: notes(p.unseated || []),
    venueCapacity: p.venueCapacity ?? null,
    rules: (p.rules || []).map(r => ({ type: r.type, a: name(r.a), b: name(r.b) })),
  };
}`;

module.exports = { DESCRIBE_PLAN };
