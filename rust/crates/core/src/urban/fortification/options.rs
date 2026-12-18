//! Opt-in wall morphology. Every disabled path returns before geometry or RNG work.

use crate::rng::Rng;
use crate::urban::{
    Enclosure, Layout, LayoutConfig, Point, Shape, Street, Surface, Work,
    composition, geometry as g, kinds, programme, roles, routing,
};
use super::geometry::{Cut, V, add, buffer, dir, disc, dist, normals, pt, quad};
use super::settle::settle;
use super::style::{culture_override, data, group, num};
use super::parameters;
use super::wall_index::{WallIndex, tol};

#[cfg(test)]
#[path = "options_tests.rs"]
mod tests;

pub(in super::super) fn keeps_citadel(culture: &str) -> bool {
    culture_override(culture).iter().rev().find_map(|v| v["innerEnclosure"].as_str())
        .or_else(|| group(culture)["innerEnclosure"].as_str()) == Some("citadel")
}

/// An actual gate square is public land; service selection then locates inns
/// and a suburb church around these same nuclei, using existing cultural demand.
pub(in super::super) fn prepare_options(layout: &mut Layout, cfg: &LayoutConfig, surface: Surface<'_>) {
    composition::prepare_gate_villages(layout, cfg, surface);
    if parameters::river_mode(cfg) == "bank-walls-chain" { river_works(layout,surface); }
}

/// The citadels of a town: inner circuits kept as `citadel` and `citadel` outworks.
pub(in super::super) fn citadels(layout:&Layout)->Vec<Shape> {
    layout.enclosures.iter().filter(|e|e.purpose=="citadel").map(|e|Shape {outer:e.path.clone(),holes:vec![]})
        .chain(layout.enclosures.iter().flat_map(|e|&e.outworks).filter(|w|w.kind=="citadel").map(|w|w.shape.clone())).collect()
}

/// Share of the towns keeping a citadel that seat their castle in it; the others keep it outside
/// (on a knoll of its own, or wherever its site rule sends it).
pub(in super::super) const CASTLE_IN_CITADEL: f64 = 0.8;

/// Whether a town keeping a citadel seats its castle (castle, keep or kasbah) inside it. Drawn per
/// town: its key and its centre, so towns of different maps sharing a key draw apart.
pub(in super::super) fn castle_in_citadel(key: &str, center: Point) -> bool {
    Rng::new(&format!("{key}@{:.0},{:.0}", center.x, center.y)).fork("castle-in-citadel").chance(CASTLE_IN_CITADEL)
}

/// Share of the towns left to the automatic choice, and without a castle on a knoll, whose seat of
/// power stands at their centre.
pub(in super::super) const CASTLE_AT_CENTRE: f64 = 0.35;

/// Whether the seat is asked at the centre outright (`castleSeat: "centre"`). Only then does a town
/// give up the bailey on its knoll: left to the automatic choice, a town with a knoll worth a castle
/// keeps it with its wall and streets as they were, and the draw of `castle_at_centre` only tells
/// which of the towns without one grew round their seat (`roles::services_for_layout`).
pub(in super::super) fn seat_forced_centre(cfg: &LayoutConfig) -> bool {
    cfg.castle_seat == "centre" && cfg.heights_castle != "force" && !cfg.power_high_ground
}

/// Whether the town grew round its seat of power (`castleSeat`): its manor, then its keep or castle,
/// stands by the main place (`roles::services_for_layout`) when no knoll carries a bailey. Drawn per
/// town from its key and its centre, never its population: the seat stays put while the town grows.
/// An explicit heights castle or power on the high ground keeps the heights.
pub(in super::super) fn castle_at_centre(cfg: &LayoutConfig, key: &str, center: Point) -> bool {
    if cfg.heights_castle == "force" || cfg.power_high_ground {
        return false;
    }
    match cfg.castle_seat.as_str() {
        "centre" => true,
        "heights" => false,
        _ => Rng::new(&format!("{key}@{:.0},{:.0}", center.x, center.y)).fork("castle-at-centre").chance(CASTLE_AT_CENTRE),
    }
}

/// The programme roles a citadel seats.
pub(in super::super) fn castle_role(role: &str) -> bool {
    matches!(role, "defence.castle" | "defence.keep" | "defence.kasbah")
}

