/**
 * The page's stylesheets are drawn for a dark ground, with many colours written in the rules. In the light theme of the
 * new interface every window of the page is borrowed as it is, so its rules are read once and written again for paper:
 * dark grounds become paper, light inks become dark ink, white veils become brown ones. Hues and layout stay.
 */
type Role = 'ink' | 'ground' | 'line';
interface Hsla {
  h: number;
  s: number;
  l: number;
  a: number;
}

const COLOUR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi;
export function readColour(text: string): Hsla | undefined {
  let r: number,
    g: number,
    b: number,
    a = 1;
  if (text.startsWith('#')) {
    const hex = text.length <= 5 ? [...text.slice(1)].map(c => c + c).join('') : text.slice(1);
    if (hex.length !== 6 && hex.length !== 8) return;
    [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    if (hex.length === 8) a = parseInt(hex.slice(6), 16) / 255;
  } else {
    const parts = text
      .slice(text.indexOf('(') + 1, -1)
      .split(/[\s,/]+/)
      .filter(Boolean);
    if (parts.length < 3 || parts.some(part => !/^[\d.]+%?$/.test(part))) return;
    [r, g, b] = parts.slice(0, 3).map(part => (part.endsWith('%') ? parseFloat(part) / 100 : Number(part) / 255));
    if (parts[3]) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : Number(parts[3]);
  }
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2,
    s = d ? d / (1 - Math.abs(2 * l - 1)) : 0,
    h = !d ? 0 : max === r ? (((g - b) / d + 6) % 6) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return { h, s, l, a };
}
const written = ({ h, s, l, a }: Hsla): string => `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%${a < 1 ? ` / ${+a.toFixed(3)}` : ''})`;

/** One colour for paper, or undefined when it already suits it. */
export function lightColour(text: string, role: Role): string | undefined {
  const c = readColour(text);
  if (!c || c.a === 0) return;
  if (role === 'ink') return c.l > 0.45 ? written({ ...c, l: 0.36 - (c.l - 0.45) * 0.4, s: Math.min(c.s, 0.7) }) : undefined;
  if (c.a < 1) {
    // Veils: white ones lighten a dark ground, black ones deepen it; on paper both are a brown wash.
    if (c.l > 0.75) return written({ h: 36, s: 0.4, l: 0.3, a: Math.min(1, c.a * (role === 'line' ? 2.4 : 1.2)) });
    return c.l < 0.25 && c.a < 0.8 ? written({ h: 36, s: 0.4, l: 0.25, a: c.a * 0.4 }) : c.l < 0.4 && c.s < 0.35 ? written({ h: 43, s: 0.5, l: 0.965, a: Math.max(c.a, 0.96) }) : undefined;
  }
  if (role === 'line') return c.l < 0.4 && c.s < 0.35 ? written({ h: 38, s: 0.3, l: 0.68, a: 1 }) : undefined;
  if (c.l < 0.42 && c.s < 0.35) return written({ h: 42, s: 0.5, l: 0.97 - c.l * 0.35, a: 1 });
  // The gold of the chosen and of the main buttons is the map blue.
  return c.h > 30 && c.h < 52 && c.l > 0.5 && c.s > 0.4 ? 'var(--bt-blue)' : undefined;
}

const roleOf = (property: string): Role | undefined =>
  /^(color|fill|stroke|caret-color|-webkit-text-fill-color|text-decoration(-color)?)$/.test(property)
    ? 'ink'
    : /^background(-color|-image)?$/.test(property)
      ? 'ground'
      : /^(border|outline|box-shadow|column-rule)/.test(property) && !/radius|image|collapse|spacing/.test(property)
        ? 'line'
        : undefined;

/** The declarations of `css` that must change on paper, as CSS text; empty when none does. */
export function lightDeclarations(css: string): string {
  const declarations = css
    .split(/;(?![^(]*\))/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => [part.slice(0, part.indexOf(':')).trim(), part.slice(part.indexOf(':') + 1).trim()] as const);
  const out: string[] = [],
    gold = declarations.some(([name, value]) => /^background(-color)?$/.test(name) && (/var\(--gold\)/.test(value) || [...value.matchAll(COLOUR)].some(([c]) => lightColour(c, 'ground') === 'var(--bt-blue)')));
  for (const [name, value] of declarations) {
    const role = roleOf(name);
    if (!role) continue;
    let next = value.replace(COLOUR, colour => lightColour(colour, role) ?? colour);
    if (role === 'ground') next = next.replace(/var\(--gold\)/g, 'var(--bt-blue)');
    if (name === 'color' && gold) next = `var(--bt-onblue)${/!important/.test(value) ? ' !important' : ''}`;
    if (next !== value) out.push(`${name}:${next}`);
  }
  return out.join(';');
}

/** Drawn on the map itself, over any ground, or a map of its own: its colours are not those of a panel. */
const ON_MAP = /#town-history-preview|\.(v2-shape-(handles|note)|v2-unbuilt-area|(v2-edit|building-place|measure|pin|paint|terrain-paint|export-crop)-overlay|ruler-layer)\b/;
/** The selectors of a list. */
export function selectorParts(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0,
    from = 0;
  for (let i = 0; i <= selector.length; i++) {
    const c = selector[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if ((c === ',' && !depth) || i === selector.length) {
      parts.push(selector.slice(from, i).trim());
      from = i + 1;
    }
  }
  return parts;
}
/** `selector` under the light theme; undefined for the page's own root rules, which the theme sets itself. */
export function lightSelector(selector: string): string | undefined {
  const kept = selectorParts(selector)
    .filter(part => !/^(:root|html|body|\*)$/.test(part) && !/#boot-splash|\.bt-/.test(part) && !ON_MAP.test(part))
    .map(part => (/^body(?=[.:#[ >])/.test(part) ? `body.beta-light${part.slice(4)}` : /^:root|^html/.test(part) ? part : `body.beta-light ${part}`));
  return kept.length ? kept.join(',') : undefined;
}

function rulesOf(rules: CSSRuleList): string {
  let out = '';
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      const body = lightDeclarations(rule.style.cssText),
        selector = body && lightSelector(rule.selectorText);
      if (selector) out += `${selector}{${body}}\n`;
    } else if (rule instanceof CSSImportRule) out += rule.styleSheet ? rulesOf(rule.styleSheet.cssRules) : '';
    else if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule || rule instanceof CSSContainerRule) {
      const inner = rulesOf(rule.cssRules);
      if (inner) out += `${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{${inner}}\n`;
    }
  }
  return out;
}
/** Every stylesheet of the page written for paper, except those `skip` names. */
export function lightSheet(skip: (owner: Element) => boolean): string {
  let out = '';
  for (const sheet of Array.from(document.styleSheets)) {
    if (sheet.ownerNode instanceof Element && skip(sheet.ownerNode)) continue;
    try {
      out += rulesOf(sheet.cssRules);
    } catch {
      /* A sheet of another origin cannot be read: it keeps its colours. */
    }
  }
  return out;
}
