const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
const compile=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
function harness(){
  let cells=[],cursor=0,effects=[];
  const equal=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
  const hooks={
    useState(initial){const i=cursor++;if(!(i in cells))cells[i]=typeof initial==='function'?initial():initial;return[cells[i],v=>{cells[i]=typeof v==='function'?v(cells[i]):v;}];},
    useRef(initial){return hooks.useState(()=>({current:initial}))[0];},
    useCallback(fn,deps){return hooks.useMemo(()=>fn,deps);},
    useMemo(fn,deps){const i=cursor++;if(!cells[i]||!equal(cells[i].deps,deps))cells[i]={deps,value:fn()};return cells[i].value;},
    useEffect(fn,deps){const i=cursor++;if(!cells[i]||!equal(cells[i].deps,deps)){cells[i]?.cleanup?.();cells[i]={deps};effects.push(()=>{cells[i].cleanup=fn();});}},
  };
  return {hooks,render(fn){cursor=0;effects=[];const value=fn();effects.forEach(fn=>fn());return value;}};
}
const graph={nodes:['prerequisite','own','next','unrelated'].map((id,i)=>({id,type:'studioTopic',origin:[0.5,0],position:{x:i*5000,y:i*3000},data:{label:id}})),edges:[{id:'po',source:'prerequisite',target:'own'},{id:'on',source:'own',target:'next'},{id:'nu',source:'next',target:'unrelated'}]};
(async()=>{
  // Exercise the real asynchronous hook with controlled, out-of-order completions.
  const h=harness(),requests=[];
  const context={exports:{},console,require(name){if(name==='react')return h.hooks;if(name==='@/lib/courses/focused-graph-layout')return{layoutFocusedGraph(g,ids){return new Promise((resolve,reject)=>requests.push({g,ids,resolve,reject}));}};throw Error(name);}};
  vm.runInNewContext(compile('src/components/courses/graph/use-focused-graph-layout.ts'),context);
  const hook=context.exports.useFocusedGraphLayout;
  const first=new Set(['prerequisite','own']),second=new Set(['next']);
  let state=h.render(()=>hook(graph,null));assert.equal(state.homeNodes,graph.nodes);assert(state.ready);
  state=h.render(()=>hook(graph,first));assert(!state.ready);
  state=h.render(()=>hook(graph,second));assert(!state.ready);
  requests[0].resolve({nodes:[{...graph.nodes[1],position:{x:999,y:999}}]});await Promise.resolve();
  state=h.render(()=>hook(graph,second));assert(!state.ready,'Stale lesson must not finish the new layout');
  requests[1].resolve({nodes:[{...graph.nodes[2],origin:[0,0],position:{x:16,y:16}}]});await Promise.resolve();
  state=h.render(()=>hook(graph,second));assert(state.ready);assert.equal(state.homeNodes.find(n=>n.id==='next').position.x,16);
  state=h.render(()=>hook(graph,null));assert.equal(state.homeNodes,graph.nodes,'All topics restores the original coordinate objects');
  const third=new Set(['own']);state=h.render(()=>hook(graph,third));requests[2].resolve({nodes:[{...graph.nodes[1],position:{x:12,y:12}}]});
  h.render(()=>hook(graph,null));await Promise.resolve();state=h.render(()=>hook(graph,null));assert.equal(state.homeNodes,graph.nodes);

  // Render actual CourseGraph, checking camera timing and label/prerequisite roles.
  const r=harness(),fits=[],boundsFits=[];let ready=true,frames=[],props,layoutBounds;
  const ctx={exports:{},window:{matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}})},requestAnimationFrame(fn){frames.push(fn);return frames.length;},cancelAnimationFrame(){},require(name){
    if(name==='react')return r.hooks;
    if(name==='react/jsx-runtime')return require('react/jsx-runtime');
    if(name==='@xyflow/react')return{ReactFlow:'Flow',Background:'Background',Controls:'Controls',Panel:'Panel',Handle:'Handle',Position:{Top:'top',Bottom:'bottom'},useNodesState(initial){const[nodes,set]=r.hooks.useState(initial);return[nodes,set,()=>{}];}};
    if(name.endsWith('use-returning-graph-nodes'))return{useReturningGraphNodes:()=>({})};
    if(name.endsWith('use-focused-graph-layout'))return{useFocusedGraphLayout:()=>({homeNodes:graph.nodes,ready,bounds:layoutBounds})};
    if(name.endsWith('liquid-graph-layer'))return{LiquidGraphLayer:'Liquid'};
    if(name==='./graph-nodes')return{graphNodeTypes:{}};
    if(name==='./lesson-overview-graph')return{LessonOverviewGraph:'Overview'};
    if(name.endsWith('/icon'))return{Icon:'Icon'};
    if(name==='@/lib/courses/client')return{};
    if(name==='@/lib/courses/lesson-overview')return{GRAPH_FIT_PADDING:.04,GRAPH_ZOOM_MS:520,GRAPH_ENTRANCE_SCALE:.8,scaledAboutCenter:(v,f,w,h)=>({x:w/2-(w/2-v.x)*f,y:h/2-(h/2-v.y)*f,zoom:v.zoom*f}),upcomingTopicIds:()=>new Set()};
    if(name==='@/lib/graph/liquid-drops')return{masteryBlue:()=>'',DROP_CENTER:{x:80,y:42},DROP_RADIUS:40,DIMMED_TOPIC_OPACITY:.4};
    throw Error(name);
  }};
  vm.runInNewContext(compile('src/components/courses/graph/instructor-graph.tsx'),ctx);
  const flush=()=>{while(frames.length){const batch=frames;frames=[];batch.forEach(fn=>fn());}};
  const render=()=>r.render(()=>ctx.exports.TopicGraph(props));
  props={graph,courseId:'course',highlightedIds:[],focusRequest:null,visibleTopicIds:null,lessonTopicIds:null,onAllTopics(){props={...props,visibleTopicIds:null,lessonTopicIds:null,focusRequest:null,highlightedIds:[]};}};
  let tree=render();tree.props.onInit({getZoom:()=>1,fitView(options){fits.push(options);return Promise.resolve(true);},fitBounds(bounds){boundsFits.push(bounds);return Promise.resolve(true);}});tree=render();flush();
  const before=fits.length;ready=false;props={...props,visibleTopicIds:['prerequisite','own','next'],lessonTopicIds:['own','next']};tree=render();flush();assert.equal(fits.length,before,'Do not fit globally-spaced nodes while ELK is pending');assert(tree.props['aria-busy']);
  ready=true;tree=render();assert.equal(fits.length,before);flush();assert.equal(fits.at(-1).nodes.map(n=>n.id).join(),'prerequisite,own,next');
  const own=tree.props.nodes.find(n=>n.id==='own'),prerequisite=tree.props.nodes.find(n=>n.id==='prerequisite');
  assert(own.className.includes('topic-lesson-owned'));assert(!own.className.includes('topic-dimmed'));assert(prerequisite.className.includes('topic-prerequisite'));assert.equal(prerequisite.data.emphasis,'dim');
  const count=fits.length;props={...props,highlightedIds:['own']};tree=render();flush();assert.equal(fits.length,count,'Hover must not move the camera');
  assert(!tree.props.nodes.find(n=>n.id==='own').className.includes('topic-highlighted'),'Filtered view ignores whole-lesson sidebar hover');
  tree.props.onNodeMouseEnter(null,tree.props.nodes.find(n=>n.id==='own'));tree=render();
  assert(tree.props.nodes.find(n=>n.id==='own').className.includes('topic-highlighted'));
  assert(!tree.props.nodes.find(n=>n.id==='next').className.includes('topic-dimmed'),'Hover must not dim the other included topics');
  assert.equal(tree.props.nodes.find(n=>n.id==='prerequisite').data.emphasis,'dim');
  tree.props.onNodeMouseLeave();tree=render();
  assert.equal(tree.props.fitView,undefined,'No initial auto-fit of stale global positions');
  assert(fits.every(fit=>fit.duration===0),'Toggle fits finish before revealing the viewport');

  const toolbar=tree.props.children.find(child=>child?.props?.className==='graph-toolbar');toolbar.props.children.find(child=>child?.type==='button').props.onClick();assert.equal(fits.length,count,'Reset must wait until saved coordinates are restored');tree=render();flush();assert(tree.props.nodes.every(n=>!n.hidden));assert(tree.props.nodes.every(n=>!n.className));assert(!fits.at(-1).nodes);
  props={...props,visibleTopicIds:['prerequisite','own'],lessonTopicIds:['own']};layoutBounds={x:0,y:0,width:600,height:400};tree=render();flush();assert.equal(boundsFits.at(-1),layoutBounds,'Fit the reserved label bounds, not just bubble boxes');
  console.log('PASS: prerequisite roles, layout-before-fit, hover camera stability, reset, and stale async layout cancellation.');

  // Springs must return to the focused homes, then return to saved homes on reset.
  const motionHarness=harness();let moving=[];
  const motionContext={exports:{},window:{matchMedia:()=>({matches:true,addEventListener(){},removeEventListener(){}})},document:{hidden:false,addEventListener(){},removeEventListener(){}},performance:{now:()=>0},requestAnimationFrame:()=>1,cancelAnimationFrame(){},IntersectionObserver:class{observe(){}disconnect(){}},require(name){
    if(name==='react')return motionHarness.hooks;
    if(name==='@/lib/graph/liquid-drops')return{MAX_NODES:15,GRAPH_FRAME_MS:16,advanceSpring:()=>{}};
    throw Error(name);
  }};
  vm.runInNewContext(compile('src/components/courses/graph/use-returning-graph-nodes.ts'),motionContext);
  const setMoving=value=>{moving=typeof value==='function'?value(moving):value;},surface={current:null};
  const motion=homes=>motionHarness.render(()=>motionContext.exports.useReturningGraphNodes(homes,setMoving,surface));
  motion(graph.nodes);
  const focusedHomes=graph.nodes.map(node=>({...node,position:{x:20,y:30}}));
  let drag=motion(focusedHomes);drag.onNodeDragStart(null,moving[0]);drag.onNodeDragStop(null,{...moving[0],position:{x:1000,y:1000}});
  assert.equal(moving[0].position.x,20);
  drag=motion(graph.nodes);drag.onNodeDragStart(null,moving[1]);drag.onNodeDragStop(null,{...moving[1],position:{x:1000,y:1000}});
  assert.equal(moving[1].position.x,graph.nodes[1].position.x);
  console.log('PASS: drag/spring homes switch to focused coordinates and restore the saved course coordinates.');

  // Actual ELK layout: each seeded lesson packs independently with no mutations.
  const layoutContext={exports:{},require};vm.runInThisContext('(function(exports,require){'+compile('src/lib/courses/focused-graph-layout.ts')+'})')(layoutContext.exports,name=>{if(name==='./lesson-overview')return{GRAPH_FIT_PADDING:.04};return require(name);});
  const {layoutFocusedGraph}=layoutContext.exports;
  const seed=require('../supabase/seeds/cmsi-3300-intro-ai.json');
  const full={nodes:seed.graph.reactFlowNodes,edges:seed.graph.reactFlowEdges},snapshot=JSON.stringify(full);
  for(const lesson of seed.lessons){
    const ids=new Set(lesson.topic_node_ids);for(const edge of full.edges)if(lesson.topic_node_ids.includes(edge.target))ids.add(edge.source);
    const packed=await layoutFocusedGraph(full,ids);
    assert.equal(packed.nodes.length,ids.size);assert(packed.edges.every(e=>ids.has(e.source)&&ids.has(e.target)));
    const byId=new Map(packed.nodes.map(n=>[n.id,n]));
    for(const edge of packed.edges)assert(byId.get(edge.source).position.y<byId.get(edge.target).position.y,'Prerequisites flow down');
    for(const a of packed.nodes)for(const b of packed.nodes){if(a.id===b.id)continue;assert(Math.abs(a.position.x-b.position.x)>=160||Math.abs(a.position.y-b.position.y)>=166,'Packed nodes overlap');}
    assert(packed.nodes.every(n=>n.origin.join()==='0,0'));
  }
  assert.equal(JSON.stringify(full),snapshot);
  const empty=await layoutFocusedGraph(full,new Set());assert.equal(empty.nodes.length,0);
  const packed=await layoutFocusedGraph(graph,new Set(['prerequisite','own','next']));assert(Math.max(...packed.nodes.map(n=>n.position.y))<1000,'Remove global empty space');
  const {getViewportForBounds}=require('@xyflow/react');
  for(const viewport of [{width:360,height:480},{width:800,height:600}]){
    const packed=await layoutFocusedGraph(full,new Set(seed.lessons[1].topic_node_ids),viewport);
    const zoom=getViewportForBounds(packed.bounds,viewport.width,viewport.height,.05,1.25,.2).zoom;
    const labelWidth=packed.nodes[0].data.labelWidth;
    for(const a of packed.nodes)for(const b of packed.nodes){
      if(a.id===b.id)continue;
      const dx=Math.abs(a.position.x-b.position.x)*zoom,dy=Math.abs(a.position.y-b.position.y)*zoom;
      assert(dx>=labelWidth*.95 || dy>=100*zoom,'Reserve space for labels at their fitted screen size');
    }
  }
  console.log('PASS: real ELK on all seven lesson subsets; forward edges, no overlaps, compact positions, stable IDs, immutable saved graph, and label bounds on narrow/wide screens.');
})().catch(error=>{console.error(error);process.exitCode=1;});
