import type { Brush } from './geometryInk';

type Tool = Brush | 'eraser' | 'move';
const tools: { value: Tool; label: string; path: string }[] = [
  { value: 'pen', label: '펜', path: 'm16 3 5 5-12 12-6 1 1-6L16 3ZM13 6l5 5M4 15l5 5' },
  { value: 'highlighter', label: '형광펜', path: 'm14 3 7 7-9 9-7-7 9-9ZM5 12l-2 5 4 4 5-2M3 21h8' },
  { value: 'eraser', label: '지우개', path: 'm14 3 7 7-10 11H7l-5-5L14 3ZM7 11l7 7M11 21h10' },
  { value: 'move', label: '이동', path: 'M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4' },
];

export function GeometryInkTools({ tool, onChange, locked, sidebar = false }: {
  tool: Tool; onChange: (tool: Tool) => void; locked: boolean; sidebar?: boolean;
}) {
  return <div className={`geometry-tools${sidebar ? ' geometry-tools--sidebar' : ''}`} role="group" aria-label={sidebar ? '필기 옆 그리기 도구' : '그리기 도구'}>
    {tools.map(item => <button key={item.value} type="button" className={tool === item.value ? 'primary' : 'secondary'} aria-pressed={tool === item.value} disabled={locked && item.value !== 'move'} onClick={() => onChange(item.value)}>
      {sidebar && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={item.path} /></svg>}
      <span>{item.label}</span>
    </button>)}
  </div>;
}

export function GeometryInkRail({ tool, onChange, locked }: { tool: Tool; onChange: (tool: Tool) => void; locked: boolean }) {
  return <aside className="geometry-ink-rail" aria-label="필기 도구와 화면 이동">
    <GeometryInkTools tool={tool} onChange={onChange} locked={locked} sidebar />
    <div className="geometry-scroll-rail" role="group" aria-label="화면 이동 전용 영역">
      <button type="button" aria-label="화면 위로 이동" onClick={() => window.scrollBy({ top: -window.innerHeight * .65, behavior: 'smooth' })}>↑</button>
      <span>화면 이동</span><small>여기를<br />위아래로<br />밀어 주세요</small>
      <button type="button" aria-label="화면 아래로 이동" onClick={() => window.scrollBy({ top: window.innerHeight * .65, behavior: 'smooth' })}>↓</button>
    </div>
  </aside>;
}
