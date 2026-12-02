import { readFile } from 'node:fs/promises';
import { loadInputs } from './inputs.mjs';

export async function groundFixture(name, recipePath, cameraPath) {
  const matrix = JSON.parse(await readFile(new URL('./fixtures/bench.json', import.meta.url), 'utf8'));
  const scene = Object.hasOwn(matrix.scenarios, name) && matrix.scenarios[name];
  if (!scene) throw Error(`Unknown fixture '${name}': choose ${Object.keys(matrix.scenarios).join(', ')}`);
  const { recipe, cameras } = await loadInputs(recipePath, cameraPath);
  if (scene.board) {
    const { extent, options, terrain, town } = scene.board;
    delete recipe.scene;
    recipe.extent = extent;
    Object.assign(recipe.options, options);
    Object.assign(recipe.terrain, terrain);
    for (const entry of recipe.region?.placement?.list ?? []) Object.assign(entry, town);
  }
  const cameraName = scene.camera ?? 'top-overview';
  const camera = cameras[cameraName];
  if (!camera || !['cx', 'cy', 'scale'].every(key => Number.isFinite(camera[key])) || camera.scale <= 0) throw Error(`Invalid or missing camera ${cameraName}`);
  return { recipe, cameras, camera, styles: scene.styles, tiles: scene.tiles ?? matrix.tiles, side: matrix.side };
}

export async function selectFixtureStyle(page, selection, variant) {
  const choose = (selector, value) =>
    page.evaluate(
      ([selector, value]) => {
        const control = document.querySelector(selector);
        const option = control && [...control.options].find(option => option.value === value);
        if (!option || option.disabled) throw Error(`Unavailable option ${value} in ${selector}`);
        if (control.value === value) return;
        control.value = value;
        control.dispatchEvent(new Event('change', { bubbles: true }));
      },
      [selector, value],
    );
  const [preset, override] = selection.split('/');
  if (preset === 'illustration') {
    // The shipping Illustration preset is hidden. Its watercolour ground is available in an expert recipe.
    await choose('#map-style', 'parchment');
    await page.evaluate(async variant => {
      await window.__v2Test.settled({ timeout: 180_000 });
      document.querySelector('#expert-open').click();
      const field = document.querySelector('#expert-json');
      const settings = JSON.parse(field.value);
      const composition = settings.appearance.composition;
      composition.preset = 'custom';
      composition.ground.variant = variant;
      composition.vegetation.look = 'painted';
      composition.effects.relief = true;
      field.value = JSON.stringify(settings);
      document.querySelector('#expert-apply').click();
      if (document.querySelector('#expert-dialog').open) throw Error(`Illustration recipe rejected: ${document.querySelector('#expert-error').textContent}`);
    }, variant);
    return;
  }
  await choose('#map-style', preset);
  if (override) await choose('[data-setting-path="appearance.composition.ground.variant"]', override);
}
