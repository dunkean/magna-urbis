let enabled = false;

export function setCloudsEnabled(value: boolean): void {
  enabled = value;
}

export function cloudsEnabled(variant: string | undefined): boolean {
  return enabled && (variant === 'render-v2' || variant === 'parchment-render' || variant === 'render3d' || variant === 'render3d-brush' || variant === 'render');
}
