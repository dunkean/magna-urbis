/** One-line explanations of the terrain and region settings, shown on hover ("?" on a phone): a sentence and the settings
 * it explains (fieldHelp.json). A field with its own help keeps it. */
import type { ParameterField } from '../ui/parameterForm';
import texts from './fieldHelp.json';

const HELP = new Map(Object.entries(texts).flatMap(([text, paths]) => paths.map(path => [path, text] as const)));
export function explain(...groups: ParameterField[][]): void {
  for (const field of groups.flat()) {
    const help = field.help ? undefined : HELP.get(field.path);
    if (help) Object.assign(field, { help, helpDisplay: 'tooltip' });
  }
}
