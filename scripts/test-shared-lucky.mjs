import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
const port = await new Promise(resolve => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => { const port = probe.address().port; probe.close(() => resolve(port)); });
});
const server = spawn(process.execPath, ['--import','tsx','scripts/start.mjs'], {
  env: {...process.env, PORT:String(port), NODE_ENV:'production'}, stdio:['ignore','pipe','pipe']
});
let log = ''; server.stdout.on('data', d=>log+=d); server.stderr.on('data', d=>log+=d);
const sockets=[];
async function wait(fn, label) {
  for(let i=0;i<600;i++){const v=fn();if(v)return v;if(server.exitCode!==null)throw Error(log);await delay(25);}
  throw Error('Timeout '+label+' '+log);
}
async function join(id) {
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws/visitors'); sockets.push(ws);
  const messages=[]; ws.on('message',d=>messages.push(JSON.parse(d.toString()))); ws.on('error',()=>{});
  await wait(()=>ws.readyState===WebSocket.OPEN,'open');
  const send=obj=>ws.send(JSON.stringify(obj));
  send({type:'join',id,displayName:id,x:0,y:0,z:96,yaw:0});
  const init=await wait(()=>messages.find(m=>m.type==='init'),'init');
  return {ws,send,messages,init};
}
try {
  await wait(()=>log.includes('Galerie server listening'),'startup');
  const a=await join('v_test_lucky_a');
  const b=await join('v_test_lucky_b');
  assert.equal(a.init.luckyShared.controllerId,'v_test_lucky_a');
  assert.equal(b.init.luckyShared.controllerId,'v_test_lucky_a');
  a.send({type:'lucky:update',lucky:{x:2,y:0,z:96,yaw:0,speed:1,animState:'walk',mode:'follow'}});
  await wait(()=>b.messages.find(m=>m.type==='lucky:updated'&&m.lucky.x===2),'initial dog');
  b.send({type:'lucky:command',action:'sit'});
  const sit=await wait(()=>a.messages.find(m=>m.type==='lucky:shared'&&m.action==='sit'),'sit handoff');
  assert.equal(sit.controllerId,'v_test_lucky_b'); assert.equal(sit.state.mode,'sit'); assert.equal(sit.state.x,2);
  b.send({type:'lucky:command',action:'come'});
  const come=await wait(()=>a.messages.find(m=>m.type==='lucky:shared'&&m.action==='come'),'come handoff');
  assert.equal(come.state.mode,'follow');
  a.send({type:'lucky:command',action:'pet'});
  const pet=await wait(()=>b.messages.find(m=>m.type==='lucky:shared'&&m.action==='pet'),'pet handoff');
  assert.equal(pet.controllerId,'v_test_lucky_a');
  a.ws.close();
  await wait(()=>b.messages.find(m=>m.type==='lucky:shared'&&m.controllerId==='v_test_lucky_b'),'disconnect handoff');
  console.log('PASS: one shared Lucky, sit/come/pet handoffs, disconnect recovery');
} finally { for(const ws of sockets)ws.terminate();server.kill(); }
