export const STYLES = `
.ebs{box-sizing:border-box;max-width:80rem;margin:0 auto;padding:2rem;display:flex;flex-direction:column;gap:1.25rem;font-size:.875rem;color:var(--foreground)}
.ebs *{box-sizing:border-box}
.ebs button,.ebs select,.ebs input,.ebs textarea{font-family:inherit;color:inherit}
.ebs h1{margin:0;font-size:1.625rem;font-weight:700;letter-spacing:-.03125rem}
.ebs-row{display:flex;flex-wrap:wrap;align-items:center;gap:.625rem}
.ebs-between{justify-content:space-between}
.ebs-col{display:flex;flex-direction:column;gap:.375rem}
.ebs-muted{color:var(--muted-foreground)}
.ebs-small{font-size:.75rem}
.ebs-label{font-size:.875rem;line-height:1.25rem;font-weight:500}
.ebs-card,.ebs-panel{border:1px solid var(--card-border);background:var(--card-bg,var(--card));color:var(--card-foreground);border-radius:var(--card-radius);box-shadow:var(--card-shadow)}
.ebs-card{padding:1.25rem;display:flex;flex-direction:column;gap:.875rem}
.ebs-card-strong{border-color:var(--foreground)}
.ebs-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:.5rem;min-height:var(--control-size);padding:.375rem 1.25rem;border-radius:var(--button-radius);border:1px solid var(--button-outline-border);background-color:var(--button-outline-bg);background-image:var(--button-outline-image);background-clip:padding-box;box-shadow:var(--button-outline-shadow);font-size:.875rem;line-height:1.25rem;font-weight:500;text-align:center;cursor:pointer;transition:background-color .15s,color .15s}
.ebs-btn svg{flex:none;width:1rem;height:1rem}
.ebs-btn:has(>svg){padding-inline:1rem}
.ebs-btn:enabled:active{translate:0 1px}
:is(.ebs-btn,.ebs-link,.ebs-add,.ebs-input,.ebs-textarea,.ebs-swatch):focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs .ebs-btn:enabled:hover,.ebs-dialog .ebs-btn:enabled:hover{background-color:var(--button-outline-hover-bg);color:var(--accent-foreground)}
.ebs-btn:disabled{opacity:.5;cursor:default}
.ebs-btn-primary{background-color:var(--primary);background-image:var(--button-image);border-color:var(--button-border);box-shadow:var(--button-shadow);color:var(--primary-foreground) !important;font-weight:var(--button-weight)}
.ebs .ebs-btn-primary:enabled:hover,.ebs-dialog .ebs-btn-primary:enabled:hover{background-color:color-mix(in oklab,var(--primary) 90%,transparent)}
.ebs-btn-primary:disabled{background-image:none;box-shadow:none}
.ebs-btn.ebs-btn-danger{border-color:var(--button-destructive-border);background-color:var(--button-destructive-bg);background-image:none;box-shadow:var(--button-destructive-shadow);color:var(--button-destructive-foreground);font-weight:var(--button-weight)}
.ebs-dialog .ebs-btn-danger:enabled:hover{background-color:var(--button-destructive-hover-bg);color:var(--button-destructive-foreground)}
.ebs-btn.ebs-btn-warn{border-color:var(--border);background:none;box-shadow:none;color:var(--destructive-subtle-foreground)}
.ebs-dialog .ebs-btn-warn:enabled:hover{background-color:var(--destructive-subtle);color:var(--destructive-subtle-foreground)}
.ebs-ok{background:var(--success-subtle);color:var(--success-subtle-foreground)}
.ebs-warn{background:var(--warning-subtle);color:var(--warning-subtle-foreground)}
.ebs-info{background:var(--info-subtle);color:var(--info-subtle-foreground)}
.ebs-bad{background:var(--destructive-subtle);color:var(--destructive-subtle-foreground)}
.ebs-input,.ebs-textarea{width:100%;border-radius:var(--control-radius);border:1px solid var(--field-border);background:var(--input-bg);font-size:.875rem;line-height:1.25rem}
.ebs-input{min-height:var(--input-height);padding:0 .75rem;box-shadow:var(--field-shadow)}
.ebs-textarea{padding:.5rem .75rem;min-height:6.875rem;box-shadow:var(--field-glow)}
:is(.ebs-input,.ebs-textarea)::placeholder{color:var(--muted-foreground);opacity:1}
@media (width<768px){.ebs-input,.ebs-textarea{font-size:1rem;line-height:1.5rem}}
.dark .ebs-input,.dark .ebs-textarea{background:color-mix(in oklab,var(--input) 30%,transparent)}
.ebs-mark{flex:none;display:block;width:1.75rem;height:1.75rem}
.ebs-mark .disc{fill:var(--bank-fill)}
.ebs-mark .ini{fill:var(--bank-ink)}
.dark .ebs-mark .disc{fill:var(--bank-fill-dark)}
.dark .ebs-mark .ini{fill:var(--bank-ink-dark)}
.ebs-ellipsis{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ebs-dialog{font-size:.875rem;line-height:1.25rem}
.ebs-dialog [data-slot=dialog-header]{padding-inline-end:2.5rem}
.ebs-dialog [data-slot=dialog-title]{overflow-wrap:anywhere}
@media (width<640px){.ebs-dialog [data-slot=dialog-header]{padding-inline-start:2.5rem}}
.ebs-note{display:flex;gap:.625rem;border:1px solid color-mix(in oklab,currentColor 12%,transparent);border-radius:var(--radius);box-shadow:inset 0 1px 0 0 var(--surface-highlight);padding:.75rem 1rem;font-size:.875rem;line-height:1.25rem}
.ebs-note.ebs-ok{background:color-mix(in oklab,var(--success-subtle) 60%,transparent)}
.ebs-note.ebs-warn{background:color-mix(in oklab,var(--warning-subtle) 60%,transparent)}
.ebs-note.ebs-info{background:color-mix(in oklab,var(--info-subtle) 60%,transparent)}
.ebs-note.ebs-bad{background:color-mix(in oklab,var(--destructive-subtle) 60%,transparent)}
.ebs-swatches{display:flex;flex-wrap:nowrap;align-items:center;gap:min(.5rem,3.2%);padding:.25rem}
.ebs-swatch{flex:0 1 1.5rem;min-width:0;aspect-ratio:1;border-radius:50%;border:0;padding:0;cursor:pointer}
.ebs-dialog .ebs-bank-id{padding-inline-end:2.5rem}
.ebs-bank-id strong{overflow-wrap:anywhere}
.ebs-remove{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.625rem}
.ebs-remove>div{flex:1 1 8rem;min-width:0}
.ebs-remove>.ebs-btn{margin-inline-start:auto}
@media (min-width:768px){.ebs-dialog.ebs-dialog-wide{max-width:40rem}}
.ebs-mono{font-family:var(--font-mono,ui-monospace,monospace)}
.ebs-mono:not(.ebs-input,.ebs-textarea){font-size:.75rem;line-height:1.125rem}
.ebs-bkl{list-style:none;margin:0;padding:0;border:1px solid var(--border);border-radius:var(--radius)}
.ebs-bkl>li{display:flex;flex-wrap:wrap;align-items:center;gap:.375rem .75rem;min-block-size:3.25rem;padding:.5rem .75rem}
.ebs-bkl>li+li{border-block-start:1px solid var(--border)}
.ebs-bkl-t{flex:1 1 8.5rem;min-width:0;display:grid;overflow-wrap:anywhere}
.ebs-facts{display:flex;flex-direction:column;min-width:0;color:var(--muted-foreground);font-size:.75rem;line-height:1.25rem;font-weight:400;overflow-wrap:anywhere}
.ebs-bkl-e{display:inline-flex;align-items:center;gap:.5rem;margin-inline-start:auto;overflow-wrap:anywhere}
.ebs-bkl-e:has(>.ebs-btn-sm){flex-wrap:wrap;justify-content:flex-end;max-width:100%}
.ebs-bkl-n{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .5rem;min-width:0}
.ebs-bkl-n>.ebs-muted{overflow-wrap:anywhere}
.ebs-list{margin:0;padding-inline-start:1.25rem;display:flex;flex-direction:column;gap:.25rem;list-style:disc}
.ebs-list>li::marker{color:var(--muted-foreground)}
/* Wealthfolio's trigger has a fixed height and cuts its label with no ellipsis. */
.ebs-select{height:auto;min-height:var(--input-height)}
.ebs-select [data-slot=select-value]{display:block;white-space:normal;overflow-wrap:anywhere;text-align:start}
.ebs-menu{width:var(--anchor-width);min-width:0}
.ebs-menu [data-slot=select-item]{overflow-wrap:anywhere;white-space:normal}
.ebs-swatch[aria-pressed=true]{box-shadow:0 0 0 2px var(--background),0 0 0 4px var(--foreground)}
.ebs-pre{margin:0;border:1px solid var(--input);background:var(--background);border-radius:var(--radius);padding:.875rem;font-size:.75rem;line-height:1.6;white-space:pre-wrap;word-break:break-word}
.ebs.ebs-flush{padding:0;max-width:none}
.ebs-ov{container:ebs-page/inline-size;font-size:.875rem;line-height:1.25rem}
.ebs-ov-wrap{display:flex;flex-direction:column;gap:1rem;max-width:67rem;margin-inline:auto;padding:1.5rem 1.5rem 3rem}
.ebs-ov h2,.ebs-ov p{margin:0}
.ebs-ov .ebs-btn,.ebs-bkl .ebs-btn{white-space:nowrap}
.ebs-btn-sm{gap:.375rem;min-height:2.25rem;padding:.25rem 1rem}
.ebs-btn-sm:has(>svg){padding-inline:.75rem}
.ebs-btn-ghost{border-color:transparent;background:transparent;background-image:none;box-shadow:none}
.ebs .ebs-btn-ghost:enabled:hover,.ebs-dialog .ebs-btn-ghost:enabled:hover{background-color:var(--accent)}
.dark .ebs-btn-ghost:enabled:hover{background-color:color-mix(in oklab,var(--accent) 50%,transparent)}
.ebs-btn.ebs-ib{flex:none;width:2.25rem;height:2.25rem;min-height:0;padding:0;color:var(--muted-foreground)}
@media (width<64rem),(pointer:coarse){
.ebs-btn:not(.ebs-btn-sm,.ebs-ib){min-height:2.75rem}
:is(.ebs-btn-sm,.ebs-ib)::after{content:'';position:absolute;inset:-.25rem}
}
.ebs-ov .ebs-btn.ebs-ib.running{color:var(--foreground)}
.ebs-ov .ebs-step:not(.waiting){opacity:1}
.ebs-spin{animation:ebs-rot .9s linear infinite}
.ebs-ov-head{display:flex;align-items:center;justify-content:space-between;gap:.75rem 1rem}
.ebs-ov-head h1{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:normal}
.ebs-ov-actions{display:flex;flex:none;align-items:center;gap:.5rem}
.ebs-ops{gap:.375rem}
.ebs-aside{display:flex;align-items:center;justify-content:space-between;gap:.75rem 1rem;padding-block:.75rem;padding-inline:1rem .75rem}
.ebs-aside-m{min-width:0}
.ebs-aside-m h2{font-size:inherit;line-height:inherit;font-weight:600;letter-spacing:normal}
.ebs-aside-m p{color:var(--muted-foreground)}
.ebs-aside .ebs-btn{flex:none}
.ebs-band{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;min-height:3rem;padding-block:.375rem;padding-inline:1rem .5rem}
.ebs-band-ic{flex:none;width:1.25rem;height:1.25rem}
.ebs-band-ic svg{display:block;width:100%;height:100%}
.ebs-band-ic .ok{color:var(--success)}
.ebs-band-ic .warn{color:var(--warning)}
.ebs-band-ic .bad{color:var(--destructive)}
.ebs-band-ic .busy,.ebs-band-ic .none{color:var(--muted-foreground)}
.ebs-band-m{display:flex;flex:1 1 14rem;flex-wrap:wrap;align-items:baseline;gap:0 .625rem;min-width:0}
.ebs-band-m strong{font-weight:600}
.ebs-band-m span{color:var(--muted-foreground)}
.ebs-auto{display:inline-flex;align-items:center;gap:.5rem;margin-inline-end:.25rem;color:var(--muted-foreground);font-size:.75rem}
.ebs-led{flex:none;width:.5rem;height:.5rem;border:1.5px solid var(--success);border-radius:9999px;background-color:var(--success)}
.ebs-auto.off .ebs-led{border-color:var(--muted-foreground);background-color:transparent}
.ebs-band.fail{padding-block:.625rem;border-color:color-mix(in oklab,var(--destructive-subtle-foreground) 12%,transparent);background-color:color-mix(in oklab,var(--destructive-subtle) 60%,var(--card-bg,var(--card)));color:var(--destructive-subtle-foreground)}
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
.ebs-pending-actions>.ebs-btn{max-width:100%;white-space:normal}
.ebs-paste{display:flex;flex-wrap:wrap;gap:.5rem}
.ebs-paste>.ebs-input{flex:1 1 6rem;width:auto;min-width:0}
.ebs-paste>.ebs-btn{max-width:100%;margin-inline-start:auto;white-space:normal}
.ebs-unclosed{display:flex;flex-direction:column;gap:.625rem;margin:0;padding:0;list-style:none}
.ebs-unclosed li{display:flex;flex-wrap:wrap;align-items:baseline;gap:.125rem .75rem;overflow-wrap:anywhere}
.ebs-unclosed strong{min-width:0;font-weight:500}
.ebs-unclosed span,.ebs-unclosed p{min-width:0;color:var(--muted-foreground);font-size:.75rem}
.ebs-unclosed p{flex-basis:100%}
.ebs-unclosed-problem{white-space:pre-line;margin-block-start:.625rem;color:var(--destructive);font-size:.875rem;overflow-wrap:anywhere}
.ebs-bank{container:ebs-bank/inline-size;overflow:hidden}
.ebs-bank-head{display:flex;align-items:center;gap:.75rem;padding:.875rem 1rem}
.ebs-bank-badge{flex:none;width:2.25rem;height:2.25rem;padding:0;border:0;border-radius:9999px;background:none;cursor:pointer}
.ebs-bank-badge .ebs-mark{width:100%;height:100%;border-radius:9999px;transition:box-shadow .15s ease}
.ebs-bank-badge:hover .ebs-mark{box-shadow:0 0 0 2px var(--card),0 0 0 3.5px var(--bank-ink)}
.dark .ebs-bank-badge:hover .ebs-mark{box-shadow:0 0 0 2px var(--card),0 0 0 3.5px var(--bank-ink-dark)}
.ebs-bank-badge:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs-bank-t{flex:1;min-width:0}
:is(.ebs-bank-t,.ebs-ph,.ebs-lcard) h2{font-family:inherit;font-size:min(var(--card-title-size),1rem);line-height:1.35;font-weight:600;letter-spacing:var(--card-title-tracking);text-transform:var(--card-title-case)}
.ebs-bank-t h2{overflow-wrap:break-word}
.ebs-bank-t p{color:var(--muted-foreground);font-size:.75rem}
.ebs-rows{margin:0;padding:0;list-style:none}
.ebs-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 1rem;min-height:3.5rem;padding:.625rem 1rem;border-block-start:1px solid var(--border)}
.ebs-line.warn{background-color:color-mix(in oklab,var(--warning) 10%,transparent)}
.ebs-line.bad{background-color:color-mix(in oklab,var(--destructive) 8%,transparent)}
.ebs-line-l{display:flex;flex:1 1 12rem;align-items:center;gap:.625rem;min-width:0}
.ebs-line-l>div{display:flex;flex-direction:column;align-items:flex-start;min-width:0;overflow-wrap:anywhere}
.ebs-line-l strong{font-weight:500}
.ebs-line-l span{color:var(--muted-foreground);font-size:.75rem}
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
.ebs-link{padding:.25rem .125rem;border:0;border-radius:.125rem;background:none;font:inherit;font-size:.875rem;font-weight:500;text-decoration:underline;text-decoration-color:color-mix(in oklab,currentColor 40%,transparent);text-underline-offset:4px;cursor:pointer}
button.ebs-link{color:var(--primary)}
.ebs-link:hover{text-decoration-color:currentColor}
.ebs-renew{margin:-.375rem;padding:.625rem .5rem;font-size:.75rem;line-height:1rem}
.ebs-acct{display:grid;grid-template-columns:minmax(10rem,1fr) auto auto auto;grid-template-areas:"l cnt tags act";gap:.25rem .75rem}
.ebs-acct>.ebs-line-l{grid-area:l}
.ebs-cnt{grid-area:cnt;color:var(--muted-foreground);font-size:.75rem;white-space:nowrap}
.ebs-cnt.flash{color:var(--foreground);font-weight:500;animation:ebs-fade .25s ease-out}
.ebs-cnt.back{animation:ebs-fade .25s ease-out}
.ebs-held{display:grid;grid-template-columns:minmax(0,1fr)}
.ebs-held::before{content:attr(data-held);grid-area:1/1;visibility:hidden}
.ebs-held>span{grid-area:1/1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ebs-held.wraps>span{white-space:normal}
.ebs-tags{grid-area:tags;display:flex;flex-wrap:wrap;align-items:center;gap:.375rem .5rem}
.ebs-ov .ebs-acct .ebs-tags .ebs-btn{white-space:normal}
.ebs-last{grid-area:last;justify-self:end;color:var(--muted-foreground);font-size:.75rem;line-height:1rem;text-align:end}
.ebs-act{grid-area:act;display:flex;align-items:center;justify-content:flex-end;gap:.25rem}
.ebs-act:has(>.ebs-ib),.ebs-bank-head>.ebs-ib{margin-inline-end:-.625rem}
.ebs-act>.ebs-ib::after{inset-inline:-.125rem}
.ebs-badge{display:inline-flex;align-items:center;gap:.25rem;white-space:nowrap;padding:.125rem .5rem;border:1px solid transparent;border-radius:var(--badge-radius);font-size:.75rem;line-height:1rem;font-weight:500}
.ebs-badge svg{flex:none;width:.75rem;height:.75rem}
.ebs-badge.good{background-color:var(--success-subtle);color:var(--success-subtle-foreground)}
.ebs-badge.warn{background-color:var(--warning-subtle);color:var(--warning-subtle-foreground)}
.ebs-badge.plain{border-color:var(--border);color:var(--foreground)}
.ebs-badge.bank{background-color:var(--bank-fill);color:var(--bank-text)}
.dark .ebs-badge.bank{background-color:var(--bank-fill-dark);color:var(--bank-text-dark)}
.ebs-add{display:flex;align-items:center;justify-content:center;gap:.375rem;width:100%;min-height:2.75rem;border:1px dashed var(--border);border-radius:var(--card-radius);background:none;color:var(--muted-foreground);font:inherit;cursor:pointer}
.ebs-add:hover{color:var(--foreground)}
.ebs-add svg{flex:none;width:1rem;height:1rem}
.ebs-ph{display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.875rem 1rem .625rem}
.ebs-ph h2{min-width:0;overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto}
.ebs-pad{padding:0 1rem .875rem}
.ebs-seg{display:flex;gap:.25rem;padding:.125rem;border-radius:var(--segmented-radius);background-color:var(--muted)}
.ebs-still [role=switch],.ebs-still [role=switch] *,.ebs-still .ebs-seg button{transition:none}
.ebs-seg button{flex:1;min-height:2rem;padding:.25rem .5rem;border:0;border-radius:var(--segmented-radius);background:transparent;color:color-mix(in oklab,var(--foreground) 90%,transparent);font:inherit;font-weight:500;cursor:pointer}
.ebs-seg button[aria-pressed=true]{background-color:var(--segmented-thumb);background-image:var(--segmented-thumb-image);box-shadow:var(--segmented-thumb-shadow);color:var(--foreground)}
.ebs-seg button:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}
/* Off, the choice is muted and never faded, as it stays clickable. */
.ebs-seg.off button[aria-pressed=false]{color:var(--muted-foreground)}
.ebs-ov .ebs-pnote{margin-block-start:.5rem;color:var(--muted-foreground);font-size:.75rem;line-height:1.125rem}
.ebs-pnote.paused{color:var(--foreground);font-weight:500}
.ebs-hist{margin:0;padding:0;list-style:none}
.ebs-hist li{display:grid;grid-template-columns:.875rem minmax(0,1fr);gap:0 .5rem;overflow:hidden;padding:.4375rem 1rem}
.ebs-hdot{justify-self:center;width:.5rem;height:.5rem;margin-block-start:.375rem;border-radius:9999px;background-color:var(--success)}
.ebs-hist .bad .ebs-hdot{background-color:var(--destructive)}
.ebs-hist .info .ebs-hdot{background-color:var(--muted-foreground)}
.ebs-hist-h{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .5rem}
.ebs-hist-h strong{flex:1 1 8rem;max-width:100%;font-weight:500;overflow-wrap:break-word}
.ebs-hist-h .ebs-when{margin-inline-start:auto}
.ebs-when{color:var(--muted-foreground);font-size:.75rem;white-space:nowrap}
.ebs-hist-d{color:var(--muted-foreground);font-size:.75rem;overflow-wrap:anywhere;white-space:pre-line}
.ebs-hist .in{animation:ebs-in .4s cubic-bezier(.2,0,0,1) backwards}
.ebs-hist .out{animation:ebs-out .4s cubic-bezier(.2,0,0,1) forwards}
.ebs-hist .more{animation:ebs-fade .22s ease-out both}
.ebs-all{margin:.25rem .5rem .625rem;padding-inline:.5rem}
.ebs-ov .ebs-histnote{margin:-.375rem 1rem .75rem;color:var(--muted-foreground);font-size:.75rem}
.ebs-histnone{padding:0 1rem 1rem;color:var(--muted-foreground);font-size:.75rem}
.ebs-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem;padding:2rem;text-align:center;text-wrap:balance}
.ebs-empty-media{display:flex;align-items:center;justify-content:center;width:5rem;height:5rem;margin-block-end:.5rem;border-radius:9999px;background-color:var(--muted);color:var(--foreground)}
.ebs-empty-media svg{width:2.5rem;height:2.5rem}
.ebs-empty h2{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-.025em}
.ebs-empty p{max-width:24rem;color:var(--muted-foreground);line-height:1.625}
.ebs-empty .ebs-btn{max-width:100%;white-space:normal}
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
.ebs-cnt.flash[data-held]{display:grid;grid-template-columns:minmax(0,1fr);min-width:6.5rem}
.ebs-cnt.flash[data-held]::before{content:attr(data-held);grid-area:1/1;font-weight:400;visibility:hidden}
.ebs-cnt.flash[data-held]>span{grid-area:1/1;align-self:center;width:0;min-width:100%}
.ebs-acct.has-last{grid-template-areas:"n cnt act" "s last act" "d d act" "tags tags tags"}
.ebs-acct.has-last .ebs-tags{align-self:auto}
.ebs-tags{margin-block:.125rem .25rem}
}}
@container ebs-page (min-width:110rem){.ebs-ov-grid{grid-template-columns:minmax(0,1fr) 26rem}}
@container ebs-page (min-width:120rem){.ebs-ov-banks:not(.ebs-n1){grid-template-columns:repeat(3,minmax(0,1fr))}}
@container ebs-page (min-width:160rem){.ebs-ov-banks:not(.ebs-n1){grid-template-columns:repeat(4,minmax(0,1fr))}}
@container ebs-page (max-width:34rem){
.ebs-ov-wrap{padding:1rem 1rem 2rem}
.ebs-aside{flex-direction:column;align-items:flex-start}
.ebs-ov .ebs-ops{width:2.5rem;padding-inline:0}
.ebs-lbl{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.ebs-band{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;gap:.375rem .625rem;padding:.75rem}
.ebs-band-m{flex-direction:column;align-items:flex-start;flex-wrap:nowrap;overflow-wrap:anywhere}
.ebs-band-m span{overflow-wrap:anywhere}
.ebs-auto{grid-column:2}
.ebs-ov .ebs-band-btn{grid-column:1/-1;width:100%;min-height:2.75rem;margin-block-start:.25rem}
.ebs-acct{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"l act" "cnt act" "tags tags";row-gap:.125rem}
.ebs-acct.has-last{grid-template-areas:"l act" "cnt act" "last act" "tags tags"}
.ebs-cnt,.ebs-last{justify-self:start;text-align:start;white-space:normal}
.ebs-cnt.flash{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ebs-cnt.flash[data-held]{display:grid;grid-template-columns:minmax(0,1fr);white-space:normal}
.ebs-cnt.flash[data-held]::before{content:attr(data-held);grid-area:1/1;font-weight:400;visibility:hidden}
.ebs-cnt.flash[data-held]>span{grid-area:1/1;align-self:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ebs-tags{margin-block-start:.25rem}
.ebs-tags .ebs-badge{max-width:100%;white-space:normal}
.ebs-consent>.ebs-line-l{flex-basis:100%}
.ebs-consent>.ebs-line-r{flex:3 1 15rem;flex-wrap:wrap}
.ebs-days{flex:1 1 7.5rem;max-width:16rem}
.ebs-renew{margin-block:-.625rem;padding-block:.875rem}
}
@container ebs-page (width<20rem){
.ebs-acct,.ebs-acct.has-last{grid-template-areas:"l l" "cnt act" "last last" "tags tags"}
.ebs-acct .ebs-line-l>div>*{max-width:100%}
.ebs-acct.warn{display:flex}
.ebs-acct.warn>.ebs-line-l{flex:1 0 100%}
.ebs-acct.warn>.ebs-act{margin-inline-start:auto}
}
@media (prefers-reduced-motion:reduce){
.ebs-spin{animation:none}
@layer base{.ebs-dialog{transition-duration:.2s!important}}
.ebs-gauge>span{transition:none}
.ebs-cnt.flash,.ebs-cnt.back{animation-duration:.2s}
.ebs-hist .in,.ebs-hist .more{animation:ebs-fade .2s ease-out backwards}
.ebs-hist .out{display:none}
}
.ebs-ov.calm{animation:ebs-fade .2s ease-out}
.ebs-acct.land{position:relative}
.ebs-acct.land::before{content:'';position:absolute;inset:0;opacity:0;pointer-events:none;border-inline-start:3px solid;animation:ebs-land 1.455s ease-out;animation-delay:inherit}
.ebs-acct.land.primary::before{border-color:var(--primary);background-color:color-mix(in oklab,var(--primary) 22%,transparent)}
.ebs-acct.land.success::before{border-color:var(--success);background-color:color-mix(in oklab,var(--success) 22%,transparent)}
.ebs-end-bg,.ebs-end{position:fixed;inset:0;z-index:40}
.ebs-end-bg.primary{background-color:color-mix(in oklab,var(--primary) 14%,var(--background))}
.ebs-end-bg.success{background-color:color-mix(in oklab,var(--success) 14%,var(--background))}
.dark .ebs-end-bg.primary{background-color:color-mix(in oklab,var(--primary) 24%,var(--background))}
.dark .ebs-end-bg.success{background-color:color-mix(in oklab,var(--success) 24%,var(--background))}
.ebs-end-bg.grow{transition:clip-path .7s cubic-bezier(.65,0,.35,1)}
.ebs-end-bg.open{transition:clip-path 1.35s cubic-bezier(.65,0,.35,1)}
.ebs-end{container:ebs-page/inline-size;overflow:hidden;outline:none;cursor:pointer}
.ebs-end.primary{color:var(--primary)}
.ebs-end.success{color:var(--success)}
.ebs-end-m{position:absolute;inset-inline:1rem;display:flex;flex-direction:column;align-items:center;gap:.375rem}
.ebs-end-h{display:flex;flex-direction:column;align-items:center;gap:1rem;margin-block-end:.375rem;text-align:center;animation:ebs-end-in .25s cubic-bezier(.4,0,.2,1)}
.ebs-end-h p{margin:0;font-size:1.5rem;line-height:2rem;letter-spacing:-.01em;text-wrap:balance}
.ebs-end-h strong{font-weight:600}
.ebs-end-n.own{display:block}
.ebs-end-tick{display:flex;align-items:center;justify-content:center;width:3.5rem;height:3.5rem;border-radius:var(--button-radius)}
.ebs-end.primary :is(.ebs-end-tick,.ebs-end-pill){background-color:var(--primary);color:var(--primary-foreground)}
.ebs-end.success :is(.ebs-end-tick,.ebs-end-pill){background-color:var(--success);color:var(--success-foreground)}
.ebs-end-tick svg{width:1.75rem;height:1.75rem;fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.ebs-end-tick path{stroke-dasharray:24;animation:ebs-draw .3s cubic-bezier(.4,0,.2,1) .15s backwards}
.ebs-end-pill{display:flex;align-items:center;justify-content:center;height:1.625rem;padding-inline:.75rem;border-radius:var(--badge-radius);font-size:.875rem;line-height:1rem;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;animation:ebs-end-pill .2s ease-out backwards}
.ebs-end.open .ebs-end-h{opacity:0;transition:opacity .25s ease-out}
.ebs-end.open .ebs-end-pill{animation:ebs-end-pill .2s ease-out backwards,ebs-end-gone .25s ease-out forwards}
.ebs-end.open .ebs-end-pill.own{animation:ebs-end-pill .2s ease-out backwards,ebs-end-land .21s ease-in forwards;transition:transform .78s cubic-bezier(.33,0,.15,1)}
@container ebs-page (max-width:34rem){
.ebs-end-h p{font-size:1.25rem;line-height:1.75rem}
.ebs-end-n{display:block}
.ebs-end-dot{display:none}
}
@keyframes ebs-end-in{from{opacity:0;transform:translateY(.5rem)}}
@keyframes ebs-end-pill{from{opacity:0;translate:0 -.375rem}}
@keyframes ebs-end-gone{to{opacity:0}}
@keyframes ebs-end-land{to{opacity:0;scale:.8}}
@keyframes ebs-draw{from{stroke-dashoffset:24}}
@keyframes ebs-land{0%,55%{opacity:1}}
.ebs-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ebs-af{container:ebs-page/inline-size;font-size:.875rem;line-height:1.25rem}
.ebs-af-wrap{display:flex;flex-direction:column;gap:1.5rem;max-width:67rem;margin-inline:auto;padding:1rem 1rem 2rem}
.ebs-af h2,.ebs-af p{margin:0}
.ebs-af-head{display:flex;align-items:center;gap:.75rem}
.ebs-af-head>div{min-width:0}
.ebs-af-head h1{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:normal;overflow-wrap:anywhere}
.ebs-af-head p{font-size:.75rem}
.ebs-back svg:dir(rtl){transform:scaleX(-1)}
.ebs-af-body{display:flex;flex-direction:column;gap:1.25rem;width:100%;max-width:46rem;margin-inline:auto}
.ebs-found .ebs-label{font-size:.75rem;line-height:1rem}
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
.ebs-bx-who .ebs-badge{max-width:100%;white-space:normal}
.ebs-bx-days{flex:0 1 auto;color:var(--muted-foreground);font-size:.75rem}
.ebs-wait{align-items:center;gap:1rem;text-align:center}
.ebs-wait-wheel{display:flex;align-items:center;justify-content:center;width:2.5rem;height:2.5rem;border-radius:9999px;background-color:var(--muted);color:var(--muted-foreground)}
.ebs-wait-wheel svg{width:1.25rem;height:1.25rem}
.ebs-wait :is(h1,h2){font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.ebs-wait-text{display:flex;flex-direction:column;gap:.25rem}
.ebs-wait-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:.5rem .75rem}
.ebs-af-fold{width:100%;gap:.5rem;margin-block-start:.25rem}
.ebs-steps{display:flex;flex-direction:column;gap:.75rem;margin:0;padding:0;list-style:none;counter-reset:ebs-step}
.ebs-steps>li{display:flex;gap:.75rem;align-items:flex-start;counter-increment:ebs-step}
.ebs-steps>li::before{content:counter(ebs-step);display:flex;align-items:center;justify-content:center;flex:none;width:1.5rem;height:1.5rem;border-radius:9999px;background-color:var(--muted);font-size:.75rem;font-weight:600}
.ebs-found{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.ebs-found-row{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"who" "menu" "date" "more";gap:.625rem 1rem;padding-block:.875rem;border-block-start:1px solid var(--border)}
.ebs-found-row:first-child{padding-block-start:0;border-block-start:0}
.ebs-found-row:last-child{padding-block-end:0}
.ebs-found-who{grid-area:who;display:flex;align-items:center;gap:.625rem;min-width:0}
.ebs-found-who>div{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.ebs-found-who strong{font-weight:500}
.ebs-found-menu{grid-area:menu;min-width:0}
.ebs-found-date{grid-area:date;min-width:0}
.ebs-found-more{grid-area:more;min-width:0}
.ebs-found-hint{margin:0;padding-block-start:.875rem;border-block-start:1px solid var(--border)}
.ebs-found-hint+.ebs-found-hint{padding-block-start:.375rem;border-block-start:0}
@container ebs-page (width>40rem){.ebs-af-wrap{padding:1.5rem 1.5rem 3rem}}
@container ebs-page (max-width:34rem){
.ebs-af-fields{grid-template-columns:minmax(0,1fr)}
}
@container ebs-page (width>34rem){.ebs-found-row.linked{grid-template-columns:minmax(0,1fr) 12.25rem;grid-template-areas:"who who" "menu date" "more more"}}
@container ebs-page (min-width:48rem){
.ebs-found-row,.ebs-found-row.linked{grid-template-columns:minmax(0,1fr) 16rem 12.25rem;grid-template-areas:"who menu date" "more more more";align-items:start}
.ebs-found-who{min-height:4.125rem}
}
@container ebs-page (min-width:80rem){
.ebs-af-wrap{max-width:64rem;padding-inline:0}
.ebs-af-body{max-width:none}
.ebs-bx-list{grid-template-columns:repeat(auto-fill,minmax(17rem,1fr))}
.ebs-found-row,.ebs-found-row.linked{grid-template-columns:minmax(0,1fr) 12.25rem 16rem;grid-template-areas:"who date menu" "more more more"}
}
.ebs-copyrow{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.5rem;min-width:0}
.ebs-copyrow>.ebs-input{flex:1 1 11rem;min-width:0}
.ebs-copyrow>.ebs-btn{flex:none}
.ebs-input.ebs-url{display:grid;align-items:center;padding-block:.5rem;font-family:var(--font-mono);font-size:.875rem;line-height:1.25rem;overflow-wrap:anywhere;user-select:all}
.ebs-break{overflow-wrap:anywhere}
.ebs-focus:focus{outline:none}
.ebs-input[aria-invalid=true],.ebs-textarea[aria-invalid=true]{border-color:var(--destructive)}
.ebs-set h3{margin:0;font-size:.875rem;line-height:1.25rem;font-weight:600}
.ebs-set .ebs-link{display:inline-flex;align-items:center;gap:.25rem}
.ebs-set .ebs-link svg{flex:none;width:.875rem;height:.875rem}
.ebs-set .ebs-link:disabled{opacity:.5;cursor:default}
.ebs-set .ebs-af-wrap{gap:1rem}
.ebs-two{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:1rem}
.ebs-lcard{overflow:hidden}
.ebs-lcard>*+*,.ebs-focus>*+*{border-block-start:1px solid var(--border)}
.ebs-lcard h2{font-size:min(var(--card-title-size),1.125rem);overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto}
.ebs-lcard>.ebs-note{margin:0;border-width:0;border-radius:0;box-shadow:none;padding:.875rem 1.5rem}
.ebs-lcard>*+.ebs-note{border-block-start-width:1px}
ul.ebs-lcard,.ebs-lrows{margin:0;padding:0;list-style:none}
.ebs-lrows>*+*{border-block-start:1px solid var(--border)}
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
.ebs-cross{flex:none;width:1rem;height:1rem;color:var(--destructive)}
.ebs-set[data-busy] .ebs-tick{color:var(--muted-foreground);opacity:.45}
.ebs-set[data-answered] .ebs-tick{animation:ebs-tick .18s cubic-bezier(.2,.8,.2,1) backwards}
.ebs-set[data-answered] .ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.11s}
.ebs-set[data-answered] .ebs-lrow+.ebs-lrow+.ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.22s}
.ebs-set[data-answered] .ebs-lctl,.ebs-lctl.boxed{animation:ebs-fade .24s ease-out backwards}
.ebs-lctl{display:flex;flex-direction:column;gap:.75rem;padding:.875rem 1.5rem}
.ebs-lctl.warn{background-color:color-mix(in oklab,var(--warning-subtle) 60%,transparent);color:var(--warning-subtle-foreground)}
.ebs-lctl.bad{background-color:color-mix(in oklab,var(--destructive-subtle) 60%,transparent);color:var(--destructive-subtle-foreground)}
.ebs-lctl.calm{background-color:var(--muted)}
.ebs-lctl.calm svg{color:var(--muted-foreground)}
.ebs-lctl.boxed,.ebs-kv .ebs-lctl{padding:.75rem 1rem;border:1px solid color-mix(in oklab,currentColor 12%,transparent);border-radius:var(--radius);box-shadow:inset 0 1px 0 0 var(--surface-highlight)}
.ebs-lctl-m{display:flex;align-items:flex-start;gap:.75rem;overflow-wrap:anywhere}
.ebs-lctl-m>svg{box-sizing:content-box;flex:none;width:1rem;height:1rem;padding:.375rem;border-radius:9999px;background-color:color-mix(in oklab,currentColor 15%,transparent)}
.ebs-lctl-m>div{padding-block:.25rem}
.ebs-lctl-m strong~span{color:color-mix(in oklab,var(--foreground) 90%,transparent)}
.ebs-lctl-m>div{flex:1;min-width:0}
.ebs-lctl-a{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .875rem}
.ebs-lctl-a .ebs-btn{color:var(--foreground)}
.ebs-lctl .ebs-link,.ebs-lctl .ebs-list>li::marker{color:inherit}
.ebs-kform{display:flex;flex-direction:column;gap:.875rem}
.ebs-field-l{font-weight:500}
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
.ebs-how-toggle{gap:.5rem;width:100%;min-height:2.75rem;padding:.75rem 1.5rem;color:var(--muted-foreground);font-size:.875rem;font-weight:500;cursor:pointer}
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
.ebs-adv-t span{font-size:.75rem}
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
.ebs-set-foot{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .75rem;padding:.5rem .25rem 0;color:var(--muted-foreground);font-size:.75rem}
.ebs-set-foot>p{flex:1 1 16rem;min-width:0}
.ebs-opening{display:flex;justify-content:center;min-height:2rem;padding:4rem 1rem}
.ebs-opening svg{width:1.5rem;height:1.5rem;color:var(--muted-foreground)}
.ebs-flip:dir(rtl){transform:scaleX(-1)}
.ebs-g-wrap{display:flex;flex-direction:column;gap:1.25rem;width:100%;max-width:46rem;margin-inline:auto;padding:1.5rem 1rem 2rem}
.ebs-g-stage{display:flex;flex-direction:column;gap:1.25rem;min-width:0}
.ebs-g-stage.moved{animation:ebs-fade .15s ease-out backwards}
.ebs-guide h1,.ebs-g-head h2{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.ebs-g-head{display:flex;flex-direction:column;gap:.375rem}
.ebs-g-lede{max-width:48rem;color:var(--muted-foreground);font-size:1rem;line-height:1.5rem}
.ebs-g-form{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem 1rem}
.ebs-g-form>div{flex:1 1 16rem;min-width:0}
.ebs-g-form h2{font-size:1rem;line-height:1.5rem;font-weight:600}
.ebs-g-fields{margin:0}
.ebs-kv{display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:.25rem 1rem;padding:.75rem 1rem}
.ebs-kv>dt{color:var(--muted-foreground);font-size:.75rem;line-height:1rem;font-weight:500;overflow-wrap:anywhere}
.ebs-kv>dd{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem;min-width:0;margin:0;overflow-wrap:anywhere}
.ebs-kv>dd>.ebs-lgrow:has(>.ebs-note),.ebs-lrow>.ebs-lgrow:has(>.ebs-note){flex-basis:8rem}
.ebs-kv>dd.ebs-g-wide{display:block;grid-column:1/-1}
.ebs-kv .ebs-copyrow{gap:.5rem 1rem;align-items:center}
.ebs-kv .ebs-steps{gap:1rem;padding-block:.75rem}
.ebs-kv .ebs-deep{padding:0;background:none}
.ebs-kv .ebs-lctl{margin-block-start:.5rem}
.ebs-g-pem{display:flex;align-items:flex-start;gap:.5rem}
.ebs-g-pem svg{flex:none;width:1rem;height:1rem;margin-block-start:.125rem}
.ebs-g-actions{display:flex;flex-direction:column-reverse;gap:.75rem}
.ebs-g-on{display:flex;flex-direction:column-reverse;align-items:stretch;gap:.75rem;text-align:center}
.ebs-guide .ebs-btn{max-width:100%}
.ebs-g-note{color:var(--muted-foreground);font-size:.75rem}
.ebs-lrow>.ebs-g-note{flex-basis:14rem}
.ebs-g-line>.ebs-lgrow{flex-basis:8rem}
.ebs-g-line>.ebs-badge{margin-inline-start:auto}
.ebs-g-out{margin-inline-start:auto;color:var(--muted-foreground);font-variant-numeric:tabular-nums;text-align:end;overflow-wrap:anywhere}
.ebs-g-out.bad{color:var(--destructive)}
.ebs-g-see.ebs-link{padding-inline:0}
.ebs-g-fold.ebs-how-toggle{padding-block:.875rem;color:inherit}
.ebs-g-auto{display:flex;flex-direction:column;gap:.875rem}
.ebs-g-auto .ebs-way button{padding-inline:.5rem}
.ebs-g-auto strong{font-weight:600}
.ebs-g-switch{display:flex;align-items:center;gap:1rem}
.ebs-g-skip.ebs-link{align-self:center;color:inherit}
.ebs-guide[data-answered] .ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.1s}
.ebs-guide[data-answered] .ebs-lrow+.ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.2s}
.ebs-guide[data-answered] .ebs-lrow+.ebs-lrow+.ebs-lrow+.ebs-lrow>.ebs-tick{animation-delay:.3s}
.ebs-gw-head{display:flex;flex-direction:column;align-items:center;gap:.75rem;text-align:center}
.ebs-badge.ebs-gw-ro{display:inline-flex;align-items:center;gap:.25rem}
.ebs-gw-ro svg{width:.75rem;height:.75rem}
.ebs-gw-flow{display:flex;align-items:flex-start;padding:1rem .5rem;border:1px dashed var(--input);border-radius:var(--card-radius);font-size:.75rem;line-height:1rem}
.ebs-gw-node{display:flex;flex:1 1 0;flex-direction:column;align-items:center;gap:.375rem;min-width:min-content;padding:.25rem 0;text-align:center;overflow-wrap:normal}
.ebs-gw-node strong{font-weight:600}
.ebs-gw-sub{display:none;color:var(--muted-foreground);font-size:.75rem;line-height:1rem}
.ebs-gw-bub{display:flex;align-items:center;justify-content:center;width:2.5rem;height:2.5rem;border-radius:var(--button-radius);background-color:var(--muted);color:var(--muted-foreground)}
.ebs-gw-node.safe .ebs-gw-bub{background-color:var(--success-subtle);color:var(--success-subtle-foreground)}
.ebs-gw-bub svg{width:1.5rem;height:1.5rem}
.ebs-gw-wire{position:relative;flex:.6 1 0;min-width:1rem;max-width:9rem;height:2.5rem;margin-block-start:.25rem}
.ebs-gw-wire::before{content:'';position:absolute;inset-inline:0;top:50%;border-block-start:2px dashed var(--input)}
.ebs-gw-wire i{position:absolute;top:50%;inset-inline-start:0;width:.375rem;height:.375rem;margin-block-start:-.125rem;border-radius:9999px;background-color:var(--success);opacity:0;animation:ebs-travel 2.4s linear infinite}
.ebs-gw-wire i+i{animation-delay:1.2s}
.ebs-gw-h{flex:1 0 auto;max-width:100%;overflow-wrap:anywhere}
.ebs-gw-time{display:inline-flex;align-items:center;gap:.375rem}
.ebs-gw-time svg{width:1rem;height:1rem}
.ebs-gw-steps{margin:0;padding:0;list-style:none}
.ebs-gw-steps>li{flex-wrap:nowrap}
.ebs-gw-steps>li+li{border-block-start:1px solid var(--border)}
.ebs-gw-steps strong{font-weight:600}
.ebs-guide .ebs-gw-start{align-self:center}
.ebs-gh{display:flex;align-items:flex-start;min-width:0}
.ebs-gh button{border:0;background:none;font:inherit;cursor:pointer}
.ebs-gh button:disabled{cursor:default}
.ebs-gh-node{display:flex;flex:none;flex-direction:column;align-items:center;gap:.375rem;width:3.75rem;padding:.25rem 0;border-radius:var(--radius);text-align:center}
.ebs-gh-node:focus-visible,.ebs-gh .ebs-gh-chip:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs-gh-bub{position:relative;display:flex;align-items:center;justify-content:center;width:2.5rem;height:2.5rem;border:1px solid transparent;border-radius:var(--button-radius);background-color:var(--muted);color:var(--muted-foreground);transition:background-color .375s cubic-bezier(.4,0,.2,1),border-color .375s,color .375s cubic-bezier(.4,0,.2,1),box-shadow .15s}
.ebs-gh-bub>svg{width:1.25rem;height:1.25rem}
.ebs-gh-name{font-size:.6875rem;line-height:.875rem;font-weight:600;white-space:nowrap;transition:color .2s}
.ebs-gh-node.todo .ebs-gh-name{color:var(--muted-foreground);font-weight:500}
.ebs-gh .ebs-gh-chip{position:relative;z-index:1;display:inline-flex;flex:none;align-items:center;gap:.125rem;height:1.5rem;margin-inline:.125rem;padding:0 .3125rem;border:1px solid transparent;border-radius:var(--badge-radius);background-color:var(--secondary);color:var(--muted-foreground);font-size:.75rem;line-height:1rem;font-weight:600;white-space:nowrap;transition:background-color .375s,border-color .375s,color .375s,box-shadow .15s}
.ebs-gh-chip>svg{flex:none;width:.875rem;height:.875rem}
.ebs-gh-t{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.ebs-gh-sign{display:none}
.ebs-gh-chip:is(.wait,.done,.redo,.fail) .ebs-gh-sign{display:flex}
.ebs-gh-sign svg{width:.75rem;height:.75rem;stroke-width:3}
.ebs-gh-node:is(.current,.wait) .ebs-gh-bub,.ebs-gh .ebs-gh-chip:is(.current,.wait){border-color:var(--button-border);background-color:var(--primary);background-image:var(--button-image);box-shadow:var(--button-shadow);color:var(--primary-foreground)}
.ebs-gh-node.done .ebs-gh-bub,.ebs-gh .ebs-gh-chip.done{background-color:color-mix(in oklab,var(--primary) 12%,var(--background));box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--primary) 32%,transparent);color:var(--primary)}
.dark .ebs-gh-node.done .ebs-gh-bub,.dark .ebs-gh .ebs-gh-chip.done{background-color:color-mix(in oklab,var(--primary) 18%,var(--background));box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--primary) 40%,transparent)}
.ebs-gh-node.redo .ebs-gh-bub,.ebs-gh .ebs-gh-chip.redo{background-color:var(--warning-subtle);color:var(--warning-subtle-foreground)}
.ebs-gh-node.fail .ebs-gh-bub,.ebs-gh .ebs-gh-chip.fail{border-color:var(--button-destructive-border);background-color:var(--destructive);box-shadow:var(--button-destructive-shadow);color:var(--destructive-foreground)}
.ebs-gh-node:enabled:hover .ebs-gh-bub,.ebs-gh .ebs-gh-chip:enabled:hover{box-shadow:0 0 0 3px color-mix(in oklab,var(--ring) 22%,transparent)}
.ebs-gh .ebs-gh-acc{max-width:7rem;overflow:hidden;transition:max-width .525s cubic-bezier(.4,0,.2,1),margin .525s cubic-bezier(.4,0,.2,1),padding .525s cubic-bezier(.4,0,.2,1),opacity .3s,scale .6s cubic-bezier(.34,1.56,.64,1) .15s,background-color .375s,color .375s,box-shadow .15s}
.ebs-gh .ebs-gh-acc.gone{max-width:0;margin-inline:0;padding-inline:0;border-width:0;opacity:0;scale:.3}
.ebs-gh .ebs-gh-acc.chosen{box-shadow:inset 0 0 0 1px var(--input);color:var(--foreground)}
.ebs-gh-acc>svg{display:none}
.ebs-gh-n{font-variant-numeric:tabular-nums}
.ebs-gh-acc.chosen .ebs-gh-n{animation:ebs-count .3s cubic-bezier(.34,1.56,.64,1)}
.ebs-gh-badge{position:absolute;inset-block-end:-.125rem;inset-inline-end:-.125rem;display:none;align-items:center;justify-content:center;width:1.125rem;height:1.125rem;border-radius:var(--badge-radius);background-color:var(--background);color:var(--foreground);box-shadow:0 0 0 1px var(--border)}
.ebs-gh-node:is(.wait,.done,.redo,.fail) .ebs-gh-badge{display:flex}
.ebs-gh-badge svg{width:.625rem;height:.625rem;stroke-width:3}
.ebs-gh-ok{color:var(--success)}
.ebs-gh-badge .ebs-gh-warn{color:var(--warning)}
.ebs-gh-badge .ebs-gh-bad{color:var(--destructive)}
.ebs-gh .ebs-spin{animation-duration:1.4s}
.ebs-gh-wire{position:relative;display:flex;flex:1 1 0;align-items:center;min-width:1.5rem;height:3rem;margin-inline:-.375rem}
.ebs-gh-seg{position:relative;flex:1 1 0;min-width:.5rem;height:2px;background-image:linear-gradient(90deg,currentColor 50%,transparent 50%);background-size:8px 2px;color:var(--border);transition:color .45s}
.ebs-gh-seg.armed{color:var(--muted-foreground)}
.ebs-gh-seg.wait{color:var(--foreground)}
.ebs-gh-seg.live{color:var(--success)}
.ebs-gh-seg.redo{color:var(--warning)}
.ebs-gh-seg.fail{color:var(--destructive)}
.ebs-gh.over :is(.ebs-gh-bub,.ebs-gh-chip){animation:ebs-bump .45s cubic-bezier(.34,1.56,.64,1)}
.ebs-gh.over .ebs-gh-chip{animation-delay:.15s}
.ebs-gh.over .ebs-gh-wire~.ebs-gh-node .ebs-gh-bub{animation-delay:.3s}
.ebs-gh.over .ebs-gh-wire~.ebs-gh-wire~.ebs-gh-node .ebs-gh-bub{animation-delay:.6s}
.ebs-gh.over .ebs-gh-node:last-child .ebs-gh-bub::after{content:'';position:absolute;inset:-.375rem;border:2px solid var(--success);border-radius:inherit;opacity:0;animation:ebs-ring .7s cubic-bezier(.4,0,.2,1) .7s 2}
.ebs-gh-dots{position:absolute;inset:0;color:var(--foreground);pointer-events:none}
.ebs-gh-seg.redo~.ebs-gh-dots{color:var(--warning)}
.ebs-gh-seg.fail~.ebs-gh-dots{color:var(--destructive)}
.ebs-gh-dots i{position:absolute;top:calc(50% - .1875rem);inset-inline-start:0;width:.375rem;height:.375rem;border-radius:9999px;background-color:currentColor;opacity:0}
.ebs-gh-dots.through i{animation:ebs-travel 2.7s linear infinite}
.ebs-gh-dots.rush i{animation:ebs-travel 1.35s linear infinite}
.ebs-gh-dots.stopmid i{animation:ebs-stop-mid 2.4s cubic-bezier(.3,0,.3,1) infinite}
.ebs-gh-dots.stopend i{animation:ebs-stop-end 2.7s cubic-bezier(.3,0,.3,1) infinite}
.ebs-gh-dots.ping i{opacity:1;animation:ebs-ping 2.25s cubic-bezier(.45,0,.55,1) infinite alternate}
.ebs-gh-dots.bouncemid i{animation:ebs-bounce-mid 2.25s cubic-bezier(.3,0,.3,1) infinite}
.ebs-gh-dots.bounceend i{animation:ebs-bounce-end 2.25s cubic-bezier(.3,0,.3,1) infinite}
.ebs-gh-dots i+i{animation-delay:-1.35s}
.ebs-gh-dots.ping i+i{display:none}
.ebs-gh-dots.late i{animation-delay:1.2s}
.ebs-gh-dots.late i+i{animation-delay:2.55s}
.ebs-gh-dots.ping.late i{opacity:0}
.ebs-gh-chip:is(.current,.redo){animation:ebs-knock 2.4s cubic-bezier(.3,0,.3,1) infinite}
.just-done :is(.ebs-gh-badge,.ebs-gh-sign){animation:ebs-pop .375s cubic-bezier(.34,1.56,.64,1) .3s backwards}
.just-lit .ebs-gh-bub{transition-delay:1.2s;animation:ebs-unlit 1.2s steps(1,end),ebs-bump .525s cubic-bezier(.34,1.56,.64,1) 1.2s}
.ebs-gh .ebs-gh-chip.just-lit{transition-delay:1.2s;animation:ebs-unlit 1.2s steps(1,end),ebs-bump .525s cubic-bezier(.34,1.56,.64,1) 1.2s,ebs-knock 2.4s cubic-bezier(.3,0,.3,1) 1.725s infinite}
.just-lit .ebs-gh-name{transition-delay:1.2s}
.ebs-gh-seg.run{animation:ebs-hold 1.2s steps(1,end)}
.ebs-gh-seg.run::after{content:'';position:absolute;inset:0;background-image:linear-gradient(90deg,var(--success) 50%,transparent 50%);background-size:8px 2px;animation:ebs-wave .675s cubic-bezier(.4,0,.2,1) .525s both}
.ebs-gh-seg.run:dir(rtl)::after{animation-name:ebs-wave-rtl}
@keyframes ebs-travel{0%{inset-inline-start:0;opacity:0}10%,90%{opacity:1}100%{inset-inline-start:calc(100% - .375rem);opacity:0}}
@keyframes ebs-stop-mid{0%{inset-inline-start:0;opacity:0}15%{opacity:1}60%{inset-inline-start:calc(50% - 2.25rem);opacity:1}100%{inset-inline-start:calc(50% - 2.25rem);opacity:0}}
@keyframes ebs-stop-end{0%{inset-inline-start:0;opacity:0}12%{opacity:1}65%,100%{inset-inline-start:calc(100% - .5rem)}65%{opacity:1}100%{opacity:0}}
@keyframes ebs-ping{from{inset-inline-start:.125rem}to{inset-inline-start:calc(100% - .5rem)}}
@keyframes ebs-bounce-mid{0%{inset-inline-start:0;opacity:0}12%{opacity:1}50%{inset-inline-start:calc(50% - 2.25rem);opacity:1}62%{inset-inline-start:calc(50% - 2.75rem)}100%{inset-inline-start:.5rem;opacity:0}}
@keyframes ebs-stop-mid-tight{0%{inset-inline-start:0;opacity:0}15%{opacity:1}60%{inset-inline-start:calc(50% - 1.2rem);opacity:1}100%{inset-inline-start:calc(50% - 1.2rem);opacity:0}}
@keyframes ebs-bounce-mid-tight{0%{inset-inline-start:0;opacity:0}12%{opacity:1}50%{inset-inline-start:calc(50% - 1.2rem);opacity:1}62%{inset-inline-start:0}100%{inset-inline-start:0;opacity:0}}
@keyframes ebs-bounce-end{0%{inset-inline-start:0;opacity:0}12%{opacity:1}50%{inset-inline-start:calc(100% - .5rem);opacity:1}62%{inset-inline-start:calc(100% - 1rem)}100%{inset-inline-start:.5rem;opacity:0}}
@keyframes ebs-knock{0%,55%,75%,100%{transform:none}62%{transform:translateX(2px)}}
@keyframes ebs-pop{from{opacity:0;transform:scale(.4)}}
@keyframes ebs-bump{45%{transform:scale(1.14)}}
@keyframes ebs-ring{from{opacity:.55;transform:scale(.85)}to{opacity:0;transform:scale(1.3)}}
@keyframes ebs-count{from{opacity:0;transform:translateY(-.5rem)}}
@keyframes ebs-unlit{from,to{background-image:none}}
@keyframes ebs-hold{from,to{color:var(--muted-foreground)}}
@keyframes ebs-wave{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
@keyframes ebs-wave-rtl{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0)}}
@container ebs-page (width>40rem){
.ebs-g-wrap{gap:2rem;padding:2.5rem 1.5rem 3rem}
.ebs-g-stage{gap:1.5rem}
.ebs-guide h1,.ebs-g-head h2{font-size:1.5rem;line-height:2rem}
.ebs-guide .ebs-wait h1{font-size:1.25rem;line-height:1.75rem}
.ebs-af-body{gap:1.5rem}
.ebs-kv{grid-template-columns:minmax(6rem,10rem) minmax(0,1fr);padding-inline:1.5rem}
.ebs-kv .ebs-copyrow{flex-wrap:nowrap}
.ebs-g-actions{flex-direction:row;flex-wrap:wrap;align-items:center}
.ebs-g-on{flex:1 1 auto;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:flex-end;text-align:start}
.ebs-gw-flow{padding:1.25rem 1rem;font-size:inherit;line-height:inherit}
.ebs-gw-bub{width:3rem;height:3rem}
.ebs-gw-wire{flex-grow:1;height:3rem;min-width:1.5rem}
.ebs-gw-sub{display:block}
.ebs-gh-node{width:6rem;padding-inline:.25rem}
.ebs-gh-bub{width:3rem;height:3rem}
.ebs-gh-bub>svg{width:1.5rem;height:1.5rem}
.ebs-gh-name{font-size:.875rem;line-height:1.25rem}
.ebs-gh .ebs-gh-chip{gap:.25rem;height:1.75rem;margin-inline:.375rem;padding-inline:.625rem}
.ebs-gh-t{position:static;width:auto;height:auto;clip-path:none}
.ebs-gh-acc>svg{display:block}
.ebs-gh-wire{min-width:2.5rem;height:3.5rem;margin-inline:-1.125rem}
}
@container ebs-page (width<20rem){
.ebs-kv>dd>.ebs-lgrow{flex-basis:100%}
.ebs-g-switch{gap:.5rem}
.ebs-gw-flow{padding-inline:.25rem}
.ebs-gw-wire{min-width:.5rem}
.ebs-lrow>.ebs-lgrow:has(+.ebs-link){flex-basis:8rem}
.ebs-lrow>.ebs-lgrow+.ebs-link{margin-inline-start:auto}
.ebs-gh{padding-inline:.375rem}
.ebs-gh-node{width:3rem}
.ebs-gh-bub{width:2rem;height:2rem}
.ebs-gh-bub>svg{width:1rem;height:1rem}
.ebs-gh-badge{inset-block-end:-.25rem;inset-inline-end:-.25rem}
.ebs-gh .ebs-gh-chip{flex-direction:column;justify-content:center;height:auto;min-height:1.5rem;margin-inline:0;padding:.25rem .3125rem}
.ebs-gh-n{min-width:.875rem;text-align:center}
.ebs-gh-wire{height:2.5rem}
.ebs-gh-seg{min-width:0}
.ebs-gh-dots.stopmid i{animation-name:ebs-stop-mid-tight}
.ebs-gh-dots.bouncemid i{animation-name:ebs-bounce-mid-tight}
}
@container ebs-page (min-width:80rem){.ebs-g-wrap{max-width:64rem;padding:3.5rem 0 4rem}}
@media (prefers-reduced-motion:reduce){
.ebs-g-stage.moved,.ebs-gh *,.ebs-gh *::after,.ebs-gw-wire i{animation:none!important;transition:none!important}
.ebs-gh-dots,.ebs-gw-wire i,.ebs-gh-seg.run::after{display:none}
.ebs-caret{transition:none}
.ebs-how-body,.ebs-adv-body,.ebs-lctl.boxed,.ebs-set[data-answered] .ebs-lctl,.ebs-set[data-answered] .ebs-tick{animation-name:ebs-fade;animation-duration:.2s}
.ebs-set[data-answered] .ebs-lrow>.ebs-tick{animation-delay:0s}
}
.ebs-flow::before{content:'→'}
.ebs-flow:dir(rtl)::before{content:'←'}
@media (max-width:720px){.ebs{padding:1rem}}
.ebs-tx .ebs-af-wrap{gap:1rem}
.ebs-tx .ebs-af-head{flex-wrap:wrap}
.ebs-tx .ebs-af-head>div{flex:1 1 9rem}
.ebs-tx-alert{overflow:hidden;border:1px solid color-mix(in oklab,currentColor 12%,transparent);border-radius:var(--card-radius);animation:ebs-fade .24s ease-out backwards}
.ebs-tx-alert .ebs-lctl{flex-flow:row wrap;align-items:center;padding-inline:1rem}
.ebs-tx-alert .ebs-lctl-m{flex:1 1 18rem}
.ebs-tx-top{display:flex;flex-direction:column;gap:.75rem}
.ebs-tx-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 1rem}
.ebs-tx-tabs{display:flex;flex-wrap:wrap;gap:.25rem;max-width:100%;padding:.125rem;border-radius:min(var(--segmented-radius),1.125rem);background-color:var(--muted)}
.ebs-tx-tab{display:inline-flex;flex:1 1 auto;align-items:center;justify-content:center;gap:.5rem;min-height:2rem;padding-block:.25rem;padding-inline:.875rem .5rem;border:0;border-radius:var(--segmented-radius);background:transparent;color:color-mix(in oklab,var(--foreground) 90%,transparent);font-size:.875rem;line-height:1.25rem;font-weight:500;text-align:start;cursor:pointer}
.ebs-tx-tab>span{min-width:1.5rem;padding:.125rem .375rem;border-radius:var(--badge-radius);background-color:color-mix(in oklab,var(--foreground) 8%,transparent);color:var(--foreground);font-size:.75rem;line-height:1rem;text-align:center;font-variant-numeric:tabular-nums}
.ebs-tx-tab.todo>span{background-color:var(--warning-subtle);color:var(--warning-subtle-foreground);font-weight:600}
.ebs-tx-tab[aria-pressed=true]{background-color:var(--segmented-thumb);background-image:var(--segmented-thumb-image);box-shadow:var(--segmented-thumb-shadow);color:var(--foreground)}
:is(.ebs-tx-tab,.ebs-tx-go,.ebs-tx-clear):focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs-tx-when{font-size:.75rem}
.ebs-tx-filters{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.5rem}
.ebs-tx-search{position:relative;flex:1 1 16rem;min-width:0}
.ebs-tx-search .ebs-input{appearance:none;padding-inline:2.5rem;text-overflow:ellipsis}
.ebs-tx-search .ebs-input::-webkit-search-cancel-button{display:none}
.ebs-tx-go,.ebs-tx-clear{position:absolute;inset-block:.25rem;display:flex;align-items:center;justify-content:center;width:2rem;padding:0;border:0;border-radius:var(--control-radius);background:none;cursor:pointer}
.ebs .ebs-tx-go,.ebs .ebs-tx-clear{color:var(--muted-foreground)}
.ebs .ebs-tx-go:hover,.ebs .ebs-tx-clear:hover{color:var(--foreground)}
.ebs-tx-go{inset-inline-start:.25rem}
.ebs-tx-clear{inset-inline-end:.25rem}
.ebs-tx-go svg,.ebs-tx-clear svg{width:1rem;height:1rem}
.ebs-tx-menu{flex:0 1 13rem;min-width:10rem}
.ebs-tx-list{overflow:hidden;transition:opacity .2s ease}
.ebs-tx[data-busy] .ebs-tx-list{opacity:.55}
.ebs-tx-list>ul{margin:0;padding:0;list-style:none}
.ebs-tx-item+.ebs-tx-item,.ebs-tx-skel+.ebs-tx-skel{border-block-start:1px solid var(--border)}
.ebs-tx-row{display:grid;grid-template-columns:6.75rem 10rem minmax(0,1fr) auto minmax(7.5rem,auto) 1rem;align-items:center;column-gap:.75rem;width:100%;min-height:2.75rem;padding-block:.5rem;padding-inline:calc(1rem - 3px) 1rem;border:0;border-inline-start:3px solid transparent;background:none;font:inherit;text-align:start;cursor:pointer}
.ebs-tx-row:hover,.ebs-tx-row[aria-expanded=true]{background-color:color-mix(in oklab,var(--muted) 55%,transparent)}
.ebs-tx-row:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}
.ebs-tx-item.todo>.ebs-tx-row{border-inline-start-color:var(--warning);background-color:color-mix(in oklab,var(--warning-subtle) 45%,transparent)}
.ebs-tx-item.todo>.ebs-tx-row:hover{background-color:color-mix(in oklab,var(--warning-subtle) 70%,transparent)}
.ebs-tx-item.todo .ebs-tx-words>*>:first-child{font-weight:600}
.ebs-tx-row>*,.ebs-tx-meta>*{grid-row:1}
.ebs-tx-meta{display:contents}
.ebs-tx-date{grid-column:1;color:var(--muted-foreground);font-size:.75rem}
.ebs-tx-account{grid-column:2;display:flex;align-items:center;gap:.5rem;min-width:0;color:var(--muted-foreground);font-size:.75rem}
.ebs-tx-account .ebs-mark{width:1.5rem;height:1.5rem}
.ebs-tx-words{grid-column:3;display:flex;min-width:0}
.ebs-tx-words>*{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ebs-tx-tags{grid-column:4;display:flex;flex-direction:column;align-items:flex-start;gap:.25rem}
.ebs-tx-why.plain{color:var(--muted-foreground);font-weight:400}
.ebs-tx-amount{grid-column:5;justify-self:end;font-variant-numeric:tabular-nums;white-space:nowrap}
.ebs-tx-caret{grid-column:6}
.ebs-tx-head,.ebs-tx-bank,.ebs-tx-ref,.ebs-tx-none{display:none}
.ebs-tx-detail{display:flex;flex-direction:column;gap:.875rem;padding:.875rem 1rem 1rem;border-block-start:1px dashed var(--border);background-color:color-mix(in oklab,var(--muted) 30%,transparent);animation:ebs-slide .22s ease-out backwards}
.ebs-tx-cols{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:.75rem}
.ebs-tx-side{display:flex;flex-direction:column;gap:.5rem;min-width:0}
.ebs-tx-detail>.ebs-tx-cols{align-items:stretch}
.ebs-tx-box{padding:.75rem .875rem .875rem;border:1px solid var(--border);border-radius:var(--card-radius);background-color:var(--card)}
.ebs-tx-box>h2{display:flex;align-items:center;gap:.5rem;padding-block-end:.5rem;border-block-end:1px solid var(--border);font-size:.875rem;line-height:1.25rem;font-weight:600}
.ebs-tx-box>h2>svg{box-sizing:border-box;flex:none;width:1.5rem;height:1.5rem;padding:.3125rem;border-radius:calc(var(--radius) - .25rem);background-color:var(--muted)}
.ebs-tx-side.just>:not(h2){animation:ebs-fade .24s ease-out backwards}
.ebs-tx-fields{display:grid;grid-template-columns:minmax(6.5rem,10rem) minmax(0,1fr);align-items:baseline;gap:.25rem 1rem;margin:0}
.ebs-tx-fields>div{display:contents}
.ebs-tx-fields dt{color:var(--muted-foreground);font-size:.75rem;overflow-wrap:anywhere}
.ebs-tx-fields dd{min-width:0;margin:0;overflow-wrap:anywhere}
.ebs-tx-other{margin-block-start:.75rem;padding-block-start:.75rem;border-block-start:1px solid color-mix(in oklab,currentColor 20%,transparent)}
.ebs-tx-other>h3{margin-block-end:.25rem;font-size:.875rem;line-height:1.25rem;font-weight:600}
.ebs-tx-other dd{color:var(--foreground)}
.ebs-tx-was{display:flex;flex-wrap:wrap;gap:0 .5rem}
.ebs-tx-changed{padding-inline:.375rem;border-radius:calc(var(--radius) - .25rem);background-color:var(--warning-subtle);color:var(--warning-subtle-foreground);font-weight:600}
.ebs-tx-will{font-size:.875rem;overflow-wrap:anywhere}
.ebs-tx-done{display:inline-flex;align-items:center;gap:.375rem;font-size:.875rem;font-weight:500}
.ebs-tx-done>svg{flex:none;width:1rem;height:1rem;color:var(--success);animation:ebs-tick .18s cubic-bezier(.2,.8,.2,1) .12s backwards}
.ebs-tx-row .ebs-tx-done{font-size:.75rem}
.ebs-tx-acts{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;padding-block-start:.125rem}
.ebs-tx-raw{padding-block-start:.5rem;border-block-start:1px solid var(--border)}
.ebs-tx-fold{display:flex;align-items:center;gap:.5rem;padding:.25rem 0;border:0;border-radius:var(--control-radius);background:none;font:inherit;font-size:.875rem;font-weight:500;text-align:start;cursor:pointer}
.ebs .ebs-tx-fold{color:var(--muted-foreground)}
.ebs .ebs-tx-fold:hover{color:var(--foreground)}
.ebs-tx-fold:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.ebs-tx-raw>.ebs-tx-cols{padding-block-start:.625rem;animation:ebs-slide .22s ease-out backwards}
.ebs-tx-raw .ebs-pre{align-self:stretch;max-height:16rem;overflow:auto}
.ebs-tx-raw .ebs-btn{align-self:flex-start}
.ebs-tx-todo{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;padding:.625rem 1rem;border:1px solid color-mix(in oklab,currentColor 12%,transparent);border-radius:var(--card-radius);box-shadow:inset 0 1px 0 0 var(--surface-highlight);background-color:color-mix(in oklab,var(--warning-subtle) 60%,transparent);color:var(--warning-subtle-foreground);animation:ebs-fade .24s ease-out backwards}
.ebs-tx-todo>svg{flex:none;width:1.25rem;height:1.25rem}
.ebs-tx-todo>span{max-width:calc(100% - 2rem)}
.ebs .ebs-tx-todo>.ebs-link{color:inherit;font-weight:500}
.ebs-tx-skel{display:grid;grid-template-columns:6.75rem 10rem minmax(0,1fr) 7.5rem;align-items:center;column-gap:.75rem;min-height:2.75rem;padding:.5rem 1rem}
.ebs-tx-skel i{height:.75rem;width:4.5rem;border-radius:calc(var(--radius) - .25rem);background-color:var(--muted)}
.ebs-tx-skel i:nth-child(2){width:7rem}
.ebs-tx-skel i:nth-child(3){width:62%}
.ebs-tx-skel:nth-child(3n+2) i:nth-child(3){width:78%}
.ebs-tx-skel:nth-child(3n) i:nth-child(3){width:48%}
.ebs-tx-skel i:nth-child(4){width:3.5rem;justify-self:end}
.ebs-tx-empty{display:flex;flex-direction:column;align-items:center;gap:.5rem;padding:2rem;text-align:center;text-wrap:balance;overflow-wrap:anywhere}
.ebs-tx-empty>svg{width:5rem;height:5rem;margin-block-end:.5rem;padding:1.25rem;border-radius:9999px;background-color:var(--muted)}
.ebs-tx-empty>strong{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-.025em}
.ebs-tx-empty>span{max-width:24rem;color:var(--muted-foreground);line-height:1.625}
.ebs-tx-empty>.ebs-btn{margin-block-start:.5rem}
.ebs-tx-more{display:flex;flex-direction:column;align-items:center;gap:.375rem}
.ebs-tx-foot{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem}
.ebs-tx-foot>.ebs-small{flex:1 1 16rem}
.ebs-tx-foot>.ebs-pre{flex:1 0 100%;min-width:0;max-height:16rem;overflow:auto}
@container ebs-page (max-width:34rem){
.ebs-tx .ebs-tx-reload,.ebs-tx-more>.ebs-btn,.ebs-tx-foot>.ebs-btn,.ebs-tx-acts>.ebs-btn{flex:1 0 100%;width:100%}
.ebs-tx-tabs{width:100%}
.ebs-tx-tab{gap:.3125rem;padding-inline:.5rem .25rem;font-size:.75rem}
.ebs-tx-tab>span{min-width:1.25rem;padding-inline:.3125rem}
.ebs-tx-menu{flex:1 1 max-content;min-width:0;max-width:100%}
.ebs-tx-fields{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}
}
@container ebs-page (width<56rem){
.ebs-tx-row{grid-template-columns:minmax(0,1fr) auto;gap:.25rem .75rem;padding-block:.625rem;padding-inline:calc(.75rem - 3px) .75rem}
.ebs-tx-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .625rem;grid-area:2/1/3/3;min-width:0;padding-inline-end:1.5rem}
.ebs-tx-tags{display:contents}
.ebs-tx-why{max-width:100%;white-space:normal}
.ebs-tx-account{max-width:100%}
.ebs-tx-account .ebs-mark{width:1.25rem;height:1.25rem}
.ebs-tx-words{grid-area:1/1}
.ebs-tx-words>*{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere;white-space:normal}
.ebs-tx-amount{grid-area:1/2;align-self:start}
.ebs-tx-caret{grid-area:2/2;justify-self:end}
.ebs-tx-detail{padding-inline:.75rem}
.ebs-tx-skel{grid-template-columns:minmax(0,1fr) 4rem;padding:.75rem;min-height:3.75rem}
.ebs-tx-skel i:nth-child(-n+2){display:none}
}
@container ebs-page (width<24rem){
.ebs-tx-other .ebs-tx-fields{grid-template-columns:minmax(0,1fr);row-gap:0}
.ebs-tx-other dd{margin-block-end:.375rem}
}
@container ebs-page (width<20rem){
.ebs-lctl-m{gap:.5rem}
.ebs-lctl.boxed,.ebs-kv .ebs-lctl{padding-inline:.625rem}
.ebs-tx-fields{grid-template-columns:minmax(0,1fr);row-gap:0}
.ebs-tx-fields dd{margin-block-end:.375rem}
}
@container ebs-page (min-width:56rem){.ebs-tx-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-height:640px){@container ebs-page (min-width:56rem){
.ebs-tx .ebs-af-head{position:sticky;inset-block-start:0;z-index:10;margin-block:-1rem;padding-block:1rem}
.ebs-tx .ebs-af-head::before{content:'';position:absolute;z-index:-1;inset-block:0;inset-inline-start:50%;width:100cqi;margin-inline-start:-50cqi;border-block-end:1px solid transparent;background-color:color-mix(in oklab,var(--background) 80%,transparent);-webkit-backdrop-filter:blur(1.5rem);backdrop-filter:blur(1.5rem);transition:border-color .2s}
@supports (backdrop-filter:blur(0)){.ebs-tx .ebs-af-head::before{background-color:color-mix(in oklab,var(--background) 60%,transparent)}}
.ebs-tx .ebs-af-head[data-stuck]::before{border-color:var(--border)}
.ebs-tx :is(button,input,h2,pre):not(.ebs-af-head *){scroll-margin-block-start:5.5rem}
}}
@container ebs-page (min-width:80rem){
.ebs-tx .ebs-af-wrap{max-width:none;padding-inline:2.5rem}
.ebs-tx-search{flex:0 1 28rem}
.ebs-tx-head,.ebs-tx-row{grid-template-columns:6.75rem 9rem 10rem minmax(8rem,1fr) auto 7rem minmax(8rem,auto) 1rem}
.ebs-tx-head{display:grid;align-items:center;column-gap:.75rem;min-height:2.25rem;padding:.25rem 1rem;border-block-end:1px solid var(--border);color:var(--muted-foreground);font-size:.75rem;font-weight:600}
.ebs-tx-head>:nth-child(5){grid-column:6}
.ebs-tx-head>:nth-child(6){grid-column:7;justify-self:end}
.ebs-tx-bank,.ebs-tx-ref{display:block;color:var(--muted-foreground)}
.ebs-tx-bank{grid-column:3;font-size:.75rem}
.ebs-tx-ref{grid-column:6}
.ebs-tx-none{display:inline}
.ebs-tx-account>.unlinked{display:none}
.ebs-tx-words{grid-column:4}
.ebs-tx-tags{grid-column:5}
.ebs-tx-amount{grid-column:7}
.ebs-tx-caret{grid-column:8}
.ebs-tx-detail>*{max-width:70rem}
}
@container ebs-page (min-width:90rem){.ebs-tx-head,.ebs-tx-row{grid-template-columns:6.75rem 12rem 15rem minmax(12rem,1fr) auto 8rem minmax(8rem,auto) 1rem}}
@media (prefers-reduced-motion:reduce){.ebs-tx-detail,.ebs-tx-alert,.ebs-tx-todo,.ebs-tx-side.just>:not(h2),.ebs-tx-raw>.ebs-tx-cols,.ebs-tx-done>svg{animation-name:ebs-fade;animation-duration:.2s;animation-delay:0s}}
`;