/// The point the gate of the castle ward faces, when the lot of `allocation` on `block` is the
/// centre seat's own block and the town reached `seatWard.fromPopulation`: its castle then fills
/// the block (`parcels/landmark.rs` `ward`). The nearest place within `roles::CENTRE_REACH`, else
/// the town centre. `None` keeps today's form: a ruin or another role, a smaller town, a castle
/// sited elsewhere, a precinct block, or a block holding a castle or garrison circuit of its own.
pub(in super::super) fn seat_ward(layout: &Layout, pr: &programme::UrbanProgramme, allocation: &programme::Allocation, block: usize) -> Option<Point> {
    if !castle_role(&allocation.role) || f64::from(pr.population) < num(&data()["seatWard"], "fromPopulation", 2500.0) {
        return None;
    }
    let seat = pr.demands.iter().any(|d| d.id == allocation.demand_id && d.site == "seat")
        && pr.reservations.iter().any(|r| r.demand_id == allocation.demand_id && r.block == block);
    let own = layout.blocks.get(block).filter(|b| seat && kinds::precinct::role(&b.kind).is_none())?;
    let circuit = |e: &Enclosure| matches!(e.purpose.as_str(), "urban-castle" | "urban-garrison") && e.path.first().is_some_and(|&p| g::contains(&own.shape, p));
    if layout.enclosures.iter().any(circuit) {
        return None;
    }
    let centre = g::centroid(&own.shape);
    let place = layout.blocks.iter()
        .filter(|b| b.kind == "place" && b.shape.outer.len() >= 3)
        .map(|b| g::centroid(&b.shape))
        .filter(|&p| dist(p, centre) <= roles::CENTRE_REACH)
        .min_by(|&a, &b| dist(a, centre).total_cmp(&dist(b, centre)));
    Some(place.unwrap_or(layout.center))
}

/// `seatWard.minAreaM2`: the least lot a castle ward fills (`parcels/landmark.rs` `ward`).
pub(in super::super) fn seat_ward_min_area() -> f64 {
    num(&data()["seatWard"], "minAreaM2", 1800.0)
}

pub(in super::super) fn service_cost(layout:&Layout,d:&programme::Demand,p:Point)->f64 {
    composition::gate_service_cost(layout, d, p)
}

