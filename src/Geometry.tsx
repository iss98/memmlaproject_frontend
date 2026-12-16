import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { api, imageBlob, post } from './client';
import { MathText } from './MathText';
import { ChoiceList, DataBoard, EditorNavigation, SearchSelect } from './AdminUI';
import { GeometryProblemPicker } from './GeometryProblemPicker';

type Group = { id: string; name: string };
type CatalogItem = { id: string; name: string; description: string; source_ids?: string[] };
type Difficulty = 'easy' | 'medium' | 'difficult';
type SolutionStep = { step_id: string; student_action: string; justification: string };
type ScaffoldHint = { hint_id: string; step_id: string; question_level: string; question: string; image: string };
type Problem = { title?: string; course?: string; steps?: SolutionStep[]; hints?: ScaffoldHint[]; target_cognitive_element_ids?: string[]; target_misconception_ids?: string[]; source_metadata?: Record<string, unknown>; id: string; stem: string; solution: string; answer: string; scaffolding: string; cognitive_attribute_ids?: string[]; misconception_ids?: string[]; cognitive_attribute?: string; misconception?: string; difficulty: string; image_url: string };
type ProblemDraft = Omit<Problem, 'id' | 'cognitive_attribute' | 'misconception' | 'difficulty' | 'cognitive_attribute_ids' | 'misconception_ids'> & { difficulty: Difficulty | ''; cognitive_attribute_ids: string[]; misconception_ids: string[] };
type StudySet = { id: string; name: string; kind: 'formative' | 'summative'; problem_ids: string[]; group_ids: string[]; has_attempts?: boolean; can_edit?: boolean };
type StudentProblem = Pick<Problem, 'id' | 'stem' | 'image_url'> & { answer: string; answer_saved_at?: string; submitted_at?: string; helpfulness_rating?: 1 | 2 | 3 | 4; help?: Help | null };
type StudentSet = Pick<StudySet, 'id' | 'name' | 'kind'> & { problems: StudentProblem[] };
type Point = { x: number; y: number; t: number };
type Brush = 'pen' | 'highlighter';
type InkStyle = { brush: Brush; color: string; stroke_width: number };
type InkEvent = { id: string; type: 'stroke' | 'erase'; area: 'worksheet'; points: Point[]; stroke_id?: string | null; started_at: string; ended_at: string; received_at?: string } & Partial<InkStyle>;
type Help = { id: string; kind: string; message: string; provided_at: string; status?: string; boxes?: { id: string; bbox: number[]; tone?: 'correct' | 'error' }[]; image_url?: string; current_step_id?: string; selected_hint_id?: string; hint_step_id?: string; submitted_at?: string; answer?: string; transcriptions?: { chunk_id: string; text: string; uncertain: boolean }[] };
type EditorData = { groups: Group[]; problems: Problem[]; sets: StudySet[]; attributes: CatalogItem[]; misconceptions: CatalogItem[] };
type Attempt = { id: string; student_id: string; set_id: string; problem_id: string; answer?: string; answer_saved_at?: string; submitted_at?: string; helpfulness_rating?: number; help_kind?: string; help_received_at?: string; last_activity_at?: string; help_count?: number };
type ScaffoldAllocation = { set_id: string; student_id: string; problem_id: string; kind: string };
type InkChunk = { id: string; stroke_ids: string[]; bbox: [number, number, number, number]; started_at: string; ended_at: string; gap_ms: number | null; box_distance: number | null };
type GeometryDetail = { attempt: Attempt; problem: Pick<Problem, 'stem' | 'image_url'>; events: InkEvent[]; helps: Help[]; chunks: InkChunk[]; chunk_rules: { idle_ms: number; box_gap: number } };
const scaffoldLabel: Record<string, string> = { feedback: '인공지능에게 피드백 받기', question: '질문형 스캐폴딩', image: '이미지 스캐폴딩', fixed: '기존 고정 도움 문구', hint: '손글씨 기반 힌트', box: '오류 위치 표시', error: '오류 짧게 지적' };

const blankProblem = (): ProblemDraft => ({ stem: '', solution: '', answer: '', scaffolding: '', steps: [], hints: [], cognitive_attribute_ids: [], misconception_ids: [], difficulty: '', image_url: '' });
const blankCatalog = () => ({ name: '', description: '', editingId: '' });
const time = (value?: string) => value ? new Date(value).toLocaleString('ko-KR') : '기록 없음';
const errorText = (error: unknown) => (error as Error).message || '요청을 처리하지 못했습니다.';

function GeometryImage({ assetId, alt = '기하 문제 그림' }: { assetId: string; alt?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true; let objectUrl = '';
    imageBlob(assetId).then(blob => { objectUrl = URL.createObjectURL(blob); if (active) setUrl(objectUrl); else URL.revokeObjectURL(objectUrl); }).catch(() => setUrl(''));
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [assetId]);
  return url ? <img className="geometry-problem-image" src={url} alt={alt} /> : <p className="hint">그림을 불러오는 중…</p>;
}

function ScaffoldFields({ steps, hints, busy, onChange, upload }: {
  steps: SolutionStep[]; hints: ScaffoldHint[]; busy: boolean;
  onChange: (steps: SolutionStep[], hints: ScaffoldHint[]) => void;
  upload: (file: File, hintId: string) => Promise<void>;
}) {
  function updateStep(index: number, values: Partial<SolutionStep>) {
    const previous = steps[index].step_id;
    onChange(steps.map((step, i) => i === index ? { ...step, ...values } : step),
      values.step_id !== undefined ? hints.map(hint => hint.step_id === previous ? { ...hint, step_id: values.step_id! } : hint) : hints);
  }
  function updateHint(index: number, values: Partial<ScaffoldHint>) {
    onChange(steps, hints.map((hint, i) => i === index ? { ...hint, ...values } : hint));
  }
  function nextId(prefix: string, ids: string[]) {
    let number = 1; while (ids.includes(`${prefix}${number}`)) number++; return `${prefix}${number}`;
  }
  return <fieldset className="geometry-scaffold-editor" disabled={busy}><legend>풀이 단계와 스캐폴딩</legend>
    <p className="hint">AI가 현재 풀이 단계를 분석해 등록한 질문 또는 이미지 하나를 제공합니다. 형성평가에는 단계와 질문·이미지가 모두 필요합니다.</p>
    <h3>교사용 풀이 단계</h3>{steps.map((step, index) => <div className="geometry-scaffold-row" key={index}>
      <label>단계 ID<input required value={step.step_id} onChange={e => updateStep(index, { step_id: e.target.value })} /></label>
      <label>학생이 수행할 내용<textarea required rows={2} value={step.student_action} onChange={e => updateStep(index, { student_action: e.target.value })} /></label>
      <label>근거<textarea rows={2} value={step.justification} onChange={e => updateStep(index, { justification: e.target.value })} /></label>
      <button type="button" className="text-button" onClick={() => onChange(steps.filter((_, i) => i !== index), hints.filter(hint => hint.step_id !== step.step_id))}>단계와 연결 힌트 삭제</button>
    </div>)}
    <button type="button" className="secondary" disabled={steps.length >= 40} onClick={() => onChange([...steps, { step_id: nextId('S', steps.map(step => step.step_id)), student_action: '', justification: '' }], hints)}>풀이 단계 추가</button>
    <h3>질문·이미지 힌트</h3>{hints.map((hint, index) => <div className="geometry-scaffold-row" key={index}>
      <label>힌트 ID<input required value={hint.hint_id} onChange={e => updateHint(index, { hint_id: e.target.value })} /></label>
      <label>연결 단계<select required value={hint.step_id} onChange={e => updateHint(index, { step_id: e.target.value })}><option value="">선택하세요</option>{steps.map((step, i) => <option key={i} value={step.step_id}>{step.step_id} · {step.student_action.slice(0, 40)}</option>)}</select></label>
      <label>질문<textarea required rows={3} value={hint.question} onChange={e => updateHint(index, { question: e.target.value })} /></label>
      <MathText value={hint.question} />
      <label>질문 수준<input value={hint.question_level} onChange={e => updateHint(index, { question_level: e.target.value })} /></label>
      <label>힌트 이미지<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => e.target.files?.[0] && void upload(e.target.files[0], hint.hint_id)} /></label>
      {hint.image && <><GeometryImage assetId={hint.image} alt={`${hint.hint_id} 힌트 이미지`} /><button type="button" className="text-button" onClick={() => updateHint(index, { image: '' })}>이미지 제거</button></>}
      <button type="button" className="text-button" onClick={() => onChange(steps, hints.filter((_, i) => i !== index))}>힌트 삭제</button>
    </div>)}
    <button type="button" className="secondary" disabled={!steps.length || hints.length >= 40} onClick={() => onChange(steps, [...hints, { hint_id: nextId('H', hints.map(hint => hint.hint_id)), step_id: steps[0].step_id, question: '', question_level: '', image: '' }])}>질문·이미지 힌트 추가</button>
  </fieldset>;
}

