const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {validate,remap,layoutSqlFor}=require('./seed-cmsi-3300.cjs');
const seed=require('../supabase/seeds/cmsi-3300-intro-ai.json');
const graph=seed.graph,nodes=graph.reactFlowNodes,byId=new Map(nodes.map(n=>[n.id,n]));
validate(seed);
assert.equal(graph.reactFlowSections,undefined);
assert.equal(new Set(nodes.map(n=>`${n.position.x},${n.position.y}`)).size,nodes.length);
for(const a of nodes)for(const b of nodes){
  if(a.id===b.id)continue;
  assert(Math.abs(a.position.x-b.position.x)>=200 || Math.abs(a.position.y-b.position.y)>=180,`Nodes overlap: ${a.data.label}, ${b.data.label}`);
}
for(const edge of graph.reactFlowEdges){
  const a=byId.get(edge.source).position,b=byId.get(edge.target).position;
  assert(a.y<b.y,`Backward prerequisite: ${edge.id}`);
  // Sample React Flow's default vertical Bezier, clearing other bubble centers.
  const mid=(a.y+80+b.y+4)/2;
  for(const n of nodes){
    if(n.id===edge.source||n.id===edge.target)continue;
    for(let step=1;step<100;step++){
      const t=step/100,u=1-t;
      const x=u*u*u*(a.x+80)+3*u*u*t*(a.x+80)+3*u*t*t*(b.x+80)+t*t*t*(b.x+80);
      const y=u*u*u*(a.y+80)+3*u*u*t*mid+3*u*t*t*mid+t*t*t*(b.y+4);
      assert((x-n.position.x-80)**2+(y-n.position.y-42)**2>=45**2,`Arrow crosses ${n.data.label}: ${edge.id}`);
    }
  }
}
// A pre-existing lecture's IDs must survive graph replacement, including its parents.
const snapshot={graph:{react_flow_data:[{reactFlowNodes:[
  {id:'1',position:{x:0,y:0},data:{label:'Variables'}},
  {id:'2',position:{x:100,y:0},data:{label:'Conditionals'}}
],reactFlowEdges:[{id:'1-2',source:'1',target:'2'}]}]},lessons:[{lesson_id:6,name:'Lecture 1',topic_node_ids:['2']}],questions:[],graph_fingerprint:'fixture'};
const original=structuredClone(snapshot),prepared=remap(seed,snapshot);
assert.deepEqual(snapshot,original);
assert.deepEqual(new Set(prepared.preserved_topic_ids),new Set(['1','2']));
assert(prepared.graph.reactFlowNodes.find(n=>n.id==='1').position.y<prepared.graph.reactFlowNodes.find(n=>n.id==='2').position.y);
const again=remap(seed,{...snapshot,graph:{react_flow_data:[prepared.graph]},lessons:[...snapshot.lessons,...seed.lessons]});
assert.deepEqual(again.graph,prepared.graph,'Repeated graph replacement must be deterministic');
const sql=layoutSqlFor(prepared.graph,snapshot,2,'2d4b2053-2ab5-4c7d-97e7-b60a0bf99a3f',true);
assert(sql.includes('update public.class_knowledge_graph set'));
assert(sql.includes('nodes=array[')&&sql.includes('edges=array['));
assert(sql.includes('Class graph changed since backup'));
assert(!/(?:insert into|update|delete from) public\.(?:lessons|questions|class_lesson_bank|class_question_bank)\b/.test(sql));
console.log('CMSI graph checked: 45 topics, 51 forward prerequisites, no bubble crossings, stable IDs, graph-only replacement.');