pub(super) fn river_works(layout:&mut Layout,surface:Surface<'_>) {
    if layout.enclosures.is_empty() {return;}
    // Independent per-street buffers, in parallel, flattened in street order.
    let streets:Vec<Shape>=crate::urban::par::map(&layout.streets,|_,s|g::ribbon(&s.path,
        &s.widths.iter().map(|w|w+2.0).collect::<Vec<_>>())).into_iter().flatten().collect();
    let clear=Cut::new(streets);
    let mut works=vec![];
    let mut spans:Vec<(Point,Point,V,f64,bool)>=vec![];
    // Sample complete streets, including bridge paths with an intermediate wet vertex.
    for st in layout.streets.iter().filter(|s|matches!(s.role.as_str(),"bridge"|"causeway")) {
        let mut entry=None; let mut previous=None;
        for w in st.path.windows(2) {
            let t=dir(w[0],w[1]);let steps=(dist(w[0],w[1])/2.0).ceil().max(1.0) as usize;
            for k in 0..=steps {
                let p=add(w[0],t,dist(w[0],w[1])*k as f64/steps as f64);
                if surface.wet(p) {if entry.is_none() {entry=previous;}}
                else if let Some(a)=entry.take() {
                    let width=st.widths.first().copied().unwrap_or(6.0);
                    if dist(a,p)>8.0 && spans.iter().all(|(b,c,_,_,_)|
                        dist(pt((a.x+p.x)*0.5,(a.y+p.y)*0.5),pt((b.x+c.x)*0.5,(b.y+c.y)*0.5))>40.0)
                        && layout.enclosures.iter().any(|e|e.path.windows(2).any(|w|
                            g::distance(a,w[0],w[1]).0<160.0 || g::distance(p,w[0],w[1]).0<160.0)) {
                        spans.push((a,p,dir(a,p),width,true));
                    }
                }
                previous=Some(p);
            }
        }
    }
    for gate in layout.enclosures.iter().flat_map(|e|&e.gatehouses).filter(|g|g.kind=="water") {
        let [a,b]=gate.passage;
        if dist(a,b)>8.0 && surface.wet(pt((a.x+b.x)*0.5,(a.y+b.y)*0.5)) && spans.iter().all(|(c,d,_,_,_)|
            dist(pt((a.x+b.x)*0.5,(a.y+b.y)*0.5),pt((c.x+d.x)*0.5,(c.y+d.y)*0.5))>40.0) {
            spans.push((a,b,dir(a,b),0.0,false));
        }
    }
    let mut occupied=Cut::new(layout.enclosures.iter().flat_map(|e|e.towers_detail.iter().map(|t|t.footprint.clone())
        .chain(e.gatehouses.iter().flat_map(|g|g.masses.clone())).chain(e.bastions.iter().map(|w|w.shape.clone()))).collect());
    let spec=&data()["riverWorks"];
    let r=num(&spec["bridge-tower"],"radiusM",4.0);
    let tower_pose=|bank:Point,inland:V,n:V,width:f64,occupied:&Cut| {
        for off in [r+3.0,r+7.0,r+12.0] {
            let center=add(add(bank,inland,off),n,width*0.5+r+2.0);
            let tower=disc(center,r,12,0.0);
            if tower.outer.iter().any(|&q|surface.wet(q)) || surface.wet(center)
                || clear.hits(&tower)>0.01 || occupied.hits(&tower)>0.01 {continue;}
            return Some((center,tower));
        }
        None
    };
    // A bank town can control the channel without having a bridge: choose
    // one reachable narrow reach, and build only facing towers and a chain.
    if spans.is_empty() {
        let mut reaches=vec![];
        for e in &layout.enclosures {
            let ns=normals(&e.path);
            for (i,w) in e.path.windows(2).enumerate() {
                let a=pt((w[0].x+w[1].x)*0.5,(w[0].y+w[1].y)*0.5);
                let n=ns[i];
                let Some(start)=(1..=40).map(|k|k as f64*2.0).find(|&d|surface.wet(add(a,n,d))) else {continue;};
                let Some(end)=(1..=150).map(|k|start+k as f64*2.0).find(|&d|!surface.wet(add(a,n,d))) else {continue;};
                if end-start<12.0 {continue;}
                reaches.push((end-start,add(a,n,start-2.0),add(a,n,end),n));
            }
        }
        if let Some((_,a,b,n))=reaches.into_iter().filter(|(_,a,b,t)| {
            let n=(-t.1,t.0);
            tower_pose(*a,(-t.0,-t.1),n,0.0,&occupied).is_some()
                && tower_pose(*b,*t,n,0.0,&occupied).is_some()
        }).min_by(|a,b|a.0.total_cmp(&b.0)) {
            spans.push((a,b,n,0.0,false));
        }
    }
    for (a,b,t,width,bridge) in spans {
        let n=(-t.1,t.0);
        let mut pair=vec![];
        for (bank,inland) in [(a,(-t.0,-t.1)),(b,t)] {
            if let Some((center,tower))=tower_pose(bank,inland,n,width,&occupied) {
                occupied.add(tower.clone());
                works.push(Work {kind:if bridge && pair.is_empty(){"bridge-tower"}else{"facing-tower"}.into(),
                    shape:tower,height_m:num(&spec["bridge-tower"],"heightM",12.0),passage:None});
                pair.push(center);
            }
            if !bridge {continue;}
            // A walled horseshoe on the bank, with the approach left as an open passage.
            let radius=num(&spec["bridgehead"],"radiusM",20.0);
            let center=add(bank,inland,radius*0.6);
            let outer=disc(center,radius,12,0.0);
            let inner=disc(center,radius-num(&spec["bridgehead"],"wallWidthM",2.0),12,0.0);
            for shape in occupied.from(clear.from(g::difference(&outer,&inner))).into_iter()
                .flat_map(|s|g::dry_clip(&surface,&s)).flat_map(|s|buffer(&s,-0.4))
                .filter(|s|g::area(s)>8.0 && s.outer.iter().all(|&p|!surface.wet(p))) {
                works.push(Work {kind:"bridgehead".into(),shape,height_m:6.0,passage:None});
            }
            let depth=num(&spec["bridge-gatehouse"],"depthM",8.0);
            for side in [-1.0,1.0] {
                    let lateral=[side*(width*0.5+2.0),side*(width*0.5+6.0)];
                    let gate=quad(add(bank,inland,depth),inland,n,[-depth*0.5,depth*0.5],
                        [lateral[0].min(lateral[1]),lateral[0].max(lateral[1])]);
                for shape in occupied.from(clear.from(g::dry_clip(&surface,&gate))) {
                    if g::area(&shape)>8.0 {works.push(Work {kind:"bridge-gatehouse".into(),shape,
                        height_m:10.0,passage:Some([bank,add(bank,inland,depth*2.0)])});}
                }
            }
        }
        if pair.len()==2 {
            let width=num(&spec["river-chain"],"widthM",1.2);
            for shape in g::ribbon(&pair,&[width]) {works.push(Work {kind:"river-chain".into(),
                shape,height_m:0.3,passage:Some([pair[0],pair[1]])});}
        }
    }
    if !works.is_empty() {
        layout.enclosures[0].reserve.extend(works.iter().filter(|w|w.kind!="river-chain").map(|w|w.shape.clone()));
        layout.enclosures[0].outworks.extend(works);
        settle(layout,surface);
    }
}

