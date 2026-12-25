"""Deterministic scene descriptions; the procedural world remains authoritative."""
import json
import math
from pathlib import Path
from .battlemap import ground_frame, validate as validate_output

def _table(name):
    return json.loads((Path(__file__).parent / "web" / name).read_text(encoding="utf-8"))


# The page and this service read the same tables: the words of each style, the look and the mood of each culture.
STYLES = {key: style["prompt"] for key, style in _table("styles.json").items()}
CULTURES = _table("cultures.json")
# Traditions named beside the main one when their buildings are seen.
VISUAL_TRADITIONS = {"egyptian-planned", "egyptian-organic", "aztec", "inca", "roman-core", "japanese", "japanese-jokamachi", "chinese", "european-organic", "medina"}
FIDELITY = {
    "strong": "Keep the source framing, street topology, block and parcel boundaries, shoreline, river courses, bridges and landmark positions. Freely enrich the buildings, materials, vegetation and fine details within that fixed plan, in the requested style.",
    "balanced": "Keep the source framing, street topology, urban blocks, water courses and landmark positions. Freely reinterpret architecture, materials and small details within that plan, in the requested style.",
    "free": "Keep the source plan, street topology, water courses and framing. Freely redesign the visual details, architecture, materials and atmosphere in the requested style.",
}
# Prompt vocabulary is independent of the language used by catalogue/UI labels.
MATERIAL_NAMES = {
    "MAT-WATTLE-DAUB": "wattle and daub", "MAT-COB": "cob earth walls",
    "MAT-ADOBE": "adobe bricks", "MAT-RAMMED-EARTH": "rammed earth",
    "MAT-MUD-PLASTER": "mud plaster", "MAT-TIMBER-POST": "timber posts and beams",
    "MAT-LOG": "stacked logs", "MAT-STONE-DRY": "dry stone",
    "MAT-STONE-MORTAR": "rubble masonry", "MAT-STONE-ASHLAR": "ashlar stone",
    "MAT-THATCH": "grass thatch", "MAT-REED": "reeds and rushes",
    "MAT-TILE-CLAY": "fired clay tiles", "MAT-WOOD-SHINGLES": "wood shingles",
    "MAT-SLATE": "slate and stone roofing slabs", "MAT-HALF-TIMBER": "exposed timber framing",
    "MAT-BURNT-BRICK": "fired brick", "MAT-BAMBOO": "bamboo", "MAT-PALM": "palm leaves",
    "MAT-RAISED-POST": "wooden piles and stilts", "MAT-PLASTER-LIME": "lime plaster and stucco",
    "MAT-CORAL": "coral limestone", "MAT-BASALT": "basalt", "MAT-BARK": "bark",
    "MAT-FELT": "felt", "MAT-HIDE": "animal hides", "MAT-TURF": "peat and turf",
    "MAT-CHALK": "chalk", "MAT-SHELLSTONE": "shell limestone",
    "MAT-CLINKER": "volcanic scoria", "MAT-ICE-SNOW": "compacted snow",
    "MAT-MEGALITH": "megalithic monoliths", "MAT-WOOD-MORTISE": "timber with complex joinery",
    "MAT-ROCKCUT": "rock-cut stone", "MAT-DRIFTWOOD": "driftwood",
    "MAT-WOVEN-TEXTILE": "woven textile", "MAT-BONE": "structural bone",
    "MAT-CORDAGE": "cordage of unspecified fibre", "MAT-LIMESTONE": "limestone",
}
CULTURE_NAMES = {
    "roman-core": "Roman", "roman": "Roman", "inca": "Inca", "aztec": "Aztec",
    "egyptian-planned": "Egyptian", "egyptian-organic": "Egyptian",
    "european-organic": "European", "medieval": "European", "bastide": "European bastide",
    "japanese": "Japanese", "japanese-jokamachi": "Japanese", "chinese": "Chinese",
    "javanese-courts": "Javanese", "medina": "North African", "elven": "elven", "dwarven": "dwarven",
    "indian-temple": "Indian temple", "necropolis": "necropolis", "russian-kremlin": "Russian kremlin and posad",
    "byzantine-greek": "Byzantine", "venetian-lagoon": "Venetian lagoon", "persian": "Persian",
    "ottoman": "Ottoman", "sahel": "Sahelian", "hanseatic": "Hanseatic", "korean": "Korean",
    "wizard-city": "wizard", "gnomish": "gnomish", "stilt-town": "marsh-dwelling stilt-house",
    "barbarian": "Germanic", "barbarian-celtic": "Celtic ringfort", "barbarian-norse": "Norse farmstead",
    "norse-ringfort": "Norse ring fortress", "maya": "Maya", "khmer": "Khmer",
    "celtic-oppidum": "Celtic oppidum", "orcish": "orcish", "halfling": "halfling",
    "kraal": "African kraal", "native-iroquoian": "Iroquoian longhouse", "native-pueblo": "Pueblo",
    "native-plains": "Plains Native American tipi", "nomad-camp": "steppe nomad",
    "swahili-stone-town": "Swahili stone", "drow-enclave": "drow", "duergar-hold": "duergar",
    "myconid-colony": "myconid", "nubian-fortified": "fortified Nubian",
    "mesopotamian": "Mesopotamian courtyard", "levantine-tell": "fortified Levantine tell",
    "oasis-caravan": "Central Asian caravan oasis", "ksar-oasis": "Maghrebi oasis ksar",
    "yoruba": "Yoruba compound", "himalayan-terraces": "Tibetan and Ladakhi terraced",
    "newar": "Nepalese Newar", "indus-planned": "planned Harappan",
    "mississippian": "Mississippian", "al-andalus": "Andalusian courtyard",
    "italian-comune": "Italian communal", "flemish-cloth-town": "Flemish cloth-trading",
    "rynek-town": "Central European market-square", "slavic-gord": "Slavic fortified",
    "caucasian-highland": "Georgian and Armenian fortified highland", "ethiopian-highland": "Ethiopian highland",
    "great-zimbabwe": "Zimbabwean dry-stone", "hausa-kano": "Hausa earth-walled",
    "hadhrami-tower": "Hadhrami tower-house", "rajput-fort": "Rajput fortress",
    "dravidian-temple": "South Indian temple", "bagan": "Burmese royal",
    "vietnamese-citadel": "Vietnamese citadel", "tibetan-monastery": "Tibetan monastic",
    "mongol-ordu": "Mongol yurt", "maori-pa": "Maori fortified terraced",
    "pnw-plank-village": "Pacific Northwest plank-house", "inuit-camp": "Inuit winter",
    "siberian-camp": "Siberian reindeer-herder tent", "guarani-village": "Guarani longhouse",
    "budj-bim": "Australian Budj Bim stone", "lizardfolk-swamp": "lizardfolk lakeside stilt-house",
    "merfolk-tidal": "merfolk tidal shore and sea-cave", "giant-hold": "giant megalithic",
    "goblin-warren": "goblin hillside warren",
}


