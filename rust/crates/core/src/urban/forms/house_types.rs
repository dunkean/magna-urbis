//! The documented house types (`house_types.json`, sources in
//! docs/HOUSE_TYPES.md): shared parts make types, types make the list of a
//! pack or of a culture, and all of it is put together once. A lot takes an
//! occupant from its quarter and a type from its frontage, depth and means,
//! and with the type the plan of the house, its storeys, its roof, its walls
//! and its details. The ground of an odd lot decides alone.
use super::house_plans::{Court, Outline, Plan, Porch, Yard};
use crate::rng::Rng;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::{collections::BTreeMap, sync::OnceLock};

/// A material some houses of a type are built of: material, weight, lowest and highest wealth.
pub(super) type Ways = Vec<(String, f64, f64, f64)>;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(in crate::urban) struct HouseType {
    #[serde(skip)]
    pub id: String,
    /// Occupants it was built for.
    who: Vec<String>,
    pub frontage: [f64; 2],
    lot_depth: [f64; 2],
    wealth: [f64; 2],
    /// Depth of the street range (m).
    pub range: [f64; 2],
    pub wing: Option<Wing>,
    /// Height of the ground floor, and of the floors over it (m).
    pub ground: [f64; 2],
    pub storey: [f64; 2],
    /// Storeys under the eaves and their weight, from the poorest house to the richest.
    floors: Vec<(u32, f64)>,
    pub roof: Roof,
    /// Chance of a cross gable over the street wall.
    #[serde(default)]
    pub cross: f64,
    #[serde(default)]
    jetty: Jetty,
    /// Its upper floors withdraw from the street in steps.
    steps: Option<Steps>,
    #[serde(default)]
    pub portico: f64,
    pub porch: Option<Porch>,
    #[serde(default, rename = "plan")]
    plan: Plan,
    pub yard: Option<Yard>,
    pub court: Option<Court>,
    /// Ground between the street and the house (m).
    #[serde(default)]
    pub setback: [f64; 2],
    /// Height of its floor over the ground, on posts (m).
    #[serde(default)]
    pub posts: [f64; 2],
    /// Dwellings it was built for, by role; the ordinary ones when empty.
    #[serde(default)]
    roles: Vec<String>,
    /// The large house of its culture, which a mansion takes.
    #[serde(default)]
    grand: bool,
    /// Where the fire burns.
    pub hearth: Hearth,
    /// How its smoke leaves the house.
    #[serde(default)]
    pub smoke: Smoke,
    /// What its stacks are built of.
    #[serde(default = "brick")]
    pub stack: String,
    walls: Ways,
    covers: Ways,
    /// Width of one bay (m).
    pub bay: f64,
    /// Width of one dwelling (m) of a row under one roof.
    pub unit: Option<f64>,
    pub front: Front,
    #[serde(default)]
    streets: Streets,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Roof {
    #[serde(default)]
    pub form: Form,
    /// Slope (degrees); none on a terrace.
    #[serde(default)]
    pub pitch: [f64; 2],
    #[serde(default)]
    pub ridge: Ridge,
    #[serde(default)]
    pub gable: Gable,
    /// Height of the wall round a terrace (m).
    #[serde(default)]
    pub parapet: [f64; 2],
    /// Chance that the stair comes out on the terrace.
    #[serde(default)]
    pub up: f64,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Form { #[default] Gable, Hip, Gablet, Mansard, Terrace, Shed, Cone, Dome, Barrel, Tent }

impl Form {
    /// Its name among the roofs of `forms::roof`.
    pub fn kind(self) -> &'static str {
        match self {
            Form::Gable => "gable",
            Form::Hip => "hip",
            Form::Gablet => "gablet",
            Form::Mansard => "mansard",
            Form::Terrace => "flat",
            Form::Shed => "shed",
            Form::Cone => "cone",
            Form::Dome => "dome",
            Form::Barrel => "barrel",
            Form::Tent => "tent",
        }
    }
}

/// The streets a type stands on.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct Streets {
    /// `main` (ranks 0 and 1), `street` (2), `lane` (3 and over); empty: all.
    on: Vec<String>,
    /// Share of those streets this type lines without a break, drawn once per street; it stands on no other.
    run: Option<f64>,
}

fn brick() -> String { "brick".into() }

/// How far each floor stands over the one below (m): one measure for all, or a list from the first floor up, the last serving the rest.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Jetty { Every(f64), Floors(Vec<f64>) }
impl Default for Jetty {
    fn default() -> Self { Jetty::Every(0.0) }
}

/// From the storey `above` (the street's is 0) up, every `each` storeys stand `depth` metres further back.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Steps { above: u32, each: u32, depth: f64 }

/// A rear wing along one party wall.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Wing {
    /// Share of the frontage it takes, and its length (m).
    pub width: [f64; 2],
    pub length: [f64; 2],
    pub floors: u32,
    pub chance: f64,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Ridge { #[default] Along, Across }

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Gable { #[default] Plain, Stepped }

/// `Middle`: a kitchen without daylight in the depth of the house, its flue beside the ridge.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Hearth { Along, Side, Middle, Court, None }

/// A stack through the roof, a small roofed vent on the ridge, a collar round a hole in the roof, or nothing one can see.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Smoke { #[default] Stack, Vent, Hole, None }

/// Chances of the street wall; its drawing (the other fields) belongs to the page.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(in crate::urban) struct Front {
    pub shop: f64,
    pub passage: f64,
    /// Height of the storage floors in the gable (m).
    pub loft: Option<f64>,
    /// A part of the upper floors built out over the street: on how many houses, its share of the front, how far out (m).
    pub oriel: Option<Oriel>,
    /// Limewashes of its plastered walls and their weight.
    wash: Vec<(String, f64)>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Oriel {
    pub chance: f64,
    pub share: [f64; 2],
    pub depth: [f64; 2],
    #[serde(rename = "closed")]
    _closed: Closed,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Closed { Glazed, Lattice }

/// Who lives in the house, and what it changes there.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Trade {
    #[serde(skip)]
    pub id: String,
    wealth: [f64; 2],
    /// Weight by role of the quarter, `*` in the others.
    quarters: BTreeMap<String, f64>,
    #[serde(default)]
    zones: Vec<String>,
    /// The occupant of a lot with a shop.
    #[serde(default)]
    mixed: bool,
    pub shop: Option<f64>,
    /// Chance of an outbuilding in the yard.
    pub yard: Option<f64>,
    /// Most storeys.
    pub floors: Option<u32>,
    #[serde(default, rename = "workshop")]
    _workshop: bool,
    #[serde(default, rename = "loft")]
    _loft: bool,
    #[serde(default, rename = "lights")]
    _lights: bool,
    #[serde(default, rename = "plan")]
    _plan: String,
    #[serde(default, rename = "attic")]
    _attic: String,
}

/// The house of a lot: its type, and who lives there.
#[derive(Clone, Copy, Debug)]
pub(in crate::urban) struct Home {
    pub t: &'static HouseType,
    pub who: &'static Trade,
    pub fit: Fit,
}

impl Home {
    /// Whether its ranges stand around a court; one alone on its lot has none.
    pub fn has_court(&self) -> bool { self.fit != Fit::Alone && self.t.court.is_some() }
}

/// How a house takes its lot, the best first.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(in crate::urban) enum Fit {
    /// Its own plan, between the widths it was built at.
    Whole,
    /// A front wider than it ever was: several side by side under one roof, or one at its greatest width beside a yard.
    Wide,
    /// No room for its plan: its street range alone.
    Alone,
}

/// A house where its lot laid it, with the wall it shows the street: nothing looks for that wall again.
#[derive(Clone, Copy, Debug)]
pub(in crate::urban) struct Laid {
    pub home: Home,
    pub wall: [crate::urban::Point; 2],
    /// Depth of the porch the lot left in front of it (m).
    pub porch: f64,
}

impl Laid {
    /// Whether the first body of the lot is still the street range: a ruin or a farmyard may have taken its place.
    pub(in crate::urban) fn stands(&self, parts: &[(crate::urban::Shape, &str)]) -> bool {
        parts.first().is_some_and(|(s, label)| *label == "building" && s.holes.is_empty() && (self.home.t.round() && s.outer.len() == 16 || s.outer.len() == 4) && (self.home.t.round() || self.wall.iter().all(|w| s.outer.iter().any(|p| (p.x - w.x).hypot(p.y - w.y) < 0.01))))
    }
}

/// What a street takes of a list of types.
#[derive(Clone, Copy, Debug)]
struct Street {
    kind: &'static str,
    /// The type that lines it from end to end.
    lined: Option<&'static str>,
}

impl Street {
    fn new(types: &'static Types, rank: usize, id: &str) -> Street {
        let bare = Street { kind: match rank { 0 | 1 => "main", 2 => "street", _ => "lane" }, lined: None };
        let mut at = Rng::new(id).fork("house-run").float();
        let lined = types.iter().filter(|(t, _)| bare.on(t)).find(|(t, _)| t.streets.run.is_some_and(|share| { at -= share; at < 0.0 }));
        Street { lined: lined.map(|(t, _)| t.id.as_str()), ..bare }
    }
    fn on(&self, t: &HouseType) -> bool {
        t.streets.on.is_empty() || t.streets.on.iter().any(|s| s == self.kind)
    }
    fn lines(&self, t: &HouseType) -> bool {
        self.lined == Some(t.id.as_str())
    }
    fn holds(&self, t: &HouseType) -> bool {
        self.on(t) && (t.streets.run.is_none() || self.lines(t))
    }
}

/// The ordinary dwellings of a town.
const HOMES: [&str; 6] = ["dwelling", "dwelling.row", "dwelling.house", "dwelling.shop", "dwelling.townhouse", "dwelling.tenement"];
impl HouseType {
    fn serves(&self, role: &str) -> bool {
        if self.roles.is_empty() { HOMES.contains(&role) } else { self.roles.iter().any(|r| r == role) }
    }
    pub fn round(&self) -> bool {
        self.yard.as_ref().is_some_and(|y| y.set[0].shape == Outline::Round)
    }
    /// How many houses of this type stand side by side on a front wider than one: as many as it takes, three at most; one under a
    /// ridge that runs back from the street.
    pub fn abreast(&self, front: f64) -> u32 {
        if self.unit.is_some() || self.plan != Plan::Row || self.roof.ridge == Ridge::Across || front <= 1.05 * self.frontage[1] { return 1; }
        let n = (front / self.frontage[1]).ceil().min(3.0);
        if front / n < 0.93 * self.frontage[0] { (n - 1.0).max(1.0) as u32 } else { n as u32 }
    }
    /// Whether its plan lays every body of the lot, and not the street range alone.
    pub fn composed(&self) -> bool {
        self.court.is_some() || self.yard.as_ref().is_some_and(|y| y.apart() || y.set.len() > 1 || self.round())
    }
    /// One of the materials of a body with its own.
    pub fn way(ways: &'static Ways, wealth: f64, rng: &mut Rng) -> &'static str { way(ways, wealth, rng) }
    /// Storeys of a house of these means (0..1): the richer climb further in the type's own range.
    pub fn storeys(&self, means: f64, rng: &mut Rng) -> u32 {
        let total: f64 = self.floors.iter().map(|f| f.1).sum();
        let mut x = (0.55 * rng.float() + 0.45 * means.clamp(0.0, 1.0)) * total;
        for &(n, w) in &self.floors {
            if x < w { return n; }
            x -= w;
        }
        self.floors.last().map_or(1, |f| f.0)
    }
    /// How far a floor (1: the first above the street) stands over the one below, and whether all do alike.
    pub fn jetty(&self, floor: u32) -> f64 {
        match &self.jetty { Jetty::Every(d) => *d, Jetty::Floors(list) => list.get(floor.max(1) as usize - 1).or(list.last()).copied().unwrap_or(0.0) }
    }
    /// How far a floor stands behind the street wall under its steps.
    pub fn step(&self, floor: u32) -> f64 {
        self.steps.filter(|s| floor >= s.above).map_or(0.0, |s| s.depth * (1 + (floor - s.above) / s.each.max(1)) as f64)
    }
    pub fn even_jetty(&self) -> bool {
        matches!(self.jetty, Jetty::Every(_))
    }
    pub fn lowest(&self) -> u32 {
        self.floors.iter().map(|f| f.0).min().unwrap_or(1)
    }
    /// A tent or a snow house is all roof: its wall is its cover.
    pub fn wall(&'static self, wealth: f64, rng: &mut Rng) -> &'static str {
        way(if self.walls.is_empty() { &self.covers } else { &self.walls }, wealth, rng)
    }
    pub fn cover(&'static self, wealth: f64, rng: &mut Rng) -> &'static str {
        way(&self.covers, wealth, rng)
    }
    pub fn wash(&'static self, rng: &mut Rng) -> Option<&'static str> {
        let washes = || self.front.wash.iter().map(|(colour, weight)| (colour.as_str(), *weight));
        pick(washes(), rng.float() * washes().map(|w| w.1).sum::<f64>())
    }
}

fn way(ways: &'static Ways, wealth: f64, rng: &mut Rng) -> &'static str {
    let usable = || ways.iter().filter(|w| (w.2..=w.3).contains(&wealth.clamp(0.0, 1.0)));
    let at = rng.float() * usable().map(|w| w.1).sum::<f64>();
    pick(usable().map(|w| (w, w.1)), at).map_or(ways[0].0.as_str(), |w| w.0.as_str())
}

/// The entry under `at` in a run of weights.
fn pick<T>(entries: impl Iterator<Item = (T, f64)>, mut at: f64) -> Option<T> {
    let mut last = None;
    for (entry, weight) in entries.filter(|e| e.1 > 0.0) {
        if at < weight { return Some(entry); }
        at -= weight;
        last = Some(entry);
    }
    last
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    _doc: String,
    parts: BTreeMap<String, Value>,
    trades: BTreeMap<String, Trade>,
    types: BTreeMap<String, Map<String, Value>>,
    packs: BTreeMap<String, List>,
    cultures: BTreeMap<String, List>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct List {
    types: BTreeMap<String, Shares>,
    #[serde(default)]
    parts: Vec<String>,
}

/// Weight of a type by zone of the town; it has no house in the others.
type Shares = BTreeMap<String, f64>;
type Types = Vec<(HouseType, Shares)>;
struct Data {
    trades: Vec<Trade>,
    packs: BTreeMap<String, Types>,
    cultures: BTreeMap<String, Types>,
}

fn lay(under: &mut Value, over: &Value) {
    match (under, over) {
        (Value::Object(under), Value::Object(over)) => {
            for (key, value) in over { lay(under.entry(key).or_insert(Value::Null), value); }
        }
        (under, over) => *under = over.clone(),
    }
}

fn source() -> Source {
    crate::data::typed("house_types").unwrap_or_else(|e| panic!("house_types.json: {e}"))
}

fn data() -> &'static Data {
    static DATA: OnceLock<Data> = OnceLock::new();
    DATA.get_or_init(|| {
        let Source { parts, mut trades, types, packs, cultures, .. } = source();
        let part = |id: &str| parts.get(id).unwrap_or_else(|| panic!("house_types.json: no part {id}"));
        let list = |list: &List| -> Types {
            list.types.iter().map(|(id, shares)| {
                let mut own = types.get(id).unwrap_or_else(|| panic!("house_types.json: no type {id}")).clone();
                let mut whole = Value::Object(Map::new());
                for id in own.remove("parts").iter().flat_map(|p| p.as_array().into_iter().flatten()).filter_map(Value::as_str) { lay(&mut whole, part(id)); }
                lay(&mut whole, &Value::Object(own));
                for id in &list.parts { lay(&mut whole, part(id)); }
                let t: HouseType = serde_json::from_value(whole).unwrap_or_else(|e| panic!("house_types.json: {id}: {e}"));
                assert!(t.who.iter().all(|w| trades.contains_key(w)), "house_types.json: {id} names an unknown trade");
                assert!((t.plan == Plan::Yard) == t.yard.is_some() && (t.plan == Plan::Court) == t.court.is_some(), "house_types.json: {id}: a yard or a court goes with its plan");
                assert!(t.yard.iter().all(|y| y.set[0].size[1] == t.range && ["front", "middle", "back"].contains(&y.set[0].at.as_str())), "house_types.json: {id}: the main body of a yard stands in its depth, as deep as the range");
                (HouseType { id: id.clone(), ..t }, shares.clone())
            }).collect()
        };
        let (packs, cultures) = [packs, cultures].map(|lists| lists.iter().map(|(id, l)| (id.clone(), list(l))).collect()).into();
        for (id, trade) in &mut trades { trade.id = id.clone(); }
        Data { trades: trades.into_values().collect(), packs, cultures }
    })
}

/// A lot as the types read it (m). `quarter`: role of its district.
#[derive(Clone, Copy)]
pub(in crate::urban) struct Lot<'a> {
    /// What the town makes of it.
    pub role: &'a str,
    pub zone: &'a str,
    pub quarter: &'a str,
    /// The town put a shop on it.
    pub mixed: bool,
    pub frontage: f64,
    pub depth: f64,
    pub wealth: f64,
    pub seed: &'a str,
    /// Seed of who lives there: a house drawn again keeps its household.
    pub household: &'a str,
    /// Its street, by a name all its lots share, and the rank of it.
    pub street: &'a str,
    pub rank: usize,
}

/// Whether a culture builds chimneys, by its documented houses; one without any keeps those of its kit.
pub(in crate::urban) fn chimneys(culture: &str) -> bool {
    data().cultures.get(culture).is_none_or(|types| types.iter().any(|(t, _)| t.smoke == Smoke::Stack && !matches!(t.hearth, Hearth::Court | Hearth::None)))
}

/// Services kept in a large house of the town, with a sign over its door: nothing else tells them from its neighbours.
pub(in crate::urban) fn housed(role: &str, culture: &str) -> bool {
    match role {
        "commerce.inn" | "commerce.tavern" | "civic.healer" | "civic.infirmary" => true,
        // The baths of Rome's heirs keep their vaulted rooms in a row.
        "civic.bathhouse" => !matches!(culture, "byzantine-greek" | "roman-core" | "javanese-courts"),
        _ => false,
    }
}

/// The types of a culture, or else of its pack, that serve a role, the best first: those built for it; for a mansion the large
/// houses, for a court house those with a court, for a compound those with a yard or a court, for a farm those of the villages;
/// then any home of theirs, rather than a house of no people.
pub(in crate::urban) fn serving(culture: &str, pack: &str, role: &str) -> Option<Vec<Vec<&'static HouseType>>> {
    let data = data();
    let types = data.cultures.get(culture).or_else(|| data.packs.get(pack))?;
    let of = |wanted: &dyn Fn(&HouseType, &Shares) -> bool| types.iter().filter(|(t, shares)| wanted(t, shares)).map(|(t, _)| t).collect::<Vec<_>>();
    let home = |t: &HouseType| t.roles.is_empty() || t.roles.iter().any(|r| r == "dwelling.house");
    let mut groups = vec![of(&|t, _| t.serves(role))];
    if role.starts_with("dwelling") || housed(role, culture) {
        groups.push(match role {
            r if housed(r, culture) => of(&|t, _| t.grand),
            "dwelling.mansion" => of(&|t, _| t.grand),
            "dwelling.courtyard" => of(&|t, _| home(t) && t.court.is_some()),
            "dwelling.compound" => of(&|t, _| home(t) && (t.court.is_some() || t.yard.is_some())),
            "dwelling.farm" => of(&|t, shares| home(t) && shares.get("village").is_some_and(|s| *s > 0.0)),
            _ => vec![],
        });
        // A farm is a house, a barn and a yard: one of the town has neither.
        if role != "dwelling.farm" { groups.push(of(&|t, _| home(t))); }
    }
    groups.retain(|g| !g.is_empty());
    (!groups.is_empty()).then_some(groups)
}

/// The house of an ordinary lot, None where no type of its culture, or else of its pack, fits.
/// `stands`: whether the walls of a type find their place on it, and how.
pub(in crate::urban) fn choose(culture: &str, pack: &str, lot: &Lot, stands: impl Fn(&HouseType, Fit) -> bool) -> Option<Home> {
    let data = data();
    let types = data.cultures.get(culture).or_else(|| data.packs.get(pack))?;
    // A zone its list says nothing of is built like the edge of the town.
    let zone = [lot.zone, "edge", "faubourg", "middle"].into_iter().find(|z| types.iter().any(|(_, shares)| shares.get(*z).is_some_and(|s| *s > 0.0)))?;
    let share = |shares: &Shares| shares.get(zone).copied().unwrap_or(0.0);
    let holds = |r: [f64; 2], v: f64| (r[0]..=r[1]).contains(&v);
    // Nobody poor keeps a mansion.
    let wealth = lot.wealth.clamp(if lot.role == "dwelling.mansion" { 0.7 } else { 0.0 }, 1.0);
    let (mut rng, mut who) = (Rng::new(lot.seed).fork("house-type"), Rng::new(lot.household).fork("house-type"));
    // The first draw of this stream is the household's.
    rng.float();
    // Who the houses of this culture are built for: no other trade lives there.
    let served = || data.trades.iter().filter(|w| types.iter().any(|(t, _)| t.who.contains(&w.id)));
    // Where nobody is so rich or so poor, the household is of the nearest trade.
    let span = served().fold([1.0, 0.0], |s: [f64; 2], t| [s[0].min(t.wealth[0]), s[1].max(t.wealth[1])]);
    let means = wealth.max(span[0]).min(span[1]);
    let trades = || served().filter(|t| holds(t.wealth, means) && (t.zones.is_empty() || t.zones.iter().any(|z| z == zone)))
        .map(|t| (t, t.quarters.get(lot.quarter).or_else(|| t.quarters.get("*")).copied().unwrap_or(0.0) * if lot.mixed && !t.mixed { 0.05 } else { 1.0 }));
    // Where nobody of these means lives in this zone, whoever has them elsewhere.
    let off = |t: &Trade| (t.wealth[0] - means).max(means - t.wealth[1]).max(0.0);
    let who = pick(trades(), who.float() * trades().map(|t| t.1).sum::<f64>()).or_else(|| served().min_by(|a, b| off(a).total_cmp(&off(b))))?;
    let street = Street::new(types, lot.rank, lot.street);
    if let Some((t, _)) = types.iter().find(|(t, _)| street.lines(t) && stands(t, Fit::Whole)) { return Some(Home { t, who, fit: Fit::Whole }); }
    let fits = types.iter().filter(|(t, shares)| street.holds(t) && share(shares) > 0.0 && holds(t.frontage, lot.frontage) && holds(t.lot_depth, lot.depth) && holds(t.wealth, wealth) && stands(t, Fit::Whole));
    let suited = suiting(fits.collect(), who);
    match pick(suited.iter().map(|(t, shares)| (t, share(shares))), rng.float() * suited.iter().map(|(_, shares)| share(shares)).sum::<f64>()) {
        Some(t) => Some(Home { t, who, fit: Fit::Whole }),
        // The ground of an odd lot decides alone among the houses of its zone, a farm of the villages never standing in the town
        // before them; and neither the zone nor the street any more where nothing else is left.
        None => {
            let of = |fit: Fit, own: bool| other(types, |t, shares| street.holds(t) && (share(shares) > 0.0) == own, who, lot, fit, &stands);
            [true, false].into_iter().filter(|own| *own || lot.role.starts_with("dwelling"))
                .find_map(|own| [Fit::Whole, Fit::Wide, Fit::Alone].into_iter().find_map(|fit| of(fit, own)))
                .or_else(|| [Fit::Whole, Fit::Wide, Fit::Alone].into_iter().find_map(|fit| other(types, |_, _| true, who, lot, fit, &stands)))
        }
    }
}

/// The houses built for a trade among those that fit, all of them where none is: the household came first, and keeps its trade in
/// an ordinary house.
fn suiting<'a>(fits: Vec<&'a (HouseType, Shares)>, who: &Trade) -> Vec<&'a (HouseType, Shares)> {
    if fits.iter().any(|(t, _)| t.who.contains(&who.id)) { fits.into_iter().filter(|(t, _)| t.who.contains(&who.id)).collect() } else { fits }
}

/// Of the types whose walls stand here, one for a household of this wealth, else the nearest to it. On a front wider than all
/// of them, those that leave the least of it bare.
fn other(types: &'static Types, here: impl Fn(&HouseType, &Shares) -> bool, who: &'static Trade, lot: &Lot, fit: Fit, stands: impl Fn(&HouseType, Fit) -> bool) -> Option<Home> {
    let (mut rng, wealth) = (Rng::new(lot.seed).fork("house-type-odd"), lot.wealth.clamp(0.0, 1.0));
    let off = |t: &HouseType| (t.wealth[0] - wealth).max(wealth - t.wealth[1]).max(0.0);
    let bare = |t: &HouseType| if fit == Fit::Wide { (lot.frontage - t.frontage[1] * t.abreast(lot.frontage) as f64).max(0.0) } else { 0.0 };
    let all: Vec<_> = types.iter().filter(|(t, shares)| here(t, shares) && stands(t, fit)).collect();
    let widest = all.iter().map(|(t, _)| bare(t)).fold(f64::INFINITY, f64::min) + 2.0;
    let fits = suiting(all.into_iter().filter(|(t, _)| bare(t) <= widest).collect(), who);
    let least = fits.iter().map(|(t, _)| off(t)).fold(f64::INFINITY, f64::min);
    let near = || fits.iter().filter(|(t, _)| off(t) < least + 0.01).map(|(t, shares)| (t, shares.values().sum::<f64>()));
    let t = pick(near(), rng.float() * near().map(|f| f.1).sum::<f64>())?;
    Some(Home { t, who, fit })
}

/// Every type by culture, and a house of one of them (tests).
#[cfg(test)]
pub(in crate::urban) fn named(culture: &str, id: &str) -> Home {
    let t = &data().cultures[culture].iter().find(|(t, _)| t.id == id).unwrap_or_else(|| panic!("no {id}")).0;
    Home { t, who: data().trades.iter().find(|w| t.who.contains(&w.id)).unwrap(), fit: Fit::Whole }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lot_takes_a_type_that_holds_it_and_none_otherwise() {
        fn lot(frontage: f64, wealth: f64, seed: &str) -> Lot<'_> {
            Lot { role: "dwelling.house", zone: "core", quarter: "commoner", mixed: false, frontage, depth: 30.0, wealth, seed, household: seed, street: "a", rank: 2 }
        }
        for i in 0..200 {
            let seed = format!("lot-{i}");
            fn of(culture: &str, lot: &Lot) -> Option<Home> { choose(culture, "EUR-MED", lot, |_, _| true) }
            assert!(matches!(of("hanseatic", &lot(7.0, 0.8, &seed)).unwrap().t.id.as_str(), "giebelhaus" | "traufenhaus"));
            assert_eq!(of("european-organic", &lot(6.0, 0.1, &seed)).unwrap().t.id, "jettied-row");
            // Beyond the fronts of every type, the ground decides alone: a house whose walls stand there, or none.
            let odd = lot(90.0, 0.9, &seed);
            assert!(of("italian-comune", &odd).is_some());
            assert!(choose("italian-comune", "EUR-MED", &odd, |_, _| false).is_none());
            // A village its list says nothing of has the houses of the edge.
            assert!(of("hanseatic", &Lot { zone: "village", ..lot(7.0, 0.8, &seed) }).is_some());
        }
    }

    #[test]
    fn the_quarter_gives_the_occupant() {
        let count = |quarter: &str, zone: &str, mixed, wealth, who: &str| (0..200).filter(|i| {
            let seed = format!("who-{i}");
            choose("european-organic", "", &Lot { role: "dwelling.house", zone, quarter, mixed, frontage: 7.0, depth: 30.0, wealth, seed: &seed, household: &seed, street: "a", rank: 2 }, |_, _| true).unwrap().who.id == who
        }).count();
        assert!(count("craft:weavers", "middle", false, 0.3, "weaver") > 100);
        assert!(count("port", "middle", false, 0.2, "fisher") > 90);
        // A house never takes the trade of its household away: on fronts only houses without weavers hold, as many live there.
        let weavers = |frontage| (0..200).filter(|i| {
            let seed = format!("who-{i}");
            choose("european-organic", "", &Lot { role: "dwelling.house", zone: "middle", quarter: "craft:weavers", mixed: false, frontage, depth: 30.0, wealth: 0.3, seed: &seed, household: &seed, street: "a", rank: 2 }, |_, _| true).unwrap().who.id == "weaver"
        }).count();
        assert!([7.0, 13.0, 60.0].map(weavers).iter().all(|n| *n == weavers(7.0)));
        assert!(count("gardens", "edge", false, 0.3, "gardener") > 100 && count("gardens", "core", false, 0.3, "gardener") == 0);
        assert!(count("commoner", "core", true, 0.5, "shopkeeper") > 150);
    }

    /// The common lots of a list always find a house, and the library holds nothing idle.
    #[test]
    fn every_list_houses_its_common_lots_and_no_part_is_idle() {
        let source = source();
        let lists = || source.packs.values().chain(source.cultures.values());
        for id in source.types.keys() { assert!(lists().any(|l| l.types.contains_key(id)), "type {id} is in no list"); }
        for id in source.parts.keys() {
            let used = source.types.values().any(|t| t["parts"].as_array().unwrap().iter().any(|p| p == id)) || lists().any(|l| l.parts.contains(id));
            assert!(used, "part {id} is in no type");
        }
        for id in source.trades.keys() { assert!(data().packs.values().chain(data().cultures.values()).flatten().any(|(t, _)| t.who.contains(id)), "no type is built for the {id}"); }
        for (culture, list) in &source.cultures {
            // Where a list has no house, the culture keeps its kit.
            for zone in ["core", "middle", "edge", "faubourg"].into_iter().filter(|z| list.types.values().any(|s| s.get(*z).is_some_and(|w| *w > 0.0))) { for frontage in [5.5, 6.5, 7.5, 9.0] { for depth in [16.0, 24.0, 36.0] { for wealth in [0.1, 0.35, 0.6] {
                for rank in 1..=3 {
                    let lot = Lot { role: "dwelling.house", zone, quarter: "", mixed: false, frontage, depth, wealth, seed: "common", household: "common", street: "a", rank };
                    assert!(choose(culture, "", &lot, |_, _| true).is_some(), "{culture} {zone} {frontage} x {depth} at {wealth}, rank {rank}");
                }
            } } } }
        }
    }

    /// What a street imposes runs along it without a break and stands nowhere else.
    #[test]
    fn a_lined_street_holds_one_type_and_the_others_none_of_it() {
        let types = &data().cultures["italian-comune"];
        let run = types.iter().find(|(t, _)| t.streets.run.is_some()).map(|(t, _)| t).expect("a type that lines streets");
        let (mut lined, mut streets) = (0, 0);
        for s in 0..200 {
            let street = format!("street-{s}");
            let homes: Vec<_> = (0..12).map(|i| {
                let (seed, frontage) = (format!("{s}-{i}"), 5.5 + 0.25 * i as f64);
                choose("italian-comune", "", &Lot { role: "dwelling.house", zone: "core", quarter: "", mixed: false, frontage, depth: 30.0, wealth: 0.6, seed: &seed, household: &seed, street: &street, rank: 1 }, |_, _| true).unwrap().t.id.clone()
            }).collect();
            let n = homes.iter().filter(|id| **id == run.id).count();
            assert!(n == 0 || n == homes.len(), "{homes:?}");
            lined += usize::from(n > 0);
            streets += 1;
        }
        let share = lined as f64 / streets as f64;
        assert!((share - run.streets.run.unwrap()).abs() < 0.12, "{share}");
    }
}