/// A reserved estate has a frontage but no public street inside the courtyard.
/// Join the gate to the street on that frontage after the trim, before gates
/// without a crossing close. The short drive ends just inside the courtyard.
pub(super) fn serve_estates(layout: &mut Layout, walls: &WallIndex, surface: Surface<'_>) -> Vec<Point> {
    let mut served = vec![];
    let grade = layout.config.as_ref().map_or(f64::INFINITY, |cfg| cfg.max_street_grade);
    for c in &walls.curtains {
        let e = &layout.enclosures[c.enclosure];
        if !matches!(e.purpose.as_str(), "urban-castle" | "cathedral-close") || e.gates.is_empty() {
            continue;
        }
        let crossings = walls.crossings(c, &layout.streets);
        let outward = normals(&e.path);
        for &gate in &e.gates {
            if crossings.iter().any(|&p| dist(p, gate) < tol::GATE_LINE) {
                continue;
            }
            let Some((edge, _)) = e.path.windows(2).enumerate()
                .min_by(|(_, a), (_, b)| g::distance(gate, a[0], a[1]).0.total_cmp(&g::distance(gate, b[0], b[1]).0))
            else { continue };
            let axis = outward[edge];
            let yard = add(gate, axis, -4.0);
            if !c.contains(yard) || surface.wet(yard) {
                continue;
            }
            // Only the facing street. A farther road behind a neighbouring lot
            // or on the other side of a second enclosure is not a frontage.
            let end = add(gate, axis, 16.0);
            let foot = layout.streets.iter()
                .filter(|s| !super::gate_budget::water_way(s, true))
                .flat_map(|s| s.path.windows(2))
                .filter_map(|w| g::segment_hit(gate, end, w[0], w[1]).map(|(_, p)| p))
                .filter(|&p| !c.contains(p) && dist(p, gate) > 0.5)
                .min_by(|&a, &b| dist(a, gate).total_cmp(&dist(b, gate)));
            let Some(foot) = foot else { continue };
            if !routing::segment_clear(surface, yard, foot, grade)
                || !super::connect::Ground::new(layout, walls, surface).clear(yard, foot, Some(c.enclosure), true)
                || c.path.windows(2).any(|w| g::segment_hit(yard, foot, w[0], w[1]).is_some_and(|(_, p)| dist(p, gate) > 0.01))
            {
                continue;
            }
            layout.streets.push(Street { path: vec![foot, yard], widths: vec![3.0; 2], rank: 2, role: "gate-street".into() });
            served.push(gate);
        }
    }
    served
}

