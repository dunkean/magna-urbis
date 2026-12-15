/** Extend the pinned Neural Earth overlay for both native and browser builds. */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../../../infinite_map/tools/wasm/prepare-engine.mjs';

const sketch = fileURLToPath(new URL('../../../infinite_map/native/neural-earth/generated-engine/sketch.rs', import.meta.url));
const adapter = fileURLToPath(new URL('../../rust/crates/neural/src/runtime_peninsula.rs', import.meta.url));
const path = relative(dirname(sketch), adapter).replaceAll('\\', '/');
const source = await readFile(sketch, 'utf8');
const dependency = 'use magna_urbis_core::Peninsula;';
if (!source.includes(dependency)) throw Error('Neural Earth sketch no longer matches the peninsula adapter');
await writeFile(sketch, source.replace(dependency, `#[path = "${path}"] mod runtime_peninsula;\nuse runtime_peninsula::Peninsula;`));