def clean(value, depth=0):
    if depth > 8:
        return None
    if isinstance(value, dict):
        return {str(k)[:80]: clean(v, depth + 1) for k, v in list(value.items())[:80]
                if not any(x in str(k).lower() for x in ("password", "token", "apikey", "api_key", "secret"))}
    if isinstance(value, (list, tuple)):
        return [clean(v, depth + 1) for v in value[:40]]
    if isinstance(value, str):
        return value[:3000]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value if isinstance(value, (str, int, float, bool, type(None))) else str(value)[:300]


def resolve_style(style, source):
    if style != "auto":
        if style not in STYLES:
            raise ValueError("Style inconnu.")
        return style
    source = str(source).lower()
    if "cadastre" in source or "cadastral" in source:
        return "cadastre"
    if "satellite" in source:
        return "satellite"
    if "fantasy-color" in source:
        return "watercolor"
    if any(x in source for x in ("parchment", "parchemin", "fantasy-ink", "illuminated")):
        return "parchment"
    if any(x in source for x in ("engraving", "gravure", "blueprint")):
        return "engraving"
    if any(x in source for x in ("geographic", "topographic", "copernicus", "relief", "biomes")):
        return "geographic"
    return "photorealistic" if "render" in source or "real" in source else "atlas"


def words(value):
    """Human-readable labels, never a serialized configuration object."""
    return " ".join(str(value or "").replace("_", " ").replace("-", " ").split())[:300]


def record(value):
    return value if isinstance(value, dict) else {}


