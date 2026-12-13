"""Inspect V2 road connectivity in the recorded Kullervola snapshots.

Run with python web/scripts/v2_kullervola_roads.py web/out/kullervola-final
Requires Shapely 2 and NetworkX 3, as for v2_kullervola_audit.py.
"""
from collections import Counter
import csv
import json
import math
from pathlib import Path
import sys

import networkx as nx
from shapely import LineString, Point, Polygon, STRtree
from shapely.ops import nearest_points
from v2_kullervola_audit import EPS, graph, line, shape, xy

REVIEW = 12.0
SITES = [(3882, 4734), (3774, 4716), (3422, 4326), (3283, 4057), (3246, 3820), (3216, 3775)]


def network(roads, decks):
    # Node ground intersections. Deck interiors never create junctions below a bridge.
    anchors = {(x, y): Point(x, y) for deck in decks for x, y in (deck.coords[0], deck.coords[-1])}
    net = graph(roads, anchors)
    for deck in decks:
        net.add_edge(deck.coords[0], deck.coords[-1], weight=deck.length, deck=True)
    # Collapse centimetre-scale seams before counting degree. Otherwise the tiny
    # edge between two coincident mouths can itself look like a dead end.
    groups = nx.utils.UnionFind(net)
    for a, b, d in net.edges(data="weight"):
        if d <= EPS:
            groups.union(a, b)
    result = nx.Graph()
    for a, b, d in net.edges(data="weight"):
        if groups[a] != groups[b]:
            result.add_edge(groups[a], groups[b], weight=d, deck=net[a][b].get("deck", False))
    return result


