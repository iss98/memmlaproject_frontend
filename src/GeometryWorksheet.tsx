import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MathText } from './MathText';
import { GeometryImage } from './GeometryImage';
import { DEFAULT_LAYOUT, liveStrokes, sweptStrokeHit, type Brush, type InkEvent, type InkStyle, type Point, type WorksheetLayout } from './geometryInk';

type Box = { id: string; bbox: number[]; tone?: 'correct' | 'error' };
export function Worksheet({ problem, events, tool = 'pen', inkStyle, onEvent, disabled = false, boxes = [], chunks = [], selectedChunkId, layout, legacy = false }: {
  problem: { stem: string; image_url: string }; events: InkEvent[]; tool?: Brush | 'eraser' | 'move'; inkStyle?: InkStyle;
  onEvent?: (event: InkEvent) => void; disabled?: boolean; boxes?: Box[]; chunks?: Box[]; selectedChunkId?: string;
  layout?: WorksheetLayout | null; legacy?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [measured, setMeasured] = useState({ width: 1, height: 820 });
  const [newLayout, setNewLayout] = useState<WorksheetLayout>(DEFAULT_LAYOUT);
  const [fontsReady, setFontsReady] = useState(false);
  const [imageReady, setImageReady] = useState(!problem.image_url);
  const stored = layout || events.find(event => event.worksheet_layout)?.worksheet_layout;
  const logical = stored || newLayout;
  const width = legacy ? measured.width : logical.width, height = legacy ? measured.height : logical.height;
  const scale = legacy ? 1 : measured.width / width;
  const ready = fontsReady && imageReady && measured.width > 1;
  const drawing = useRef<{ pointer: number; points: Point[]; style: InkStyle } | null>(null);
  const erasing = useRef<{ pointer: number; last: Point; removed: Set<string> } | null>(null);
  const eventsRef = useRef(events); eventsRef.current = events;
  const [draft, setDraft] = useState<{ points: Point[]; style: InkStyle } | null>(null);
  useEffect(() => { let active = true; void document.fonts.ready.then(() => { if (active) setFontsReady(true); }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!frame.current || !sheet.current) return;
    const update = () => setMeasured({ width: frame.current!.clientWidth, height: sheet.current!.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(frame.current); if (legacy) observer.observe(sheet.current);
    update(); return () => observer.disconnect();
  }, [legacy]);
  useEffect(() => {
    if (legacy || stored || events.length || !ready || !content.current) return;
    const needed = Math.min(8192, Math.max(DEFAULT_LAYOUT.height, Math.ceil(content.current.scrollHeight + 600)));
    if (needed !== newLayout.height) setNewLayout({ ...DEFAULT_LAYOUT, height: needed });
  }, [legacy, stored, events.length, ready, problem.stem, newLayout.height]);
  useEffect(() => {
    const element = canvas.current; if (!element) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.max(1, Math.round(width * ratio)); element.height = Math.max(1, Math.round(height * ratio));
    const ctx = element.getContext('2d'); if (!ctx) return;
    ctx.scale(ratio, ratio);
    const paint = (points: Point[], style: InkStyle) => {
      if (!points.length) return;
      ctx.save(); ctx.strokeStyle = style.color; ctx.fillStyle = style.color; ctx.lineWidth = style.stroke_width;
      ctx.globalAlpha = style.brush === 'highlighter' ? .32 : 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (points.length === 1) { ctx.beginPath(); ctx.arc(points[0].x * width, points[0].y * height, style.stroke_width / 2, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.beginPath(); points.forEach((p, index) => index ? ctx.lineTo(p.x * width, p.y * height) : ctx.moveTo(p.x * width, p.y * height)); ctx.stroke(); }
      ctx.restore();
    };
    for (const event of liveStrokes(events)) paint(event.points, { brush: event.brush || 'pen', color: event.color || '#173f5c', stroke_width: event.stroke_width || 2.5 });
    if (draft) paint(draft.points, draft.style);
  }, [events, draft, width, height]);
  function point(event: PointerEvent<HTMLCanvasElement>): Point | null {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
    return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y, t: Date.now() };
  }
  function erase(from: Point, to: Point) {
    if (!erasing.current || !onEvent) return;
    for (const stroke of liveStrokes(eventsRef.current)) {
      if (erasing.current.removed.has(stroke.id) || !sweptStrokeHit(stroke, from, to, measured.width, height * scale, 15, scale)) continue;
      erasing.current.removed.add(stroke.id);
      const stamp = new Date().toISOString();
      onEvent({ id: crypto.randomUUID(), type: 'erase', area: 'worksheet', points: [], stroke_id: stroke.id, started_at: stamp, ended_at: stamp, ...(!legacy ? { worksheet_layout: logical } : {}) });
    }
  }
  function commit() {
    const stroke = drawing.current;
    drawing.current = null; setDraft(null);
    if (!stroke || !onEvent) return;
    const step = Math.max(1, Math.ceil(stroke.points.length / 900));
    const points = stroke.points.filter((_, index) => index % step === 0 || index === stroke.points.length - 1);
    onEvent({ id: crypto.randomUUID(), type: 'stroke', area: 'worksheet', points, ...stroke.style,
      started_at: new Date(points[0].t).toISOString(), ended_at: new Date(points.at(-1)!.t).toISOString(), ...(!legacy ? { worksheet_layout: logical } : {}) });
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || !ready || !onEvent || tool === 'move' || drawing.current || erasing.current || event.button !== 0) return;
    const current = point(event); if (!current) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === 'eraser') { erasing.current = { pointer: event.pointerId, last: current, removed: new Set() }; erase(current, current); return; }
    const style = inkStyle || { brush: 'pen', color: '#173f5c', stroke_width: 2.5 };
    drawing.current = { pointer: event.pointerId, points: [current], style }; setDraft({ points: [current], style });
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const current = point(event);
    if (erasing.current?.pointer === event.pointerId) {
      if (current) { erase(erasing.current.last, current); erasing.current.last = current; }
      return;
    }
    if (drawing.current?.pointer !== event.pointerId) return;
    if (!current) { commit(); return; }
    drawing.current.points.push(current); setDraft({ points: [...drawing.current.points], style: drawing.current.style });
  }
  function finish(event: PointerEvent<HTMLCanvasElement>) {
    const current = point(event);
    if (erasing.current?.pointer === event.pointerId) { if (current) erase(erasing.current.last, current); erasing.current = null; }
    if (drawing.current?.pointer === event.pointerId) { if (current && event.type !== 'pointercancel') drawing.current.points.push(current); commit(); }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  const boxStyle = (box: Box) => ({ left: `${Math.max(0, box.bbox[0] * 100 - 1)}%`, top: `${Math.max(0, box.bbox[1] * 100 - 1)}%`, width: `${Math.min(100, (box.bbox[2] - box.bbox[0]) * 100 + 2)}%`, height: `${Math.min(100, (box.bbox[3] - box.bbox[1]) * 100 + 2)}%` });
  return <div className={`geometry-worksheet-frame ${legacy ? 'legacy' : 'fixed'}`} ref={frame} style={!legacy ? { aspectRatio: `${logical.width}/${logical.height}` } : undefined}>
    <div className={`geometry-sheet ${legacy ? '' : 'geometry-sheet--fixed'}`} ref={sheet} style={!legacy ? { width, height, transform: `scale(${scale})` } : undefined}>
      <div className="geometry-sheet-content" ref={content}><div className="geometry-stem"><MathText value={problem.stem} /></div>{problem.image_url && <GeometryImage assetId={problem.image_url} onReady={() => setImageReady(true)} />}<div className="geometry-work-label">풀이 공간</div></div>
      <canvas ref={canvas} aria-label="손글씨 풀이 영역" onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={() => { commit(); erasing.current = null; }} style={{ touchAction: tool === 'move' || disabled ? 'pan-y' : 'none', pointerEvents: tool === 'move' || disabled ? 'none' : 'auto', cursor: tool === 'eraser' ? 'cell' : 'crosshair' }} />
      {chunks.map((chunk, index) => <div className={`geometry-chunk-box ${selectedChunkId === chunk.id ? 'selected' : ''}`} key={chunk.id} style={boxStyle(chunk)}><span>{index + 1}</span></div>)}
      {boxes.map(box => <div className={`geometry-error-box ${box.tone === 'correct' ? 'geometry-correct-box' : ''}`} key={box.id} aria-label={box.tone === 'correct' ? '정답이 적힌 손글씨 영역' : '오류가 의심되는 손글씨 영역'} style={boxStyle(box)} />)}
    </div>
    {!ready && !!onEvent && <div className="geometry-sheet-loading" role="status">문제 글과 그림을 준비하는 중…</div>}
  </div>;
}
