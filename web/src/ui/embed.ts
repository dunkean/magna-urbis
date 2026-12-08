// FMG and other hosts receive only a textured map. The standalone page retains its demo shell.
if (window.parent === window) await import('../v2/cityEmbed');
else await import('../v2/cityEmbedPreview');
export {};
