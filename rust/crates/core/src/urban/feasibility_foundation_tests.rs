use super::*;
fn real41() -> Shape { serde_json::from_str(include_str!("fixtures/foundation-medina-block41.json")).unwrap() }
fn real() -> Shape { serde_json::from_str(include_str!("fixtures/foundation-medina-block27.json")).unwrap() }
fn near(x:f64,up:bool) -> f64 {
    if x==0. { return if up {f64::from_bits(1)} else {-f64::from_bits(1)}; }
    let bits=x.to_bits(); f64::from_bits(if (x>0.)==up {bits+1} else {bits-1})
}
fn dense_rect(size:f64) -> Shape {
    let mut outer=Vec::new();
    for i in 0..16 { outer.push(Point{x:size*i as f64/16.,y:0.}); }
    for i in 0..16 { outer.push(Point{x:size,y:size*i as f64/16.}); }
    for i in 0..16 { outer.push(Point{x:size-size*i as f64/16.,y:size}); }
    for i in 0..16 { outer.push(Point{x:0.,y:size-size*i as f64/16.}); }
    Shape{outer,holes:vec![]}
}
#[test]
fn foundation_index_point_predicate_is_exact_on_the_real594_vertex_contour_and_boundaries() {
    let mut shapes=vec![real(),real41(),dense_rect(40.)];
    let mut holed=dense_rect(40.);holed.holes.push(vec![Point{x:10.,y:10.},Point{x:30.,y:10.},Point{x:30.,y:30.},Point{x:10.,y:30.}]);shapes.push(holed);
    for shape in &shapes {
        let index=foundation::PointIndex::new(shape).unwrap();let(x0,y0,x1,y1)=geometry::bbox(shape);
        let check=|p|assert_eq!(index.contains(p,&mut None),geometry::contains(shape,p),"point {p:?}");
        for i in -2..=82 {for j in -2..=82 {check(Point{x:x0+(x1-x0)*i as f64/80.,y:y0+(y1-y0)*j as f64/80.});}}
        // Exact ordinate-bin boundaries, including the final row and horizontal edges.
        for row in 0..=64 {let y=y0+(y1-y0)*row as f64/64.;for x in [x0,x1,(x0+x1)*0.5] {check(Point{x,y});}}
        for p in shape.outer.iter().chain(shape.holes.iter().flatten()) {
            check(*p);for up in [false,true] {check(Point{x:near(p.x,up),y:p.y});check(Point{x:p.x,y:near(p.y,up)});}
        }
        for p in [Point{x:f64::NAN,y:0.},Point{x:f64::INFINITY,y:0.},Point{x:f64::NEG_INFINITY,y:0.}] {check(p);}
    }
}
#[test]
fn foundation_index_rectangle_predicate_matches_the_original_edge_first_order_exactly() {
    for shape in [real(),real41()] {
    assert!([594,317].contains(&shape.outer.len()));let index=foundation::PointIndex::new(&shape).unwrap();
    let(x0,y0,x1,y1)=geometry::bbox(&shape);
    for u in [Point{x:1.,y:0.},Point{x:0.,y:1.},Point{x:0.6,y:0.8},Point{x:std::f64::consts::FRAC_1_SQRT_2,y:std::f64::consts::FRAC_1_SQRT_2}] {
        let v=Point{x:-u.y,y:u.x};
        for i in 0..=18 {for j in 0..=18 {
            let a=Point{x:x0+(x1-x0)*i as f64/18.,y:y0+(y1-y0)*j as f64/18.};
            for(width,depth)in[(4.,6.),(28.12000000476837,28.320000002384184)] {
                assert_eq!(rect_within_search(&shape,a,u,v,width,depth,Some(&index),&mut None),rect_within(&shape,a,u,v,width,depth));
            }
        }}
    }
    }
}
#[test]
fn foundation_index_preserves_bound_bits_grid_samples_and_local_geometry_lifetime() {
    let mut shape=dense_rect(40.);let mut hole=dense_rect(10.).outer;for p in &mut hole {p.x+=15.;p.y+=15.;}shape.holes.push(hole);
    let n=32;let water=vec![0;n*n];let flat=vec![0.;n*n];let hill:Vec<f32>=(0..n*n).map(|i|((i%n)as f32)*0.025).collect();
    let dirs=[Point{x:1.,y:0.},Point{x:0.6,y:0.8}];
    for height in [&flat,&hill] {
        let surface=Surface{geometry:None,width:100.,n,height,water:&water, interpolation: Default::default(),};
        for recipe in ["AF-MAG-B01","AF-MAG-B02"] {let w=recipe_sources(recipe)[0];
            for step in [0.5,1.] {for stop in [-1.,MAX_FOUNDATION_STEP+0.02] {
                let old=pose_lower_bound_step_mode(surface,&shape,&dirs,w,stop,step,false);
                let new=pose_lower_bound_step_mode(surface,&shape,&dirs,w,stop,step,true);
                assert_eq!(old.to_bits(),new.to_bits(),"{recipe}, step={step}, stop={stop}");
            }}
        }
    }
    // A subsequent query builds its own borrowed index from a different contour.
    let mut reduced=shape.clone();for p in &mut reduced.outer {p.x*=0.25;p.y*=0.25;}reduced.holes.clear();
    let index=foundation::PointIndex::new(&reduced).unwrap();let p=Point{x:20.,y:20.};
    assert_eq!(index.contains(p,&mut None),geometry::contains(&reduced,p));
    assert!(!index.contains(p,&mut None));
}