def number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None


def culture_name(value, label=None):
    return CULTURE_NAMES.get(value) or words(value or label)


def material_name(material):
    material_id = material.get("id", "")
    if material_id in MATERIAL_NAMES:
        return MATERIAL_NAMES[material_id]
    # A new native material can still use its English pattern category without
    # leaking a localized label. External contexts may supply their own captions.
    if str(material_id).startswith("MAT-"):
        return words(material.get("pattern"))
    return words(material.get("label") or material.get("pattern"))


def cultural_identity(value, label=None, era=None):
    # Broad art-direction periods for the application's cultural presets, not
    # invented dates for individual buildings. An applied house era wins.
    periods = {"roman-core": "ancient", "roman": "ancient", "egyptian-planned": "ancient", "egyptian-organic": "ancient", "inca": "pre-Columbian", "aztec": "pre-Columbian",
               "european-organic": "medieval", "medieval": "medieval", "bastide": "medieval",
               "japanese": "medieval", "japanese-jokamachi": "medieval", "chinese": "pre-modern",
               "medina": "medieval", "indian-temple": "pre-modern", "javanese-courts": "pre-modern",
               "byzantine-greek": "medieval", "hanseatic": "medieval", "venetian-lagoon": "medieval",
               "korean": "pre-modern", "ottoman": "Ottoman-era", "persian": "pre-modern", "sahel": "pre-modern"}
    name = culture_name(value, label)
    era = era if isinstance(era, str) else None
    period = {"A": "ancient", "M": "medieval", "ancient": "ancient", "medieval": "medieval"}.get(era)
    if not period and era and era != "any":
        period = words(era)
    period = period or periods.get(value, "")
    return f"{period} {name}" if period and period.lower() not in name.lower() else name


def describe_camera(context):
    projection, camera = context.get("projection", "orthographic"), record(context.get("camera"))
    if projection == "orthographic":
        return "A strictly top-down aerial view", "The view is an orthographic map, looking vertically down at 90 degrees; map zoom does not define a physical camera altitude."
    if projection == "globe":
        return "A globe view", "Keep the source globe curvature and framing."
    angle = number(camera.get("viewAngleDegrees"))
    pitch = number(camera.get("pitch"))
    if angle is None and pitch is not None and 0 <= pitch <= math.pi / 2:
        angle = math.degrees(pitch)
    above = number(camera.get("heightAboveTargetMetres"))
    distance = number(camera.get("distance"))
    if above is None and distance is not None and distance > 0 and angle is not None:
        above = distance * math.sin(math.radians(angle))
    view = ("A near-horizontal view" if angle is not None and angle < 15 else
            "A near-vertical aerial view" if angle is not None and angle >= 75 else "An elevated oblique aerial view")
    measurements = []
    if angle is not None and 0 <= angle <= 90:
        measurements.append(f"looking down {angle:.0f} degrees below the horizon")
    if above is not None and above >= 0:
        measurements.append(f"approximately {above:,.0f} metres above the target terrain")
    if measurements:
        view += " (" + ", ".join(measurements) + ")"
    details = []
    altitude = number(camera.get("altitudeMetres"))
    if altitude is not None:
        details.append(f"Camera altitude is approximately {altitude:,.0f} metres above the terrain datum.")
    heading = number(camera.get("azimuthDegrees"))
    if heading is not None:
        details.append(f"The viewing azimuth is {heading % 360:.0f} degrees in the map coordinate frame.")
    exaggeration = number(camera.get("exaggeration"))
    if exaggeration is not None and exaggeration != 1:
        details.append(f"The reference relief uses {exaggeration:g} times vertical exaggeration; camera clearance is measured in the rendered scene.")
    return view, " ".join(details)


def settlement_kind(population=None, size=None):
    population = number(population)
    if population is not None and population > 0:
        return next(kind for limit, kind in [(200, "hamlet"), (1200, "village"), (20000, "town"), (100000, "city"), (1000000, "metropolis"), (math.inf, "megacity")] if population < limit)
    return {"hamlet": "hamlet", "village": "village", "town": "town", "city": "city", "capital": "city"}.get(size, "settlement")


