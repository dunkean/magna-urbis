export const STYLE_ID = 'v2-network-editor-style';
export const CSS = `.v2-network-editor{display:grid;gap:9px;margin:12px 0;padding:12px;border:1px solid #dcb86f33;border-radius:7px;background:#ffffff05}
.v2-network-editor .v2-network-tools{display:flex;gap:5px;flex-wrap:wrap}.v2-network-editor .v2-network-tools button{flex:1 1 30%;font-size:11px;padding:7px 8px}
.v2-network-editor button[aria-pressed=true]{border-color:#dcb86f88;background:#dcb86f1c;color:var(--gold)}
.v2-network-editor .v2-network-detail{display:grid;gap:8px}.v2-network-editor .v2-network-detail:empty{display:none}
.v2-network-editor .v2-network-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.v2-network-editor .v2-network-row button{font-size:11px;padding:7px 10px}
.v2-network-editor label{display:grid;gap:4px;font-size:10px;color:var(--muted)}.v2-network-editor label.checkline{display:flex;align-items:center;gap:7px}
.v2-network-editor select,.v2-network-editor input[type=number]{width:100%;min-width:0;background:var(--field);color:inherit;border:1px solid var(--line);border-radius:6px;padding:6px 8px}
.v2-network-editor .danger{border-color:#dd977d66;color:#ffd7c1}.v2-network-editor strong{font-weight:500;font-size:12px}
.v2-network-overlay{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;overflow:hidden;touch-action:none;user-select:none}
.v2-network-overlay [data-role]{pointer-events:all}.v2-network-overlay [data-role=road]{pointer-events:stroke;cursor:move}
.v2-network-overlay [data-role=vertex],.v2-network-overlay [data-role=river-waypoint]{cursor:grab}.v2-network-overlay [data-role=draw-last]{cursor:pointer}
.v2-network-overlay [data-role=segment]{pointer-events:stroke;cursor:move}.v2-network-overlay [aria-disabled=true]{opacity:.4;cursor:default}
.v2-network-overlay[data-adding=true] [data-role=road]{cursor:crosshair}
.v2-network-overlay [role=button]{cursor:pointer}.v2-network-overlay [data-fixed=true]{cursor:default}
.v2-network-banner{position:absolute;top:84px;left:50%;transform:translateX(-50%);z-index:2;max-width:min(560px,80%);padding:8px 13px;font-size:11px;line-height:1.5;pointer-events:none;text-align:center}
.canvas-wrap.v2-network-active canvas{cursor:crosshair}.canvas-wrap.v2-network-active[data-network-hover=true] canvas{cursor:pointer}
.v2-network-shortcuts{position:absolute;left:22px;top:125px;z-index:4;display:flex;gap:4px;padding:4px}
.v2-network-shortcuts button{font-size:11px;padding:6px 9px}
.v2-network-shortcuts button[aria-pressed=true]{color:#ffdc93;border-color:#dcb86f;background:#665435}
.v2-road-session{position:absolute;bottom:140px;left:22px;z-index:5;display:flex;align-items:center;gap:7px;padding:10px;width:290px;max-width:calc(100% - 24px);flex-wrap:wrap;border:1px solid #dcb86f66;border-radius:8px;pointer-events:auto}.map-bottom>.v2-road-session{bottom:calc(100% + 12px);left:0}.v2-road-session[hidden]{display:none}.v2-road-session span{font-size:11px;line-height:1.4;width:100%}.v2-road-session button{font-size:11px;padding:8px 11px}.v2-road-session [data-road-validate]{order:-1;width:100%;padding:14px 12px;font-size:16px;font-weight:600}.v2-road-session [data-road-feedback]{color:#ffdc93;max-height:64px;overflow:auto}
@media(max-width:720px){.v2-network-shortcuts{left:12px;top:195px}}`;
