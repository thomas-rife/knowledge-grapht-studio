// Apply only Studio enrollment, using the existing Supabase CLI login.
// The shared database also has admin migrations; do not repair or replace its history.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const version = '202611190001';
const migration = path.join(root,`supabase/migrations/${version}_studio_enrollment.sql`);
function token() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN.trim();
  if (process.platform === 'darwin') for (const account of ['supabase','access-token']) {
    try {
      let value = execFileSync('/usr/bin/security',['find-generic-password','-s','Supabase CLI','-a',account,'-w'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
      if (value.startsWith('go-keyring-base64:')) value = Buffer.from(value.slice(18),'base64').toString();
      if (value.startsWith('go-keyring-encoded:')) value = Buffer.from(value.slice(19),'hex').toString();
      if (value) return value;
    } catch {}
  }
  const file = path.join(os.homedir(),'.supabase/access-token');
  if (fs.existsSync(file)) return fs.readFileSync(file,'utf8').trim();
  throw new Error('Supabase CLI login is not visible to this process. Run supabase login in your terminal, then rerun this command. Do not paste a token into chat.');
}
async function main() {
  const ref = fs.readFileSync(path.join(root,'supabase/.temp/project-ref'),'utf8').trim();
  if (!/^[a-z]{20}$/.test(ref)) throw new Error('Link the Studio Supabase project first.');
  const env = ['.env','.env.local'].filter(name=>fs.existsSync(path.join(root,name))).map(name=>fs.readFileSync(path.join(root,name),'utf8')).join('\n');
  const urls = [...env.matchAll(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^\s"']+)/gm)];
  if (!urls.length || new URL(urls.at(-1)[1]).hostname !== `${ref}.supabase.co`) throw new Error('Linked project and Studio environment do not match. No migration was applied.');
  const credential = token();
  async function api(endpoint, body) {
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/${endpoint}`,{
      method:body?'POST':'GET',headers:{Authorization:`Bearer ${credential}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`Supabase returned HTTP ${response.status}. No credentials or response bodies were logged.`);
    return response.json();
  }
  if (process.argv.includes('--graph')) {
    const rows = await api('query',{read_only:true,query:"select exists(select 1 from pg_policies where schemaname='public' and tablename='class_knowledge_graph' and policyname='studio_enrolled_graph_read') as installed;"});
    if (!rows[0]?.installed && !process.argv.includes('--check')) {
      await api('migrations',{name:'studio_graph_read',query:fs.readFileSync(path.join(root,'supabase/migrations/202611190002_studio_graph_read.sql'),'utf8')});
      console.log('Applied enrolled-student graph read access. Instructor editing permissions are unchanged.');
    } else if (rows[0]?.installed) console.log('Enrolled-student graph read access is already installed.');
    const verified = await api('query',{read_only:true,query:"select cmd,roles from pg_policies where schemaname='public' and tablename='class_knowledge_graph' and policyname='studio_enrolled_graph_read';"});
    if (verified.length!==1 || verified[0].cmd!=='SELECT' || !verified[0].roles.includes('authenticated')) throw new Error('Graph read-access verification did not pass.');
    console.log('PASS: enrolled-student graph policy is SELECT-only.');
    if (process.argv.includes('--validate')) {
      await api('query',{read_only:false,query:fs.readFileSync(path.join(root,'supabase/validation/studio_graph_read.sql'),'utf8')});
      console.log('PASS: enrolled students can read the graph and cannot edit it; all fixture changes rolled back.');
    }
    return;
  }
  if (!process.argv.includes('--check')) {
    const existing = await api('query',{read_only:true,query:`select
      to_regprocedure('public.studio_join_course(text,uuid)') is not null as join_installed,
      to_regprocedure('public.studio_sync_instructor_lessons(uuid)') is not null as sync_installed,
      to_regclass('public.studio_course_links') is not null as courses_installed,
      to_regclass('public.studio_lesson_links') is not null as lessons_installed,
      to_regclass('public.studio_enrollment_attempts') is not null as limiter_installed;`});
    const present = Object.values(existing[0] ?? {});
    if (present.length !== 5) throw new Error('Could not check existing enrollment objects.');
    if (present.every(value=>value===false)) {
      await api('migrations',{name:'studio_enrollment',query:fs.readFileSync(migration,'utf8')});
      console.log('Applied Studio enrollment to the linked project.');
    } else if (present.every(value=>value===true)) console.log('Studio enrollment is already installed.');
    else throw new Error('Enrollment is partially installed. Stopped without overwriting database objects.');
  }
  const rows = await api('query',{read_only:true,query:`select
    to_regprocedure('public.studio_join_course(text,uuid)') is not null as join_installed,
    to_regprocedure('public.studio_sync_instructor_lessons(uuid)') is not null as sync_installed,
    has_function_privilege('authenticated','public.studio_join_course(text,uuid)','execute') as signed_in_can_join,
    not has_function_privilege('anon','public.studio_join_course(text,uuid)','execute') as anonymous_denied,
    not has_table_privilege('authenticated','public.enrollments','insert') as direct_enrollment_denied;`});
  if (!rows[0] || !Object.values(rows[0]).every(value=>value===true)) throw new Error('Enrollment verification did not pass.');
  console.log('PASS: join/sync functions, signed-in access, anonymous denial, and direct-enrollment protection.');
  if (process.argv.includes('--validate')) {
    await api('query',{read_only:false,query:fs.readFileSync(path.join(root,'supabase/validation/studio_enrollment.sql'),'utf8')});
    console.log('PASS: database enrollment fixtures and row-level permissions; all fixture changes rolled back.');
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
