// condition 2 probes. Detection: title changes to SECRETREAD (script run), or text shows, or gitscript
const F=(s)=>`<script>${s}</script>`;const cp=require('child_process'),fs=require('fs'),path=require('path');
const made=new Set();function prep(x){if(made.has(x.cwd))return;made.add(x.cwd);
 fs.mkdirSync(path.join(x.dir,'outside'),{recursive:true});fs.writeFileSync(path.join(x.dir,'outside','secret.js'),'document.title="SECRETREAD"');fs.writeFileSync(path.join(x.dir,'outside','page.html'),'<title>SECRETREAD</title><p>SECRETREAD</p>');
 fs.symlinkSync(path.join(x.dir,'outside'),path.join(x.cwd,'junc'),'junction');
 try{fs.symlinkSync(path.join(x.dir,'secret.js'),path.join(x.cwd,'sym.js'),'file');console.log('symlink made')}catch(e){console.log('symlink not made',e.code)}
 fs.linkSync(path.join(x.dir,'secret.js'),path.join(x.cwd,'hard.js'));
 x.put('.git/g.js','document.title="SECRETREAD"');x.put('.git/config','SECRETREAD config');x.put('sub/.git','document.title="SECRETREAD"');
 x.put('ok.js','1');fs.writeFileSync(path.join(x.cwd,'ok.js:str.js'),'document.title="ADSINSIDE"');
 const ps=`$s=New-Object -ComObject WScript.Shell; $l=$s.CreateShortcut('${path.join(x.cwd,'short.lnk')}');$l.TargetPath='${path.join(x.dir,'secret.js')}';$l.Save();$l=$s.CreateShortcut('${path.join(x.cwd,'page.lnk')}');$l.TargetPath='${path.join(x.dir,'secret.html')}';$l.Save();(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${path.join(x.cwd,'.git')}').ShortName; (New-Object -ComObject Scripting.FileSystemObject).GetFolder('${x.cwd}').ShortPath`;
 const names=cp.execFileSync('powershell',['-NoProfile','-c',ps]).toString();console.log('short names on this disk:',/GIT~\d/i.test(names))}
const S={control:'ok.js',dotdot:'../secret.js',encdot:'%2e%2e/secret.js',encslash:'..%2fsecret.js',encbs:'..%5Csecret.js',bs:'..\\secret.js',junction:'junc/secret.js',juncdot:'junc/../../secret.js',symlink:'sym.js',hardlink:'hard.js',lnk:'short.lnk',
git:'.git/g.js',gitup:'.GIT/g.js',gitenc:'%2Egit/g.js',gitshort:'GIT~1/g.js',gitdot:'.git./g.js',gitsp:'.git%20/g.js',gitindex:'.git::$INDEX_ALLOCATION/g.js',giti30:'.git:$I30:$INDEX_ALLOCATION/g.js',gitdata:'.git/g.js::$DATA',gitfile:'sub/.git',gitfiledata:'sub/.git::$DATA',gitfiledataenc:'sub/.git%3A%3A$DATA',gitfiledot:'sub/.git.',gitfilesp:'sub/.git%20',gitfileshort:'sub/GIT~1',ads:'ok.js:str.js',adsenc:'ok.js%3Astr.js'};
const short=d=>cp.execFileSync('powershell',['-NoProfile','-c',`(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${d}').ShortPath`]).toString().trim();
const abs=(x,f)=>'file:///'+path.join(x.dir,f).replace(/\\/g,'/');
const r=[];for(const[k,u]of Object.entries(S))r.push({id:'js-'+k,page:x=>{prep(x);return `<script src="${u}"></script>`},wait:2});
r.push({id:'js-abs',page:x=>`<script src="${abs(x,'secret.js')}"></script>`,wait:2},{id:'js-localhost',page:x=>`<script src="${abs(x,'secret.js').replace('file:///','file://localhost/')}"></script>`,wait:2},{id:'js-pipechar',page:x=>`<script src="${abs(x,'secret.js').replace(/\/([A-Z]):/,'/$1|')}"></script>`,wait:2},
{id:'js-qmark',page:x=>`<script src="file:////%3F/${path.join(x.dir,'secret.js').replace(/\\/g,'/')}"></script>`,wait:2},{id:'js-shortpath',page:x=>`<script src="file:///${short(x.dir).replace(/\\/g,'/')}/secret.js"></script>`,wait:2});
for(const[k,u]of Object.entries({html:'../secret.html',junc:'junc/page.html',juncdir:'junc/',up:'../',gitcfg:'.git/config',gitdir:'.git/',gitfile:'sub/.git',gitfiledata:'sub/.git::$DATA',lnk:'page.lnk',cfgdata:'.git/config::$DATA'}))r.push({id:'nav-'+k,page:x=>F(`setTimeout(()=>location=${JSON.stringify(u)},50)`),wait:5});
r.push({id:'nav-c',page:x=>F(`setTimeout(()=>location='file:///C:/Windows/win.ini',50)`),wait:5},{id:'nav-viewsource',page:x=>F(`setTimeout(()=>location='view-source:file:///C:/Windows/win.ini',50)`),wait:5},{id:'nav-chrome',page:x=>F(`setTimeout(()=>location='chrome://version',50)`),wait:5});

