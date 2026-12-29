import R from '@dimforge/rapier3d-compat';import assert from 'assert';
import * as E from '../public/edit.js';import {STARTERS,LIBRARY} from '../public/designs.js';import {Zook,makeWorld,solve,rig,add,sub,len} from '../public/zook.js';
await R.init();const near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-6);
const sym=d=>d.parts.filter(p=>p.twin).every(p=>{const t=E.get(d,p.twin);return near(t.a,[-p.a[0],p.a[1],p.a[2]])&&near(t.b,[-p.b[0],p.b[1],p.b[2]])});
for(const k in STARTERS){const d=STARTERS[k]();assert(sym(d),k);assert.deepEqual(E.clean(JSON.parse(JSON.stringify(d))),d,k)}
// tutorial flow: body, leg pair, copy
const d=STARTERS.blank();let l=E.attach(d,E.root(d),[.3,0,.3],[1,0,0],LIBRARY.leg.make);assert.equal(d.parts.length,5);assert(sym(d));
const up=E.get(d,l.parent);const c=E.copy(d,up);assert.equal(d.parts.length,9);assert(sym(d));
E.change(d,up,p=>{p.b=add(p.b,[.1,.05,0])});assert(sym(d));assert(near(E.get(d,l.id).a,up.b)||len(sub(E.get(d,l.id).a,up.b))<.05);
E.change(d,E.root(d),p=>{p.w=.5});assert(sym(d));
const run=(d,s=8)=>{const w=makeWorld(R),q=new Zook(R,w,d);let up=1;for(let i=0;i<120*s;i++){q.drive({x:0,z:30});w.step();up=Math.min(up,q.upright())}const p=q.position();w.free();return[p.x.toFixed(1),p.y.toFixed(2),p.z.toFixed(1),up.toFixed(2)].join(' ')};
console.log('built from library legs:',run(d));
for(const [kind,zs] of [['spider',[.35,.1,-.15,-.35]],['flipper',[.3,0,-.3]],['leg',[.35,0,-.35]]]){const e=STARTERS.blank();zs.forEach((z,i)=>{const m=E.attach(e,E.root(e),[.28,0,z],[1,0,0],LIBRARY[kind].make);m.phase=i%2*.5;E.get(e,m.twin).phase=(m.phase+.5)%1});console.log(kind,run(e))}
// several parts at once
{const m=STARTERS.scuttler(),lower=m.parts.filter(p=>p.move==='two'&&p.b[0]>0),upper=lower.map(p=>E.get(m,p.parent)),n=m.parts.length;
assert.equal(E.tops(m,[E.root(m),...upper,...lower]).length,3);assert.equal(E.tops(m,[upper[0],E.get(m,upper[0].twin)]).length,1);
const two=[upper[0],upper[1]],gap=two[0].a[2]-two[1].a[2],made=E.copyAll(m,two);assert.equal(made.length,2);assert.equal(m.parts.length,n+8);assert(sym(m));
assert(Math.abs(made[0].a[2]-made[1].a[2]-gap)<.12);assert(E.clean(m));
while(E.copyAll(m,m.parts));const full=m.parts.length;assert(E.moving(m.parts)<=E.MAX_MOVING);assert.equal(E.copyAll(m,m.parts),null);assert.equal(m.parts.length,full);}
// fuzz: random edits keep a valid, finite design
let s=5;const r=()=>(s=s*16807%2147483647)/2147483647;let runs=0;
for(let n=0;n<60;n++){const e=STARTERS[['strider','scuttler','spindle','blank'][n%4]]();
 for(let i=0;i<25;i++){const p=e.parts[Math.floor(r()*e.parts.length)],link=r()<.7;const o=Math.floor(r()*8);
  if(o==0)E.copy(e,p);else if(o==1)E.mirror(e,p);else if(o==2)E.remove(e,p,link);else if(o==3)E.attach(e,p,p.b,[r()-.5,r()-.5,r()-.5],Object.values(LIBRARY)[Math.floor(r()*6)].make,link);
  else if(o==4&&p.parent!=null)E.change(e,p,q=>{const b=add(q.a,[r()-.5,r()-.5,r()-.5]);if(len(sub(b,q.a))>.08)q.b=b},link);else if(o==5)E.change(e,p,q=>{q.w=.02+r()*.4;q.square=r();q.point=r()},link);else if(o==6)E.setMove(e,p,['none','one','two'][Math.floor(r()*3)],link);else if(p.parent!=null)E.moveBase(e,p,[r()*.6-.3,r()*.4-.2,r()*.6-.3],link)}
 assert(E.clean(e),'fuzz '+n);assert(e.parts.length<=E.MAX_PARTS&&E.moving(e.parts)<=E.MAX_MOVING);const w=makeWorld(R),q=new Zook(R,w,e);for(let i=0;i<360;i++){q.drive({x:3,z:3});w.step()}const p=q.position();assert(Number.isFinite(p.x+p.y+p.z),'nan '+n);if(Math.hypot(p.x,p.z)>12||p.y>6)console.log('launched',n);runs++;w.free()}
assert.equal(E.clean({parts:[]}),null);assert.equal(E.clean({parts:[{id:1,parent:2,a:[0,0,0],b:[1,0,0]}]}),null);
console.log('ok',runs)
