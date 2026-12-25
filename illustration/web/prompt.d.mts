/** The words of each artistic style. */
export const STYLES: Readonly<Record<string, string>>;
export function compilePrompt(context: Record<string, unknown>, settings: Record<string, unknown>): { description: string; prompt: string; style: string; customized: boolean; battlemap: { eligible: boolean; reason: string } };
