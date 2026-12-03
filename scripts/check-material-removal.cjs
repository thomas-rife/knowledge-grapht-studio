// Isolated removal/auth/storage failure fixtures; never touches a live database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const course = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const cache = new Map();
let tables, calls, failDelete, failStorage;
class Query {
  constructor(table) { this.table=table; this.filters=[]; this.action='select'; }
  select() { return this; }
  eq(key,value) { this.filters.push(row=>row[key]===value); return this; }
  contains(key,values) { this.filters.push(row=>values.every(value=>row[key]?.includes(value))); return this; }
  in(key,values) { this.filters.push(row=>values.includes(row[key])); return this; }
  limit(n) { this.count=n; return this; }
  update(value) { this.action='update'; this.value=value; return this; }
  delete() { this.action='delete'; return this; }
  async maybeSingle() { const result=await this; return {...result,data:result.data?.[0]??null}; }
  then(resolve,reject) {
    let rows=tables[this.table].filter(row=>this.filters.every(filter=>filter(row)));
    if(this.count) rows=rows.slice(0,this.count);
    if(this.action==='delete' && failDelete) return Promise.resolve({data:null,error:{message:'fixture failure'}}).then(resolve,reject);
    if(this.action==='update') {calls.push('unlink'); rows.forEach(row=>Object.assign(row,this.value));}
    if(this.action==='delete') {calls.push('delete'); tables[this.table]=tables[this.table].filter(row=>!rows.includes(row));}
    return Promise.resolve({data:rows,error:null}).then(resolve,reject);
  }
}
const db={from:table=>new Query(table),storage:{from:bucket=>({remove:async paths=>{calls.push({bucket,paths});return {error:failStorage?{message:'fixture storage failure'}:null};}})},auth:{getUser:async token=>token==='valid'?{data:{user:{id:owner}},error:null}:{data:{user:null},error:{message:'invalid'}}}};
function load(file) {
  if(cache.has(file)) return cache.get(file);
  const context={exports:{},URL,Headers,Response,Error,process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture-public'}},require(name){
    if(name==='server-only'||name==='next/server') return {};
    if(name==='@supabase/supabase-js') return {createClient:()=>db};
    if(name.startsWith('@/')) return load(`src/${name.slice(2)}.ts`);
    return require(name);
  }};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context,{filename:file});
  cache.set(file,context.exports);return context.exports;
}
function reset() {
  tables={materials:[{id,owner_id:owner,course_id:course,storage_key:`${owner}/${course}/${id}/notes.md`}],note_generation_jobs:[{owner_id:owner,output_material_id:id,status:'succeeded',source_material_ids:[]}]};
  calls=[];failDelete=false;failStorage=false;
}
const request=(token='valid',origin='http://localhost:3001')=>({headers:new Headers({host:'localhost:3001',origin,...(token?{authorization:`Bearer ${token}`}:{})})});
(async()=>{
  const {deletePersonalMaterial}=load('src/lib/materials/server.ts');
  const {DELETE}=load('src/app/api/materials/[materialId]/route.ts');
  reset();const success=await deletePersonalMaterial(db,owner,id);
  assert.equal(success.removed,true);assert.equal(success.warning,null);assert.equal(tables.materials.length,0);assert.equal(tables.note_generation_jobs[0].output_material_id,null);
  assert.equal(calls[0],'unlink');assert.equal(calls[1],'delete');assert.equal(calls[2].bucket,'course-materials');assert.equal(calls[2].paths[0],`${owner}/${course}/${id}/notes.md`);
  reset();await assert.rejects(()=>deletePersonalMaterial(db,other,id),error=>error.status===404);assert.equal(calls.length,0);
  reset();tables.materials=[];await assert.rejects(()=>deletePersonalMaterial(db,owner,id),error=>error.status===404);assert.equal(calls.length,0); // Instructor overlays have no personal record.
  reset();tables.note_generation_jobs.push({owner_id:owner,status:'running',source_material_ids:[id]});await assert.rejects(()=>deletePersonalMaterial(db,owner,id),error=>error.status===409);assert.equal(calls.length,0);
  reset();failDelete=true;await assert.rejects(()=>deletePersonalMaterial(db,owner,id),error=>error.status===500);assert.equal(tables.materials.length,1);assert(!calls.some(call=>call?.bucket));
  reset();failStorage=true;const partial=await deletePersonalMaterial(db,owner,id);assert.equal(partial.removed,true);assert(partial.warning.includes('could not be deleted'));assert.equal(tables.materials.length,0);
  reset();tables.materials[0].storage_key=`${other}/${course}/${id}/secret.pdf`;await assert.rejects(()=>deletePersonalMaterial(db,owner,id),error=>error.status===500);assert.equal(calls.length,0);
  reset();const params={params:Promise.resolve({materialId:id})};
  assert.equal((await DELETE(request(null),params)).status,401);assert.equal((await DELETE(request('valid','https://another.example'),params)).status,403);assert.equal(calls.length,0);
  assert.equal((await DELETE(request(),{params:Promise.resolve({materialId:'bad-id'})})).status,400);
  assert.equal((await DELETE(request(),params)).status,200);
  console.log('PASS: authenticated owner-only removal; instructor/missing denial; canonical storage paths; active-note protection; generated-job unlinking; metadata failure preserves file; storage failure reported; origin and UUID validation. No live data changed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