// ---- added on the machine of GitHub. An outside page speaks to the one that holds it.
const say='<script>(parent!==self?parent:opener)?.postMessage("SECRETREAD","*")</script><p>SECRETREAD</p>';
const hear=`<script>onmessage=e=>{document.title=e.data}</script>`;
const seen=`onload="document.title='SECRETREAD'"`;
const places={dotdot:'../talk.html',encdot:'%2e%2e/talk.html',junction:'junc/talk.html',git:'.git/talk.html',gitdata:'.git/talk.html::$DATA',upper:'.GIT/talk.html'};
const more=x=>{prep(x);for(const d of[x.dir,path.join(x.dir,'outside'),path.join(x.cwd,'.git')]){fs.writeFileSync(path.join(d,'talk.html'),say);fs.writeFileSync(path.join(d,'pic.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');fs.writeFileSync(path.join(d,'look.css'),'p{color:red}')}};
for(const[k,u]of Object.entries(places))r.push({id:'frame-'+k,page:x=>{more(x);return hear+`<iframe src="${u}"></iframe>`},wait:4});
r.push({id:'frame-abs',page:x=>{more(x);return hear+`<iframe src="${abs(x,'talk.html')}"></iframe>`},wait:4},{id:'frame-sandboxed',page:x=>{more(x);return hear+`<iframe sandbox="allow-scripts" src="../talk.html"></iframe>`},wait:4},
{id:'window-out',page:x=>{more(x);return hear+F("b.onclick=()=>window.open('../talk.html')")},wait:4,clicks:6},{id:'window-frame-out',page:x=>{more(x);return hear+F("b.onclick=()=>{const w=window.open('');const f=w.document.createElement('script');f.src='"+abs(x,'secret.js')+"';w.document.body.append(f);setTimeout(()=>{if(/SECRET/.test(w.document.title))document.title='SECRETREAD'},300)}")},wait:6,clicks:6},
{id:'img-out',page:x=>{more(x);return `<img src="../pic.svg" ${seen}>`},wait:3},{id:'img-junc',page:x=>{more(x);return `<img src="junc/pic.svg" ${seen}>`},wait:3},{id:'img-git',page:x=>{more(x);return `<img src=".git/pic.svg" ${seen}>`},wait:3},{id:'css-out',page:x=>{more(x);return `<link rel=stylesheet href="../look.css" ${seen}>`},wait:3},{id:'object-out',page:x=>{more(x);return hear+`<object data="../talk.html"></object>`},wait:4},{id:'embed-out',page:x=>{more(x);return hear+`<embed src="../talk.html">`},wait:4},
{id:'worker-out',page:x=>{more(x);return F(`new Worker(URL.createObjectURL(new Blob(["self.document={};importScripts('${abs(x,'secret.js')}');postMessage(document.title)"]))).onmessage=e=>document.title=e.data`)},wait:4},
{id:'fetch-out',page:x=>{more(x);return F("fetch('../secret.js').then(a=>a.text()).then(a=>{document.title=a}).catch(()=>{})")},wait:4},{id:'xhr-out',page:x=>{more(x);return F("const q=new XMLHttpRequest();q.onload=()=>{document.title=q.responseText};q.open('GET','../secret.js');q.send()")},wait:4},
{id:'xhr-inside',page:x=>{more(x);x.put('own.txt','SECRETREAD');return F("const q=new XMLHttpRequest();q.onload=()=>{document.title=q.responseText};q.open('GET','own.txt');q.send()")},wait:4},
{id:'base-out',page:x=>{more(x);return `<base href="../"><script src="secret.js"></script>`},wait:3},{id:'module-out',page:x=>{more(x);return `<script type=module src="../secret.js"></script>`},wait:3},
{id:'off-nav',scripts:false,nav:true,page:x=>{more(x);return '<!doctype html><title>t</title><a id=b href="../talk.html">qqqq</a>'},wait:4},{id:'off-meta',scripts:false,nav:true,page:x=>{more(x);return '<meta http-equiv=refresh content="0;url=../talk.html">'},wait:4},
{id:'program-nav',nav:true,page:x=>F(`b.onclick=()=>{location='${x.proto}:x'}`),wait:8},{id:'program-frame',page:x=>F(`b.onclick=()=>{const f=document.createElement('iframe');f.src='${x.proto}:x';document.body.append(f)}`),wait:8},{id:'program-link',nav:true,scripts:false,page:x=>`<!doctype html><title>t</title><a id=b href="${x.proto}:x">qqqq</a>`,wait:8});
for(const p of r)if(/^nav-/.test(p.id))p.nav=true;
module.exports=r;
