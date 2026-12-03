// Deterministic checks for request routing and privacy boundaries; no live accounts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
let calls = [], reply, session = null;
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const context = { exports: {}, Buffer, URL, Headers, AbortSignal, TextDecoder, TextEncoder,
    fetch: async (url, options = {}) => { calls.push({ url, ...options }); return typeof reply === 'function' ? reply(url,options) : reply; },
    require: (name) => name === 'server-only' ? {} : name === '@/lib/ollama' ? { ollamaConfig: () => ({ baseUrl: 'http://127.0.0.1:11434', model: 'qwen3.8:27b-mlx' }) } : (name === './shared' || name === '@/lib/ai/shared') ? load('src/lib/ai/shared.ts') : name === '@/lib/supabase' ? {supabase:{auth:{getSession:async()=>({data:{session},error:null})}}} : name === '@/lib/ai/client' ? {hasAIKey:()=>false} : name === '@/components/study/study-button' ? load('src/components/study/study-button.tsx') : name === '@/components/ui/studio-logo' ? load('src/components/ui/studio-logo.tsx') : name === '@/assets/logo_without_app_name.png' ? {__esModule:true,default:{src:'/fixture-logo.png',width:1300,height:1500}} : name === '@/components/ui/icon' ? load('src/components/ui/icon.tsx') : name.startsWith('./') ? load(['.tsx','.ts'].map(extension=>path.join(path.dirname(file),name+extension)).find(fs.existsSync)) : require(name),
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText, context, { filename:file });
  cache.set(file, context.exports); return context.exports;
}
const shared = load('src/lib/ai/shared.ts'), server = load('src/lib/ai/server.ts');
const pref = (mode, extra = {}) => ({ version:1,mode,reviewedAt:new Date().toISOString(), ...extra });
const request = (host, headers = {}) => ({ nextUrl:new URL(host), headers:new Headers(headers) });
const user = (preference) => ({ user_metadata:{ desk_ai:preference } });
const connection = (provider) => ({ mode:'api',provider,model:'test-model',apiKey:'test-secret',contextLimit:32768 });
const sse = (lines) => new Response(lines.join('\n')+'\n', { headers:{'Content-Type':'text/event-stream'} });
async function collect(connection) { let text = ''; for await (const chunk of server.streamAI(connection,[{role:'user',content:'Hello'}],new AbortController().signal)) text += chunk; return text; }
(async () => {
  const device = (memoryGB=16,cores=8,extra={}) => ({localApp:true,online:false,defaultModel:'qwen-small',models:[{id:'qwen-large',size:20*1024**3},{id:'qwen-small',size:2*1024**3}],hardware:{platform:'darwin',arch:'arm64',memoryGB,cores,gpus:[{name:'Apple M3',vendor:'apple',memoryKind:'unified',memoryGB,source:'system-profiler'}]},...extra});
  assert.equal(shared.localAIAvailability(device()).recommendedMode,'local');
  assert.equal(shared.localAIAvailability(device()).available,true); // Installing Ollama is a later setup step.
  for(const status of [null,device(4),device(16,2),device(16,8,{localApp:false}),device(16,8,{hardware:null}),device(16,8,{hardware:{platform:'linux',arch:'riscv64',memoryGB:16,cores:8}})]) {
    assert.equal(shared.localAIAvailability(status).available,false);
    assert.equal(shared.localAIAvailability(status).recommendedMode,'api');
  }
  assert.equal(shared.localAIAvailability(device(8,4,{hardware:{platform:'win32',arch:'x64',memoryGB:8,cores:4}})).available,true);
  assert.equal(shared.localAIAvailability(device(8,4,{hardware:{platform:'win32',arch:'x64',memoryGB:8,cores:4}})).recommendedMode,'api'); // No blanket Windows/GPU rejection.
  assert.equal(shared.suggestedLocalModel(device(8),'qwen-large'),'qwen-small');
  assert.equal(shared.suggestedLocalModel(device(8,4,{models:[{id:'too-big',size:10*1024**3}]})),'');
  const hardware = load('src/lib/ai/hardware.ts');
  const nvidia = hardware.parseNvidiaGPUs('NVIDIA GeForce RTX 3080, 10240, 8192, 42\n');
  assert.equal(nvidia[0].memoryGB,10); assert.equal(nvidia[0].freeMemoryGB,8); assert.equal(nvidia[0].utilizationPercent,42);
  const windows = device(16,8,{hardware:{platform:'win32',arch:'x64',memoryGB:16,cores:8,gpus:nvidia}});
  assert.equal(shared.localAIAvailability(windows).recommendedMode,'local');
  const occupied = device(16,8,{hardware:{...windows.hardware,gpus:[{...nvidia[0],freeMemoryGB:.5}]}});
  assert.equal(shared.localAIAvailability(occupied).available,true); assert.equal(shared.localAIAvailability(occupied).recommendedMode,'api');
  assert.equal(shared.suggestedLocalModel(occupied),'');
  const mac = hardware.parseMacGPUs({SPDisplaysDataType:[{sppci_model:'Apple M3 Max',serial_number:'DO NOT RETURN'}]},64);
  assert.equal(mac[0].memoryKind,'unified'); assert.equal(mac[0].memoryGB,64); assert(!JSON.stringify(mac).includes('DO NOT RETURN'));
  assert(shared.gpuDescription(mac[0]).includes('unified system memory'));
  assert.equal(hardware.parseNvidiaGPUs('bad row').length,0);
  assert.equal(hardware.parseNvidiaGPUs('NVIDIA GPU, N/A, N/A, N/A')[0].memoryGB,undefined);
  if(process.argv.includes('--hardware')) console.log('Detected local hardware:',JSON.stringify(await hardware.detectLocalHardware()));
  const React = require('react'), {renderToStaticMarkup} = require('react-dom/server');
  const {AISetup} = load('src/components/ai/ai-setup.tsx');
  const initial = renderToStaticMarkup(React.createElement(AISetup,{user:{id:'fixture'},preference:null,onDone:()=>{},onClose:()=>{}}));
  assert(initial.includes('Checking your computer'));
  assert(!initial.includes('aria-label="Studio AI setup"')); // Choices must not flash before the device check.
  assert(initial.includes('Add AI to Studio'));
  assert(initial.includes('Your notes and chats aren’t used in this check.'));
  assert(initial.includes('Skip for now')); // Skipping never waits for hardware or a key.
  assert(!initial.includes('MCP'));
  // Check the default guide and automatic validation without a browser or real key.
  let keyFields = [], keyCursor = 0;
  const keyHooks = {useState(initial) {
    const index = keyCursor++;
    if (!(index in keyFields)) keyFields[index] = initial;
    return [keyFields[index], value => { keyFields[index] = typeof value === 'function' ? value(keyFields[index]) : value; }];
  }};
  const keyModule = {exports:{},require(name) {
    if (name === 'react') return keyHooks;
    if (name === '@/lib/ai/shared') return shared;
    if (name === '@/components/ui/icon') return load('src/components/ui/icon.tsx');
    return require(name);
  }};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ai/api-key-setup.tsx','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText, keyModule);
  let keyProps = {provider:'gemini',apiKey:'fixture-key',apiModel:'',tier:'free',models:[],busy:false,checking:false,checked:false,hasStoredKey:false,
    onProviderChange:provider=>{keyProps={...keyProps,provider,apiKey:''};},onKeyChange:key=>{keyProps={...keyProps,apiKey:key};},onModelChange(){},onTierChange(){}};
  const keyRender = () => {keyCursor=0;return keyModule.exports.APIKeySetup(keyProps);};
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree,...React.Children.toArray(tree.props?.children).flatMap(nodes)];
  let keyTree = keyRender();
  let keyHTML = renderToStaticMarkup(keyTree);
  assert(keyHTML.includes('AI API provider'));
  for(const text of ['https://aistudio.google.com/api-keys','No credit card required.','Sign in with your Google account.','Create API key','Create a new project','Copy your key and paste it below.']) assert(keyHTML.includes(text));
  assert(!keyHTML.includes('Show me how'));assert(!keyHTML.includes('Hide steps'));
  assert(keyHTML.includes('Usage limits:'));assert(keyHTML.includes('human review'));
  assert(keyHTML.includes('No course materials are sent during this check.'));
  assert(keyHTML.includes('check it automatically'));
  assert(!nodes(keyTree).some(node=>node.type==='input' && node.props.type==='checkbox'));
  assert(!nodes(keyTree).some(node=>node.type==='button' && node.props.children==='Check key'));
  assert.equal(nodes(keyTree).find(node=>node.type==='input').props.type,'password');
  keyProps={...keyProps,busy:true,checking:true};keyTree=keyRender();
  assert(renderToStaticMarkup(keyTree).includes('Checking key…'));
  assert.equal(nodes(keyTree).find(node=>node.type==='select' && node.props['aria-label']==='AI API provider').props.disabled,true);
  keyProps={...keyProps,busy:false,checking:false,checked:true};keyTree=keyRender();
  assert(renderToStaticMarkup(keyTree).includes('Key checked'));
  nodes(keyTree).find(node=>node.type==='select' && node.props['aria-label']==='AI API provider').props.onChange({target:{value:'openai'}});
  keyTree=keyRender();keyHTML=renderToStaticMarkup(keyTree);
  assert(!keyHTML.includes('Create a new project'));assert(!keyHTML.includes('human review'));
  assert(keyHTML.includes('OpenAI API key'));

  let autoCells=[],autoCursor=0,autoCalls=0,timerId=0;
  const pending=new Map();
  const autoHooks={
    useRef(initial){const i=autoCursor++;return autoCells[i]??(autoCells[i]={current:initial});},
    useEffect(fn,deps){const i=autoCursor++,previous=autoCells[i];if(previous&&deps.every((value,index)=>Object.is(value,previous.deps[index])))return;previous?.cleanup?.();autoCells[i]={deps,cleanup:fn()};},
  };
  const autoModule={exports:{},setTimeout(fn){pending.set(++timerId,fn);return timerId;},clearTimeout(id){pending.delete(id);},require(name){if(name==='react')return autoHooks;throw Error(name);}};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ai/use-api-key-check.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,autoModule);
  let autoProps={enabled:false,provider:'gemini',apiKey:'fixture-key',checked:false,busy:false,onCheck(){autoCalls++;}};
  const autoRender=()=>{autoCursor=0;autoModule.exports.useAPIKeyCheck(autoProps);};
  const flush=()=>{for(const [id,fn] of [...pending]){pending.delete(id);fn();}};
  autoRender();assert.equal(pending.size,0);
  autoProps={...autoProps,enabled:true};autoRender();assert.equal(pending.size,1);assert.equal(autoCalls,0);
  autoProps={...autoProps,apiKey:'edited-key'};autoRender();assert.equal(pending.size,1);flush();assert.equal(autoCalls,1);
  autoProps={...autoProps,busy:true};autoRender();autoProps={...autoProps,busy:false};autoRender();assert.equal(pending.size,0); // A failed check does not loop.
  autoProps={...autoProps,apiKey:'another-key'};autoRender();assert.equal(pending.size,1);
  autoProps={...autoProps,provider:'openai'};autoRender();assert.equal(pending.size,1);flush();assert.equal(autoCalls,2);
  autoProps={...autoProps,checked:true};autoRender();assert.equal(pending.size,0);
  autoProps={...autoProps,checked:false,apiKey:''};autoRender();assert.equal(pending.size,0);
  autoProps={...autoProps,apiKey:'edited-key',busy:true};autoRender();assert.equal(pending.size,0);
  autoProps={...autoProps,busy:false};autoRender();flush();assert.equal(autoCalls,3);
  console.log('PASS: default expanded Gemini guide, usage/privacy disclosure, masked key, automatic debounced validation, busy/checked states, provider reset, no consent checkbox, and no failed-check retry loop.');
  const {StudyAssistantSetup} = load('src/components/study/study-assistant-setup.tsx');
  const optional = renderToStaticMarkup(React.createElement(StudyAssistantSetup,{user:{id:'fixture',user_metadata:{}},onDone:()=>{},onClose:()=>{}}));
  assert(optional.includes('Study in your own chatbot.'));
  assert(optional.includes('MCP is not connected yet'));
  assert(optional.includes('Not now'));
  const {StudyButton,preferredStudyAssistant} = load('src/components/study/study-button.tsx');
  assert.equal(preferredStudyAssistant('chatgpt'),'chatgpt');
  assert.equal(preferredStudyAssistant('unknown'),'claude');
  const contextual = renderToStaticMarkup(React.createElement(StudyAssistantSetup,{user:{id:'fixture',user_metadata:{studio_study_assistant:{assistant:'chatgpt'}}},target:{kind:'note',title:'Trees & Graphs',courseTitle:'Algorithms'},onDone:()=>{},onClose:()=>{}}));
  assert(contextual.includes('Study with ChatGPT.'));
  assert(contextual.includes('Trees &amp; Graphs'));
  assert(contextual.includes('Algorithms'));
  assert(contextual.includes('Approve your materials'));
  assert(/<button[^>]*disabled=""[^>]*>.*?Open ChatGPT · Coming soon<\/button>/.test(contextual));
  assert(!/<a\s/.test(contextual)); // No fake external handoff or content-bearing URL (image preload links are fine).
  const studyButton = renderToStaticMarkup(React.createElement(StudyButton,{assistant:'claude',title:'Lecture 1',onClick:()=>{}}));
  assert(studyButton.includes('Study with Claude'));
  assert(studyButton.includes('aria-haspopup="dialog"'));

  const { needsNoteDestination } = load('src/lib/notes/destination.ts');
  const draft = { kind:'notes', lecture_id:null, original_filename:'Untitled note.md', content:'# Untitled note\n\n' };
  assert.equal(needsNoteDestination(draft),true);
  assert.equal(needsNoteDestination({...draft,generation_metadata:{desk_needs_destination:false}}),false);
  assert.equal(needsNoteDestination({...draft,is_ai_generated:true}),false);
  assert.equal(needsNoteDestination({...draft,original_filename:'lecture.pdf'}),false);
  assert.equal(needsNoteDestination({...draft,lecture_id:'lecture'}),false);
  assert.equal(needsNoteDestination({...draft,content:'Saved text'}),false);
  assert.equal(shared.readAIPreference(null),null);
  assert.equal(shared.readAIPreference(pref('api',{provider:'unknown',model:'m'})),null);
  assert.equal(shared.readAIPreference(pref('local',{model:'../secrets'})),null);
  assert.equal('apiKey' in shared.readAIPreference(pref('api',{provider:'gemini',model:'gemini-test',apiKey:'DO NOT SAVE'})),false);
  assert.throws(()=>server.resolveAI(request('https://desk.example'),user(pref('local',{model:'qwen3:4b'}))),/settings changed|requires Desk/);
  assert.throws(()=>server.resolveAI(request('http://localhost:3001'),user(pref('mcp'))),/AI is off/);
  assert.throws(()=>server.resolveAI(request('http://localhost:3001'),user(pref('off'))),/AI is off/);
  assert.throws(()=>server.resolveAI(request('http://localhost:3001',{'x-desk-ai-mode':'api','x-desk-ai-model':'m','x-desk-ai-provider':'openai','x-desk-ai-key':'secret'}),user(pref('api',{provider:'gemini',model:'m'}))),/provider changed/);
  const mixed = {version:2,reviewedAt:new Date().toISOString(),local:{model:'qwen3:4b',apiKey:'DO NOT SAVE'},api:{provider:'gemini',model:'gemini-test',tier:'free',apiKey:'DO NOT SAVE'},routes:{chat:'local',notes:'api'}};
  const normalized = shared.readAIPreference(mixed);
  assert.equal(shared.aiSelection(normalized),'both');
  assert(!JSON.stringify(normalized).includes('DO NOT SAVE'));
  assert.equal(shared.getTaskConnection(normalized,'chat').mode,'local');
  assert.equal(shared.getTaskConnection(normalized,'notes').provider,'gemini');
  assert.equal(shared.readAIPreference({...mixed,local:undefined}),null);
  assert.equal(shared.readAIPreference({...mixed,api:undefined}),null);
  assert.equal(shared.readAIPreference({...mixed,routes:{chat:'mcp',notes:'api'}}),null);
  assert.equal(shared.readAIPreference(pref('local',{model:'qwen3:4b'})).routes.notes,'local');
  assert.equal(shared.readAIPreference(pref('api',{provider:'gemini',model:'m'})).routes.chat,'api');
  assert.equal(shared.readAIPreference(pref('mcp')).routes.chat,'off');
  for(const mode of ['local','api','off']) for(const task of ['chat','notes']) assert.equal(shared.suggestedRoutes(mode)[task],mode);
  assert.equal(shared.suggestedRoutes('both').chat,'local');
  assert.equal(shared.suggestedRoutes('both').notes,'api');
  const client = load('src/lib/ai/client.ts');
  session={access_token:'session-token',user:{id:'student',user_metadata:{desk_ai:mixed}}};
  client.keepAIKey('student','gemini','test-secret');
  const localHeaders = await client.aiHeaders(true,'chat'), cloudHeaders = await client.aiHeaders(true,'notes');
  assert.equal(localHeaders['X-Desk-AI-Mode'],'local');
  assert.equal(localHeaders['X-Desk-AI-Key'],undefined);
  assert.equal(cloudHeaders['X-Desk-AI-Provider'],'gemini');
  assert.equal(cloudHeaders['X-Desk-AI-Key'],'test-secret');
  assert.equal((await client.aiHeaders())['X-Desk-AI-Key'],undefined); // Setup/reads never need the saved credential.
  assert.equal(server.resolveAI(request('http://localhost:3001',localHeaders),user(mixed)).mode,'local');
  assert.equal(server.resolveAI(request('http://localhost:3001',cloudHeaders),user(mixed),true,'notes').provider,'gemini');
  assert.throws(()=>server.resolveAI(request('http://localhost:3001',localHeaders),user(mixed),true,'notes'),/settings changed/);
  assert.throws(()=>server.resolveAI(request('http://localhost:3001',cloudHeaders),user(mixed)),/settings changed/);
  const chatOff={...mixed,routes:{chat:'off',notes:'api'}};
  assert.equal(shared.getTaskConnection(shared.readAIPreference(chatOff),'chat'),null);
  assert.throws(()=>server.resolveAI(request('http://localhost:3001',cloudHeaders),user(chatOff)),/Chat AI is off/);
  const noAI=shared.readAIPreference({version:2,reviewedAt:mixed.reviewedAt,routes:shared.suggestedRoutes('off')});
  assert.equal(shared.aiSelection(noAI),'off');
  for(const task of ['chat','notes']) assert.throws(()=>server.resolveAI(request('http://localhost:3001',cloudHeaders),user(noAI),true,task),/AI is off/);
  client.forgetAIKey();
  await assert.rejects(()=>client.aiHeaders(true,'notes'),/Add your API key/); // Never switch a cloud route to a local model.
  assert.equal((await client.aiHeaders(true,'chat'))['X-Desk-AI-Mode'],'local');
  client.keepAIKey('student','openai','wrong-provider-secret');
  await assert.rejects(()=>client.aiHeaders(true,'notes'),/Add your API key/);
  client.keepAIKey('other-student','gemini','another-account-secret');
  await assert.rejects(()=>client.aiHeaders(true,'notes'),/Add your API key/);
  assert.equal(client.hasAIKey('other-student','gemini'),false);
  calls=[]; reply=new Response(JSON.stringify({models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']},{name:'models/embed',supportedGenerationMethods:['embedContent']}]}));
  const models=await server.availableModels('gemini','test-secret'); assert.equal(models.length,1); assert.equal(calls[0].body,undefined); assert(!calls[0].url.includes('test-secret')); assert.equal(calls[0].headers['x-goog-api-key'],'test-secret');
  await assert.rejects(()=>server.availableModels('gemini',{}),/enter an API key/);
  calls=[]; reply=new Response(JSON.stringify({data:[{id:'grok-test'},{id:'grok-image'},{id:'grok-voice'}]}));
  const xaiModels=await server.availableModels('xai','test-secret'); assert.equal(calls[0].url,'https://api.x.ai/v1/models'); assert.equal(xaiModels.length,1); assert.equal(xaiModels[0].id,'grok-test');
  assert.equal(shared.readAIPreference(pref('api',{provider:'xai',model:'grok-test'})).api.provider,'xai');
  for (const provider of ['gemini','anthropic','openai','xai']) {
    calls=[];
    reply = new Response(JSON.stringify(provider==='gemini' ? {candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Result'}]}}]} : provider==='anthropic' ? {content:[{type:'text',text:'Result'}]} : {choices:[{message:{content:'Result'}}]}));
    assert.equal(await server.completeAI(connection(provider),[{role:'system',content:'system'},{role:'user',content:'source',images:['PNG']}],{}),'Result');
    assert.equal(calls.length,1); assert(!calls[0].url.includes('test-secret'));
    const payload=JSON.parse(calls[0].body);
    assert.equal(payload.model,provider==='gemini' ? undefined : 'test-model');
    if(provider==='openai') { assert.equal(payload.store,false); assert.equal(payload.messages[1].content[1].image_url.url,'data:image/png;base64,PNG'); }
    if(provider==='xai') { assert.equal(calls[0].url,'https://api.x.ai/v1/chat/completions'); assert.equal(payload.store,undefined); assert.equal(calls[0].headers.Authorization,'Bearer test-secret'); }
    if(provider==='gemini') assert.equal(payload.contents[0].parts[1].inlineData.data,'PNG');
    if(provider==='anthropic') assert.equal(payload.messages[0].content[0].source.data,'PNG');
  }
  for(const [provider,lines] of [
    ['xai',['data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":null}]}','','data: [DONE]','']],
    ['openai',['data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":null}]}','','data: [DONE]','']],
    ['anthropic',['event: content_block_delta','data: {"type":"content_block_delta","delta":{"text":"Hi"}}','','data: {"type":"message_stop"}','']],
    ['gemini',['data: {"candidates":[{"content":{"parts":[{"text":"Hi"}]},"finishReason":"STOP"}]}','']],
  ]) { reply=sse(lines); assert.equal(await collect(connection(provider)),'Hi'); }
  reply=sse(['data: {"choices":[{"delta":{"content":"partial"},"finish_reason":null}]}','']);
  await assert.rejects(()=>collect(connection('openai')),/ended early/);
  reply=sse(['data: {"choices":[{"delta":{},"finish_reason":"length"}]}','']);
  await assert.rejects(()=>collect(connection('openai')),/limited by the provider/);
  reply=new Response('{"message":{"content":"Hi"},"done":false}\n{"done":true}\n');
  assert.equal(await collect({mode:'local',model:'qwen3:4b',contextLimit:8192}),'Hi');
  calls=[];reply=new Response('Provider echoed test-secret and private source',{status:401});
  await assert.rejects(()=>server.completeAI(connection('gemini'),[{role:'user',content:'private source'}]),error=>!error.message.includes('test-secret')&&!error.message.includes('private source')&&error.message.includes('401'));
  assert.equal(calls.length,1); // No silent fallback to another provider.
  console.log('PASS: legacy migration; local/API/both/off task routing; secrets excluded from metadata and local requests; account/provider-key matching; separate optional MCP scaffold; nonblocking preflight skip; model-only key checks; 4 provider payloads and streams; hardware recommendations; truncation; safe errors; no fallback.');
})().catch(error=>{console.error(error);process.exitCode=1;});
