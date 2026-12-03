const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function compile(file){return ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText;}
function load(file){const module={exports:{}};vm.runInThisContext('(function(exports,require){'+compile(file)+'})')(module.exports,require);return module.exports;}
const api=load('src/lib/courses/lesson-overview.ts');
const {instructorGraphData}=load('src/lib/courses/graph.ts');
const seed=require('../supabase/seeds/cmsi-3300-intro-ai.json');
const graph=instructorGraphData(seed.graph),original=JSON.stringify(graph);
const lessons=seed.lessons.map(lesson=>({id:lesson.seed_key,title:lesson.name,topicIds:lesson.topic_node_ids}));
const groups=api.groupLessonTopics(graph,lessons);
function checkView(view){
  const ids=new Set(view.nodes.map(node=>node.id));assert.equal(ids.size,view.nodes.length);
  assert(view.edges.every(edge=>ids.has(edge.source)&&ids.has(edge.target)&&edge.source!==edge.target));
  assert.equal(new Set(view.edges.map(e=>JSON.stringify([e.source,e.target]))).size,view.edges.length);
  const roots=view.nodes.filter(node=>!node.parentId);
  for(const a of roots)for(const b of roots){if(a.id===b.id)continue;assert(a.position.x+a.width<=b.position.x||b.position.x+b.width<=a.position.x||a.position.y+a.height<=b.position.y||b.position.y+b.height<=a.position.y,'Lesson boxes overlap');}
  const byId=new Map(view.nodes.map(node=>[node.id,node]));
  for(const node of view.nodes.filter(node=>node.parentId)){
    const parent=byId.get(node.parentId);assert(parent);assert(node.position.x>=0&&node.position.y>=0);assert(node.position.x+160<=parent.width+1e-6);assert(node.position.y+106<=parent.height);
  }
}
function harness(){
  let cells=[],cursor=0,effects=[];
  const equal=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
  const hooks={useState(initial){const i=cursor++;if(!(i in cells))cells[i]=typeof initial==='function'?initial():initial;return[cells[i],value=>cells[i]=typeof value==='function'?value(cells[i]):value];},useRef(initial){return hooks.useState(()=>({current:initial}))[0];},useMemo(fn,deps){const i=cursor++;if(!cells[i]||!equal(cells[i].deps,deps))cells[i]={deps,value:fn()};return cells[i].value;},useCallback(fn,deps){return hooks.useMemo(()=>fn,deps);},useEffect(fn,deps){const i=cursor++;if(!cells[i]||!equal(cells[i].deps,deps)){cells[i]?.cleanup?.();cells[i]={deps};effects.push(()=>cells[i].cleanup=fn());}}};
  return{hooks,render(fn){cursor=0;effects=[];const result=fn();effects.forEach(fn=>fn());return result;}};
}
(async()=>{
  assert.equal(groups.length,7);assert.equal(new Set(groups.flatMap(g=>g.ownedIds)).size,45);
  const scrambled=api.groupLessonTopics(graph,[lessons[2],lessons[0],lessons[6],lessons[1],lessons[5],lessons[4],lessons[3]]);
  assert.deepEqual(scrambled.map(g=>g.id),groups.map(g=>g.id));
  {
    // Home lesson = earliest lesson that tags a topic; topic links lift to home lessons, weighted
    // by count; implied links (1→5→7 makes 1→7 redundant) stay in the data but aren't drawn.
    const view=await api.layoutLessonOverview(graph,groups,[]);
    const num=id=>groups.findIndex(g=>g.id===id)+1;
    const links=Object.fromEntries(view.lessonLinks.map(l=>[num(l.source)+'->'+num(l.target),[l.weight,l.redundant]]));
    assert.deepEqual(links,{'1->2':[2,false],'1->3':[3,false],'1->4':[1,false],'1->5':[1,false],'5->6':[1,false],'5->7':[1,false],'1->7':[1,true]});
    const drawn=view.edges.filter(e=>e.type==='lessonDependency');
    assert.equal(drawn.length,6);assert(!drawn.some(e=>e.source===groups[0].nodeId&&e.target===groups[6].nodeId));
    assert(drawn.every(e=>e.style?.strokeWidth===undefined),'Lesson links use the shared graph stroke width');
  }
  checkView(await api.layoutLessonOverview(graph,scrambled,null));
  const sorted=api.sortMapLessons([{id:'ten',title:'10 — Ten',topicIds:[]},{id:'two',title:'Lesson 2',topicIds:[]},{id:'one',title:'01 — One',topicIds:[]},{id:'other',title:'Other',topicIds:[]}]);
  assert.equal(sorted.map(g=>g.id).join(),'one,two,ten,other');
  const reduced=api.reduceClusterEdges([{id:'ab',source:'a',target:'b'},{id:'bc',source:'b',target:'c'},{id:'ac',source:'a',target:'c'},{id:'detail',source:'topic',target:'c'}],new Set(['a','b','c']));
  assert.equal(reduced.map(e=>e.id).join(),'ab,bc,detail');
  // Contracting an acyclic topic map can create a cluster cycle; keep reachability.
  const cyclicEdges=[{id:'ab',source:'a',target:'b'},{id:'ac',source:'a',target:'c'},{id:'bc',source:'b',target:'c'},{id:'cb',source:'c',target:'b'}];
  const simplified=api.reduceClusterEdges(cyclicEdges,new Set(['a','b','c']));
  const reachable=(edges,source,target)=>{const pending=[source],seen=new Set([source]);while(pending.length){const id=pending.pop();for(const e of edges)if(e.source===id){if(e.target===target)return true;if(!seen.has(e.target)){seen.add(e.target);pending.push(e.target);}}}return false;};
  for(const a of ['a','b','c'])for(const b of ['a','b','c'])assert.equal(reachable(simplified,a,b),reachable(cyclicEdges,a,b));
  const weightedGraph={nodes:['a1','a2','b1','b2','c'].map(id=>({id,type:'studioTopic',position:{x:0,y:0},data:{label:id}})),edges:[{id:'a1b1',source:'a1',target:'b1'},{id:'a2b2',source:'a2',target:'b2'},{id:'duplicate',source:'a1',target:'b1'},{id:'bc',source:'b1',target:'c'},{id:'ac',source:'a1',target:'c'}]};
  const weightedGroups=api.groupLessonTopics(weightedGraph,[{id:'a',title:'01 A',topicIds:['a1','a2']},{id:'b',title:'02 B',topicIds:['b1','b2']},{id:'c',title:'03 C',topicIds:['c']}]);
  const weighted=await api.layoutLessonOverview(weightedGraph,weightedGroups,null);
  assert.equal(weighted.edges.length,2);assert.equal(weighted.edges[0].data.topicLinkCount,2);
  const openWeighted=await api.layoutLessonOverview(weightedGraph,weightedGroups,'a');
  assert(openWeighted.edges.every(edge=>edge.source.startsWith('lesson:')&&edge.target.startsWith('lesson:')),'Cross-lesson links stay at card boundaries');

  const overview=await api.layoutLessonOverview(graph,groups,null);checkView(overview);assert.equal(overview.nodes.length,7);assert.equal(overview.edges.length,6);
  for(const group of groups){
    const open=await api.layoutLessonOverview(graph,groups,group.id);checkView(open);
    assert.equal(open.nodes.filter(n=>n.type==='studioTopic').length,group.topicIds.length);
    assert.equal(open.nodes.filter(n=>n.type==='studioLesson'&&!n.data.expanded).length,6);
    assert(open.nodes.filter(n=>n.type==='studioTopic').every(n=>n.data.lessonOwned));
    assert(group.topicIds.every(id=>open.nodes.some(n=>n.id===id)));
  }
  assert.equal(JSON.stringify(graph),original,'Overview layout cannot edit saved course graph');
  const shared=api.groupLessonTopics(graph,[...lessons,{id:'shared',title:'Revisited topics',topicIds:[lessons[0].topicIds[0],'missing']}]);
  const sharedView=await api.layoutLessonOverview(graph,shared,'shared');checkView(sharedView);
  assert.equal(sharedView.nodes.filter(n=>n.id===lessons[0].topicIds[0]).length,1);
  const missing=api.groupLessonTopics(graph,lessons.slice(1));assert(missing.some(g=>g.title==='Other topics'));assert.equal(new Set(missing.flatMap(g=>g.ownedIds)).size,45);
  const cycleGraph={nodes:['a','b','c','d'].map(id=>({id,type:'studioTopic',position:{x:0,y:0},data:{label:id}})),edges:[{id:'ab',source:'a',target:'b'},{id:'bc',source:'b',target:'c'},{id:'cd',source:'c',target:'d'}]};
  const cyclic=api.groupLessonTopics(cycleGraph,[{id:'x',title:'X',topicIds:['a','c']},{id:'y',title:'Y',topicIds:['b','d']}]);checkView(await api.layoutLessonOverview(cycleGraph,cyclic,null));
  for(const zoom of [.05,.2,.4,.65,1,1.5,2])for(const minimum of [12,14])assert(api.graphLabelSize(zoom,minimum)*zoom>=minimum-1e-8);
  // Multiple open lessons, anchored reflow, relative zoom thresholds.
  const both=await api.layoutLessonOverview(graph,groups,[groups[0].id,groups[1].id]);checkView(both);
  assert.equal(both.nodes.filter(n=>n.type==='studioLesson'&&n.data.expanded).length,2);
  const anchorNode=overview.nodes.find(n=>n.id===groups[3].nodeId);
  const anchored=await api.layoutLessonOverview(graph,groups,[groups[1].id,groups[3].id,groups[5].id],1,{lessonId:groups[3].id,x:anchorNode.position.x,y:anchorNode.position.y});checkView(anchored);
  assert.deepEqual(anchored.nodes.find(n=>n.id===groups[3].nodeId).position,anchorNode.position,'Anchor lesson keeps its place while others reflow');
  const all=groups.map(g=>g.id),fitZoom=0.3;
  assert.deepEqual(api.lessonsToExpand(overview,new Set(),api.expandZoom(fitZoom)*.99,fitZoom),[]);
  assert.deepEqual(api.lessonsToExpand(overview,new Set(),api.expandZoom(fitZoom),fitZoom),all,'Past the threshold every lesson opens');
  assert.deepEqual(api.lessonsToExpand(overview,new Set(all),api.collapseZoom(fitZoom),fitZoom),all,'Hysteresis between collapse and expand');
  assert.deepEqual(api.lessonsToExpand(overview,new Set(all),api.collapseZoom(fitZoom)*.99,fitZoom),[]);
  // Prerequisite layering: dependents sit below every lesson they depend on; independent lessons share rows.
  const pos=new Map(overview.nodes.map(n=>[n.id,n]));
  for(const e of overview.edges){const a=pos.get(e.source),b=pos.get(e.target);assert(a.position.y+a.height<b.position.y,'Links run downward');}
  assert(new Set(overview.nodes.map(n=>n.position.y)).size<overview.nodes.length,'Independent lessons share a row');
  // A sequential course wraps into side-by-side columns joined by S-curves; opening lessons keeps the columns.
  const chainGraph={nodes:[],edges:[]},chainLessons=[];
  for(let l=0;l<16;l++){const ids=[0,1,2].map(t=>`c${l}_${t}`);ids.forEach(id=>chainGraph.nodes.push({id,type:'studioTopic',position:{x:0,y:0},data:{label:id}}));chainLessons.push({id:'c'+l,title:`${l+1} Chain`,topicIds:ids});if(l)chainGraph.edges.push({id:'ce'+l,source:`c${l-1}_0`,target:`c${l}_0`});}
  const chainGroups=api.groupLessonTopics(chainGraph,chainLessons);
  const column=v=>new Map(v.nodes.filter(n=>!n.parentId).map(n=>[n.id,Math.round(n.position.x/100)]));
  const chainClosed=await api.layoutLessonOverview(chainGraph,chainGroups,null,.4,null,undefined,1.6);checkView(chainClosed);
  const xs=new Set(chainClosed.nodes.map(n=>Math.round(n.position.x)));assert(xs.size>=3,'Tall chains wrap into columns');
  assert(chainClosed.edges.some(e=>e.data.wrap),'Column breaks use S-curve links');
  const chainOpen=await api.layoutLessonOverview(chainGraph,chainGroups,chainGroups.map(g=>g.id),.4,null,undefined,1.6);checkView(chainOpen);
  const order=v=>[...v.nodes.filter(n=>!n.parentId)].sort((a,b)=>a.position.x-b.position.x||a.position.y-b.position.y).map(n=>n.id).join();
  assert.equal(order(chainOpen),order(chainClosed),'Opening lessons never moves them between columns');
  assert.deepEqual(api.wrapRows([{width:440,height:100}],80,1.6),[0]);
  assert.equal(api.wrappedLines('Search and constraint satisfaction',200,13),2);
  assert.equal(api.wrappedLines('Supercalifragilistic',13*.56*5,13),4,'Only over-long words are split');
  const {visibleDrops}=load('src/lib/graph/liquid-drops.ts');
  assert.equal(visibleDrops([{id:'lesson',type:'studioLesson',measured:{width:300,height:176},internals:{positionAbsolute:{x:0,y:0}}}],[0,0,1],500,500).length,0);
  console.log('PASS: real ELK collapsed/expanded layouts, shared/untagged topics, cyclic lesson dependencies, zoom hysteresis, screen font minima, and topic-only WebGL.');

  // Exercise the real controller: initial fit, zoom-in opens every lesson in view, sidebar spotlight.
  const h=harness(),requests=[],viewports=[];let frames=[],viewport={x:0,y:0,zoom:1};
  let props={graph,lessons,courseId:'course',highlightedLessonId:null};
  const context={exports:{},require(name){
    if(name==='react')return h.hooks;if(name==='react/jsx-runtime')return require('react/jsx-runtime');
    if(name==='@xyflow/react')return{ReactFlow:'Flow',Background:'Background',Controls:'Controls',Panel:'Panel'};
    if(name==='@/lib/courses/lesson-overview')return{...api,layoutLessonOverview(...args){const request=api.layoutLessonOverview(...args);requests.push({ids:args[2],request});return request;}};
    if(name==='@/lib/graph/liquid-drops')return{DIMMED_TOPIC_OPACITY:.4};if(name==='./graph-nodes')return{graphNodeTypes:{}};if(name==='./lesson-dependency-edge')return{lessonEdgeTypes:{}};if(name==='./use-overview-transition')return{useOverviewTransition:nodes=>({nodes,animating:false})};if(name==='./liquid-graph-layer')return{LiquidGraphLayer:'Liquid'};throw Error(name);
  }};
  const fakeWindow={matchMedia:()=>({matches:true})};
  vm.runInThisContext('(function(exports,require,requestAnimationFrame,cancelAnimationFrame,window){'+compile('src/components/courses/graph/lesson-overview-graph.tsx')+'})')(context.exports,context.require,fn=>{frames.push(fn);return frames.length;},()=>{},fakeWindow);
  const flow={getInternalNode:()=>undefined,getZoom:()=>viewport.zoom,getViewport:()=>viewport,setViewport(next){viewports.push(next);viewport=next;return Promise.resolve(true);}};
  let tree;const render=()=>tree=h.render(()=>context.exports.LessonOverviewGraph(props));
  async function settle(){for(let i=0;i<8;i++){render();await Promise.all(requests.map(r=>r.request));await new Promise(r=>setTimeout(r,0));render();const batch=frames;frames=[];batch.forEach(fn=>fn());}render();}
  render();tree.props.ref.current={clientWidth:600,clientHeight:400,getBoundingClientRect:()=>({width:600,height:400})};tree.props.onInit(flow);await settle();
  assert.equal(viewports.length,1,'Fit once after the collapsed stack settles');const base=viewports[0].zoom;
  assert(base>0&&base<=1);assert.equal(tree.props.panOnScroll,true);assert.equal(tree.props.preventScrolling,true);
  const roots=()=>tree.props.nodes.filter(n=>!n.parentId);
  const firstCard=roots()[0];
  const zoomTo=(zoom,worldY)=>({x:300-(firstCard.position.x+firstCard.width/2)*zoom,y:200-worldY*zoom,zoom});
  viewport=zoomTo(api.expandZoom(base)*1.1,firstCard.position.y+firstCard.height);tree.props.onMove(null,viewport);await settle();
  const open=tree.props.nodes.filter(n=>n.type==='studioLesson'&&n.data.expanded).map(n=>n.data.lessonId);
  assert.equal(open.length,groups.length,'Every lesson opens together past the threshold');
  assert(tree.props.nodes.some(n=>n.type==='studioTopic'),'Open lessons show their topic graphs');
  props={...props,highlightedLessonId:groups[1].id};render();
  const spot=tree.props.nodes.find(n=>n.id===groups[1].nodeId);assert(spot.className.includes('topic-highlighted'),'Sidebar hover highlights the lesson card');
  assert(tree.props.nodes.find(n=>n.id===groups[0].nodeId).className.includes('topic-dimmed'));
  tree.props.onNodeMouseEnter(null,tree.props.nodes.find(n=>n.type==='studioTopic'));render();assert(!tree.props.nodes.some(n=>n.className.includes('topic-dimmed')),'Graph hover overrides the sidebar spotlight');tree.props.onNodeMouseLeave();props={...props,highlightedLessonId:null};render();
  viewport={...viewport,zoom:base};tree.props.onMove(null,viewport);await settle();
  assert(!tree.props.nodes.some(n=>n.type==='studioLesson'&&n.data.expanded),'Zooming back out collapses every lesson');
  console.log('PASS: fit-all, all-lessons expansion past the threshold, sidebar spotlight, hover override, and collapse on zoom-out.');

  // Verify intermediate reflow positions/dimensions, child fades, interruption, and reduced motion.
  const animation=harness();let now=0,reducedMotion=false,nextFrame=0;const queue=new Map();
  const transitionModule={exports:{}};
  vm.runInThisContext('(function(exports,require,requestAnimationFrame,cancelAnimationFrame,window,performance){'+compile('src/components/courses/graph/use-overview-transition.ts')+'})')(transitionModule.exports,name=>name==='react'?animation.hooks:require(name),fn=>{queue.set(++nextFrame,fn);return nextFrame;},id=>queue.delete(id),{matchMedia:()=>({matches:reducedMotion})},{now:()=>now});
  const useTransition=transitionModule.exports.useOverviewTransition;
  const oldNodes=[{id:'lesson:a',type:'studioLesson',position:{x:0,y:0},width:300,height:176,data:{}}];
  const newNodes=[{...oldNodes[0],position:{x:200,y:100},width:600,height:600},{id:'topic',type:'studioTopic',parentId:'lesson:a',position:{x:200,y:300},data:{label:'Topic'}}];
  let transition=animation.render(()=>useTransition(oldNodes));assert.equal(transition.animating,false);
  animation.render(()=>useTransition(newNodes));now=140;let batch=[...queue.values()];queue.clear();batch.forEach(fn=>fn(now));transition=animation.render(()=>useTransition(newNodes));
  assert(transition.animating);assert(transition.nodes[0].position.x>0&&transition.nodes[0].position.x<200);assert(transition.nodes[0].width>300&&transition.nodes[0].width<600);assert(transition.nodes[1].data.reveal>0&&transition.nodes[1].data.reveal<1);assert.equal(transition.nodes[1].position.y,newNodes[1].position.y,'New topics fade in place rather than flying from a corner');
  now=300;batch=[...queue.values()];queue.clear();batch.forEach(fn=>fn(now));transition=animation.render(()=>useTransition(newNodes));assert.equal(transition.animating,false);assert.equal(transition.nodes,newNodes);
  reducedMotion=true;animation.render(()=>useTransition(oldNodes));transition=animation.render(()=>useTransition(oldNodes));assert.equal(transition.nodes,oldNodes);assert.equal(transition.animating,false);
  console.log('PASS: numerical timeline ordering, transitive cluster reduction, weighted unique topic links, boundary routing, animated reflow/fades, and reduced motion.');

})().catch(error=>{console.error(error);process.exitCode=1;});
