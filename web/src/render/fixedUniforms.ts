/**
 * A program whose owner never changes some of its uniforms: they become constants, and the compiler drops what they switch off.
 * The source stays the one of the map.
 */
export type FixedUniforms = Readonly<Record<string, string>>;
export const fixUniforms = (source: string, fixed: FixedUniforms): string =>
  source.replace(/\buniform\s+((?:lowp\s+|mediump\s+|highp\s+)?\w+)\s+(\w+(?:\s*,\s*\w+)*)\s*;/g, (line, type: string, list: string) => {
    const names = list.split(',').map(name => name.trim()),
      free = names.filter(name => !(name in fixed));
    if (free.length === names.length) return line;
    return [...(free.length ? [`uniform ${type} ${free.join(',')};`] : []), ...names.filter(name => name in fixed).map(name => `const ${type} ${name}=${fixed[name]};`)].join('');
  });
