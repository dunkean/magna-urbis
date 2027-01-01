/** Dialog repeating a range of floors above the building. */
import { t } from '../catalogue';
import { button, el, field, row } from '../controls';
import { LEVEL_LIMIT } from '../geometry';
import { repeatFloors } from '../volumes';
import { resetVolumeTools } from './edits';
import { heading, root } from './page';
import { update } from './planning';
import { current, doc, ground, title } from './session';

export function openRepeatFloors() {
  const picker = el('dialog', 'models picker');
  const label = t('Répéter les niveaux', 'Repeat floors');
  picker.setAttribute('aria-label', label);
  const choices = doc().levels.map((_, i) => title(i));
  const first = el('select');
  const last = el('select');
  for (const control of [first, last]) {
    choices.forEach((text, i) => {
      if (i >= ground()) control.add(new Option(text, String(i)));
    });
    control.value = String(current().level);
  }
  const count = el('input');
  Object.assign(count, { type: 'number', min: 1, step: 1, value: '1', required: true });
  const apply = button(t('Répéter au sommet', 'Repeat above building'), () => {
    if (!count.reportValidity()) return;
    if (
      !update((d, _, s) => {
        s.level = repeatFloors(d, +first.value, +last.value, count.valueAsNumber);
        s.selected = d.levels[s.level].parts[0]?.id;
      })
    )
      return;
    picker.close();
    resetVolumeTools();
  });
  const updateRange = () => {
    const size = +last.value - +first.value + 1;
    const max = Math.floor((LEVEL_LIMIT - doc().levels.length) / size);
    count.max = String(max);
    apply.disabled = max < 1;
  };
  first.onchange = () => {
    if (+first.value > +last.value) last.value = first.value;
    updateRange();
  };
  last.onchange = () => {
    if (+last.value < +first.value) first.value = last.value;
    updateRange();
  };
  updateRange();
  picker.append(
    row(
      heading(label),
      button(t('Fermer', 'Close'), () => picker.close()),
    ),
    row(field(t('Premier niveau', 'First floor'), first), field(t('Dernier niveau', 'Last floor'), last)),
    row(field(t('Répétitions', 'Repetitions'), count), apply),
  );
  picker.onclose = () => picker.remove();
  root.append(picker);
  picker.showModal();
}