def main_culture(context):
    """The culture of the most populated town in sight, else the one of the recipe."""
    generation, architecture = record(context.get("generation")), record(context.get("architecture"))
    settlements = [s for s in (context.get("settlements") or []) if isinstance(s, dict)]
    primary = max(settlements, key=lambda s: number(s.get("population")) or 0) if settlements else {}
    return (primary.get("urbanCulture") or primary.get("culture") or generation.get("culture")
            or next((c for c in architecture.get("traditions") or [] if isinstance(c, str)), None) or record(architecture.get("settings")).get("culture"))


def is_underground(context):
    environment = record(context.get("environment"))
    places = (environment.get("biome"), context.get("biome"), record(context.get("generation")).get("biome"), environment.get("relief"))
    return any(word in str(place or "") for place in places for word in ("underdark", "cavern"))


def describe_scene(context):
    environment, generation, architecture = (record(context.get(k)) for k in ("environment", "generation", "architecture"))
    settlements = [s for s in (context.get("settlements") or []) if isinstance(s, dict)]
    relief = str(environment.get("relief") or "")
    terrains = {"flat": "plain", "plain": "plain", "hills": "hilly landscape", "mountains": "mountain landscape",
                "mountain": "mountain landscape", "valley": "valley", "coast": "coastal landscape", "cavern": "underground cavern", "mixed": "varied terrain"}
    climate = str(environment.get("climate") or "")
    climates = {"mediterranean": "Mediterranean", "temperate": "temperate", "oceanic": "oceanic", "cold": "cold",
                "arid": "arid", "desert": "arid", "tropical": "tropical", "tundra": "tundra"}
    terrain, climate = terrains.get(relief, words(relief)), climates.get(climate, words(climate))
    biome = words(environment.get("biome") or context.get("biome") or generation.get("biome"))
    snow = environment.get("snowCover") is True or environment.get("snow") is True or any(term in biome.lower() for term in ("snow-covered", "snow covered", "snowy", "enneig"))
    if snow and relief in ("mountain", "mountains"):
        terrain = "snow-covered mountains"
    setting = " ".join(filter(None, [climate, terrain]))
    primary = max(settlements, key=lambda s: number(s.get("population")) or 0) if settlements else {}
    measured = record(context.get('visibleScene')).get('measured') is True
    configured_city = not measured and generation.get("workflow") != "environment" and bool(generation.get("culture"))
    has_city = bool(settlements or configured_city or architecture.get("traditions") or record(context.get('visibleScene')).get('sampledBuildings'))
    traditions = [c for c in architecture.get("traditions", []) if isinstance(c, str)]
    culture_id = main_culture(context)
    house_config = record(record(architecture.get("settings")).get("house_config"))
    era = primary.get("era") or generation.get("era") or architecture.get("era") or house_config.get("era")
    culture = cultural_identity(culture_id, primary.get("cultureDescription") or generation.get("cultureDescription"), era) if has_city else ""
    population = number(primary.get("population", generation.get("population")))
    kind = settlement_kind(population, generation.get("size"))
    city = f"{culture + ' ' if culture else ''}{kind}"
    subject = f"{'an' if city[:1].lower() in 'aeiou' and not city.startswith('European') else 'a'} {city}" if has_city else "a natural terrain landscape"
    if has_city and population is not None and population > 0:
        subject += f" of approximately {population:,.0f} inhabitants"
    extent = record(context.get('extentMetres'))
    diameter = 2 * (number(primary.get('radiusMetres')) or 0)
    if diameter and number(extent.get('width')) and extent['width'] < diameter * 1.2:
        subject = 'a visible local section of ' + subject
    if len(settlements) > 1:
        subject = f"a regional landscape with {len(settlements)} visible settlements, including {subject}"
    camera, camera_details = describe_camera(context)
    article = "" if terrain.endswith("mountains") else "an " if setting[:1].lower() in "aeiou" else "a "
    summary = f"{camera} of {subject}" + (f" in {article}{setting}" if setting else "") + "."
    if biome:
        summary += f" Biome: {biome}."
    if environment.get('ambience') == 'night':
        summary += ' The captured scene is at night.'
    sentences = [summary] + ([camera_details] if camera_details else [])
    character = CULTURES.get(culture_id, {}) if has_city else {}
    if character.get("look"):
        sentences.append(f"Its architecture: {character['look']}.")
    second = CULTURES.get(generation.get("secondCulture") or "") if has_city and culture_id == generation.get("culture") else None
    if second:
        sentences.append(f"Other quarters are of a second culture, {cultural_identity(generation['secondCulture'], None, None)}: {second['look']}; {second['life']}.")
    if is_underground(context):
        sentences.append("The whole place lies in an immense underground cavern: rock walls and stalactites fade into darkness, and there is no sky, no sun, no daylight and no green vegetation. All light comes from lamps, fires, glowing fungi and crystals.")
    if character.get("life"):
        sentences.append(f"Its daily life and objects, outdoors and where they suit the season and the hour: {character['life']}.")
    if environment.get("moment"):
        sentences.append(str(environment["moment"]))
    if biome:
        sentences.append(f"The available biome estimate is {biome}." if environment.get("biomeEvidence") else f"The landscape biome is {biome}.")
    if environment.get("environment") and environment["environment"] != "mixed":
        sentences.append(f"The surrounding ground environment is {words(environment['environment'])}.")
    if snow and relief not in ("mountain", "mountains"):
        sentences.append("Snow cover is part of the scene.")
    temperature = number(environment.get("meanTemperatureC", environment.get("temperature")))
    rain = number(environment.get("annualRainMm", environment.get("precipitation")))
    if temperature is not None:
        sentences.append(f"The reported mean temperature is approximately {temperature:g} degrees Celsius.")
    if rain is not None:
        sentences.append(f"Annual precipitation is approximately {rain:g} mm.")
    low, high = number(environment.get("minHeight")), number(environment.get("maxHeight"))
    if low is not None and high is not None:
        sentences.append(f"Reported terrain elevation ranges from {low:,.0f} to {high:,.0f} metres.")
    if environment.get("biomeEvidence"):
        sentences.append(words(environment["biomeEvidence"]).rstrip(".") + ".")
    for index, settlement in enumerate(settlements):
        name = words(settlement.get("name"))
        tradition = cultural_identity(settlement.get("urbanCulture") or settlement.get("culture"), settlement.get("cultureDescription"), settlement.get("era") or era)
        kind = settlement_kind(settlement.get("population"))
        detail = f"The {tradition + ' ' if tradition else ''}{kind}" + (f' named "{name}"' if name else f" (visible settlement {index + 1})")
        population = number(settlement.get("population"))
        if population is not None and population > 0:
            detail += f" has approximately {population:,.0f} inhabitants in the complete settlement"
        screen = record(settlement.get("screen")); x, y = number(screen.get("x")), number(screen.get("y"))
        if x is not None and y is not None:
            if 0 <= x <= 1 and 0 <= y <= 1:
                detail += f"; its centre lies {('towards the left' if x < .33 else 'towards the right' if x > .67 else 'near the horizontal centre')} and {('towards the top' if y < .33 else 'towards the bottom' if y > .67 else 'near the vertical centre')} of the image"
            else:
                detail += "; its centre is outside the crop, so depict only its visible outskirts"
        sentences.append(detail + ".")
    if not settlements and configured_city and number(generation.get("population")):
        sentences.append(f"The configured whole-settlement population is approximately {generation['population']:,.0f} inhabitants; only the portion shown in the image should be depicted.")
    # A sampled native recipe/pack id is not a second urban culture. In particular,
    # a generic fort recipe must not turn an Aztec city into a Rajput city.
    explicit_architecture = record(architecture.get("settings")).get("culture")
    traditions = list(dict.fromkeys(cultural_identity(c, era=era) for c in traditions
                                   if not culture_id or c == culture_id or c == explicit_architecture or c in VISUAL_TRADITIONS))
    if traditions:
        sentences.append("Visible building traditions include " + ", ".join(traditions[:8]) + ".")
    roofs = [words(r) for r in architecture.get("roofSystems", []) if isinstance(r, str)]
    if roofs:
        sentences.append("Visible roof forms include " + ", ".join(roofs[:10]) + ".")
    materials = [name for m in architecture.get("materials", []) if isinstance(m, dict) and (name := material_name(m))]
    if materials:
        sentences.append("Construction materials identified on the visible buildings include " + ", ".join(dict.fromkeys(materials)) + ".")
    storeys = [n for n in architecture.get("storeys", []) if number(n) is not None]
    if storeys:
        sentences.append(f"The sampled visible buildings have between {min(storeys):g} and {max(storeys):g} storeys.")
    visible_scene = record(context.get('visibleScene'))
    water = record(visible_scene.get('water'))
    if water.get('river') or (not visible_scene.get('sampledTerrainCells') and generation.get("river") and generation["river"] not in ("none", "0")):
        sentences.append("The map contains a river; reproduce its visible course from the image rather than adding a new channel.")
    if water.get('sea') or (not visible_scene.get('sampledTerrainCells') and generation.get("coast") and generation["coast"] not in ("none", "0")):
        sentences.append("The map includes a coast; retain the shoreline exactly where it is visible in the image.")
    extent = record(context.get("extentMetres"))
    if number(extent.get("width")) and number(extent.get("height")):
        sentences.append(f"The captured extent is approximately {extent['width']:,.0f} by {extent['height']:,.0f} metres.")
    if not has_city:
        sentences.append("No settlement is identified in the supplied scene context; do not invent urban development.")
    if water.get('lake'):
        sentences.append('Lake water is identified within the visible crop; retain its visible boundaries.')
    elevation = record(visible_scene.get('elevationMetres'))
    if number(elevation.get('min')) is not None and number(elevation.get('max')) is not None:
        sentences.append(f"Sampled visible terrain elevations range from {elevation['min']:.0f} to {elevation['max']:.0f} metres above the map datum.")
    return summary, " ".join(sentences)


