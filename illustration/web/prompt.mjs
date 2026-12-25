/** The prompt of an illustration, compiled in the page: the same words as illustration/context.py, which serves the local
 * models. web/tests/illustrationDirect.test.ts holds both to the same text. */
import { battlemapAvailability, groundFrame } from './framing.mjs';
import CULTURES from './cultures.json';
import STYLE_TABLE from './styles.json';

/** The words of each style; styles.json also holds its family and its name. */
export const STYLES = Object.fromEntries(Object.entries(STYLE_TABLE).map(([id, style]) => [id, style.prompt]));
/** Traditions named beside the main one when their buildings are seen. */
const VISUAL_TRADITIONS = new Set(["egyptian-planned", "egyptian-organic", "aztec", "inca", "roman-core", "japanese", "japanese-jokamachi", "chinese", "european-organic", "medina"]);
const FIDELITY = {
  "strong": "Keep the source framing, street topology, block and parcel boundaries, shoreline, river courses, bridges and landmark positions. Freely enrich the buildings, materials, vegetation and fine details within that fixed plan, in the requested style.",
  "balanced": "Keep the source framing, street topology, urban blocks, water courses and landmark positions. Freely reinterpret architecture, materials and small details within that plan, in the requested style.",
  "free": "Keep the source plan, street topology, water courses and framing. Freely redesign the visual details, architecture, materials and atmosphere in the requested style."
};
const MATERIAL_NAMES = {
  "MAT-WATTLE-DAUB": "wattle and daub",
  "MAT-COB": "cob earth walls",
  "MAT-ADOBE": "adobe bricks",
  "MAT-RAMMED-EARTH": "rammed earth",
  "MAT-MUD-PLASTER": "mud plaster",
  "MAT-TIMBER-POST": "timber posts and beams",
  "MAT-LOG": "stacked logs",
  "MAT-STONE-DRY": "dry stone",
  "MAT-STONE-MORTAR": "rubble masonry",
  "MAT-STONE-ASHLAR": "ashlar stone",
  "MAT-THATCH": "grass thatch",
  "MAT-REED": "reeds and rushes",
  "MAT-TILE-CLAY": "fired clay tiles",
  "MAT-WOOD-SHINGLES": "wood shingles",
  "MAT-SLATE": "slate and stone roofing slabs",
  "MAT-HALF-TIMBER": "exposed timber framing",
  "MAT-BURNT-BRICK": "fired brick",
  "MAT-BAMBOO": "bamboo",
  "MAT-PALM": "palm leaves",
  "MAT-RAISED-POST": "wooden piles and stilts",
  "MAT-PLASTER-LIME": "lime plaster and stucco",
  "MAT-CORAL": "coral limestone",
  "MAT-BASALT": "basalt",
  "MAT-BARK": "bark",
  "MAT-FELT": "felt",
  "MAT-HIDE": "animal hides",
  "MAT-TURF": "peat and turf",
  "MAT-CHALK": "chalk",
  "MAT-SHELLSTONE": "shell limestone",
  "MAT-CLINKER": "volcanic scoria",
  "MAT-ICE-SNOW": "compacted snow",
  "MAT-MEGALITH": "megalithic monoliths",
  "MAT-WOOD-MORTISE": "timber with complex joinery",
  "MAT-ROCKCUT": "rock-cut stone",
  "MAT-DRIFTWOOD": "driftwood",
  "MAT-WOVEN-TEXTILE": "woven textile",
  "MAT-BONE": "structural bone",
  "MAT-CORDAGE": "cordage of unspecified fibre",
  "MAT-LIMESTONE": "limestone"
};
const CULTURE_NAMES = {
  "roman-core": "Roman",
  "roman": "Roman",
  "inca": "Inca",
  "aztec": "Aztec",
  "egyptian-planned": "Egyptian",
  "egyptian-organic": "Egyptian",
  "european-organic": "European",
  "medieval": "European",
  "bastide": "European bastide",
  "japanese": "Japanese",
  "japanese-jokamachi": "Japanese",
  "chinese": "Chinese",
  "javanese-courts": "Javanese",
  "medina": "North African",
  "elven": "elven",
  "dwarven": "dwarven",
  "indian-temple": "Indian temple",
  "necropolis": "necropolis",
  "russian-kremlin": "Russian kremlin and posad",
  "byzantine-greek": "Byzantine",
  "venetian-lagoon": "Venetian lagoon",
  "persian": "Persian",
  "ottoman": "Ottoman",
  "sahel": "Sahelian",
  "hanseatic": "Hanseatic",
  "korean": "Korean",
  "wizard-city": "wizard",
  "gnomish": "gnomish",
  "stilt-town": "marsh-dwelling stilt-house",
  "barbarian": "Germanic",
  "barbarian-celtic": "Celtic ringfort",
  "barbarian-norse": "Norse farmstead",
  "norse-ringfort": "Norse ring fortress",
  "maya": "Maya",
  "khmer": "Khmer",
  "celtic-oppidum": "Celtic oppidum",
  "orcish": "orcish",
  "halfling": "halfling",
  "kraal": "African kraal",
  "native-iroquoian": "Iroquoian longhouse",
  "native-pueblo": "Pueblo",
  "native-plains": "Plains Native American tipi",
  "nomad-camp": "steppe nomad",
  "swahili-stone-town": "Swahili stone",
  "drow-enclave": "drow",
  "duergar-hold": "duergar",
  "myconid-colony": "myconid",
  "nubian-fortified": "fortified Nubian",
  "mesopotamian": "Mesopotamian courtyard",
  "levantine-tell": "fortified Levantine tell",
  "oasis-caravan": "Central Asian caravan oasis",
  "ksar-oasis": "Maghrebi oasis ksar",
  "yoruba": "Yoruba compound",
  "himalayan-terraces": "Tibetan and Ladakhi terraced",
  "newar": "Nepalese Newar",
  "indus-planned": "planned Harappan",
  "mississippian": "Mississippian",
  "al-andalus": "Andalusian courtyard",
  "italian-comune": "Italian communal",
  "flemish-cloth-town": "Flemish cloth-trading",
  "rynek-town": "Central European market-square",
  "slavic-gord": "Slavic fortified",
  "caucasian-highland": "Georgian and Armenian fortified highland",
  "ethiopian-highland": "Ethiopian highland",
  "great-zimbabwe": "Zimbabwean dry-stone",
  "hausa-kano": "Hausa earth-walled",
  "hadhrami-tower": "Hadhrami tower-house",
  "rajput-fort": "Rajput fortress",
  "dravidian-temple": "South Indian temple",
  "bagan": "Burmese royal",
  "vietnamese-citadel": "Vietnamese citadel",
  "tibetan-monastery": "Tibetan monastic",
  "mongol-ordu": "Mongol yurt",
  "maori-pa": "Maori fortified terraced",
  "pnw-plank-village": "Pacific Northwest plank-house",
  "inuit-camp": "Inuit winter",
  "siberian-camp": "Siberian reindeer-herder tent",
  "guarani-village": "Guarani longhouse",
  "budj-bim": "Australian Budj Bim stone",
  "lizardfolk-swamp": "lizardfolk lakeside stilt-house",
  "merfolk-tidal": "merfolk tidal shore and sea-cave",
  "giant-hold": "giant megalithic",
  "goblin-warren": "goblin hillside warren"
};
const CULTURE_PERIODS = {
  "roman-core": "ancient",
  "roman": "ancient",
  "egyptian-planned": "ancient",
  "egyptian-organic": "ancient",
  "inca": "pre-Columbian",
  "aztec": "pre-Columbian",
  "european-organic": "medieval",
  "medieval": "medieval",
  "bastide": "medieval",
  "japanese": "medieval",
  "japanese-jokamachi": "medieval",
  "chinese": "pre-modern",
  "medina": "medieval",
  "indian-temple": "pre-modern",
  "javanese-courts": "pre-modern",
  "byzantine-greek": "medieval",
  "hanseatic": "medieval",
  "venetian-lagoon": "medieval",
  "korean": "pre-modern",
  "ottoman": "Ottoman-era",
  "persian": "pre-modern",
  "sahel": "pre-modern"
};