export function GeometryEditor({ back }: { back: () => void }) {
  const [data, setData] = useState<EditorData | null>(null);
  const [problem, setProblem] = useState(blankProblem());
  const [importDifficulty, setImportDifficulty] = useState<Difficulty>('medium');
  const [editingProblemId, setEditingProblemId] = useState('');
  const [catalogDrafts, setCatalogDrafts] = useState({ attributes: blankCatalog(), misconceptions: blankCatalog() });
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'formative' | 'summative'>('formative');
  const [problemIds, setProblemIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [editingSetId, setEditingSetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'problems' | 'catalog' | 'sets'>('problems');
  const [pane, setPane] = useState<'list' | 'edit' | 'import'>('list');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [setKindFilter, setSetKindFilter] = useState('');
  const [catalogKind, setCatalogKind] = useState<'attributes' | 'misconceptions'>('attributes');
  const refresh = useCallback(() => api<EditorData>('/geometry/editor').then(setData), []);
  useEffect(() => { void refresh().catch(e => setError(errorText(e))); }, [refresh]);
  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await refresh(); setNotice(message); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  }
  async function uploadImage(file: File) {
    await run(async () => {
      const form = new FormData(); form.append('file', file);
      const result = await api<{ url: string }>('/admin/uploads', { method: 'POST', body: form });
      setProblem(current => ({ ...current, image_url: result.url }));
    }, '그림을 올렸습니다. 문제를 저장해 주세요.');
  }
  async function importExcel(file: File) {
    await run(async () => {
      const form = new FormData(); form.append('file', file);
      await api<{ created: number }>('/geometry/problems/import', { method: 'POST', body: form });
    }, 'Excel 문제를 등록했습니다.');
  }
  async function uploadHintImage(file: File, hintId: string) {
    await run(async () => {
      const form = new FormData(); form.append('file', file);
      const result = await api<{ url: string }>('/admin/uploads', { method: 'POST', body: form });
      setProblem(current => ({ ...current, hints: current.hints?.map(hint => hint.hint_id === hintId ? { ...hint, image: result.url } : hint) }));
    }, '힌트 이미지를 올렸습니다. 문제를 저장해 주세요.');
  }
  async function importScaffolds(file: File) {
    await run(async () => {
      const form = new FormData(); form.append('file', file); form.append('difficulty', importDifficulty);
      const result = await api<{ created: number }>('/geometry/problems/import-scaffolds', { method: 'POST', body: form });
      return result;
    }, '단계별 스캐폴딩 문제를 등록했습니다.');
  }
  function toggle(values: string[], value: string, update: (next: string[]) => void) {
    update(values.includes(value) ? values.filter(item => item !== value) : [...values, value]);
  }
  function saveProblem(event: FormEvent) {
    event.preventDefault();
    if (!problem.difficulty) return;
    if (editingProblemId && data?.sets.some(item => item.problem_ids.includes(editingProblemId)) &&
      !window.confirm('이 문제를 아직 시작하지 않은 학생에게 수정 내용이 반영됩니다. 이미 시작한 학생은 기존 문제 화면을 유지합니다. 저장할까요?')) return;
    void run(async () => {
      if (editingProblemId) await api(`/geometry/problems/${editingProblemId}`, { method: 'PUT', body: JSON.stringify(problem) });
      else await post('/geometry/problems', problem);
      setProblem(blankProblem()); setEditingProblemId('');
      setPane('list');
    }, editingProblemId ? '문제를 수정했습니다.' : '문제를 등록했습니다.');
  }
  function editProblem(item: Problem) {
    setPane('edit');
    const difficulty = ['easy', 'medium', 'difficult'].includes(item.difficulty) ? item.difficulty as Difficulty : '';
    const attributeIds = item.cognitive_attribute_ids || (item.cognitive_attribute ? data?.attributes.filter(x => x.name === item.cognitive_attribute).map(x => x.id) : []) || [];
    const misconceptionIds = item.misconception_ids || (item.misconception ? data?.misconceptions.filter(x => x.name === item.misconception).map(x => x.id) : []) || [];
    setProblem({ ...item, stem: item.stem, solution: item.solution, answer: item.answer, scaffolding: item.scaffolding || '',
      cognitive_attribute_ids: attributeIds, misconception_ids: misconceptionIds, difficulty, image_url: item.image_url || '' });
    setEditingProblemId(item.id); setTab('problems'); setError(''); setNotice('');
    document.querySelector('.geometry-problem-editor')?.scrollIntoView({ behavior: 'smooth' });
  }
  function setCatalogDraft(kind: 'attributes' | 'misconceptions', draft: ReturnType<typeof blankCatalog>) {
    setCatalogDrafts(current => ({ ...current, [kind]: draft }));
  }
  function saveCatalog(event: FormEvent, kind: 'attributes' | 'misconceptions') {
    event.preventDefault();
    const draft = catalogDrafts[kind];
    void run(async () => {
      if (draft.editingId) await api(`/geometry/catalog/${kind}/${draft.editingId}`, { method: 'PUT', body: JSON.stringify({ name: draft.name, description: draft.description }) });
      else await post(`/geometry/catalog/${kind}`, { name: draft.name, description: draft.description });
      setCatalogDraft(kind, blankCatalog());
      setPane('list');
    }, draft.editingId ? '항목을 수정했습니다.' : '항목을 등록했습니다.');
  }
  function saveSet(event: FormEvent) {
    event.preventDefault();
    const setId = editingSetId;
    void run(async () => {
      const body = { name, kind, problem_ids: problemIds, group_ids: groupIds };
      if (setId) await api(`/geometry/sets/${setId}`, { method: 'PUT', body: JSON.stringify(body) });
      else await post('/geometry/sets', body);
      setName(''); setKind('formative'); setProblemIds([]); setGroupIds([]); setEditingSetId('');
      setPane('list');
    }, setId ? '문제 세트를 수정했습니다.' : '문제 세트를 배정했습니다.');
  }
  function editSet(item: StudySet) {
    if (item.can_edit === false) return;
    setPane('edit');
    setName(item.name); setKind(item.kind); setProblemIds([...item.problem_ids]); setGroupIds([...item.group_ids]);
    setEditingSetId(item.id); setTab('sets'); setError(''); setNotice('');
    document.querySelector('.geometry-set-editor')?.scrollIntoView({ behavior: 'smooth' });
  }
  function moveSelectedProblem(position: number, direction: -1 | 1) {
    setProblemIds(current => {
      const next = [...current]; const target = position + direction;
      if (target < 0 || target >= next.length) return current;
      [next[position], next[target]] = [next[target], next[position]];
      return next;
    });
  }
  const editingSet = data?.sets.find(item => item.id === editingSetId);
  const setLocked = !!editingSet?.has_attempts;
  return <main className="page geometry-page management-page"><button className="back" onClick={back}>← 실험 선택으로</button>
    <div className="page-intro compact"><p className="section-label">기하 문제 풀이</p><h1>문제와 평가 세트</h1><p>문제를 등록한 뒤 순서와 참여 그룹을 정해 세트를 배정합니다.</p></div>
    <nav className="tabs"><button className={tab === 'problems' ? 'active' : ''} onClick={() => { setTab('problems'); setPane('list'); }}>문제 등록·수정</button><button className={tab === 'catalog' ? 'active' : ''} onClick={() => { setTab('catalog'); setPane('list'); }}>인지요소·오개념</button><button className={tab === 'sets' ? 'active' : ''} onClick={() => { setTab('sets'); setPane('list'); }}>세트 배정</button></nav>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="success" role="status">{notice}</p>}
    {pane !== 'list' && <EditorNavigation editing={!!editingProblemId || !!editingSetId || !!catalogDrafts[catalogKind].editingId} onList={() => setPane('list')} title={pane === 'import' ? '문제 일괄 등록' : '새로 만들기'} />}
    {tab === 'problems' && <div className="management-content"><div>{pane === 'edit' && <section className="panel geometry-problem-editor"><h2>{editingProblemId ? '문제 수정' : '문제 등록'}</h2><form onSubmit={saveProblem}>
      <label>문제 제목<input value={problem.title || ''} onChange={e => setProblem({ ...problem, title: e.target.value })} /></label>
      <label>과정<input value={problem.course || ''} onChange={e => setProblem({ ...problem, course: e.target.value })} /></label>
      <label>문제 글 (stem)<textarea required rows={4} value={problem.stem} onChange={e => setProblem({ ...problem, stem: e.target.value })} /></label>
      <p className="hint">수식은 $...$ (문장 안) 또는 $$...$$ (별도 줄)로 입력하세요.</p><div className="geometry-math-preview"><strong>문제 미리보기</strong><div className="geometry-stem"><MathText value={problem.stem || '문제 글을 입력하세요.'} /></div></div>
      <label>풀이 (solution)<textarea required rows={3} value={problem.solution} onChange={e => setProblem({ ...problem, solution: e.target.value })} /></label>
      <label>정답 (answer)<input required value={problem.answer} onChange={e => setProblem({ ...problem, answer: e.target.value })} /></label>
      {problem.scaffolding && <label>기존 평가용 고정 도움 문구<textarea rows={3} value={problem.scaffolding} onChange={e => setProblem({ ...problem, scaffolding: e.target.value })} /></label>}
      <ScaffoldFields steps={problem.steps || []} hints={problem.hints || []} busy={busy} onChange={(steps, hints) => setProblem(current => ({ ...current, steps, hints }))} upload={uploadHintImage} />
      <fieldset><legend>인지요소 (cognitive attribute)</legend><ChoiceList label="문제 인지요소" options={(data?.attributes || []).map(item => ({ value: item.id, label: item.name, detail: item.description }))} selected={problem.cognitive_attribute_ids} onToggle={id => toggle(problem.cognitive_attribute_ids, id, values => setProblem(current => ({ ...current, cognitive_attribute_ids: values })))} />{!data?.attributes.length && <p className="hint">인지요소·오개념 탭에서 먼저 등록하세요.</p>}</fieldset>
      <fieldset><legend>오개념 (misconception)</legend><ChoiceList label="문제 오개념" options={(data?.misconceptions || []).map(item => ({ value: item.id, label: item.name, detail: item.description }))} selected={problem.misconception_ids} onToggle={id => toggle(problem.misconception_ids, id, values => setProblem(current => ({ ...current, misconception_ids: values })))} />{!data?.misconceptions.length && <p className="hint">인지요소·오개념 탭에서 먼저 등록하세요.</p>}</fieldset>
      <label>난이도 (difficulty)<select required value={problem.difficulty} onChange={e => setProblem({ ...problem, difficulty: e.target.value as Difficulty })}><option value="">선택하세요</option><option value="easy">easy</option><option value="medium">medium</option><option value="difficult">difficult</option></select></label>
      <label>문제 그림<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => e.target.files?.[0] && void uploadImage(e.target.files[0])} /></label>
      {problem.image_url && <><GeometryImage assetId={problem.image_url} /><button type="button" className="text-button" onClick={() => setProblem({ ...problem, image_url: '' })}>그림 제거</button></>}
      <div className="geometry-editor-actions"><button className="primary" disabled={busy}>{editingProblemId ? '수정 저장' : '문제 등록'}</button>{editingProblemId && <button type="button" className="secondary" onClick={() => { setProblem(blankProblem()); setEditingProblemId(''); }}>수정 취소</button>}</div>
    </form></section>}{pane === 'import' && <><section className="panel"><h2>단계별 스캐폴딩 일괄 등록</h2><p className="hint">pilot_scaffolds_4_v2 형식의 JSON과 참조 이미지 폴더를 함께 ZIP으로 올리세요. JSON 단독 등록은 이미지에 이미 업로드한 파일 ID가 필요합니다. 누락된 이미지나 잘못된 단계가 있으면 문제를 등록하지 않습니다. 인지요소·오개념은 기존 항목에 연결하고 없는 항목은 자동 등록합니다. 코드만 있으면 코드를 이름으로 등록하며 나중에 수정할 수 있습니다.</p><label>JSON에 난이도가 없는 문제의 공통 난이도<select value={importDifficulty} onChange={e => setImportDifficulty(e.target.value as Difficulty)}><option value="easy">easy</option><option value="medium">medium</option><option value="difficult">difficult</option></select></label><input type="file" accept=".json,.zip" disabled={busy} onChange={e => e.target.files?.[0] && void importScaffolds(e.target.files[0])} /></section><section className="panel"><h2>Excel 일괄 등록</h2><p className="hint">필수 열: stem, solution, answer, difficulty. 선택 열: scaffolding(기존 평가용), cognitive_attribute, misconception, image_url. 새 형성평가용 단계·질문·이미지는 JSON/ZIP 등록 또는 문제 수정에서 추가하세요. 난이도는 easy / medium / difficult 중 하나이며 인지요소와 오개념은 미리 등록한 이름을 입력합니다. 여러 개는 세미콜론(;)으로 구분하세요. image_url에는 먼저 올린 그림의 파일 ID를 넣습니다. 최대 200문제.</p><input type="file" accept=".xlsx" disabled={busy} onChange={e => e.target.files?.[0] && void importExcel(e.target.files[0])} /></section></>}</div>
    {pane === 'list' && <DataBoard title="기하 문제 게시판" items={(data?.problems || []).filter(item => !difficultyFilter || item.difficulty === difficultyFilter)} rowKey={item => item.id} searchText={item => `${item.title || ''} ${item.stem} ${item.course || ''} ${item.answer}`} filterKey={difficultyFilter} filters={<label>난이도<select value={difficultyFilter} onChange={e => setDifficultyFilter(e.target.value)}><option value="">전체 난이도</option><option value="easy">easy</option><option value="medium">medium</option><option value="difficult">difficult</option></select></label>} actions={<><button className="secondary" onClick={() => setPane('import')}>일괄 등록</button><button className="primary" onClick={() => { setProblem(blankProblem()); setEditingProblemId(''); setPane('edit'); }}>문제 등록</button></>} columns={[
      { label: '문제', render: item => <button className="board-title-button board-clamp" onClick={() => editProblem(item)}>{item.title || item.stem.slice(0, 100)}</button> }, { label: '과정', render: item => item.course || '미지정' },
      { label: '난이도', render: item => item.difficulty || '미입력' }, { label: '스캐폴딩', render: item => `${item.steps?.length || 0}단계 · 힌트 ${item.hints?.length || 0}개` }, { label: '관리', render: item => <button className="text-button" onClick={() => editProblem(item)}>수정</button> },
    ]} />}</div>}
    {tab === 'catalog' && <><nav className="subtabs" aria-label="기하 분류 목록"><button className={catalogKind === 'attributes' ? 'active' : ''} onClick={() => { setCatalogKind('attributes'); setPane('list'); }}>인지요소</button><button className={catalogKind === 'misconceptions' ? 'active' : ''} onClick={() => { setCatalogKind('misconceptions'); setPane('list'); }}>오개념</button></nav>{(() => {
      const draft = catalogDrafts[catalogKind]; const label = catalogKind === 'attributes' ? '인지요소' : '오개념'; const items = data?.[catalogKind] || [];
      return pane === 'edit' ? <section className="panel editor-surface"><h2>{label} {draft.editingId ? '수정' : '등록'}</h2><form onSubmit={event => saveCatalog(event, catalogKind)}><label>{label} 이름<input required value={draft.name} onChange={e => setCatalogDraft(catalogKind, { ...draft, name: e.target.value })} /></label><label>설명<textarea rows={3} value={draft.description} onChange={e => setCatalogDraft(catalogKind, { ...draft, description: e.target.value })} /></label><button className="primary" disabled={busy}>{draft.editingId ? '수정 저장' : '등록'}</button></form></section>
      : <DataBoard title={`${label} 게시판`} items={items} rowKey={item => item.id} searchText={item => `${item.name} ${item.description}`} actions={<button className="primary" onClick={() => { setCatalogDraft(catalogKind, blankCatalog()); setPane('edit'); }}>{label} 등록</button>} columns={[
        { label, render: item => <strong>{item.name}</strong> }, { label: '설명', render: item => <span className="board-clamp">{item.description || '설명 없음'}</span> }, { label: '관리', render: item => <button className="text-button" onClick={() => { setCatalogDraft(catalogKind, { name: item.name, description: item.description || '', editingId: item.id }); setPane('edit'); }}>수정</button> },
      ]} />;
    })()}</>}
    {tab === 'sets' && <div className="management-content">{pane === 'edit' && <section className="panel geometry-set-editor"><h2>{editingSetId ? '세트 수정' : '세트 만들기'}</h2>{setLocked && <p className="hint">학생 풀이가 시작되어 세트 이름만 수정할 수 있습니다.</p>}<form onSubmit={saveSet}><label>세트 이름<input required value={name} onChange={e => setName(e.target.value)} /></label><label>유형<select disabled={setLocked} value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="formative">형성평가 · 도움받기</option><option value="summative">총괄평가 · 도움 없음</option></select></label>
      <fieldset><legend>문제와 순서</legend><p className="hint">모든 학생에게 같은 문제 순서가 적용됩니다. 도움 유형만 학생별로 1→2→3→4 순환 배정됩니다. 문제 수는 4의 배수여야 합니다.</p><p className="hint">현재 {problemIds.length}문제 선택 · {problemIds.length > 0 && problemIds.length % 4 === 0 ? '배정 가능' : '4의 배수 필요'}</p><div className="geometry-set-order">{problemIds.map((problemId, position) => <div key={problemId}><span>{position + 1}. {data?.problems.find(item => item.id === problemId)?.title || data?.problems.find(item => item.id === problemId)?.stem.slice(0, 65) || problemId}</span><button type="button" className="secondary" aria-label={`${position + 1}번 문제 위로`} disabled={setLocked || position === 0} onClick={() => moveSelectedProblem(position, -1)}>↑</button><button type="button" className="secondary" aria-label={`${position + 1}번 문제 아래로`} disabled={setLocked || position === problemIds.length - 1} onClick={() => moveSelectedProblem(position, 1)}>↓</button><button type="button" className="text-button" aria-label={`${position + 1}번 문제 선택 해제`} disabled={setLocked} onClick={() => setProblemIds(current => current.filter(id => id !== problemId))}>선택 해제</button></div>)}</div><GeometryProblemPicker problems={data?.problems || []} attributes={data?.attributes || []} misconceptions={data?.misconceptions || []} selected={problemIds} disabled={setLocked} onToggle={id => toggle(problemIds, id, setProblemIds)} /></fieldset>
      <fieldset><legend>참여 그룹</legend><ChoiceList label="기하 참여 그룹" options={(data?.groups || []).map(item => ({ value: item.id, label: item.name }))} selected={groupIds} disabled={setLocked} onToggle={id => toggle(groupIds, id, setGroupIds)} /></fieldset>
      <div className="geometry-editor-actions"><button className="primary" disabled={busy || !name.trim() || (!setLocked && (!problemIds.length || problemIds.length % 4 !== 0 || !groupIds.length))}>{editingSetId ? '수정 저장' : '세트 배정'}</button>{editingSetId && <button type="button" className="secondary" onClick={() => { setEditingSetId(''); setName(''); setKind('formative'); setProblemIds([]); setGroupIds([]); }}>수정 취소</button>}</div></form></section>}{pane === 'list' && <DataBoard title="기하 평가 세트" items={(data?.sets || []).filter(item => !setKindFilter || item.kind === setKindFilter)} rowKey={item => item.id} searchText={item => `${item.name} ${item.group_ids.map(id => data?.groups.find(group => group.id === id)?.name || id).join(' ')}`} filterKey={setKindFilter} filters={<label>평가 유형<select value={setKindFilter} onChange={e => setSetKindFilter(e.target.value)}><option value="">전체 유형</option><option value="formative">형성평가</option><option value="summative">총괄평가</option></select></label>} actions={<button className="primary" onClick={() => { setEditingSetId(''); setName(''); setKind('formative'); setProblemIds([]); setGroupIds([]); setPane('edit'); }}>세트 만들기</button>} columns={[
        { label: '평가 이름', render: item => <strong>{item.name}</strong> }, { label: '유형', render: item => item.kind === 'formative' ? '형성평가' : '총괄평가' }, { label: '문제 수', className: 'board-number', render: item => `${item.problem_ids.length}개` },
        { label: '참여 그룹', render: item => <span className="board-clamp">{item.group_ids.map(id => data?.groups.find(group => group.id === id)?.name || id).join(', ')}</span> }, { label: '관리', render: item => <button className="text-button" disabled={item.can_edit === false} onClick={() => editSet(item)}>{item.can_edit === false ? '권한 없음' : '수정'}</button> },
      ]} />}</div>}

  </main>;
}

