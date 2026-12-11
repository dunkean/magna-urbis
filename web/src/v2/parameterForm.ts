export * from '../ui/parameterForm';
import { mountParameterForm, type ParameterField, type ParameterForm, type ParameterFormBindings } from '../ui/parameterForm';
import { registerMessages, translate, writeText } from './i18n';

export interface UrbanParameterReadoutField extends ParameterField {
  /** Unit of the existing numeric input, when no display conversion is defined. */
  readoutUnit?: string;
}

registerMessages({
  'people/ha': { en: 'people/ha', fr: 'hab./ha' },
  districts: { en: 'districts', fr: 'quartiers' },
  rings: { en: 'rings', fr: 'couronnes' },
  phases: { en: 'phases', fr: 'phases' },
  nuclei: { en: 'nuclei', fr: 'noyaux' },
  epochs: { en: 'epochs', fr: 'époques' },
  levels: { en: 'levels', fr: 'niveaux' },
  bodies: { en: 'bodies', fr: 'corps' },
  households: { en: 'households', fr: 'ménages' },
  connections: { en: 'connections', fr: 'liaisons' },
  weight: { en: 'weight', fr: 'poids' },
  ratio: { en: 'ratio', fr: 'rapport' },
});

/** Reuse the editable number as the slider readout. A checkbox keeps explicit true/false and a separate reset keeps inheritance. */
export function mountUrbanParameterForm(
  root: HTMLElement,
  fields: readonly UrbanParameterReadoutField[],
  bindings: ParameterFormBindings & { isOverridden?(path: string): boolean },
): ParameterForm {
  const form = mountParameterForm(
    root,
    fields.map(field => (field.type === 'boolean' ? { ...field, optional: false } : field)),
    bindings,
  );
  root.classList.add('urban-parameter-form');
  const effects: (() => void)[] = [];
  const byPath = new Map(fields.map(field => [field.path, field]));
  for (const input of Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-setting-path]'))) {
    const field = byPath.get(input.dataset.settingPath!)!;
    const row = input.closest('label')!;
    row.classList.add('urban-parameter-row');
    row.htmlFor = input.id;
    if (field.type === 'number') {
      input.dataset.valueReadout = '';
      if (field.readoutUnit) {
        const unit = document.createElement('span');
        unit.className = 'parameter-unit';
        unit.dataset.l10nKeep = '';
        row.append(unit);
        effects.push(() => writeText(unit, translate(field.readoutUnit!)));
      }
      const unit = row.querySelector<HTMLElement>('.parameter-unit');
      if (unit) {
        unit.id = `${input.id}-unit`;
        for (const control of [input, row.querySelector('.parameter-slider')]) {
          if (control) control.setAttribute('aria-describedby', [control.getAttribute('aria-describedby'), unit.id].filter(Boolean).join(' '));
        }
      }
    } else if (field.type === 'boolean' && field.optional) {
      const checkbox = input as HTMLInputElement;
      const status = document.createElement('span');
      status.className = 'urban-boolean-status';
      status.dataset.l10nKeep = '';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'urban-boolean-reset';
      reset.textContent = '↶';
      reset.onclick = event => {
        event.preventDefault();
        bindings.setValue(field.path, undefined);
      };
      row.append(status, reset);
      effects.push(() => {
        const value = bindings.getValue(field.path);
        const mixed = bindings.isMixed?.(field.path) ?? false;
        checkbox.checked = value === true;
        checkbox.indeterminate = mixed || value === undefined;
        status.hidden = !checkbox.indeterminate;
        writeText(status, translate(mixed ? 'Different values' : 'Automatic'));
        reset.hidden = !(bindings.isOverridden?.(field.path) ?? value !== undefined);
        reset.disabled = checkbox.disabled;
        reset.title = `${translate('Reset field')} · ${translate(field.label)}`;
        reset.setAttribute('aria-label', reset.title);
      });
    }
  }
  const sync = () => {
    form.sync();
    effects.forEach(effect => effect());
  };
  effects.forEach(effect => effect());
  return { sync, dispose: form.dispose };
}
