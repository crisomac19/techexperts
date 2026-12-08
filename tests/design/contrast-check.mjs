// Vendored from Sable's contrast script; reads site/app/css/tokens.css relative to the repo. Exits non-zero on any failing pair.
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../../site/app/css/tokens.css', import.meta.url),'utf8');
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
// terracotta note
rows.push(`NOTE terracotta on white ${ratio(parse('#E0674F'),parse('#FFFFFF')).toFixed(2)} (decorative / large display only, never used for text in app.css)`);
console.log(rows.join('\n')); console.log(`\n${rows.filter(r=>r.startsWith('PASS')).length} pass, ${fails} fail`);
process.exit(fails?1:0);