#[test]
fn foundation_index_center_is_only_necessary_and_never_admits_a_rectangle_crossing_a_hole_or_concavity() {
    let concave=Shape {outer:vec![Point{x:0.,y:0.},Point{x:10.,y:0.},Point{x:10.,y:10.},Point{x:6.,y:10.},Point{x:6.,y:4.},Point{x:4.,y:4.},Point{x:4.,y:10.},Point{x:0.,y:10.}],holes:vec![]};
    let mut holed=dense_rect(40.);holed.holes.push(vec![Point{x:10.,y:10.},Point{x:30.,y:10.},Point{x:30.,y:30.},Point{x:10.,y:30.}]);
    for(shape,a,width,depth)in[(&concave,Point{x:1.,y:1.},8.,4.),(&holed,Point{x:0.,y:0.},12.,12.)] {
        let u=Point{x:1.,y:0.};let v=Point{x:0.,y:1.};let index=foundation::PointIndex::new(shape).unwrap();
        assert!(index.contains(rect_center(a,u,v,width,depth),&mut None),"centre must pass the preliminary test");
        assert!(!rect_within_search(shape,a,u,v,width,depth,Some(&index),&mut None),"original exact edge test must still refuse");
        assert!(!rect_within(shape,a,u,v,width,depth));
    }
}

#[test]
fn foundation_sweep_matches_the_reference_search_bit_for_bit() {
    let mut holed=dense_rect(40.);let mut hole=dense_rect(10.).outer;for p in &mut hole {p.x+=15.;p.y+=15.;}holed.holes.push(hole);
    let concave=Shape {outer:vec![Point{x:0.,y:0.},Point{x:30.,y:0.},Point{x:30.,y:30.},Point{x:18.,y:30.},Point{x:18.,y:12.},Point{x:12.,y:12.},Point{x:12.,y:30.},Point{x:0.,y:30.}],holes:vec![]};
    let mut shapes=vec![holed,concave];
    for s in [real(),real41()] {
        // Move the medina blocks into the 100 m test raster.
        let(x0,y0,_,_)=geometry::bbox(&s);let mut s=s;
        for p in s.outer.iter_mut().chain(s.holes.iter_mut().flatten()) {p.x-=x0-5.;p.y-=y0-5.;}
        shapes.push(s);
    }
    let n=32;let water=vec![0;n*n];let flat=vec![0.;n*n];
    let hill:Vec<f32>=(0..n*n).map(|i|((i%n)as f32)*0.025+((i/n)as f32)*0.011).collect();
    let steep:Vec<f32>=(0..n*n).map(|i|((i%n)as f32)*0.4+(((i/n)*7%5)as f32)*0.3).collect();
    let dirs=[Point{x:1.,y:0.},Point{x:0.6,y:0.8},Point{x:0.6,y:0.8},Point{x:std::f64::consts::FRAC_1_SQRT_2,y:-std::f64::consts::FRAC_1_SQRT_2}];
    for shape in &shapes {
        for height in [&flat,&hill,&steep] {
            let surface=Surface{geometry:None,width:100.,n,height,water:&water, interpolation: Default::default(),};
            let mut ws:Vec<&Witness>=recipe_sources("AF-MAG-B01");ws.extend(recipe_sources("AF-MAG-B02"));
            for bearing in [Bearing::Body,Bearing::Ring,Bearing::Extent] {ws.extend(witnesses().iter().filter(|w|w.bearing==bearing&&w.footing().is_some()).take(2));}
            {for w in ws.iter().copied() {
                for step in [0.5,1.] {if shape.outer.len()>100 && step<1. {continue;} for stop in [-1.,MAX_FOUNDATION_STEP+0.02,f64::INFINITY] {
                    let old=pose_lower_bound_step_mode(surface,shape,&dirs,w,stop,step,false);
                    let new=pose_lower_bound_sweep(surface,shape,&dirs,w,stop,step,f64::INFINITY).unwrap();
                    assert_eq!(old.to_bits(),new.to_bits(),"{}, step={step}, stop={stop}: {old} vs {new}",w.style_id);
                    if step == 1.0 && stop.is_finite() {
                        assert_eq!(
                            pose_within_foundation_step(surface, shape, &dirs, w, stop),
                            old <= stop,
                            "{}, threshold={stop}", w.style_id,
                        );
                    }
                }}
            }}
        }
    }
}

fn witness_with_footing(bearing: Bearing, nominal: [f64; 2]) -> Witness {
    Witness {
        style_id: if bearing == Bearing::Body { "body".into() } else { "ring".into() },
        recipe_id: String::new(),
        pack: String::new(),
        layout: String::new(),
        morphology: String::new(),
        role: String::new(),
        floors: [1, 1],
        envelope: nominal,
        access: 0.0,
        nominal: Some(nominal),
        bearing,
        ground: true,
        supported: false,
        eras: Vec::new(),
        tradition: None,
        inspired_only: false,
    }
}

