/** The engine the inside and outside checks ask: the page's WASM, or a native one at ENGINE that holds a batch the WASM does not have yet. */
import { execFileSync } from 'node:child_process';
import { urban_free_plot } from '../../rust/pkg/wasm/magna_urbis_wasm.js';
import { startEngine } from './building_checks/faces';

export function engineOf(url = process.env.ENGINE): { urban_free_plot: (request: string) => string } {
  if (!url) {
    startEngine();
    return { urban_free_plot };
  }
  const args = ['-s', '-m', '30', '-X', 'POST', `${url}/urban`, '-H', 'content-type: application/json', '--data-binary', '@-'];
  return { urban_free_plot: request => execFileSync('curl', args, { input: JSON.stringify({ ...JSON.parse(request), kind: 'freePlot' }), encoding: 'utf8' }) };
}
