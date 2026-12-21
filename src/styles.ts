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
.ebs-card,.ebs-panel{border:1px solid var(--card-border);background:var(--card);color:var(--card-foreground);border-radius:var(--card-radius);box-shadow:var(--card-shadow)}
.ebs-card{padding:1.25rem;display:flex;flex-direction:column;gap:.875rem}
.ebs-card-strong{border-color:var(--foreground)}
.ebs-btn{min-height:2.75rem;padding:0 1.125rem;border-radius:var(--button-radius);border:1px solid var(--button-outline-border);background-color:var(--button-outline-bg);background-image:var(--button-outline-image);box-shadow:var(--button-outline-shadow);font-size:.8125rem;cursor:pointer}
.ebs-btn:enabled:hover{background-color:var(--button-outline-hover-bg)}
.ebs-btn:disabled{opacity:.5;cursor:default}
.ebs-btn-primary,.ebs-tab[aria-selected=true]{background-color:var(--primary);background-image:var(--button-image);border-color:var(--button-border);box-shadow:var(--button-shadow);color:var(--primary-foreground) !important;font-weight:var(--button-weight)}
.ebs-btn-primary:enabled:hover,.ebs-tab[aria-selected=true]:hover{background-color:color-mix(in oklab,var(--primary) 90%,transparent)}
.ebs-btn-primary:disabled{background-image:none;box-shadow:none}
.ebs-btn-danger{border-color:var(--destructive);background:transparent;color:var(--destructive-subtle-foreground)}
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
.dark .ebs-mark .disc{fill:var(--bank-fill-dark)}
.dark .ebs-mark .ini{fill:var(--bank-ink-dark)}
.ebs-ellipsis{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ebs-dialog{font-size:.8125rem}
.ebs-note{display:flex;gap:.625rem;border-radius:var(--radius);padding:.625rem .75rem;font-size:.75rem;line-height:1.5}
.ebs-swatches{display:flex;flex-wrap:nowrap;gap:.5rem;padding:.25rem}
.ebs-swatch{flex:none;width:1.5rem;height:1.5rem;border-radius:50%;border:0;padding:0;cursor:pointer}
@media (min-width:768px){.ebs-dialog.ebs-dialog-wide{max-width:40rem}}
.ebs-mono{font-family:var(--font-mono,ui-monospace,monospace);font-size:.75rem;line-height:1.125rem}
.ebs-bkl{list-style:none;margin:0;padding:0;border:1px solid var(--border);border-radius:var(--radius)}
.ebs-bkl>li{display:flex;flex-wrap:wrap;align-items:center;gap:.375rem .75rem;min-block-size:3.25rem;padding:.5rem .75rem}
.ebs-bkl>li+li{border-block-start:1px solid var(--border)}
.ebs-bkl-t{flex:1 1 8.5rem;min-width:0;display:grid;overflow-wrap:anywhere}
.ebs-bkl-t>.ebs-mono{color:var(--muted-foreground)}
.ebs-bkl-e{display:inline-flex;align-items:center;gap:.5rem;margin-inline-start:auto;overflow-wrap:anywhere}
.ebs-bkl .ebs-ib{flex:none;width:2.25rem;min-height:2.25rem;padding:0}
.ebs-list{margin:0;padding-inline-start:1.25rem;display:flex;flex-direction:column;gap:.25rem;list-style:disc}
.ebs-list>li::marker{color:var(--muted-foreground)}
.ebs-select{min-height:2.75rem}
.ebs-menu{width:var(--anchor-width);min-width:0}
.ebs-menu [data-slot=select-item]{overflow-wrap:anywhere;white-space:normal}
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
.ebs.ebs-flush{padding:0;max-width:none}
.ebs-ov{container:ebs-page/inline-size;font-size:.875rem;line-height:1.25rem}
.ebs-ov-wrap{display:flex;flex-direction:column;gap:1rem;max-width:67rem;margin-inline:auto;padding:1.5rem 1.5rem 3rem}
.ebs-ov h2,.ebs-ov p{margin:0}
.ebs-ov .ebs-btn,.ebs-bkl .ebs-btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;font-size:.875rem;font-weight:500;line-height:1.25rem;white-space:nowrap;transition:background-color .15s,color .15s}
.ebs-ov .ebs-btn svg,.ebs-bkl .ebs-btn svg{flex:none;width:1rem;height:1rem}
.ebs-btn-sm{min-height:2.25rem;padding:0 1rem}
.ebs-btn-xs{min-height:2rem;padding:0 .625rem}
.ebs-btn-ghost{border-color:transparent;background:transparent;background-image:none;box-shadow:none}
.ebs-btn-ghost:enabled:hover{background-color:var(--accent);color:var(--accent-foreground)}
.ebs-ov .ebs-ib{width:2rem;min-height:2rem;height:2rem;padding:0}
.ebs-ov .ebs-ib,.ebs-bkl .ebs-ib{color:var(--muted-foreground)}
.ebs-ov .ebs-ib:enabled:hover,.ebs-bkl .ebs-ib:enabled:hover{color:var(--accent-foreground)}
.ebs-ov .ebs-ib.ebs-spinning{color:var(--foreground)}
.ebs-spin{animation:ebs-rot .9s linear infinite}
.ebs-ov-head{display:flex;align-items:center;justify-content:space-between;gap:.75rem 1rem}
.ebs-ov-head h1{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:normal}
.ebs-ov-actions{display:flex;flex:none;align-items:center;gap:.5rem}
.ebs-ops{gap:.375rem}
.ebs-band{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;min-height:3rem;padding-block:.375rem;padding-inline:1rem .5rem}
.ebs-band-ic{position:relative;flex:none;width:1.25rem;height:1.25rem}
.ebs-band-ic svg{position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity .3s ease}
.ebs-band-ic svg.on{opacity:1}
.ebs-band-ic .ok{color:var(--success)}
.ebs-band-ic .warn{color:var(--warning)}
.ebs-band-ic .bad{color:var(--destructive)}
.ebs-band-ic .busy,.ebs-band-ic .none{color:var(--muted-foreground)}
.ebs-band-m{display:flex;flex:1 1 14rem;flex-wrap:wrap;align-items:baseline;gap:0 .625rem;min-width:0}
.ebs-band-m strong{font-weight:600}
.ebs-band-m span{color:var(--muted-foreground)}
.ebs-auto{display:inline-flex;align-items:center;gap:.5rem;margin-inline-end:.25rem;color:var(--muted-foreground);font-size:.8125rem}
.ebs-led{flex:none;width:.5rem;height:.5rem;border:1.5px solid var(--success);border-radius:9999px;background-color:var(--success);transition:background-color .2s,border-color .2s}
.ebs-auto.off .ebs-led{border-color:var(--muted-foreground);background-color:transparent}
.ebs-band.fail{padding-block:.625rem;border-color:color-mix(in oklab,var(--destructive-subtle-foreground) 12%,transparent);background-color:color-mix(in oklab,var(--destructive-subtle) 60%,var(--card));color:var(--destructive-subtle-foreground)}
.ebs-band.fail .ebs-band-m{flex-direction:column;align-items:flex-start}
.ebs-band.fail .ebs-band-m span{color:inherit}
.ebs-band.fail .ebs-band-m>span:not(.ebs-det){opacity:.9}
.ebs-det{display:flex;flex-wrap:wrap;align-items:baseline;gap:.125rem .625rem}
.ebs-det .ebs-link{padding-inline:0;color:inherit}
.ebs-api{padding:.125rem .375rem;border-radius:calc(var(--radius) - .25rem);background-color:color-mix(in oklab,currentColor 10%,transparent);font-family:var(--font-mono);font-size:.75rem;overflow-wrap:anywhere}
.ebs-ov-grid{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:1rem}
.ebs-ov-col{display:flex;flex-direction:column;gap:1rem;min-width:0}
.ebs-pending-note{display:flex;align-items:flex-start;gap:.625rem;overflow-wrap:anywhere}
.ebs-pending-icon{flex:none;width:1.125rem;height:1.125rem;margin-block-start:.125rem;color:var(--muted-foreground)}
.ebs-pending-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.5rem}
.ebs-bank{container:ebs-bank/inline-size;overflow:hidden}
.ebs-bank-head{display:flex;align-items:center;gap:.75rem;padding:.875rem 1rem}
.ebs-bank-badge{flex:none;width:2.25rem;height:2.25rem;padding:0;border:0;border-radius:9999px;background:none;cursor:pointer}
.ebs-bank-badge .ebs-mark{width:100%;height:100%;border-radius:9999px;transition:box-shadow .15s ease}
.ebs-bank-badge:hover .ebs-mark{box-shadow:0 0 0 2px var(--card),0 0 0 3.5px var(--bank-ink)}
.dark .ebs-bank-badge:hover .ebs-mark{box-shadow:0 0 0 2px var(--card),0 0 0 3.5px var(--bank-ink-dark)}
.ebs-bank-badge:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs-bank-t{flex:1;min-width:0}
.ebs-bank-t h2,.ebs-ph h2{font-size:.9375rem;line-height:1.25rem;font-weight:600}
.ebs-bank-t p{color:var(--muted-foreground);font-size:.8125rem}
.ebs-rows{margin:0;padding:0;list-style:none}
.ebs-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 1rem;min-height:3.5rem;padding:.625rem 1rem;border-block-start:1px solid var(--border)}
.ebs-line.warn{background-color:color-mix(in oklab,var(--warning) 10%,transparent)}
.ebs-line.bad{background-color:color-mix(in oklab,var(--destructive) 8%,transparent)}
.ebs-line-l{display:flex;flex:1 1 12rem;align-items:center;gap:.625rem;min-width:0}
.ebs-line-l>div{display:flex;flex-direction:column;align-items:flex-start;min-width:0;overflow-wrap:anywhere}
.ebs-line-l strong{font-weight:500}
.ebs-line-l span{color:var(--muted-foreground);font-size:.8125rem}
.ebs-line-r{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:.375rem .75rem;margin-inline-start:auto}
.ebs-wi{flex:none;width:1.125rem;height:1.125rem;color:var(--warning)}
.ebs-line.bad .ebs-wi{color:var(--destructive)}
.ebs-consent>.ebs-line-l{flex:0 0 auto;max-width:100%}
.ebs-consent>.ebs-line-r{flex:1 0 auto;flex-wrap:nowrap;justify-content:flex-end}
.ebs-days{display:grid;flex:1 1 0;justify-items:end;gap:.25rem;min-width:7.5rem;max-width:38cqi}
.ebs-days b{font-weight:500}
.ebs-gauge{display:block;width:100%;height:.375rem;overflow:hidden;border-radius:9999px;background-color:color-mix(in oklab,var(--foreground) 12%,transparent)}
.ebs-gauge>span{display:block;height:100%;border-radius:inherit;background-color:var(--success);transition:width .3s ease}
.ebs-gauge.warn>span{min-width:.375rem;background-color:var(--warning)}
.ebs-gauge.out>span{width:0}
.ebs-link{padding:.25rem .125rem;border:0;background:none;color:var(--muted-foreground);font:inherit;font-size:.8125rem;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.ebs-link:hover{color:var(--foreground)}
.ebs-renew{margin:-.375rem;padding:.625rem .5rem;font-size:.75rem;line-height:1rem}
.ebs-acct{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;grid-template-areas:"l cnt tags act";gap:.25rem .75rem}
.ebs-acct>.ebs-line-l{grid-area:l}
.ebs-cnt{grid-area:cnt;color:var(--muted-foreground);font-size:.8125rem;white-space:nowrap}
.ebs-cnt.flash{color:var(--foreground);font-weight:500;animation:ebs-fade .25s ease-out}
.ebs-cnt.back{animation:ebs-fade .25s ease-out}
.ebs-tags{grid-area:tags;display:flex;flex-wrap:wrap;align-items:center;gap:.375rem .5rem}
.ebs-last{grid-area:last;justify-self:end;color:var(--muted-foreground);font-size:.75rem;line-height:1rem;white-space:nowrap}
.ebs-act{grid-area:act;display:flex;align-items:center;justify-content:flex-end;gap:.25rem;margin-inline-end:-.375rem}
.ebs-badge{display:inline-flex;align-items:center;gap:.25rem;white-space:nowrap;padding:.125rem .5rem;border:1px solid transparent;border-radius:var(--badge-radius);font-size:.75rem;line-height:1rem;font-weight:500}
.ebs-badge svg{flex:none;width:.75rem;height:.75rem}
.ebs-badge.warn{background-color:var(--warning-subtle);color:var(--warning-subtle-foreground)}
.ebs-badge.plain{border-color:var(--border);color:var(--foreground)}
.ebs-badge.bank{background-color:var(--bank-fill);color:var(--bank-text)}
.dark .ebs-badge.bank{background-color:var(--bank-fill-dark);color:var(--bank-text-dark)}
.ebs-add{display:flex;align-items:center;justify-content:center;gap:.375rem;width:100%;min-height:2.75rem;border:1px dashed var(--border);border-radius:var(--card-radius);background:none;color:var(--muted-foreground);font:inherit;cursor:pointer}
.ebs-add:hover{color:var(--foreground)}
.ebs-add svg{flex:none;width:1rem;height:1rem}
.ebs-ph{display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.875rem 1rem .625rem}
.ebs-pad{padding:0 1rem .875rem}
.ebs-seg{display:flex;gap:.25rem;padding:.125rem;border-radius:var(--segmented-radius);background-color:var(--muted);transition:opacity .2s ease}
.ebs-seg.off{opacity:.5}
.ebs-seg button{flex:1;height:2rem;padding:0 .5rem;border:0;border-radius:var(--segmented-radius);background:transparent;color:color-mix(in oklab,var(--foreground) 90%,transparent);font:inherit;font-weight:500;cursor:pointer}
.ebs-seg button[aria-pressed=true]{background-color:var(--segmented-thumb);background-image:var(--segmented-thumb-image);box-shadow:var(--segmented-thumb-shadow);color:var(--foreground)}
.ebs-seg button:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}
.ebs-ov .ebs-pnote{margin-block-start:.5rem;color:var(--muted-foreground);font-size:.75rem;line-height:1.125rem}
.ebs-pnote.paused{color:var(--foreground);font-weight:500}
.ebs-hist{margin:0;padding:0;list-style:none}
.ebs-hist li{display:grid;grid-template-columns:.875rem minmax(0,1fr);gap:0 .5rem;overflow:hidden;padding:.4375rem 1rem}
.ebs-hdot{justify-self:center;width:.5rem;height:.5rem;margin-block-start:.375rem;border-radius:9999px;background-color:var(--success)}
.ebs-hist .bad .ebs-hdot{background-color:var(--destructive)}
.ebs-hist .info .ebs-hdot{background-color:var(--muted-foreground)}
.ebs-hist-h{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:0 .5rem}
.ebs-hist-h strong{font-size:.8125rem;font-weight:500}
.ebs-when{color:var(--muted-foreground);font-size:.75rem;white-space:nowrap}
.ebs-hist-d{color:var(--muted-foreground);font-size:.8125rem;overflow-wrap:anywhere;white-space:pre-line}
.ebs-hist .in{animation:ebs-in .4s cubic-bezier(.2,0,0,1) backwards}
.ebs-hist .out{animation:ebs-out .4s cubic-bezier(.2,0,0,1) forwards}
.ebs-hist .more{animation:ebs-fade .22s ease-out both}
.ebs-all{margin:.25rem .5rem .625rem}
.ebs-ov .ebs-histnote{margin:-.375rem 1rem .75rem;color:var(--muted-foreground);font-size:.75rem}
.ebs-histnone{padding:0 1rem 1rem;color:var(--muted-foreground);font-size:.8125rem}
.ebs-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem;padding:2rem;text-align:center;text-wrap:balance}
.ebs-empty-media{display:flex;align-items:center;justify-content:center;width:5rem;height:5rem;margin-block-end:.5rem;border-radius:9999px;background-color:var(--muted);color:var(--foreground)}
.ebs-empty-media svg{width:2.5rem;height:2.5rem}
.ebs-empty h2{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-.025em}
.ebs-empty p{max-width:24rem;color:var(--muted-foreground);line-height:1.625}
.ebs-lbl{white-space:nowrap}
.ebs-sentence{display:inline-block;max-width:100%}
@keyframes ebs-rot{to{transform:rotate(360deg)}}
@keyframes ebs-fade{from{opacity:0}}
@keyframes ebs-in{from{max-height:0;padding-block:0;opacity:0;transform:translateY(-.5rem)}to{max-height:7rem;opacity:1;transform:none}}
@keyframes ebs-out{from{max-height:7rem;opacity:1}to{max-height:0;padding-block:0;opacity:0}}
@container ebs-page (width>34rem){
.ebs-acct.has-last{position:relative;align-items:baseline;row-gap:.125rem;grid-template-areas:"n cnt tags act" "s last tags act" "d d tags act"}
.ebs-acct.has-last>.ebs-line-l,.ebs-acct.has-last>.ebs-line-l>div{display:contents}
.ebs-acct.has-last strong{grid-area:n;min-width:0}
.ebs-acct.has-last .ebs-line-l>div>span:not(.ebs-det){grid-area:s;min-width:0}
.ebs-acct.has-last .ebs-det{grid-area:d}
.ebs-acct.has-last .ebs-cnt{justify-self:end}
.ebs-acct.has-last .ebs-tags,.ebs-acct.has-last .ebs-act{align-self:center}
.ebs-acct.has-last.bad{padding-inline-start:2.75rem}
.ebs-acct.has-last .ebs-wi{position:absolute;inset-block:0;inset-inline-start:1rem;margin-block:auto}
}
@container ebs-page (min-width:48rem){.ebs-ov-grid{grid-template-columns:minmax(0,1fr) 18rem}}
@container ebs-page (min-width:80rem){
.ebs-ov-wrap{max-width:none;padding-inline:2.5rem}
.ebs-ov-grid{grid-template-columns:minmax(0,1fr) 22rem;gap:1.5rem}
.ebs-ov-banks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
.ebs-ov-banks.ebs-n1{grid-template-columns:minmax(0,1fr)}
.ebs-ov-banks>.ebs-empty,.ebs-ov-banks>.ebs-pending{grid-column:1/-1}
.ebs-ov-banks:not(.ebs-n1)>.ebs-add{align-self:stretch;min-height:5.5rem}
}
@container ebs-page (width>34rem){@container ebs-bank (max-width:43rem){
.ebs-acct{grid-template-columns:minmax(min(8rem,100%),1fr) auto auto;grid-template-areas:"l cnt act" "tags tags tags"}
.ebs-cnt,.ebs-last{white-space:normal;text-align:end}
.ebs-acct.has-last{grid-template-areas:"n cnt act" "s last act" "d d act" "tags tags tags"}
.ebs-acct.has-last .ebs-tags{align-self:auto}
.ebs-tags{margin-block:.125rem .25rem}
}}
@container ebs-page (min-width:110rem){.ebs-ov-grid{grid-template-columns:minmax(0,1fr) 26rem}}
@container ebs-page (min-width:120rem){.ebs-ov-banks:not(.ebs-n1){grid-template-columns:repeat(3,minmax(0,1fr))}}
@container ebs-page (min-width:160rem){.ebs-ov-banks:not(.ebs-n1){grid-template-columns:repeat(4,minmax(0,1fr))}}
@container ebs-page (max-width:34rem){
.ebs-ov-wrap{padding:1rem 1rem 2rem}
.ebs-ov .ebs-ops{width:2.5rem;padding-inline:0}
.ebs-lbl{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.ebs-band{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;gap:.375rem .625rem;padding:.75rem}
.ebs-band-m{flex-direction:column;align-items:flex-start}
.ebs-auto{grid-column:2}
.ebs-ov .ebs-band-btn{grid-column:1/-1;width:100%;min-height:2.75rem;margin-block-start:.25rem}
.ebs-acct{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"l act" "cnt act" "tags tags";row-gap:.125rem}
.ebs-acct.has-last{grid-template-areas:"l act" "cnt act" "last act" "tags tags"}
.ebs-cnt,.ebs-last{justify-self:start;white-space:normal}
.ebs-tags{margin-block-start:.25rem}
.ebs-consent>.ebs-line-l{flex-basis:100%}
.ebs-consent>.ebs-line-r{flex:3 1 15rem}
.ebs-days{flex:1 1 9rem;max-width:16rem}
.ebs-renew{margin-block:-.625rem;padding-block:.875rem}
}
@media (prefers-reduced-motion:reduce){
.ebs-spin{animation:none}
.ebs-band-ic svg,.ebs-led,.ebs-seg{transition-duration:.2s}
.ebs-gauge>span{transition:none}
.ebs-cnt.flash,.ebs-cnt.back{animation-duration:.2s}
.ebs-hist .in,.ebs-hist .more{animation:ebs-fade .2s ease-out backwards}
.ebs-hist .out{display:none}
}
.ebs-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ebs-af{container:ebs-page/inline-size;font-size:.875rem;line-height:1.25rem}
.ebs-af-wrap{display:flex;flex-direction:column;gap:1.5rem;max-width:67rem;margin-inline:auto;padding:1rem 1rem 2rem}
.ebs-af h2,.ebs-af p{margin:0}
.ebs-af .ebs-btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;font-size:.875rem;font-weight:500;line-height:1.25rem}
.ebs-af-head{display:flex;align-items:center;gap:.75rem}
.ebs-af-head>div{min-width:0}
.ebs-af-head h1{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:normal;overflow-wrap:anywhere}
.ebs-af-head p{font-size:.8125rem}
.ebs-af .ebs-ib{flex:none;width:2.25rem;min-height:2.25rem;height:2.25rem;padding:0;color:var(--muted-foreground)}
.ebs-af .ebs-ib:enabled:hover{color:var(--accent-foreground)}
.ebs-af .ebs-ib svg{width:1.125rem;height:1.125rem}
.ebs-back svg:dir(rtl){transform:scaleX(-1)}
.ebs-af-body{display:flex;flex-direction:column;gap:1rem;width:100%;max-width:46rem;margin-inline:auto}
.ebs-af-card h2{font-size:1.0625rem;line-height:1.5rem;font-weight:600;overflow-wrap:anywhere}
.ebs-af-card p{overflow-wrap:anywhere}
.ebs-af-fields{display:grid;grid-template-columns:minmax(0,14rem) minmax(0,1fr);align-items:end;gap:.75rem}
.ebs-af-fields input[type=search]{appearance:none}
.ebs-bx{height:17.5rem;overflow:auto;border:1px solid var(--border);border-radius:var(--control-radius)}
.ebs-bx-msg{display:flex;align-items:center;justify-content:center}
.ebs-bx-grow{height:auto;min-height:17.5rem;overflow:visible}
.ebs-bx-state{display:flex;flex-direction:column;align-items:center;gap:.5rem;max-width:32rem;padding:1.5rem;text-align:center;overflow-wrap:anywhere}
.ebs-bx-state>span{color:var(--muted-foreground)}
.ebs-bx-state>svg{width:1.5rem;height:1.5rem;color:var(--muted-foreground)}
.ebs-bx-list{display:grid;grid-template-columns:minmax(0,1fr);gap:.125rem;min-width:0;margin:0;padding:.375rem;border:0}
.ebs-bx-bank{position:relative;display:flex;align-items:center;gap:.625rem;min-height:2.75rem;padding:.375rem .625rem;border-radius:var(--control-radius);cursor:pointer}
.ebs-bx-bank:hover{background-color:var(--accent)}
.ebs-bx-bank:has(:checked){background-color:var(--accent);box-shadow:inset 0 0 0 1.5px var(--foreground)}
.ebs-bx-bank:has(:focus-visible){outline:2px solid var(--ring);outline-offset:-2px}
.ebs-bx-who{display:flex;flex:1;flex-wrap:wrap;align-items:center;gap:.125rem .625rem;min-width:0}
.ebs-bx-name{flex:1 1 7rem;min-width:0;overflow-wrap:anywhere}
.ebs-bx-days{flex:none;color:var(--muted-foreground);font-size:.75rem}
.ebs-af-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.5rem}
.ebs-af-actions svg{flex:none;width:1rem;height:1rem}
.ebs-af-wait{display:flex;align-items:flex-start;gap:.75rem}
.ebs-af-wheel{flex:none;width:1.5rem;height:1.5rem;margin-block-start:.125rem;color:var(--muted-foreground)}
.ebs-af-fold{width:100%;gap:.5rem;margin-block-start:.25rem}
.ebs-steps{display:flex;flex-direction:column;gap:.75rem;margin:0;padding:0;list-style:none;counter-reset:ebs-step}
.ebs-steps>li{display:flex;gap:.75rem;align-items:flex-start;counter-increment:ebs-step}
.ebs-steps>li::before{content:counter(ebs-step);display:flex;align-items:center;justify-content:center;flex:none;width:1.5rem;height:1.5rem;border-radius:9999px;background-color:var(--muted);font-size:.75rem;font-weight:600}
.ebs-found{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.ebs-found-row{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"who" "menu" "date" "more";gap:.625rem 1rem;padding-block:.875rem;border-block-start:1px solid var(--border)}
.ebs-found-row:first-child{padding-block-start:0;border-block-start:0}
.ebs-found-who{grid-area:who;display:flex;align-items:center;gap:.625rem;min-width:0}
.ebs-found-who>div{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.ebs-found-who strong{font-weight:500}
.ebs-found-menu{grid-area:menu;min-width:0}
.ebs-found-date{grid-area:date;min-width:0}
.ebs-found-more{grid-area:more;min-width:0}
@container ebs-page (width>40rem){.ebs-af-wrap{padding:1.5rem 1.5rem 3rem}}
@container ebs-page (max-width:34rem){
.ebs-af-fields{grid-template-columns:minmax(0,1fr)}
.ebs-af-actions>.ebs-btn{flex:1 1 auto}
}
@container ebs-page (width>34rem){.ebs-found-row.dated{grid-template-columns:minmax(0,1fr) 10.5rem;grid-template-areas:"who who" "menu date" "more more"}}
@container ebs-page (min-width:48rem){
.ebs-found-row,.ebs-found-row.dated{grid-template-columns:minmax(0,1fr) 16rem 10.5rem;grid-template-areas:"who menu date" "more more more";align-items:end}
.ebs-found-who{align-self:center}
}
@container ebs-page (min-width:80rem){
.ebs-af-wrap{max-width:64rem;padding-inline:0}
.ebs-af-body{max-width:none}
.ebs-bx-list{grid-template-columns:repeat(auto-fill,minmax(17rem,1fr))}
.ebs-found-row,.ebs-found-row.dated{grid-template-columns:minmax(0,1fr) 10.5rem 16rem;grid-template-areas:"who date menu" "more more more"}
}
.ebs-copyrow{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.5rem;min-width:0}
.ebs-copyrow>.ebs-input{flex:1 1 11rem;min-width:0}
.ebs-copyrow>.ebs-btn{flex:none}
.ebs-input.ebs-url{padding-block:.75rem;font-family:var(--font-mono);line-height:1.25rem;overflow-wrap:anywhere;user-select:all}
.ebs-break{overflow-wrap:anywhere}
.ebs-focus:focus{outline:none}
.ebs-input[aria-invalid=true],.ebs-textarea[aria-invalid=true]{border-color:var(--destructive)}
.ebs-set h3{margin:0;font-size:.875rem;line-height:1.25rem;font-weight:600}
.ebs-set .ebs-btn svg{flex:none;width:1rem;height:1rem}
.ebs-set .ebs-link{display:inline-flex;align-items:center;gap:.25rem}
.ebs-set .ebs-link svg{flex:none;width:.875rem;height:.875rem}
.ebs-set .ebs-link:disabled{opacity:.5;cursor:default}
.ebs-set .ebs-btn-sm{min-height:2.5rem}
.ebs-set .ebs-af-wrap{gap:1rem}
.ebs-two{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:1rem}
.ebs-lcard{overflow:hidden}
.ebs-lcard>*+*,.ebs-focus>*+*{border-block-start:1px solid var(--border)}
.ebs-lcard h2{font-size:.9375rem;line-height:1.25rem;font-weight:600}
.ebs-lcard>.ebs-note{margin:0;border-radius:0;padding:.875rem 1.5rem}
.ebs-lrow{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;padding:.875rem 1.5rem}
.ebs-lpad{padding:1rem 1.5rem}
.ebs-lgrow{flex:1;min-width:0;overflow-wrap:anywhere}
.ebs-lrow>.ebs-link{margin-block:-.5rem;padding-block:.5rem}
.ebs-app{display:flex;flex-direction:column;flex-basis:9rem}
.ebs-app strong,.ebs-lctl strong,.ebs-drop strong{font-weight:600}
.ebs-bub{display:flex;align-items:center;justify-content:center;flex:none;width:2.5rem;height:2.5rem;border-radius:var(--button-radius);background-color:var(--muted)}
.ebs-bub svg{width:1.25rem;height:1.25rem}
.ebs-tick,.ebs-untick{flex:none;width:1rem;height:1rem;color:var(--success)}
.ebs-untick{color:var(--muted-foreground)}
.ebs-set[data-busy] .ebs-tick{color:var(--muted-foreground);opacity:.45}
.ebs-set[data-answered] .ebs-tick{animation:ebs-tick .18s cubic-bezier(.2,.8,.2,1) backwards}
.ebs-set[data-answered] .ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.11s}
.ebs-set[data-answered] .ebs-lrow+.ebs-lrow+.ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.22s}
.ebs-set[data-answered] .ebs-lctl,.ebs-lctl.boxed{animation:ebs-fade .24s ease-out backwards}
.ebs-lctl{display:flex;flex-direction:column;gap:.75rem;padding:.875rem 1.5rem}
.ebs-lctl.warn{background-color:color-mix(in oklab,var(--warning-subtle) 60%,transparent);color:var(--warning-subtle-foreground)}
.ebs-lctl.bad{background-color:color-mix(in oklab,var(--destructive-subtle) 60%,transparent);color:var(--destructive-subtle-foreground)}
.ebs-lctl.boxed{padding:.75rem;border-radius:var(--radius)}
.ebs-lctl-m{display:flex;align-items:flex-start;gap:.75rem;overflow-wrap:anywhere}
.ebs-lctl-m>svg{flex:none;width:1.25rem;height:1.25rem}
.ebs-lctl-m>div{flex:1;min-width:0}
.ebs-lctl-a{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .875rem}
.ebs-lctl-a .ebs-btn{color:var(--foreground)}
.ebs-lctl .ebs-link,.ebs-lctl .ebs-list>li::marker{color:inherit}
.ebs-kform{display:flex;flex-direction:column;gap:.875rem}
.ebs-field-l{font-size:.8125rem;font-weight:500}
.ebs-seg.ebs-way{align-self:flex-start;max-width:100%}
.ebs-way button{flex:1 1 auto;height:auto;min-height:2rem;padding-inline:.875rem}
.ebs-kform .ebs-textarea{min-height:7rem;resize:vertical}
.ebs-drop{position:relative;display:flex;flex-direction:column;align-items:center;gap:.375rem;padding:1.5rem;border:1px dashed color-mix(in oklab,var(--muted-foreground) 60%,transparent);border-radius:var(--radius);background-color:var(--input-bg);text-align:center;overflow-wrap:anywhere;cursor:pointer}
.dark .ebs-drop{background-color:color-mix(in oklab,var(--input) 30%,transparent)}
.ebs-drop>*{max-width:100%}
.ebs-drop>svg{width:1.25rem;height:1.25rem}
.ebs-drop:hover,.ebs-drop.over{background-color:var(--accent)}
.ebs-drop.over{border-style:solid;border-color:var(--ring)}
.ebs-drop:has(:focus-visible){outline:2px solid var(--ring);outline-offset:2px}
.ebs-drop:has(:disabled){opacity:.5;cursor:default}
.ebs-how-toggle,.ebs-adv-toggle{display:flex;align-items:center;border:0;background:none;font:inherit;text-align:start}
.ebs-how-toggle{gap:.5rem;width:100%;min-height:2.75rem;padding:.75rem 1.5rem;color:var(--muted-foreground);font-size:.8125rem;font-weight:500;cursor:pointer}
.ebs-how-toggle:hover{color:var(--foreground)}
.ebs-how-toggle:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}
.ebs-caret{flex:none;width:1rem;height:1rem;color:var(--muted-foreground);transition:rotate .2s ease}
.ebs-caret:dir(rtl){transform:scaleX(-1)}
[aria-expanded=true]>.ebs-caret{rotate:90deg}
[aria-expanded=true]>.ebs-caret:dir(rtl){rotate:-90deg}
.ebs-how-body{gap:1rem;padding:.25rem 1.5rem 1rem;animation:ebs-slide .22s ease-out backwards}
.ebs-deep{display:flex;flex-direction:column;gap:.375rem;padding:.75rem;border-radius:var(--radius);background-color:color-mix(in oklab,var(--muted) 60%,transparent)}
.ebs-adv{border:1px solid var(--border);border-radius:var(--card-radius)}
.ebs-adv-head{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;padding-block:.625rem;padding-inline:1rem .75rem}
.ebs-adv-toggle{flex:1 1 16rem;gap:.625rem;min-width:0;padding:.25rem 0}
button.ebs-adv-toggle{cursor:pointer}
.ebs-adv-toggle:focus-visible{outline:2px solid var(--ring);outline-offset:2px;border-radius:var(--radius)}
.ebs-adv-t{display:flex;flex-direction:column;min-width:0}
.ebs-adv-t strong{font-weight:500}
.ebs-adv-t span,.ebs-badge.ebs-adv-tag{color:var(--muted-foreground)}
.ebs-adv-t span{font-size:.8125rem}
.ebs-adv-body{display:flex;flex-direction:column;gap:1rem;padding:1rem;border-block-start:1px solid var(--border);animation:ebs-slide .22s ease-out backwards}
.ebs-rg{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:1.25rem 1.5rem}
.ebs-rules{display:flex;flex-direction:column;gap:.5rem;min-width:0}
.ebs-rule{display:grid;grid-template-columns:1.25rem minmax(0,1fr) minmax(0,1fr) 2.25rem;align-items:center;gap:.5rem}
.ebs-rule.head{color:var(--muted-foreground);font-size:.75rem;line-height:1rem;font-weight:500}
.ebs-rule .ebs-input{min-height:2.25rem}
.ebs-rule-n{color:var(--muted-foreground);font-size:.75rem;text-align:center;font-variant-numeric:tabular-nums}
.ebs-rule-e{grid-column:2/-1}
.ebs-rules-foot{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;padding-block-start:.25rem}
.ebs-rules-foot>span{flex:1 1 14rem}
.ebs-prev{display:flex;flex-direction:column;gap:.5rem;min-width:0;padding:.75rem .875rem;border-radius:var(--radius);background-color:color-mix(in oklab,var(--muted) 60%,transparent)}
.ebs-set .ebs-prev h3{color:var(--muted-foreground);font-size:.75rem;line-height:1rem;font-weight:500}
.ebs-prev ul{display:flex;flex-direction:column;gap:.5rem;margin:0;padding:0;list-style:none}
.ebs-prev li{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.ebs-prev-b{display:flex;align-items:flex-start;gap:.375rem;font-weight:500}
.ebs-prev-b svg{flex:none;width:.875rem;height:.875rem;margin-block-start:.1875rem;color:var(--muted-foreground)}
.ebs-prev-b svg:dir(rtl){transform:scaleX(-1)}
.ebs-prev-b>span{min-width:0}
.ebs-prev .same .ebs-prev-b{color:var(--muted-foreground);font-weight:400}
.ebs-adv-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem 1.5rem}
.ebs-adv-foot>p{flex:1 1 20rem;max-width:40rem}
@keyframes ebs-slide{from{opacity:0;transform:translateY(-.375rem)}}
@keyframes ebs-tick{from{opacity:0;transform:scale(.5)}}
@container ebs-page (max-width:34rem){
.ebs-lrow,.ebs-lpad,.ebs-lctl:not(.boxed),.ebs-lcard>.ebs-note,.ebs-how-toggle,.ebs-how-body{padding-inline:1rem}
.ebs-adv-tag{display:none}
.ebs-rule{grid-template-columns:1.25rem minmax(0,1fr) 2.25rem;grid-template-areas:"n f x" ". r ." ". e e";gap:.375rem .5rem;padding-block-end:.5rem}
.ebs-rule-n{grid-area:n}
.ebs-rule-f{grid-area:f}
.ebs-rule-r{grid-area:r}
.ebs-rule-x{grid-area:x}
.ebs-rule-e{grid-area:e}
.ebs-rule.head{display:none}
.ebs-adv-foot>.ebs-btn{width:100%}
}
@container ebs-page (min-width:56rem){
.ebs-two{grid-template-columns:repeat(2,minmax(0,1fr))}
.ebs-rg{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}
}
@container ebs-page (min-width:80rem){
.ebs-set .ebs-af-wrap{max-width:none;padding-inline:2.5rem}
.ebs-set .ebs-af-wrap>:not(.ebs-af-head){width:100%;max-width:72rem}
}
@media (prefers-reduced-motion:reduce){
.ebs-caret{transition:none}
.ebs-how-body,.ebs-adv-body,.ebs-lctl.boxed,.ebs-set[data-answered] .ebs-lctl,.ebs-set[data-answered] .ebs-tick{animation-name:ebs-fade;animation-duration:.2s}
.ebs-set[data-answered] .ebs-lrow>.ebs-tick{animation-delay:0s}
}
.ebs-flow::before{content:'→'}
.ebs-flow:dir(rtl)::before{content:'←'}
@media (max-width:720px){.ebs{padding:1rem}}
`;
