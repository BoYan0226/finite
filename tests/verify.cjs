const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const source=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
function environment(saved=0, reduce=false, hz=60){
 let now=0, id=0; const raf=new Map(), events={}, docEvents={}, history=[];
 const storage=new Map([['finite-viewing-v5',String(saved)]]);
 function element(){const classes=new Set();const e={children:[],dataset:{},textContent:'',disabled:false,attrs:{},style:{transform:'',setProperty(k,v){this[k]=v}},classList:{add(x){if(x==='gone'&&!classes.has(x))history.push({type:'gone',index:Number(e.dataset.fragment),time:now});classes.add(x)},remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(x,on){if(x==='is-presented'&&on&&!classes.has(x))history.push({type:'present',index:Number(e.dataset.fragment),time:now});on?classes.add(x):classes.delete(x)}},appendChild(x){this.children.push(x)},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this[k]=fn}};Object.defineProperty(e,'offsetWidth',{get(){throw Error('Forced synchronous layout')}});return e}
 const fragments=Array.from({length:10},(_,i)=>Object.assign(element(),{dataset:{fragment:String(i)}}));
 const nodes=new Map(['#count','#continue','#scene','#ticks','#announcement'].map(k=>[k,element()]));
 const motion={matches:reduce,addEventListener(k,fn){this[k]=fn}};
 const document={hidden:false,querySelector:k=>nodes.get(k),querySelectorAll:()=>fragments,createElement:element,addEventListener:(k,fn)=>docEvents[k]=fn};
 vm.runInNewContext(source,{document,window:{addEventListener:(k,fn)=>events[k]=fn,matchMedia:()=>motion},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},performance:{now:()=>now},requestAnimationFrame:fn=>{const n=++id;raf.set(n,fn);return n},innerHeight:800});
 function tick(ms){const end=now+ms;while(now<end-.001){now=Math.min(end,now+1000/hz);const batch=[...raf];raf.clear();batch.forEach(([,fn])=>fn(now))}}
 return{tick,nodes,fragments,events,document,docEvents,storage,history,raf,motion,count:()=>String(nodes.get('#ticks').children.filter(x=>!x.classList.contains('spent')).length).padStart(2,'0'),wheel:(dy,extra={})=>events.wheel({deltaY:dy,deltaX:0,deltaMode:0,preventDefault(){},...extra}),scale:()=>Number(nodes.get('#scene').style.transform.match(/scale\(([^)]+)\)/)?.[1]||1),blur:()=>parseFloat(nodes.get('#scene').style['--motion-blur']||0)};
}
const frameMs=1000/60;
const e=environment();e.tick(frameMs);e.wheel(100);
assert.equal(e.count(),'10','input is held only until the next paint');assert.equal(e.scale(),1);
e.tick(frameMs);assert.equal(e.count(),'09');assert.ok(e.scale()<1);assert.ok(Math.abs(parseFloat(e.fragments[4].style['--drift-x']))>0,'photo slide shares the removal frame');
for(let i=0;i<9;i++){
 e.tick(320);e.wheel(100);e.tick(frameMs);
 assert.equal(e.count(),String(8-i).padStart(2,'0'),'each restarted gesture advances on its first render frame');
 const focused=e.fragments.filter(f=>f.classList.contains('is-presented'));
 assert.equal(focused.length,i===8?0:1,'exactly one upcoming target');
}
e.tick(5000);assert.equal(e.raf.size,0);assert.equal(e.scale(),1);assert.equal(e.nodes.get('#continue').disabled,true);
assert.equal(e.nodes.get('#ticks').children.filter(x=>x.classList.contains('spent')).length,10);
assert.equal(e.nodes.get('#continue').style['--remaining'],'0');
for(let i=0;i<10;i++){const shown=e.history.find(x=>x.type==='present'&&x.index===i);const gone=e.history.find(x=>x.type==='gone'&&x.index===i);assert.ok(gone.time>shown.time,'every target gets a distinct visible frame')}
e.wheel(-1000);e.tick(100);assert.equal(e.count(),'00');assert.equal(environment(10).count(),'10','refresh resets previous progress');
const burst=environment();for(let i=0;i<20;i++)burst.wheel(120);burst.tick(frameMs);assert.equal(burst.count(),'09','events in one frame merge rather than skip unseen targets');burst.tick(5000);assert.equal(burst.count(),'09','no release backlog after scrolling stops');
const fine=environment();for(let i=0;i<10;i++){fine.wheel(40);fine.tick(frameMs)}assert.equal(fine.count(),'09','continuous trackpad input only removes one');fine.tick(5000);assert.equal(fine.count(),'09');fine.wheel(100);fine.tick(frameMs);assert.equal(fine.count(),'08','restart after pause rearms immediately');
const threshold=environment();threshold.wheel(8);threshold.tick(frameMs);assert.equal(threshold.scale(),1);assert.equal(threshold.count(),'10');threshold.wheel(16);threshold.tick(frameMs);assert.equal(threshold.count(),'09');assert.ok(threshold.scale()<1,'threshold crossing synchronizes retreat with disappearance');
const stacked=environment();const stackScales=[];for(let i=0;i<4;i++){stacked.nodes.get('#continue').click();stacked.tick(frameMs);stackScales.push(stacked.scale())}assert.ok(stackScales.every((s,i)=>!i||s<stackScales[i-1]),'continuous impulses deepen retreat without restarting');assert.ok(stackScales.at(-1)>.66,'compression stays bounded');
const motion=environment();motion.wheel(100);const scales=[],blurs=[];for(let i=0;i<240;i++){motion.tick(frameMs);scales.push(motion.scale());blurs.push(motion.blur())}const peak=scales.indexOf(Math.min(...scales));assert.ok(peak<20);for(let i=peak+1;i<scales.length;i++)assert.ok(scales[i]>=scales[i-1]-.00002,'return remains monotonic');assert.ok(Math.max(...blurs)>6);assert.equal(scales.at(-1),1);
const minByHz=[30,60,120].map(hz=>{const a=environment(0,false,hz);a.wheel(100);let min=1;for(let i=0;i<hz*3;i++){a.tick(1000/hz);min=Math.min(min,a.scale())}return min});assert.ok(Math.max(...minByHz)-Math.min(...minByHz)<.018);
const hidden=environment();hidden.wheel(200);hidden.document.hidden=true;hidden.docEvents.visibilitychange();hidden.tick(3000);hidden.document.hidden=false;hidden.docEvents.visibilitychange();hidden.tick(1000);assert.equal(hidden.count(),'10','hidden pending input is discarded');hidden.wheel(100);hidden.tick(frameMs);assert.equal(hidden.count(),'09');
const reduced=environment(0,true);reduced.wheel(100);reduced.tick(frameMs);assert.equal(reduced.count(),'09');assert.equal(reduced.scale(),1);assert.equal(reduced.blur(),0);assert.equal(reduced.fragments[4].style['--drift-x'],undefined);
const touch=environment();touch.events.touchstart({touches:[{clientX:100,clientY:600}]});for(let i=1;i<=4;i++){touch.events.touchmove({touches:[{clientX:100,clientY:600-i*80}]});touch.tick(frameMs)}assert.equal(touch.count(),'09','one continuous swipe only removes one');touch.events.touchend();touch.events.touchstart({touches:[{clientX:100,clientY:600}]});touch.events.touchmove({touches:[{clientX:100,clientY:500}]});touch.tick(frameMs);assert.equal(touch.count(),'08','lift and swipe rearms touch');
const key=environment();key.nodes.get('#continue').click();key.tick(frameMs);assert.equal(key.count(),'09');key.events.keydown({key:'ArrowDown',target:{tagName:'BODY'},preventDefault(){}});key.tick(frameMs);assert.equal(key.count(),'08');
const table=environment();const stack=table.fragments.map(f=>f.style.zIndex);assert.deepEqual(stack,['10','9','8','7','6','5','4','3','2','1']);table.wheel(100);table.tick(4000);const offset=i=>parseFloat(table.fragments[i].style['--drift-x']||0);const turn=i=>parseFloat(table.fragments[i].style['--drift-angle']||0);assert.ok(Math.abs(offset(2))>20);assert.ok(turn(2)>3&&turn(4)<-1.5);const settled=offset(4);table.tick(1000);assert.equal(offset(4),settled);assert.equal(table.raf.size,0);assert.deepEqual(table.fragments.map(f=>f.style.zIndex),stack);
const driftByHz=[30,60,120].map(hz=>{const a=environment(0,false,hz);a.wheel(100);a.tick(4000);return parseFloat(a.fragments[4].style['--drift-x'])});assert.ok(Math.max(...driftByHz)-Math.min(...driftByHz)<.01);
console.log('PASS: one release per wheel gesture and touch swipe; pause/restart rearming; same-frame disappearance/camera/slide; one visible target per frame; input coalescing without backlog; accumulated motion; monotonic return; frame-rate consistency; focus; fixed stack; reduced motion; hidden input; click/key; refresh; idle loop.');
console.log(JSON.stringify({stackScales,peakBlur:Math.max(...blurs),minByHz,driftByHz}));
const inertia=environment();inertia.wheel(120);inertia.tick(frameMs);for(const d of [80,40,20,10,5,2,1,1]){inertia.tick(20);inertia.wheel(d)}inertia.tick(frameMs);assert.equal(inertia.count(),'09','decaying inertia does not remove more');assert.ok(inertia.scale()<1,'camera is still displaced');inertia.wheel(80);inertia.tick(frameMs);assert.equal(inertia.count(),'08','fresh acceleration interrupts inertia before camera returns');
for(const d of [40,18,8,3,1]){inertia.tick(20);inertia.wheel(d)}inertia.tick(frameMs);assert.equal(inertia.count(),'08');inertia.wheel(60);inertia.tick(frameMs);assert.equal(inertia.count(),'07','third quick gesture works before return');
const repeated=environment();for(let i=0;i<6;i++){if(i){repeated.tick(170);assert.ok(repeated.scale()<1,'next gesture arrives before camera settles')}repeated.wheel(30);repeated.tick(frameMs);assert.equal(repeated.count(),String(9-i).padStart(2,'0'),'short stop and restart never locks after two gestures')}
const steady=environment();for(let i=0;i<25;i++){steady.wheel(100);steady.tick(40)}assert.equal(steady.count(),'09','steady uninterrupted scrolling is still one gesture');
const noisyTail=environment();noisyTail.wheel(120);noisyTail.tick(frameMs);for(const d of [50,20,8,4,2,3,2,4,1,2]){noisyTail.tick(20);noisyTail.wheel(d)}noisyTail.tick(frameMs);assert.equal(noisyTail.count(),'09','small noisy inertia cannot impersonate a new push');
console.log('PASS: six quick stop/restart gestures before settling; new pushes during old inertia; third gesture stays responsive; uninterrupted scrolling and noisy inertia still release once.');