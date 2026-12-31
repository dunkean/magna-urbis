import { editOnMap } from '../interiors/editOnMap';
/**
 * The house inspector: a building's metadata edits (kept as project mods) or, for an engine-built house, its generation
 * form, parcel content and regeneration. Opened from a map click, the 3D view and the runs that kept a selected house.
 */
import type { PageActions, PageState } from './contract';
import { ultraTown } from '../../render/ultraPilot';
import { getLanguage, setHTML, insertHTML, translate, nameHTML, registerMessages } from '../i18n';
import { getDistanceUnit, unitFactor } from '../units';
import { featureDisplayName } from '../mapPresentation';
import { organizeInspector } from '../advancedPanel';
import { houseAnchor } from '../townEvents';
import { historyAt, withEvent } from '../townTimeline';
import { nativeBuildingNameId } from '../nativeNames';
import { nativeCityRecords } from '../nativeProducts';
import type { UrbanBuilding } from '../../gen/types';
import { validateSettings } from '../project';
import { houseControlDefaults, urbanField } from '../urbanControlSchema';
import { mountParameterForm } from '../parameterForm';
import { compatibleBuildingTypes, floorsForHeight, polygonArea } from '../urbanEditOptions';
import { editableMassingBodies, massingRoofs, siteQuarter, siteBlock } from '../../../../rust/bridge/urbanHouseEdits';
import type { PlacementRequest, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { buildingAt, townUrban, buildingSignature, validateBuildingPatch, isBuildingEdit, sameSourceBuilding, type BuildingEdit } from '../edits';
import { cancelHouseRoll, dropHousePreview, followHouse, housePreview, stageHouseRoll, HOUSE_PREVIEW_EVENT, withHouseEdit, type HousePreview } from './housePreview';
import { commitHouseEdit, confirmParcelScope, houseEditTarget, mountHouseEditTools, parcelEditScope } from './houseEditTools';
import { mountHouseGroupTools } from './houseGroupTools';
import { mountUrbanControls, writeUrbanControl, type UrbanControlScope } from '../urbanControls';
import { resetSubdivisionChildren } from '../subdivisionEdits';
import { $, esc, options } from './dom';
import { registerTexts } from '../editTexts';
import { shapeToolsOf } from './shapeTools';
import { besideWater } from '../areaUse';
import { buildingRings, buildingVolumeId } from './worldPicking';
import { pickBuilding, PICKED_EVENT } from './buildingWindow';
import { mountCultureScopeActions } from '../cultureScopeActions';
import { mountPaletteSection, paletteTarget } from './paletteSection';
import type { CultureEditScope } from '../cultureScopeEdit';

registerMessages({ 'Sets the storeys that reach this height. Regenerate building applies it.': { en: 'Sets the storeys that reach this height. Regenerate building applies it.', fr: 'Règle le nombre d’étages qui atteint cette hauteur. Régénérer le bâtiment l’applique.' } });

registerTexts(['Building properties', 'Architectural metadata is exported; its appearance depends on the renderer.']);

export function createHouseInspector(state: PageState, actions: PageActions) {
  // The selection tool picks another building on the map: the open house editor follows it.
  window.addEventListener(PICKED_EVENT, () => {
    const hit = state.pickedBuilding,
      shown = state.selectedBuilding;
    if (hit && shown && (hit.settlement !== shown.settlement || hit.index !== shown.index)) showBuilding(hit);
  });
  function syncRoll(): void {
    const preview = housePreview(state, state.selectedBuilding);
    const cancel = document.querySelector<HTMLButtonElement>('#house-roll-cancel');
    const apply = document.querySelector<HTMLButtonElement>('#house-native-apply');
    if (!cancel || !apply) return;
    cancel.hidden = !preview?.roll;
    apply.disabled = !!preview?.roll && (preview.waiting || !preview.scene || !!preview.refusal);
    const label = apply.querySelector('span')!;
    const text = preview?.roll ? 'Apply' : 'Regenerate building';
    if (label.dataset.i18n !== text) {
      label.dataset.i18n = text;
      label.textContent = translate(text);
    }
  }
  window.addEventListener(HOUSE_PREVIEW_EVENT, syncRoll);
  window.addEventListener('v2-recipe-change', () => followHouse(state));
  function showBuilding(hit: NonNullable<ReturnType<typeof buildingAt>>): void {
    actions.openInspector(hit.settlement, 'house');
    state.selectedBuilding = hit;
    pickBuilding(state, hit);
    followHouse(state);
    const b = hit.building;
    state.selectionOutline.set(buildingRings(state.world, hit), undefined, buildingVolumeId(b));
    shapeToolsOf(state)?.select({ kind: 'building', hit });
    setHTML(
      $('#building-inspector'),
      `<div class="edit-building"><h3>House ${hit.index + 1}</h3><p class="hint">${esc(b.kind)} · ${esc(b.arch || 'generated typology')}</p><div class="control-grid"><div><label class="label">Storeys</label><input id="house-storeys" type="number" min="1" max="100" value="${b.storeys ?? 1}"></div><div><label class="label"><span data-i18n="Height">${translate('Height')}</span> (<span data-house-height-unit>${getDistanceUnit()}</span>)</label><input id="house-height" data-distance-unit="${getDistanceUnit()}" type="number" min="${0.5 / unitFactor(getDistanceUnit())}" max="${1000 / unitFactor(getDistanceUnit())}" step="any" value="${(b.height ?? 3) / unitFactor(getDistanceUnit())}"></div></div><label class="label">Roof</label><select id="house-roof">${options(['gable', 'hip', 'flat', 'dome', 'pyramidal', 'pagoda', 'thatch-round', 'none', 'tiled-hip', 'conical', 'barrel', 'terraced'])}</select><label class="label">Material</label><input id="house-material" type="text" maxlength="100" value="${esc(b.material ?? '')}"><details class="section"><summary>Building properties</summary><textarea id="house-json" spellcheck="false">${esc(JSON.stringify({ kind: b.kind, arch: b.arch, material: b.material }, null, 2))}</textarea><p class="hint">Architectural metadata is exported; its appearance depends on the renderer.</p></details><button id="house-apply">Save house</button><button id="house-undo" class="quiet small">Undo the last edit</button></div>`,
    );
    $<HTMLSelectElement>('#house-roof').value = b.roof ?? 'gable';
    // A storey more is a storey higher; the height can still be set apart, after.
    let storeys = b.storeys ?? 1;
    $('#house-storeys').onchange = () => {
      const next = Number($<HTMLInputElement>('#house-storeys').value),
        height = $<HTMLInputElement>('#house-height');
      if (next >= 1 && Number(height.value) > 0) height.value = String(Math.round(((Number(height.value) * next) / storeys) * 100) / 100);
      if (next >= 1) storeys = next;
    };
    $('#house-apply').onclick = () => {
      try {
        if (!state.selectedBuilding || !state.pristine) return;
        // Edits name the generated source building: displayed indices shift once houses are deleted or copied.
        const target = houseEditTarget(state, hit);
        if (!target) throw new Error('Source building not found.');
        const source = target.source;
        const json = JSON.parse($<HTMLTextAreaElement>('#house-json').value);
        const patch = validateBuildingPatch({
          ...json,
          storeys: Number($<HTMLInputElement>('#house-storeys').value),
          height: Number($<HTMLInputElement>('#house-height').value) * unitFactor(getDistanceUnit()),
          roof: $<HTMLSelectElement>('#house-roof').value,
          material: $<HTMLInputElement>('#house-material').value,
        });
        const edit: BuildingEdit = { type: 'building', ...target.edit, patch };
        // Only this house's metadata edit is replaced: its move, deletion, protection and copies stay.
        if (state.busy) throw new Error('Wait for the current operation to finish.');
        const next = target.copyId
          ? state.mods.map(m => (isBuildingEdit(m) && m.copyId === target.copyId && sameSourceBuilding(m, edit) ? { ...m, patch } : m))
          : [...state.mods.filter(m => !(isBuildingEdit(m) && (m.op ?? 'patch') === 'patch' && sameSourceBuilding(m, edit))), edit];
        // One transaction: drawn first, recorded as one undo step, the previous state back if the drawing fails.
        void commitHouseEdit(state, actions, next).then(
          world => world && actions.toast('House edited and retained in the project.'),
          error => actions.toast(String(error), true),
        );
      } catch (e) {
        actions.toast(String(e), true);
      }
    };
    // The common edit history: popping the last mod would undo another house's edit or a hidden protection.
    $('#house-undo').onclick = () => void actions.undoEdit();
    const requestId = (b as UrbanBuilding & { nativeRequestId?: string }).nativeRequestId;
    if (requestId) {
      // Native houses have one authoritative generation form; the metadata-only
      // editor cannot change a retained native roof or its structural geometry.
      $('#building-inspector').replaceChildren();
      const nameId = nativeBuildingNameId(state.world!, hit.settlement, (b as UrbanBuilding & { nativeId?: string }).nativeId ?? requestId);
      const named = featureDisplayName(state.world!, nameId, state.settings);
      setHTML($('#building-inspector'), `<h3>${nameHTML(named, translate('House') + ' ' + (hit.index + 1))}</h3>`);
      if (named) {
        state.selectionOutline.set(buildingRings(state.world, hit), named, buildingVolumeId(b));
        insertHTML($('#building-inspector'), 'beforeend', '<label class="label"><input type="checkbox" id="house-name-pin"> <span data-i18n="Always show this name">' + translate('Always show this name') + '</span></label>');
        const pin = $<HTMLInputElement>('#house-name-pin');
        pin.checked = state.settings.naming?.labels?.[nameId]?.hidden === false;
        pin.onchange = () => {
          state.settings.naming ??= {};
          state.settings.naming.labels ??= {};
          state.settings.naming.labels[nameId] = { ...state.settings.naming.labels[nameId], hidden: !pin.checked };
          void actions.redrawNames().then(() => {
            if (state.world) {
              const buildings = townUrban(state.world, hit.settlement)?.buildings ?? [],
                index = buildings.findIndex(building => (building as UrbanBuilding & { nativeRequestId?: string }).nativeRequestId === requestId);
              if (index >= 0) actions.showBuilding({ settlement: hit.settlement, index, building: buildings[index] });
            }
          });
        };
      }
      const discardWorkshop = (settings: typeof state.settings) => {
        const id = (b as UrbanBuilding & { nativeId?: string }).nativeId;
        if (!id || !settings.workshopBuildings?.[hit.settlement + '/' + id]) return;
        const { [hit.settlement + '/' + id]: _replaced, ...remaining } = settings.workshopBuildings;
        settings.workshopBuildings = remaining;
      };
      const scopedId = `${hit.settlement}/${requestId}`;
      insertHTML(
        $('#building-inspector'),
        'beforeend',
        `<div class="edit-building"><div class="v2-edit-actions"><button id="house-native-apply" class="small selection-rebuild">↻ <span data-i18n="Regenerate building">${translate('Regenerate building')}</span></button><button id="house-roll-cancel" class="quiet small" hidden data-i18n="Cancel">${translate('Cancel')}</button><button id="house-native-reset" class="quiet small selection-reset" data-i18n="Use parent settings">${translate('Use parent settings')}</button><button id="house-reroll" class="settlement-reroll subdivision-reroll" aria-label="${translate('Reroll house')}"><i class="art art-dice" aria-hidden="true"></i></button></div><div id="house-native-controls" data-request-id="${esc(requestId)}"></div></div>`,
      );
      const apply = (value: unknown, variation?: HousePreview['roll']) => {
        if (state.busy) {
          actions.toast('Wait for the current generation to finish.', true);
          return;
        }
        const previous = state.settings;
        const next = withHouseEdit(previous, scopedId, value);
        if (variation) {
          discardWorkshop(next);
          const id = (b as UrbanBuilding & { nativeId?: string }).nativeId;
          if (variation.workshop && id) next.workshopBuildings = { ...next.workshopBuildings, [hit.settlement + '/' + id]: variation.workshop };
        }
        validateSettings(next);
        if (variation) dropHousePreview();
        state.settings = next;
        actions.touchRecipe();
        // Never keep the old building silently: say so when the regenerated house is identical.
        const identity = (building: UrbanBuilding | undefined, source = state.world) => {
          if (!building) return undefined;
          const id = (building as UrbanBuilding & { nativeId?: string }).nativeId,
            native = nativeCityRecords(source ?? undefined)?.[hit.settlement]?.scene?.buildings.find(item => item.id === id) as { volumes?: { roof_system?: string }[]; programme?: { massing?: { roof?: string; floors?: number }[] } } | undefined;
          return JSON.stringify([
            ultraTown ? (native as PlacedBuilding | undefined)?.footprint : undefined,
            buildingSignature(building),
            building.roof,
            building.storeys,
            building.height,
            building.kind,
            building.arch,
            native?.volumes?.map(volume => volume.roof_system),
            native?.programme?.massing?.map(piece => [piece.roof, piece.floors]),
          ]);
        };
        const before = identity(b);
        const id = (b as UrbanBuilding & { nativeId?: string }).nativeId;
        const local = variation && ultraTown && id ? { reroll: id, base: variation.base, prepared: variation.prepared } : true;
        void actions.generate('town', hit.settlement, 'buildings', undefined, undefined, undefined, false, local).then(done => {
          // A refused draw must not discard the saved workshop document.
          if (!done && variation && state.settings === next) {
            state.settings = previous;
            actions.touchRecipe();
          }
          if (!done || !state.world) return;
          const after = townUrban(state.world, hit.settlement)?.buildings.find(building => (building as UrbanBuilding & { nativeRequestId?: string }).nativeRequestId === requestId);
          if (after && variation && ultraTown) {
            const id = (after as UrbanBuilding & { nativeId?: string }).nativeId;
            const placed = nativeCityRecords(state.world)?.[hit.settlement]?.scene?.buildings.find(item => item.id === id);
            const seed = (placed as { programme?: { atelierSeed?: number } } | undefined)?.programme?.atelierSeed;
            if (seed === undefined) {
              actions.toast(getLanguage() === 'fr' ? 'Aucune variante de l’atelier ne tient sur cette parcelle. Modèle de ville conservé.' : 'No workshop variant fits this plot. Using the city model.');
              return;
            }
          }
          if (after && identity(after) === before) actions.toast('The building is already like this: nothing changed.');
        });
      };
      const city = nativeCityRecords(state.world ?? undefined)?.[hit.settlement],
        site = city?.sites?.find(s => s.id === requestId);
      let nativeRequest: PlacementRequest | undefined;
      const houseControls = $('#house-native-controls'),
        surface = { surface: [{ outer: b.poly, holes: b.courtyards ?? [] }] };
      const parcelId = (b as UrbanBuilding & { nativeParcelId?: string }).nativeParcelId;
      if (parcelId) {
        const typeControl = document.createElement('div');
        houseControls.before(typeControl);
        const history = state.settings.urban?.local?.[hit.settlement]?.growth;
        const dated = document.createElement('input');
        if (history && city?.growthSource) {
          dated.type = 'checkbox';
          dated.checked = true;
          dated.id = 'town-history-use';
          const label = document.createElement('label');
          label.append(dated, ' ' + translate('From this stage onward') + ' (' + historyAt(history).population + ')');
          typeControl.before(label);
        }
        const allocation = (city?.programmePartitions ?? city?.partitions)?.[0]?.programme?.allocations.find(a => a.parcelId === parcelId);
        const field = { ...urbanField('role', '', 'parcel'), label: 'Parcel content', emptyLabel: 'From culture', help: 'Changes the use of this parcel and regenerates its buildings.' };
        const form = mountParameterForm(typeControl, [field], {
          getValue: () => state.settings.urban?.local?.[hit.settlement]?.parcels?.overrides?.parcels?.[parcelId]?.role ?? allocation?.role,
          choices: () =>
            compatibleBuildingTypes({
              current: allocation?.role,
              fallbackCulture: state.settings.options.culture,
              culture: state.settings.urban?.buildings?.[scopedId]?.culture ?? state.settings.urban?.local?.[hit.settlement]?.parcels?.overrides?.parcels?.[parcelId]?.culture ?? nativeRequest?.culture.culture ?? site?.culture.culture ?? state.settings.options.culture,
              area: polygonArea(
                city?.partitions?.[0]?.parcels.find(parcel => parcel.id === parcelId)?.envelope ??
                  city?.partitions?.[0]?.parcels.find(parcel => parcel.id === parcelId)?.shape ?? { outer: townUrban(state.world!, hit.settlement)?.parcels.find(parcel => parcel.nativeId === parcelId)?.poly ?? b.poly },
              ),
              navigableAccess: city?.layouts[0]?.config?.programme.navigableAccess || besideWater(state.world, [b.poly]),
            }),
          setValue: (_path, value) => {
            // The parcel content belongs to the lot, not to this house: retained edits of its houses would be lost.
            if (!confirmParcelScope(state, hit.settlement, parcelId)) {
              form.sync();
              return;
            }
            if (history && dated.checked) {
              const { leg, population } = historyAt(history);
              const recipe =
                value && value !== 'auto'
                  ? withEvent(history, { leg, population, kind: 'use', role: String(value), parcelId, ...houseAnchor(b.poly) })
                  : { ...history, events: history.events?.filter(e => e.kind !== 'use' || e.leg !== leg || e.population !== population || e.parcelId !== parcelId) };
              void actions.selectHistoryStage(hit.settlement, population, recipe).then(ok => {
                if (!ok) form.sync();
              });
              return;
            }
            state.settings.urban ??= { backend: state.settings.runtime?.backend ?? 'rust' };
            const local = (state.settings.urban.local ??= {});
            const controls = (local[hit.settlement] ??= {});
            controls.parcels ??= {};
            controls.parcels.overrides ??= {};
            const entries = (controls.parcels.overrides.parcels ??= {});
            const edit = (entries[parcelId] ??= {});
            if (value && value !== 'auto') edit.role = String(value);
            else delete edit.role;
            delete edit.function;
            delete edit.households;
            delete edit.houseConfig;
            if (state.settings.urban.buildings) {
              const own = state.settings.urban.buildings[scopedId];
              const requests = (city?.sites ?? []).filter(site => site.parcel_id === parcelId).map(site => site.id);
              resetSubdivisionChildren(state.settings, hit.settlement, 'parcel', { parcels: [parcelId], requests });
              if (own?.culture) edit.culture = own.culture;
              state.settings.urban.buildings[scopedId] = { ...(own?.culture ? { culture: own.culture } : {}), ...(own?.seed ? { seed: own.seed } : {}) };
            }
            actions.touchRecipe();
            form.sync();
          },
        });
        state.inspectorForms.push(form);
        const lotScope = parcelEditScope(state, hit.settlement, parcelId);
        if (lotScope.count > 1) {
          const note = document.createElement('p');
          note.className = 'hint';
          note.textContent = translate('Changing the parcel content regenerates the {n} building(s) of this lot.').replace('{n}', String(lotScope.count));
          typeControl.append(note);
        }
      }
      const mountHouseControls = () => {
        const actual = city?.scene?.buildings.find(building => building.id === (b as UrbanBuilding & { nativeId?: string }).nativeId) as (PlacedBuilding & Pick<PlacementRequest, 'programme'>) | undefined;
        const body = editableMassingBodies(actual?.programme ?? site?.programme ?? nativeRequest?.programme)[0];
        const rawRoof = actual?.volumes[0]?.roof_system ?? body?.roof ?? actual?.cartographic?.roof_system;
        // City volumes name their roof by massing shape ('hip'); the editor offers native roof systems ('RF-HIP').
        const roof = rawRoof && (Object.entries(massingRoofs).find(([, shape]) => shape === rawRoof)?.[0] ?? rawRoof);
        const scope: UrbanControlScope = {
          kind: 'building',
          key: hit.settlement,
          id: requestId,
          parcel: (b as UrbanBuilding & { nativeParcelId?: string }).nativeParcelId,
          quarter: city ? siteQuarter(city.layouts, surface) : undefined,
          block: city ? siteBlock(city.layouts, surface) : undefined,
          defaults: {
            ...nativeRequest?.config,
            culture: nativeRequest?.culture.culture ?? site?.culture.culture,
            pack: nativeRequest?.config?.pack ?? nativeRequest?.culture.pack ?? site?.culture.pack,
            overrides: { ...houseControlDefaults().overrides, ...nativeRequest?.config?.overrides, infill: body?.wall ?? null, cladding: body?.cover ?? null, ...(roof ? { roof } : {}), floors: b.storeys ?? 1 },
          },
        };
        // Native bodies are built by storeys: a height edit becomes the storeys that reach it (a retained-footprint massing edit).
        const unit = getDistanceUnit(),
          factor = unitFactor(unit),
          storey = b.height && b.storeys ? b.height / b.storeys : 3,
          floors = state.settings.urban?.buildings?.[scopedId]?.overrides?.floors;
        const heightRow = document.createElement('label');
        heightRow.className = 'label';
        setHTML(heightRow, `<span data-i18n="Height">${translate('Height')}</span> (<span data-house-height-unit>${unit}</span>)`);
        const height = document.createElement('input');
        height.id = 'house-height';
        height.type = 'number';
        height.min = String(0.5 / factor);
        height.step = 'any';
        height.value = String((floors ? floors * storey : (b.height ?? 3)) / factor);
        height.title = translate('Sets the storeys that reach this height. Regenerate building applies it.');
        height.onchange = () => {
          if (!(Number(height.value) > 0)) return;
          writeUrbanControl(state.settings, scope, 'overrides.floors', floorsForHeight(Number(height.value) * factor, b));
          actions.touchRecipe();
          state.inspectorForms.forEach(form => form.sync());
        };
        heightRow.append(height);
        houseControls.before(heightRow);
        state.inspectorForms.push(
          mountUrbanControls(
            houseControls,
            () => state.settings,
            () => {
              actions.touchRecipe();
              state.inspectorForms.forEach(form => form.sync());
            },
            scope,
            { hideReset: true },
          ),
        );
        const lot = (b as UrbanBuilding & { nativeParcelId?: string }).nativeParcelId;
        state.inspectorForms.push(
          mountCultureScopeActions(houseControls, state, actions, scope as CultureEditScope, {
            children: target => (target.kind === 'building' || !lot ? undefined : { parcels: [lot], requests: [requestId] }),
            culture: () => (scope.kind === 'building' ? scope.defaults?.culture : undefined),
          }),
        );
        organizeInspector($('#building-inspector'));
      };
      if (!state.localEdition || nativeRequest || !site || !city?.siteQuery) mountHouseControls();
      else
        void import('../../../../rust/bridge/urbanBuildingSite')
          .then(m => m.readUrbanBuildingSite(city.siteQuery!, { profile: 'local', server: state.backendBindings.localServer() }, site.offset, site.id, city.sites!.length))
          .then(
            request => {
              nativeRequest = request;
            },
            () => undefined,
          )
          .then(() => {
            if (houseControls.isConnected) mountHouseControls();
          });
      syncRoll();
      $('#house-roll-cancel').onclick = () => cancelHouseRoll(state);
      $('#house-reroll').title = translate('Reroll house');
      $('#house-reroll').onclick = () => {
        try {
          const current = state.settings.urban?.buildings?.[scopedId] ?? {};
          const base = String(current.seed ?? nativeRequest?.config?.seed ?? state.settings.options.seed);
          stageHouseRoll(state, hit, base);
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
      $('#house-native-apply').onclick = () => {
        try {
          const preview = housePreview(state, hit);
          const edit = state.settings.urban?.buildings?.[scopedId] ?? {};
          if (!preview?.roll) apply(edit);
          else if (!preview.waiting && preview.scene && !preview.refusal) apply({ ...edit, seed: preview.roll.seed }, preview.roll);
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
      $('#house-native-reset').title = translate('Remove local overrides and regenerate using the parent settings.');
      $('#house-native-reset').onclick = () => {
        try {
          if (state.busy) return;
          const buildings = { ...state.settings.urban?.buildings };
          delete buildings[scopedId];
          discardWorkshop(state.settings);
          if (parcelId) {
            const edit = state.settings.urban?.local?.[hit.settlement]?.parcels?.overrides?.parcels?.[parcelId];
            if (edit) {
              delete edit.role;
              delete edit.function;
            }
          }
          state.settings.urban = { ...state.settings.urban, backend: state.settings.urban?.backend ?? state.settings.runtime?.backend ?? 'rust', buildings };
          actions.touchRecipe();
          void actions.generate('town', hit.settlement, 'buildings', undefined, undefined, undefined, false, true);
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
    }
    state.inspectorForms.push(mountPaletteSection($('#building-inspector'), state, actions, paletteTarget(state, hit.settlement, 'building', hit.index)));
    mountHouseEditTools($('#building-inspector'), state, actions, hit);
    mountHouseGroupTools($('#building-inspector'), state, actions, hit);
    organizeInspector($('#building-inspector'));
    insertHTML($('#building-inspector'), 'afterbegin', '<button id="back-to-city" class="quiet small">← ' + 'Back to city' + '</button>');
    $('#back-to-city').onclick = () => actions.showInspector(hit.settlement);
    const workshop = document.createElement('button');
    workshop.id = 'house-workshop';
    workshop.type = 'button';
    workshop.className = 'small';
    workshop.textContent = getLanguage() === 'fr' ? 'Modifier dans l’atelier' : 'Edit in workshop';
    workshop.onclick = () => editOnMap(state, actions, { kind: 'building', hit, index: hit.index, town: hit.settlement, point: b.poly[0], rings: buildingRings(state.world, hit) }, $('#building-inspector h3')?.textContent?.trim() || b.kind);
    $('#back-to-city').after(workshop);
    $('#building-inspector').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  return { showBuilding };
}
