import fs from 'node:fs';
const D=new URL('./',import.meta.url).pathname;
const decls=b=>Object.fromEntries([...b.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m=>[m[1],m[2].trim().replace(/\s*\/\*.*$/,'')]));
function themes(file){const css=fs.readFileSync(D+file,'utf8');
 const root=decls(css.match(/\n:root \{([\s\S]*?)\n\}/)[1]);
 const dm=css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n  \}/)[1];
 return {css,light:root,dark:{...root,...decls(dm)}};}
const res=(t,v,d=0)=>{let s=t[v];if(s===undefined)throw new Error('undef '+v);const m=s.match(/^var\((--[\w-]+)\)$/);return m&&d<10?res(t,m[1],d+1):s};
const parse=s=>{s=s.trim();if(s[0]==='#')return[...[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)),1];const m=s.match(/rgb\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);if(!m)throw new Error('bad '+s);return[+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]};
const lin=c=>(c/=255)<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
const L=([r,g,b])=>0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);
const ratio=(a,b)=>{const x=L(a),y=L(b);return(Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)};
const over=(f,b)=>[0,1,2].map(i=>f[i]*f[3]+b[i]*(1-f[3]));
const BD={white:[255,255,255,1],black:[0,0,0,1],darkBlue:[15,30,51,1],deepNavy:[30,58,95,1],teal:[42,111,127,1],sage:[63,167,150,1],mint:[140,203,155,1],honey:[242,196,109,1],coral:[242,140,91,1],terracotta:[224,103,79,1],lightGray:[244,246,248,1]};
let fails=0,rows=[];
function mk(file){const T=themes(file);
 const c=(th,n)=>parse(res(T[th],n));
 const chk=(label,fg,bg,min=4.5)=>['light','dark'].forEach(th=>{const r=ratio(c(th,fg),c(th,bg));const ok=r>=min;if(!ok)fails++;rows.push(`${ok?'PASS':'FAIL'} ${file.padEnd(11)} ${th.padEnd(5)} ${r.toFixed(2).padStart(5)} (>=${min}) ${label}`)});
 const glass=(label,sn,tn,min=4.5)=>['light','dark'].forEach(th=>{const s=c(th,sn),t=c(th,tn);let w=99,wn='';for(const[n,b]of Object.entries(BD)){const r=ratio(t,over(s,b));if(r<w){w=r;wn=n}}const ok=w>=min;if(!ok)fails++;rows.push(`${ok?'PASS':'FAIL'} ${file.padEnd(11)} ${th.padEnd(5)} ${w.toFixed(2).padStart(5)} (>=${min}) ${label} [worst: ${wn}]`)});
 return{chk,glass,T,c}}
