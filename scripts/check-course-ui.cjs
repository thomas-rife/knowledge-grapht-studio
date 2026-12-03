// Render and interaction fixtures for the extracted course components; no browser or live account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const cache = new Map();

function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const context = { exports: {}, require(name) {
    if (name.startsWith('@/') || name.startsWith('.')) {
      const target = name.startsWith('@/') ? path.resolve('src', name.slice(2)) : path.resolve(path.dirname(file), name);
      return load(['.tsx', '.ts'].map(extension => target + extension).find(fs.existsSync));
    }
    return require(name);
  } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, context, { filename: file });
  cache.set(file, context.exports);
  return context.exports;
}

const { CourseSidebar } = load('src/components/courses/course-sidebar.tsx');
const { LessonStack } = load('src/components/courses/lesson-stack.tsx');
const { MaterialList } = load('src/components/materials/material-list.tsx');
const lecture = { id: 'lecture', title: 'Trees', owner_id: 'student', course_id: 'course', lecture_date: '2026-11-20' };
const personal = { id: 'personal', title: 'My notes', owner_id: 'student', course_id: 'course', lecture_id: 'lecture', kind: 'notes' };
const instructor = { ...personal, id: 'instructor', title: 'Instructor notes', owner_id: 'professor', source: { type: 'instructor' } };
const unrelated = { ...personal, id: 'other', title: 'Other account', owner_id: 'someone-else' };
const lesson = { lecture, topics: [{ nodeId: 'node-1', label: 'Renamed trees' }, { nodeId: null, label: 'Unlinked topic' }], materials: [personal, instructor] };
const events = [];
const materialActions = {
  onOpenMaterial: material => events.push(['open', material.id]),
  onPreviewMaterial: material => events.push(['preview', material.id]),
  onRemoveMaterial: material => events.push(['remove', material.id]),
};
const props = {
  lesson, ownerId: 'student', expanded: true, focusedTopicId: 'node-1', ...materialActions,
  onExpand: () => events.push(['expand']), onHover: () => events.push(['hover']),
  onHoverEnd: () => events.push(['leave']), onFocusTopic: id => events.push(['focus', id]),
  onAddMaterial: () => events.push(['upload']),
  graphActive: true, onToggleGraph: () => events.push(['graph']),
};
const stack = LessonStack(props);
stack.props.onMouseEnter();
stack.props.onMouseLeave();
stack.props.onFocus();
stack.props.onBlur({ currentTarget: { contains: () => true }, relatedTarget: {} });
assert.equal(events.length, 3); // Focus inside the card preserves its topic highlight.
stack.props.onBlur({ currentTarget: { contains: () => false }, relatedTarget: null });
assert.equal(events.at(-1)[0], 'leave');
function elements(node) {
  if (!node || typeof node !== 'object') return [];
  return [node, ...React.Children.toArray(node.props?.children).flatMap(elements)];
}
const focusButton=elements(stack).find(node=>node.props?.className==='lesson-focus-button');
assert.equal(focusButton.props['aria-pressed'],true);
assert.equal(focusButton.props.disabled,false);
assert.equal(focusButton.props.title,'Show all lessons');
assert.equal(elements(LessonStack({...props,graphActive:false})).find(node=>node.props?.className==='lesson-focus-button').props.title,'Focus this lesson');
assert(!elements(stack).some(node=>node.props?.role==='switch'),'No per-lesson switches');
focusButton.props.onClick();assert.equal(events.at(-1)[0],'graph');
const noTopics=LessonStack({...props,graphActive:false,lesson:{...lesson,topics:[{nodeId:null,label:'Missing'}]}});
assert.equal(elements(noTopics).find(node=>node.props?.className==='lesson-focus-button').props.disabled,true);
// With the lesson's graph toggled on, tags are hover-only: clicking doesn't re-centre the graph.
const tag = elements(stack).find(node => node.type === 'button' && node.props.children === 'Renamed trees');
assert.equal(tag.props['aria-pressed'], false);
const before = events.length; tag.props.onClick(); assert.equal(events.length, before, 'Toggled lesson: tag click does nothing');
// With the graph off, clicking a tag still focuses that topic.
const offTag = elements(LessonStack({...props,graphActive:false})).find(node => node.type === 'button' && node.props.children === 'Renamed trees');
assert.equal(offTag.props['aria-pressed'], true);
offTag.props.onClick();
assert.equal(events.at(-1).join(), 'focus,node-1');
assert.equal(elements(stack).find(node => node.props?.children === 'Unlinked topic').props.disabled, true);
const rows = MaterialList({ ownerId: 'student', materials: [personal, instructor, unrelated], ...materialActions });
assert.equal(typeof rows[0].props.onRemove, 'function');
assert.equal(rows[1].props.onRemove, undefined);
assert.equal(rows[2].props.onRemove, undefined);
rows[0].props.onOpen(); rows[0].props.onPreview(); rows[0].props.onRemove();
assert.equal(events.slice(-3).map(event => event.join()).join('|'), 'open,personal|preview,personal|remove,personal');
const sidebar = renderToStaticMarkup(React.createElement(CourseSidebar, {
  lessons: [lesson], courseMaterials: [{ ...personal, id: 'syllabus', lecture_id: null, title: 'Course syllabus' }],
  ownerId: 'student', isInstructorCourse: true, isOpen: true, expandedLectureId: lecture.id, focusedTopicId: 'node-1',
  onToggleLessonGraph() {},activeLessonId:'lecture',onToggle() {}, onExpand() {}, onHoverLesson() {}, onHoverEnd() {}, onFocusTopic() {}, onUpload() {}, onNewLecture() {}, ...materialActions,
}));
for (const label of ['Lessons and course materials', 'Course materials', 'Course syllabus', 'Renamed trees', 'Add material']) assert(sidebar.includes(label));
for (const label of ['Study with', 'Generate notes', 'Chat about']) assert(!sidebar.includes(label));
assert(!renderToStaticMarkup(React.createElement(LessonStack, { ...props, expanded: false })).includes('Add material'));
console.log('PASS: extracted sidebar renders lessons and course materials; tags preserve hover/focus events; material actions preserve owner/instructor protection; lecture controls stay simplified.');

