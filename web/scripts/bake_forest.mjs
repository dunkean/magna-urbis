/**
 * Bake six Magna Urbis tree forms from MIT EZ Tree into the Extra forest atlas.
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
    renderer.setSize(14 * side, 6 * side);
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
    const variants = [
      ['Oak Medium', 461, 1.17, 1.24],
      ['Ash Medium', 8167, 1.31, 1.34],
      ['Oak Large', 763, 1.23, 1.12],
      ['Aspen Medium', 3394, 1.46, 1.75],
      ['Pine Medium', 5619, 1.18, 1.21],
      ['Pine Large', 703, 1.12, 1.26],
    ];
    for (const [row, [name, seed, size, density]] of variants.entries()) {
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
      if (row === 3) {
        opts.branch.start[1] = .27;
        opts.branch.angle[1] = 48;
        opts.branch.children[0] = 18;
      }
      if (row >= 4) {
        opts.branch.start[1] = row === 4 ? .17 : .27;
        opts.branch.children[0] = row === 4 ? 104 : 89;
        opts.branch.angle[1] = row === 4 ? 104 : 99;
        opts.branch.radius[0] *= .83;
      }
      model.generate();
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
      for (let i = 0; i + 3 < positions.count; i += 4) {
        const mid = new T.Vector3().fromBufferAttribute(positions, i)
          .add(new T.Vector3().fromBufferAttribute(positions, i + 2))
          .multiplyScalar(.5).applyMatrix4(model.matrixWorld);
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
      await Promise.all(meshes.map(m => m.material.map.image.decode()));
      for (const mesh of meshes) {
        const texture = mesh.material.map;
        const wood = mesh === model.branchesMesh;
        texture.premultiplyAlpha = false;
        texture.needsUpdate = true;
        mesh.material = new T.ShaderMaterial({
          side: T.DoubleSide,
          uniforms: {
            pigment: { value: texture }, skyMap: { value: null }, wood: { value: wood },
            skyPass: { value: true }, axis: { value: plane }, slab: { value: interval },
          },
          vertexShader: `
          varying vec2 st;
          varying vec3 local;
          varying vec3 n;
          void main(){
            st=uv;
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
          void main(){
            vec4 texel=texture2D(pigment,wood?st*vec2(1.,4.):st);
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
          renderer.setViewport((axis * 4 + slice) * side, (5 - row) * side, side, side);
          renderer.render(scene, camera);
        }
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
      renderer.setViewport(12*side,(5-row)*side,side,side);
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
      renderer.setViewport(13*side,(5-row)*side,side,side);
      sprig.position.set(0,0,0);
      sprig.rotation.z=0;
      sprig.scale.setScalar(1.94);
      sprig.material.uniforms.tint.value=1;
      sprig.material.uniformsNeedUpdate=true;
      renderer.render(scene,camera);
      scene.remove(sprig);
      sprig.material.dispose();
      sprig.geometry.dispose();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    const images = [renderer.domElement];
    for (const divisor of [2,4]) {
      const smaller = document.createElement('canvas');
      smaller.width = renderer.domElement.width / divisor;
      smaller.height = renderer.domElement.height / divisor;
      smaller.getContext('2d').drawImage(images.at(-1), 0, 0, smaller.width, smaller.height);
      images.push(smaller);
    }
    return { images: images.map(c => c.toDataURL('image/webp', .96)), tips };
  });
  for (const [i, name] of ['crowns', 'crowns-compact', 'crowns-small'].entries()) {
    if (!result.images[i].startsWith('data:image/webp;base64,')) throw Error('WebP unavailable');
    writeFileSync(out + '/' + name + '.webp', Buffer.from(result.images[i].split(',')[1], 'base64'));
  }
  const rows = Array.from({ length: 6 }, (_, i) => result.tips.slice(i*72, i*72+72).join(', '));
  writeFileSync(out + '/tips.ts', '// Generated by scripts/bake_forest.mjs. 24 crown positions per species in tree space.\nexport const FOREST_TIPS = new Float32Array([\n  ' + rows.join(',\n  ') + ',\n]);\n');
  writeFileSync('src/ui/public/licenses/ez-tree.txt', readFileSync(resolve(tree, 'LICENSE')));
} finally {
  await context.close();
}
