export function openAiDimensions(width: number, height: number, pixels: number): { width: number; height: number };
export function paintWithOpenAi(request: { key: string; model?: string; prompt: string; size: { width: number; height: number }; quality?: string; images: [string, Blob][]; mask?: Blob; signal?: AbortSignal }, send?: typeof fetch): Promise<{ image: Blob; usage?: unknown }>;
