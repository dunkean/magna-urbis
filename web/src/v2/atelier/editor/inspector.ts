/** Side panel for the chosen floor, volume, roof or tool. */
import { OUTER_WALL, PARTITION } from '../../interiors/contract';
import { insideRing } from '../../interiors/walls';
import { detached, singleAnnex } from '../annex';
import { coverChoices, fittings, roofs, t, uses, wallChoices } from '../catalogue';
import { button, commands, el, field, number, row, select } from '../controls';
import { uid } from '../document';
import { acceptsRoomDraw } from '../drawEdits';
import { duplicateBody } from '../duplicateBody';
import { LEVEL_LIMIT, area, transform } from '../geometry';
import { footprint } from '../planFootprint';
import { limitNewWindows } from '../planOpenings';
import { quickWings, type Layout } from '../quickWings';
import { mergeRoofs, splitRoofs } from '../roofLayer';
import { exposedIds, setProfile } from '../roofTarget';
import { functionsOf, roomUse } from '../roomEdit';
import { furnishRooms, inRoom } from '../roomFurnish';
import { profileButtons } from '../toolstrip';
import type { AnnexUse, Level, Roof } from '../types';
import { board } from './boardView';
import { generator, drawPanel } from './drawBar';
import { ascend, changeRoof, changeShape, deleteLevel, excavate, go, remove, resetVolumeTools } from './edits';
import { heading, panel, safely, warning } from './page';
import { undecorate, update } from './planning';
import { rebuild, refresh } from './refresh';
import { joinInspector, roomFinder, showRoom } from './roomInspector';
import { below, chosen, current, doc, floor, ground, title } from './session';
import { state } from './state';
import { grid } from './toolbar';

let materialScope: 'level' | 'all' = 'level';
function showMaterials(l: Level) {
  const material = (key: 'wallMaterial' | 'innerMaterial' | 'coverMaterial', label: string) => {
    const choices = key === 'coverMaterial' ? coverChoices : wallChoices;
    const mixed = (materialScope === 'all' ? doc().levels : [l]).some(target => target[key] !== l[key] || (key === 'coverMaterial' && target.parts.some(p => p.coverMaterial !== undefined && p.coverMaterial !== l[key])));
    return select<string>(
      label,
      mixed ? { mixed: t('Textures différentes', 'Mixed finishes'), ...choices } : choices,
      mixed ? 'mixed' : (l[key] ?? 'auto'),
      v =>
        v !== 'mixed' &&
        update((d, l) => {
          for (const target of materialScope === 'all' ? d.levels : [l]) {
            target[key] = v === 'auto' ? undefined : v;
            if (key === 'coverMaterial') for (const part of target.parts) delete part.coverMaterial;
          }
        }),
    );
  };
  const storey = l.fixed ?? l.layout;
  if (storey?.wall === 0) return;
  panel.append(heading(t('Parois et textures', 'Walls and finishes')));
  panel.append(
    row(
      number(t('Murs (cm)', 'Walls (cm)'), Math.round((l.wallThickness ?? storey?.wall ?? OUTER_WALL) * 100), 8, 150, 1, v => update((_, l) => (l.wallThickness = v / 100))),
      number(t('Cloisons (cm)', 'Partitions (cm)'), Math.round((l.partitionThickness ?? PARTITION) * 100), 4, 80, 1, v => update((_, l) => (l.partitionThickness = v / 100))),
    ),
    select<typeof materialScope>(t('Appliquer les textures', 'Apply finishes'), { level: t('Ce niveau', 'This floor'), all: t('Tous les niveaux', 'All floors') }, materialScope, v => {
      materialScope = v;
      rebuild();
    }),
    material('wallMaterial', t('Façade', 'Exterior')),
    material('innerMaterial', t('Parois intérieures', 'Interior walls')),
    material('coverMaterial', t('Couverture', 'Roof finish')),
  );
}
let copyGap = 0,
  copyMirror = false;