function liveStrokes(events: InkEvent[]) {
  const strokes = new Map<string, InkEvent>();
  for (const event of events) {
    if (event.type === 'stroke') strokes.set(event.id, event);
    if (event.type === 'erase' && event.stroke_id) strokes.delete(event.stroke_id);
  }
  return [...strokes.values()];
}

function distance(point: Point, a: Point, b: Point, width: number, height: number) {
  const px = point.x * width, py = point.y * height, ax = a.x * width, ay = a.y * height, bx = b.x * width, by = b.y * height;
  const dx = bx - ax, dy = by - ay;
  const factor = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - factor * dx, py - ay - factor * dy);
}

function Worksheet({ problem, events, tool = 'pen', inkStyle, onEvent, disabled = false, boxes = [], chunks = [], selectedChunkId }: { problem: Pick<Problem, 'stem' | 'image_url'>; events: InkEvent[]; tool?: Brush | 'eraser'; inkStyle?: InkStyle; onEvent?: (event: InkEvent) => void; disabled?: boolean; boxes?: { id: string; bbox: number[]; tone?: 'correct' | 'error' }[]; chunks?: InkChunk[]; selectedChunkId?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ points: Point[]; style: InkStyle } | null>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const [draftStyle, setDraftStyle] = useState<InkStyle | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  useEffect(() => {
    if (!sheet.current) return;
    const observer = new ResizeObserver(() => setSize({ width: sheet.current!.clientWidth, height: sheet.current!.clientHeight }));
    observer.observe(sheet.current); setSize({ width: sheet.current.clientWidth, height: sheet.current.clientHeight });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = canvas.current; if (!element) return;
    const pixelRatio = window.devicePixelRatio || 1;
    element.width = Math.max(1, Math.round(size.width * pixelRatio)); element.height = Math.max(1, Math.round(size.height * pixelRatio));
    const ctx = element.getContext('2d'); if (!ctx) return;
    ctx.scale(pixelRatio, pixelRatio);
    const paint = (points: Point[], style: InkStyle) => {
      if (!points.length) return;
      ctx.save(); ctx.strokeStyle = style.color; ctx.fillStyle = style.color; ctx.lineWidth = style.stroke_width;
      ctx.globalAlpha = style.brush === 'highlighter' ? 0.32 : 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (points.length === 1) { ctx.beginPath(); ctx.arc(points[0].x * size.width, points[0].y * size.height, style.stroke_width / 2, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point.x * size.width, point.y * size.height) : ctx.moveTo(point.x * size.width, point.y * size.height)); ctx.stroke(); }
      ctx.restore();
    };
    for (const event of liveStrokes(events)) paint(event.points, { brush: event.brush || 'pen', color: event.color || '#173f5c', stroke_width: event.stroke_width || 2.5 });
    if (draftStyle) paint(draft, draftStyle);
  }, [events, draft, draftStyle, size]);
  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)), t: Date.now() };
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || !onEvent) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const current = point(event);
    if (tool === 'eraser') {
      const target = [...liveStrokes(events)].reverse().find(stroke => stroke.points.some((p, index) => distance(current, p, stroke.points[Math.min(index + 1, stroke.points.length - 1)], size.width, size.height) < Math.max(15, (stroke.stroke_width || 2.5) / 2 + 6)));
      if (target) { const stamp = new Date().toISOString(); onEvent({ id: crypto.randomUUID(), type: 'erase', area: 'worksheet', points: [], stroke_id: target.id, started_at: stamp, ended_at: stamp }); }
      return;
    }
    const style = inkStyle || { brush: 'pen', color: '#173f5c', stroke_width: 2.5 };
    drawing.current = { points: [current], style }; setDraft([current]); setDraftStyle(style);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    drawing.current.points.push(point(event)); setDraft([...drawing.current.points]);
  }
  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !onEvent) return;
    const { points, style } = drawing.current; points.push(point(event)); drawing.current = null; setDraft([]); setDraftStyle(null);
    const step = Math.max(1, Math.ceil(points.length / 900));
    const sampled = points.filter((_, index) => index % step === 0 || index === points.length - 1);
    onEvent({ id: crypto.randomUUID(), type: 'stroke', area: 'worksheet', points: sampled, ...style, started_at: new Date(points[0].t).toISOString(), ended_at: new Date().toISOString() });
  }
  return <div className="geometry-sheet" ref={sheet}><div className="geometry-sheet-content"><div className="geometry-stem"><MathText value={problem.stem} /></div>{problem.image_url && <GeometryImage assetId={problem.image_url} />}<div className="geometry-work-label">풀이 공간</div></div><canvas ref={canvas} aria-label="손글씨 풀이 영역" onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} style={{ touchAction: 'none', pointerEvents: disabled ? 'none' : 'auto', cursor: 'crosshair' }} />{chunks.map((chunk, index) => <div className={`geometry-chunk-box ${selectedChunkId === chunk.id ? 'selected' : ''}`} key={chunk.id} style={{ left: `${Math.max(0, chunk.bbox[0] * 100 - 1)}%`, top: `${Math.max(0, chunk.bbox[1] * 100 - 1)}%`, width: `${Math.min(100, (chunk.bbox[2] - chunk.bbox[0]) * 100 + 2)}%`, height: `${Math.min(100, (chunk.bbox[3] - chunk.bbox[1]) * 100 + 2)}%` }}><span>{index + 1}</span></div>)}{boxes.map(box => <div className={`geometry-error-box ${box.tone === 'correct' ? 'geometry-correct-box' : ''}`} key={box.id} aria-label={box.tone === 'correct' ? '정답이 적힌 손글씨 영역' : '오류가 의심되는 손글씨 영역'} style={{ left: `${Math.max(0, box.bbox[0] * 100 - 1)}%`, top: `${Math.max(0, box.bbox[1] * 100 - 1)}%`, width: `${Math.min(100, (box.bbox[2] - box.bbox[0]) * 100 + 2)}%`, height: `${Math.min(100, (box.bbox[3] - box.bbox[1]) * 100 + 2)}%` }} />)}</div>;
}

