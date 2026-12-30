/**
 * Bake the Satellite forest atlas from EZ Tree and original dryland tree models.
 * From web/, install the generator in a private tool directory (no app dependency):
 *   npm install --prefix out/forest-tool --ignore-scripts --no-audit @dgreenheck/ez-tree@1.1.0 three@0.167.1
 *   node scripts/bake_forest.mjs out/forest-tool [--ultra | --models]
 * One local Chromium page, no HTTP server or remote assets. See world/forest/README.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const modules = resolve(process.argv[2] ?? 'out/forest-tool', 'node_modules');
const tree = resolve(modules, '@dgreenheck/ez-tree');
const three = resolve(modules, 'three');
const out = 'src/render/world/forest';
const models = process.argv.includes('--models');
const ultra = process.argv.includes('--ultra');
const context = await launchV2Chrome({ freshProfile: true, backend: 'd3d11', viewport: { width: 1200, height: 900 } });
try {
  const page = context.pages()[0];
  const files = { '/tree': resolve(tree, 'build/ez-tree.es.js'), '/three': resolve(three, 'build/three.module.js') };
  await page.route('http://forest.local/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (ultra && path === '/sprigs') return route.fulfill({ contentType: 'image/png', body: readFileSync(new URL('./forest-sprigs.png', import.meta.url)) });
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three"}}</script>' });
    if (!Object.hasOwn(files, path)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: readFileSync(files[path]) });
  });
  page.on('console', msg => console.log(msg.text().slice(0, 340)));
  await page.goto('http://forest.local/');
  console.log(await requireCaptureGpu(page));
  const result = await page.evaluate(async ({ultra, models}) => {
    const T = await import('/three');
    const loaded = new Promise((ok, fail) => {
      T.DefaultLoadingManager.onLoad = ok;
      T.DefaultLoadingManager.onError = fail;
    });
    const { Tree } = await import('/tree');
    await loaded;
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    const side = ultra ? 512 : 256;
    // Keep tree geometry, anchors and seeds identical. Project the same
    // branch through all depth slabs, including the overhead silhouette.
    const sprigs = new Image();
    if (ultra) {
      sprigs.src = '/sprigs';
      await sprigs.decode();
    }
    function foliage(row) {
      const tile = row < 3 ? (row === 1 ? 1 : 0) : row - 2;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      const w = sprigs.width / 2, h = sprigs.height / 2;
      canvas.getContext('2d').drawImage(sprigs, tile % 2 * w, Math.floor(tile / 2) * h, w, h, 3, 3, side - 6, side - 6);
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      return map;
    }
    const variants = [
      ['Oak Medium', 461, 1.17, 1.24],
      ['Ash Medium', 8167, 1.31, 1.34],
      ['Oak Large', 763, 1.23, 1.12],
      ['Table acacia', 3394],
      ['Pine Medium', 5619, 1.18, 1.21],
      ['Pine Large', 703, 1.12, 1.26],
      ['Forked acacia', 4403],
      ['Tall date palm', 7829],
      ['Short date palm', 17173],
    ];
    if (!models) renderer.setSize(14 * side, variants.length * side);
    renderer.setClearColor(0, 0);
    renderer.autoClear = false;
    renderer.clear();
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 6);
    // Render each slab through the whole tree's sky visibility map. The tree
    // turns with its root, so avoid baking a directional sun into the texture.
    const sky = new T.WebGLRenderTarget(768, 768);
    sky.depthTexture = new T.DepthTexture(768, 768);
    const skyCamera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 6);
    skyCamera.position.set(0, 3, 0);
    skyCamera.up.set(0, 0, -1);
    skyCamera.lookAt(0, 0, 0);
    const plane = new T.Vector3(), interval = new T.Vector2();
    const tips = [];
    // The top-down city renderer needs only column 11. Keep its three
    // winter profiles with them, so it never downloads the vertical sheets.
    const plan = document.createElement('canvas'), planCell = side / 2;
    plan.width = 3 * planCell;
    plan.height = 4 * planCell;
    const planContext = plan.getContext('2d');
    const planStamp = (row, column, index) => planContext.drawImage(renderer.domElement,
      column * side, row * side, side, side, index % 3 * planCell, Math.floor(index / 3) * planCell, planCell, planCell);
    // Dryland trees are built in metres, Y up. Use one indexed mesh for all
    // the wood and one for the greenery, even for thousands of leaflets.
    // The local seed owns every choice, independently of the preset library.
    function drylandTree(row, seed) {
      let state = seed;
      const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
      const between = (lo, hi) => lo + (hi - lo) * rand();
      const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
      const radial = (azimuth, reach, y = 0) => v(reach * Math.cos(azimuth), y, reach * Math.sin(azimuth));
      const up = v(0, 1, 0), turn = Math.PI * 2, golden = 2.39996323;
      const palm = row >= 7;
      const anchors = [];
      function batch() {
        const points = [], indices = [], uv = [], tones = [];
        return {
          vertex(p, tone, x = 0, y = 0) {
            points.push(p.x, p.y, p.z);
            tones.push(tone);
            uv.push(x, y);
            return tones.length - 1;
          },
          strip(a, b, c, d) { indices.push(a, b, c, b, d, c); },
          mesh(map) {
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
            geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
            geo.setAttribute('tint', new T.Float32BufferAttribute(tones, 1));
            geo.setIndex(indices);
            geo.computeVertexNormals();
            return new T.Mesh(geo, new T.MeshBasicMaterial({ map }));
          },
        };
      }
      const wood = batch(), leaves = batch();

      // Sweep a tapered polygon along a broken line. Parallel-transport the
      // previous ring's tangent so the bark and taper stay continuous at a bend.
      function limb(path, radii, sides = 6, tone = 1) {
        let lateral, prev;
        for (let j = 0; j < path.length; j++) {
          const axis = path[Math.min(j + 1, path.length - 1)].clone().sub(path[Math.max(j - 1, 0)]).normalize();
          if (!lateral) lateral = Math.abs(axis.y) > .85 ? v(1) : up.clone();
          lateral.addScaledVector(axis, -axis.dot(lateral)).normalize();
          const perpendicular = axis.clone().cross(lateral);
          const ring = [];
          for (let i = 0; i < sides; i++) {
            const a = i * turn / sides;
            const r = radii[j] * (1 + .058 * Math.cos(5 * a + j * .24));
            const p = path[j].clone().addScaledVector(lateral, Math.cos(a) * r).addScaledVector(perpendicular, Math.sin(a) * r);
            ring.push(wood.vertex(p, tone * (.94 + .12 * Math.cos(a * 3 + .24 * j))));
          }
          if (prev) for (let i = 0; i < sides; i++) {
            const k = (i + 1) % sides;
            wood.strip(prev[i], prev[k], ring[i], ring[k]);
          }
          prev = ring;
        }
      }

      // A compound-leaf mask for each acacia shoot and for the detail tiles.
      // Palm fronds in the actual profiles have their own individual blades.
      function shootMask() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d');
        const stem = (x, y, X, Y, width) => {
          ctx.strokeStyle = '#737373';
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(X, Y);
          ctx.stroke();
        };
        stem(128, 249, 128, 10, 4);
        const pairs = palm ? 21 : 8;
        for (let s of [-1, 1]) for (let j = 0; j < pairs; j++) {
          const t = (j + (s === 1 ? .35 : 0)) / pairs;
          const y = 235 - 204 * t, X = 128 + s * (1 - .7 * t * t) * between(82, 110);
          const Y = y - Math.min(20 + 52 * (1 - t), y - 10);
          stem(128, y, X, Y, palm ? 5 : 2);
          if (!palm) for (let k = 1; k <= 6; k++) for (const sign of [-1, 1]) {
            const u = k / 6;
            const value = Math.round(between(104, 196));
            ctx.fillStyle = 'rgb(' + value + ',' + value + ',' + value + ')';
            ctx.beginPath();
            ctx.ellipse(128 + (X - 128) * u + s * sign * 5, y + (Y - y) * u + sign * 6,
              between(10, 15), between(4, 7), s * (sign === 1 ? -.09 : -1.12), 0, turn);
            ctx.fill();
          }
        }
        const texture = new T.CanvasTexture(canvas);
        texture.colorSpace = T.SRGBColorSpace;
        return texture;
      }

      function acacia() {
        const short = row === 6;
        const fork = v(0, short ? 2.5 : 3.3, 0);
        limb([v(), v(.035, .29, -.05), v(-.08, 1.64, .04), fork], [.376, .304, .267, .238], 12, .98);
        for (let j = 0; j < 5; j++) {
          const a = golden * j;
          limb([v(0, .66, 0), radial(a, .28, .15), radial(a, between(.44, .75), .01)], [.16, .135, .016]);
        }

        // Retain a continuous line of growth from each crotch. Eased taper,
        // sideways kinks and a low elbow before each bough turns up to the light.
        function bough(base, end, r0, r1, sag, crook) {
          const across = end.clone().sub(base).cross(up).normalize();
          const point = (t, swing, drop) => base.clone().lerp(end, t)
            .addScaledVector(across, crook * swing).addScaledVector(up, -sag * drop);
          const path = [base, point(.22, .47, .65), point(.43, 1, .95),
            point(.62, between(.32, .91), 1), point(.84, between(-.33, .3), .61), end];
          limb(path, [r0, .86*r0+.14*r1, .58*r0+.42*r1, .47*r0+.53*r1, .24*r0+.76*r1, r1],
            r0 > .12 ? 9 : 6, between(.84, 1.03));
          return path;
        }

        // Each spray starts exactly on a twig. Smaller individual shoots
        // leave windows between contiguous fans of bipinnate foliage.
        function pad(base, azimuth, width, tint) {
          const depth = between(.64, .92) * width;
          const tilt = between(-.16, .17);
          const count = 11 + Math.floor(4 * rand());
          for (let j = 0; j < count; j++) {
            const a = j * golden + azimuth;
            const rho = Math.sqrt((j + .5) / count);
            const reach = radial(azimuth, width * Math.cos(a)).add(radial(azimuth + Math.PI / 2, depth * Math.sin(a)));
            const tip = base.clone().addScaledVector(reach, rho * .84);
            tip.y += width * (.41 - .22 * rho * rho + tilt * Math.cos(a) + between(-.11, .13));
            const elbow = base.clone().lerp(tip, .54).add(radial(a, .072, -.09));
            limb([base, elbow, tip], [.029, .019, .008], 4);
            for (let k = 0; k < 9; k++) {
              const dir = k * golden + a;
              const p = k === 0 ? elbow : tip;
              const q = p.clone().add(radial(dir, between(.21, .53) * width, between(-.07, .42) * width));
              const edge = radial(dir + Math.PI / 2, between(.17, .36) * width, between(-.16, .16));
              const shade = tint * between(.8, 1.21);
              const i = leaves.vertex(p.clone().sub(edge), .81 * shade, 0, 0);
              leaves.vertex(p.clone().add(edge), .81 * shade, 1, 0);
              leaves.vertex(q.clone().sub(edge), shade, 0, 1);
              leaves.vertex(q.clone().add(edge), 1.08 * shade, 1, 1);
              leaves.strip(i, i + 1, i + 2, i + 3);
              anchors.push(p.clone().lerp(q, .57));
            }
          }
        }

        // Two unequal primary axes rather than radial spokes out of the
        // trunk. Subordinate limbs peel away successively along each axis.
        const lean = short ? .87 : -.51;
        const summit = short ? 8.86 : 9.02;
        for (const sign of [-1, 1]) {
          const main = lean + (sign < 0 ? Math.PI : 0);
          const leader = radial(main + sign * .18, sign > 0 ? 2.06 : 1.63,
            fork.y + (sign > 0 ? 3.1 : 2.48));
          const spine = bough(fork, leader, sign > 0 ? .208 : .179, .111, -.17, .31 * sign);
          // The lower tree has a pair of flanking limbs. The tall one has
          // a single swept-back skirt just below its almost level table.
          for (let i = 0; i < 3; i++) {
            const low = i === 0 && (short || sign < 0);
            const a = main + sign * [1.01, -.98, .04][i] + between(-.21, .21);
            const base = spine[[2, 4, 5][i]];
            const spread = between(5.65, 7.18) - (short ? .49 : 0);
            const y = summit - (low ? short ? between(1.85, 2.51) : 1.36 : between(.21, .87));
            const arm = bough(base, radial(a, spread, y), i === 2 ? .112 : .123, .041, between(.29, .68), between(-.62, .62));
            const tint = between(.86, 1.1) * (low ? .91 : 1);
            // Branchlets depart in opposing directions at different nodes.
            // Their outer sprays curve back toward a shared crown envelope.
            for (let k = 0; k < 3; k++) {
              const side = k === 0 ? -1 : 1;
              const angle = a + (k === 2 ? 0 : side * between(.31, .56));
              const tip = radial(angle, k === 2 ? spread + between(.24, .81) : spread * between(.68, .99), y + between(.23, .79));
              const twig = bough(arm[[2, 3, 5][k]], tip, k === 2 ? .041 : .064, .021, .19, side * .23);
              pad(tip, angle, between(1.14, 1.56), tint);
              const second = twig[3].clone().add(radial(angle - side * 1.39, between(.78, 1.53), between(.32, .69)));
              bough(twig[2], second, .035, .016, .15, -.14);
              pad(second, angle + 1.57, between(.91, 1.34), tint * .96);
            }
            if (!low) {
              const peak = radial(a + between(-.47, .47), between(1.37, 2.95), summit + between(-.41, .18));
              const upright = bough(arm[1], peak, .084, .032, .15, -.35 * sign);
              pad(peak, a, between(1.32, 1.68), 1.05);
              const spire = peak.clone().add(radial(a + 1.87, 1.58, -.35));
              bough(upright[3], spire, .043, .021, .14, .21);
              pad(spire, a + .63, 1.26, .96);
            }
          }
        }
      }

      function datePalm() {
        const squat = row === 8;
        const neck = squat ? 6.4 : 9.18, stem = squat ? .24 : .207;
        const centre = v(0, neck, 0);
        const shaft = [v(), v(0, .28, 0)], radii = [1.48 * stem, 1.17 * stem];
        // Successive scars swell the stem. Short cut petioles interlock in the
        // collar and cast real shadows onto the lower, older leaves.
        for (let i = 0; i < 32; i++) {
          const t = i / 32, y = .4 + (neck - .4) * t;
          const radius = stem * (.94 + .71 * t ** 9);
          shaft.push(v(0, y, 0), v(0, y + .048, 0));
          radii.push(radius * 1.12, radius);
        }
        shaft.push(centre);
        radii.push(1.34 * stem);
        limb(shaft, radii, 14, 1.2);
        for (let i = 0; i < 59; i++) {
          const t = i / 59, a = i * golden;
          const y = neck + 1.32 * (t - 1);
          limb([radial(a, stem * .68, y), radial(a, stem * (1.43 + t * .65), y + between(.11, .26))],
            [.108, .081], 5, between(.89, 1.37));
        }

        // A date frond has one bending rachis and two ranks of alternating
        // pinnate blades. Each blade has a folded ridge and a long free point.
        // Old fronds hang back down the shaft, the inner spears stand erect.
        const count = squat ? 37 : 32;
        for (let j = 0; j < count; j++) {
          const age = j / (count - 1), a = golden * j + between(-.15, .15);
          const base = centre.clone().add(v(0, .24 - .52 * age, 0));
          const spread = (.53 + 4.12 * Math.sin(age * 2.45)) * between(.87, 1.1);
          const rise = (squat ? 3.19 : 3.53) * (1 - 1.05 * age) + between(-.19, .23);
          const fall = (squat ? 2.56 : 3.35) * age ** 1.58;
          const curve = between(-.23, .23);
          const tint = between(.84, 1.11) * (1.08 - .29 * age);
          const length = Math.hypot(spread, rise, fall);
          function point(t) {
            const out = spread * (1 - (1 - t) ** (1.15 + .4 * age));
            return base.clone().add(radial(a + curve * t, out, rise * t + (1.69 - .69 * age) * Math.sin(Math.PI * t) - fall * t * t));
          }
          const spine = [], widths = [];
          for (let k = 0; k <= 18; k++) {
            const t = k / 18;
            spine.push(point(t));
            widths.push(.012 + .082 * (1 - t) ** 1.64);
          }
          limb(spine, widths, 6, 1.36 - .24 * age);
          const blades = Math.floor(9.1 * length);
          for (const sign of [-1, 1]) for (let k = 0; k < blades; k++) {
            const t = .135 + .856 * (k + (sign > 0 ? .42 : 0)) / blades;
            const p = point(t);
            const along = point(t + .004).sub(p).normalize();
            const lateral = radial(a + curve * t + sign * Math.PI / 2, 1);
            const scale = (squat ? 1.06 : 1) * between(.78, 1.13) * (.13 + .77 * Math.sin(Math.PI * t) ** .68);
            const curl = between(.02, .26) - .38 * age;
            const blade = lateral.clone().multiplyScalar(scale * (.77 - .32 * t))
              .addScaledVector(along, scale * (.53 + .46 * t)).addScaledVector(up, scale * curl);
            const fold = blade.clone().cross(along).normalize().multiplyScalar(sign);
            const axis = fold.clone().cross(blade).normalize();
            const shade = tint * between(.77, 1.18);
            let prev;
            for (const u of [0, .22, .58, 1]) {
              const mid = p.clone().addScaledVector(blade, u).addScaledVector(up, -.42 * scale * u * u);
              const w = (.022 + .028 * scale) * (u === 1 ? .055 : u === 0 ? .49 : 1);
              const i = leaves.vertex(mid.clone().addScaledVector(axis, -w), shade * .83);
              leaves.vertex(mid.clone().addScaledVector(fold, .49 * w), shade * 1.18);
              leaves.vertex(mid.clone().addScaledVector(axis, w), shade * .94);
              if (prev !== undefined) {
                leaves.strip(prev, prev + 1, i, i + 1);
                leaves.strip(prev + 1, prev + 2, i + 1, i + 2);
              }
              if (u === .58) anchors.push(mid);
              prev = i;
            }
          }
        }
        // Warm pendant fruit strands below a few older fronds.
        for (let j = 0; j < 5; j++) {
          const a = j * golden;
          const joint = radial(a, between(.46, .71), neck - .39);
          limb([centre, joint], [.049, .028], 5, 1.42);
          for (let k = 0; k < 8; k++) {
            const tip = joint.clone().add(radial(golden * k, between(.04, .18), between(-.77, -.45)));
            const stalk = joint.clone().lerp(tip, .48).add(radial(golden * k, .069));
            limb([joint, stalk, tip], [.021, .055, .029], 5, between(1.15, 1.78));
          }
        }
      }

      if (palm) datePalm();
      else acacia();
      const model = new T.Group();
      const mask = shootMask();
      model.branchesMesh = wood.mesh(mask);
      model.leavesMesh = leaves.mesh(mask);
      model.add(model.branchesMesh, model.leavesMesh);
      model.anchors = anchors;
      return model;
    }

    function presetTree(row, name, seed, size, density) {
      const model = new Tree();
      model.loadPreset(name);
      const opts = model.options;
      opts.seed = seed;
      opts.leaves.size *= size;
      opts.leaves.count = Math.round(opts.leaves.count * density);
      opts.branch.gnarliness[0] *= .35;
      if (row === 0) opts.branch.start[1] = .34;
      if (row === 1) opts.branch.children[0] = 12;
      if (row === 2) opts.branch.angle[1] = 62;
      if (row >= 4) {
        opts.branch.start[1] = row === 4 ? .17 : .27;
        opts.branch.children[0] = row === 4 ? 104 : 89;
        opts.branch.angle[1] = row === 4 ? 104 : 99;
        opts.branch.radius[0] *= .83;
      }
      model.generate();
      return model;
    }

    // The walk model uses the same tree-space frame as its three projections.
    // Quantise an interleaved vertex to 20 bytes (position, material, normal,
    // openness, UV). The header gives the index count of each atlas row.
    const counts = [], vertices = [], indices = [];
    function pack(row, meshes, radius, height) {
      const first = indices.length;
      const roof = new Float32Array(40 * 40);
      const cell = v => Math.max(1, Math.min(38, Math.floor(20 + 18 * v / radius)));
      const leaf = meshes[1].geometry.attributes.position;
      for (let i=0; i<leaf.count; i++) {
        const k = cell(leaf.getX(i)) + 40 * cell(leaf.getZ(i));
        roof[k] = Math.max(roof[k], leaf.getY(i) / height);
      }
      const snorm = v => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
      for (const [part, mesh] of meshes.entries()) {
        const { position: p, normal: n, uv, tint } = mesh.geometry.attributes;
        const offset = vertices.length / 10;
        for (const index of mesh.geometry.index.array) indices.push(index + offset);
        for (let i=0; i<p.count; i++) {
          const x = p.getX(i), y = p.getY(i) / height, z = p.getZ(i);
          const k = cell(x) + 40 * cell(z);
          let exposure = 0;
          for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++)
            exposure += Math.max(0, 1 - 4 * Math.max(0,roof[k+a+40*b]-y)) / 9;
          const shade = (.48 + .42*exposure + .10*y) * (tint?.getX(i) ?? 1);
          vertices.push(snorm(.965*x/radius), snorm(-.965*z/radius), snorm(y), part ? 32767 : 0,
            snorm(n.getX(i)), snorm(-n.getZ(i)), snorm(n.getY(i)), snorm(shade),
            snorm(uv.getX(i) / 16), snorm((1-uv.getY(i)) / 16));
        }
      }
      counts.push(indices.length-first);
    }
    for (const [row, [name, seed, size, density]] of variants.entries()) {
      const custom = size === undefined;
      const model = custom ? drylandTree(row, seed) : presetTree(row, name, seed, size, density);
      const bottom = (variants.length - 1 - row) * side;
      const bounds = new T.Box3().setFromObject(model);
      const radius = Math.max(bounds.max.x, bounds.max.z, -bounds.min.x, -bounds.min.z);
      const height = bounds.max.y;
      model.scale.set(.965 / radius, 1.94 / height, .965 / radius);
      model.position.y = -.97;
      scene.add(model);
      // Spread individual leafy branches around the actual scaffold, retaining
      // the position of each leaf cluster in the tree's normalized coordinates.
      model.updateMatrixWorld(true);
      const positions = model.leavesMesh.geometry.attributes.position;
      const candidates = [];
      const count = custom ? model.anchors.length : Math.floor(positions.count / 4);
      for (let i = 0; i < count; i++) {
        const mid = custom ? model.anchors[i] : new T.Vector3().fromBufferAttribute(positions, i * 4)
          .add(new T.Vector3().fromBufferAttribute(positions, i * 4 + 2)).multiplyScalar(.5);
        mid.applyMatrix4(model.matrixWorld);
        candidates.push({ p: new T.Vector3(mid.x, -mid.z, mid.y), d: Infinity });
      }
      let last = new T.Vector3(0,0,.2);
      for (let j = 0; j < 24; j++) {
        let best;
        for (const pt of candidates) {
          pt.d = Math.min(pt.d, pt.p.distanceToSquared(last));
          if (!best || pt.d > best.d) best = pt;
        }
        last = best.p;
        tips.push(...last.toArray().map(x => Number(x.toFixed(4))));
      }
      const meshes = [model.branchesMesh, model.leavesMesh];
      console.log(name, seed, meshes.map(m => m.geometry.index.count / 3).join(' + '), height.toFixed(2), radius.toFixed(2));
      if (!custom) await Promise.all(meshes.map(m => m.material.map.image.decode()));
      if (models) {
        pack(row, meshes, radius, height);
        scene.remove(model);
        continue;
      }
      for (const mesh of meshes) {
        const wood = mesh === model.branchesMesh;
        const texture = ultra && !custom && !wood ? foliage(row) : mesh.material.map;
        texture.premultiplyAlpha = false;
        texture.needsUpdate = true;
        mesh.material = new T.ShaderMaterial({
          side: T.DoubleSide,
          defines: { ULTRA: Number(ultra), DATE_PALM: Number(row >= 7), ...(custom ? { DRY_TREE: 1 } : {}) },
          uniforms: {
            pigment: { value: texture }, skyMap: { value: null }, wood: { value: wood },
            skyPass: { value: true }, axis: { value: plane }, slab: { value: interval },
          },
          vertexShader: `
          varying vec2 st;
          varying vec3 local;
          varying vec3 n;
          #ifdef DRY_TREE
          attribute float tint;
          varying float shade;
          #endif
          void main(){
            st=uv;
            #ifdef DRY_TREE
            shade=tint;
            #endif
            local=(modelMatrix*vec4(position,1.)).xyz;
            n=normal;
            gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);
          }`,
          fragmentShader: `
          varying vec2 st;
          varying vec3 local;
          varying vec3 n;
          uniform sampler2D pigment, skyMap;
          uniform vec3 axis;
          uniform vec2 slab;
          uniform bool wood,skyPass;
          #ifdef DRY_TREE
          varying float shade;
          #endif
          void main(){
            vec4 texel=texture2D(pigment,wood?st*vec2(1.,4.):st);
            #if DATE_PALM
            texel=vec4(1.); // Leaflet edges are geometry.
            #endif
            if(!wood&&texel.a<.38)discard;
            if(skyPass){gl_FragColor=vec4(1.);return;}
            float d=dot(local,axis);
            if(d<slab.x||d>slab.y)discard;
            vec2 uv=vec2(local.x,-local.z)*.5+.5;
            float exposure=0.;
            for(int i=0;i<13;i++){
              float angle=float(i)*2.39996;
              float h=2.9-5.9*texture2D(skyMap,uv+.005*float(i)*vec2(cos(angle),sin(angle))).r;
              exposure+=1.-smoothstep(.02,.58,h-local.y);
            }
            float ao=.58+.55*exposure/13.+.1*local.y;
            vec3 c=pow(max(texel.rgb,vec3(.001)),vec3(.4545));
            float leaf=dot(c,vec3(.2,.72,.08));
            float intensity=clamp(.24+1.35*leaf,.4,1.3);
            vec3 rgb=wood?mix(c,vec3(.37,.275,.21),.38):vec3(.56,.70,.37)*intensity*(.82+.23*abs(n.y));
            #ifdef DRY_TREE
            // Only the sky is baked. Keep green above red on every living
            // leaflet so the runtime paint can separate it from the wood.
            if(wood){
              #if DATE_PALM
              float bark=.92+.08*cos(23.*atan(local.z,local.x)+6.*local.y);
              rgb=vec3(.468,.332,.215)*shade*bark;
              ao=.73+.38*exposure/13.;
              #else
              // Keep fork undersides in shade even where the open crown
              // exposes bark to the sky. Mute the orange of sunlit limbs.
              float bark=.94+.06*cos(21.*atan(local.z,local.x)+8.*local.y);
              rgb=vec3(.402,.312,.231)*shade*bark;
              ao=.65+.35*exposure/13.+.19*normalize(n).y;
              #endif
            }else{
              float facesSky=abs(normalize(n).y);
              #if DATE_PALM
              rgb=vec3(.455,.692,.395)*shade*(.80+.23*facesSky);
              #else
              rgb=vec3(.483,.666,.285)*shade*(.79+.24*facesSky)*(.48+.90*leaf);
              #endif
              ao=.57+.48*exposure/13.+.06*local.y;
            }
            #endif
            #if ULTRA
            if (!wood) {
              #ifndef DRY_TREE
              // Preserve local differences in the sprays. Leave chroma
              // separation for the runtime's leaf / bark classifier.
              float level=clamp(.19+leaf*.87,.24,.93);
              rgb=vec3(min(.88,.65+.16*c.r),1.,.34+.42*c.b)*level*(.86+.19*abs(n.y));
              #endif
              float openSky=exposure/13.;
              ao*=.77+.34*openSky+.07*local.y;
              rgb.rb*=mix(vec2(.86,1.16),vec2(1.04,.91),openSky);
            }
            #endif
            gl_FragColor=vec4(rgb*ao,1.);
          }`,
        });
      }
      renderer.setRenderTarget(sky);
      renderer.clear();
      renderer.render(scene, skyCamera);
      renderer.setRenderTarget(null);
      for (const mesh of meshes) {
        mesh.material.uniforms.skyMap.value = sky.depthTexture;
        mesh.material.uniforms.skyPass.value = false;
      }
      for (let axis = 0; axis < 3; axis++) {
        plane.set(axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, axis === 0 ? 1 : 0);
        camera.position.copy(plane).multiplyScalar(3);
        camera.up.set(0, axis === 2 ? 0 : 1, axis === 2 ? -1 : 0);
        camera.lookAt(0, 0, 0);
        for (let slice = 0; slice < 4; slice++) {
          const edges = [-1, -.24, .24, 1];
          interval.set(slice === 3 ? -1 : edges[slice], slice === 3 ? 1 : edges[slice + 1]);
          renderer.setViewport((axis * 4 + slice) * side, bottom, side, side);
          renderer.render(scene, camera);
        }
      }
      planStamp(row, 11, row);
      if (row < 3) {
        // The last camera is looking straight down. Render the same tree
        // without leaves in the next unused cell, then clear it for the sprigs.
        model.leavesMesh.visible = false;
        renderer.setViewport(12 * side, bottom, side, side);
        renderer.render(scene, camera);
        planStamp(row, 12, 9 + row);
        renderer.setScissor(12 * side, bottom, side, side);
        renderer.setScissorTest(true);
        renderer.clear();
        renderer.setScissorTest(false);
      }
      scene.remove(model);
      // A periodic stand of twigs at a much smaller spatial scale. Repeat
      // complete branches across tile edges, with no view-dependent grain.
      const sprig = new T.Mesh(new T.PlaneGeometry(), new T.ShaderMaterial({
        uniforms: { pigment: meshes[1].material.uniforms.pigment, tint: { value: 1 } },
        vertexShader: `
          varying vec2 st;
          void main(){st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
        `,
        fragmentShader: `
          uniform sampler2D pigment;
          uniform float tint;
          varying vec2 st;
          void main(){
            vec4 source=texture2D(pigment,st);
            if(source.a<.48)discard;
            float tone=clamp(.19+pow(source.g,.4545)*.81,.20,.82);
            gl_FragColor=vec4(vec3(tone*tint),1.);
          }`,
      }));
      scene.add(sprig);
      camera.position.set(0,0,3);
      camera.up.set(0,1,0);
      camera.lookAt(0,0,0);
      renderer.setViewport(12*side,bottom,side,side);
      let state=seed;
      const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
      for(let j=0;j<28;j++){
        const x=2*rand()-1,y=2*rand()-1;
        sprig.rotation.z=(rand()-.5)*5.5;
        sprig.scale.setScalar(.85+.8*rand());
        sprig.material.uniforms.tint.value=.65+.5*j/27;
        sprig.material.uniformsNeedUpdate=true;
        for(let i=-1;i<=1;i++) for(let k=-1;k<=1;k++){
          sprig.position.set(x+2*i,y+2*k,j*.02);
          renderer.render(scene,camera);
        }
      }
      // Keep one unmixed, cut-out branch per species for the nearest mesh.
      renderer.setViewport(13*side,bottom,side,side);
      sprig.position.set(0,0,0);
      sprig.rotation.z=0;
      sprig.scale.setScalar(1.94);
      sprig.material.uniforms.tint.value=1;
      sprig.material.uniformsNeedUpdate=true;
      renderer.render(scene,camera);
      scene.remove(sprig);
      if (custom || ultra) meshes[1].material.uniforms.pigment.value.dispose();
      sprig.material.dispose();
      sprig.geometry.dispose();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    if (models) {
      const bytes = new Uint8Array(await new Blob([new Uint32Array(counts), new Uint32Array(indices), new Int16Array(vertices)]).arrayBuffer());
      let data = '';
      for (let i=0;i<bytes.length;i+=16384) data += String.fromCharCode(...bytes.subarray(i,i+16384));
      return { data: btoa(data) };
    }
    // Downsample from the very same projections to keep the smaller Ultra
    // sheet aligned on devices with 4096-pixel textures or little headroom.
    const images = [renderer.domElement];
    for (const divisor of (ultra ? [2] : [2,4])) {
      const smaller = document.createElement('canvas');
      smaller.width = renderer.domElement.width / divisor;
      smaller.height = renderer.domElement.height / divisor;
      smaller.getContext('2d').drawImage(images.at(-1), 0, 0, smaller.width, smaller.height);
      images.push(smaller);
    }
    if (!ultra) images.push(plan);
    return { images: images.map(c => c.toDataURL('image/webp', .96)), tips };
  }, {ultra, models});
  if (models) writeFileSync(out + '/near.mesh', Buffer.from(result.data, 'base64'));
  const outputNames = ultra ? ['crowns-ultra', 'crowns-detail'] : ['crowns', 'crowns-compact', 'crowns-small', 'town-plans'];
  for (const [i, name] of (models ? [] : outputNames).entries()) {
    if (!result.images[i].startsWith('data:image/webp;base64,')) throw Error('WebP unavailable');
    writeFileSync(out + '/' + name + '.webp', Buffer.from(result.images[i].split(',')[1], 'base64'));
  }
  if (!ultra && !models) {
    const rows = Array.from({ length: result.tips.length / 72 }, (_, i) => result.tips.slice(i*72, i*72+72).join(', '));
    writeFileSync(out + '/tips.ts', '// Generated by scripts/bake_forest.mjs. 24 crown positions per species in tree space.\nexport const FOREST_TIPS = new Float32Array([\n  ' + rows.join(',\n  ') + ',\n]);\n');
    writeFileSync('src/ui/public/licenses/ez-tree.txt', readFileSync(resolve(tree, 'LICENSE')));
  }
} finally {
  await context.close();
}