// Exercise lesson-filter state separately from data loading and UI rendering.
let mapCells=[],mapCursor=0;
const mapReact={useState(initial){const i=mapCursor++;if(!(i in mapCells))mapCells[i]=initial;return[mapCells[i],value=>{mapCells[i]=typeof value==='function'?value(mapCells[i]):value;}];},useCallback:fn=>fn};
const mapModule={exports:{},document:{getElementById:()=>({scrollIntoView(){}})},window:{matchMedia:()=>({matches:true})},require(name){if(name==='react')return mapReact;throw Error(name);}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/courses/graph/use-course-map.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,mapModule);
const mapRender=()=>{mapCursor=0;return mapModule.exports.useCourseMap();};
let map=mapRender();assert.equal(map.activeLessonId,null);
map.toggleLessonGraph('first');map=mapRender();assert.equal(map.activeLessonId,'first');
map.highlightTopics(['topic']);map=mapRender();assert.equal(map.activeLessonId,'first');
map.toggleLessonGraph('second');map=mapRender();assert.equal(map.activeLessonId,'second');assert.equal(map.highlightedIds.length,0);
map.toggleLessonGraph('second');map=mapRender();assert.equal(map.activeLessonId,null);
map.toggleLessonGraph('first');map=mapRender();map.focusTopic('topic',true);map=mapRender();assert.equal(map.activeLessonId,'first');
map.focusTopic('outside');map=mapRender();assert.equal(map.activeLessonId,null);
map.toggleLessonGraph('first');map=mapRender();map.showAllTopics();map=mapRender();assert.equal(map.activeLessonId,null);assert.equal(map.focusRequest,null);

assert.equal(map.fullGraph,false,'The grouped view is the default');
map.toggleLessonGraph('first');map=mapRender();
map.focusTopic('topic',true);map=mapRender();
map.toggleFullGraph();map=mapRender();
assert.equal(map.fullGraph,true);
assert.equal(map.activeLessonId,null,'Full graph clears the selected lesson');
assert.equal(map.focusRequest,null,'Full graph clears the previous topic focus');
map.focusTopic('topic');map=mapRender();
map.showAllTopics();map=mapRender();
assert.equal(map.fullGraph,true,'Fitting the full graph keeps it ungrouped');
map.toggleFullGraph();map=mapRender();
assert.equal(map.fullGraph,false);
map.toggleFullGraph();map=mapRender();
map.toggleLessonGraph('second');map=mapRender();
assert.equal(map.fullGraph,false,'Selecting a lesson turns off full graph mode');
assert.equal(map.activeLessonId,'second');
console.log('PASS: accessible lesson focus buttons, grouped default, exclusive full and lesson views, and camera reset.');
