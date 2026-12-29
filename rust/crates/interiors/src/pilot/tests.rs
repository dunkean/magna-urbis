use super::*;
use serde_json::Value;

fn sample(id: &str) -> Card {
    let v: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    serde_json::from_value(v[id]["card"].clone()).unwrap()
}

#[test]
fn walk_after_edits_reports_the_actual_room_even_in_a_cellar() {
    let mut floors = plan(&sample("storey"), "2").unwrap().storeys;
    for r in &mut floors[1].rooms {
        r.outline.reverse();
    }
    assert!(check_edit(floors.clone(), 0, &[]).unwrap().is_empty());
    floors.reverse();
    for stair in floors.iter_mut().flat_map(|s| &mut s.stairs) {
        std::mem::swap(&mut stair.foot, &mut stair.head);
    }
    assert!(check_edit(floors.clone(), 1, &[]).unwrap().is_empty());
    floors[0].doors.clear();
    let issues = check_edit(floors, 1, &[]).unwrap();
    assert!(!issues.is_empty());
    assert!(issues.iter().all(|&(i, _)| i == 0));
}

#[test]
fn walker_uses_the_partition_width_of_the_edited_floor() {
    use crate::{Door, geometry::at};
    let room = |x, end| Room {
        kind: Use::Passage,
        area: 5. * (end - x),
        body: 0,
        zone: None,
        outline: vec![at(x, 0.), at(end, 0.), at(end, 5.), at(x, 5.)],
    };
    let door = |x, y, rooms: (usize, Option<usize>)| Door {
        at: at(x, y),
        along: at(0., 1.),
        width: 1.,
        front: rooms.1.is_none(),
        rooms,
    };
    let floor = Storey {
        rooms: vec![room(0., 3.), room(3., 4.1), room(4.1, 7.)],
        doors: vec![
            door(0., 1., (0, None)),
            door(3., 1., (0, Some(1))),
            door(4.1, 4., (1, Some(2))),
        ],
        ..Default::default()
    };
    assert!(
        check_edit(vec![floor.clone()], 0, &[0.15])
            .unwrap()
            .is_empty()
    );
    assert!(
        check_edit(vec![floor], 0, &[0.8])
            .unwrap()
            .contains(&(0, 2))
    );
}

#[test]
fn walk_after_edits_catches_a_missing_privy_door_and_limits_the_grid() {
    let mut floors = plan(&sample("khan"), "2").unwrap().storeys;
    let privy = floors[0]
        .rooms
        .iter()
        .position(|r| r.kind == Use::Privy)
        .unwrap();
    floors[0]
        .doors
        .retain(|d| d.rooms.0 != privy && d.rooms.1 != Some(privy));
    assert!(
        check_edit(floors.clone(), 0, &[])
            .unwrap()
            .contains(&(0, privy))
    );
    floors[0].rooms[0].outline[0].x = 100000.;
    assert!(check_edit(floors, 0, &[]).is_err());
    assert!(check_edit(vec![], 0, &[]).is_err());
}

#[test]
fn the_six_workshop_cases_are_repeatable_and_unfurnished() {
    for id in ["small", "home", "family", "storey", "shop", "khan"] {
        let c = sample(id);
        let mut variants = std::collections::BTreeSet::new();
        for n in 0..96 {
            let seed = n.to_string();
            let p = plan(&c, &seed).unwrap_or_else(|e| panic!("{id}/{seed} {e}"));
            assert!(p.storeys.iter().all(|s| s.furniture.is_empty()));
            let json = serde_json::to_string(&p).unwrap();
            assert_eq!(
                json,
                serde_json::to_string(&plan(&c, &seed).unwrap()).unwrap()
            );
            variants.insert(json);
        }
        assert!(variants.len() > 1, "{id} has a single layout");
    }
}
#[test]
fn extra_floors_keep_the_cores_and_cellars_have_usable_rooms() {
    for id in ["storey", "shop", "khan"] {
        let c = sample(id);
        for n in 0..12 {
            let core = n.to_string();
            let mut p = plan(&c, &core).unwrap();
            let basement = extension(&c, "33", &core, -1, false).unwrap();
            let next = extension(&c, "33", &core, 1, false).unwrap();
            for floor in [&basement, &next] {
                assert!(floor.doors.iter().all(|d| d.rooms.1.is_some()));
                assert_eq!(
                    serde_json::to_string(&floor.stairs).unwrap(),
                    serde_json::to_string(&p.storeys[0].stairs).unwrap()
                );
            }
            assert!(basement.windows.is_empty());
            assert!(basement.rooms.iter().any(|r| r.kind == Use::Store));
            p.storeys.insert(1, next);
            assert!(crate::check::walk(&p).is_empty());
        }
    }
}

#[test]
fn redraw_around_locked_floors_keeps_the_stair_and_original_plan() {
    for id in ["storey", "shop", "khan"] {
        let c = sample(id);
        let initial = plan(&c, "2").unwrap();
        for i in 0..initial.storeys.len() {
            let mut floors = vec![None; initial.storeys.len()];
            floors[i] = Some(initial.storeys[i].clone());
            let other = if i == 0 { 1 } else { 0 };
            let mut shapes = std::collections::BTreeSet::new();
            for n in 3..15 {
                let p = reroll(&c, &n.to_string(), "2", floors.clone())
                    .unwrap_or_else(|e| panic!("{id} fixed {i}, draw {n} · {e}"));
                assert_eq!(
                    serde_json::to_string(&p.storeys[i]).unwrap(),
                    serde_json::to_string(&initial.storeys[i]).unwrap()
                );
                shapes.insert(serde_json::to_string(&p.storeys[other].rooms).unwrap());
            }
            assert!(shapes.len() > 1, "{id} fixed {i}, no change on {other}");
        }
    }
}

#[test]
fn reject_tampered_plans() {
    let c = sample("khan");
    let good = plan(&c, "2").unwrap();
    let mut broken = good.clone();
    broken.storeys[0].doors[0].width = 0.1;
    assert!(validate(&c, &broken).unwrap_err().starts_with("G2"));
    let mut broken = good.clone();
    broken.storeys[2].stairs.clear();
    assert!(validate(&c, &broken).is_err());
    let mut broken = good.clone();
    let s = &mut broken.storeys[0];
    let kitchen = s.rooms.iter().position(|r| r.kind == Use::Kitchen).unwrap();
    s.doors
        .retain(|d| d.rooms.0 != kitchen && d.rooms.1 != Some(kitchen));
    assert!(validate(&c, &broken).unwrap_err().starts_with("R1"));
    let mut broken = good.clone();
    for r in broken.storeys.iter_mut().flat_map(|s| s.rooms.iter_mut()) {
        if r.kind == Use::Privy {
            r.kind = Use::Store;
        }
    }
    assert!(validate(&c, &broken).unwrap_err().starts_with("P1"));
    let mut broken = good.clone();
    for r in &mut broken.storeys[0].rooms {
        if r.kind == Use::Stable {
            r.area = 24.1;
        }
    }
    assert!(validate(&c, &broken).unwrap_err().starts_with("P2"));
}
