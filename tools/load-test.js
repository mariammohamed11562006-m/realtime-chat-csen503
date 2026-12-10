// Tests the existing JSON WebSocket routing protocol on a server you control.
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { WebSocket } = require('ws');
async function run(url='ws://localhost:3000', count=4, rounds=10, mode='login') {
 if(!['login','auth','echo','mock'].includes(mode)) throw Error('Mode must be login, auth, echo or mock');
 if(!Number.isInteger(count)||count<2||count>32||!Number.isInteger(rounds)||rounds<1||rounds>1000) throw Error('Use 2–32 clients and 1–1000 rounds');
 const password=randomUUID(), prefix='bench-'+randomUUID(), clients=[], pending=new Map(), samples=[];
 let sent=0, duplicates=0, wrongRecipient=0;
 try {
  for(let i=0;i<count;i++) {
   const name=prefix+'-'+i, ws=new WebSocket(url); clients.push({name,ws});
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Login timeout')),5000), id=randomUUID(), regId=randomUUID();
    ws.on('error',e=>{clearTimeout(timer);reject(e);});
    ws.on('open',()=>{
     if(mode==='echo'){clearTimeout(timer);resolve();return;}
     ws.send(JSON.stringify(mode==='auth'?{type:'register',from:name,id:regId,password}:{type:'login',from:name,id}));
    });
    ws.on('message',data=>{
     let m;try{m=JSON.parse(data.toString());}catch{return;}
     if(mode==='auth'&&m.type==='ack'&&m.ackId===regId)ws.send(JSON.stringify({type:'login',from:name,id,password}));
     if(m.type==='ack'&&m.ackId===id){clearTimeout(timer);resolve();}
     if(m.type==='error'){clearTimeout(timer);reject(Error(m.body));}
     if(mode==='mock'&&m.type==='msg'&&typeof m.body==='string'&&m.body.startsWith('echo: ')){
      const id=m.body.slice(6).split(' ')[1], p=pending.get(id);
      if(!p)return;
      if(m.from!=='bot'||m.to!==name||p.from!==name||m.body!=='echo: '+p.body){wrongRecipient++;return;}
      if(p.received){duplicates++;return;}p.received=true;samples.push(performance.now()-p.start);
      return;
     }
     if(m.type==='msg'&&pending.has(m.id)){
      if(mode==='auth') ws.send(JSON.stringify({type:'ack',ackId:m.id}));
      const p=pending.get(m.id);if(m.to!==p.to||(mode==='echo'?p.from!==name:p.to!==name)||m.body!==p.body){wrongRecipient++;return;}
      if(p.received){duplicates++;return;}p.received=true;samples.push(performance.now()-p.start);
     }
    });
   });
  }
  const start=performance.now();
  for(let r=0;r<rounds;r++) for(let i=0;i<count;i++){
   const from=clients[i],to=clients[(i+1)%count],id=randomUUID();
   const body=mode==='mock'?'benchmark '+id+' '+r:'benchmark '+r;
   pending.set(id,{start:performance.now(),from:from.name,to:to.name,body,received:false});sent++;
   from.ws.send(JSON.stringify({type:'msg',id,from:from.name,to:to.name,ts:Date.now(),body}));
  }
  while(samples.length<sent&&performance.now()-start<5000) await new Promise(r=>setTimeout(r,10));
  const elapsed=performance.now()-start; await new Promise(r=>setTimeout(r,100));
  const result={mode,clients:count,sent,received:samples.length,missing:sent-samples.length,duplicates,wrongRecipient,averageLatencyMs:samples.length?samples.reduce((a,b)=>a+b,0)/samples.length:null,messagesPerSecond:samples.length/(elapsed/1000)};
  console.log(JSON.stringify(result,null,2)); if(result.missing||duplicates||wrongRecipient)process.exitCode=1; return result;
 } finally {for(const {ws} of clients)ws.terminate();}
}
if(require.main===module)run(process.argv[2],Number(process.argv[3]||4),Number(process.argv[4]||10),process.argv[5]||'login').catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={run};
