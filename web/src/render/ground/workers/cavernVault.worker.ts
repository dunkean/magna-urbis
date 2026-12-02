/** Builds one cavern vault section off the main thread (about 0.7 s for a 2048² cave grid). It lives outside modules/ because the module registry eagerly imports every module file there. */
import type { MaterialRaster } from '../../../v2/display/materialTileProtocol';
import { vaultSection } from '../modules/cavern/vault';

self.onmessage = (event: MessageEvent<{ cave: MaterialRaster<Uint8Array>; height: MaterialRaster<Float32Array>; roof: number }>) => {
  const { cave, height, roof } = event.data;
  const section = vaultSection(cave, height, roof);
  (self as unknown as Worker).postMessage(section, [section.buffer]);
};