function duplicateControls(id: string) {
  const box = el('details', 'body-copy');
  const mirror = el('input');
  mirror.type = 'checkbox';
  mirror.checked = copyMirror;
  mirror.onchange = () => (copyMirror = mirror.checked);
  const actions = row();
  for (const [side, label] of [
    ['left', '←'],
    ['up', '↑'],
    ['down', '↓'],
    ['right', '→'],
  ] as const)
    actions.append(
      button(
        label,
        () => {
          if (
            update((d, _, s) => {
              s.selected = duplicateBody(d, s.level, id, side, copyGap, copyMirror);
            })
          )
            board.fit();
        },
        false,
        t('Copier vers ', 'Copy towards ') + label,
      ),
    );
  box.append(
    el('summary', '', t('Dupliquer cette aile', 'Copy this wing')),
    row(
      number(t('Écart (m)', 'Gap (m)'), copyGap, 0, 500, 0.5, v => (copyGap = v)),
      field(t('En miroir', 'Mirror copy'), mirror),
    ),
    actions,
  );
  return box;
}

export function floorActions() {
  const full = doc().levels.length >= LEVEL_LIMIT;
  const cave = button(t('+ Cave', '+ Cellar'), () => excavate(), false, t('Sous toute l’emprise du niveau le plus bas', 'Under the full lowest floor'));
  cave.disabled = state.busy || full || !doc().levels[0].parts.length;
  const actions = [cave];
  if (!below()) {
    const upper = button(t('+ Étage', '+ Floor'), () => ascend('all'), false, t('Reprendre le contour et générer un nouveau plan', 'Reuse the outline and generate a new layout'));
    upper.disabled = full || state.busy || !floor().parts.length;
    const empty = button(t('+ Vide', '+ Empty'), () => ascend('empty'));
    empty.disabled = full;
    actions.push(upper, empty);
  }
  return actions;
}

