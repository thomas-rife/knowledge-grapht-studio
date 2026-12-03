// Isolated API and source-resolution fixtures. Does not log into or change a database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const course = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const lecture = '33333333-3333-4333-8333-333333333333';
const secondLecture = '44444444-4444-4444-8444-444444444444';
let tables = {}, rpcCalls = [], rpcResult = {data:{courseId:course,alreadyJoined:false},error:null};
const field = (row,name) => name.split('.').reduce((value,key)=>(Array.isArray(value)?value[0]:value)?.[key],row);
class Query {
  constructor(table) { this.table=table; this.filters=[]; }
  select() { return this; } order() { return this; }
  eq(name,value) { this.filters.push(row=>field(row,name)===value); return this; }
  in(name,values) { this.filters.push(row=>values.includes(field(row,name))); return this; }
  async maybeSingle() { const {data,error}=await this; return {data:data[0]??null,error}; }
  then(resolve,reject) { return Promise.resolve({data:(tables[this.table]??[]).filter(row=>this.filters.every(filter=>filter(row))),error:null}).then(resolve,reject); }
}
const db = {
  from:table=>new Query(table),
  rpc:async(name,args)=>{rpcCalls.push({name,args});return rpcResult;},
  auth:{getUser:async token=>token==='valid'?{data:{user:{id:owner}},error:null}:{data:{user:null},error:{message:'invalid'}}},
};
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const context = {exports:{},URL,Headers,Response,AbortSignal,Buffer,Error,
    process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'public-fixture-key'}},
    require(name) {
      if(name==='server-only'||name==='next/server') return {};
      if(name==='@supabase/supabase-js') return {createClient:()=>db};
      if(name==='@/lib/courses/client') return {courseRequest:async()=>{throw new Error('SSR should not make requests');}};
      if(name==='@/components/ui/icon') return load('src/components/ui/icon.tsx');
      if(name==='./graph') return load('src/lib/courses/graph.ts');
      if(name.startsWith('@/')) { const target=`src/${name.slice(2)}`; return load(fs.existsSync(`${target}.tsx`)?`${target}.tsx`:`${target}.ts`); }
      return require(name);
    },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,context,{filename:file});
  cache.set(file,context.exports); return context.exports;
}
const shared=load('src/lib/courses/shared.ts'), {POST}=load('src/app/api/courses/join/route.ts');
const source=load('src/lib/courses/server.ts');
function request(body,token='valid',origin='http://localhost:3001') { return {headers:new Headers({host:'localhost:3001',origin,...(token?{authorization:`Bearer ${token}`}:{})}),json:async()=>body}; }
function fixtures() {
  tables={
    studio_course_links:[{course_id:course,owner_id:owner,class_id:7,classes:{name:'Algorithms',section_number:'01'}},{course_id:second,owner_id:owner,class_id:8,classes:[{name:'Second class',section_number:'02'}]}],
    enrollments:[{student_id:owner,class_id:7},{student_id:owner,class_id:8}],
    studio_lesson_links:[{owner_id:owner,course_id:course,class_id:7,lecture_id:lecture,lesson_id:21,lessons:{topics:['Trees'],is_published:true}},{owner_id:owner,course_id:course,class_id:7,lecture_id:'draft',lesson_id:22,lessons:{topics:['Draft'],is_published:false}},{owner_id:owner,course_id:second,class_id:8,lecture_id:secondLecture,lesson_id:21,lessons:[{topics:['Trees'],is_published:true}]}],
    class_lesson_bank:[{class_id:7,lesson_id:21,topic_node_ids:["topic-1"]},{class_id:8,lesson_id:21,topic_node_ids:["topic-2"]}],
    lesson_materials:[{id:'55555555-5555-4555-8555-555555555555',owner_id:other,lesson_id:21,title:'Tree slides',kind:'slides',source_type:'file',storage_path:`${other}/21/slides/slides.pdf`,original_filename:'slides.pdf',size_bytes:1024,ready:true,created_at:'today',updated_at:'today',url:null},{id:'draft-file',lesson_id:22,ready:true,source_type:'file'},{id:'uploading',lesson_id:21,ready:false},{id:'unsafe',lesson_id:21,ready:true,source_type:'link',url:'javascript:alert(1)'}],
    materials:[],
  };
}
(async()=>{
  for(const [input,expected] of [['ab c123','ABC123'],['ab-c123','ABC123'],['001234','001234'],['A1B2C3','A1B2C3'],['short',null],['AB!123',null],[123456,null],[null,null],['x'.repeat(100),null]]) assert.equal(shared.enrollmentCode(input),expected);
  assert.equal((await POST(request({code:'abc123',ownerId:other,classId:999,storagePath:'untrusted'}))).status,201);
  assert.equal(rpcCalls[0].name,'studio_join_course');
  assert.equal(JSON.stringify(rpcCalls[0].args),JSON.stringify({p_code:'ABC123',p_term_id:null}));
  rpcResult={data:{courseId:course,alreadyJoined:true},error:null};
  assert.equal((await POST(request({code:'ABC123'}))).status,200);
  for(const [data,status] of [[{error:'Invalid or expired',status:404},404],[{error:'Too many attempts',status:429},429],[{error:'Choose your own term',status:400},400]]) {rpcResult={data,error:null};assert.equal((await POST(request({code:'ABC123'}))).status,status);}
  const before=rpcCalls.length;
  assert.equal((await POST(request({code:'bad'}))).status,400);
  assert.equal((await POST(request({code:'ABC123',termId:'not-a-uuid'}))).status,400);
  assert.equal((await POST(request({code:'ABC123'},null))).status,401);
  assert.equal((await POST(request({code:'ABC123'},'expired'))).status,401);
  assert.equal((await POST(request({code:'ABC123'},'valid','https://attacker.example'))).status,403);
  assert.equal(rpcCalls.length,before);
  rpcResult={data:null,error:{code:'PGRST202'}};
  const missing=await POST(request({code:'ABC123'}));assert((await missing.json()).error.includes('not installed'));
  fixtures();
  const library=await source.instructorLibrary(db,owner);
  assert.equal(library.instructorCourses.length,2);assert.equal(library.instructorLessons.length,2);assert.equal(library.materials.length,2);
  assert.equal(library.instructorLessons[0].topic_node_ids.join(),"topic-1");
  assert.equal(library.instructorLessons[1].topic_node_ids.join(),"topic-2");
  assert.notEqual(library.materials[0].id,library.materials[1].id); // Same lesson reused across courses.
  assert.equal(shared.materialBucket(library.materials[0]),'lesson-materials');assert.equal(shared.materialBucket({}), 'course-materials');
  assert.equal((await source.instructorLibrary(db,other)).materials.length,0);
  const material=library.materials[0];
  assert.equal((await source.resolveCourseMaterials(db,owner,course,[material.id],lecture)).length,1);
  assert.equal((await source.resolveCourseMaterials(db,owner,second,[material.id])).length,0);
  assert.equal((await source.resolveCourseMaterials(db,owner,course,[material.id],secondLecture)).length,0);
  assert.equal((await source.resolveCourseMaterials(db,other,course,[material.id])).length,0);
  tables.enrollments=[];
  assert.equal((await source.instructorLibrary(db,owner)).materials.length,0);
  fixtures();tables.studio_lesson_links.forEach(row=>{(Array.isArray(row.lessons)?row.lessons[0]:row.lessons).is_published=false;});
  assert.equal((await source.instructorLibrary(db,owner)).materials.length,0);
  const {isChatSource}=load('src/lib/chat/shared.ts'), {isTranscriptSource,isSlideSource}=load('src/lib/notes/eligibility.ts');
  assert(isChatSource(material));assert(isSlideSource(material));
  const external={...material,kind:'transcript',original_filename:'text.txt',source:{...material.source,source_type:'link',url:'http://127.0.0.1/private'}};
  assert(!isChatSource(external));assert(!isTranscriptSource(external));assert(!isSlideSource({...external,kind:'slides',original_filename:'slides.pdf'})); // Never server-fetch an external link.
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
  const {JoinCourseDialog}=load('src/components/courses/join-course-dialog.tsx');
  const html=renderToStaticMarkup(React.createElement(JoinCourseDialog,{terms:[],onJoined:async()=>{},onClose:()=>{}}));
  assert(html.includes('Instructor course code'));assert(html.includes('Joined courses'));assert(html.includes('personal notes and uploads stay private'));
  const {instructorGraphData,lessonTopics,lessonGraphSubset}=load('src/lib/courses/graph.ts');
  const rawGraph=[{reactFlowNodes:[{id:'topic-1',position:{x:100,y:120},origin:[0.5,0],data:{label:'Algebra',setReactFlowData:'discard'},draggable:true,style:{display:'none'}},{id:'topic-2',position:{x:400,y:350},data:{label:'PCA'}},{id:'topic-1',position:{x:0,y:0},data:{label:'duplicate'}},{id:'bad',position:{x:NaN,y:0}}],reactFlowEdges:[{id:'edge-1',source:'topic-1',target:'topic-2',markerEnd:{type:'arrowclosed'},reconnectable:true},{id:'dangling',source:'missing',target:'topic-2'}]}];
  const graph=instructorGraphData(rawGraph);
  const dependencyGraph={nodes:['foundation','prerequisite','topic','next','isolated'].map(id=>({id,position:{x:0,y:0},data:{label:id}})),edges:[{id:'fp',source:'foundation',target:'prerequisite'},{id:'pt',source:'prerequisite',target:'topic'},{id:'tn',source:'topic',target:'next'}]};
  const subset=lessonGraphSubset(dependencyGraph,['topic','topic','missing']);
  assert.equal(subset.nodes.map(n=>n.id).join(),'prerequisite,topic');
  assert.equal(subset.edges.map(e=>e.id).join(),'pt');
  assert.equal(lessonGraphSubset(dependencyGraph,['isolated']).nodes.map(n=>n.id).join(),'isolated');
  assert.equal(lessonGraphSubset(dependencyGraph,['isolated']).edges.length,0);
  assert.equal(lessonGraphSubset(dependencyGraph,['missing']).nodes.length,0);
  assert.equal(lessonGraphSubset(dependencyGraph,['topic','next']).nodes.map(n=>n.id).join(),'prerequisite,topic,next');
  assert.equal(dependencyGraph.nodes.length,5); // Filtering never mutates the course graph.

  const linkedLesson={...library.instructorLessons[0],topics:['Old name']};
  assert.equal(lessonTopics(linkedLesson,graph)[0].label,'Algebra');
  assert.equal(lessonTopics(linkedLesson,graph)[0].nodeId,'topic-1');
  const renamed={...graph,nodes:graph.nodes.map(n=>n.id==='topic-1'?{...n,data:{...n.data,label:'Renamed algebra'}}:n)};
  assert.equal(lessonTopics(linkedLesson,renamed)[0].label,'Renamed algebra');
  assert.equal(lessonTopics({...linkedLesson,topic_node_ids:['deleted'],topics:['PCA']},graph)[0].nodeId,null);
  assert.equal(lessonTopics({...linkedLesson,topic_node_ids:[],topics:['PCA']},graph)[0].nodeId,'topic-2');
  const ambiguous={...graph,nodes:[...graph.nodes,{...graph.nodes[1],id:'duplicate-pca'}]};
  assert.equal(lessonTopics({...linkedLesson,topic_node_ids:[],topics:['PCA']},ambiguous)[0].nodeId,null);
  const {masteryBlue,visibleDrops,DIMMED_TOPIC_OPACITY}=load('src/lib/graph/liquid-drops.ts');
  for(const [value,color] of [[0,'rgb(238, 246, 252)'],[0.25,'rgb(181, 226, 227)'],[0.5,'rgb(111, 195, 204)'],[0.75,'rgb(46, 147, 168)'],[1,'rgb(21, 94, 122)']]) assert.equal(masteryBlue(value),color);
  assert.equal(masteryBlue(null),masteryBlue(0));
  const drop={measured:{width:160,height:126},internals:{positionAbsolute:{x:10,y:10}},data:{emphasis:'dim'}};
  assert.equal(visibleDrops([drop],[0,0,1],800,600)[0].emphasis,DIMMED_TOPIC_OPACITY);
  assert.equal(visibleDrops([{...drop,hidden:true}],[0,0,1],800,600).length,0);
  assert.equal(graph.nodes.length,2);assert.equal(graph.edges.length,1);
  assert.equal(graph.nodes[0].id,'topic-1');assert.equal(graph.nodes[0].position.x,100);assert.equal(graph.nodes[0].origin[0],0.5);
  assert.equal(graph.nodes[0].draggable,false);assert.equal(graph.nodes[0].connectable,false);assert.equal(graph.nodes[0].deletable,false);
  assert.equal(graph.nodes[0].style,undefined);assert.equal(graph.nodes[0].data.setReactFlowData,undefined);
  assert.equal(graph.edges[0].source,'topic-1');assert.equal(graph.edges[0].target,'topic-2');assert.equal(graph.edges[0].reconnectable,false);
  assert.equal(instructorGraphData(null).nodes.length,0);
  fixtures();tables.class_knowledge_graph=[{class_id:7,react_flow_data:rawGraph}];
  const {readInstructorGraph}=load('src/lib/courses/graph-server.ts');
  assert.equal((await readInstructorGraph(db,owner,course)).nodes.length,2);
  await assert.rejects(()=>readInstructorGraph(db,other,course),error=>error.status===404);
  tables.enrollments=[];
  await assert.rejects(()=>readInstructorGraph(db,owner,course),error=>error.status===403);
  fixtures();tables.class_knowledge_graph=[{class_id:7,react_flow_data:rawGraph}];
  const graphRoute=load('src/app/api/courses/[courseId]/graph/route.ts');
  assert.equal((await graphRoute.GET(request({}),{params:Promise.resolve({courseId:course})})).status,200);
  assert.equal((await graphRoute.GET(request({},null),{params:Promise.resolve({courseId:course})})).status,401);
  assert.equal((await graphRoute.GET(request({}),{params:Promise.resolve({courseId:'not-a-course'})})).status,400);
  assert.equal((await graphRoute.GET(request({}),{params:Promise.resolve({courseId:'99999999-9999-4999-8999-999999999999'})})).status,404);
  console.log('PASS: one-hop incoming prerequisites only; descendants and recursive ancestors excluded; duplicate/missing/isolated topic handling; full graph preserved.');
  console.log('PASS: per-class lesson IDs, current graph labels after renames, deleted/ambiguous topic handling, mastery color stops, hidden and dimmed liquid drops.');
  console.log('PASS: graph GET authentication/enrollment/ownership; stable node IDs and saved positions; read-only node/edge flags; editor data stripped; invalid/dangling graph records excluded.');
  console.log('PASS: enrollment API auth/origin/validation; identity cannot be supplied by callers; RPC result statuses; published/ready/enrolled content filtering; cross-account/course/lesson source isolation; stable per-course source IDs; correct storage bucket; external links excluded from server AI fetches; join dialog. SQL/RLS execution still requires the migration validation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
