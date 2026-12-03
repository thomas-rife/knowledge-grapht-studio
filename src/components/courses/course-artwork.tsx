export function CourseArtwork({ seed, color }: { seed: string; color: string }) {
  const hash = [...seed].reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 7);
  const points = [[32,80],[85,32],[104,105],[165,64],[192,131],[241,41],[269,103]];
  const edges = [[0,1],[0,2],[1,2],[1,3],[2,3],[2,4],[3,4],[3,5],[4,6],[5,6]];
  return <svg className={`course-graph ${color}`} viewBox="0 0 300 164" fill="none" aria-hidden="true">{edges.filter((_, index) => index < 4 || (hash >> index % 16) % 3 !== 0).map(([from,to]) => <path key={`${from}-${to}`} d={`M${points[from].join(' ')} L${points[to].join(' ')}`} stroke="currentColor" strokeWidth="1.2" opacity=".28"/>)}{points.map(([x,y], index) => <g key={index}><circle cx={x} cy={y} r={index === hash % 7 ? 15 : 8} fill="var(--graph-node)" stroke="currentColor" strokeWidth="1.3"/><circle cx={x} cy={y} r={index === hash % 7 ? 5 : 2.5} fill="currentColor" opacity={index === hash % 7 ? '.8' : '.45'}/></g>)}</svg>;
}
