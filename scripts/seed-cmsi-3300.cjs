// CMSI 3300 instructor content. Local validation is the default; --inspect is read-only.
// --apply replaces the class graph and adds/upserts only this seed's seven lessons/questions.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const seed = JSON.parse(fs.readFileSync(path.join(root, 'supabase/seeds/cmsi-3300-intro-ai.json'), 'utf8'));
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const normalize = value => String(value).trim().toLowerCase().replace(/[’']/g, "'");

function validate(data) {
  const { reactFlowNodes: nodes, reactFlowEdges: edges } = data.graph;
  const ids = new Set(nodes.map(n => n.id));
  assert.equal(ids.size, nodes.length, 'Duplicate topic IDs');
  assert.equal(data.lessons.length, 7);
  assert(nodes.length >= 40 && nodes.length <= 60);
  const parents = new Map(nodes.map(n => [n.id, []]));
  const edgeIds = new Set();
  for (const n of nodes) {
    assert(/^\d+$/.test(n.id), 'Instructor editor requires numeric IDs');
    assert(n.data.label.length > 0 && n.data.label.length <= 100);
    assert(Number.isFinite(n.position.x) && Number.isFinite(n.position.y));
  }
  for (const e of edges) {
    assert(ids.has(e.source) && ids.has(e.target), 'Dangling graph edge');
    assert(e.source !== e.target && !edgeIds.has(e.id), 'Invalid or duplicate edge');
    edgeIds.add(e.id); parents.get(e.target).push(e.source);
  }
  const done = new Set(), visiting = new Set();
  function visit(id) { assert(!visiting.has(id), 'Prerequisite cycle'); if (done.has(id)) return; visiting.add(id); parents.get(id).forEach(visit); visiting.delete(id); done.add(id); }
  ids.forEach(visit);
  const covered = new Set(data.preserved_topic_ids ?? []);
  assert([...covered].every(id => ids.has(id)), 'Preserved topic is missing from graph');
  for (const l of data.lessons) {
    assert.equal(l.topic_node_ids.length, l.topics.length);
    assert(l.questions.length >= 2 && l.questions.length <= 3);
    for (let i = 0; i < l.topic_node_ids.length; i++) {
      const id = l.topic_node_ids[i]; assert(ids.has(id)); covered.add(id);
      assert.equal(nodes.find(n => n.id === id).data.label, l.topics[i]);
    }
    for (const q of l.questions) {
      assert.equal(q.question_type, 'multiple-choice');
      assert.equal(new Set(q.answer_options).size, 4);
      assert(q.answer_options.includes(q.answer) && q.answer.length <= 255);
      assert(q.topic_node_ids.length && q.topic_node_ids.every(id => l.topic_node_ids.includes(id)));
      assert.deepEqual(q.topics, q.topic_node_ids.map(id => nodes.find(n => n.id === id).data.label));
    }
  }
  assert.equal(covered.size, ids.size, 'Every topic should belong to a lesson');
  return { topics: nodes.length, prerequisiteEdges: edges.length, lessons: data.lessons.length, questions: data.lessons.reduce((n,l) => n + l.questions.length, 0) };
}
function token() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN.trim();
  if (process.platform === 'darwin') for (const account of ['supabase', 'access-token']) {
    try {
      let value = execFileSync('/usr/bin/security', ['find-generic-password', '-s', 'Supabase CLI', '-a', account, '-w'], { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
      if (value.startsWith('go-keyring-base64:')) value = Buffer.from(value.slice(18), 'base64').toString();
      if (value.startsWith('go-keyring-encoded:')) value = Buffer.from(value.slice(19), 'hex').toString();
      if (value) return value;
    } catch {}
  }
  const file = path.join(os.homedir(), '.supabase/access-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  throw Error('This process cannot read the saved Supabase CLI credential. If supabase projects list works in your normal terminal, run this script there; signing in again is not required. Do not paste tokens into chat.');
}
// Copy this curriculum's authored coordinates into the saved graph by topic label.
// This is import-time data preparation; the React Flow renderer stays unchanged.
function authoredGraphLayout(graph, template) {
  const result=structuredClone(graph);
  const positions=new Map(template.reactFlowNodes.map(node=>[normalize(node.data.label),node.position]));
  const legacy=[];
  for(const node of result.reactFlowNodes){
    const position=positions.get(normalize(node.data?.label ?? ''));
    if(position){node.position={...position};node.origin=[0,0];delete node.style;delete node.measured;delete node.width;delete node.height;}
    else legacy.push(node);
  }
  // Keep referenced pre-existing topics as their own prerequisite chain, left of AI.
  const remaining=new Set(legacy.map(node=>String(node.id))),rank=new Map();
  while(remaining.size){
    let progressed=false;
    for(const id of remaining){
      const parents=result.reactFlowEdges.filter(edge=>String(edge.target)===id).map(edge=>String(edge.source));
      if(parents.some(parent=>remaining.has(parent)))continue;
      rank.set(id,Math.max(0,...parents.map(parent=>(rank.get(parent) ?? -1)+1)));
      remaining.delete(id);progressed=true;
    }
    assert(progressed,'Cannot place a cyclic existing graph');
  }
  const lanes=new Map();
  for(const node of legacy){
    const row=rank.get(String(node.id)),lane=lanes.get(row) ?? 0;lanes.set(row,lane+1);
    node.position={x:-500-lane*260,y:100+row*220};node.origin=[0,0];
  }
  delete result.reactFlowSections;
  return result;
}
function remap(data, snapshot) {
  const result = structuredClone(data);
  const oldFlow = snapshot.graph?.react_flow_data?.[0];
  const oldNodes = oldFlow?.reactFlowNodes ?? [];
  const oldEdges = oldFlow?.reactFlowEdges ?? [];
  const oldById = new Map(oldNodes.map(node => [String(node.id), node]));
  const oldByLabel = new Map();
  for (const node of oldNodes) {
    const key = normalize(node.data?.label ?? '');
    oldByLabel.set(key, [...(oldByLabel.get(key) ?? []), String(node.id)]);
  }
  const reservedIds = new Set([...oldById.keys(), ...result.graph.reactFlowNodes.map(node => node.id)]);
  let nextId = Math.max(...[...reservedIds].filter(id => /^\d+$/.test(id)).map(Number)) + 1;
  const remapping = new Map(result.graph.reactFlowNodes.map(node => {
    const matching = oldByLabel.get(normalize(node.data.label));
    if (matching?.length === 1 && /^\d+$/.test(matching[0])) return [node.id, matching[0]];
    // An old ID may refer to a different concept: allocate a fresh seed ID instead.
    if (oldById.has(node.id)) return [node.id, String(nextId++)];
    return [node.id, node.id];
  }));
  assert.equal(new Set(remapping.values()).size, remapping.size, 'Existing topic IDs collide with seed IDs');
  for (const node of result.graph.reactFlowNodes) node.id = remapping.get(node.id);
  for (const edge of result.graph.reactFlowEdges) {
    edge.source = remapping.get(edge.source); edge.target = remapping.get(edge.target); edge.id = `${edge.source}-${edge.target}`;
  }
  for (const lesson of result.lessons) {
    lesson.topic_node_ids = lesson.topic_node_ids.map(id => remapping.get(id));
    for (const question of lesson.questions) question.topic_node_ids = question.topic_node_ids.map(id => remapping.get(id));
  }
  const known = new Set(result.graph.reactFlowNodes.map(node => node.id));
  const required = new Set();
  for (const row of [...snapshot.lessons, ...snapshot.questions]) {
    for (const id of row.topic_node_ids ?? []) required.add(String(id));
    if (!(row.topic_node_ids ?? []).length) for (const label of row.topics ?? []) {
      if (result.graph.reactFlowNodes.some(node => normalize(node.data.label) === normalize(label))) continue;
      const matches = oldByLabel.get(normalize(label)) ?? [];
      if (matches.length !== 1) throw Error(`Existing legacy topic ${label} cannot be resolved uniquely in the old graph. No data changed.`);
      required.add(matches[0]);
    }
  }
  // Preserve prerequisites of referenced old topics as well as the topic itself.
  const pending = [...required];
  while (pending.length) {
    const id = pending.pop();
    for (const edge of oldEdges) {
      if (String(edge.target) !== id || required.has(String(edge.source))) continue;
      required.add(String(edge.source)); pending.push(String(edge.source));
    }
  }
  const preserved = [];
  const laneX = Math.min(...result.graph.reactFlowNodes.map(node => node.position.x)) - 280;
  for (const id of required) {
    if (known.has(id)) continue;
    const node = oldById.get(id);
    if (!node) throw Error(`Existing topic ID ${id} is absent from the old graph. Its meaning cannot be recovered automatically; no data changed.`);
    if (!/^\d+$/.test(id)) throw Error(`Existing topic ID ${id} is incompatible with the instructor editor's numeric IDs; no data changed.`);
    const label = String(node.data?.label ?? '').trim();
    if (!label) throw Error(`Existing topic ID ${id} has no label; no data changed.`);
    result.graph.reactFlowNodes.push({
      id, type:'editableNode', position:{x:laneX,y:100+preserved.length*180},
      data:{...node.data,label,category:node.data?.category || 'Existing course topics'},
    });
    preserved.push(id); known.add(id);
  }
  const preservedSet = new Set(preserved);
  const seenPairs = new Set(result.graph.reactFlowEdges.map(edge => `${edge.source}->${edge.target}`));
  for (const edge of oldEdges) {
    const source = String(edge.source), target = String(edge.target), pair = `${source}->${target}`;
    if (!known.has(source) || !known.has(target) || seenPairs.has(pair)) continue;
    if (!preservedSet.has(source) && !preservedSet.has(target)) continue;
    result.graph.reactFlowEdges.push({...edge,id:`preserved-${source}-${target}`,source,target,sourceHandle:'a',animated:false});
    seenPairs.add(pair);
  }
  result.preserved_topic_ids = preserved;
  result.graph = authoredGraphLayout(result.graph,data.graph);
  validate(result);
  return result;
}

function sqlFor(data, snapshot, classId, ownerId) {
  const graphFingerprint = snapshot.graph_fingerprint ?? '';
  return `begin;
set local lock_timeout = '5s';
select pg_advisory_xact_lock(hashtextextended('cmsi3300-seed:${classId}',0));
do $seed$
declare
  v_class bigint := ${classId};
  v_owner uuid := ${quote(ownerId)}::uuid;
  v_payload jsonb := ${quote(JSON.stringify(data))}::jsonb;
  v_lesson jsonb; v_question jsonb; v_lesson_id bigint; v_question_id bigint;
  v_lesson_ids bigint[] := '{}'; v_question_ids bigint[] := '{}';
  v_topic_ids text[]; v_topics text[]; v_options text[];
begin
  if not exists(select 1 from public.professor_courses where class_id=v_class and owner_id=v_owner)
    then raise exception 'Instructor does not own target class'; end if;
  if coalesce((select md5(react_flow_data::text) from public.class_knowledge_graph where class_id=v_class),'') <> ${quote(graphFingerprint)}
    then raise exception 'Class graph changed since backup; inspect again'; end if;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
  insert into public.class_knowledge_graph(class_id,nodes,edges,react_flow_data)
  values(v_class,
    array(select n->'data'->>'label' from jsonb_array_elements(v_payload->'graph'->'reactFlowNodes') n),
    array(select (e->>'source')||'->'||(e->>'target') from jsonb_array_elements(v_payload->'graph'->'reactFlowEdges') e),
    array[v_payload->'graph'])
  on conflict(class_id) do update set nodes=excluded.nodes,edges=excluded.edges,react_flow_data=excluded.react_flow_data;
  for v_lesson in select value from jsonb_array_elements(v_payload->'lessons') loop
    v_topic_ids := array(select jsonb_array_elements_text(v_lesson->'topic_node_ids'));
    v_topics := array(select jsonb_array_elements_text(v_lesson->'topics'));
    v_lesson_id := null;
    select l.lesson_id into v_lesson_id from public.lessons l join public.class_lesson_bank b using(lesson_id)
      where b.class_id=v_class and l.name=v_lesson->>'name';
    if v_lesson_id is null then
      insert into public.lessons(name,topics,is_published) values(v_lesson->>'name',v_topics,true) returning lesson_id into v_lesson_id;
    else
      if exists(select 1 from public.class_lesson_bank where lesson_id=v_lesson_id and (class_id<>v_class or owner_id<>v_owner))
        then raise exception 'Refusing to modify a shared or differently owned lesson'; end if;
      update public.lessons set topics=v_topics,is_published=true where lesson_id=v_lesson_id;
    end if;
    insert into public.professor_lessons(lesson_id,owner_id) values(v_lesson_id,v_owner) on conflict do nothing;
    insert into public.class_lesson_bank(owner_id,class_id,lesson_id,topic_node_ids) values(v_owner,v_class,v_lesson_id,v_topic_ids)
      on conflict(class_id,lesson_id) do update set topic_node_ids=excluded.topic_node_ids;
    v_lesson_ids := array_append(v_lesson_ids,v_lesson_id);
    for v_question in select value from jsonb_array_elements(v_lesson->'questions') loop
      v_question_id := null;
      v_topic_ids := array(select jsonb_array_elements_text(v_question->'topic_node_ids'));
      v_topics := array(select jsonb_array_elements_text(v_question->'topics'));
      v_options := array(select jsonb_array_elements_text(v_question->'answer_options'));
      select q.question_id into v_question_id from public.questions q join public.lesson_question_bank b using(question_id)
        where b.lesson_id=v_lesson_id and q.prompt=v_question->>'prompt' and q.owner_id=v_owner;
      if v_question_id is null then
        insert into public.questions(question_type,prompt,snippet,topics,answer_options,answer,owner_id,is_ai_generated)
          values('multiple-choice',v_question->>'prompt',v_question->>'snippet',v_topics,v_options,v_question->>'answer',v_owner,true)
          returning question_id into v_question_id;
      else
        if exists(select 1 from public.lesson_question_bank where question_id=v_question_id and lesson_id<>v_lesson_id)
          then raise exception 'Refusing to modify a shared question'; end if;
        update public.questions set topics=v_topics,answer_options=v_options,answer=v_question->>'answer' where question_id=v_question_id;
      end if;
      insert into public.professor_questions(owner_id,question_id) values(v_owner,v_question_id) on conflict do nothing;
      insert into public.class_question_bank(owner_id,class_id,question_id,topic_node_ids) values(v_owner,v_class,v_question_id,v_topic_ids)
        on conflict(owner_id,class_id,question_id) do update set topic_node_ids=excluded.topic_node_ids;
      insert into public.lesson_question_bank(owner_id,lesson_id,question_id) values(v_owner,v_lesson_id,v_question_id) on conflict do nothing;
      v_question_ids := array_append(v_question_ids,v_question_id);
    end loop;
  end loop;
  if cardinality(v_lesson_ids)<>7 or cardinality(v_question_ids)<>14 then raise exception 'Seed counts failed'; end if;
end;
$seed$;
commit;`;
}
function layoutSqlFor(graph,snapshot,classId,ownerId,replaceGraph=false) {
  return `begin;
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('cmsi3300-seed:${classId}',0));
do $layout$
begin
  if not exists(select 1 from public.professor_courses where class_id=${classId} and owner_id=${quote(ownerId)}::uuid)
    then raise exception 'Instructor does not own target class'; end if;
  if coalesce((select md5(react_flow_data::text) from public.class_knowledge_graph where class_id=${classId}),'')<>${quote(snapshot.graph_fingerprint ?? '')}
    then raise exception 'Class graph changed since backup; inspect again'; end if;
  update public.class_knowledge_graph set react_flow_data=array[${quote(JSON.stringify(graph))}::jsonb]${replaceGraph ? `, nodes=array[${graph.reactFlowNodes.map(node=>quote(node.data.label)).join(',')}]::text[], edges=array[${graph.reactFlowEdges.map(edge=>quote(edge.source+'->'+edge.target)).join(',')}]::text[]` : ''} where class_id=${classId};
end;
$layout$;
commit;`;
}
function backupSnapshot(ref,target,snapshot) {
  const backups = path.join(root,'data','backups');fs.mkdirSync(backups,{recursive:true,mode:0o700});
  const backupFile=path.join(backups,`cmsi3300-${target.class_id}-${new Date().toISOString().replaceAll(':','-')}.json`);
  fs.writeFileSync(backupFile,JSON.stringify({project:ref,target,snapshot},null,2)+'\n',{mode:0o600});
  console.log('Original content backed up to:',backupFile);
  return backupFile;
}
async function main() {
  const summary = validate(seed);
  console.log('Validated seed:', JSON.stringify(summary));
  if (!process.argv.includes('--inspect') && !process.argv.includes('--apply')) return;
  const ref = fs.readFileSync(path.join(root,'supabase/.temp/project-ref'),'utf8').trim();
  const env = fs.readFileSync(path.join(root,'.env'),'utf8');
  const host = env.match(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)?.[1];
  assert.equal(new URL(host).hostname, `${ref}.supabase.co`, 'Linked project and environment must match');
  const credential = token();
  async function query(sql, readOnly=true) {
    const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method:'POST',headers:{Authorization:`Bearer ${credential}`,'Content-Type':'application/json'},
      body:JSON.stringify({query:sql,read_only:readOnly}),signal:AbortSignal.timeout(45000),
    });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      const message = String(body.message ?? body.error ?? 'No database error detail returned').replaceAll(credential,'[redacted]').slice(0,800);
      throw Error(`Database query failed (HTTP ${r.status}): ${message}`);
    }
    return r.json();
  }
  const candidates = await query(`select c.class_id,c.name,c.section_number,c.created_by,cc.code,
    (select jsonb_agg(p.owner_id) from public.professor_courses p where p.class_id=c.class_id) as instructor_ids
    from public.classes c left join public.catalog_courses cc using(catalog_course_id)
    where regexp_replace(lower(coalesce(cc.code,'')),'[^a-z0-9]','','g')='cmsi3300' or c.name ~* 'cmsi[ _-]*3300';`);
  console.log('Matching classes:', JSON.stringify(candidates));
  const classArg = process.argv.find(arg=>arg.startsWith('--class-id='))?.split('=')[1];
  const matches = classArg ? candidates.filter(c=>String(c.class_id)===classArg) : candidates;
  if (matches.length !== 1) throw Error('Choose exactly one matching class with --class-id=<id>. No data changed.');
  const target = matches[0];
  const owners = target.instructor_ids ?? [];
  const ownerId = owners.includes(target.created_by) ? target.created_by : owners.length===1 ? owners[0] : null;
  if (!ownerId || !/^[0-9a-f-]{36}$/i.test(ownerId)) throw Error('Could not identify the owning instructor. No data changed.');
  const classId = Number(target.class_id);
  assert(Number.isSafeInteger(classId) && classId>0);
  const snapshotSql = `select jsonb_build_object(
    'graph',(select to_jsonb(g) from public.class_knowledge_graph g where g.class_id=${classId}),
    'graph_fingerprint',(select md5(g.react_flow_data::text) from public.class_knowledge_graph g where g.class_id=${classId}),
    'lessons',coalesce((select jsonb_agg(to_jsonb(b)||jsonb_build_object('name',l.name,'topics',l.topics,'is_published',l.is_published)) from public.class_lesson_bank b join public.lessons l using(lesson_id) where b.class_id=${classId}),'[]'::jsonb),
    'questions',coalesce((select jsonb_agg(to_jsonb(b)||jsonb_build_object('prompt',q.prompt,'topics',q.topics)) from public.class_question_bank b join public.questions q using(question_id) where b.class_id=${classId}),'[]'::jsonb)
    ) as snapshot;`;
  const [{snapshot}] = await query(snapshotSql);
  console.log('Existing content:', JSON.stringify({classId,graphNodes:snapshot.graph?.nodes?.length??0,lessons:snapshot.lessons.map(l=>({id:l.lesson_id,name:l.name,topics:l.topic_node_ids})),questionCount:snapshot.questions.length}));
  if (!process.argv.includes('--apply')) return;
  if (process.argv.includes('--layout-only') || process.argv.includes('--graph-only')) {
    const replaceGraph=process.argv.includes('--graph-only');
    const oldFlow=snapshot.graph?.react_flow_data?.[0];
    if (!oldFlow?.reactFlowNodes?.length) throw Error('No existing graph to arrange. No data changed.');
    const arranged=replaceGraph ? remap(seed,snapshot).graph : authoredGraphLayout(oldFlow,seed.graph);
    if(!replaceGraph){
      assert.deepEqual(arranged.reactFlowNodes.map(node=>node.id),oldFlow.reactFlowNodes.map(node=>node.id));
      assert.deepEqual(arranged.reactFlowEdges,oldFlow.reactFlowEdges);
    }
    const backupFile=backupSnapshot(ref,target,snapshot);
    await query(layoutSqlFor(arranged,snapshot,classId,ownerId,replaceGraph),false);
    const [{snapshot:after}]=await query(snapshotSql);
    assert.deepEqual(after.graph.react_flow_data[0],arranged);
    assert.deepEqual(after.graph.nodes,replaceGraph ? arranged.reactFlowNodes.map(node=>node.data.label) : snapshot.graph.nodes);
    assert.deepEqual(after.graph.edges,replaceGraph ? arranged.reactFlowEdges.map(edge=>edge.source+'->'+edge.target) : snapshot.graph.edges);
    assert.deepEqual(new Map(after.lessons.map(row=>[row.lesson_id,row])),new Map(snapshot.lessons.map(row=>[row.lesson_id,row])));
    assert.deepEqual(new Map(after.questions.map(row=>[row.question_id,row])),new Map(snapshot.questions.map(row=>[row.question_id,row])));
    console.log(replaceGraph ? 'Replacement graph saved and verified:' : 'Coordinates saved and verified:',JSON.stringify({classId,topics:arranged.reactFlowNodes.length,edges:arranged.reactFlowEdges.length,lessons:after.lessons.length,graphOnly:true,backupFile}));
    return;
  }
  const prepared = remap(seed,snapshot);
  const preparedSummary = validate(prepared);
  console.log('Prepared import:',JSON.stringify({...preparedSummary,preservedTopics:prepared.preserved_topic_ids.map(id=>({id,label:prepared.graph.reactFlowNodes.find(n=>n.id===id).data.label}))}));
  const backupFile=backupSnapshot(ref,target,snapshot);
  await query(sqlFor(prepared,snapshot,classId,ownerId),false);
  const [{snapshot:after}] = await query(snapshotSql);
  assert.equal(after.graph.nodes.length,prepared.graph.reactFlowNodes.length);
  const seeded = after.lessons.filter(l=>prepared.lessons.some(s=>s.name===l.name));
  assert.equal(seeded.length,7);
  for(const l of prepared.lessons){const saved=seeded.find(s=>s.name===l.name);assert(saved.is_published);assert.deepEqual(saved.topic_node_ids,l.topic_node_ids);}
  for(const q of prepared.lessons.flatMap(l=>l.questions)){const saved=after.questions.find(s=>s.prompt===q.prompt);assert(saved);assert.deepEqual(saved.topic_node_ids,q.topic_node_ids);}
  console.log('Applied and verified:',JSON.stringify({project:ref,classId,instructorId:ownerId,...preparedSummary,totalClassLessons:after.lessons.length,backupFile}));
}
if(require.main===module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={validate,remap,sqlFor,layoutSqlFor,authoredGraphLayout};
