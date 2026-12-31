export interface IllustrationCapture { image: Blob; guides?: Partial<Record<'edges' | 'depth' | 'normal' | 'segmentation', Blob>>; context: Record<string, unknown>; /** The map's identity and the semantic scene of a plan view, kept beside the picture. */ battlemap?: unknown; /** Draws the battlemap of a plan view, which is sent in place of the view itself. */ plan?: IllustrationPlan; /** Houses are shown without their roof: the battlemap has no standing houses. */ opened?: boolean }
/** `pixels`: of the generated picture; `standing`: degrees of the lens, 0 for the plan; `ground`: that exact ground instead of the captured one, for a neighbour. `layer`: the coloured key. */
export type IllustrationPlan = (request: { pixels: number; standing?: number; /** Of a neighbour: whether its houses are shown without their roof, whatever the map does now. */ opened?: boolean; ground?: { cx: number; cy: number; width: number; height: number } }) => Promise<IllustrationCapture & { layer: Blob }>;
export interface IllustrationNavigation { getView(): { cx: number; cy: number; scale: number }; setView(view: { cx: number; cy: number; scale: number }): void; ready?(): Promise<void> }
/** What the page does with a painted battlemap whose scene was captured. `image` has no grid. */
export interface IllustrationTile { image: Blob; scene: unknown; map: unknown }
/** The battlemap beyond the side `direction` of the one around `centre` (map metres), painted when it does not exist yet; `told` hears how it goes. */
export type IllustrationExtension = (direction: 'north' | 'south' | 'west' | 'east', centre: { x: number; y: number }, told: (message: string) => void) => Promise<IllustrationTile | undefined>;
export interface IllustrationAnimation { open(tiles: IllustrationTile[], extend?: IllustrationExtension): Promise<void>; keep?(tile: IllustrationTile & { source?: Blob; prompt: string }): Promise<void> }
/** The window is written in French; `translate` gives a sentence, its {names} kept, in the language of the page. */
export interface IllustrationLanguage { translate(source: string): string; locale(): string }
export function mountIllustration(options: { host: Element; capture: () => Promise<IllustrationCapture>; prepareBattlemap?: (settings: { pixels: number; cellMetres: number }) => void | Promise<void>; navigation?: IllustrationNavigation; animate?: IllustrationAnimation; language?: IllustrationLanguage; /** Address of the native engine, which starts Codex. */ engine?: () => string; defaultService?: string }): { button: HTMLButtonElement; dialog: HTMLDialogElement; open(output?: 'illustration' | 'battlemap'): void; /** How the battlemap this window painted over `frame` goes on beyond its sides. */ extensionOf(frame: { x0: number; y0: number; width: number; height: number }, map: unknown): Promise<IllustrationExtension | undefined>; /** To call after a change of the page's language. */ localise(): void; dispose(): void };
export function serviceUrl(value: string): string;
export function targetSize(width: number, height: number, pixels?: number): { width: number; height: number };
export function captureViewport(viewport: Element, options?: { exclude?: string[]; structural?: boolean; width?: number; height?: number; left?: number; top?: number }): Promise<Blob>;
export function dataUrl(blob: Blob): Promise<string>;
export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob>;
export function saveIllustrationFile(blob: Blob, name: string, fallbackUrl?: string): Promise<string | undefined>;
