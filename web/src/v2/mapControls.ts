import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import { registerMessages, setText, translate } from './i18n';
import { mountParameterForm } from './parameterForm';
import { TOPONYM_PROFILES, resolveToponymProfile } from '../gen/names/profiles';
import { namingPolicy, varyNames } from '../gen/names/policy';
import { CULTURE_LABELS } from '../gen/options';
import { LANGUAGES } from './languages';
import type { NamingPolicy } from '../gen/names/types';

const copy = (en: string, fr: string) => {
  registerMessages({ [en]: { en, fr } });
  return en;
};
const T = {
  title: copy('Map title', 'Titre de la carte'),
  apply: copy('Apply names', 'Appliquer les noms'),
  places: copy('Place names', 'Noms des lieux'),
  generated: copy('Generated name', 'Nom généré'),
  empty: copy('Place settlements to edit their names.', 'Implantez les peuplements pour modifier leurs noms.'),
  main: copy('Main settlement', 'Lieu principal'),
  mode: copy('Place-name presentation', 'Présentation des toponymes'),
  cultural: copy('Full cultural names', 'Culture intégrale'),
  localized: copy('Generic terms in interface language', 'Éléments génériques dans la langue de l’interface'),
  presentationHint: copy('Cultural names; generic terms follow the interface language.', 'Noms culturels ; les éléments génériques suivent la langue de l’interface.'),
  export: copy('Choose format and export…', 'Choisir le format et exporter…'),
  culture: copy('Toponym culture', 'Culture des toponymes'),
  ownCulture: copy('Each place’s own culture', 'Culture propre à chaque lieu'),
  cultureHint: copy('Applies to all generated names, overriding advanced name profiles. Hand-edited names stay unchanged.', 'S’applique à tous les noms générés et remplace les profils de noms avancés. Les noms modifiés à la main sont conservés.'),
};

/** Explicit display labels; the stored naming profile remains its raw id. */
export const nameProfileLabels: Record<string, string> = {
  french: copy('French', 'Français'),
  english: copy('English', 'Anglais'),
  german: copy('German', 'Allemand'),
  italian: copy('Italian', 'Italien'),
  arabic: copy('Arabic', 'Arabe'),
  chinese: copy('Chinese', 'Chinois'),
  japanese: copy('Japanese', 'Japonais'),
  sanskrit: copy('Sanskrit', 'Sanskrit'),
  norse: copy('Norse', 'Norrois'),
  elven: copy('Elven', 'Elfique'),
  dwarven: copy('Dwarven', 'Nain'),
  orcish: copy('Orcish', 'Orque'),
  halfling: copy('Halfling', 'Halfelin'),
  greek: copy('Greek', 'Grec'),
  persian: copy('Persian', 'Persan'),
  dutch: copy('Dutch', 'Néerlandais'),
  roman: copy('Roman', 'Romain'),
  turkish: copy('Turkish', 'Turc'),
  korean: copy('Korean', 'Coréen'),
  russian: copy('Russian', 'Russe'),
  polish: copy('Polish', 'Polonais'),
  slavic: copy('Slavic', 'Slave'),
  celtic: copy('Celtic', 'Celtique'),
  maya: copy('Maya', 'Maya'),
  aztec: copy('Aztec', 'Aztèque'),
  andean: copy('Andean', 'Andin'),
  khmer: copy('Khmer', 'Khmer'),
  sahel: copy('Sahel', 'Sahel'),
  swahili: copy('Swahili', 'Swahili'),
  'southern-african': copy('Southern African', 'Afrique australe'),
  'west-african': copy('West African', 'Afrique de l’Ouest'),
  egyptian: copy('Egyptian', 'Égyptien'),
  nubian: copy('Nubian', 'Nubien'),
  mesopotamian: copy('Mesopotamian', 'Mésopotamien'),
  levantine: copy('Levantine', 'Levantin'),
  himalayan: copy('Himalayan', 'Himalayen'),
  javanese: copy('Javanese', 'Javanais'),
  burmese: copy('Burmese', 'Birman'),
  vietnamese: copy('Vietnamese', 'Vietnamien'),
  tibetan: copy('Tibetan', 'Tibétain'),
  mongolian: copy('Mongolian', 'Mongol'),
  maori: copy('Maori', 'Maori'),
  iroquoian: copy('Iroquoian', 'Iroquoien'),
  pueblo: copy('Pueblo', 'Pueblo'),
  plains: copy('Plains', 'Plaines'),
  mississippian: copy('Mississippian', 'Mississippien'),
  pnw: copy('Pacific Northwest', 'Nord-Ouest Pacifique'),
  inuit: copy('Inuit', 'Inuit'),
  siberian: copy('Siberian', 'Sibérien'),
  guarani: copy('Guarani', 'Guarani'),
  australian: copy('Australian', 'Australien'),
  caucasian: copy('Caucasian', 'Caucasien'),
  ethiopian: copy('Ethiopian', 'Éthiopien'),
  dravidian: copy('Dravidian', 'Dravidien'),
  arabian: copy('Arabian', 'Arabique'),
  parisian: copy('French boulevards', 'Français des boulevards'),
  american: copy('American', 'Américain'),
  spanish: copy('Spanish American', 'Espagnol d’Amérique'),
  portuguese: copy('Brazilian', 'Brésilien'),
  soviet: copy('Soviet', 'Soviétique'),
  hausa: copy('Hausa', 'Haoussa'),
  shona: copy('Shona', 'Shona'),
  drow: copy('Drow', 'Drow'),
  myconid: copy('Myconid', 'Myconide'),
  merfolk: copy('Merfolk', 'Peuple des mers'),
  gnomish: copy('Gnomish', 'Gnome'),
  wasteland: copy('Wasteland', 'Terres dévastées'),
  cyberpunk: copy('Cyberpunk', 'Cyberpunk'),
  futuristic: copy('Futuristic', 'Futuriste'),
};

