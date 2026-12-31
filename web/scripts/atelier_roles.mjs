import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
export async function auditRoles(load, urban, dir) {
  const { roleGroup, visibleRoles, workshopEssentials } = await load('roleGroups');
  const { uses, cultures } = await load('catalogue');
  const { familyOf, isSite } = await load('../interiors/families');
  const { cultureRoles } = await load('../urbanEditOptions');
  const { cityRole, variantsFor } = await load('variants');
  const local = Object.entries(cultures).map(([id]) => [id, new Set(cultureRoles(id))]);
  const services = JSON.parse(readFileSync('../rust/crates/core/src/urban/services.json', 'utf8'));
  const rows = Object.entries(uses).map(([id, name]) => {
    const family = familyOf(id);
    const cities = local.filter(([, set]) => set.has(id)).map(([key]) => key);
    const forms = [...new Set(local.map(([key]) => cityRole(id, key) ?? ''))];
    const group = roleGroup(id);
    assert(
      group.every(member => Object.hasOwn(uses, member) && familyOf(member) === family && roleGroup(member)[0] === group[0]),
      id,
    );
    return { id, name, fr: services.labels[id] ?? name, group: group[0], family, site: isSite(family), cities, forms };
  });
  const comparable = rows.filter(r => r.forms.includes(r.id) && variantsFor(r.id, 'medina').some(v => v.id === 'mu.city'));
  const groups = new Map(),
    rejected = [];
  for (const { id } of comparable) {
    const samples = [];
    for (const culture of ['medina', 'european-organic', 'elven'])
      for (const [seed, width, depth, wealth] of [
        ['631', 36, 44, 0.55],
        ['147', 22, 28, 0.25],
        ['509', 50, 60, 0.85],
      ]) {
        try {
          const { parts } = JSON.parse(urban.urban_free_plot(JSON.stringify({ role: id, culture, width, depth, wealth, seed })));
          samples.push(parts.map(({ shape, massing }) => [shape, massing]));
        } catch {
          rejected.push({ id, culture, seed });
        }
      }
    if (samples.length !== 9) continue;
    const key = JSON.stringify(samples);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  const duplicates = [...groups.values()].filter(g => g.length > 1);
  const visible = visibleRoles(Object.keys(uses), new Set()).length;
  const declarations = [...Object.values(services.families).flat(), ...Object.values(services.cultureServices).flat(), ...services.harbour, ...services.rural, ...Object.values(services.isolated)];
  const sameRules = Object.values(Object.groupBy(declarations, ({ role, ...policy }) => JSON.stringify(Object.entries(policy).sort())))
    .map(g => [...new Set(g.map(r => r.role))])
    .filter(g => g.length > 1);
  const sameRulesAndVolume = sameRules.flatMap(rule => duplicates.map(ids => rule.filter(id => ids.includes(id)))).filter(g => g.length > 1);
  const counts = local.map(([, set]) => workshopEssentials(Object.keys(uses), set, 'dwelling').length);
  const stats = {
    declarations: declarations.length,
    sameRulesAndVolume: sameRulesAndVolume.length,
    essentials: [Math.min(...counts), Math.max(...counts)],
    roles: rows.length,
    visible,
    synonyms: rows.length - visible,
    groups: new Set(rows.filter(r => roleGroup(r.id).length > 1).map(r => r.group)).size,
    shared: duplicates.flat().length,
    cultures: local.length,
    families: new Set(rows.map(r => r.family)).size,
    sites: rows.filter(r => r.site).length,
    local: rows.filter(r => r.cities.length).length,
    comparable: comparable.length,
    complete: groups.size + duplicates.reduce((n, g) => n + g.length - 1, 0),
    rejected: rejected.length,
  };
  console.log(stats, 'identical volume groups', duplicates.length);
  const data = { stats, duplicates, rejected, sameRules, sameRulesAndVolume, rows };
  writeFileSync(dir + 'roles.json', JSON.stringify(data, null, 2));
  const html = readFileSync('scripts/atelier_roles.html', 'utf8');
  writeFileSync(
    dir + 'roles.html',
    html.replace('/*DATA*/', () => JSON.stringify(data).replaceAll('<', '\\u003c')),
  );
}