def scale_direction(context):
    frame = ground_frame(context)
    extent = frame or record(context.get('extentMetres'))
    width, height = number(extent.get('width')), number(extent.get('height'))
    parts = []
    if width and height:
        qualifier = 'approximate horizontal target-plane footprint' if context.get('projection') == 'perspective' else 'visible ground rectangle'
        parts.append(f"Real-world scale: the {qualifier} is {width:,.1f} m wide by {height:,.1f} m high, edge to edge; these are metres, not kilometres.")
        if frame and frame.get('perspective'):
            parts.append('Perspective scale varies with depth; the footprint is not a constant metres-per-pixel scale. Preserve the source foreshortening.')
        else:
            parts.append(f"A 1.50 m ground length occupies {150/width:.2f}% of the image width and {150/height:.2f}% of its height.")
        span = max(width, height)
        parts.append('This is an encounter-scale crop: depict only these few buildings or pieces of terrain, never squeeze a whole town into it.' if span <= 180 else
                     'This is a district-scale crop: retain the actual density and building footprint sizes.' if span <= 2000 else
                     'This is a broad landscape view: individual small objects must remain proportionally tiny or unresolved.')
    typical = number(record(context.get('visibleScene')).get('medianBuildingSpanMetres'))
    if typical and typical > 0:
        parts.append(f"Measured reference: a typical sampled visible building spans approximately {typical:.1f} m across its footprint.")
    parts.append('Where buildings are present, use human-scale details as secondary anchors: ordinary doorways around 2 m high and storeys around 3 m high, unless the source architecture indicates otherwise. Do not add people as scale markers. Buildings must not become miniature models, giant blocks or mountain-sized structures. Whole-settlement population is context, not the number of buildings to fit inside this crop.')
    return ' '.join(parts)


