/**
 * Writes the "Every setting" part of docs/MANUAL.md from the settings panel of the app itself: its tabs, its groups, the
 * name of each setting and the sentence that explains it. Run it after a change of the settings, with the page served:
 *   node scripts/manual_parameters.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hunt } from './bug_hunt.mjs';

const MANUAL = fileURLToPath(new URL('../../docs/MANUAL.md', import.meta.url)),
  START = '<!-- settings: written by web/scripts/manual_parameters.mjs -->',
  END = '<!-- end of the settings -->';

/** In the page: the tabs, their groups and the settings each shows. */
async function read() {
  const wait = () => new Promise(done => setTimeout(done, 60)),
    FIELD = '.parameter-field, .stage-field, .regional-population-field, .style-studio-param, .regional-exit-row, .terrain-width-row',
    text = element => (element?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    shown = element => element.checkVisibility() && element.getClientRects().length > 0,
    panel = document.querySelector('#beta-settings'),
    out = [];
  for (const tab of panel.querySelectorAll('.bt-tab')) {
    tab.click();
    await wait();
    const groups = [];
    for (let at = 0; at < panel.querySelectorAll('.bt-index button').length; at++) {
      const row = panel.querySelectorAll('.bt-index button')[at];
      row.click();
      await wait();
      for (const fold of panel.querySelectorAll('.bt-settings-body details:not([open])')) if (shown(fold)) fold.open = true;
      await wait();
      const fields = [];
      for (const field of panel.querySelectorAll(FIELD)) {
        if (field.parentElement.closest(FIELD) || !shown(field)) continue;
        const named = field.querySelector('.parameter-caption, .label, label, .regional-exit-name') ?? field,
          // The words of the caption alone: figures and pictures inside it have elements of their own.
          own = [...named.childNodes]
            .filter(node => node.nodeType === 3 || node.matches?.('span:not([class]), .parameter-caption'))
            .map(text)
            .find(Boolean),
          titled = [field, named, ...field.querySelectorAll('.parameter-caption, input, select')].map(element => element.title).find(title => title && title.length > 25);
        fields.push({ name: field.getAttribute('aria-label') ?? own ?? text(named), help: text(field.querySelector('.parameter-help')) || titled || '' });
      }
      const label = text(panel.querySelectorAll('.bt-index button')[at].querySelector('span')) || text(panel.querySelectorAll('.bt-index button')[at]);
      groups.push({ label, fields });
    }
    out.push({ tab: text(tab.querySelector('.bt-serif')), groups });
  }
  return out;
}

/** What the app says with a picture or a unit only. */
const PLAIN = {
  'General seed': 'The number behind every draw: the same seed and settings give the same map.',
  'Map width × height': 'The size of the map on the ground.',
  'Relief type': 'The general shape of the land, from a plain to a volcano.',
  'Shared culture': 'Who builds: streets, houses, walls and names follow it.',
  'Global density': 'People per square kilometre over the whole map.',
  'Region population': 'Everyone who lives on the map, in towns and on farms.',
  'Isolated buildings': 'How many buildings stand alone in the country: mills, workshops, shrines.',
  'Isolated buildings density': 'How close together those buildings stand.',
  Sprawl: 'How spread out the towns are: 0.5 is compact, 2 is loose.',
  Fortifications: 'Whether the towns have walls, and how many rings.',
  'Fortification style': 'The kind of wall: stone, earth, bastions, palisade.',
  Moat: 'Water or a dry ditch in front of the wall.',
  Roads: 'The streets inside the towns.',
};
for (const name of ['Cities', 'Towns', 'Villages', 'Hamlets', 'Farmsteads']) PLAIN[name] = 'How many places of this size the map gets.';
for (const name of ['Monasteries', 'Harbour', 'Arena', 'Crafts & activities', 'Suburbs']) PLAIN[name] = 'Whether the towns have some.';
for (const name of ['Highway', 'Main road', 'Local road', 'Track']) PLAIN[name] = 'How many roads of this class leave the map.';

/** One sentence, or two when the first only says what the lowest value does. */
const inShort = help => (/^(?:At )?[01]\b/.test(help) ? /^.*?[.!?]\s+.*?[.!?](?=\s+[A-Z0-9]|$)/ : /^.*?[.!?](?=\s+[A-Z0-9])/).exec(help)?.[0] ?? help;
/** Settings that share their explanation make one line; a common ending is said once. */
function lines(fields) {
  const byHelp = new Map();
  for (const { name, help } of fields) {
    const said = PLAIN[name.split(' · ')[0]] ?? inShort(help);
    const end = name.split(' · ')[1] ?? '',
      key = `${said || name}/${end}`;
    byHelp.set(key, { said, end, names: [...(byHelp.get(key)?.names ?? []), name] });
  }
  return [...byHelp.values()].map(({ said, end, names }) => {
    const shown = names.length > 2 && end ? `**${end}** (${names.map(name => name.split(' · ')[0]).join(', ')})` : `**${names.join('**, **')}**`;
    return `- ${shown}${said ? ` — ${said}` : ''}`;
  });
}
let tabs;
await hunt(
  async page => {
    await page.evaluate(() => document.querySelector('#beta-settings-open').click());
    await page.waitForSelector('#beta-settings:not([hidden])');
    tabs = await page.evaluate(read);
  },
  { viewport: { width: 1600, height: 1000 } },
);
// The look changes nothing of the map: the manual says it in its own words.
const written = tabs
  .filter(({ tab }) => tab !== 'Look')
  .map(({ tab, groups }) => {
    const seen = new Set();
    return `### ${tab}\n\n${groups
      .map(({ label, fields }) => ({ label, fields: fields.filter(({ name }) => name && !seen.has(name + label) && seen.add(name + label)) }))
      .filter(({ fields }) => fields.length)
      .map(({ label, fields }) => `#### ${label}\n\n${lines(fields).join('\n')}`)
      .join('\n\n')}`;
  })
  .join('\n\n');
const manual = readFileSync(MANUAL, 'utf8').replace(/\r\n/g, '\n'),
  from = manual.indexOf(START),
  to = manual.indexOf(END);
if (from < 0 || to < from) throw new Error(`${MANUAL} has no place for the settings`);
writeFileSync(MANUAL, `${manual.slice(0, from + START.length)}\n\n${written}\n\n${manual.slice(to)}`);
const all = tabs
  .filter(({ tab }) => tab !== 'Look')
  .flatMap(({ groups }) => groups.flatMap(({ fields }) => fields))
  .filter(({ name }) => !PLAIN[name.split(' · ')[0]]);
console.log(
  `${all.length} settings, ${all.filter(field => !field.help).length} without a sentence:`,
  all
    .filter(field => !field.help)
    .map(field => field.name)
    .join(' | '),
);