def audit(w):
    layout, = w["layouts"]
    roads = [(str(i), s["role"], line(s["path"]), s["widths"])
             for i, s in enumerate(layout["streets"]) if s["role"] != "bridge"]
    roads += [("R" + str(i), "regional", line(s["path"]), [s["width"]] * len(s["path"]))
              for i, s in enumerate(w["network"]["roads"])]
    decks = [line(d["path"]) for d in w["decks"]]
    walls = [(line(r["points"]), plan["width"]) for plan in w["walls"]
             for r in plan["pieces"] if not r["water"]]
    town = Polygon([xy(p) for run in w["walls"][0]["pieces"] for p in run["points"]])
    masonry = [axis.buffer(width / 2, cap_style="flat", join_style="mitre") for axis, width in walls]
    masonry.extend(shape([m["outer"], *m["holes"]]) for e in layout["enclosures"]
                   for h in e.get("gatehouses", []) for m in h.get("masses", []))
    reserved = [b["shape"] for b in layout["blocks"] if b["kind"].startswith("reserve:")]
    obstacles = {"mur": STRtree(masonry), "eau": STRtree([shape(r) for r in w["water"]]),
                 "réserve": STRtree([shape([b["outer"], *b["holes"]]) for b in reserved]),
                 "bâti": STRtree([shape([b["poly"]]) for b in w["buildings"]])}
    net = network([r[2] for r in roads], decks)
    components = sorted(nx.connected_components(net),
                        key=lambda c: -net.subgraph(c).size(weight="weight"))
    labels = {p: i for i, comp in enumerate(components) for p in comp}
    lengths = [round(net.subgraph(c).size(weight="weight"), 1) for c in components]
    edges = [(a, b) for a, b in net.edges if not net[a][b]["deck"]]
    index = STRtree([LineString(e) for e in edges])
    segments = [(LineString([a, b]), i, min(widths[j], widths[j+1]))
                for i, (_, _, geom, widths) in enumerate(roads)
                for j, (a, b) in enumerate(zip(geom.coords, list(geom.coords)[1:])) if a != b]
    sources = STRtree([s for s, _, _ in segments])

    def source(pos):
        _, i, width = segments[sources.nearest(pos)]
        return roads[i][0], roads[i][1], width

    tips = []
    for p, degree in sorted(net.degree):
        if degree != 1:
            continue
        point = Point(p)
        prev = next(iter(net[p]))
        sid, role, width = source(LineString([p, prev]).interpolate(0.5, normalized=True))
        if net[p][prev]["deck"]:
            tips.append(dict(x=p[0], y=p[1], type="bridge", composante=labels[p], interieur=town.contains(point)))
            continue
        row = dict(x=round(p[0], 2), y=round(p[1], 2), rue=sid, type=role, composante=labels[p],
                   interieur=town.contains(point), mur_m=round(point.distance(town.exterior), 2))
        tips.append(row)
        nearby = nx.single_source_dijkstra_path_length(net, p, cutoff=3*REVIEW, weight="weight")
        candidates = []
        for i in index.query(point, predicate="dwithin", distance=REVIEW):
            a, b = edges[i]
            seg = index.geometries[i]
            q = nearest_points(point, seg)[1]
            d = point.distance(q)
            if d <= EPS or p in (a, b):
                continue
            # Ignore a return to the same short spur or to a junction already at hand.
            via = min(nearby.get(v, math.inf) + Point(v).distance(q) for v in (a, b))
            if via <= max(12., 3*d):
                continue
            dx, dy = p[0] - prev[0], p[1] - prev[1]
            cos = (dx * (q.x-p[0]) + dy * (q.y-p[1])) / (math.hypot(dx, dy) * d)
            angle = math.degrees(math.acos(max(-1., min(1., cos))))
            if angle > 60:
                continue
            tid, target, tw = source(q)
            if sid == tid:
                continue
            path = LineString([p, q])
            ribbon = path.buffer(min(width, tw)/2, cap_style="flat")
            blocked = [k for k, tree in obstacles.items() if len(tree.query(ribbon, predicate="intersects"))]
            candidates.append((d, angle, tid, a, b, q, target, tw, blocked))
        if not candidates:
            continue
        d, angle, tid, a, b, q, target, tw, blocked = min(candidates, key=lambda x: x[:3])
        detour = None
        if labels[p] == labels[a]:
            ds = nx.single_source_dijkstra_path_length(net, p, weight="weight")
            detour, via = min((ds[v] + Point(v).distance(q), v) for v in (a, b))
            row["_path"] = nx.shortest_path(net, p, via, weight="weight") + [tuple(q.coords[0])]
        row.update(cible=tid, role_cible=target, vers_x=round(q.x, 2), vers_y=round(q.y, 2),
                   distance_m=round(d, 3), angle=round(angle), marge_m=round(d-(width+tw)/2, 2),
                   trajet_m=round(detour, 1) if detour is not None else None, obstacle="+".join(blocked))
    sites = []
    for coords in SITES:
        p = Point(coords)
        gap = min(LineString([xy(g["a"]), xy(g["b"])]).distance(p) for g in w["gaps"] if g["wall"] == 0)
        sites.append(dict(x=p.x, y=p.y, ouverture_m=round(gap, 1), mur_m=round(town.exterior.distance(p), 1)))
    return lengths, tips, sites, roads, walls, decks, net, labels