def place_knowledge(context, layer_image):
    """What the map knows of the place, and which of the images sent is its coloured key (0: none)."""
    blocks = [block for block in context.get("battlemapFacts") or [] if isinstance(block, str) and block]
    if layer_image > 1 and context.get("layerWords"):
        target = "image 2, the procedural layout" if layer_image == 3 else "image 1"
        blocks.append(f"IMAGE {layer_image} IS A COLOUR-CODED KEY of {target}, aligned with it pixel for pixel. It only says WHAT each area is: never paint its flat colours, and give every floor the natural colour of its own material whatever its colour in the key. {context['layerWords']}.")
    return "".join(f"\n\n{block}" for block in blocks)


def compile_prompt(context, settings):
    context = clean(context)
    battlemap = validate_output(context, settings)
    style = resolve_style(settings.get("style", "auto"), context.get("sourceStyle", ""))
    fidelity = settings.get("fidelity", "strong")
    if fidelity not in FIDELITY:
        raise ValueError("Fidélité inconnue.")
    projection = context.get("projection", "orthographic")
    camera = ("Keep a strictly top-down orthographic map; do not introduce a horizon or perspective."
              if projection == "orthographic" else "Keep the source camera angle and projection.")
    summary, description = describe_scene(context)
    scale = scale_direction(context)
    tactical = settings.get('output', 'illustration') == 'battlemap'
    if tactical and (number(context.get("standingDegrees")) or 0) > 0:
        camera = ("Keep the source camera exactly: it looks straight down from above the middle of the picture, so what stands near the middle is seen from above and what stands towards the edges leans slightly outwards and shows its inner wall faces. "
                  "The ground itself is a flat plan at one scale. Do not introduce a horizon.")
    cell_metres = battlemap['cellMetres']
    grid_measure = f'{cell_metres:.2f} m'
    grid_kind = 'hexagonal' if settings.get('grid') == 'hex' else 'square'
    grid_direction = (f'Tactical scale: {grid_measure} per {grid_kind} cell. '
                      + ('For hexagons this is the distance between opposite faces and between neighbouring cell centres. ' if grid_kind == 'hexagonal' else '')
                      + 'Generate gridless artwork: never paint grid lines, cell outlines or coordinate marks into the image. '
                      + ('The application overlays a single measured grid after generation. ' if settings.get('grid', 'square') != 'none' else 'No grid will be drawn. '))
    purpose = ('Create a playable tabletop RPG battlemap of precisely the captured area. Preserve the source camera and ground footprint, with readable walkable ground, doorways, paths, cover and obstacles at human encounter scale. '
               + ('Some houses are shown cut open, without their roof: their floors, inner walls, doors and windows are drawn. Keep every one of them open, never put a roof back, never move, add or remove an inner wall or a door; give their floors the material of the place and furnish each room plausibly, leaving the doorways clear. Keep the roofs of the other houses. Do not change street widths. '
                  if ((context.get('visibleScene') or {}).get('openedHouses') or 0) > 0
                  else 'Keep roofs, walls and courtyards where shown; do not invent interiors, remove roofs or change street widths. ') +
               ('Keep the ground crisp and readable, with minimal atmospheric occlusion. ' if record(context.get("environment")).get("moment") else 'Use clear restrained lighting, crisp ground detail and minimal atmospheric occlusion. ') +
               
               'The atmosphere of the place shows in its objects, materials and light: no person and no animal. '
               f'No tokens, characters, UI, coordinates, labels, decorative borders or drawn grid. {grid_direction}'
               if tactical else 'Create a finished environment illustration of precisely the captured area. ')
    instruction = str(settings.get("instruction", "")).strip()[:3000]
    details = ("Preserve the relative positions and connectivity of street intersections, parcels, urban blocks, open spaces, terrain contours and water boundaries. "
               "Within that layout, create convincing complete architecture and freely develop materials, facades, roofs, vegetation and fine details appropriate to the culture and period. ")
    prompt = ("Edit the supplied source image itself, using it as the authoritative visual reference. "
              "Reproduce this same place in the requested artistic style; do not create a different scene merely inspired by the description. "
              f"\n\nScene description: {description[:18000]}\n\n{scale}\n\n{purpose}\n\n"
              f"Requested style: {STYLES[style]}.\n\n"
              f"{camera} {FIDELITY[fidelity]} "
              f"{details}"
              "Achieve a finished, high-quality image in the requested style; replace neutral placeholder surfaces and simple block masses with rich, coherent visual detail. "
              "Where the description is incomplete or ambiguous, follow the source image. Do not infer weather, snow or a different biome from the culture alone. "
              "Use the specified architectural traditions without replacing the actual buildings with generic European castles or stereotypical monuments. "
              "The season, the hour, the weather and the direction of the light are those of the map and of the source image: keep them, whatever the culture or the style suggests, and add no sunset, night, fog, rain or snow of your own. "
              "Any lettering on the source image is a label of the map, not part of the place: leave it out and paint what lies under it. "
              "Keep distinct cultural districts in their original locations. Only depict features visible at this scale. "
              + ("Vehicles, street furniture, signs and infrastructure of that period belong in the streets. Do not add labels, legends, UI or watermarks. " if CULTURES.get(main_culture(context), {}).get("modern") else
                 "Do not add labels, text, legends, UI, watermarks, modern vehicles or modern infrastructure unless explicitly part of the scene. ") +
              f"Additional artistic request: {instruction or 'None.'}"
              + (place_knowledge(context, int(settings.get("layerImage") or 0)) if tactical else ""))
    # CLIP in SDXL has a short context; prioritize the concrete subject and style.
    architecture = record(context.get("architecture"))
    roofs = ", ".join(words(r) for r in architecture.get("roofSystems", [])[:2])
    materials = ", ".join(name for m in architecture.get("materials", [])[:2] if isinstance(m, dict) and (name := material_name(m)))
    short_architecture = (f" Roof forms: {roofs}." if roofs else "") + (f" Materials: {materials}." if materials else "")
    generation = record(context.get("generation"))
    settlements = [s for s in context.get("settlements", []) if isinstance(s, dict)]
    primary = max(settlements, key=lambda s: number(s.get("population")) or 0) if settlements else {}
    natural = "natural terrain landscape" in summary
    visual_tradition = '' if natural else CULTURES.get(main_culture(context), {}).get("look", "")
    geometry = ("Keep the reference framing, terrain forms, shorelines, water courses and vegetation zones. "
                "Resolve natural ground textures, coherent shadows and readable relief. " if natural else
                "Keep the reference street topology, urban blocks, open squares, bridge positions, water courses and camera framing. "
                "Within that fixed plan, freely turn the placeholder masses into convincing complete buildings, with richly detailed materials, facades, roofs, gardens and coherent shadows. ")
    _, camera_details = describe_camera(context)
    local_prompt = (f"Transform the supplied reference image into a finished, high-quality image in this style: {STYLES[style]}. {summary} {scale} {purpose} {camera} {camera_details} "
                    f"{visual_tradition + '. ' if visual_tradition else ''}{short_architecture} "
                    "Depict only the visible crop of this place, not the entire settlement or a new panorama. "
                    f"{geometry}"
                    "No text, labels or interface. "
                    f"{instruction}")
    if natural:
        local_prompt += " No settlement is identified; do not invent urban development."
    reference_mode = settings.get('referenceMode', 'source')
    if reference_mode in ('source+edges', 'source+depth'):
        guide = 'white structural contours on black' if reference_mode == 'source+edges' else 'a grayscale depth map'
        local_prompt += (f" Image 1 is the source view. Image 2 is {guide} of the same scene: use it only to constrain the street layout, framing and volumes, not as an output style. "
                         "Keep the exact positions and connections of the roads and water from these aligned references while freely refining architecture and surface detail.")
    elif reference_mode == 'edges':
        local_prompt += " The reference image contains structural contours only: preserve their plan and camera framing while freely creating complete architecture in the requested style."
    # SDXL's complete caption is chunked through both CLIP encoders in local.py.
    # Put style/culture before generic preservation instructions.
    fast_prompt = (f"{STYLES[style]}. {summary} {scale} {purpose} {camera} {camera_details} {visual_tradition + '. ' if visual_tradition else ''}{short_architecture} "
                   f"{geometry} No text or labels. {instruction}")
    customized = "promptOverride" in settings
    if customized:
        override = settings["promptOverride"]
        limit = {"fast": 3000, "quality": 6000, "cloud": 28000}.get(settings.get("mode", "cloud"), 28000)
        if not isinstance(override, str) or not override.strip():
            raise ValueError("Le prompt personnalisé ne peut pas être vide.")
        if len(override) > limit:
            raise ValueError(f"Le prompt personnalisé est limité à {limit} caractères pour ce moteur.")
        prompt = fast_prompt = local_prompt = override.strip()
    return {"description": description, "prompt": prompt[:28000], "fastPrompt": fast_prompt, "localPrompt": local_prompt[:6000], "style": style,
            "customized": customized, "battlemap": battlemap,
            "negativePrompt": "text, labels, user interface, distorted geography, misplaced bridges, redesigned street plan"}


def dimensions(width, height, pixels, multiple=16):
    if not (1 <= width <= 16384 and 1 <= height <= 16384):
        raise ValueError("Dimensions de capture invalides.")
    scale = math.sqrt(pixels / (width * height))
    w, h = max(multiple, round(width * scale / multiple) * multiple), max(multiple, round(height * scale / multiple) * multiple)
    return w, h
