const needs = ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free', 'Nut-free', 'Halal'];
const priority = { gap:0, thin:1, ok:2 };

export function compatibleTags(tags = []) {
  return new Set(tags.includes('Vegan') ? [...tags, 'Vegetarian', 'Dairy-free'] : tags);
}

export function computeCoverage(participants, slots) {
  return needs.map(need => {
    const guests = participants.filter(p => p.needs.includes(need)).length;
    const dishes = slots.filter(s => s.claim && compatibleTags(s.claim.tags).has(need));
    const mains = dishes.filter(s => s.category === 'main').length;
    const status = !dishes.length ? 'gap' : mains && dishes.length >= 2 ? 'ok' : 'thin';
    const message = status === 'gap' ? 'Nothing yet' : status === 'ok' ? 'Covered' : !mains ? `No ${need.toLowerCase()} main yet` : 'One more compatible dish would help';
    return { need, guests, dishes:dishes.length, mains, status, message };
  }).filter(row => row.guests).sort((a,b) => priority[a.status]-priority[b.status] || b.guests-a.guests || needs.indexOf(a.need)-needs.indexOf(b.need));
}

export function coverageHint(rows, category) {
  const top = rows.find(row => row.status !== 'ok');
  return top && (top.status === 'gap' || top.mains || category === 'main') ? `${top.need} would help` : '';
}