export function mountMapControls(namingHost: HTMLElement, exportHost: HTMLElement, b: { getSettings(): V2Settings; getWorld(): World | undefined; busy(): boolean; onNames(): void; onExport(): void }): { sync(): void } {
  const formHost = document.createElement('div');
  namingHost.append(formHost);
  const scope = document.createElement('select'),
    scopeLabel = document.createElement('label');
  scope.id = 'map-naming-scope';
  scopeLabel.className = 'parameter-field';
  const scopeCaption = document.createElement('span');
  setText(scopeCaption, copy('Naming scope', 'Portée des réglages de noms'));
  scopeLabel.append(scopeCaption, scope);
  namingHost.prepend(scopeLabel);
  const cultureHost = document.createElement('div');
  namingHost.prepend(cultureHost);
  const cultureForm = mountParameterForm(cultureHost, [{ path: 'toponymCulture', id: 'map-toponym-culture', type: 'select', label: T.culture, optional: true, emptyLabel: T.ownCulture, options: CULTURE_LABELS.map(([value, label]) => ({ value, label })), help: T.cultureHint }], {
    getValue: () => b.getSettings().naming?.toponymCulture,
    setValue: (_path, value) => {
      const s = b.getSettings();
      s.naming ??= {};
      if (value) s.naming.toponymCulture = String(value);
      else delete s.naming.toponymCulture;
      sync();
      b.onNames();
    },
    disabled: b.busy,
  });
  const policy = (): NamingPolicy => {
    const n = b.getSettings().naming;
    if (scope.value === 'region') return n?.region ?? {};
    if (scope.value.startsWith('city:')) return n?.local?.[scope.value.slice(5)] ?? {};
    return n ?? {};
  };
  const writePolicy = (): NamingPolicy => {
    const s = b.getSettings();
    s.naming ??= {};
    if (scope.value === 'region') return (s.naming.region ??= {});
    if (scope.value.startsWith('city:')) {
      s.naming.local ??= {};
      return (s.naming.local[scope.value.slice(5)] ??= {});
    }
    return s.naming;
  };
  const form = mountParameterForm(
    formHost,
    [
      { path: 'title', id: 'map-title-input', type: 'text', label: T.title, optional: true, placeholder: T.generated },
      {
        path: 'mode',
        id: 'map-naming-mode',
        type: 'select',
        label: T.mode,
        options: [
          { value: 'cultural', label: T.cultural },
          { value: 'localized', label: T.localized },
        ],
      },
      {
        path: 'profile',
        id: 'map-naming-profile',
        type: 'select',
        label: copy('Name profile', 'Profil des noms'),
        optional: true,
        emptyLabel: copy('Inherit from culture', 'Hériter de la culture'),
        options: TOPONYM_PROFILES.map(p => ({ value: p.id, label: nameProfileLabels[p.id] })),
      },
      {
        path: 'source',
        id: 'map-naming-source',
        type: 'select',
        label: copy('Name source', 'Source des noms'),
        optional: true,
        emptyLabel: copy('Inherit', 'Hériter'),
        options: [
          ['auto', 'Profile default', 'Selon le profil'],
          ['geographic', 'Real geographic names', 'Noms géographiques réels'],
          ['invented', 'Invented names', 'Noms inventés'],
          ['mixed', 'Real and invented names', 'Noms réels et inventés'],
        ].map(([value, en, fr]) => ({ value, label: copy(en, fr) })),
      },
      { path: 'mapLanguage', id: 'map-naming-language', type: 'select', label: copy('Map language', 'Langue de la carte'), options: [{ value: 'ui', label: copy('Interface language', 'Langue de l’interface') }, ...LANGUAGES.map(l => ({ value: l.code, label: l.name }))] },
      {
        path: 'script',
        id: 'map-naming-script',
        type: 'select',
        label: copy('Name writing', 'Écriture des noms'),
        options: [
          { value: 'source', label: copy('Source writing', 'Écriture de la source') },
          { value: 'latin', label: copy('Latin reading when available', 'Lecture latine si disponible') },
        ],
      },
    ],
    {
      getValue: path =>
        path === 'title'
          ? (b.getSettings().naming?.title ?? '')
          : path === 'profile' || path === 'source'
            ? (policy()[path] ?? '')
            : path === 'mapLanguage'
              ? (b.getSettings().naming?.mapLanguage ?? 'ui')
              : path === 'script'
                ? (b.getSettings().naming?.script ?? 'source')
                : (b.getSettings().naming?.mode ?? 'localized'),
      setValue: (path, value) => {
        const settings = b.getSettings();
        if (path === 'profile' || path === 'source') {
          const p = writePolicy();
          if (value) Object.assign(p, { [path]: value });
          else delete p[path];
        } else if (path === 'mapLanguage' || path === 'script') {
          settings.naming ??= {};
          Object.assign(settings.naming, { [path]: value });
        } else if (path === 'mode') {
          settings.naming ??= {};
          settings.naming.mode = value as 'cultural' | 'localized';
          delete settings.naming.displayLanguage;
        } else {
          settings.naming ??= {};
          settings.naming.title = String(value ?? '')
            .trim()
            .slice(0, 200);
        }
        b.onNames();
      },
      disabled: b.busy,
    },
  );
  formHost.querySelector<HTMLInputElement>('#map-title-input')!.maxLength = 200;
  const presentationHint = document.createElement('p');
  presentationHint.className = 'hint';
  setText(presentationHint, T.presentationHint);
  namingHost.append(presentationHint);
  const sourceHint = document.createElement('p');
  sourceHint.className = 'hint';
  namingHost.append(sourceHint);
  const regenerate = document.createElement('button');
  regenerate.type = 'button';
  regenerate.id = 'map-naming-regenerate';
  setText(regenerate, copy('Generate other names in this scope', 'Générer d’autres noms dans cette portée'));
  regenerate.onclick = () => {
    const s = b.getSettings();
    s.naming ??= {};
    varyNames(s.naming, scope.value || 'all');
    b.onNames();
  };
  namingHost.append(regenerate);
  scope.onchange = () => {
    form.sync();
    sync();
  };
  const heading = document.createElement('p');
  heading.className = 'hint';
  setText(heading, T.places);
  namingHost.append(heading);
  const places = document.createElement('div');
  places.className = 'map-place-names';
  namingHost.append(places);
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.id = 'map-names-apply';
  setText(apply, T.apply);
  apply.onclick = b.onNames;
  namingHost.append(apply);
  const exportButton = document.createElement('button');
  exportButton.type = 'button';
  exportButton.id = 'map-export-open';
  exportButton.className = 'primary';
  setText(exportButton, T.export);
  exportButton.onclick = b.onExport;
  exportHost.append(exportButton);
  let keys = '',
    inputs: { key: string; input: HTMLInputElement }[] = [];
  // Held here: the new interface moves it out of this form.
  const profileField = formHost.querySelector<HTMLSelectElement>('#map-naming-profile');
  function sync(): void {
    const scopeValue = scope.value || 'all';
    scope.replaceChildren(new Option(translate(copy('Common defaults', 'Réglages communs')), 'all'), new Option(translate(copy('Regional landscape', 'Paysage régional')), 'region'));
    for (const place of b.getWorld()?.settlements ?? []) scope.add(new Option(place.name ?? place.key, `city:${place.key}`));
    scope.value = Array.from(scope.options).some(o => o.value === scopeValue) ? scopeValue : 'all';
    scope.disabled = b.busy();
    form.sync();
    cultureForm.sync();
    if (profileField) profileField.disabled = b.busy() || !!b.getSettings().naming?.toponymCulture;
    const profileRow = profileField?.closest<HTMLElement>('label');
    if (profileRow) profileRow.hidden = !!b.getSettings().naming?.toponymCulture;
    const cityKey = scope.value.startsWith('city:') ? scope.value.slice(5) : 'main',
      place = b.getWorld()?.settlements?.find(s => s.key === cityKey);
    const selected = resolveToponymProfile(place?.culture ?? b.getSettings().options.culture, b.getSettings().naming?.toponymCulture ? namingPolicy(b.getSettings().naming).profile : (policy().profile ?? b.getSettings().naming?.profile));
    setText(
      sourceHint,
      selected.country
        ? copy('Geographic names come from a modern country corpus. Invented names follow the selected cultural palette.', 'Les noms géographiques viennent d’un corpus national moderne. Les noms inventés suivent la palette culturelle choisie.')
        : copy('This profile uses an invented cultural palette. No geographic corpus or original script is supplied for this profile.', 'Ce profil utilise une palette culturelle inventée. Aucun corpus géographique ni écriture originale n’est fourni pour ce profil.'),
    );
    regenerate.disabled = b.busy() || !b.getWorld();
    const settlements = b.getWorld()?.settlements ?? [],
      nextKeys = JSON.stringify(settlements.map(place => place.key));
    if (nextKeys !== keys) {
      keys = nextKeys;
      places.replaceChildren();
      inputs = [];
      if (!settlements.length) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        setText(empty, T.empty);
        places.append(empty);
      }
      for (const place of settlements) {
        const label = document.createElement('label');
        label.className = 'parameter-field';
        const caption = document.createElement('span');
        caption.className = 'parameter-caption';
        if (place.main) setText(caption, T.main);
        else {
          caption.dataset.l10nKeep = '';
          caption.textContent = place.name ?? place.key;
        }
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 200;
        input.dataset.placeName = place.key;
        input.onchange = () => {
          const settings = b.getSettings();
          settings.naming ??= {};
          settings.naming.places ??= {};
          if (input.value.trim()) settings.naming.places[place.key] = input.value.trim();
          else delete settings.naming.places[place.key];
          b.onNames();
        };
        label.append(caption, input);
        places.append(label);
        inputs.push({ key: place.key, input });
      }
    }
    for (const { key, input } of inputs) {
      if (document.activeElement !== input) input.value = b.getSettings().naming?.places?.[key] ?? '';
      const generated = settlements.find(place => place.key === key)?.name;
      input.placeholder = generated ?? translate(T.generated);
      input.setAttribute('aria-label', generated ?? key);
      input.disabled = b.busy();
    }
    apply.disabled = b.busy() || !b.getWorld();
    exportButton.disabled = b.busy();
  }
  sync();
  return { sync };
}
