export type Point = { x: number; y: number; t: number };
export type Brush = 'pen' | 'highlighter';
export type InkStyle = { brush: Brush; color: string; stroke_width: number };
export type WorksheetLayout = { version: 2; width: number; height: number } | { version: 3; width: number; height: number; solution_top: number };
export const DEFAULT_LAYOUT: WorksheetLayout = { version: 3, width: 1000, height: 1600, solution_top: 600 };
export const REGION_GAP = 150;
export type InkArea = 'worksheet' | 'problem' | 'solution';
export function inkAreaAt(layout: WorksheetLayout, y: number): InkArea | null {
  if (y < 0 || y > 1) return null;
  if (layout.version === 2) return 'worksheet';
  const pixelY = y * layout.height;
  return pixelY < layout.solution_top - REGION_GAP ? 'problem' : pixelY >= layout.solution_top ? 'solution' : null;
}
export type InkEvent = { id: string; type: 'stroke' | 'erase'; area: InkArea; points: Point[]; stroke_id?: string | null; started_at: string; ended_at: string; received_at?: string; worksheet_layout?: WorksheetLayout } & Partial<InkStyle>;

export function liveStrokes(events: InkEvent[]) {
  const strokes = new Map<string, InkEvent>();
  for (const event of events) {
    if (event.type === 'stroke') strokes.set(event.id, event);
    else if (event.stroke_id) strokes.delete(event.stroke_id);
  }
  return [...strokes.values()];
}

function pointDistance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point) {
  const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(pointDistance(a, c, d), pointDistance(b, c, d), pointDistance(c, a, b), pointDistance(d, a, b));
}

export function sweptStrokeHit(stroke: InkEvent, from: Point, to: Point, width: number, height: number, radius = 15, scale = 1) {
  const pixel = (p: Point) => ({ ...p, x: p.x * width, y: p.y * height });
  const a = pixel(from), b = pixel(to);
  return stroke.points.some((p, index) => segmentDistance(a, b, pixel(p), pixel(stroke.points[Math.min(index + 1, stroke.points.length - 1)])) <= radius + (stroke.stroke_width || 2.5) * scale / 2);
}

export function orderInkEvents(events: InkEvent[]) {
  return [...events].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at) || Date.parse(a.received_at || a.ended_at) - Date.parse(b.received_at || b.ended_at) || a.id.localeCompare(b.id));
}

export function replayBounds(events: InkEvent[]) {
  if (!events.length) return { start: 0, duration: 0 };
  const start = Math.min(...events.map(event => Date.parse(event.started_at)));
  return { start, duration: Math.max(1, ...events.map(event => Date.parse(event.ended_at) - start)) };
}

export function inkAtTime(events: InkEvent[], elapsed: number): InkEvent[] {
  const { start } = replayBounds(events);
  const stamp = start + elapsed;
  return orderInkEvents(events).flatMap(event => {
    const begun = Date.parse(event.started_at), ended = Date.parse(event.ended_at);
    if (begun > stamp) return [];
    if (event.type === 'erase' || stamp >= ended) return [event];
    const pointTime = (point: Point) => point.t > 100_000_000_000 ? point.t : begun + point.t;
    const points = event.points.filter(point => pointTime(point) <= stamp);
    const next = event.points.find(point => pointTime(point) > stamp);
    const last = points.at(-1);
    if (last && next && pointTime(next) > pointTime(last)) {
      const fraction = (stamp - pointTime(last)) / (pointTime(next) - pointTime(last));
      points.push({ x: last.x + (next.x - last.x) * fraction, y: last.y + (next.y - last.y) * fraction, t: stamp });
    }
    return points.length ? [{ ...event, points }] : [];
  });
}

export class OrderedInkQueue<T> {
  private items: T[] = [];
  private running = false;
  private failure: Error | null = null;
  constructor(private save: (item: T) => Promise<unknown>, private notify: (count: number, error: Error | null) => void) {}
  get pending() { return this.items.length; }
  push(item: T) { this.items.push(item); this.notify(this.pending, this.failure); void this.drain(); }
  retry() { this.failure = null; void this.drain(); }
  private async drain() {
    if (this.running || this.failure) return;
    this.running = true;
    this.notify(this.pending, null);
    try {
      while (this.items.length) {
        try { await this.save(this.items[0]); }
        catch (error) { this.failure = error instanceof Error ? error : new Error(String(error)); break; }
        this.items.shift(); this.notify(this.pending, null);
      }
    } finally {
      this.running = false;
      this.notify(this.pending, this.failure);
    }
  }
}
