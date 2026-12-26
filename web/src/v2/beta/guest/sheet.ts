import { selectorParts } from '../lightSheet';

/** The rules of the new interface that its free-standing tools need in the two others: those of its own elements, in the original colours. */
const OWN = /\.bt-|\[data-beta-hover\]/,
  /** The other colour themes, and what depends on its panels. */
  ELSEWHERE = /\.beta-(light|dark|settings|window|empty|stacked)|#app|#beta-/;

function rulesOf(rules: CSSRuleList): string {
  let out = '';
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      const { selectorText: selector, style } = rule;
      if (/^body\.beta-ui(\.beta-original)?$/.test(selector)) {
        // Its own variables only: the page keeps its colours.
        const own = Array.from(style).filter(name => name.startsWith('--bt-'));
        out += `body.bt-guest{${own.map(name => `${name}:${style.getPropertyValue(name)}`).join(';')}}\n`;
        continue;
      }
      // A list may name elements of the page beside its own: those stay as they are.
      const own = selectorParts(selector).filter(part => OWN.test(part) && !ELSEWHERE.test(part));
      if (own.length) out += `${own.join(',').replaceAll('body.beta-ui', 'body.bt-guest')}{${style.cssText}}\n`;
    } else if (rule instanceof CSSMediaRule) {
      const inner = rulesOf(rule.cssRules);
      if (inner) out += `@media ${rule.conditionText}{${inner}}\n`;
    } else if (rule instanceof CSSFontFaceRule) out += `${rule.cssText}\n`;
  }
  return out;
}
export function guestSheet(css: string): string {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  return rulesOf(sheet.cssRules);
}
