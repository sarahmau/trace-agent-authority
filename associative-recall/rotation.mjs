// Keep every rank slot within its original match class, even for interleaved ties.
export function rotateTies(ranked, recent) {
  if (!recent?.size) return ranked;
  const pools = new Map();
  ranked.forEach((hit, index) => {
    const group = JSON.stringify([hit.terms, hit.score]);
    if (!pools.has(group)) pools.set(group, []);
    pools.get(group).push(index);
  });
  const ageRank = h => recent.get(h.id+'@'+h.rev) ?? -1;
  const out = ranked.slice();
  for (const slots of pools.values()) {
    const items = slots.map(i => ranked[i]).sort((a,b) => ageRank(a)-ageRank(b));
    slots.forEach((slot,i) => { out[slot] = items[i]; });
  }
  return out;
}