function emptySite() {
  let width = 42,
    depth = 36,
    floors = 3;
  const group = el('div', 'quick-site');
  group.append(heading(t('Tracer des ailes', 'Lay out wings')), el('small', '', t('Dessinez sur le plan ou posez une première structure. Chaque aile reste indépendante.', 'Draw on the plan or start with a structure. Each wing stays editable.')));
  group.append(
    row(
      number(t('Largeur (m)', 'Width (m)'), width, 18, 120, 1, v => (width = v)),
      number(t('Profondeur (m)', 'Depth (m)'), depth, 18, 120, 1, v => (depth = v)),
    ),
    number(t('Niveaux hors sol', 'Above ground floors'), floors, 1, LEVEL_LIMIT, 1, v => (floors = v)),
  );
  const options = el('div', 'outlines');
  const patterns: [Layout, string, string][] = [
    ['court', t('Cour fermée', 'Courtyard'), 'M1 1h40v30H1Z M10 10v12h22V10Z'],
    ['open', t('En U', 'U plan'), 'M1 1h40v30h-9V10H10v21H1Z'],
    ['cross', t('En H', 'H plan'), 'M1 1h9v10h22V1h9v30h-9V21H10v10H1Z'],
    ['keep', t('Quatre tours', 'Four towers'), 'M1 1h11v3h18V1h11v10h-3v10h3v10H30v-3H12v3H1V21h3V11H1Z M12 11v10h18V11Z'],
  ];
  for (const [pattern, label, path] of patterns) {
    const b = button(label, () => {
      if (
        update((d, _, s) => {
          quickWings(d, pattern, width, depth, floors);
          s.selected = d.levels[0].parts[0].id;
        })
      ) {
        resetVolumeTools();
        board.fit();
        state.scene?.reset();
        generator.sync();
      }
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 42 32');
    svg.setAttribute('aria-hidden', 'true');
    const outline = document.createElementNS(svg.namespaceURI, 'path');
    outline.setAttribute('d', path);
    outline.setAttribute('fill-rule', 'evenodd');
    svg.append(outline);
    b.prepend(svg);
    options.append(b);
  }
  group.append(options);
  panel.append(group);
}

export function renderPanel() {
  const scroll = panel.scrollTop,
    l = floor(),
    p = chosen();
  panel.replaceChildren();
  const levelName = title(current().level);
  const scope = el('div', 'scope');
  scope.append(el('strong', '', levelName), el('span', '', l.parts.reduce((sum, p) => sum + area(p), 0).toFixed(1) + ' m²'));
  panel.append(scope);
  const storey = state.plan?.storeys[current().level];
  if (storey && storey.wall !== 0 && !state.busy && !state.proposing) {
    const count = (n: number, single: string, plural: string) => n + ' ' + (n === 1 ? single : plural);
    const summary = [count(storey.rooms.length, t('pièce', 'room'), t('pièces', 'rooms')), count(storey.doors.length, t('porte', 'door'), t('portes', 'doors')), count(storey.windows.length, t('fenêtre', 'window'), t('fenêtres', 'windows'))];
    panel.append(el('small', 'floor-count', summary.join(' · ')));
  }
  const siteBody = p?.siteBody === undefined ? undefined : doc().isolated?.bodies[p.siteBody];
  if (siteBody) panel.append(el('small', '', (uses[siteBody.role] ?? siteBody.role) + ' · ' + siteBody.form));
  const lock = button(
    l.fixed ? t('Déverrouiller', 'Unlock') : t('Verrouiller', 'Lock'),
    () => {
      if (l.fixed) {
        update((_, l) => {
          l.layout = l.fixed;
          delete l.fixed;
        });
      } else if (state.plan) update((_, l) => (l.fixed = undecorate(l, state.plan!.storeys[current().level])));
    },
    !!l.fixed,
    l.fixed ? t('Autoriser un prochain tirage à remplacer les pièces et ouvertures modifiées.', 'Allow a future draw to replace edited rooms and openings.') : t('Protéger ce plan des prochains tirages.', 'Protect this layout from future draws.'),
  );
  lock.disabled = !l.fixed && (state.busy || !l.parts.length || !state.plan);
  const roll = button(t('Refaire cet étage', 'Redraw this floor'), () => drawPanel.redraw(current().level), false, t('Redistribuer les pièces de ce niveau et conserver les escaliers et les autres étages.', 'Redraw rooms on this floor while keeping stairs and the other floors.'));
  roll.disabled = state.busy || state.proposing || drawPanel.loading || !acceptsRoomDraw(doc(), current().level);
  if (state.roofMode) {
    const available = exposedIds(doc(), current().level);
    const all = button(t('Tout sélectionner', 'Select all'), () => {
      state.roofSelection = available;
      current().selected = available[0];
      refresh();
    });
    const merge = button(t('Fusionner les toits', 'Merge roofs'), () => update((_, l) => mergeRoofs(l, state.roofSelection, uid())));
    merge.disabled = state.roofSelection.length < 2 || (!!p?.roofGroup && state.roofSelection.every(id => l.parts.find(k => k.id === id)?.roofGroup === p.roofGroup));
    const split = button(t('Séparer', 'Separate'), () => update((_, l) => splitRoofs(l, state.roofSelection)));
    split.disabled = !l.parts.some(p => p.roofGroup && state.roofSelection.includes(p.id));
    if (!available.length) {
      panel.append(heading(t('Aucun toit exposé', 'No exposed roof')), el('small', '', t('Choisis un niveau avec une surface à couvrir.', 'Choose a floor with an exposed surface.')));
      for (const [i] of doc().levels.entries()) if (exposedIds(doc(), i).length) panel.append(button(t('Toits · ', 'Roofs · ') + title(i), () => go(i)));
    } else {
      panel.append(heading(state.roofSelection.length > 1 ? state.roofSelection.length + t(' surfaces choisies', ' selected surfaces') : p ? t('Surface choisie', 'Selected surface') : t('Sélectionne un toit', 'Select a roof')));
      panel.append(row(all, split), merge);
      panel.append(el('small', '', t('Maj + clic pour ajouter ou retirer une surface.', 'Shift-click to add or remove a surface.')));
      if (p) {
        const ref = p;
        const mixed = l.parts.some(a => state.roofSelection.includes(a.id) && a.roof !== ref.roof);
        const profiles = el('div', 'roof-profiles');
        profiles.setAttribute('role', 'group');
        profiles.setAttribute('aria-label', t('Profils de toiture', 'Roof profiles'));
        profiles.append(...profileButtons(mixed ? undefined : ref.roof, roof => changeRoof({ roof })));
        panel.append(
          select<Roof | 'mixed'>(t('Toiture', 'Roof'), mixed ? { mixed: t('Profils différents', 'Mixed profiles'), ...roofs } : roofs, mixed ? 'mixed' : ref.roof, roof => {
            if (roof !== 'mixed') changeRoof({ roof });
          }),
          profiles,
        );
        if (!mixed && ref.roof !== 'none' && ref.roof !== 'flat')
          panel.append(
            row(
              number(ref.roof === 'auto' ? t('Pente ° · 0 auto', 'Pitch ° · 0 auto') : t('Pente (°)', 'Pitch (°)'), ref.pitch, ref.roof === 'auto' ? 0 : 1, 80, 1, pitch => changeRoof({ pitch })),
              number(t('Faîte (°)', 'Ridge (°)'), ref.turn, -3600, 3600, 15, turn => changeRoof({ turn })),
            ),
          );
        panel.append(number(t('Surélévation (m)', 'Extra height (m)'), ref.extra ?? 0, 0, 60, 0.1, extra => changeRoof({ extra })));
      }
      panel.append(
        ...(p ? [select<string>(t('Couverture de la sélection', 'Selected roof finish'), { ...coverChoices, auto: t('Hériter du niveau', 'Inherit floor finish') }, p.coverMaterial ?? 'auto', value => changeRoof({ coverMaterial: value === 'auto' ? undefined : value }))] : []),
        select<string>(t('Couverture du niveau', 'Floor roof finish'), coverChoices, l.coverMaterial ?? 'auto', value => {
          state.cut = false;
          update((_, l) => {
            l.coverMaterial = value === 'auto' ? undefined : value;
            for (const part of l.parts) delete part.coverMaterial;
          });
        }),
      );
    }
    panel.append(
      button(t('Tout couvrir selon le style', 'Auto-roof all'), () => {
        state.cut = false;
        update(d =>
          d.levels.forEach(l =>
            l.parts.forEach(p => {
              setProfile(p, 'auto');
              p.turn = 0;
            }),
          ),
        );
      }),
    );
  } else if (!state.layout) {
    if (current().level === ground()) {
      const labels = { workshop: t('Atelier', 'Workshop'), privy: t('Latrines', 'Latrines'), store: t('Réserve', 'Storage'), kitchen: t('Cuisine', 'Kitchen'), stable: t('Écurie', 'Stable'), chamber: t('Chambre', 'Bedroom') };
      if (state.annexTool) {
        panel.append(
          select<AnnexUse>(t('Prochaine dépendance', 'Next outbuilding'), labels, state.annexUse, v => {
            state.annexUse = v;
            rebuild();
          }),
          el(
            'small',
            '',
            state.annexUse === 'privy' ? t('Tracez 2 × 2 m sur un espace libre du RDC.', 'Draw 2 × 2 m on open ground.') : t('Tracez un rectangle séparé. La porte donnera sur un espace accessible.', 'Draw a separate rectangle. Its door will face accessible ground.'),
          ),
        );
      }
      const room = p && singleAnnex(l, p);
      if (p && room && detached(p, footprint(l).land)) {
        panel.append(
          select<AnnexUse>(t('Usage de cette dépendance', 'Outbuilding use'), labels, room.kind as AnnexUse, value =>
            update((_, level) => {
              const part = level.parts.find(q => q.id === p.id)!;
              const target = singleAnnex(level, part)!;
              if (target.kind === value) return;
              const storey = (level.fixed ?? level.layout)!;
              if (!['workshop', 'kitchen', 'stable', 'store'].includes(value) && storey.stairs.some(f => insideRing(target.outline, f.foot) || insideRing(target.outline, f.head)))
                throw Error(t('Déplacez d’abord l’escalier de cette dépendance.', 'Move the stairs out of this outbuilding first.'));
              target.kind = part.annexUse = value;
              delete target.purpose;
              const index = storey.rooms.indexOf(target);
              if (!level.fixed) limitNewWindows(storey, level, index, index + 1);
            }),
          ),
        );
      }
    }
    if (doc().levels.length === 1 && !l.parts.length) emptySite();
    panel.append(number(t('Hauteur (m)', 'Height (m)'), l.height, 2.2, 15, 0.1, v => update((_, l) => (l.height = v))));
    panel.append(grid);
  }
  if (state.layout) {
    if (state.tool === 'pickRoom') {
      roomFinder();
      showRoom();
    }
    if (state.selectedRoom === undefined) panel.append(heading(commands[state.tool][0]));
    if (state.tool === 'drawWall' || state.tool === 'split') panel.append(grid);
    if (state.tool === 'room' && state.plan)
      panel.append(
        select(t('Pièce', 'Room'), functionsOf(state.plan), state.options.purpose ?? state.options.room, v => {
          const use = roomUse(v);
          state.options.room = use.kind;
          state.options.purpose = use.purpose;
        }),
      );
    if (state.tool === 'furniture') panel.append(select(t('Objet', 'Object'), fittings, state.options.furniture, v => (state.options.furniture = v)));
    if (state.tool === 'door' || state.tool === 'window')
      panel.append(
        number(t('Largeur (m)', 'Width (m)'), state.options.width, 0.4, 4, 0.1, v => {
          state.options.width = v;
          if (state.tool === 'door') refresh();
        }),
      );
    if (state.tool === 'door' && state.plan?.storeys[current().level]?.checkedAccess) {
      panel.append(el('p', 'threshold-key', t('Le trait vert montre la porte à poser. En rouge, le seuil est bloqué.', 'Green previews the door. Red marks a blocked threshold.')));
    }
    if (state.tool === 'window') {
      panel.append(
        select(t('Répartition', 'Distribution'), { one: t('Une fenêtre', 'One window'), all: t('Toute la façade', 'Whole façade') }, state.wholeFacade ? 'all' : 'one', v => {
          state.wholeFacade = v === 'all';
          rebuild();
        }),
      );
      if (state.wholeFacade) panel.append(number(t('Nombre · 0 pour fermer', 'Count · 0 for blank wall'), state.facadeCount, 0, 64, 1, v => (state.facadeCount = Math.floor(v))));
    }
    if (state.tool === 'stairs' || state.tool === 'furniture') panel.append(number(t('Orientation (°)', 'Angle (°)'), state.options.angle, -360, 360, 15, v => (state.options.angle = v)));
    panel.append(el('small', '', commands[state.tool][1]), el('small', '', t('Une modification protège le plan de cet étage.', 'Editing locks this floor’s layout.')));
  } else if (!state.roofMode && l.parts.length) {
    const ref = p ?? l.parts[0];
    panel.append(heading(p ? t('Surface choisie', 'Selected surface') : t('Toutes les surfaces', 'All surfaces')));
    if (p && !below()) {
      const quick = row(
        ...[1, 2, 3].map(n => {
          const b = button('+' + n + (n === 1 ? t(' étage', ' floor') : t(' étages', ' floors')), () => ascend('selected', n), false, t('Monter uniquement ce corps', 'Raise just this wing'));
          b.disabled = state.busy || current().level + n >= LEVEL_LIMIT;
          return b;
        }),
      );
      quick.classList.add('rise');
      panel.append(
        quick,
        select<'inherit' | 'none' | 'auto' | 'more'>(t('Fenêtres du bloc', 'Block windows'), { inherit: t('Selon le niveau', 'Inherit floor'), auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, p.windows ?? 'inherit', value =>
          update((_, level) => {
            const block = level.parts.find(part => part.id === p.id);
            if (!block) return;
            if (value === 'inherit') delete block.windows;
            else block.windows = value;
          }),
        ),
      );
    }
    if (p && current().level === 0 && l.parts.length > 1) panel.append(button(t('Cave sous cette aile', 'Cellar under this wing'), () => excavate(p.id)));
    if (p) {
      const adjust = (angle = 0, scale = 1, mirror = false) => safely(() => changeShape(p.id, transform(p, { x: 0, y: 0 }, angle, scale, mirror)));
      panel.append(
        row(
          button('↻ 15°', () => adjust(15)),
          button(t('Miroir', 'Mirror'), () => adjust(0, 1, true)),
          button(t('Retirer', 'Remove'), remove),
        ),
        row(
          button('− 10 %', () => adjust(0, 0.9)),
          button('+ 10 %', () => adjust(0, 1.1)),
          button(t('Cadrer ici', 'Focus here'), () => board.fit(p.outer)),
        ),
        duplicateControls(p.id),
      );
    }
    panel.append(number(t('Surélévation hors étage (m)', 'Extra wall height (m)'), ref.extra ?? 0, 0, 60, 0.1, extra => changeRoof({ extra })));
  }
  if (!state.roofMode && l.parts.length) {
    panel.append(heading(t('Plan du niveau', 'Floor layout')), row(roll, lock));
    if (state.layout && storey?.rooms.length && storey.wall !== 0 && state.plan) {
      // Only populate empty rooms. A floor-wide action must never discard
      // objects the user has already placed or moved.
      const emptyRooms = storey.rooms.flatMap((r, i) => (r.furnishingSeed !== undefined || storey.furniture?.some(f => inRoom(storey, i, f)) ? [] : [i]));
      const fill = button(
        t('Meubler les pièces vides', 'Furnish empty rooms'),
        () => {
          const notes: string[] = [];
          update((d, l, s) => {
            const copy = structuredClone(storey);
            notes.push(...furnishRooms(copy, emptyRooms, (d.seed + l.seed + s.level) >>> 0, d.role, state.plan!.recipe));
            if ((copy.furniture?.length ?? 0) <= (storey.furniture?.length ?? 0)) throw Error(t('Aucun meuble adapté à l’espace libre.', 'No fittings match the available space.'));
            l.fixed = undecorate(l, copy);
          }, notes);
        },
        false,
        t('Meuble ce niveau et protège le plan. Les pièces déjà meublées sont conservées.', 'Furnishes this floor and locks its layout. Existing furnished rooms are preserved.'),
      );
      fill.disabled = state.busy || state.proposing || !emptyRooms.length;
      panel.append(fill);
    }
    if (l.fixed) panel.append(el('small', '', t('Plan protégé des relances.', 'Layout protected from rerolls.')));
    if (!below()) panel.append(select(t('Fenêtres du niveau', 'Floor windows'), { auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, l.windows, v => update((_, l) => (l.windows = v))));
    showMaterials(l);
  }
  if (!state.roofMode && doc().levels.length > 1) panel.append(button(t('Supprimer le niveau', 'Delete floor'), deleteLevel));
  panel.prepend(warning);
  joinInspector(scope);
  panel.scrollTop = scroll;
}