/// Facility circuits sit within their reserved estates. The wall derivation
/// joins their gates to the frontage with `serve_estates`.
pub(in super::super) fn finish_options(layout:&mut Layout,cfg:&LayoutConfig,surface:Surface<'_>) {
    // The castle's bailey is the lord's garrison district, whatever the options.
    let castles:Vec<_>=layout.enclosures.iter().filter(|e|e.purpose=="castle")
        .map(|e|Shape {outer:e.path.clone(),holes:vec![]}).collect();
    if let Some(s)=&mut layout.structure {for d in &mut s.districts {
        if !d.quarters.is_empty() && d.quarters.iter().all(|&qi|layout.quarters.get(qi).is_some_and(|q|
            castles.iter().any(|c|g::contains(c,g::centroid(&q.shape))))) {
            d.role="garrison".into();d.label="Château".into();d.wealth=d.wealth.max(0.8);
        }
    }}
    if !cfg.old_enclosure_citadel {return;}
    let Some(pr)=&layout.programme else {return;};
    let estates:Vec<_>=pr.reservations.iter().filter_map(|r| {
        let d=pr.demands.iter().find(|d|d.id==r.demand_id)?;
        let purpose=match d.role.as_str() {"worship.cathedral"=>"cathedral-close",
            "defence.castle"|"defence.keep"|"defence.kasbah"=>"urban-castle",_=>return None};
        Some((r.shape.clone(),purpose,r.street))
    }).collect();
    for (shape,purpose,street) in estates {
        if g::area(&shape)<500.0 {continue;}
        let Some(inner)=buffer(&shape,-2.0).into_iter().max_by(|a,b|g::area(a).total_cmp(&g::area(b))) else {continue;};
        // The estate's outline is no curtain yet: no spike, pinched bay or thin lobe an architect would not build.
        // No needle before or after the repairs (medina-citadel-30k: a 1 m wide spike hid a thin arm from them).
        let inner=super::credible(&g::normalized(Shape {outer:g::unneedled(&inner.outer,2.0),holes:vec![]}),surface,super::Credibility::of("curtain",&layout.culture));
        let inner=g::normalized(Shape {outer:g::unneedled(&inner.outer,2.0),holes:vec![]});
        // A strip of land (isoperimetric quotient under 0.2: a band ten times longer than wide) is no precinct.
        let perimeter:f64=inner.outer.iter().zip(inner.outer.iter().cycle().skip(1)).map(|(&a,&b)|dist(a,b)).sum();
        if 4.0*std::f64::consts::PI*g::area(&inner)<0.2*perimeter*perimeter {continue;}
        let mut path=inner.outer.clone();path.push(path[0]);
        let gate=layout.streets.get(street).and_then(|s|path.windows(2)
            .filter(|w|dist(w[0],w[1])>6.0).map(|w|pt((w[0].x+w[1].x)*0.5,(w[0].y+w[1].y)*0.5))
            .min_by(|&a,&b| {
            let distance=|p|s.path.windows(2).map(|w|g::distance(p,w[0],w[1]).0).fold(f64::INFINITY,f64::min);
            distance(a).total_cmp(&distance(b))
        }));
        if path.iter().any(|&p|surface.wet(p)) {continue;}
        let edit_key = super::trace_key(purpose, &path);
        let edit = cfg.overrides.walls.get(&edit_key);
        if edit.is_some_and(|v| v.present == Some(false)) { continue; }
        let mut e = Enclosure {edit_key,path,kind:"wall".into(),style:"curtain".into(),purpose:purpose.into(),
            material:"stone".into(),curtain_width_m:1.2,height_m:5.0,gates:gate.into_iter().collect(),..Default::default()};
        // The precinct's wall plan: its one entry.
        super::gates::plan_records(&mut e, &[], false);
        if let Some(v) = edit {
            let pop = layout.structure.as_ref().map_or(1000, |s| s.metrics.planned_population as u32);
            let default = super::style::styled("curtain", &layout.culture, pop);
            let mut own = default.for_wall(Some(v), cfg, &layout.culture, pop).into_owned();
            own.attached = 0.0;
            e.kind = own.kind.clone();
            if v.gate_count.is_some() || v.gates.is_some() {
                let circuit = super::Circuit { gate_count: v.gate_count, placed: v.gates.as_deref(), pop, purpose, kind: &e.kind, curtain_width: own.curtain_width,
                    moat: own.ditch_width[1], grade: cfg.max_street_grade, squared: false, streets_turn: false,
                    key: &layout.key, improvisation: cfg.street_improvisation, style: &own.id, reopen: 0 };
                let (_, kept, _) = super::decide_with_gates(&inner, &mut layout.streets, &circuit, &e.gates, &[], surface);
                e.gates = kept.iter().map(|p| p.at).collect();
                super::gates::plan_records(&mut e, &kept, v.gates.is_none());
            }
            if v.style.is_some() || v.moat.is_some() {
                let predicted = super::Predicted {widths:[9.0,8.0,5.0,3.5,3.0],arterial:1,dwelling:[5.0;2]};
                let banks = composition::water_gates(&e.path, surface);
                let land = e.gates.len();
                let rng = Rng::new(&layout.key).fork(&e.edit_key);
                super::build(&mut e, land, &banks, &layout.streets, surface, &own, pop, &predicted, &rng);
            }
        }
        layout.enclosures.push(e);
    }
    // The retained circuit is an inhabited elite enclosure, not an opaque castle lot.
    let citadels:Vec<_>=layout.enclosures.iter().filter(|e|e.purpose=="citadel")
        .map(|e|Shape {outer:e.path.clone(),holes:vec![]}).collect();
    if let Some(s)=&mut layout.structure {for d in &mut s.districts {
        if d.quarters.iter().any(|&qi|layout.quarters.get(qi).is_some_and(|q|
            citadels.iter().any(|c|g::contains(c,g::centroid(&q.shape))))) {
            d.role="elite".into();d.label="Citadelle · quartier fermé".into();d.wealth=d.wealth.max(0.85);
        }
    }}
}
