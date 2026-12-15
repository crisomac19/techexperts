// Contrast check for site/app/css (tokens.css, app.css, board.css, pros.css, notify.css, tim.css). Run: node docs/design/visual/css/check-app.mjs
// Parses tokens.css, resolves var() chains for light and dark, computes WCAG ratios, composites glass over 11 worst-case backdrops.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const APPCSS = fileURLToPath(new URL('../../../../site/app/css/', import.meta.url));
const css = fs.readFileSync(APPCSS + 'tokens.css','utf8');
const readApp = (f) => fs.readFileSync(APPCSS + f,'utf8');
const decls = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m=>[m[1],m[2].trim()]));
const root = decls(css.match(/\n:root \{([\s\S]*?)\n\}/)[1]);
const darkOv = decls(css.match(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/)[1]);
const darkMq = decls(css.match(/:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n  \}/)[1]);
// parity: media dark block == override block (minus color-scheme)
let parity = true;
for (const k of new Set([...Object.keys(darkOv),...Object.keys(darkMq)])) { if (k==='color-scheme') continue; if (darkOv[k]!==darkMq[k]) { parity=false; console.log('PARITY MISMATCH',k,darkOv[k],darkMq[k]); } }
console.log('dark block parity:', parity);
const themes = { light: root, dark: { ...root, ...darkOv } };
const resolve = (t, v, d=0) => { let s = t[v]; if (s===undefined) throw new Error('undef '+v); const m = s.match(/^var\((--[\w-]+)\)$/); return m && d<10 ? resolve(t,m[1],d+1) : s; };
const parse = (s) => { s=s.trim(); if (s[0]==='#') return [...[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)),1]; const m=s.match(/rgb\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/); if(!m) throw new Error('bad '+s); return [+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]; };
const col = (t, name) => parse(resolve(t,name));
const lin = c => (c/=255)<=0.04045? c/12.92 : ((c+0.055)/1.055)**2.4;
const L = ([r,g,b]) => 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);
const ratio = (a,b) => { const x=L(a),y=L(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
const over = (fg,bg) => [0,1,2].map(i=>fg[i]*fg[3]+bg[i]*(1-fg[3]));
let fails = 0; const rows=[];
function check(theme, label, fgN, bgN, min, extra) {
  const t = themes[theme]; const fg=col(t,fgN); let bg=col(t,bgN);
  const r = ratio(fg.slice(0,3), bg.slice(0,3));
  const ok = r>=min; if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} ${theme.padEnd(5)} ${r.toFixed(2).padStart(5)} (min ${min}) ${label}`);
}
const T = (fg,bg,label,min=4.5)=>['light','dark'].forEach(th=>check(th,label,fg,bg,min));
// text on surfaces
for (const bg of ['--color-bg','--color-surface']) {
  T('--color-text',bg,`text on ${bg}`); T('--color-text-muted',bg,`muted on ${bg}`); T('--color-link',bg,`link on ${bg}`);
  T('--color-error',bg,`error text on ${bg}`); T('--color-success',bg,`success text on ${bg}`); T('--color-warning',bg,`warning text on ${bg}`); T('--color-info',bg,`info text on ${bg}`);
  T('--color-field-border',bg,`field border on ${bg} (3:1 non-text)`,3);
  T('--color-focus',bg,`focus ring on ${bg} (3:1)`,3);
}
// buttons
T('--color-on-primary','--color-primary','primary button label'); T('--color-on-primary','--color-primary-hover','primary button hover label');
T('--color-primary','--color-bg','primary button fill vs page (3:1)',3); T('--color-primary','--color-surface','primary button fill vs card (3:1)',3);
// field: input bg = surface-sunken? we use --color-surface in light and bg in dark
// banners
for (const k of ['success','warning','error','info']) { T('--color-text',`--color-${k}-bg`,`text on ${k} banner`); T(`--color-${k}`,`--color-${k}-bg`,`${k} icon on banner bg (3:1 non-text)`,3); }
// skeleton vs surface informational only (decorative)
T('--color-bg','--color-error','destructive button label (light-gray/dark-blue on error)');
// google button
for (const th of ['light','dark']) {
  const t = themes[th];
  const gf = th==='light'?'--google-light-fill':'--google-dark-fill', gs= th==='light'?'--google-light-stroke':'--google-dark-stroke', gt= th==='light'?'--google-light-text':'--google-dark-text';
  check(th,'Google label on fill',gt,gf,4.5);
  check(th,'Google stroke vs card (3:1)',gs,'--color-surface',3);
  check(th,'Google fill vs card (info only >=1.0)',gf,'--color-surface',1);
}
// glass: surface over worst backdrops
const backdrops = { white:[255,255,255,1], black:[0,0,0,1], darkBlue:[15,30,51,1], deepNavy:[30,58,95,1], teal:[42,111,127,1], sage:[63,167,150,1], mint:[140,203,155,1], honey:[242,196,109,1], coral:[242,140,91,1], terracotta:[224,103,79,1], lightGray:[244,246,248,1] };
function glass(theme,label,surfaceN,textN,min=4.5){
  const t=themes[theme]; const s=col(t,surfaceN); const tx=col(t,textN);
  let worst=99, wn='';
  for (const [n,b] of Object.entries(backdrops)) { const comp=over(s,b); const r=ratio(tx.slice(0,3),comp); if(r<worst){worst=r;wn=n;} }
  const ok=worst>=min; if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} ${theme.padEnd(5)} ${worst.toFixed(2).padStart(5)} (min ${min}) ${label} [worst backdrop: ${wn}]`);
}
for (const th of ['light','dark']) {
  glass(th,'tab/nav bar label (glass-text on glass-surface)','--glass-surface','--glass-text');
  glass(th,'tab bar active label (glass-active on glass-surface)','--glass-surface','--glass-active');
  glass(th,'sheet text on glass-surface-strong','--glass-surface-strong','--glass-text');
  glass(th,'sheet link on glass-surface-strong','--glass-surface-strong','--color-link');
  glass(th,'sheet muted on glass-surface-strong','--glass-surface-strong','--color-text-muted');
  glass(th,'toast text on glass-inverse','--glass-inverse','--glass-text-inverse');
  glass(th,'sheet error text on strong','--glass-surface-strong','--color-error');
  glass(th,'focus ring on tab glass (3:1)','--glass-surface','--glass-focus',3);
  // active bg wash over glass: label must still pass
}
// active pill: glass-active-bg over glass-surface over backdrop -> text glass-active
for (const th of ['light','dark']) { const t=themes[th]; const s=col(t,'--glass-surface'), a=col(t,'--glass-active-bg'), tx=col(t,'--glass-active'); let worst=99,wn='';
  for (const [n,b] of Object.entries(backdrops)) { const comp=over(a,over(s,b)); const r=ratio(tx.slice(0,3),comp); if(r<worst){worst=r;wn=n;} }
  const ok=worst>=4.5; if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} ${th.padEnd(5)} ${worst.toFixed(2).padStart(5)} (min 4.5) active tab label on its pill [worst backdrop: ${wn}]`); }
// reduced-transparency fallbacks
for (const th of ['light','dark']) { check(th,'opaque glass fallback: text','--glass-text','--glass-opaque',4.5); check(th,'opaque fallback: active','--glass-active','--glass-opaque',4.5); }

// ============================ v2 job board (board.css) ============================
const TINT = { primary:'--color-primary-bg', success:'--color-success-bg', info:'--color-info-bg', error:'--color-error-bg', warning:'--color-warning-bg', sunken:'--color-surface-sunken' };
// chips: text on tint (all statuses and bands), icon accent vs its tint (3:1), ring vs tint (3:1 where it carries meaning)
for (const [k,bg] of Object.entries(TINT)) T('--color-text',bg,`chip text on ${k} tint`);
T('--color-text','--color-surface','chip text on card (open outline chip)');
T('--color-text-muted','--color-surface','open chip icon on card (3:1)',3);
T('--color-primary','--color-primary-bg','assigned / in progress icon on tint (3:1)',3);
T('--color-success','--color-success-bg','done / verified icon on tint (3:1)',3);
T('--color-info','--color-info-bg','needs pro icon on tint (3:1)',3);
T('--color-text-muted','--color-surface-sunken','cancelled icon on tint (3:1)',3);
T('--color-text','--color-surface-sunken','reopened icon and ring on tint (3:1)',3);
T('--color-error','--color-error-bg','urgent icon and ring on tint (3:1)',3);
T('--color-warning','--color-warning-bg','soon icon and ring on tint (3:1)',3);
T('--color-field-border','--color-surface','open chip ring vs card (3:1)',3);
T('--color-primary','--color-surface','in progress ring vs card (3:1)',3);
T('--color-success','--color-surface','verified ring vs card (3:1)',3);
T('--color-error','--color-surface','urgent ring and edge vs card (3:1)',3);
T('--color-warning','--color-surface','soon ring and edge vs card (3:1)',3);
// job card
T('--color-text','--color-surface','job title on card'); T('--color-text-muted','--color-surface','job meta on card'); T('--color-error','--color-surface','overdue date on card');
T('--color-text','--color-surface-sunken','job card pressed: title on sunken'); T('--color-text-muted','--color-surface-sunken','job card pressed: meta on sunken'); T('--color-error','--color-surface-sunken','job card pressed: overdue on sunken');
T('--color-focus','--color-surface','job card focus ring on card (3:1)',3); T('--color-focus','--color-bg','job card focus ring on page (3:1)',3);
// avatar
T('--color-on-primary','--color-primary','avatar initials on fill'); T('--color-text-muted','--color-surface','unassigned avatar icon on card'); T('--color-field-border','--color-surface','unassigned avatar ring on card (3:1)',3);
// tag
T('--color-text','--color-surface-sunken','tag text on sunken');
// photo label and placeholders
T('--color-bg','--color-text','Before/After label (solid backing)'); T('--color-text','--color-surface-sunken','placeholder text on sunken'); T('--color-text-muted','--color-surface-sunken','placeholder icon on sunken (3:1)',3); T('--color-text-muted','--color-surface','photo caption on card');
T('--color-surface-sunken','--color-surface','photo frame vs card (info)',1);
// picker
T('--color-field-border','--color-surface','picker button border vs card (3:1)',3); T('--color-error','--color-surface','picker error text on card');
// invite
T('--color-text','--color-surface-sunken','invite code on sunken'); T('--color-text-muted','--color-surface-sunken','expired invite code on sunken'); T('--color-text-muted','--color-surface','invite meta on card');
T('--color-text','--color-success-bg','Copied button text on success tint'); T('--color-success','--color-success-bg','Copied button icon (3:1)',3);
// members, critical button
T('--color-error','--color-surface','Remove (critical quiet button) on card'); T('--color-link','--color-surface','quiet button on card');
// fair share
T('--color-text','--color-surface','fair-share name and count on card'); T('--color-text-muted','--color-surface','fair-share total on card');
// offline banner (sticky): text and icon on sunken, border
T('--color-text','--color-surface-sunken','offline banner text'); T('--color-text-muted','--color-surface-sunken','offline banner icon (3:1)',3); T('--color-text-muted','--color-surface-sunken','banner meta text on sunken');
T('--color-text','--color-bg','offline banner on page: text vs page (info)',1);
// FAB: label, ring and focus on strong glass over the worst backdrop
for (const th of ['light','dark']) {
  glass(th,'FAB label (glass-active on glass-surface-strong)','--glass-surface-strong','--glass-active');
  glass(th,'FAB ring (3:1)','--glass-surface-strong','--glass-active',3);
  glass(th,'FAB focus ring (3:1)','--glass-surface-strong','--glass-focus',3);
  check(th,'FAB opaque fallback: label','--glass-active','--glass-opaque',4.5);
  check(th,'FAB increased-contrast: label on opaque','--color-text','--glass-opaque',4.5);
  glass(th,'toast Undo action on glass-inverse','--glass-inverse','--glass-text-inverse');
}
T('--color-text','--color-surface-sunken','offline-disabled button label on sunken'); T('--color-field-border','--color-surface','offline-disabled button dashed edge vs card (3:1)',3); T('--color-text-muted','--color-surface','btn__why text on card'); T('--color-text-muted','--color-bg','btn__why text on page'); T('--color-text','--glass-opaque','disabled FAB label'); T('--color-field-border','--glass-opaque','disabled FAB ring (3:1)',3);
// v2 screens (flow spec job-board.md)
T('--color-on-primary','--color-primary','selected filter chip label'); T('--color-primary','--color-bg','selected filter chip fill vs page (3:1)',3); T('--color-primary','--color-surface','selected filter chip fill vs card (3:1)',3);
T('--color-text','--color-surface','unselected filter chip label'); T('--color-field-border','--color-bg','unselected filter chip edge vs page (3:1)',3); T('--color-text','--color-surface-sunken','suggest chip label');
T('--color-text-muted','--color-surface-sunken','dimmed button label on sunken'); T('--color-text-muted','--color-bg','dimmed quiet button label on page'); T('--color-text-muted','--color-surface','dimmed list row on card'); T('--color-field-border','--color-surface-sunken','dimmed button dashed edge vs its fill (3:1)',3);
T('--color-error','--color-surface','Leave household row text on card'); T('--color-text-muted','--color-bg','freshness line on page'); T('--color-text-muted','--color-surface','fair-share note on card');
T('--color-text','--color-surface','choice-card title'); T('--color-text-muted','--color-surface','choice-card text'); T('--color-text','--color-surface','radio choice label'); T('--color-primary','--color-surface','checked choice ring vs card (3:1)',3); T('--color-field-border','--color-surface','unchecked choice edge (3:1)',3);
T('--color-text','--color-surface','job detail fact value'); T('--color-text-muted','--color-surface','job detail fact label on card'); T('--color-text-muted','--color-bg','job detail fact label on page');
T('--color-error','--color-surface','field error on card');
for (const th of ['light','dark']) {
  glass(th,'alert title and body text','--glass-surface-strong','--glass-text'); glass(th,'alert body muted','--glass-surface-strong','--color-text-muted'); glass(th,'alert focus ring (3:1)','--glass-surface-strong','--glass-focus',3);
  glass(th,'sheet toolbar link (Cancel)','--glass-surface-strong','--color-link'); glass(th,'sheet field border (3:1)','--glass-surface-strong','--color-field-border',3);
  glass(th,'dimmed button label inside sheet (sunken is opaque; this is its edge vs glass, 3:1)','--glass-surface-strong','--color-field-border',3);
  check(th,'alert opaque fallback text','--glass-text','--glass-opaque',4.5);
}
// v2.1 sheet footer (pinned primary action): glass is --glass-surface-strong over the sheet's own scrolling content (worst case: darkest text beneath)
for (const th of ['light','dark']) {
  glass(th,'sheet footer: offline reason line (muted) on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'sheet footer: focus ring on strong glass (3:1)','--glass-surface-strong','--glass-focus',3);
  glass(th,'sheet footer: primary button fill vs glass (3:1)','--glass-surface-strong','--color-primary',3);
  check(th,'sheet footer opaque fallback: reason line','--color-text-muted','--glass-opaque',4.5);
  check(th,'sheet footer opaque fallback: focus ring (3:1)','--glass-focus','--glass-opaque',3);
  check(th,'sheet footer increased-contrast rule vs opaque (3:1)','--color-text','--glass-opaque',3);
}
// v2.1 sheet footer: structural rules in board.css (a regression here silently un-pins the button or doubles the bottom gap)
{ const b = fs.readFileSync(APPCSS+'board.css','utf8'); const rule = (sel) => (b.match(new RegExp('\\n'+sel.replace(/[.]/g,'\\.')+' \\{([\\s\\S]*?)\\n\\}')) || [])[1] || '';
  const f = rule('.sheet__footer');
  const need = [['sticky at the bottom', /position:\s*sticky;\s*bottom:\s*0/], ['counts the safe-area inset once (its own bottom padding)', /padding:[^;]*calc\(var\(--space-3\) \+ var\(--safe-bottom\)\)/], ['glass background token', /background:\s*var\(--glass-surface-strong\)/], ['top hairline', /border-top:\s*1px solid/]];
  for (const [n,re] of need) { const ok = re.test(f); if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} sheet footer ${n}`); }
  const checks = [['sheet drops its own bottom padding (no double gap)', /\.sheet:has\(> \.sheet__footer\) \{ padding-bottom: 0; \}/], ['button full width and >= 44 px', /\.sheet__footer \.btn \{[^}]*width:\s*100%;[^}]*min-height:\s*var\(--target\)/], ['sheet scroll-padding-bottom clears the footer (WCAG 2.4.11)', /\.sheet \{[^}]*scroll-padding-bottom:[^;]*var\(--target\)[^;]*var\(--safe-bottom\)/], ['narrow container fallback present', /@container sheet \(max-width:\s*14rem\)/], ['reduced transparency / increased contrast makes it opaque', /prefers-reduced-transparency: reduce\), \(prefers-contrast: more\) \{\s*\.sheet__footer \{ background: var\(--glass-opaque\)/], ['forced colors', /forced-colors: active\) \{\s*\.sheet__footer \{ background: Canvas/], ['no save button left in the bar grid', /^(?![\s\S]*"cancel title save")/]];
  for (const [n,re] of checks) { const ok = re.test(b); if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} sheet footer ${n}`); } }
// photo viewer: fixed dark in both themes
{ const pairs=[['--hl-light-gray','--hl-dark-blue','viewer caption (light gray) on dark',4.5],['--hl-mist','--hl-dark-blue','viewer caption (mist) on dark',4.5],['--hl-dark-blue','--hl-light-gray','viewer Close label',4.5],['--hl-soft-mint','--hl-dark-blue','viewer focus ring (3:1)',3]];
  for (const [f,b,l,m] of pairs) { const r=ratio(col(themes.light,f),col(themes.light,b)); const ok=r>=m; if(!ok)fails++; rows.push(`${ok?'PASS':'FAIL'} both  ${r.toFixed(2).padStart(5)} (min ${m}) ${l}`); } }
// ============================ v2.2 Find pros nearby (pros.css; spec docs/design/visual/find-a-pro.md) ============================
// Google content lives in .gm-panel (solid, never glass). Pairs below are the ones the spec names; glass pairs reuse the sheet checks above.
{
  // Google's text attribution allows only black #1F1F1F, gray #5E5E5E or white, at 4.5:1 or better on its background (Places policies, checked 2026-12-09).
  const allowed = { light: ['#1F1F1F','#5E5E5E','#FFFFFF'], dark: ['#1F1F1F','#5E5E5E','#FFFFFF'] };
  const hex = (c) => '#' + c.slice(0,3).map(v => Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
  for (const th of ['light','dark']) {
    const c = col(themes[th],'--gm-attr-text'); const ok = allowed[th].includes(hex(c)); if(!ok) fails++;
    rows.push(`${ok?'PASS':'FAIL'} ${th.padEnd(5)}   --gm-attr-text is one of Google's three allowed colours (${hex(c)})`);
  }
  const lightIsDarkText = hex(col(themes.light,'--gm-attr-text')) === '#1F1F1F' || hex(col(themes.light,'--gm-attr-text')) === '#5E5E5E';
  const darkIsWhite = hex(col(themes.dark,'--gm-attr-text')) === '#FFFFFF';
  for (const [ok,n] of [[lightIsDarkText,'light theme uses dark attribution text'],[darkIsWhite,'dark theme uses white attribution text']]) { if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} ${n}`); }
}
for (const bg of ['--color-surface-sunken','--color-surface']) T('--gm-attr-text', bg, `"Google Maps" attribution text on ${bg} (Google: 4.5:1)`);
T('--color-link','--color-surface-sunken','third-party attribution link on the panel header (4.5:1)');
T('--color-text','--color-surface-sunken','third-party attribution text on the panel header');
T('--color-field-border','--color-surface','Google panel border vs card (3:1)',3); T('--color-field-border','--color-bg','Google panel border vs page (3:1)',3);
T('--color-text','--color-surface','result name and phone on card'); T('--color-text-muted','--color-surface','Google rating line and area on card');
T('--color-link','--color-surface','View on Google Maps link on card'); T('--color-field-border','--color-surface','Call / Text / Website button edge vs card (3:1)',3);
T('--color-text','--color-surface','Call / Text / Website label on card'); T('--color-on-primary','--color-primary','Save to this job label'); T('--color-primary','--color-surface','Save to this job fill vs card (3:1)',3);
T('--color-text','--color-surface','Saved to this job text and bookmark icon (3:1 icon, 4.5 text)');
T('--color-error','--color-surface','result save error on card'); T('--color-error','--color-surface-sunken','saved-pro failed state icon on sunken (3:1)',3);
T('--color-text','--color-surface-sunken','saved-pro state text (loading, offline, failed, gone)'); T('--color-text-muted','--color-surface-sunken','saved-pro state info icon (3:1)',3);
T('--color-text-muted','--color-surface','saved by and honest line on card'); T('--color-text-muted','--color-bg','search note and hint text on page');
T('--color-text','--color-surface-sunken','honest note text on sunken'); T('--color-text-muted','--color-surface-sunken','honest note icon (3:1)',3);
T('--color-text-muted','--color-surface','ZIP hint and label on card'); T('--color-text','--color-surface','ZIP value on card'); T('--color-field-border','--color-surface','ZIP and trade field border vs card (3:1)',3);
T('--color-error','--color-surface','ZIP field error on card'); T('--color-error','--color-surface','Remove pro text on card');
T('--color-text','--color-surface','Searching near line on card'); T('--color-link','--color-surface','Change and Edit text on card');
T('--color-text','--color-surface','Increase Contrast panel edge vs card (3:1)',3);
for (const th of ['light','dark']) {   // B8 and G6 are existing glass sheets; their new text and controls
  glass(th,'B8 body text (muted) on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'B8 "Only mark it" quiet button on strong glass','--glass-surface-strong','--color-link');
  glass(th,'G6 Remove ZIP code (critical text) on strong glass','--glass-surface-strong','--color-error');
  glass(th,'G6 ZIP field border on strong glass (3:1)','--glass-surface-strong','--color-field-border',3);
  glass(th,'G6 field hint on strong glass','--glass-surface-strong','--color-text-muted');
}
// pros.css structural rules: target sizes, Google's attribution specification, system-setting blocks (a regression here fails silently in a browser)
{
  const pc = fs.readFileSync(APPCSS+'pros.css','utf8'); const bc = fs.readFileSync(APPCSS+'board.css','utf8');
  const decl = (src, sel) => { const m = src.match(new RegExp('(?:^|\\n)'+sel.replace(/[.\[\]="()*+?^$|\\/ >:-]/g, c=>'\\'+c)+' \\{([^}]*)\\}')); return m ? m[1] : ''; };
  const ck = (ok, n) => { if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} pros.css ${n}`); };
  ck(/min-height:\s*var\(--target\)/.test(decl(bc,'.btn--compact')), 'target: .btn--compact (Call, Text, Website, Change, Edit, Try again) is >= 44 px');
  ck(/min-height:\s*var\(--field-h\)/.test(decl(readApp('app.css'),'.btn')) , 'target: .btn (Save to this job, Search) is 48 px');
  for (const sel of ['.pro__reviews','.gm-third a','.zip-line','.zip-card__row','.pro__saved']) ck(/min-height:\s*var\(--target\)/.test(decl(pc,sel)), `target: ${sel} is >= 44 px`);
  ck(/min-height:\s*var\(--field-h\)/.test(decl(readApp('app.css'),'.field__input')), 'target: select and inputs are 48 px');
  ck(/\.pro__actions \.btn \{[^}]*flex:\s*1 1 6\.5rem/.test(pc), 'row: action buttons wrap (flex-basis in rem) so 320 px and 200 % text stack, never clip');
  ck(/\.pro__text \{ display: none; \}/.test(pc) && /@media \(any-pointer: coarse\) \{ \.pro__text \{ display: inline-flex; \} \}/.test(pc), 'Text is hidden unless a touch-first pointer exists');
  // Google Maps text attribution spec
  const a = decl(pc,'.gm-attr');
  ck(/font-weight:\s*400/.test(a) && /font-style:\s*normal/.test(a) && /letter-spacing:\s*normal/.test(a) && /white-space:\s*nowrap/.test(a), 'attribution: weight 400, normal style and spacing, no wrapping');
  const fz = a.match(/font-size:\s*([\d.]+)rem/); ck(fz && +fz[1]>=0.75 && +fz[1]<=1, `attribution: size ${fz?fz[1]:'?'}rem is within 12 to 16 px`);
  ck(/color:\s*var\(--gm-attr-text\)/.test(a), 'attribution: colour is --gm-attr-text, not a brand colour');
  const ih = decl(pc,'.gm-attr__img').match(/height:\s*(\d+)px/); ck(ih && +ih[1]>=16 && +ih[1]<=19, `logo: height ${ih?ih[1]:'?'} px is within Google's 16 to 19 (fixed px, not rem)`);
  ck(/\.gm-panel__head:has\(\.gm-attr--logo\)[^{]*\{ padding: 10px 10px 5px; \}/.test(pc), 'logo: clear space 10 left, right, top and 5 bottom');
  ck(/\.gm-panel \{[^}]*border:\s*1px solid var\(--color-field-border\)/.test(pc), 'Google content is visually separate: 1 px 3:1 border');
  ck(/\.gm-panel \{[^}]*overflow:\s*hidden/.test(pc) && !/\.gm-panel[^{]*\{[^}]*(backdrop-filter|--glass)/.test(pc), 'Google content is solid, never glass');
  // system settings
  ck(/@media \(prefers-contrast: more\)/.test(pc) && /@media \(forced-colors: active\)/.test(pc) && /@media \(prefers-reduced-motion: reduce\)/.test(pc), 'Increase Contrast, forced colors and Reduce Motion blocks exist');
  ck(/forced-colors: active\) \{[\s\S]*\.gm-attr--logo \.gm-attr__img \{ display: none; \}[\s\S]*\.gm-attr__fallback \{ display: inline; \}/.test(pc), 'forced colors: logo swaps to the text attribution');
  ck(/gm-attr__img--dark, \.gm-attr__fallback \{ display: none; \}/.test(pc) && /prefers-color-scheme: dark/.test(pc) && /data-theme="dark"\] \.gm-attr__img--dark/.test(pc), 'logo: light and dark images follow the system and the Settings override');
  ck(!/ style=|★|☆|⭐/.test(pc), 'no star glyphs or inline-style hooks');
}
// ============================ v2.3 Job notifications (notify.css; spec docs/design/visual/notifications.md) ============================
// Status pill (text always --color-text; icon accent 3:1 on its tint; ring where it carries meaning)
T('--color-text','--color-surface-sunken','status pill text: Off, Blocked, Not available here (on sunken)');
T('--color-text','--color-primary-bg','status pill text: On for this device (on primary tint)');
T('--color-text','--color-info-bg','status pill text: Needs the Home Screen app (on info tint)');
T('--color-text','--color-surface','status pill text: On, no alerts selected (outline, on card)');
T('--color-text-muted','--color-surface-sunken','Off and Not available here icon on sunken (3:1)',3);
T('--color-primary','--color-primary-bg','On icon on primary tint (3:1)',3); T('--color-primary','--color-surface','On ring vs card (3:1)',3);
T('--color-info','--color-info-bg','Needs the Home Screen app icon on info tint (3:1)',3);
T('--color-text-muted','--color-surface','On, no alerts selected icon on card (3:1)',3); T('--color-field-border','--color-surface','On, no alerts selected ring vs card (3:1)',3);
T('--color-text','--color-surface-sunken','Blocked icon and ring on sunken (3:1)',3);
// body copy in the section and cards
T('--color-text','--color-surface','Notifications body text on card'); T('--color-text-muted','--color-surface','Notifications note and offline line on card');
T('--color-text','--color-surface-sunken','Blocked steps panel text'); T('--color-text-muted','--color-surface','Blocked steps panel edge: sunken vs card (info)',1);
T('--color-error','--color-surface','NT-19 and NT-28 error line on card'); T('--color-link','--color-surface','Try again and Not now quiet buttons on card');
T('--color-on-primary','--color-primary','Turn on notifications button label'); T('--color-primary','--color-surface','Turn on notifications button fill vs card (3:1)',3);
T('--color-text','--color-surface-sunken','See how secondary button label on hover (sunken)');
// the switch
T('--color-primary','--color-surface','switch track (on) vs card (3:1)',3);
T('--color-on-primary','--color-primary','switch thumb (on) vs track (3:1; check mark uses the same pair)',4.5);
T('--color-field-border','--color-surface','switch track ring (off) vs card (3:1)',3);
T('--color-text-muted','--color-surface-sunken','switch thumb (off) vs track fill (3:1)',3);
T('--color-text','--color-surface','switch label and On/Off word on card'); T('--color-text-muted','--color-surface','switch hint on card');
T('--color-text','--color-surface-sunken','switch label on hover (sunken)'); T('--color-text-muted','--color-surface-sunken','switch hint on hover (sunken)');
T('--color-focus','--color-surface','switch row focus ring vs card (3:1)',3); T('--color-focus','--color-surface-sunken','switch row focus ring on hover fill (3:1)',3);
T('--color-text-muted','--color-surface','switch label, state word and hint dimmed (offline) on card');
T('--color-field-border','--color-surface','switch dimmed dashed edge vs card (3:1)',3);
T('--color-text-muted','--color-surface-sunken','switch dimmed thumb vs its sunken track (3:1)',3);
T('--color-surface-sunken','--color-text-muted','switch dimmed check mark (sunken) on the muted thumb (3:1)',3);
T('--color-text','--color-surface','Increase Contrast switch and card edges vs card (3:1)',3);
// contextual card
T('--color-primary','--color-surface','card bell icon and left edge vs card (3:1)',3); T('--color-info','--color-surface','iOS variant bell icon vs card (3:1)',3);
T('--color-text','--color-surface','card heading and result line'); T('--color-text-muted','--color-surface','card result icon (off, later) on card (3:1)',3);
T('--color-focus','--color-surface','result line focus ring on card (3:1)',3);
// explainer sheet (strong glass over the 11 worst-case backdrops)
for (const th of ['light','dark']) {
  glass(th,'N2 list text on strong glass','--glass-surface-strong','--glass-text');
  glass(th,'N2 list marker on strong glass (3:1)','--glass-surface-strong','--color-link',3);
  glass(th,'N2 NT-04 note (muted) on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'N2 footer "your device will ask" line on strong glass','--glass-surface-strong','--glass-text');
  glass(th,'N2 footer error line on strong glass','--glass-surface-strong','--color-error');
  glass(th,'N2 footer primary button fill vs glass (3:1)','--glass-surface-strong','--color-primary',3);
  glass(th,'N2 Close button (link) on strong glass','--glass-surface-strong','--color-link');
  check(th,'N2 opaque fallback: footer line','--glass-text','--glass-opaque',4.5);
  check(th,'N2 opaque fallback: error line','--color-error','--glass-opaque',4.5);
}
// notify.css structural rules
{
  const nc = readApp('notify.css');
  const decl = (sel) => { const m = nc.match(new RegExp('(?:^|\\n)'+sel.replace(/[.\[\]="()*+?^$|\\/ >:~-]/g, c=>'\\'+c)+' \\{([^}]*)\\}')); return m ? m[1] : ''; };
  const ck = (ok, n) => { if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} notify.css ${n}`); };
  ck(/min-height:\s*3\.5rem/.test(decl('.switch')), 'target: the whole switch row is >= 44 px (56 px)');
  ck(/position:\s*absolute;\s*inset:\s*0/.test(decl('.switch__input')) && /opacity:\s*0/.test(decl('.switch__input')), 'switch: the real checkbox covers the row (invisible, focusable), so the row is the tap target');
  ck(/width:\s*52px/.test(decl('.switch__track')) && /height:\s*32px/.test(decl('.switch__track')), 'switch: track is fixed 52 x 32 px (does not grow with text)');
  ck(/width:\s*24px/.test(decl('.switch__thumb')) && /height:\s*24px/.test(decl('.switch__thumb')), 'switch: thumb is 24 px');
  ck(/\.switch__thumb::after \{[^}]*border:\s*solid var\(--color-primary\)/.test(nc), 'switch: on state also draws a check mark (not colour or position alone)');
  ck(/\.switch:has\(\.switch__input:focus-visible\) \{ outline:\s*2px solid var\(--color-focus\)/.test(nc) && /@supports not selector\(:has\(\*\)\)/.test(nc), 'focus: 2 px ring on the row, with a track ring where :has() is missing');
  ck(/\.switch__input\[aria-disabled="true"\] ~ \.switch__control \.switch__track \{[^}]*dashed/.test(nc), 'offline: dimmed switch uses the dashed edge (aria-disabled, never disabled)');
  ck(!/:disabled/.test(nc.replace(/\/\*[\s\S]*?\*\//g,'')), 'offline: no :disabled styling (controls stay focusable)');
  ck(/@container switches \(max-width:\s*15rem\)/.test(nc), 'large text: the control drops under the words below 15 rem');
  ck(/min-height:\s*var\(--target\)/.test(decl('.btn--quiet').length ? decl('.btn--quiet') : readApp('app.css').match(/\.btn--quiet \{([^}]*)\}/)[1]), 'target: Not now, Turn off on this device and Try again (quiet buttons) are >= 44 px');
  ck(/@media \(prefers-contrast: more\)/.test(nc) && /@media \(forced-colors: active\)/.test(nc) && /@media \(prefers-reduced-motion: reduce\)/.test(nc), 'Increase Contrast, forced colors and Reduce Motion blocks exist');
  ck(/forced-colors: active\) \{[\s\S]*\.switch__track \{ forced-color-adjust: none;[^}]*border:\s*2px solid ButtonText/.test(nc) && /\.switch__input:checked ~ \.switch__control \.switch__track \{ background: Highlight/.test(nc), 'forced colors: the switch is drawn with system colours (track, thumb, check, dimmed)');
  ck(/prefers-reduced-motion: reduce\) \{[\s\S]*animation:\s*none/.test(nc) && /\.switch__thumb, \.switch__track \{ transition: none; \}/.test(nc), 'reduced motion: no thumb slide, no spinner rotation');
  ck(!/backdrop-filter|--glass-/.test(nc.replace(/\/\*[\s\S]*?\*\//g,'').replace(/color:\s*var\(--glass-text\)/g,'')), 'no new glass: the section and cards are solid content (only the existing sheet is glass)');
  ck(/\.notify-card \{[^}]*inset 4px 0 0 var\(--color-primary\)/.test(nc), 'card: solid surface with a 4 px primary edge (the heading and bell carry the meaning)');
  ck(!/ style=/.test(nc) && [...nc.matchAll(/animation:\s*([^;}]+)/g)].every(m => /^(notify-spin 0\.8s linear infinite|none)$/.test(m[1].trim())), 'no inline-style hooks; the only animation is the busy ring (or none)');
}
// ============================ v2.4 Ask Tim (tim.css; spec docs/design/visual/ask-tim.md) ============================
// Tim's words sit on the page; cards and the video row are solid. The only new glass is the pinned composer (strong glass, like the sheet footer).
T('--color-text','--color-bg','Tim answer text on the page'); T('--color-text-muted','--color-bg','Tim label role ("AI helper"), thinking line and fine print on the page');
T('--color-text','--color-primary-bg','her message bubble text on primary tint'); T('--color-primary','--color-primary-bg','Tim mark icon on primary tint (3:1)',3);
T('--color-primary','--color-bg','Tim mark ring and nav-bar button ring vs page (3:1)',3); T('--color-link','--color-bg','numbered-step marker, Copy and "Find pros nearby" quiet buttons on the page');
T('--color-text','--color-surface-sunken','context chip text'); T('--color-text-muted','--color-surface-sunken','context chip icon (3:1)',3);
// Before you start (info card)
T('--color-text','--color-info-bg','Before you start: text'); T('--color-info','--color-info-bg','Before you start: icon and bullet (3:1)',3); T('--color-info','--color-bg','Before you start: 4 px edge vs page (3:1)',3);
// Make it safe first (emergency card): information colour, ring, filled badge, strongest button
T('--color-text','--color-info-bg','Make it safe first: title, fixed line and the server message (the taller body)'); T('--color-info','--color-info-bg','Make it safe first: rule above the server message (3:1)',3); T('--color-info','--color-bg','Make it safe first: 2 px ring vs page (3:1)',3); T('--color-info','--color-surface','Make it safe first: ring vs card (3:1)',3);
T('--color-bg','--color-info','Make it safe first: badge glyph on its filled circle (3:1)',3); T('--color-info','--color-info-bg','Make it safe first: badge fill vs card fill (3:1)',3);
T('--color-bg','--color-text','Call 911 button label (dark fill in light, light fill in dark)'); T('--color-text','--color-info-bg','Call 911 button fill vs emergency card (3:1)',3);
T('--color-focus','--color-info-bg','focus ring on the emergency and Before you start cards (3:1)',3);
// pro card
T('--color-text','--color-surface','pro card title, fixed body and button context'); T('--color-primary','--color-surface','pro card icon and edge vs card (3:1)',3);
T('--color-primary','--color-bg','pro card edge vs page (3:1)',3);
// videos: a link row, not a thumbnail
T('--color-link','--color-surface-sunken','video search row: query link on the row'); T('--color-text-muted','--color-surface-sunken','video search row: "Search YouTube for:" label'); T('--color-text-muted','--color-surface-sunken','video search row: search and external-link icons (3:1)',3);
T('--color-field-border','--color-bg','video search row edge vs page (3:1)',3); T('--color-link','--color-surface','video search row on hover (surface): query link'); T('--color-focus','--color-surface-sunken','video row focus ring (3:1)',3); T('--color-focus','--color-bg','Tim page focus ring on the page (3:1)',3);
// level chips (TM-70 to TM-73; the words are Wren\'s)
T('--color-text','--color-bg','level chip DIY (outline): text on the page'); T('--color-text-muted','--color-bg','level chip DIY: icon on the page (3:1)',3); T('--color-field-border','--color-bg','level chip DIY: ring vs page (3:1)',3);
T('--color-info','--color-info-bg','level chips: careful and emergency icon (3:1)',3); T('--color-primary','--color-primary-bg','level chip: pro icon (3:1)',3);
// composer: strong glass over the worst backdrops
for (const th of ['light','dark']) {
  glass(th,'composer: disclaimer (muted) on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'composer: counter (muted) on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'composer: "{n} over" counter and message (error) on strong glass','--glass-surface-strong','--color-error');
  glass(th,'composer: "Back online to send." line on strong glass','--glass-surface-strong','--color-text-muted');
  glass(th,'composer: focus ring (3:1)','--glass-surface-strong','--glass-focus',3);
  glass(th,'composer: field border (3:1)','--glass-surface-strong','--color-field-border',3);
  glass(th,'composer: Send fill vs glass (3:1)','--glass-surface-strong','--color-primary',3);
  glass(th,'composer: Stop (secondary) edge vs glass (3:1)','--glass-surface-strong','--color-field-border',3);
  glass(th,'composer: Stop label on strong glass','--glass-surface-strong','--glass-text');
  check(th,'composer opaque fallback: disclaimer','--color-text-muted','--glass-opaque',4.5);
  check(th,'composer opaque fallback: error','--color-error','--glass-opaque',4.5);
  check(th,'composer opaque fallback: focus ring (3:1)','--glass-focus','--glass-opaque',3);
  check(th,'composer increased-contrast rule vs opaque (3:1)','--color-text','--glass-opaque',3);
}
T('--color-text','--color-surface','composer field text on its solid field'); T('--color-text-muted','--color-surface','composer placeholder on its solid field'); T('--color-field-border','--color-surface','composer field border vs field (3:1)',3);
T('--color-on-primary','--color-primary','Send label'); T('--color-bg','--color-text-muted','Send dimmed (too long): label on muted fill');
// tim.css structural rules (a regression here fails silently in a browser)
{
  const tc = readApp('tim.css'); const tcc = tc.replace(/\/\*[\s\S]*?\*\//g,'');
  const decl = (sel) => { const m = tcc.match(new RegExp('(?:^|\\n)'+sel.replace(/[.\[\]="()*+?^$|\\/ >:~-]/g, c=>'\\'+c)+' \\{([^}]*)\\}')); return m ? m[1] : ''; };
  const ck = (ok, n) => { if(!ok) fails++; rows.push(`${ok?'PASS':'FAIL'} tim.css ${n}`); };
  ck(/min-height:\s*3rem/.test(decl('.tim-link')), 'target: the video search row is >= 44 px (48 px)');
  ck(/min-height:\s*var\(--field-h\)/.test(decl('.tim-send')) && /min-width:\s*5\.5rem/.test(decl('.tim-send')), 'target: Send and Stop are 48 px tall and wide enough for the word');
  ck(/min-height:\s*var\(--field-h\)/.test(decl('.field__input.tim-input')) && /field-sizing:\s*content/.test(decl('.field__input.tim-input')) && /max-height:/.test(decl('.field__input.tim-input')), 'composer field: 48 px minimum, grows to four lines then scrolls');
  ck(/min-height:\s*var\(--target\)/.test(decl('.tim-thinking')), 'target: thinking line holds 44 px so the layout does not jump');
  const comp = decl('.tim-composer');
  ck(/position:\s*fixed/.test(comp) && /bottom:\s*var\(--tim-kb,\s*0px\)/.test(comp), 'composer: pinned to the bottom of the visual viewport through --tim-kb');
  ck(/--safe-bottom/.test(comp) && /--safe-left/.test(comp) && /--safe-right/.test(comp), 'composer: safe-area insets on three sides');
  ck(/z-index:\s*25/.test(comp), 'composer: z-index 25 (above the nav bar 20, below sheets 40, alerts 45 and toasts 50)');
  ck(/background:\s*var\(--glass-surface-strong\)/.test(comp) && /backdrop-filter:\s*blur/.test(comp), 'composer: strong glass (the only glass in tim.css)');
  ck((tcc.match(/backdrop-filter:\s*blur\(var/g)||[]).length === 2, 'glass budget: exactly one blurred surface (written once with and once without the -webkit- prefix)');
  ck(/\.tim\.page \{[^}]*padding-bottom:[^;]*--tim-composer-h[^;]*--tim-kb/.test(tcc) && /scroll-padding-bottom:[^;]*--tim-composer-h[^;]*--tim-kb/.test(tcc), 'WCAG 2.4.11: page padding and scroll-padding clear the composer and the keyboard');
  ck(/\.app-shell--tim \.tabbar[^{]*\{ display: none; \}/.test(tcc), 'tab bar hidden on the Tim page');
  ck(/font-size:\s*0?\.8125rem/.test(decl('.tim-disclaimer')) && !/display:\s*none|overflow:\s*hidden|line-clamp/.test(decl('.tim-disclaimer')), 'disclaimer: 13 px, never collapsed or clamped');
  ck(/font-size:\s*1rem/.test(readApp('app.css').match(/\.field__input \{([\s\S]*?)\n\}/)[1]) && !/font-size/.test(decl('.field__input.tim-input')), 'composer field keeps 16 px (iOS does not zoom on focus)');
  ck(/line-clamp:\s*2/.test(decl('.tim-link__query')) && /text-decoration:\s*underline/.test(decl('.tim-link__query')), 'video row: query is underlined (not colour alone) and clamped to two lines');
  ck(!/<img|thumbnail|background(-image)?:\s*url/.test(tcc), 'videos: no thumbnails or images (links only, D39)');
  ck(/background:\s*var\(--color-info\)/.test(decl('.tim-safe__badge')) && /box-shadow:\s*inset 0 0 0 2px var\(--color-info\)/.test(decl('.tim-safe')), 'emergency card: info ring and filled badge (never the error colour)');
  ck(!/--color-error/.test([decl('.tim-safe'),decl('.tim-note'),decl('.tim-pro'),decl('.tim-safe__badge'),decl('.tim-call')].join('')), 'pro, careful and emergency cards never use the error colour');
  ck(!/animation:/.test(decl('.tim-safe')+decl('.tim-note')+decl('.tim-pro')+decl('.tim-call')), 'emergency, careful and pro cards have no animation');
  ck(/@media \(prefers-contrast: more\)/.test(tc) && /@media \(forced-colors: active\)/.test(tc) && /@media \(prefers-reduced-motion: reduce\)/.test(tc) && /@media \(prefers-reduced-transparency: reduce\)/.test(tc) && /@supports not/.test(tc), 'Increase Contrast, forced colors, Reduce Motion, Reduce Transparency and no-backdrop-filter blocks exist');
  ck(/prefers-reduced-motion: reduce\) \{[\s\S]*\.tim-dots > i \{ animation: none/.test(tc) && /\.msg, \.tim-text > p[^{]*\{ animation: none/.test(tc), 'reduced motion: dots static, no message or paragraph animation');
  ck(/forced-colors: active\) \{[\s\S]*\.tim-composer \{ background: Canvas/.test(tc) && /\.tim-call \{ background: ButtonFace; color: ButtonText; border: 2px solid ButtonText/.test(tc), 'forced colors: composer on Canvas, Call 911 in system colours');
  ck(/@container tim-composer \(max-width:\s*17rem\)/.test(tc), 'large text: Send drops under the field below 17 rem');
  ck(/white-space:\s*pre-line/.test(decl('.tim-safe__message')) && /overflow-wrap:\s*anywhere/.test(decl('.tim-safe__message')) && !/line-clamp|max-height|overflow:\s*hidden/.test(decl('.tim-safe')+decl('.tim-safe__message')), 'emergency card: the server message wraps in full, never clamped or clipped, in plain text');
  ck(/flex-wrap:\s*wrap/.test(decl('.msg__head')), 'level chip: the label row wraps, so "Best left to a pro" drops under the label at 320 px or large text');
  ck(!/offline|\.btn/.test(decl('.tim-link')) && !/\.tim-link[^{]*(data-offline|aria-disabled)/.test(tcc) && !/data-offline/.test(tcc), 'search link: no offline or disabled styling in tim.css; it is not a .btn, so the shared [data-offline] dimming cannot reach it');
  ck(/min-width:\s*0/.test(decl('.navbar__back-text')) && /overflow:\s*hidden/.test(decl('.navbar__back-text')) && /text-overflow:\s*ellipsis/.test(decl('.navbar__back-text')) && /white-space:\s*nowrap/.test(decl('.navbar__back-text')), 'Back title (QA F4): .navbar__back-text is one line with an ellipsis and min-width 0');
  ck(/flex:\s*1 1 0/.test(decl('.navbar .navbar__action--back')) && /min-width:\s*var\(--target\)/.test(decl('.navbar .navbar__action--back')) && /max-width:\s*max-content/.test(decl('.navbar .navbar__action--back')) && /flex:\s*none/.test(decl('#navbar-more')) && /min-width:\s*0/.test(decl('.navbar')), 'Back title (QA F4): the link shrinks (44 px floor), the bar has min-width 0, "New chat" slot never shrinks');
  ck(!/:disabled/.test(tcc) && !/ style=/.test(tc), 'Send is never :disabled (aria-disabled only); no inline-style hooks');
  ck([...tcc.matchAll(/animation:\s*([^;}]+)/g)].every(m => /^(fade-in [^;]+|tim-pulse 1\.2s ease-in-out infinite|none)$/.test(m[1].trim())), 'the only animations are fade-in and the thinking dots');
}
// FAB must also stay distinct from the tab bar glass: ring colour vs tab bar fill (info, > 1)
// literal-colour audit: only tokens.css may contain colour literals
for (const f of ['app.css','board.css','pros.css','notify.css','tim.css']) {
  const lines = fs.readFileSync(APPCSS+f,'utf8').split('\n').filter(l=>!/^\s*\/\*/.test(l)).map(l=>l.replace(/\/\*.*?\*\//g,''));
  const bad = lines.filter(l=>/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(l)).filter(l=>!/google|url\(/.test(l));
  rows.push(`${bad.length?'FAIL':'PASS'} ${f}: colour literals outside tokens.css: ${bad.length}${bad.length?'\n'+bad.slice(0,6).join('\n'):''}`); if (bad.length) fails++;
}

// terracotta note
rows.push(`NOTE terracotta on white ${ratio(parse('#E0674F'),parse('#FFFFFF')).toFixed(2)} (decorative / large display only, never used for text in app.css)`);
console.log(rows.join('\n')); console.log(`\n${rows.filter(r=>r.startsWith('PASS')).length} pass, ${fails} fail`);
process.exit(fails?1:0);