def report(folder, w, roads, walls, decks, net, labels, near, sites):
    def points(geom):
        return [[round(x, 2), round(y, 2)] for x, y in geom.coords]

    data = dict(roads=[points(r[2]) for r in roads], walls=[points(axis) for axis, _ in walls],
                bridges=[points(d) for d in decks], gaps=near, sites=sites,
                detached=[[a, b] for a, b in net.edges if labels[a] != 0],
                buildings=[[xy(p) for p in b["poly"]] for b in w["buildings"]],
                water=[[[xy(p) for p in ring] for ring in group] for group in w["water"]])
    html = """<!doctype html><html lang="fr"><meta charset="utf-8">
<title>Kullervola · Jonctions</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#e5efeb;background:#142b31;font:15px system-ui;display:grid;grid-template-columns:335px 1fr;height:100vh}
aside{padding:18px;display:flex;flex-direction:column;min-height:0}h1{font:30px Georgia;margin:4px 0}
p{margin:8px 0;line-height:1.45}small{color:#bdd1d3;line-height:1.5}button,select{background:#23464e;border:1px solid #41626a;color:inherit;padding:9px;border-radius:4px;cursor:pointer;font:inherit}
button:hover,.on{background:#36646f}#list{overflow:auto;margin-top:12px}#list button{display:block;width:100%;text-align:left;margin-bottom:4px}
canvas{width:100%;height:100%;min-width:0;min-height:0;cursor:crosshair}#detail{min-height:85px}b{color:#ffd580}
</style>
<aside><small>MAGNA URBIS &nbsp; / &nbsp; RÉSEAU V2</small><h1>Kullervola</h1>
<p>Jonctions à examiner</p>
<select id="filter"><option>Sans obstacle détecté</option><option>Composantes séparées</option><option>Trajet supérieur à 100 m</option><option>Avec obstacle</option><option>Six points signalés</option></select>
<p id="detail"></p>
<button id="all">Vue d’ensemble</button><button id="route" hidden>Voir tout le trajet</button>
<p><small>En rouge, l’écart entre les axes. En bleu, le trajet existant. En violet, les composantes détachées. Le mur est en noir.</small></p>
<small>Molette pour zoomer · Glisser pour déplacer</small>
<div id="list"></div></aside><canvas></canvas>
<script>
const data=DATA_JSON, c=document.querySelector('canvas'), ctx=c.getContext('2d'),
      el=id=>document.getElementById(id);
let x=4000,y=4000,scale=1,selected,items;
function draw(){
 const w=c.width=c.clientWidth,h=c.height=c.clientHeight;
 ctx.fillStyle='#eeeada';ctx.fillRect(0,0,w,h);
 ctx.translate(w/2,h/2);ctx.scale(scale,scale);ctx.translate(-x,-y);
 function paint(lines,color,width){
  ctx.beginPath();
  for(const path of lines){
   if(!path.length)continue;
   ctx.moveTo(...path[0]);for(let i=1;i<path.length;i++)ctx.lineTo(...path[i]);
  }
  if(width){ctx.lineWidth=Math.max(width,1/scale);ctx.strokeStyle=color;ctx.stroke()}
  else{ctx.fillStyle=color;ctx.fill('evenodd')}
 }
 for(const group of data.water)paint(group,'#a4ced3');
 paint(data.buildings,'#d7c8ae');paint(data.roads,'#9b9281',2);paint(data.detached,'#963ca4',3);
 paint(data.walls,'#1b3030',6);paint(data.bridges,'#946423',6);
 if(selected?._path)paint([selected._path],'#1469b6',3);
 for(const r of items){
  if(selected && selected!==r)continue;
  if(r.cible)paint([[[r.x,r.y],[r.vers_x,r.vers_y]]],'#cc3623',3);
  ctx.strokeStyle='#cc3623';ctx.lineWidth=2/scale;ctx.beginPath();
  ctx.arc(r.x,r.y,selected?10/scale:4/scale,0,Math.PI*2);ctx.stroke();
 }
 const m=10**Math.floor(Math.log10(150/scale));
 ctx.resetTransform();ctx.fillStyle='#142b31';ctx.fillRect(20,h-24,m*scale,3);
 ctx.font='bold 14px system-ui';ctx.fillText(m+' m',20,h-32);
}
function overview(){
 selected=null;el('route').hidden=true;x=4000;y=4000;scale=Math.min(c.clientWidth,c.clientHeight)/3700;
 el('detail').textContent=items.length+' sites. Sélectionner une ligne pour voir le tracé et les coordonnées.';
 for(const b of el('list').children)b.className='';
 draw();
}
function update(){
 const i=el('filter').selectedIndex;
 items=i===4?data.sites:data.gaps.filter(r=>[!r.obstacle,!r.obstacle&&r.trajet_m===null,!r.obstacle&&r.trajet_m>100,!!r.obstacle][i]);
 el('list').replaceChildren();
 for(const r of items){
   const b=document.createElement('button');
   const pos='('+r.x+', '+r.y+')';
   b.textContent=r.cible?r.distance_m+' m → '+(r.obstacle|| (r.trajet_m===null?'isolé':r.trajet_m+' m'))+' · '+r.rue+' / '+r.cible:pos;
   b.onclick=()=>{
    for(const o of el('list').children)o.className='';
    b.className='on';selected=r;x=r.x;y=r.y;scale=Math.min(c.clientWidth,c.clientHeight)/155;
    el('route').hidden=!r._path;
    el('detail').textContent=pos+' '+(r.cible?'→ ('+r.vers_x+', '+r.vers_y+') · '+r.type+' / '+r.role_cible+' · '+r.angle+'° · '+r.mur_m+' m du mur.':'Ouverture la plus proche à '+r.ouverture_m+' m.');
    draw();
   };
   el('list').append(b);
 }
 overview();
}
el('all').onclick=overview;el('filter').onchange=update;
el('route').onclick=()=>{
 const xs=selected._path.map(p=>p[0]),ys=selected._path.map(p=>p[1]);
 const lo=Math.min(...xs),hi=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 x=(lo+hi)/2;y=(top+bottom)/2;
 scale=Math.min(c.clientWidth/(hi-lo+50),c.clientHeight/(bottom-top+50));draw();
};
c.onwheel=e=>{e.preventDefault();const before=1/scale;scale=Math.max(.03,Math.min(25,scale*Math.exp(-e.deltaY*.001)));
 x+=(e.offsetX-c.width/2)*(before-1/scale);y+=(e.offsetY-c.height/2)*(before-1/scale);draw()};
c.onpointerdown=e=>c.setPointerCapture(e.pointerId);
c.onpointermove=e=>{if(e.buttons===1){x-=e.movementX/scale;y-=e.movementY/scale;draw()}};
window.onresize=draw;update();
</script></html>"""
    (folder / "Jonctions.html").write_text(html.replace("DATA_JSON", json.dumps(data).replace("<", "\\u003c")), encoding="utf-8")