#[test]
fn prepared_foundation_sweep_keeps_full_range_and_directed_thresholds() {
    use crate::urban::{HeightInterpolation, PreparedSpline};

    let n = 32;
    let width = 320.0;
    let water = vec![1; 16 * 16];
    let point = |x, y| Point { x, y };
    let outer = [point(60.0, 70.0), point(110.0, 70.0), point(110.0, 108.0), point(60.0, 108.0)];
    let shape = Shape {
        outer: outer.to_vec(),
        holes: vec![vec![point(76.0, 86.0), point(86.0, 86.0), point(86.0, 96.0), point(76.0, 96.0)]],
    };
    let source_heights: Vec<f32> = (0..n * n).map(|i| {
        let (x, y) = ((i % n) as f64, (i / n) as f64);
        (30.0 + 0.6 * x + 0.45 * y + 0.04 * (x * 0.3).sin()) as f32
    }).collect();
    let spline = PreparedSpline::new(source_heights.clone(), width, n, 0.0, true);
    let source = Surface {
        geometry: None, width, n: 16, height: &source_heights, water: &water,
        interpolation: HeightInterpolation::BSpline { floor: 0.0, shore: true },
    };
    let prepared = Surface {
        height: spline.height(), interpolation: HeightInterpolation::PreparedBSpline(&spline), ..source
    };
    let dirs = [point(0.6, 0.8), point(-0.8, 0.6), point(1.0, 0.0)];
    assert_eq!(prepared.foundation_sample_axes(outer, dirs[0], [10.0, 8.0], 4, Some(0.2)), ([true; 2], true));
    assert_eq!(prepared.foundation_sample_axes(outer, dirs[0], [10.0, 8.0], 4, Some(100.0)), ([true; 2], false));

    let narrow = witness_with_footing(Bearing::Ring, [1.25, 10.0]);
    if !super::super::round7() {
        assert!(pose_lower_bound_sweep(prepared, &shape, &dirs, &narrow, -1.0, 1.0, f64::INFINITY).is_none());
    }
    let expected = pose_lower_bound_step_mode(source, &shape, &dirs, &narrow, -1.0, 1.0, false);
    let actual = pose_lower_bound_step(prepared, &shape, &dirs, &narrow, -1.0, 1.0, f64::INFINITY);
    assert_eq!(actual.to_bits(), expected.to_bits());

    for bearing in [Bearing::Body, Bearing::Ring] {
        let w = &witness_with_footing(bearing, [8.75, 11.25]);
        for step in [0.5, 1.0] {
            let min = pose_lower_bound_step_mode(source, &shape, &dirs, w, -1.0, step, false);
            assert!(min.is_finite() && min > 0.0);
            for stop in [-1.0, min.next_down(), min, min.next_up(), 2.0] {
                let expected = pose_lower_bound_step_mode(source, &shape, &dirs, w, stop, step, false);
                let actual = pose_lower_bound_sweep(prepared, &shape, &dirs, w, stop, step, f64::INFINITY).unwrap();
                assert_eq!(actual.to_bits(), expected.to_bits(), "{} at {step} m, threshold {stop}", w.style_id);
                let found = pose_lower_bound_sweep(prepared, &shape, &dirs, w, stop, step, stop.next_up()).unwrap() <= stop;
                assert_eq!(found, expected <= stop, "{} at {step} m, threshold {stop}", w.style_id);
            }
        }
    }
}

#[test]
fn large_boolean_foundation_sweep_matches_serial_on_late_success_and_no_pose() {
    let (width, n) = (256.0, 64);
    let water = vec![0; n * n];
    let mut shape = geometry::rectangle(48.25, 52.75, 232.25, 224.75);
    shape.holes.push(geometry::rectangle(103.25, 85.75, 140.25, 194.75).outer);
    let early = geometry::rectangle(48.25, 52.75, 96.25, 224.75);
    let dirs = [Point { x: 1.0, y: 0.0 }];
    let witness = witness_with_footing(Bearing::Body, [8.75, 11.25]);
    let limit: f64 = 0.5;
    for later_flat in [true, false] {
        // The graded frontage has no feasible pose. A level stretch starts
        // more than a hundred columns in, well beyond the first chunk.
        let height: Vec<f32> = (0..n * n).map(|k| {
            let x = k % n;
            if later_flat { x.min(42) as f32 } else { x as f32 }
        }).collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water,
            interpolation: Default::default() };
        let reference = |lot| pose_lower_bound_step_mode(surface, lot, &dirs, &witness, limit, 1.0, false) <= limit;
        assert!(!reference(&early));
        assert_eq!(reference(&shape), later_flat);
        let sweep = || pose_lower_bound_sweep(surface, &shape, &dirs, &witness, limit, 1.0, limit.next_up()).unwrap() <= limit;
        assert_eq!(crate::urban::par::with_threads(1, sweep), later_flat);
        assert_eq!(crate::urban::par::with_threads(4, sweep), later_flat);
    }
}
