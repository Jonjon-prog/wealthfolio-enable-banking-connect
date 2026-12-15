export const STYLES = `
.ebs{box-sizing:border-box;max-width:80rem;margin:0 auto;padding:2rem;display:flex;flex-direction:column;gap:1.25rem;font-size:.8125rem;color:var(--foreground)}
.ebs *{box-sizing:border-box}
.ebs button,.ebs select,.ebs input,.ebs textarea{font-family:inherit;color:inherit}
.ebs h1{margin:0;font-size:1.625rem;font-weight:700;letter-spacing:-.03125rem}
.ebs-row{display:flex;flex-wrap:wrap;align-items:center;gap:.625rem}
.ebs-between{justify-content:space-between}
.ebs-col{display:flex;flex-direction:column;gap:.375rem}
.ebs-muted{color:var(--muted-foreground)}
.ebs-small{font-size:.75rem}
.ebs-label{font-size:.6875rem;letter-spacing:.05rem;text-transform:uppercase;color:var(--muted-foreground)}
.ebs-card,.ebs-kpi,.ebs-account{border:1px solid var(--card-border);background:var(--card);color:var(--card-foreground);border-radius:var(--card-radius);box-shadow:var(--card-shadow)}
.ebs-card{padding:1.25rem;display:flex;flex-direction:column;gap:.875rem}
.ebs-card-strong{border-color:var(--foreground)}
.ebs-grid{display:flex;flex-wrap:wrap;gap:1.25rem;align-items:flex-start}
.ebs-main{flex:2 1 37.5rem;min-width:0;display:flex;flex-direction:column;gap:1rem}
.ebs-side{flex:1 1 20rem;min-width:0;display:flex;flex-direction:column;gap:1.25rem}
.ebs-kpis{display:flex;flex-wrap:wrap;gap:.875rem}
.ebs-kpi{flex:1 1 13.75rem;padding:1.125rem;display:flex;flex-direction:column;gap:.375rem}
.ebs-kpi strong{font-size:1.75rem;letter-spacing:-.0625rem}
.ebs-btn{min-height:2.75rem;padding:0 1.125rem;border-radius:var(--button-radius);border:1px solid var(--button-outline-border);background-color:var(--button-outline-bg);background-image:var(--button-outline-image);box-shadow:var(--button-outline-shadow);font-size:.8125rem;cursor:pointer}
.ebs-btn:enabled:hover{background-color:var(--button-outline-hover-bg)}
.ebs-btn:disabled{opacity:.5;cursor:default}
.ebs-btn-primary,.ebs-tab[aria-selected=true]{background-color:var(--primary);background-image:var(--button-image);border-color:var(--button-border);box-shadow:var(--button-shadow);color:var(--primary-foreground) !important;font-weight:var(--button-weight)}
.ebs-btn-primary:enabled:hover,.ebs-tab[aria-selected=true]:hover{background-color:color-mix(in oklab,var(--primary) 90%,transparent)}
.ebs-btn-primary:disabled{background-image:none;box-shadow:none}
.ebs-btn-outline{border-color:var(--foreground);background:transparent}
.ebs-btn-danger{border-color:var(--destructive);background:transparent;color:var(--destructive-subtle-foreground)}
.ebs-btn-icon{width:2.75rem;min-height:2.75rem;padding:0;display:inline-flex;align-items:center;justify-content:center}
.ebs-icon{flex:none;width:1.25rem;height:1.25rem}
.ebs-dot{flex:none;width:.625rem;height:.625rem}
.ebs-pill{display:inline-flex;align-items:center;border-radius:var(--badge-radius);padding:.3125rem .625rem;font-size:.6875rem;font-weight:500;white-space:nowrap}
.ebs-ok{background:var(--success-subtle);color:var(--success-subtle-foreground)}
.ebs-warn{background:var(--warning-subtle);color:var(--warning-subtle-foreground)}
.ebs-info{background:var(--info-subtle);color:var(--info-subtle-foreground)}
.ebs-bad{background:var(--destructive-subtle);color:var(--destructive-subtle-foreground)}
.ebs-input,.ebs-textarea{width:100%;border-radius:var(--control-radius);border:1px solid var(--field-border);background:var(--input-bg);font-size:.75rem}
.ebs-input{min-height:2.75rem;padding:0 .75rem;box-shadow:var(--field-shadow)}
.ebs-textarea{padding:.625rem .75rem;min-height:6.875rem;box-shadow:var(--field-glow)}
.dark .ebs-input,.dark .ebs-textarea{background:color-mix(in oklab,var(--input) 30%,transparent)}
.ebs-chip{display:inline-flex;align-items:center;gap:.625rem;min-height:2.75rem;padding-block:0;padding-inline:.5rem .875rem;border-radius:var(--button-radius);border:1px solid var(--input);background:var(--card);font-size:.75rem}
.ebs-chip:enabled{cursor:pointer}
.ebs-chip:disabled{opacity:.5;cursor:default}
.ebs-chip-warn{background:var(--warning-subtle);border-color:var(--warning-subtle-border);color:var(--warning-subtle-foreground)}
.ebs-mark{flex:none;display:block;width:1.75rem;height:1.75rem}
.ebs-mark .disc{fill:var(--bank-fill)}
.ebs-mark .ini{fill:var(--bank-ink)}
.ebs-mark .pen{stroke:var(--bank-ink)}
.dark .ebs-mark .disc{fill:var(--bank-fill-dark)}
.dark .ebs-mark .ini{fill:var(--bank-ink-dark)}
.dark .ebs-mark .pen{stroke:var(--bank-ink-dark)}
.ebs-avatar{flex:none;width:1.75rem;height:1.75rem;padding:0;border:0;background:transparent;cursor:pointer;display:block;position:relative}
.ebs-avatar .pen{opacity:0;transition:opacity .15s}
.ebs-avatar:hover .pen,.ebs-avatar:focus-visible .pen{opacity:1}
.ebs-avatar:hover .ini,.ebs-avatar:focus-visible .ini{opacity:0}
.ebs-tip{position:relative}
.ebs-tip::after{content:attr(data-tip);position:absolute;bottom:calc(100% + .5rem);inset-inline-start:50%;transform:translateX(-50%);background:var(--foreground);color:var(--background);font-size:.6875rem;font-weight:400;line-height:1;padding:.4375rem .625rem;border-radius:calc(var(--radius) - .25rem);white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .12s;z-index:5}
.ebs-tip:dir(rtl)::after{transform:translateX(50%)}
.ebs-tip:hover::after,.ebs-tip:focus-visible::after{opacity:1}
.ebs-account{display:flex;flex-wrap:nowrap;align-items:center;gap:1rem;padding:.75rem 1rem}
.ebs-account>.ebs-name{flex:1 1 12rem;min-width:0;display:flex;flex-direction:column;gap:.125rem}
.ebs-ellipsis{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ebs-bar{height:.5rem;border-radius:.25rem;background:var(--muted)}
.ebs-bar>div{height:.5rem;border-radius:.25rem}
.ebs-dialog{font-size:.8125rem}
.ebs-note{display:flex;gap:.625rem;border-radius:var(--radius);padding:.625rem .75rem;font-size:.75rem;line-height:1.5}
.ebs-swatch{width:2.75rem;height:2.75rem;border-radius:50%;border:0;cursor:pointer}
.ebs-swatch[aria-pressed=true]{box-shadow:0 0 0 2px var(--background),0 0 0 4px var(--foreground)}
.ebs-table-row{border-bottom:1px solid var(--border)}
.ebs-table-head,.ebs-entry{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem;padding:.75rem 1rem}
.ebs-pre{margin:0;border:1px solid var(--input);background:var(--background);border-radius:var(--radius);padding:.875rem;font-size:.75rem;line-height:1.6;white-space:pre-wrap;word-break:break-word}
.ebs-tabs{display:flex;flex-wrap:wrap;gap:.5rem}
.ebs-tab{min-height:2.75rem;padding:0 1rem;border-radius:var(--button-radius);border:1px solid var(--button-outline-border);background-color:var(--button-outline-bg);background-image:var(--button-outline-image);box-shadow:var(--button-outline-shadow);font-size:.75rem;cursor:pointer}
.ebs-tab[aria-selected=false]:hover{background-color:var(--button-outline-hover-bg)}
.ebs-switch{flex:none;position:relative;width:var(--switch-width);height:var(--switch-height);border-radius:9999px;border:2px solid transparent;padding:0;cursor:pointer;background:var(--switch-off);transition:background-color .12s}
.ebs-switch[aria-checked=true]{background:var(--switch-on)}
.ebs-switch::after{content:'';position:absolute;top:50%;inset-inline-start:0;width:var(--switch-thumb-size);height:var(--switch-thumb-size);transform:translateY(-50%);border-radius:50%;background:var(--switch-thumb);box-shadow:var(--switch-thumb-shadow);transition:inset-inline-start .12s}
.ebs-switch[aria-checked=true]::after{inset-inline-start:calc(var(--switch-width) - var(--switch-thumb-size) - .25rem)}
.ebs-flow::before{content:'→'}
.ebs-flow:dir(rtl)::before{content:'←'}
@media (max-width:720px){.ebs{padding:1rem}.ebs-account{flex-wrap:wrap}}
`;