const record = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const list = value => (Array.isArray(value) ? value : []);
const number = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** Human-readable labels, never a serialized configuration object. */
const words = value => String(value || '').replace(/[_-]/g, ' ').split(/\s+/).filter(Boolean).join(' ').slice(0, 300);
/** Python's rounding: the exact value of the number, halves to the even side. */
const fixed = (value, digits, grouped = false) => {
  const unit = 10 ** digits, scaled = value * unit, halfway = Math.abs(scaled % 1) === .5 && Number.isInteger(value * 1024);
  const text = (halfway ? 2 * Math.round(scaled / 2) / unit : value).toFixed(digits);
  return grouped ? text.replace(/^-?\d+/, whole => whole.replace(/\B(?=(\d{3})+$)/g, ',')) : text;
};
const whole = value => fixed(value, 0, true);
const general = value => String(Number(value.toPrecision(6)));
const unique = values => [...new Set(values)];

/** Bounded copy of a context, without anything that looks like a credential. */
export function clean(value, depth = 0) {
  if (depth > 8 || value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.slice(0, 40).map(entry => clean(entry, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).slice(0, 80).filter(([key]) => !/password|token|apikey|api_key|secret/i.test(key)).map(([key, entry]) => [key.slice(0, 80), clean(entry, depth + 1)]));
  if (typeof value === 'string') return value.slice(0, 3000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return typeof value === 'boolean' ? value : String(value).slice(0, 300);
}

export function resolveStyle(style, source) {
  if (style !== 'auto') {
    if (!Object.hasOwn(STYLES, style)) throw Error('Style inconnu.');
    return style;
  }
  const from = String(source).toLowerCase(), has = (...names) => names.some(name => from.includes(name));
  if (has('cadastre', 'cadastral')) return 'cadastre';
  if (has('satellite')) return 'satellite';
  if (has('fantasy-color')) return 'watercolor';
  if (has('parchment', 'parchemin', 'fantasy-ink', 'illuminated')) return 'parchment';
  if (has('engraving', 'gravure', 'blueprint')) return 'engraving';
  if (has('geographic', 'topographic', 'copernicus', 'relief', 'biomes')) return 'geographic';
  return has('render', 'real') ? 'photorealistic' : 'atlas';
}

const materialName = material => MATERIAL_NAMES[material.id] ?? (String(material.id ?? '').startsWith('MAT-') ? words(material.pattern) : words(material.label || material.pattern));

function culturalIdentity(value, label, era) {
  const name = CULTURE_NAMES[value] || words(value || label);
  let period = { A: 'ancient', M: 'medieval', ancient: 'ancient', medieval: 'medieval' }[typeof era === 'string' ? era : ''];
  if (!period && typeof era === 'string' && era && era !== 'any') period = words(era);
  period ||= CULTURE_PERIODS[value] ?? '';
  return period && !name.toLowerCase().includes(period.toLowerCase()) ? `${period} ${name}` : name;
}

function describeCamera(context) {
  const projection = context.projection ?? 'orthographic', camera = record(context.camera);
  if (projection === 'orthographic') return ['A strictly top-down aerial view', 'The view is an orthographic map, looking vertically down at 90 degrees; map zoom does not define a physical camera altitude.'];
  if (projection === 'globe') return ['A globe view', 'Keep the source globe curvature and framing.'];
  const pitch = number(camera.pitch), distance = number(camera.distance);
  let angle = number(camera.viewAngleDegrees), above = number(camera.heightAboveTargetMetres);
  if (angle === null && pitch !== null && pitch >= 0 && pitch <= Math.PI / 2) angle = pitch * 180 / Math.PI;
  if (above === null && distance !== null && distance > 0 && angle !== null) above = distance * Math.sin(angle * Math.PI / 180);
  let view = angle !== null && angle < 15 ? 'A near-horizontal view' : angle !== null && angle >= 75 ? 'A near-vertical aerial view' : 'An elevated oblique aerial view';
  const measurements = [];
  if (angle !== null && angle >= 0 && angle <= 90) measurements.push(`looking down ${fixed(angle, 0)} degrees below the horizon`);
  if (above !== null && above >= 0) measurements.push(`approximately ${whole(above)} metres above the target terrain`);
  if (measurements.length) view += ` (${measurements.join(', ')})`;
  const details = [], altitude = number(camera.altitudeMetres), heading = number(camera.azimuthDegrees), exaggeration = number(camera.exaggeration);
  if (altitude !== null) details.push(`Camera altitude is approximately ${whole(altitude)} metres above the terrain datum.`);
  if (heading !== null) details.push(`The viewing azimuth is ${fixed(((heading % 360) + 360) % 360, 0)} degrees in the map coordinate frame.`);
  if (exaggeration !== null && exaggeration !== 1) details.push(`The reference relief uses ${general(exaggeration)} times vertical exaggeration; camera clearance is measured in the rendered scene.`);
  return [view, details.join(' ')];
}

function settlementKind(population, size) {
  const people = number(population);
  if (people !== null && people > 0) return [[200, 'hamlet'], [1200, 'village'], [20000, 'town'], [100000, 'city'], [1000000, 'metropolis'], [Infinity, 'megacity']].find(([limit]) => people < limit)[1];
  return { hamlet: 'hamlet', village: 'village', town: 'town', city: 'city', capital: 'city' }[size] ?? 'settlement';
}

/** The town the picture is about: the most populated one in sight. */
const mainSettlement = context => list(context.settlements).filter(s => s && typeof s === 'object' && !Array.isArray(s)).reduce((best, s) => (!best || (number(s.population) ?? 0) > (number(best.population) ?? 0) ? s : best), undefined) ?? {};
const mainCulture = context => {
  const primary = mainSettlement(context), architecture = record(context.architecture);
  return primary.urbanCulture || primary.culture || record(context.generation).culture || list(architecture.traditions).find(c => typeof c === 'string') || record(architecture.settings).culture;
};
/** How the main culture builds and what its towns feel like (cultures.json). */
const cultureOf = context => (Object.hasOwn(CULTURES, mainCulture(context) ?? '') ? CULTURES[mainCulture(context)] : {});
const isUnderground = context => /underdark|cavern/.test([record(context.environment).biome, context.biome, record(context.generation).biome, record(context.environment).relief].join(' '));

function describeScene(context) {
  const environment = record(context.environment), generation = record(context.generation), architecture = record(context.architecture), visibleScene = record(context.visibleScene);
  const settlements = list(context.settlements).filter(s => s && typeof s === 'object' && !Array.isArray(s)), sentences = [];
  const relief = String(environment.relief || ''), climateId = String(environment.climate || ''), mountains = ['mountain', 'mountains'].includes(relief);
  let terrain = { flat: 'plain', plain: 'plain', hills: 'hilly landscape', mountains: 'mountain landscape', mountain: 'mountain landscape', valley: 'valley', coast: 'coastal landscape', cavern: 'underground cavern', mixed: 'varied terrain' }[relief] ?? words(relief);
  const climate = { mediterranean: 'Mediterranean', temperate: 'temperate', oceanic: 'oceanic', cold: 'cold', arid: 'arid', desert: 'arid', tropical: 'tropical', tundra: 'tundra' }[climateId] ?? words(climateId);
  const biome = words(environment.biome || context.biome || generation.biome);
  const snow = environment.snowCover === true || environment.snow === true || ['snow-covered', 'snow covered', 'snowy', 'enneig'].some(term => biome.toLowerCase().includes(term));
  if (snow && mountains) terrain = 'snow-covered mountains';
  const setting = [climate, terrain].filter(Boolean).join(' ');
  const primary = mainSettlement(context);
  const configuredCity = visibleScene.measured !== true && generation.workflow !== 'environment' && !!generation.culture;
  const hasCity = !!(settlements.length || configuredCity || list(architecture.traditions).length || visibleScene.sampledBuildings);
  let traditions = list(architecture.traditions).filter(c => typeof c === 'string');
  const explicit = record(architecture.settings).culture;
  const cultureId = mainCulture(context);
  const era = primary.era || generation.era || architecture.era || record(record(architecture.settings).house_config).era;
  const culture = hasCity ? culturalIdentity(cultureId, primary.cultureDescription || generation.cultureDescription, era) : '';
  const population = number(primary.population !== undefined ? primary.population : generation.population);
  const city = `${culture ? `${culture} ` : ''}${settlementKind(population, generation.size)}`;
  let subject = hasCity ? `${/^[aeiou]/i.test(city) && !city.startsWith('European') ? 'an' : 'a'} ${city}` : 'a natural terrain landscape';
  if (hasCity && population !== null && population > 0) subject += ` of approximately ${whole(population)} inhabitants`;
  const extent = record(context.extentMetres), diameter = 2 * (number(primary.radiusMetres) ?? 0);
  if (diameter && number(extent.width) && extent.width < diameter * 1.2) subject = `a visible local section of ${subject}`;
  if (settlements.length > 1) subject = `a regional landscape with ${settlements.length} visible settlements, including ${subject}`;
  const [camera, cameraDetails] = describeCamera(context);
  const article = terrain.endsWith('mountains') ? '' : /^[aeiou]/i.test(setting) ? 'an ' : 'a ';
  let summary = `${camera} of ${subject}${setting ? ` in ${article}${setting}` : ''}.`;
  if (biome) summary += ` Biome: ${biome}.`;
  if (environment.ambience === 'night') summary += ' The captured scene is at night.';
  sentences.push(summary);
  if (cameraDetails) sentences.push(cameraDetails);
  const { look, life } = hasCity ? cultureOf(context) : {};
  if (look) sentences.push(`Its architecture: ${look}.`);
  const second = hasCity && mainCulture(context) === generation.culture && Object.hasOwn(CULTURES, generation.secondCulture ?? '') ? CULTURES[generation.secondCulture] : undefined;
  if (second) sentences.push(`Other quarters are of a second culture, ${culturalIdentity(generation.secondCulture)}: ${second.look}; ${second.life}.`);
  if (isUnderground(context)) sentences.push('The whole place lies in an immense underground cavern: rock walls and stalactites fade into darkness, and there is no sky, no sun, no daylight and no green vegetation. All light comes from lamps, fires, glowing fungi and crystals.');
  if (life) sentences.push(`Its daily life and objects, outdoors and where they suit the season and the hour: ${life}.`);
  if (environment.moment) sentences.push(String(environment.moment));
  if (biome) sentences.push(environment.biomeEvidence ? `The available biome estimate is ${biome}.` : `The landscape biome is ${biome}.`);
  if (environment.environment && environment.environment !== 'mixed') sentences.push(`The surrounding ground environment is ${words(environment.environment)}.`);
  if (snow && !mountains) sentences.push('Snow cover is part of the scene.');
  const temperature = number(environment.meanTemperatureC !== undefined ? environment.meanTemperatureC : environment.temperature), rain = number(environment.annualRainMm !== undefined ? environment.annualRainMm : environment.precipitation);
  if (temperature !== null) sentences.push(`The reported mean temperature is approximately ${general(temperature)} degrees Celsius.`);
  if (rain !== null) sentences.push(`Annual precipitation is approximately ${general(rain)} mm.`);
  const low = number(environment.minHeight), high = number(environment.maxHeight);
  if (low !== null && high !== null) sentences.push(`Reported terrain elevation ranges from ${whole(low)} to ${whole(high)} metres.`);
  if (environment.biomeEvidence) sentences.push(`${words(environment.biomeEvidence).replace(/\.+$/, '')}.`);
  settlements.forEach((settlement, index) => {
    const name = words(settlement.name), tradition = culturalIdentity(settlement.urbanCulture || settlement.culture, settlement.cultureDescription, settlement.era || era), people = number(settlement.population);
    let detail = `The ${tradition ? `${tradition} ` : ''}${settlementKind(settlement.population)}${name ? ` named "${name}"` : ` (visible settlement ${index + 1})`}`;
    if (people !== null && people > 0) detail += ` has approximately ${whole(people)} inhabitants in the complete settlement`;
    const screen = record(settlement.screen), x = number(screen.x), y = number(screen.y);
    if (x !== null && y !== null) detail += x >= 0 && x <= 1 && y >= 0 && y <= 1
      ? `; its centre lies ${x < .33 ? 'towards the left' : x > .67 ? 'towards the right' : 'near the horizontal centre'} and ${y < .33 ? 'towards the top' : y > .67 ? 'towards the bottom' : 'near the vertical centre'} of the image`
      : '; its centre is outside the crop, so depict only its visible outskirts';
    sentences.push(`${detail}.`);
  });
  if (!settlements.length && configuredCity && number(generation.population)) sentences.push(`The configured whole-settlement population is approximately ${whole(generation.population)} inhabitants; only the portion shown in the image should be depicted.`);
  // A sampled building recipe is not a second urban culture: a generic fort must not turn an Aztec city into a Rajput one.
  traditions = unique(traditions.filter(c => !cultureId || c === cultureId || c === explicit || VISUAL_TRADITIONS.has(c)).map(c => culturalIdentity(c, undefined, era)));
  if (traditions.length) sentences.push(`Visible building traditions include ${traditions.slice(0, 8).join(', ')}.`);
  const roofs = list(architecture.roofSystems).filter(r => typeof r === 'string').map(words);
  if (roofs.length) sentences.push(`Visible roof forms include ${roofs.slice(0, 10).join(', ')}.`);
  const materials = list(architecture.materials).filter(m => m && typeof m === 'object').map(materialName).filter(Boolean);
  if (materials.length) sentences.push(`Construction materials identified on the visible buildings include ${unique(materials).join(', ')}.`);
  const storeys = list(architecture.storeys).filter(n => number(n) !== null);
  if (storeys.length) sentences.push(`The sampled visible buildings have between ${general(Math.min(...storeys))} and ${general(Math.max(...storeys))} storeys.`);
  const water = record(visibleScene.water), configured = value => !visibleScene.sampledTerrainCells && value && !['none', '0'].includes(value);
  if (water.river || configured(generation.river)) sentences.push('The map contains a river; reproduce its visible course from the image rather than adding a new channel.');
  if (water.sea || configured(generation.coast)) sentences.push('The map includes a coast; retain the shoreline exactly where it is visible in the image.');
  if (number(extent.width) && number(extent.height)) sentences.push(`The captured extent is approximately ${whole(extent.width)} by ${whole(extent.height)} metres.`);
  if (!hasCity) sentences.push('No settlement is identified in the supplied scene context; do not invent urban development.');
  if (water.lake) sentences.push('Lake water is identified within the visible crop; retain its visible boundaries.');
  const elevation = record(visibleScene.elevationMetres);
  if (number(elevation.min) !== null && number(elevation.max) !== null) sentences.push(`Sampled visible terrain elevations range from ${fixed(elevation.min, 0)} to ${fixed(elevation.max, 0)} metres above the map datum.`);
  return sentences.join(' ');
}

function scaleDirection(context) {
  const frame = groundFrame(context), extent = frame ?? record(context.extentMetres), width = number(extent.width), height = number(extent.height), parts = [];
  if (width && height) {
    const oneDecimal = value => fixed(value, 1, true), span = Math.max(width, height);
    parts.push(`Real-world scale: the ${context.projection === 'perspective' ? 'approximate horizontal target-plane footprint' : 'visible ground rectangle'} is ${oneDecimal(width)} m wide by ${oneDecimal(height)} m high, edge to edge; these are metres, not kilometres.`);
    parts.push(frame?.perspective ? 'Perspective scale varies with depth; the footprint is not a constant metres-per-pixel scale. Preserve the source foreshortening.'
      : `A 1.50 m ground length occupies ${fixed(150 / width, 2)}% of the image width and ${fixed(150 / height, 2)}% of its height.`);
    parts.push(span <= 180 ? 'This is an encounter-scale crop: depict only these few buildings or pieces of terrain, never squeeze a whole town into it.'
      : span <= 2000 ? 'This is a district-scale crop: retain the actual density and building footprint sizes.'
        : 'This is a broad landscape view: individual small objects must remain proportionally tiny or unresolved.');
  }
  const typical = number(record(context.visibleScene).medianBuildingSpanMetres);
  if (typical && typical > 0) parts.push(`Measured reference: a typical sampled visible building spans approximately ${fixed(typical, 1)} m across its footprint.`);
  parts.push('Where buildings are present, use human-scale details as secondary anchors: ordinary doorways around 2 m high and storeys around 3 m high, unless the source architecture indicates otherwise. Do not add people as scale markers. Buildings must not become miniature models, giant blocks or mountain-sized structures. Whole-settlement population is context, not the number of buildings to fit inside this crop.');
  return parts.join(' ');
}

/** What the map knows of the place (web/src/v2/battlemap/facts.ts), and which of the images sent is its coloured key: the
 * second one, or the third when a battlemap is extended. 0: no key is sent. */
function placeKnowledge(context, layerImage) {
  const blocks = list(context.battlemapFacts).filter(block => typeof block === 'string' && block);
  if (layerImage > 1 && context.layerWords) blocks.push(`IMAGE ${layerImage} IS A COLOUR-CODED KEY of ${layerImage === 3 ? 'image 2, the procedural layout' : 'image 1'}, aligned with it pixel for pixel. It only says WHAT each area is: never paint its flat colours, and give every floor the natural colour of its own material whatever its colour in the key. ${context.layerWords}.`);
  return blocks.map(block => `\n\n${block}`).join('');
}

const PROMPT_LIMIT = 28000;
/** The description and the prompt sent to GPT Image. `settings` are the fields of the dialog. */
export function compilePrompt(source, settings) {
  const context = clean(source), cellMetres = Number(settings.cellMetres ?? 1.5), tactical = settings.output === 'battlemap', grid = settings.grid ?? 'square';
  const battlemap = battlemapAvailability(context, Number(settings.pixels ?? 1048576), cellMetres);
  if (tactical && !battlemap.eligible) throw Error(`Battlemap indisponible : ${battlemap.reason}`);
  const style = resolveStyle(settings.style ?? 'auto', context.sourceStyle ?? ''), fidelity = FIDELITY[settings.fidelity ?? 'strong'];
  if (!fidelity) throw Error('Fidélité inconnue.');
  const description = describeScene(context), override = settings.promptOverride;
  if (override !== undefined) {
    if (typeof override !== 'string' || !override.trim()) throw Error('Le prompt personnalisé ne peut pas être vide.');
    if (override.length > PROMPT_LIMIT) throw Error(`Le prompt personnalisé est limité à ${PROMPT_LIMIT} caractères pour ce moteur.`);
    return { description, prompt: override.trim(), style, customized: true, battlemap };
  }
  const opened = number(record(context.visibleScene).openedHouses) > 0;
  const kind = grid === 'hex' ? 'hexagonal' : 'square';
  const purpose = !tactical ? 'Create a finished environment illustration of precisely the captured area. '
    : 'Create a playable tabletop RPG battlemap of precisely the captured area. Preserve the source camera and ground footprint, with readable walkable ground, doorways, paths, cover and obstacles at human encounter scale. '
      + (opened ? 'Some houses are shown cut open, without their roof: their floors, inner walls, doors and windows are drawn. Keep every one of them open, never put a roof back, never move, add or remove an inner wall or a door; give their floors the material of the place and furnish each room plausibly, leaving the doorways clear. Keep the roofs of the other houses. Do not change street widths. '
        : 'Keep roofs, walls and courtyards where shown; do not invent interiors, remove roofs or change street widths. ')
      + (record(context.environment).moment ? 'Keep the ground crisp and readable, with minimal atmospheric occlusion. ' : 'Use clear restrained lighting, crisp ground detail and minimal atmospheric occlusion. ')
      + 'The atmosphere of the place shows in its objects, materials and light: no person and no animal. '
      + `No tokens, characters, UI, coordinates, labels, decorative borders or drawn grid. Tactical scale: ${fixed(cellMetres, 2)} m per ${kind} cell. `
      + (kind === 'hexagonal' ? 'For hexagons this is the distance between opposite faces and between neighbouring cell centres. ' : '')
      + 'Generate gridless artwork: never paint grid lines, cell outlines or coordinate marks into the image. '
      + (grid !== 'none' ? 'The application overlays a single measured grid after generation. ' : 'No grid will be drawn. ');
  const camera = tactical && number(context.standingDegrees) > 0 ? 'Keep the source camera exactly: it looks straight down from above the middle of the picture, so what stands near the middle is seen from above and what stands towards the edges leans slightly outwards and shows its inner wall faces. The ground itself is a flat plan at one scale. Do not introduce a horizon.'
    : (context.projection ?? 'orthographic') === 'orthographic' ? 'Keep a strictly top-down orthographic map; do not introduce a horizon or perspective.' : 'Keep the source camera angle and projection.';
  const prompt = 'Edit the supplied source image itself, using it as the authoritative visual reference. '
    + 'Reproduce this same place in the requested artistic style; do not create a different scene merely inspired by the description. '
    + `\n\nScene description: ${description.slice(0, 18000)}\n\n${scaleDirection(context)}\n\n${purpose}\n\n`
    + `Requested style: ${STYLES[style]}.\n\n${camera} ${fidelity} `
    + 'Preserve the relative positions and connectivity of street intersections, parcels, urban blocks, open spaces, terrain contours and water boundaries. '
    + 'Within that layout, create convincing complete architecture and freely develop materials, facades, roofs, vegetation and fine details appropriate to the culture and period. '
    + 'Achieve a finished, high-quality image in the requested style; replace neutral placeholder surfaces and simple block masses with rich, coherent visual detail. '
    + 'Where the description is incomplete or ambiguous, follow the source image. Do not infer weather, snow or a different biome from the culture alone. '
    + 'Use the specified architectural traditions without replacing the actual buildings with generic European castles or stereotypical monuments. '
    + 'The season, the hour, the weather and the direction of the light are those of the map and of the source image: keep them, whatever the culture or the style suggests, and add no sunset, night, fog, rain or snow of your own. '
    + 'Any lettering on the source image is a label of the map, not part of the place: leave it out and paint what lies under it. '
    + 'Keep distinct cultural districts in their original locations. Only depict features visible at this scale. '
    + (cultureOf(context).modern ? 'Vehicles, street furniture, signs and infrastructure of that period belong in the streets. Do not add labels, legends, UI or watermarks. '
      : 'Do not add labels, text, legends, UI, watermarks, modern vehicles or modern infrastructure unless explicitly part of the scene. ')
    + `Additional artistic request: ${String(settings.instruction ?? '').trim().slice(0, 3000) || 'None.'}`
    + (tactical ? placeKnowledge(context, Number(settings.layerImage ?? 0)) : '');
  return { description, prompt: prompt.slice(0, PROMPT_LIMIT), style, customized: false, battlemap };
}
