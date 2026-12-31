import { setText, registerMessages } from './i18n';

registerMessages({ Advanced: { en: 'Advanced', fr: 'Avancé' }, Close: { en: 'Close', fr: 'Fermer' } });
let nextId = 0;
/** Rehome live controls, retaining their form handlers and inheritance. */
export function advancedPanel(host: HTMLElement, title: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'advanced-open';
  setText(button, 'Advanced');
  const panel = document.createElement('section');
  panel.id = `workbench-advanced-${++nextId}`;
  panel.popover = 'auto';
  panel.className = 'workbench-advanced';
  const header = document.createElement('header'),
    heading = document.createElement('h2'),
    close = document.createElement('button');
  heading.id = `${panel.id}-title`;
  panel.setAttribute('aria-labelledby', heading.id);
  setText(heading, title);
  close.type = 'button';
  setText(close, 'Close');
  header.append(heading, close);
  const grid = document.createElement('div');
  grid.className = 'advanced-grid';
  panel.append(header, grid);
  host.append(button, panel);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  button.onclick = () => panel.togglePopover();
  close.onclick = () => panel.hidePopover();
  panel.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(panel.matches(':popover-open'))));
  return { button, panel, grid };
}

export function organizeUrbanForm(root: HTMLElement, placing = false): void {
  const sections = Array.from(root.querySelectorAll<HTMLElement>(':scope > .urban-control-section'));
  if (!sections.length) return;
  const main = document.createElement('div');
  main.className = 'urban-primary';
  const placeField = (field: HTMLElement, target: HTMLElement) => {
    const preview = field.nextElementSibling?.matches('.city-pattern-choices') ? field.nextElementSibling : undefined;
    target.append(field);
    if (preview) target.append(preview);
  };
  root.prepend(main);
  // Placement opens inside its own dialog. Keep the commonly requested fields
  // in view and fold the rest in place, without a second floating panel.
  if (placing) {
    for (const path of ['layout.density', 'layout.fortification', 'layout.singularDensity', 'layout.outbuildings', 'layout.backBuildings']) {
      const field = root.querySelector<HTMLElement>(`[data-field-path="${path}"]`);
      if (field) placeField(field, main);
    }
    for (const section of sections) {
      const title = section.querySelector<HTMLElement>(':scope > .urban-section-title');
      if (!title) continue;
      const details = document.createElement('details'),
        summary = document.createElement('summary');
      summary.append(title);
      details.append(summary, ...Array.from(section.childNodes));
      section.append(details);
    }
    return;
  }
  if (['quarter', 'block', 'parcel', 'building'].includes(root.dataset.controlScope ?? '')) {
    for (const section of sections) {
      if (section.dataset.section === 'advanced') {
        const more = document.createElement('details');
        more.className = 'urban-advanced';
        const summary = document.createElement('summary');
        setText(summary, 'Advanced');
        section.querySelector(':scope > .urban-section-title')?.remove();
        more.append(summary, ...Array.from(section.children));
        main.after(more);
      } else section.querySelectorAll<HTMLElement>('[data-field-path]').forEach(field => placeField(field, main));
      section.remove();
    }
    return;
  }
  const advanced = advancedPanel(root, 'Advanced');
  advanced.grid.classList.add('urban-advanced-grid');
  const primary = root.dataset.controlScope === 'settlement' ? /^layout\.(settlementForm|tissue|density|phases)$/ : /^(layout\.(settlementForm|culture|tissue|density|phases)|parcels\.(operator|density))$/;
  for (const section of sections) {
    section.querySelectorAll<HTMLElement>('[data-field-path]').forEach(field => {
      if (primary.test(field.dataset.fieldPath!)) placeField(field, main);
    });
    if (section.querySelector(':scope > :not(.urban-section-title):not(.urban-parameter-form:empty)')) advanced.grid.append(section);
    else section.remove();
  }
}

/** Keep editable JSON and diagnostic details available beside the primary object controls. */
export function organizeInspector(host: HTMLElement): void {
  const details = Array.from(host.querySelectorAll<HTMLDetailsElement>('details.section')).filter(node => !node.closest('.workbench-advanced'));
  const textareas = Array.from(host.querySelectorAll<HTMLTextAreaElement>('textarea')).filter(node => !node.closest('details,.workbench-advanced'));
  const stages = Array.from(host.querySelectorAll<HTMLElement>('.section:has(>.urban-stage-buttons)')).filter(node => !node.closest('.workbench-advanced'));
  if (!details.length && !textareas.length && !stages.length) return;
  // One Advanced button for the selected object: reuse its live settings panel.
  const existing = host.querySelector<HTMLElement>('.v2-urban-controls .workbench-advanced .advanced-grid');
  const advanced = existing ? { grid: existing } : advancedPanel(host, 'Advanced');
  advanced.grid.append(...stages);
  for (const detail of details) {
    detail.open = true;
    advanced.grid.append(detail);
  }
  for (const textarea of textareas) {
    const card = document.createElement('section');
    card.className = 'advanced-card';
    const label = textarea.previousElementSibling;
    if (label instanceof HTMLLabelElement) {
      label.htmlFor = textarea.id || `${advanced.grid.closest('.workbench-advanced')!.id}-raw-${advanced.grid.children.length}`;
      textarea.id = label.htmlFor;
      card.append(label);
    }
    const hint = textarea.nextElementSibling;
    card.append(textarea);
    if (hint?.matches('p.hint')) card.append(hint);
    advanced.grid.append(card);
  }
}
