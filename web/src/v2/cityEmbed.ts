/** Standalone demo shell and FMG's standard link to the studio. Embedded maps use cityEmbedPreview. */
import { cityEmbedEditorUrl, cityEmbedHints, cityEmbedSource } from './cityEmbedInput';
import { mountCityEmbedPopulation, randomCityEmbedUrl } from './cityEmbedDemo';
import { cityEmbedText, localizeCityEmbed, embedLocale, loadEmbedLocale } from './cityEmbedMessages';

const current = new URL(location.href);
if (!current.hash && [...current.searchParams.keys()].every(key => key === 'lang')) {
  for (const [key, value] of Object.entries({ preview: '1', name: 'Brackenford', seed: '12340007', population: '2500', coast: '0', river: '0', walls: '1' })) current.searchParams.set(key, value);
  history.replaceState(null, '', current);
}
const language = embedLocale(current.searchParams.get('lang') ?? '', ...navigator.languages);
await loadEmbedLocale(language);
document.documentElement.lang = language;
document.title = cityEmbedText('Magna Urbis · City preview', language);
localizeCityEmbed(document.body, language);
try {
  const source = cityEmbedSource(current),
    hints = cityEmbedHints(source);
  if (current.searchParams.get('preview') !== '1') {
    const editor = new URL(cityEmbedEditorUrl(current, source));
    editor.searchParams.set('lang', language);
    const hash = new URLSearchParams(editor.hash.slice(1));
    hash.set('previewMode', 'compact');
    hash.set('previewStyle', 'satellite');
    hash.set('previewQuality', 'full');
    editor.hash = hash.toString();
    location.replace(editor);
  } else {
    document.documentElement.classList.add('demo-host');
    document.getElementById('map')!.remove();
    document.getElementById('status')!.remove();
    document.getElementById('demo-controls')!.hidden = false;
    mountCityEmbedPopulation(current, hints.population ?? 2500, hints.growth);
    document.getElementById('randomize')!.onclick = () => location.assign(randomCityEmbedUrl(current).href);
    document.getElementById('demo-params')!.textContent = hints.name ?? '';
    const frame = document.createElement('iframe');
    frame.id = 'test-frame';
    frame.title = cityEmbedText('City preview', language);
    frame.sandbox.add('allow-scripts', 'allow-same-origin');
    const inner = new URL(current);
    inner.searchParams.set('lang', language);
    frame.src = inner.href;
    document.body.append(frame);
  }
} catch (error) {
  document.documentElement.dataset.state = 'error';
  document.getElementById('status')!.hidden = false;
  document.getElementById('progress-label')!.textContent = cityEmbedText(error instanceof Error ? error.message : String(error), language);
  document.getElementById('city-progress')!.hidden = true;
}
