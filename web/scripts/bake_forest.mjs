/**
 * Bake the Satellite forest atlas from EZ Tree and original dryland tree models.
 * From web/, install the generator in a private tool directory (no app dependency):
 *   npm install --prefix out/forest-tool --ignore-scripts --no-audit @dgreenheck/ez-tree@1.1.0 three@0.167.1
 *   node scripts/bake_forest.mjs out/forest-tool
 * One local Chromium page, no HTTP server or remote assets. See world/forest/README.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const modules = resolve(process.argv[2] ?? 'out/forest-tool', 'node_modules');
const tree = resolve(modules, '@dgreenheck/ez-tree');
const three = resolve(modules, 'three');
const out = 'src/render/world/forest';
const context = await launchV2Chrome({ freshProfile: true, backend: 'd3d11', viewport: { width: 1200, height: 900 } });
try {
  const page = context.pages()[0];
  const files = { '/tree': resolve(tree, 'build/ez-tree.es.js'), '/three': resolve(three, 'build/three.module.js') };
  await page.route('http://forest.local/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three"}}</script>' });
    if (!Object.hasOwn(files, path)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: readFileSync(files[path]) });
  });
  page.on('console', msg => console.log(msg.text().slice(0, 340)));
  await page.goto('http://forest.local/');
  console.log(await requireCaptureGpu(page));
  const result = await page.evaluate(async () => {
    const T = await import('/three');
    const loaded = new Promise((ok, fail) => {
      T.DefaultLoadingManager.onLoad = ok;
      T.DefaultLoadingManager.onError = fail;
    });
    const { Tree } = await import('/tree');
    await loaded;
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    const side = 256;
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
    renderer.setSize(14 * side, variants.length * side);
    renderer.setClearColor(0, 0);
    renderer.autoClear = false;
    renderer.clear();
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 6);
    // Render each slab through the whole tree's sky visibility map. The tree
    // turns with its root, so avoid baking a directional sun into the texture.
    const sky = new T.WebGLRenderTarget(768, 768);
    sky.depthTexture = new T.DepthTexture(768, 768);
    const skyCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 6);
    skyCamera.position.set(0, 3, 0);
    skyCamera.up.set(0, 0, -1);
    skyCamera.lookAt(0, 0, 0);
    const plane = new T.Vector3(),
      interval = new T.Vector2();
    const tips = [];
    // The top-down city renderer needs only column 11. Keep its three
    // winter profiles with them, so it never downloads the vertical sheets.
    const plan = document.createElement('canvas'),
      planCell = side / 2;
    plan.width = 3 * planCell;
    plan.height = 4 * planCell;
    const planContext = plan.getContext('2d');
    const planStamp = (row, column, index) => planContext.drawImage(renderer.domElement, column * side, row * side, side, side, (index % 3) * planCell, Math.floor(index / 3) * planCell, planCell, planCell);
    // Dryland trees are built in metres, Y up. Use one indexed mesh for all
    // the wood and one for the greenery, even for thousands of leaflets.
    // The local seed owns every choice, independently of the preset library.
    function drylandTree(row, seed) {
      let state = seed;
      const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
      const between = (lo, hi) => lo + (hi - lo) * rand();
      const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
      const radial = (azimuth, reach, y = 0) => v(reach * Math.cos(azimuth), y, reach * Math.sin(azimuth));
      const up = v(0, 1, 0),
        turn = Math.PI * 2,
        golden = 2.39996323;
      const palm = row >= 7;
      const anchors = [];
      function batch() {
        const points = [],
          indices = [],
          uv = [],
          tones = [];
        return {
          vertex(p, tone, x = 0, y = 0) {
            points.push(p.x, p.y, p.z);
            tones.push(tone);
            uv.push(x, y);
            return tones.length - 1;
          },
          strip(a, b, c, d) {
            indices.push(a, b, c, b, d, c);
          },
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
      const wood = batch(),
        leaves = batch();

      // Sweep a tapered polygon along a broken line. Parallel-transport the
      // previous ring's tangent so the bark and taper stay continuous at a bend.
      function limb(path, radii, sides = 6, tone = 1) {
        let lateral, prev;
        for (let j = 0; j < path.length; j++) {
          const axis = path[Math.min(j + 1, path.length - 1)]
            .clone()
            .sub(path[Math.max(j - 1, 0)])
            .normalize();
          if (!lateral) lateral = Math.abs(axis.y) > 0.85 ? v(1) : up.clone();
          lateral.addScaledVector(axis, -axis.dot(lateral)).normalize();
          const perpendicular = axis.clone().cross(lateral);
          const ring = [];
          for (let i = 0; i < sides; i++) {
            const a = (i * turn) / sides;
            const r = radii[j] * (1 + 0.058 * Math.cos(5 * a + j * 0.24));
            const p = path[j]
              .clone()
              .addScaledVector(lateral, Math.cos(a) * r)
              .addScaledVector(perpendicular, Math.sin(a) * r);
            ring.push(wood.vertex(p, tone * (0.94 + 0.12 * Math.cos(a * 3 + 0.24 * j))));
          }
          if (prev)
            for (let i = 0; i < sides; i++) {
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
        for (let s of [-1, 1])
          for (let j = 0; j < pairs; j++) {
            const t = (j + (s === 1 ? 0.35 : 0)) / pairs;
            const y = 235 - 204 * t,
              X = 128 + s * (1 - 0.7 * t * t) * between(82, 110);
            const Y = y - Math.min(20 + 52 * (1 - t), y - 10);
            stem(128, y, X, Y, palm ? 5 : 2);
            if (!palm)
              for (let k = 1; k <= 6; k++)
                for (const sign of [-1, 1]) {
                  const u = k / 6;
                  const value = Math.round(between(104, 196));
                  ctx.fillStyle = 'rgb(' + value + ',' + value + ',' + value + ')';
                  ctx.beginPath();
                  ctx.ellipse(128 + (X - 128) * u + s * sign * 5, y + (Y - y) * u + sign * 6, between(10, 15), between(4, 7), s * (sign === 1 ? -0.09 : -1.12), 0, turn);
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
        limb([v(), v(0.035, 0.29, -0.05), v(-0.08, 1.64, 0.04), fork], [0.376, 0.304, 0.267, 0.238], 12, 0.98);
        for (let j = 0; j < 5; j++) {
          const a = golden * j;
          limb([v(0, 0.66, 0), radial(a, 0.28, 0.15), radial(a, between(0.44, 0.75), 0.01)], [0.16, 0.135, 0.016]);
        }

        // Retain a continuous line of growth from each crotch. Eased taper,
        // sideways kinks and a low elbow before each bough turns up to the light.
        function bough(base, end, r0, r1, sag, crook) {
          const across = end.clone().sub(base).cross(up).normalize();
          const point = (t, swing, drop) =>
            base
              .clone()
              .lerp(end, t)
              .addScaledVector(across, crook * swing)
              .addScaledVector(up, -sag * drop);
          const path = [base, point(0.22, 0.47, 0.65), point(0.43, 1, 0.95), point(0.62, between(0.32, 0.91), 1), point(0.84, between(-0.33, 0.3), 0.61), end];
          limb(path, [r0, 0.86 * r0 + 0.14 * r1, 0.58 * r0 + 0.42 * r1, 0.47 * r0 + 0.53 * r1, 0.24 * r0 + 0.76 * r1, r1], r0 > 0.12 ? 9 : 6, between(0.84, 1.03));
          return path;
        }

        // Each spray starts exactly on a twig. Smaller individual shoots
        // leave windows between contiguous fans of bipinnate foliage.
        function pad(base, azimuth, width, tint) {
          const depth = between(0.64, 0.92) * width;
          const tilt = between(-0.28, 0.24);
          const count = 11 + Math.floor(4 * rand());
          for (let j = 0; j < count; j++) {
            const a = j * golden + azimuth;
            const rho = Math.sqrt((j + 0.5) / count);
            const reach = radial(azimuth, width * Math.cos(a)).add(radial(azimuth + Math.PI / 2, depth * Math.sin(a)));
            const tip = base.clone().addScaledVector(reach, rho * 0.84);
            tip.y += width * (0.48 - 0.47 * rho * rho + tilt * Math.cos(a) + between(-0.11, 0.13));
            const elbow = base
              .clone()
              .lerp(tip, 0.54)
              .add(radial(a, 0.072, -0.09));
            limb([base, elbow, tip], [0.029, 0.019, 0.008], 4);
            for (let k = 0; k < 9; k++) {
              const dir = k * golden + a;
              const p = k === 0 ? elbow : tip;
              const q = p.clone().add(radial(dir, between(0.21, 0.53) * width, between(-0.14, 0.52) * width));
              const edge = radial(dir + Math.PI / 2, between(0.17, 0.36) * width, between(-0.16, 0.16));
              const shade = tint * between(0.8, 1.21);
              const i = leaves.vertex(p.clone().sub(edge), 0.81 * shade, 0, 0);
              leaves.vertex(p.clone().add(edge), 0.81 * shade, 1, 0);
              leaves.vertex(q.clone().sub(edge), shade, 0, 1);
              leaves.vertex(q.clone().add(edge), 1.08 * shade, 1, 1);
              leaves.strip(i, i + 1, i + 2, i + 3);
              anchors.push(p.clone().lerp(q, 0.57));
            }
          }
        }

        // A wind-pruned umbrella and an older, low, spreading tree. Each
        // scaffold has its own bearing, reach and height. In particular the
        // two side elevations should not be mirror images of the same fan.
        // [azimuth, reach, height of the last fork, bend, foliage scale]
        const arms = short
          ? [
              [-0.25, 6.85, 6.39, -0.78, 1.08],
              [0.82, 4.12, 7.65, 0.55, 1.13],
              [1.76, 5.86, 6.81, -0.48, 0.93],
              [2.91, 6.09, 7.54, 0.71, 1.18],
              [3.89, 4.68, 7.88, 0.64, 1.03],
              [5.06, 5.63, 6.01, -0.66, 0.94],
            ]
          : [
              [-0.36, 7.18, 7.85, 0.58, 1.15],
              [0.55, 5.7, 7.44, -0.62, 0.96],
              [1.48, 6.66, 7.86, 0.82, 1.03],
              [2.36, 4.72, 8.19, -0.58, 1.14],
              [3.28, 6.51, 7.26, -0.91, 1.07],
              [4.67, 6.04, 7.9, 0.74, 1.05],
            ];
        // Three unequal leaders carry the weight. Their secondaries leave
        // at different nodes, with a much more horizontal final growth habit.
        const leaders = [];
        for (let i = 0; i < arms.length; i += 2) {
          const [a, , y, bend] = arms[i];
          const origin = i === 4 ? leaders[0][1] : fork;
          const elbow = radial(a + 0.36, i === 2 ? 2.64 : 1.94, y - (short ? 2.05 : 1.84));
          leaders.push(bough(origin, elbow, i === 4 ? 0.154 : 0.196, 0.116, -0.21, bend * 0.62));
        }
        for (const [i, [a, reach, y, bend, scale]] of arms.entries()) {
          const trunk = leaders[i >> 1];
          const shoulder = radial(a + 0.1, reach * 0.79, y - 0.96);
          const arm = bough(trunk[i % 2 ? 3 : 5], shoulder, 0.124, 0.068, 0.27, bend * 0.71);
          const colour = between(0.91, 1.08);
          // Loose clusters separated by windows to the sky. Each crown edge
          // is built from several overlapping fans, including a lower skirt.
          for (const [j, side] of [-1, 1, 0].entries()) {
            const dir = a + side * between(0.22, 0.39);
            const end = radial(dir, reach * (side ? between(0.76, 1.01) : 1.09), y + between(-0.33, 0.36) - (j === 0 && i % 2 ? 0.54 : 0));
            const twig = bough(arm[2 + j + (j === 2 ? 1 : 0)], end, side ? 0.063 : 0.069, 0.019, -0.14, 0.21 * (side || 1));
            const fan = between(1.02, 1.54) * scale;
            pad(end, dir, fan, colour);
            const off = dir + (side || 1) * 1.29;
            const edge = twig[3].clone().add(radial(off, between(0.62, 1.18), between(0.07, 0.49)));
            bough(twig[2], edge, 0.036, 0.015, 0.07, -0.15);
            pad(edge, off, fan * 0.79, colour * 0.92);
          }
          // Fill the top from the leaders, so no pole rises through empty air.
          const head = radial(a + 0.25, between(1.36, 3.13), (short ? 8.31 : 8.55) + between(-0.47, 0.24));
          const shoot = bough(trunk[4], head, 0.089, 0.032, -0.22, bend * 0.45);
          pad(head, a, between(1.22, 1.65), colour * 1.04);
          const inner = shoot[3].clone().add(radial(a - 1.23, 1.32, 0.19));
          bough(shoot[2], inner, 0.052, 0.017, -0.12, 0.23);
          pad(inner, a, 1.13, colour * 0.97);
        }
      }

      function datePalm() {
        const squat = row === 8;
        const neck = squat ? 6.4 : 9.18,
          stem = squat ? 0.24 : 0.207;
        const centre = v(0, neck, 0);
        const shaft = [v(), v(0, 0.28, 0)],
          radii = [1.48 * stem, 1.17 * stem];
        // Successive scars swell the stem. Short cut petioles interlock in the
        // collar and cast real shadows onto the lower, older leaves.
        for (let i = 0; i < 32; i++) {
          const t = i / 32,
            y = 0.4 + (neck - 0.4) * t;
          const radius = stem * (0.94 + 0.71 * t ** 9);
          shaft.push(v(0, y, 0), v(0, y + 0.048, 0));
          radii.push(radius * 1.12, radius);
        }
        shaft.push(centre);
        radii.push(1.34 * stem);
        limb(shaft, radii, 14, 1.2);
        for (let i = 0; i < 59; i++) {
          const t = i / 59,
            a = i * golden;
          const y = neck + 1.32 * (t - 1);
          limb([radial(a, stem * 0.68, y), radial(a, stem * (1.43 + t * 0.65), y + between(0.11, 0.26))], [0.108, 0.081], 5, between(0.89, 1.37));
        }

        // A date frond has one bending rachis and two ranks of alternating
        // pinnate blades. Each blade has a folded ridge and a long free point.
        // Old fronds hang back down the shaft, the inner spears stand erect.
        const count = squat ? 37 : 32;
        for (let j = 0; j < count; j++) {
          const age = j / (count - 1),
            a = golden * j + between(-0.15, 0.15);
          const base = centre.clone().add(v(0, 0.24 - 0.52 * age, 0));
          const spread = (0.53 + 4.12 * Math.sin(age * 2.45)) * between(0.87, 1.1);
          const rise = (squat ? 3.19 : 3.53) * (1 - 1.05 * age) + between(-0.19, 0.23);
          const fall = (squat ? 2.56 : 3.35) * age ** 1.58;
          const curve = between(-0.23, 0.23);
          const tint = between(0.84, 1.11) * (1.08 - 0.29 * age);
          const length = Math.hypot(spread, rise, fall);
          function point(t) {
            const out = spread * (1 - (1 - t) ** (1.15 + 0.4 * age));
            return base.clone().add(radial(a + curve * t, out, rise * t + (1.69 - 0.69 * age) * Math.sin(Math.PI * t) - fall * t * t));
          }
          const spine = [],
            widths = [];
          for (let k = 0; k <= 18; k++) {
            const t = k / 18;
            spine.push(point(t));
            widths.push(0.012 + 0.082 * (1 - t) ** 1.64);
          }
          limb(spine, widths, 6, 1.36 - 0.24 * age);
          const blades = Math.floor(9.1 * length);
          for (const sign of [-1, 1])
            for (let k = 0; k < blades; k++) {
              const t = 0.135 + (0.856 * (k + (sign > 0 ? 0.42 : 0))) / blades;
              const p = point(t);
              const along = point(t + 0.004)
                .sub(p)
                .normalize();
              const lateral = radial(a + curve * t + (sign * Math.PI) / 2, 1);
              const scale = (squat ? 1.06 : 1) * between(0.78, 1.13) * (0.13 + 0.77 * Math.sin(Math.PI * t) ** 0.68);
              const curl = between(0.02, 0.26) - 0.38 * age;
              const blade = lateral
                .clone()
                .multiplyScalar(scale * (0.77 - 0.32 * t))
                .addScaledVector(along, scale * (0.53 + 0.46 * t))
                .addScaledVector(up, scale * curl);
              const fold = blade.clone().cross(along).normalize().multiplyScalar(sign);
              const axis = fold.clone().cross(blade).normalize();
              const shade = tint * between(0.77, 1.18);
              let prev;
              for (const u of [0, 0.22, 0.58, 1]) {
                const mid = p
                  .clone()
                  .addScaledVector(blade, u)
                  .addScaledVector(up, -0.42 * scale * u * u);
                const w = (0.022 + 0.028 * scale) * (u === 1 ? 0.055 : u === 0 ? 0.49 : 1);
                const i = leaves.vertex(mid.clone().addScaledVector(axis, -w), shade * 0.83);
                leaves.vertex(mid.clone().addScaledVector(fold, 0.49 * w), shade * 1.18);
                leaves.vertex(mid.clone().addScaledVector(axis, w), shade * 0.94);
                if (prev !== undefined) {
                  leaves.strip(prev, prev + 1, i, i + 1);
                  leaves.strip(prev + 1, prev + 2, i + 1, i + 2);
                }
                if (u === 0.58) anchors.push(mid);
                prev = i;
              }
            }
        }
        // Warm pendant fruit strands below a few older fronds.
        for (let j = 0; j < 5; j++) {
          const a = j * golden;
          const joint = radial(a, between(0.46, 0.71), neck - 0.39);
          limb([centre, joint], [0.049, 0.028], 5, 1.42);
          for (let k = 0; k < 8; k++) {
            const tip = joint.clone().add(radial(golden * k, between(0.04, 0.18), between(-0.77, -0.45)));
            const stalk = joint
              .clone()
              .lerp(tip, 0.48)
              .add(radial(golden * k, 0.069));
            limb([joint, stalk, tip], [0.021, 0.055, 0.029], 5, between(1.15, 1.78));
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
      opts.branch.gnarliness[0] *= 0.35;
      if (row === 0) opts.branch.start[1] = 0.34;
      if (row === 1) opts.branch.children[0] = 12;
      if (row === 2) opts.branch.angle[1] = 62;
      if (row >= 4) {
        opts.branch.start[1] = row === 4 ? 0.17 : 0.27;
        opts.branch.children[0] = row === 4 ? 104 : 89;
        opts.branch.angle[1] = row === 4 ? 104 : 99;
        opts.branch.radius[0] *= 0.83;
      }
      model.generate();
      return model;
    }

    for (const [row, [name, seed, size, density]] of variants.entries()) {
      const custom = size === undefined;
      const model = custom ? drylandTree(row, seed) : presetTree(row, name, seed, size, density);
      const bottom = (variants.length - 1 - row) * side;
      const bounds = new T.Box3().setFromObject(model);
      const radius = Math.max(bounds.max.x, bounds.max.z, -bounds.min.x, -bounds.min.z);
      const height = bounds.max.y;
      model.scale.set(0.965 / radius, 1.94 / height, 0.965 / radius);
      model.position.y = -0.97;
      scene.add(model);
      // Spread individual leafy branches around the actual scaffold, retaining
      // the position of each leaf cluster in the tree's normalized coordinates.
      model.updateMatrixWorld(true);
      const positions = model.leavesMesh.geometry.attributes.position;
      const candidates = [];
      const count = custom ? model.anchors.length : Math.floor(positions.count / 4);
      for (let i = 0; i < count; i++) {
        const mid = custom
          ? model.anchors[i]
          : new T.Vector3()
              .fromBufferAttribute(positions, i * 4)
              .add(new T.Vector3().fromBufferAttribute(positions, i * 4 + 2))
              .multiplyScalar(0.5);
        mid.applyMatrix4(model.matrixWorld);
        candidates.push({ p: new T.Vector3(mid.x, -mid.z, mid.y), d: Infinity });
      }
      let last = new T.Vector3(0, 0, 0.2);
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
      for (const mesh of meshes) {
        const texture = mesh.material.map;
        const wood = mesh === model.branchesMesh;
        texture.premultiplyAlpha = false;
        texture.needsUpdate = true;
        mesh.material = new T.ShaderMaterial({
          side: T.DoubleSide,
          defines: custom ? { DRY_TREE: 1, DATE_PALM: row >= 7 ? 1 : 0 } : { DATE_PALM: 0 },
          uniforms: { pigment: { value: texture }, skyMap: { value: null }, wood: { value: wood }, skyPass: { value: true }, axis: { value: plane }, slab: { value: interval } },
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
              rgb=vec3(.326,.268,.209)*shade*bark;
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
          const edges = [-1, -0.24, 0.24, 1];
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
      const sprig = new T.Mesh(
        new T.PlaneGeometry(),
        new T.ShaderMaterial({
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
        }),
      );
      scene.add(sprig);
      camera.position.set(0, 0, 3);
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      renderer.setViewport(12 * side, bottom, side, side);
      let state = seed;
      const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
      for (let j = 0; j < 28; j++) {
        const x = 2 * rand() - 1,
          y = 2 * rand() - 1;
        sprig.rotation.z = (rand() - 0.5) * 5.5;
        sprig.scale.setScalar(0.85 + 0.8 * rand());
        sprig.material.uniforms.tint.value = 0.65 + (0.5 * j) / 27;
        sprig.material.uniformsNeedUpdate = true;
        for (let i = -1; i <= 1; i++)
          for (let k = -1; k <= 1; k++) {
            sprig.position.set(x + 2 * i, y + 2 * k, j * 0.02);
            renderer.render(scene, camera);
          }
      }
      // Keep one unmixed, cut-out branch per species for the nearest mesh.
      renderer.setViewport(13 * side, bottom, side, side);
      sprig.position.set(0, 0, 0);
      sprig.rotation.z = 0;
      sprig.scale.setScalar(1.94);
      sprig.material.uniforms.tint.value = 1;
      sprig.material.uniformsNeedUpdate = true;
      renderer.render(scene, camera);
      scene.remove(sprig);
      if (custom) meshes[1].material.uniforms.pigment.value.dispose();
      sprig.material.dispose();
      sprig.geometry.dispose();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    const images = [renderer.domElement];
    for (const divisor of [2, 4]) {
      const smaller = document.createElement('canvas');
      smaller.width = renderer.domElement.width / divisor;
      smaller.height = renderer.domElement.height / divisor;
      smaller.getContext('2d').drawImage(images.at(-1), 0, 0, smaller.width, smaller.height);
      images.push(smaller);
    }
    images.push(plan);
    return { images: images.map(c => c.toDataURL('image/webp', 0.96)), tips };
  });
  for (const [i, name] of ['crowns', 'crowns-compact', 'crowns-small', 'town-plans'].entries()) {
    if (!result.images[i].startsWith('data:image/webp;base64,')) throw Error('WebP unavailable');
    writeFileSync(out + '/' + name + '.webp', Buffer.from(result.images[i].split(',')[1], 'base64'));
  }
  const rows = Array.from({ length: result.tips.length / 72 }, (_, i) => result.tips.slice(i * 72, i * 72 + 72).join(', '));
  writeFileSync(out + '/tips.ts', '// Generated by scripts/bake_forest.mjs. 24 crown positions per species in tree space.\nexport const FOREST_TIPS = new Float32Array([\n  ' + rows.join(',\n  ') + ',\n]);\n');
  writeFileSync('src/ui/public/licenses/ez-tree.txt', readFileSync(resolve(tree, 'LICENSE')));
} finally {
  await context.close();
}
