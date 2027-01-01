/** The Rust planner of the workshop, started once. The same module as the floor-plan worker of the map. */
import init, { furnish_rooms_json, street_plan_json, walk_plan_json } from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm.js';
import wasmUrl from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm_bg.wasm?url&inline';
import { compileWasm } from '../../../../rust/bridge/wasmRuntime';

// Awaited here so that a room edit and its undo snapshot remain one synchronous operation.
await init({ module_or_path: await compileWasm(wasmUrl) });

export const planner = { furnish_rooms_json, street_plan_json, walk_plan_json };
export type Planner = typeof planner;