// ---- console
{const{chk,glass,T,c}=mk('console.css');
 for(const bg of['--color-bg','--color-surface','--color-surface-sunken','--code-bg']){chk(`text on ${bg}`,'--color-text',bg);}
 for(const bg of['--color-bg','--color-surface','--color-surface-sunken','--chat-user-bg','--code-bg','--diff-fold-bg'])chk(`muted on ${bg}`,'--color-text-muted',bg);
 for(const bg of['--color-bg','--color-surface','--diff-fold-bg'])chk(`link on ${bg}`,'--color-link',bg);
 for(const bg of['--color-surface','--color-bg'])for(const k of['success','error','warning','info'])chk(`${k} text on ${bg}`,`--color-${k}`,bg);
 chk('code text on code-bg','--code-text','--code-bg');chk('code text on diff ctx','--color-text','--diff-ctx-bg');
 for(const k of['add','del']){chk(`diff ${k} line text`,'--color-text',`--diff-${k}-bg`);chk(`diff ${k} gutter marker`,'--color-text',`--diff-${k}-gutter`);chk(`diff ${k} line number (text on gutter)`,'--color-text',`--diff-${k}-gutter`);chk(`diff ${k} edge vs line (3:1)`,`--diff-${k}-edge`,`--diff-${k}-bg`,3);chk(`diff ${k} gutter vs ctx (visible tint, info)`,`--diff-${k}-gutter`,'--diff-ctx-bg',1.0);chk(`link on diff ${k}`,'--color-link',`--diff-${k}-bg`)}
 chk('muted line no. on ctx','--color-text-muted','--diff-ctx-bg');
 chk('diff border vs surface (3:1)','--color-field-border','--color-surface',3);
 chk('diffstat add on surface','--color-success','--color-surface');chk('diffstat del on surface','--color-error','--color-surface');
 for(const k of['warning','info','success','error'])chk(`chip text on ${k} tint`,'--color-text',`--color-${k}-bg`),chk(`chip icon ${k} on tint (3:1)`,`--color-${k}`,`--color-${k}-bg`,3);
 chk('chip neutral text','--color-text','--color-surface-sunken');chk('chip neutral icon (3:1)','--color-text-muted','--color-surface-sunken',3);
 for(const k of['success','info','error'])chk(`badge text on ${k}`,'--color-text',`--color-${k}-bg`);
 chk('primary label','--color-on-primary','--color-primary');chk('primary hover label','--color-on-primary','--color-primary-hover');
 chk('primary fill vs surface (3:1)','--color-primary','--color-surface',3);
 chk('destructive label','--color-bg','--color-error');
 chk('user bubble text','--color-text','--chat-user-bg');chk('agent bubble text','--color-text','--chat-agent-bg');
 chk('agent bubble vs page (info)','--chat-agent-bg','--color-bg',1);
 chk('tool line muted on page','--color-text-muted','--color-bg');chk('tool refused error on page','--color-error','--color-bg');
 chk('field border vs surface (3:1)','--color-field-border','--color-surface',3);chk('composer border vs surface (3:1)','--color-field-border','--color-surface',3);
 chk('composer input text on page-bg','--color-text','--color-bg');chk('composer input border vs bg (3:1)','--color-field-border','--color-bg',3);
 for(const bg of['--color-surface','--color-bg','--code-bg','--color-surface-sunken','--chat-user-bg'])chk(`focus ring on ${bg} (3:1)`,'--color-focus',bg,3);
 chk('nav underline vs surface (3:1)','--color-primary','--color-surface',3);chk('nav muted link on surface','--color-text-muted','--color-surface');
 chk('nav count badge','--color-bg','--color-text');
 for(const k of['warning','info','success','error'])chk(`banner text on ${k}`,'--color-text',`--color-${k}-bg`),chk(`banner icon ${k} (3:1)`,`--color-${k}`,`--color-${k}-bg`,3);
 chk('result text on neutral','--color-text','--color-surface-sunken');
 chk('setup key text','--code-text','--code-bg');
 glass('decision bar text','--glass-surface-strong','--glass-text');glass('decision bar secondary border (3:1)','--glass-surface-strong','--glass-text',3);
 glass('decision bar link','--glass-surface-strong','--color-link');
 glass('sheet muted text','--glass-surface-strong','--color-text-muted');glass('sheet error','--glass-surface-strong','--color-error');glass('sheet focus ring (3:1)','--glass-surface-strong','--glass-focus',3);
 glass('sheet field border (3:1)','--glass-surface-strong','--color-field-border',3);
 chk('opaque glass text','--glass-text','--glass-opaque');
 chk('primary btn vs decision bar (3:1) -- light uses glass over white','--color-primary','--glass-opaque',3);
}
// ---- pages
{const{chk,glass,T,c}=mk('pages.css');
 for(const bg of['--color-bg','--color-alt','--color-surface-sunken','--code-bg','--color-surface']){chk(`text on ${bg}`,'--color-text',bg);chk(`muted on ${bg}`,'--color-text-muted',bg);chk(`link on ${bg}`,'--color-link',bg);chk(`heading on ${bg}`,'--color-heading',bg)}
 // hero wash: composite worst alpha over page bg
 for(const th of['light','dark']){const wash={light:[[30,58,95,.10],[63,167,150,.10],[242,196,109,.12],[224,103,79,.10]],dark:[[63,167,150,.16],[42,111,127,.14],[242,196,109,.10]]}[th];const bg=c(th,'--color-bg');for(const[nm,fg]of[['heading','--color-heading'],['text','--color-text'],['link','--color-link'],['pill text','--pill-text']]){let w=99;for(const wc of wash){let b=over(wc,bg);const base=nm==='pill text'?over([242,196,109,.35],b):b;w=Math.min(w,ratio(c(th,fg),base))}const ok=w>=4.5;if(!ok)fails++;rows.push(`${ok?'PASS':'FAIL'} pages.css   ${th.padEnd(5)} ${w.toFixed(2).padStart(5)} (>=4.5) hero wash: ${nm}`)}}
 glass('sticky header nav text over backdrops','--header-bg','--color-text');glass('sticky header current link underline (3:1)','--header-bg','--color-primary',3);glass('sticky header brand','--header-bg','--color-heading');
 chk('nav text on solid header','--color-text','--header-bg-solid');chk('nav underline vs header (3:1)','--color-primary','--header-bg-solid',3);
 chk('footer text','--footer-text','--footer-bg');chk('footer heading','--footer-heading','--footer-bg');chk('footer focus ring (3:1)','--footer-focus','--footer-bg',3);
 for(const k of['warning','info','success','error'])chk(`callout text on ${k}`,'--color-text',`--color-${k}-bg`),chk(`callout icon ${k} (3:1)`,`--color-${k}`,`--color-${k}-bg`,3),chk(`link on ${k} tint`,'--color-link',`--color-${k}-bg`);
 chk('placeholder text on warning tint','--color-text','--color-warning-bg');
 chk('chip text neutral','--color-text','--color-surface-sunken');chk('chip live icon (3:1)','--color-success','--color-success-bg',3);
 chk('step number label','--color-on-primary','--color-primary');
 chk('checkbox/ field border vs alt (3:1)','--color-field-border','--color-alt',3);
 chk('progress fill vs track (3:1)','--progress-fill','--progress-track',3);chk('progress track vs alt (info)','--progress-track','--color-alt',1);
 chk('progress fill vs alt (3:1)','--progress-fill','--color-alt',3);
 chk('code text','--code-text','--code-bg');chk('code block vs page (info)','--code-bg','--color-bg',1);
 for(const bg of['--color-bg','--color-alt'])chk(`focus ring on ${bg} (3:1)`,'--color-focus',bg,3);
 chk('step rail (teal) vs alt (3:1)','--color-primary','--color-alt',3);
 chk('warning rail vs warning tint (3:1)','--color-warning','--color-warning-bg',3);
}
// ---- hex / literal colour audit: only tokens block may contain hex or rgb()
for(const f of['console.css','pages.css']){const css=fs.readFileSync(D+f,'utf8');const i=css.indexOf('/* ===================================================================');const first=css.indexOf('@media (min-width: 640px) { :root',0);
 const tokEnd=css.indexOf(f==='console.css'?'/* OPTIONAL brand fonts':'/* =================================================================== BASE');
 const after=css.slice(tokEnd).split('\n').filter(l=>!/^\s*\/\*/.test(l)).map(l=>l.replace(/\/\*.*?\*\//g,''));
 const bad=after.filter(l=>/#[0-9a-fA-F]{3,8}\b|rgb\(|rgba\(|hsl\(/.test(l));rows.push(`${bad.length?'FAIL':'PASS'} ${f} literal colours outside tokens: ${bad.length}${bad.length?'\n'+bad.slice(0,8).join('\n'):''}`);if(bad.length)fails++}
console.log(rows.join('\n'));console.log(`\n${rows.filter(r=>r.startsWith('PASS')).length} pass, ${fails} fail`);process.exit(fails?1:0);