export function GeometrySelect({ back, open }: { back: () => void; open: (id: string) => void }) {
  const [sets, setSets] = useState<StudySet[]>([]); const [error, setError] = useState('');
  useEffect(() => { api<StudySet[]>('/geometry/my').then(setSets).catch(e => setError(errorText(e))); }, []);
  return <main className="page geometry-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">기하 문제 풀이</p><h1>배정된 문제 세트</h1></div>{error && <p className="error">{error}</p>}
    <div className="modeling-choices">{sets.map(item => <button className="modeling-choice" key={item.id} onClick={() => open(item.id)}><strong>{item.name}</strong><span>{item.kind === 'formative' ? '형성평가 · 도움받기 가능' : '총괄평가'} · {item.problem_ids.length}문제</span></button>)}</div>{!sets.length && !error && <p className="empty">배정된 세트가 없습니다.</p>}</main>;
}

export function GeometryStudent({ id, back }: { id: string; back: () => void }) {
  const [studySet, setStudySet] = useState<StudentSet | null>(null); const [index, setIndex] = useState(0);
  const [events, setEvents] = useState<InkEvent[]>([]); const [answer, setAnswer] = useState(''); const [savedAnswer, setSavedAnswer] = useState(''); const [tool, setTool] = useState<Brush | 'eraser'>('pen');
  const [penColor, setPenColor] = useState('#173f5c'); const [highlighterColor, setHighlighterColor] = useState('#facc15');
  const [penWidth, setPenWidth] = useState(3); const [highlighterWidth, setHighlighterWidth] = useState(18);
  const [pending, setPending] = useState<InkEvent | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [help, setHelp] = useState<Help | null>(null);
  const helpRequestInFlight = useRef(false);
  useEffect(() => {
    if (!pending && answer === savedAnswer) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending, answer, savedAnswer]);
  useEffect(() => { api<StudentSet>(`/geometry/sets/${id}`).then(result => {
    setStudySet(result);
    const pendingRating = result.kind === 'formative' ? result.problems.findIndex(item => item.submitted_at && !item.helpfulness_rating) : -1;
    setIndex(pendingRating >= 0 ? pendingRating : 0);
  }).catch(e => setError(errorText(e))); }, [id]);
  const problem = studySet?.problems[index];
  useEffect(() => { if (!problem) return; setEvents([]); setAnswer(problem.answer || ''); setSavedAnswer(problem.answer || ''); setHelp(problem.help || null); setError(''); setNotice(''); api<InkEvent[]>(`/geometry/sets/${id}/problems/${problem.id}/events`).then(setEvents).catch(e => setError(errorText(e))); }, [id, problem?.id]);
  async function saveEvent(item: InkEvent) {
    if (!problem || problem.submitted_at) return;
    setPending(item); setError('');
    try {
      await post(`/geometry/sets/${id}/problems/${problem.id}/events`, item);
      setEvents(current => [...current, item]); setPending(null);
    } catch (e) { setError(`손글씨를 저장하지 못했습니다: ${errorText(e)}`); }
  }
  async function saveAnswer() {
    if (!problem) return false; setBusy(true); setError('');
    try {
      await api(`/geometry/sets/${id}/problems/${problem.id}/answer`, { method: 'PUT', body: JSON.stringify({ answer }) });
      setSavedAnswer(answer); setStudySet(current => current ? ({ ...current, problems: current.problems.map(item => item.id === problem.id ? { ...item, answer } : item) }) : current);
      setNotice('정답을 저장했습니다.'); return true;
    } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  }
  async function navigate(next?: number) {
    if (pending || busy) return;
    if (studySet?.kind === 'formative' && problem?.submitted_at && !problem.helpfulness_rating) {
      setError('제출한 문제의 도움 정도를 먼저 응답하세요.'); return;
    }
    if (answer !== savedAnswer && !(await saveAnswer())) return;
    if (next === undefined) back(); else setIndex(next);
  }
  async function askHelp() {
    if (!problem || pending || busy || problem.help || problem.submitted_at || helpRequestInFlight.current) return;
    helpRequestInFlight.current = true;
    try {
      if (answer !== savedAnswer && !(await saveAnswer())) return;
      setBusy(true); setError(''); setHelp(null);
      try {
        const received = await post<Help>(`/geometry/sets/${id}/problems/${problem.id}/help`, {});
        setHelp(received);
        if (received.submitted_at) {
          setAnswer(received.answer || ''); setSavedAnswer(received.answer || '');
          setNotice('정답입니다! 도움 정도를 응답하면 다음 문제로 이동합니다.');
        }
        setStudySet(current => current ? { ...current, problems: current.problems.map(item => item.id === problem.id
          ? { ...item, help: received, ...(received.submitted_at ? { submitted_at: received.submitted_at, answer: received.answer || '' } : {}) }
          : item) } : current);
      }
      catch (e) { setError(errorText(e)); } finally { setBusy(false); }
    } finally { helpRequestInFlight.current = false; }
  }
  async function submitProblem() {
    if (!problem || pending || busy || problem.submitted_at || !answer.trim() || (studySet?.kind === 'formative' && !problem.help)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const submitted = await post<{ answer: string; submitted_at: string }>(`/geometry/sets/${id}/problems/${problem.id}/submit`, { answer });
      setAnswer(submitted.answer); setSavedAnswer(submitted.answer);
      setStudySet(current => current ? { ...current, problems: current.problems.map(item => item.id === problem.id ? { ...item, ...submitted } : item) } : current);
      setNotice(studySet?.kind === 'formative' ? '제출했습니다. 도움 정도를 응답하세요.' : '문제를 제출했습니다.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function rateHelpfulness(rating: 1 | 2 | 3 | 4) {
    if (!problem || busy || !problem.submitted_at || problem.helpfulness_rating) return;
    setBusy(true); setError('');
    try {
      await api(`/geometry/sets/${id}/problems/${problem.id}/helpfulness`, { method: 'PUT', body: JSON.stringify({ rating }) });
      setStudySet(current => current ? { ...current, problems: current.problems.map(item => item.id === problem.id ? { ...item, helpfulness_rating: rating } : item) } : current);
      setNotice('도움 정도 응답을 저장했습니다.');
      if (problem.help?.status === 'correct') {
        const next = studySet?.problems.findIndex((item, position) => position !== index && !item.submitted_at) ?? -1;
        if (next >= 0) setIndex(next); else setNotice('모든 문제를 완료했습니다.');
      }
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!studySet || !problem) return <main className="page"><button className="back" onClick={back}>← 세트 선택</button>{error || '문제를 불러오는 중…'}</main>;
  const inkStyle: InkStyle = tool === 'highlighter' ? { brush: 'highlighter', color: highlighterColor, stroke_width: highlighterWidth } : { brush: 'pen', color: penColor, stroke_width: penWidth };
  const inkLocked = !!problem.submitted_at;
  return <main className="page geometry-page geometry-solve"><button className="back" disabled={!!pending || busy || (studySet.kind === 'formative' && !!problem.submitted_at && !problem.helpfulness_rating)} onClick={() => void navigate()}>← 세트 선택</button><div className="geometry-solve-head"><div><p className="section-label">{studySet.kind === 'formative' ? '형성평가' : '총괄평가'} · {studySet.name}</p><h1>{index + 1} / {studySet.problems.length}번 문제</h1></div><div className="geometry-tools" role="group" aria-label="그리기 도구"><button className={tool === 'pen' ? 'primary' : 'secondary'} aria-pressed={tool === 'pen'} disabled={inkLocked} onClick={() => setTool('pen')}>펜</button><button className={tool === 'highlighter' ? 'primary' : 'secondary'} aria-pressed={tool === 'highlighter'} disabled={inkLocked} onClick={() => setTool('highlighter')}>형광펜</button><button className={tool === 'eraser' ? 'primary' : 'secondary'} aria-pressed={tool === 'eraser'} disabled={inkLocked} onClick={() => setTool('eraser')}>지우개</button></div></div>
    {tool !== 'eraser' && <div className="geometry-brush-controls"><label>색상<input type="color" disabled={inkLocked} value={inkStyle.color} onChange={e => tool === 'highlighter' ? setHighlighterColor(e.target.value) : setPenColor(e.target.value)} /></label><label>굵기 <strong>{inkStyle.stroke_width}px</strong><input type="range" disabled={inkLocked} min={tool === 'highlighter' ? 6 : 1} max={tool === 'highlighter' ? 48 : 20} value={inkStyle.stroke_width} onChange={e => tool === 'highlighter' ? setHighlighterWidth(Number(e.target.value)) : setPenWidth(Number(e.target.value))} /></label></div>}
    <div className="geometry-question-nav">{studySet.problems.map((item, number) => <button key={item.id} className={number === index ? 'active' : ''} disabled={!!pending || busy || (studySet.kind === 'formative' && !!problem.submitted_at && !problem.helpfulness_rating)} onClick={() => void navigate(number)}>{number + 1}번{item.submitted_at ? ' ✓' : ''}</button>)}</div>
    {error && <p className="error" role="alert">{error}</p>}{pending && <button className="secondary" onClick={() => void saveEvent(pending)}>저장 다시 시도</button>}{notice && <p className="success">{notice}</p>}
    <div className="geometry-solve-grid"><section className="geometry-paper"><Worksheet key={problem.id} problem={problem} events={events} tool={tool} inkStyle={inkStyle} boxes={help?.boxes || []} disabled={!!pending || busy || inkLocked} onEvent={item => void saveEvent(item)} />{problem.help && !problem.submitted_at && <p className="hint">받은 도움을 참고하여 풀이를 계속 작성할 수 있습니다.</p>}</section><aside className="geometry-sidebar"><section className="panel"><h2>정답 작성</h2><label>최종 정답<textarea rows={4} value={answer} disabled={!!problem.submitted_at} onChange={e => { setAnswer(e.target.value); setNotice(''); }} placeholder="정답을 입력하세요" /></label><button className="primary" disabled={busy || !!pending || !!problem.submitted_at || !answer.trim() || (studySet.kind === 'formative' && !problem.help)} onClick={() => void submitProblem()}>{problem.submitted_at ? '제출 완료' : '문제 제출'}</button><p className="hint">{problem.submitted_at ? `제출 시각: ${time(problem.submitted_at)}` : studySet.kind === 'formative' && !problem.help ? '도움을 받아야 제출할 수 있습니다. 손글씨는 획마다 자동 저장됩니다.' : '도움을 받았습니다. 정답을 입력하고 제출하세요.'}</p></section>
      {studySet.kind === 'formative' && <section className="panel"><h2>도움받기</h2><button className="secondary" disabled={busy || !!pending || !!problem.help || !!problem.submitted_at} onClick={() => void askHelp()}>{problem.help ? '도움 받음' : '도움받기'}</button>{busy && !problem.help && <p className="hint" role="status">손글씨와 풀이를 분석하는 중…</p>}{problem.help && <div className="geometry-help" role="status"><MathText value={problem.help.message} />{problem.help.image_url && <GeometryImage assetId={problem.help.image_url} alt="현재 풀이 단계의 이미지 스캐폴딩" />}<small>제공 시각 {time(problem.help.provided_at)}</small></div>}<p className="hint">배정된 도움은 한 문제에서 한 번만 받을 수 있습니다.</p></section>}
      {studySet.kind === 'formative' && problem.submitted_at && <section className="panel"><h2>도움 정도 응답</h2><p>이 문제에서 받은 도움이 얼마나 도움이 되었나요?</p>{problem.helpfulness_rating ? <p className="success">{problem.helpfulness_rating}점으로 응답했습니다.</p> : <div className="geometry-rating-options">{(['전혀 도움 안 됨', '별로 도움 안 됨', '도움이 됨', '매우 도움됨'] as const).map((label, rating) => <button className="secondary" key={rating} disabled={busy} onClick={() => void rateHelpfulness((rating + 1) as 1 | 2 | 3 | 4)}>{rating + 1}점 · {label}</button>)}</div>}</section>}
      </aside></div>
  </main>;
}

export function GeometryResults({ groupId, groupName, back }: { groupId: string; groupName?: string; back: () => void }) {
  const [data, setData] = useState<{ students: { id: string; display_name: string }[]; sets: StudySet[]; attempts: Attempt[]; allocations: ScaffoldAllocation[] } | null>(null);
  const [selectedSetId, setSelectedSetId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [detail, setDetail] = useState<GeometryDetail | null>(null);
  const [error, setError] = useState('');
  const [replay, setReplay] = useState(0);
  const [showChunks, setShowChunks] = useState(false);
  const [selectedChunkId, setSelectedChunkId] = useState('');
  const detailRequest = useRef(0);

  useEffect(() => {
    api<NonNullable<typeof data>>(`/geometry/groups/${groupId}/results`).then(result => {
      const students = [...result.students].sort((a, b) =>
        a.display_name.localeCompare(b.display_name, 'ko', { numeric: true }) || a.id.localeCompare(b.id));
      setData({ ...result, students });
      setSelectedSetId(result.sets[0]?.id || '');
      setSelectedStudentId(students[0]?.id || '');
      setDetail(null);
    }).catch(e => setError(errorText(e)));
  }, [groupId]);

  const selectedSet = data?.sets.find(item => item.id === selectedSetId);
  const selectedStudent = data?.students.find(item => item.id === selectedStudentId);
  function changeSelection(setId: string, studentId: string) {
    detailRequest.current += 1;
    setSelectedSetId(setId); setSelectedStudentId(studentId);
    setDetail(null); setShowChunks(false); setSelectedChunkId(''); setError('');
  }
  async function show(attemptId: string) {
    const request = ++detailRequest.current;
    setError(''); setDetail(null);
    try {
      const item = await api<GeometryDetail>(`/geometry/groups/${groupId}/attempts/${attemptId}`);
      if (request !== detailRequest.current) return;
      setDetail(item); setReplay(item.events.length); setShowChunks(false); setSelectedChunkId('');
    } catch (e) { if (request === detailRequest.current) setError(errorText(e)); }
  }

  return <main className="page geometry-page">
    <button className="back" onClick={back}>← 실험 선택으로</button>
    <div className="page-intro compact"><p className="section-label">기하 문제 풀이{groupName ? ` · ${groupName}` : ''}</p><h1>학생 풀이 현황</h1><p>평가와 학생을 선택해 문제별 풀이와 청크를 확인합니다.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="geometry-result-filters">
      <SearchSelect label="평가" value={selectedSetId} onChange={value => changeSelection(value, selectedStudentId)} options={(data?.sets || []).map(item => ({ value: item.id, label: `${item.name} · ${item.kind === 'formative' ? '형성평가' : '총괄평가'}` }))} />
      <SearchSelect label="학생" value={selectedStudentId} onChange={value => changeSelection(selectedSetId, value)} options={(data?.students || []).map(item => ({ value: item.id, label: item.display_name }))} />
    </div>
    <div className="geometry-grid">
      <DataBoard title="문제별 진행" items={selectedSet && selectedStudent ? selectedSet.problem_ids.map((problemId, number) => ({ problemId, number,
        attempt: data?.attempts.find(item => item.set_id === selectedSetId && item.student_id === selectedStudentId && item.problem_id === problemId),
        assigned: data?.allocations.find(item => item.set_id === selectedSetId && item.student_id === selectedStudentId && item.problem_id === problemId)?.kind,
      })) : []} rowKey={item => item.problemId} filterKey={`${selectedSetId}:${selectedStudentId}`} searchPlaceholder="문제 번호 또는 진행 상태 검색" searchText={item => `${item.number + 1}번 ${item.attempt?.submitted_at ? '제출 완료' : item.attempt ? '풀이 중' : '시작 전'}`} empty="평가와 학생을 선택하세요." columns={[
        { label: '문제', render: item => <><strong>{item.number + 1}번</strong><small>{item.attempt?.submitted_at ? '제출 완료' : item.attempt ? '풀이 중' : '시작 전'}</small></> },
        { label: '도움 기록', render: item => selectedSet?.kind === 'formative' ? <><small>배정: {item.assigned ? scaffoldLabel[item.assigned] : '없음'}</small><small>수령: {item.attempt?.help_kind ? scaffoldLabel[item.attempt.help_kind] || item.attempt.help_kind : '아직 없음'}</small>{item.attempt?.submitted_at && <small>도움 정도: {item.attempt.helpfulness_rating || '미응답'}</small>}</> : '총괄평가' },
        { label: '상세', render: item => <button className="text-button" disabled={!item.attempt} aria-pressed={detail?.attempt.id === item.attempt?.id} onClick={() => item.attempt && void show(item.attempt.id)}>풀이 보기</button> },
      ]} />
      <section className="panel"><h2>풀이 상세</h2>{detail ? <>
        <p>정답: {detail.attempt.answer || '미입력'} · 저장: {time(detail.attempt.answer_saved_at)}</p>
        <p>획 {detail.events.filter(item => item.type === 'stroke').length}개 · 지움 {detail.events.filter(item => item.type === 'erase').length}회</p>
        <label>시간순 재생 · {replay} / {detail.events.length}개 이벤트<input type="range" min="0" max={detail.events.length} value={replay} onChange={e => setReplay(Number(e.target.value))} /></label>
        <div className="geometry-chunk-actions"><button type="button" className="secondary" onClick={() => { setShowChunks(current => !current); setReplay(detail.events.length); }}>{showChunks ? '청크 박스 숨기기' : '청크 박스 보기'}</button><small>최종 남은 펜 획 기준 · {detail.chunks.length}개 청크</small></div>
        <div className="geometry-replay"><Worksheet problem={detail.problem} events={detail.events.slice(0, replay)} chunks={showChunks && replay === detail.events.length ? detail.chunks : []} selectedChunkId={selectedChunkId} disabled /></div>
        <h3>청크 분리 결과</h3>
        <p className="hint">펜 획 사이에 {detail.chunk_rules.idle_ms / 1000}초 이상 쉬고, 다음 획의 박스가 직전 획에서 정규화 거리 {detail.chunk_rules.box_gap}보다 멀면 새 청크입니다. 지운 획과 형광펜은 제외합니다. 박스는 전체 재생에서 표시됩니다.</p>
        <div className="geometry-chunk-list">{detail.chunks.map((chunk, number) => {
          const transcript = detail.helps.flatMap(item => item.transcriptions || []).find(item => item.chunk_id === chunk.id);
          return <button type="button" className={selectedChunkId === chunk.id ? 'selected' : ''} key={chunk.id} onClick={() => { setSelectedChunkId(chunk.id); setShowChunks(true); setReplay(detail.events.length); }}>
            <strong>청크 {number + 1} · 획 {chunk.stroke_ids.length}개</strong>
            <small>{time(chunk.started_at)} → {time(chunk.ended_at)}</small>
            <small>{number === 0 ? '첫 유효 펜 획' : `이전 청크에서 ${((chunk.gap_ms || 0) / 1000).toFixed(1)}초 · 거리 ${(chunk.box_distance || 0).toFixed(3)}`}</small>
            {transcript && <small>전사: {transcript.text || '읽지 못함'}{transcript.uncertain ? ' (불확실)' : ''}</small>}
          </button>;
        })}{!detail.chunks.length && <p className="empty">남아 있는 펜 획이 없어 청크가 없습니다.</p>}</div>
        <h3>도움 이력</h3>{detail.helps.map(item => <div className="geometry-log" key={item.id}><strong>{scaffoldLabel[item.kind]} · {time(item.provided_at)}</strong><MathText value={item.message} />{item.current_step_id && <p>판단 단계: {item.current_step_id} · 선택 힌트: {item.selected_hint_id || "없음"}{item.hint_step_id ? ` (연결 단계 ${item.hint_step_id})` : ""}</p>}{item.image_url && <GeometryImage assetId={item.image_url} alt="제공된 이미지 스캐폴딩" />}</div>)}{!detail.helps.length && <p className="empty">도움 기록이 없습니다.</p>}
        <h3>작성·지우기 시간</h3><div className="geometry-event-list">{detail.events.map(item => <p key={item.id}>{time(item.started_at)} → {time(item.ended_at)} · {item.type === 'stroke' ? `획 (기록 좌표 ${item.points.length}개)` : '지우기'}</p>)}</div>
      </> : <p className="empty">왼쪽에서 학생의 문제 기록을 선택하세요.</p>}</section>
    </div>
  </main>;
}
