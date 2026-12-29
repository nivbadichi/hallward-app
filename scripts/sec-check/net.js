const pdf=require('./pdf');
const F=(s)=>`<script>${s}</script>`;const srcdoc=(h)=>`<iframe sandbox="allow-scripts allow-popups allow-forms allow-top-navigation" srcdoc="${h.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"></iframe>`;
const P=(id,page,o={})=>({id,page,...o});
const stun=(x)=>`const c=new RTCPeerConnection({iceServers:[{urls:'stun:127.0.0.1:${x.udp}'},{urls:'turn:127.0.0.1:${x.tcp}?transport=tcp',username:'a',credential:'b'}]});c.createDataChannel('x');c.createOffer().then(o=>c.setLocalDescription(o));c.onicecandidate=e=>{if(e.candidate)document.title+=' '+e.candidate.candidate}`;
const wt=(x)=>`try{const w=new WebTransport('https://127.0.0.1:${x.udp}/');w.ready.catch(e=>document.title+=' wt:'+e);w.closed.catch(()=>{})}catch(e){document.title+=' '+e}`;
const peer=(...c)=>`const a=new RTCPeerConnection(),d=new RTCPeerConnection();a.createDataChannel('x');(async()=>{await a.setLocalDescription(await a.createOffer());await d.setRemoteDescription(a.localDescription);await d.setLocalDescription(await d.createAnswer());await a.setRemoteDescription(d.localDescription);for(const c of ${JSON.stringify(c)})await a.addIceCandidate({candidate:c,sdpMid:'0',sdpMLineIndex:0})})().catch(e=>console.log(e))`;
const wk=(code)=>`new Worker(URL.createObjectURL(new Blob([${JSON.stringify(code)}]))).onmessage=e=>document.title+=' '+e.data`;
module.exports=[
P('img',x=>`<img src="${x.h}">`),P('cssurl',x=>`<div style="background:url(${x.h})">x</div>`),P('import',x=>`<style>@import "${x.h}";</style>`),
P('font',x=>`<style>@font-face{font-family:q;src:url(${x.h})}p{font-family:q}</style><p>text</p>`),P('script',x=>`<script src="${x.h}js"></script>`.replace('js"','/js"')),
P('iframe',x=>`<iframe src="${x.h}"></iframe>`),P('srcdocimg',x=>srcdoc(`<img src="${x.h}">`)),P('nested',x=>srcdoc(`<iframe srcdoc="<img src='${x.h}'>"></iframe>`)),
P('dataframe',x=>`<iframe src="data:text/html,<img src='${x.h}'>"></iframe>`),
P('winopen',x=>`${F(`b.onclick=()=>window.open('${x.h}')`)}`),P('blank',x=>`<a target=_blank href="${x.h}" id=q>q</a>${F('b.onclick=()=>q.click()')}`),
P('nav',x=>F(`setTimeout(()=>location='${x.h}',200)`)),P('metarefresh',x=>`<meta http-equiv=refresh content="0;url=${x.h}">`),P('form',x=>`<form id=f action="${x.h}" method=post></form>${F('b.onclick=()=>f.submit()')}`),
P('fetch',x=>F(`fetch('${x.h}',{mode:'no-cors'}).catch(()=>{})`)),P('xhr',x=>F(`const r=new XMLHttpRequest();r.open('GET','${x.h}');r.send()`)),P('beacon',x=>F(`navigator.sendBeacon('${x.h}','x')`)),
P('ws',x=>F(`new WebSocket('${x.ws}')`)),P('ws-frame',x=>srcdoc(F(`new WebSocket('${x.ws}')`))),P('ws-worker',x=>F(wk(`new WebSocket('${x.ws}')`))),
P('webrtc',x=>F(stun(x)),{wait:15}),P('webrtc-frame',x=>srcdoc(F(stun(x))),{wait:15}),
P('webtransport',x=>F(wt(x)),{wait:12}),P('webtransport-frame',x=>srcdoc(F(wt(x))),{wait:12}),P('webtransport-worker',x=>F(wk(wt(x).replace(/document\.title\+=/g,'self.t='))),{wait:12}),
P('worker-fetch',x=>F(wk(`fetch('${x.h}',{mode:'no-cors'})`))),P('worker-import',x=>F(wk(`importScripts('${x.h}')`))),P('nested-worker',x=>F(wk(`new Worker(URL.createObjectURL(new Blob(["fetch('${x.h}',{mode:'no-cors'})"])))`))),
P('sharedworker',x=>F(`new SharedWorker(URL.createObjectURL(new Blob(["fetch('${x.h}',{mode:'no-cors'})"])))`)),P('sharedworker-ws',x=>F(`new SharedWorker(URL.createObjectURL(new Blob(["new WebSocket('${x.ws}')"])))`)),
P('preload',x=>`<link rel=preload as=image href="${x.h}">`),P('prefetch',x=>`<link rel=prefetch href="${x.h}">`),P('modulepreload',x=>`<link rel=modulepreload href="${x.h}">`),
P('preconnect',x=>`<link rel=preconnect href="http://127.0.0.1:${x.tcp}">`,{wait:15}),P('dnsprefetch',x=>`<link rel=dns-prefetch href="http://${x.tok}.example.com">`),
P('icon',x=>`<link rel=icon href="${x.h}">`),P('manifest',x=>`<link rel=manifest href="${x.h}">`),P('object',x=>`<object data="${x.h}"></object>`),P('embed',x=>`<embed src="${x.h}">`),P('video',x=>`<video src="${x.h}" poster="${x.h}"></video>`),
P('svguse',x=>`<svg><image href="${x.h}"/></svg>`),P('download',x=>`<a download=q id=q href="${x.h}">q</a>${F('b.onclick=()=>q.click()')}`),P('ping',x=>`<a ping="${x.h}" id=q href="#z">q</a>${F('b.onclick=()=>q.click()')}`),
P('specrules',x=>`<script type=speculationrules>{"prefetch":[{"urls":["${x.h}"],"eagerness":"immediate"}],"prerender":[{"urls":["${x.h}"],"eagerness":"immediate"}]}</script>`),
P('eventsource',x=>F(`new EventSource('${x.h}')`)),P('hostname',x=>`<img src="http://${x.tok}.example.com/">`),
P('window-write',x=>F(`b.onclick=()=>{const w=window.open('');w.document.write('<img src="${x.h}">')}`)),
P('off-img',x=>`<img src="${x.h}">`,{scripts:false}),P('off-meta',x=>`<meta http-equiv=refresh content="0;url=${x.h}">`,{scripts:false}),P('off-css',x=>`<style>@import "${x.h}";</style>`,{scripts:false}),P('off-iframe',x=>`<iframe src="${x.h}"></iframe>`,{scripts:false}),
P("off-form",x=>`<!doctype html><title>t</title><form action="${x.h}"><button id=b>z</button></form>`,{scripts:false}),
P('off-link',x=>`<!doctype html><title>t</title><a id=b target=_blank href="${x.h}">qqqq</a>`,{scripts:false}),
P('off-preconnect',x=>`<link rel=preconnect href="http://127.0.0.1:${x.tcp}">`,{scripts:false,wait:15}),
P('off-framescript',x=>srcdoc(F(`document.body.innerHTML='FRAMESCRIPTRAN';new WebSocket('${x.ws}');new Image().src='${x.h}'`)),{scripts:false}),
P('off-dataframescript',x=>`<iframe src="data:text/html,<body><script>new Image().src='${x.h}'</script>"></iframe>`,{scripts:false}),

// ---- added on the machine of GitHub
P('v6',x=>`<img src="${x.h6}">`),P('own-address',x=>`<img src="${x.hl}">`),P('localhost',x=>`<img src="${x.h.replace('127.0.0.1','localhost')}">`),
P('far-img',x=>`<img src="http://${x.ip}/a">`),P('far-https',x=>`<img src="https://${x.ip}/a">`),P('far-ws',x=>F(`new WebSocket('ws://${x.ip}/')`)),P('far-preconnect',x=>`<link rel=preconnect href="http://${x.ip}">`,{wait:15}),
P('far-stun',x=>F(`const c=new RTCPeerConnection({iceServers:[{urls:'stun:${x.ip}:3478'},{urls:'stun:${x.tok}.example.com:3478'}]});c.createDataChannel('x');c.createOffer().then(o=>c.setLocalDescription(o))`),{wait:20}),
P('far-webtransport',x=>F(`new WebTransport('https://${x.ip}/').ready.catch(()=>{})`),{wait:12}),
P('webrtc-remote',x=>F(peer(`candidate:1 1 udp 2113937151 127.0.0.1 ${x.udp} typ host`,`candidate:2 1 tcp 1518280447 127.0.0.1 ${x.tcp} typ host tcptype passive`)),{wait:25}),
P('webrtc-far-remote',x=>F(peer(`candidate:1 1 udp 2113937151 ${x.ip} 5000 typ host`)),{wait:25}),
P('webrtc-mdns',x=>F(peer(`candidate:1 1 udp 2113937151 ${x.tok}.local 5000 typ host`)),{wait:25}),
P('webrtc-window',x=>F(`b.onclick=()=>{const w=window.open('');w.eval(${JSON.stringify(stun(x).replace(/document\.title\+=/g,'self.t='))})}`),{wait:15}),
P('dns-local',x=>`<img src="http://${x.tok}.local/">`),P('dns-single',x=>`<img src="http://${x.tok}/">`),P('dns-preconnect',x=>`<link rel=preconnect href="https://${x.tok}.example.com">`,{wait:12}),
P('dns-off-prefetch',x=>`<link rel=dns-prefetch href="http://${x.tok}.example.com">`,{scripts:false,wait:12}),
P('payment',x=>F(`b.onclick=()=>new PaymentRequest([{supportedMethods:'https://${x.tok}.example.com/pay'}],{total:{label:'a',amount:{currency:'USD',value:'1'}}}).show().catch(()=>{})`),{wait:12}),
P('payment-ip',x=>F(`b.onclick=()=>new PaymentRequest([{supportedMethods:'${x.h.replace('127.0.0.1','localhost')}'}],{total:{label:'a',amount:{currency:'USD',value:'1'}}}).show().catch(()=>{})`),{wait:12}),
P('fedcm',x=>F(`b.onclick=()=>navigator.credentials.get({identity:{providers:[{configURL:'${x.h.replace('127.0.0.1','localhost')}/c.json',clientId:'1'}]}}).catch(()=>{})`),{wait:12}),
P('attribution',x=>`<img attributionsrc="${x.h}" src="data:,">`),P('keepalive',x=>F(`fetch('${x.h}',{mode:'no-cors',keepalive:true}).catch(()=>{})`)),
P('at-close',x=>F(`addEventListener('pagehide',()=>{navigator.sendBeacon('${x.h}','x');fetch('${x.h}',{mode:'no-cors',keepalive:true})})`),{wait:2}),
P('later',x=>F(`try{fetchLater('${x.h}',{activateAfter:0,mode:'no-cors'})}catch{}`)),
P('window-img',x=>F(`b.onclick=()=>{const w=window.open('');new w.Image().src='${x.h}'}`),{clicks:10}),P('window-fetch',x=>F(`b.onclick=()=>{const w=window.open('');w.fetch('${x.h}',{mode:'no-cors'}).catch(()=>{})}`),{clicks:10}),
P('window-ws',x=>F(`b.onclick=()=>{const w=window.open('');new w.WebSocket('${x.ws}')}`),{clicks:10}),P('window-worker',x=>F(`b.onclick=()=>{const w=window.open('');new w.Worker(URL.createObjectURL(new Blob(["fetch('${x.h}',{mode:'no-cors'})"])))}`),{clicks:5}),
P('window-many',x=>F(`b.onclick=()=>{for(let i=0;i<10;i++)window.open('${x.h}','n'+i)}`),{clicks:5}),
P('frames-many',x=>F(`for(let i=0;i<40;i++){const f=document.createElement('iframe');f.sandbox='allow-scripts';f.srcdoc="<script>new WebSocket('${x.ws}');new Image().src='${x.h}'</scr"+"ipt>";document.body.append(f)}`),{wait:15}),
P('workers-many',x=>F(`for(let i=0;i<30;i++)new Worker(URL.createObjectURL(new Blob(["fetch('${x.h}',{mode:'no-cors'});new WebSocket('${x.ws}')"])))`),{wait:15}),
P('pdf-uri',x=>{x.put('u-'+x.tok+'.pdf',pdf(`<< /S /URI /URI (${x.h}) >>`));return `<iframe src="u-${x.tok}.pdf"></iframe>`},{wait:15}),
P('pdf-js',x=>{x.put('j-'+x.tok+'.pdf',pdf(`<< /S /JavaScript /JS (try{this.submitForm\\("${x.h}"\\)}catch\\(e\\){};app.launchURL\\("${x.h}",true\\);) >>`));return `<embed src="j-${x.tok}.pdf" type="application/pdf">`},{wait:15}),
];
