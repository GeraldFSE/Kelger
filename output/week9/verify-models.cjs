const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const ts=require(path.join(root,'node_modules/typescript'));
const resolve=Module._resolveFilename;
Module._resolveFilename=function(n,...args){return resolve.call(this,n.startsWith('@/')?path.join(root,'src',n.slice(2)):n,...args)};
require.extensions['.ts']=function(m,f){m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)};
const {simulate}=require(path.join(root,'src/lib/simulation.ts'));
const {parseSessionFile}=require(path.join(root,'src/lib/session-file.ts'));
const {inventoryTaskNodes,inventoryTaskEdges}=require(path.join(root,'src/lib/inventory-task-model.ts'));
const settings={initialTime:0,finalTime:60,timeStep:0.0625,savePer:0.0625,timeUnit:'week'};
const cases=[['Base',4,3],['Adjust2',2,3],['Adjust8',8,3],['Delay1',4,1],['Delay6',4,6]];
const summary={settings,cases:[],verification:'Kelger engine compared against independent explicit Euler delay cascade; native Vensim parity pending.'};
fs.mkdirSync(path.join(__dirname,'facilitator-models'),{recursive:true});
for(const [letter,scale,context] of [['A',1,'Pharmacy'],['B',2,'Blood bank']]){
 const nodes=structuredClone(inventoryTaskNodes),edges=structuredClone(inventoryTaskEdges.filter(e=>e.kind==='flow'));
 const pos={'supplier':[100,240],'inventory':[520,240],'customers':[940,240],'customer-demand':[930,480],'base-demand':[1180,380],'demand-increase':[1180,570],'target-inventory':[410,30],'adjustment-time':[670,30],'order-rate':[290,470],'delivery-delay':[40,470]};
 for(const n of nodes){[n.x,n.y]=pos[n.id];if(n.id==='inventory')n.initialValue*=scale;if(['base-demand','demand-increase','target-inventory'].includes(n.id))n.equation=String(Number(n.equation)*scale);}
 for(const [from,to] of [['base-demand','customer-demand'],['demand-increase','customer-demand'],['customer-demand','order-rate'],['target-inventory','order-rate'],['inventory','order-rate'],['adjustment-time','order-rate'],['order-rate','deliveries'],['delivery-delay','deliveries'],['customer-demand','sales'],['inventory','sales']])edges.push({id:from+'-to-'+to,from,to,kind:'causal'});
 const file={format:'utc2704-session',version:1,sessionId:'w9-'+letter.toLowerCase()+'-draft-v01',title:`Week 9 ${letter} ${context} reference draft v0.1`,exportedAt:'2026-10-05T00:00:00.000Z',nodes,edges};
 if(!parseSessionFile(file).ok)throw Error('Import validation failed');
 fs.writeFileSync(path.join(__dirname,'facilitator-models',`task-${letter}-kelger-reference.json`),JSON.stringify(file,null,2));
 for(const [name,adjust,delay] of cases){
  const runNodes=structuredClone(nodes);runNodes.find(n=>n.id==='adjustment-time').equation=String(adjust);runNodes.find(n=>n.id==='delivery-delay').equation=String(delay);
  const r=simulate(runNodes,edges,settings);if(r.errors.length||r.warnings.length)throw Error(JSON.stringify({errors:r.errors,warnings:r.warnings}));
  const vals=r.series.find(s=>s.id==='inventory').values;let stock=100*scale,l1=10*scale*delay/3,l2=l1,l3=l1,maxError=0;
  r.points.forEach((p,i)=>{maxError=Math.max(maxError,Math.abs(vals[i]-stock));const d=(10+(p.time>=10?5:0))*scale,o=Math.max(0,d+(100*scale-stock)/adjust),a=l1/(delay/3),b=l2/(delay/3),c=l3/(delay/3),sale=Math.min(d,stock/settings.timeStep);stock+=(c-sale)*settings.timeStep;l1+=(o-a)*settings.timeStep;l2+=(a-b)*settings.timeStep;l3+=(b-c)*settings.timeStep;});
  if(maxError>1e-8)throw Error('Independent mismatch '+maxError);
  const min=Math.min(...vals),max=Math.max(...vals);
  summary.cases.push({task:letter,name,adjust,delay,min,minTime:r.points[vals.indexOf(min)].time,max,final:vals.at(-1),at10:vals[160],at20:vals[320],maxError});
  fs.writeFileSync(path.join(__dirname,'facilitator-models',`${letter}-${name}-reference.csv`),'Time,Inventory\n'+r.points.map((p,i)=>p.time+','+vals[i]).join('\n')+'\n');
 }
}
fs.writeFileSync(path.join(__dirname,'benchmarks.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