def run(folder):
    w = json.loads((folder / "snapshot.json").read_text(encoding="utf-8"))
    lengths, tips, sites, roads, walls, decks, net, labels = audit(w)
    unique = {}
    for r in tips:
        if "distance_m" in r:
            key = tuple(sorted([(r["x"], r["y"]), (r["vers_x"], r["vers_y"])]))
            unique.setdefault(key, r)
    near = sorted(unique.values(), key=lambda r: (bool(r["obstacle"]), -(r["trajet_m"] or math.inf)))
    clear = [r for r in near if not r["obstacle"]]
    print(folder, "components", len(lengths), "metres", lengths[:15], "total", round(sum(lengths)))
    print("tips", len(tips), "inside", sum(r["interieur"] for r in tips), "near", len(near),
          "clear", len(clear), "near obstacles", Counter(r["obstacle"] for r in near))
    print("clear by role", Counter(r["type"] for r in clear), "at wall", sum(r["mur_m"] < 25 for r in clear),
          "inside", sum(r["interieur"] for r in clear), "separate", sum(r["trajet_m"] is None for r in clear))
    print("clear >100m", sum((r["trajet_m"] or 0) > 100 for r in clear),
          "margin >0.5", sum(r["marge_m"] > .5 for r in clear),
          "within 5m", sum(r["distance_m"] <= 5 for r in clear))
    print("gaps", [r["ouverture_m"] for r in sites])
    report(folder, w, roads, walls, decks, net, labels, near, sites)
    for name, rows in [("road-tips", tips), ("road-gaps", near), ("road-sites", sites)]:
        rows = [{k: v for k, v in row.items() if not k.startswith("_")} for row in rows]
        with (folder / (name + ".csv")).open("w", newline="", encoding="utf-8-sig") as file:
            table = csv.DictWriter(file, fieldnames=list(dict.fromkeys(k for row in rows for k in row)), delimiter=";")
            table.writeheader()
            table.writerows(rows)


if __name__ == "__main__":
    for directory in sys.argv[1:]:
        run(Path(directory))
