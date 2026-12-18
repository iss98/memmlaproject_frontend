import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { api, downloadMccbaExample, mccbaAudioBlob, mccbaImageBlob, post } from './client';
import { MathText } from './MathText';
import { ChoiceList, DataBoard, EditorNavigation, SearchSelect } from './AdminUI';

type ProblemItem = { id: string; title: string; status: string };
type ProblemRecord = { id: string; title: string; schema: { problem_id: string; title: string; stem: string; stem_math?: string; hints: string[] }; image_path?: string; created_at: string };
type AssignmentGroup = { id: string; name: string; enabled: boolean; problem_ids: string[] };
type Segment = { id: string; text: string; source: 'realtime' | 'manual' | 'file_recovery' };
type Question = { id: string; order: number; factor: string; text: string; status: string; followup_count: number };
type Turn = { id: string; question_id: string; role: 'assistant' | 'student'; text: string; kind: string };
type Rating = { factor: string; factor_score: number | null; coverage: string };
type VoiceCheckResult = { expected_text: string; transcript: string; normalized_match: boolean; completed_at: string };
type GenerationStep = { step: string; provider: string; model?: string; llm_called: boolean; duration_ms: number; created_at: string; grounded?: boolean; evidence_segment_id?: string; evidence_quote?: string };
type Session = { id: string; problem_id: string; state: string; execution_mode: string; started_at?: string; deadline_at?: string; problem?: { title: string; stem: string; stem_math?: string }; audio_check?: VoiceCheckResult; audio_available?: boolean; transcript_segments: Segment[]; questions: Question[]; interview_turns: Turn[]; current_question_index: number; factor_ratings: Rating[]; item_ratings: Array<{ question_id: string; score: number | null; reason: string }>; interview_generation_history?: GenerationStep[] };
type Hint = { number: number; text: string; clicked_at: string; seconds_from_start: number };
type ResultData = { students: Array<{ id: string; name: string }>; sessions: Array<Session & { student_id: string; group_id: string; finished_at?: string }>; hint_events: Array<{ id: string; session_id: string; student_id: string; problem_id: string; hint_number: number; clicked_at: string; seconds_from_start?: number }> };

const factorNames: Record<string, string> = { planning: '계획', monitoring: '점검', debugging: '수정 전략', evaluation: '평가', declarative_knowledge: '선언적 지식', procedural_knowledge: '절차적 지식', conditional_knowledge: '조건적 지식' };
const statusNames: Record<string, string> = { not_started: '시작 전', audio_check: '목소리 테스트 완료', recording: '풀이 중', transcript_ready: '풀이 완료', questions_ready: '대화 준비', interviewing: '대화 중', interview_done: '대화 완료', results_ready: '완료' };
const errorText = (error: unknown) => (error as Error).message || '요청에 실패했습니다.';
const localTime = (value?: string) => value ? new Date(value).toLocaleString('ko-KR') : '기록 없음';
const path = (id: string, suffix = '') => `/mccba/problems/${encodeURIComponent(id)}${suffix}`;

function ProblemImage({ problemId }: { problemId: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true; let objectUrl = '';
    void mccbaImageBlob(problemId).then(blob => { objectUrl = URL.createObjectURL(blob); if (alive) setUrl(objectUrl); else URL.revokeObjectURL(objectUrl); }).catch(() => setUrl(''));
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [problemId]);
  return url ? <img className="mccba-problem-image" src={url} alt="문제 그림" /> : null;
}

function LocalAudio({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [blob]);
  return url ? <audio controls src={url} aria-label="방금 녹음한 음성" /> : null;
}

function StoredAudio({ sessionId, available }: { sessionId: string; available?: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!available) return <p className="hint">저장된 녹음이 없습니다.</p>;
  async function load() {
    setBusy(true); setError('');
    try { setUrl(URL.createObjectURL(await mccbaAudioBlob(sessionId))); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return <div className="mccba-audio">{!url && <button className="secondary" disabled={busy} onClick={() => void load()}>{busy ? '녹음을 불러오는 중…' : '녹음 듣기'}</button>}{url && <audio controls src={url} aria-label="저장된 문제 풀이 녹음" />}{error && <p className="error" role="alert">{error}</p>}</div>;
}

function InterviewWorkspace({ session, problemId, answer, busy, setAnswer, submitAnswer }: {
  session: Session; problemId: string; answer: string; busy: boolean;
  setAnswer: (value: string) => void; submitAnswer: (event: FormEvent) => void;
}) {
  const conversation = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const pane = conversation.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [session.interview_turns.length, busy]);
  return <div className="mccba-interview-workspace">
    <aside className="mccba-interview-reference" aria-label="풀이한 문제와 내 풀이 기록">
      <section className="panel mccba-reference-problem" aria-labelledby="mccba-reference-heading">
        <h2 id="mccba-reference-heading">풀이한 문제</h2>
        <div className="mccba-reference-scroll"><div className="mccba-stem"><MathText value={session.problem?.stem_math || session.problem?.stem || ''} /></div><ProblemImage problemId={problemId} /></div>
      </section>
      <section className="panel mccba-reference-transcript" aria-labelledby="mccba-transcript-heading">
        <h2 id="mccba-transcript-heading">내 풀이 전사</h2>
        <p className="hint">문제를 풀며 말한 내용입니다. 그때의 생각을 떠올리는 데 참고하세요.</p>
        <div className="mccba-reference-scroll">{session.transcript_segments.length
          ? session.transcript_segments.map(item => <p className="mccba-transcript-segment" key={item.id}><MathText value={item.text} /></p>)
          : <p className="hint">저장된 전사가 없습니다.</p>}</div>
        <StoredAudio sessionId={session.id} available={session.audio_available} />
      </section>
    </aside>
    <section className="panel mccba-interview" aria-labelledby="mccba-interview-heading">
      <header className="mccba-interview-heading"><h2 id="mccba-interview-heading">회고 대화</h2><span>질문 {session.current_question_index + 1} / {session.questions.length}</span></header>
      <div className="mccba-turns mccba-conversation" ref={conversation} role="log" aria-label="회고 대화 내용" aria-live="polite" aria-relevant="additions text">{session.interview_turns.map(turn => <p className={turn.role === 'student' ? 'student' : 'assistant'} key={turn.id}><strong>{turn.role === 'student' ? '나' : '질문'}</strong><MathText value={turn.text} /></p>)}</div>
      <form onSubmit={submitAnswer}><label>답변<textarea required rows={4} value={answer} disabled={busy} onChange={e => setAnswer(e.target.value)} /></label><div className="mccba-interview-submit"><button className="primary" disabled={busy || !answer.trim()}>{busy ? '답변을 확인하는 중…' : '답변 보내기'}</button>{busy && <span className="hint" role="status">다음 질문을 준비하고 있습니다.</span>}</div></form>
    </section>
  </div>;
}

export function MccbaEditor({ back, isAdmin }: { back: () => void; isAdmin: boolean }) {
  const [tab, setTab] = useState<'problems' | 'upload' | 'groups'>('problems');
  const [selectedProblem, setSelectedProblem] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [assignedProblemIds, setAssignedProblemIds] = useState<string[]>([]);
  const [assignmentFilter, setAssignmentFilter] = useState('');
  const [problems, setProblems] = useState<ProblemRecord[]>([]);
  const [groups, setGroups] = useState<AssignmentGroup[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = useCallback(() => api<ProblemRecord[]>('/mccba/editor').then(setProblems), []);
  const refreshGroups = useCallback(() => api<AssignmentGroup[]>('/mccba/groups').then(setGroups), []);
  useEffect(() => { void refresh().catch(e => setError(errorText(e))); }, [refresh]);
  useEffect(() => { if (tab === 'groups') void refreshGroups().catch(e => setError(errorText(e))); }, [refreshGroups, tab]);
  async function upload(file: File) {
    setBusy(true); setError(''); setNotice('');
    try {
      const form = new FormData(); form.append('file', file);
      const result = await api<ProblemRecord>('/mccba/problems/import', { method: 'POST', body: form });
      await refresh(); setNotice(`${result.title} 문제를 등록했습니다.`); setTab('problems');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function uploadImage(problemId: string, file: File) {
    setBusy(true); setError(''); setNotice('');
    try {
      const form = new FormData(); form.append('file', file);
      await api(path(problemId, '/image'), { method: 'POST', body: form });
      await refresh(); setNotice('문제 그림을 저장했습니다.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function example() {
    setError('');
    try {
      const blob = await downloadMccbaExample();
      const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = 'mccba_problem_example.json'; link.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError(errorText(e)); }
  }
  async function assign(group: AssignmentGroup) {
    if (group.enabled && !window.confirm(`${group.name} 그룹의 MCCBA 배정을 해제할까요? 진행 중인 학생은 이어할 수 없게 됩니다.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/mccba/groups/${encodeURIComponent(group.id)}/assignment`, { method: 'PUT', body: JSON.stringify({ enabled: !group.enabled }) });
      await refreshGroups(); setNotice(`${group.name} 그룹의 MCCBA 배정을 ${group.enabled ? '해제' : '설정'}했습니다.`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  function editAssignment(group: AssignmentGroup) {
    setSelectedGroup(group.id); setAssignedProblemIds([...group.problem_ids]); setError(''); setNotice('');
  }
  async function saveAssignment(event: FormEvent) {
    event.preventDefault();
    if (!selectedGroup) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/mccba/groups/${encodeURIComponent(selectedGroup)}/problems`, { method: 'PUT', body: JSON.stringify({ problem_ids: assignedProblemIds }) });
      await refreshGroups(); setSelectedGroup(''); setNotice(`${assignedProblemIds.length}개 문제의 그룹 배정을 저장했습니다.`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const selected = problems.find(item => item.id === selectedProblem);
  const assignmentGroup = groups.find(group => group.id === selectedGroup);
  return <main className="page mccba-page management-page"><button className="back" disabled={busy} onClick={back}>← 실험 선택으로</button>
    <div className="page-intro compact"><p className="section-label">MCCBA 데이터 관리</p><h1>문제와 참여 그룹</h1><p>문제를 검색하고 필요한 그룹의 배정을 관리합니다.</p></div>
    <nav className="tabs" aria-label="MCCBA 관리"><button disabled={busy} className={tab === 'problems' ? 'active' : ''} onClick={() => setTab('problems')}>문제 게시판</button><button disabled={busy} className={tab === 'upload' ? 'active' : ''} onClick={() => setTab('upload')}>문제 등록</button><button disabled={busy} className={tab === 'groups' ? 'active' : ''} onClick={() => setTab('groups')}>그룹별 문제 배정</button></nav>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="success" role="status">{notice}</p>}
    {tab === 'upload' && <section className="panel mccba-editor-panel"><h2>문제 추가</h2><p className="hint">schema_version 1.2.0 구조를 사용합니다. problem_id는 문제마다 달라야 하며 힌트는 정확히 4개가 필요합니다.</p>
      <div className="mccba-actions"><button className="secondary" onClick={() => void example()}>예시 데이터 구조 다운받기</button><label className="mccba-file">JSON 파일 업로드<input type="file" accept=".json,application/json" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); e.currentTarget.value = ''; }} /></label></div>
    </section>}
    {tab === 'problems' && (selected ? <><EditorNavigation editing={false} title="문제 상세" onList={() => setSelectedProblem('')} /><section className="panel"><h2>{selected.title}</h2><p className="hint">{selected.id} · 등록 {localTime(selected.created_at)}</p><div className="mccba-stem"><MathText value={selected.schema.stem_math || selected.schema.stem} /></div>{selected.image_path && <ProblemImage key={selected.image_path} problemId={selected.id} />}<label>문제 그림 {selected.image_path ? '교체' : '추가'} (PNG/JPG/WebP)<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void uploadImage(selected.id, file); e.currentTarget.value = ''; }} /></label></section></>
      : <DataBoard title="MCCBA 문제 게시판" items={problems} rowKey={item => item.id} searchText={item => `${item.title} ${item.id} ${item.schema.stem}`} actions={<button className="primary" onClick={() => setTab('upload')}>문제 등록</button>} columns={[
        { label: '문제', render: item => <button className="board-title-button" onClick={() => setSelectedProblem(item.id)}>{item.title}</button> }, { label: '문제 ID', render: item => <span className="board-clamp">{item.id}</span> },
        { label: '그림', render: item => item.image_path ? '등록됨' : '없음' }, { label: '등록일', render: item => localTime(item.created_at) }, { label: '관리', render: item => <button className="text-button" onClick={() => setSelectedProblem(item.id)}>상세·이미지</button> },
      ]} />)}
    {tab === 'groups' && (assignmentGroup ? <>
      <EditorNavigation editing title="그룹별 문제 배정" onList={() => { if (!busy) setSelectedGroup(''); }} />
      <section className="panel mccba-editor-panel"><h2>{assignmentGroup.name} · 문제 배정</h2>
        <p className="hint">선택한 문제만 이 그룹의 학생에게 표시됩니다. 선택하지 않은 문제의 기존 풀이 기록은 보존됩니다.</p>
        {!assignmentGroup.enabled && <p className="hint">이 그룹은 MCCBA 미참여 상태입니다. 문제 배정을 저장한 뒤 관리자가 MCCBA 참여를 설정해야 학생이 문제를 볼 수 있습니다.</p>}
        <form onSubmit={saveAssignment}>
          <ChoiceList label="배정할 MCCBA 문제" options={problems.map(item => ({ value: item.id, label: item.title, detail: `${item.id} · ${item.schema.stem}` }))} selected={assignedProblemIds} disabled={busy} onToggle={id => setAssignedProblemIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])} />
          <p className="hint">배정을 해제한 문제는 진행 중인 학생도 이어할 수 없습니다. 다시 배정하면 기존 풀이를 이어갑니다.</p>
          <div className="mccba-actions"><button className="primary" disabled={busy}>{busy ? '저장 중…' : '문제 배정 저장'}</button><button type="button" className="secondary" disabled={busy || !assignedProblemIds.length} onClick={() => setAssignedProblemIds([])}>전체 선택 해제</button><button type="button" className="text-button" disabled={busy} onClick={() => setSelectedGroup('')}>취소</button></div>
        </form>
      </section>
    </> : <><p className="hint">MCCBA 참여 그룹의 학생에게는 해당 그룹에 배정한 문제만 표시됩니다. 문제를 배정하지 않은 그룹에는 문제가 표시되지 않습니다.</p>
      <DataBoard title="MCCBA 그룹별 문제 배정" items={groups.filter(group => !assignmentFilter || (assignmentFilter === 'assigned' ? group.problem_ids.length > 0 : assignmentFilter === 'unassigned' ? group.problem_ids.length === 0 : group.enabled === (assignmentFilter === 'enabled')))} rowKey={group => group.id} searchText={group => `${group.name} ${group.problem_ids.map(id => problems.find(item => item.id === id)?.title || id).join(' ')}`} filterKey={assignmentFilter} filters={<label>배정·참여 상태<select value={assignmentFilter} onChange={e => setAssignmentFilter(e.target.value)}><option value="">전체 상태</option><option value="assigned">문제 배정됨</option><option value="unassigned">문제 미배정</option><option value="enabled">MCCBA 참여</option><option value="disabled">MCCBA 미참여</option></select></label>} columns={[
        { label: '그룹', render: group => <button className="board-title-button" disabled={busy} onClick={() => editAssignment(group)}>{group.name}</button> },
        { label: 'MCCBA 참여', render: group => <span className={`status-pill ${group.enabled ? 'complete' : ''}`}>{group.enabled ? '참여' : '미참여'}</span> },
        { label: '배정 문제', render: group => <span className="board-clamp">{group.problem_ids.length ? `${group.problem_ids.length}개 · ${group.problem_ids.map(id => problems.find(item => item.id === id)?.title || id).join(', ')}` : '미배정'}</span> },
        { label: '관리', render: group => <><button className="text-button" disabled={busy} onClick={() => editAssignment(group)}>문제 배정</button>{isAdmin && <button className="text-button" disabled={busy} onClick={() => void assign(group)}>{group.enabled ? '참여 해제' : 'MCCBA 참여 설정'}</button>}</> },
      ]} />
    </>)}
  </main>;
}

export function MccbaSelect({ back, open }: { back: () => void; open: (id: string) => void }) {
  const [items, setItems] = useState<ProblemItem[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { void api<ProblemItem[]>('/mccba/my').then(setItems).catch(e => setError(errorText(e))); }, []);
  return <main className="page mccba-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">문제풀이대화</p><h1>문제를 선택하세요</h1><p>각 문제는 15분 동안 음성으로 생각을 말하며 풀고, 이후 풀이에 관한 대화를 진행합니다.</p></div>
    {error && <p className="error" role="alert">{error}</p>}<section className="panel">{items.map(item => <div className="list-row mccba-select-row" key={item.id}><div><strong>{item.title}</strong><small>{statusNames[item.status] || item.status}</small></div><button className="secondary" onClick={() => open(item.id)}>{item.status === 'not_started' ? '시작하기' : '이어하기'}</button></div>)}{!items.length && !error && <p className="empty">배정된 문제가 아직 없습니다.</p>}</section>
  </main>;
}

function VoiceCheck({ problemId, onComplete }: { problemId: string; onComplete: (session: Session) => void }) {
  const expected = '안녕하세요? 오늘 날씨가 참 좋습니다.';
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<Blob | null>(null);
  const [result, setResult] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timeout = useRef<number | null>(null);
  useEffect(() => () => { if (timeout.current) window.clearTimeout(timeout.current); if (recorder.current?.state === 'recording') recorder.current.stop(); stream.current?.getTracks().forEach(track => track.stop()); }, []);
  async function start() {
    setError(''); setClip(null); setResult(null); setBusy(true);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.current = media;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const device = new MediaRecorder(media, { mimeType: mime }); recorder.current = device; chunks.current = [];
      device.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data); };
      device.onstop = () => { setClip(new Blob(chunks.current, { type: mime })); media.getTracks().forEach(track => track.stop()); setRecording(false); };
      device.start(1000); setRecording(true);
      timeout.current = window.setTimeout(() => { if (device.state === 'recording') device.stop(); }, 20000);
    } catch (e) { stream.current?.getTracks().forEach(track => track.stop()); setError(errorText(e)); }
    finally { setBusy(false); }
  }
  function stop() {
    if (timeout.current) window.clearTimeout(timeout.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }
  async function check() {
    if (!clip) return;
    setBusy(true); setError('');
    try {
      const form = new FormData(); form.append('file', clip, 'voice-check.webm');
      setResult(await api<Session>(path(problemId, '/audio-check'), { method: 'POST', body: form }));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return <section className="panel mccba-voice-check"><p className="section-label">시작 전 확인</p><h2>목소리 입력 테스트</h2>
    <p>아래 문장을 읽고 녹음을 들어 본 뒤, 전사된 문장을 확인해 주세요. 이 테스트는 본 문제의 15분 시간과 풀이 기록에 포함되지 않습니다.</p>
    <blockquote>“{expected}”</blockquote>
    <div className="mccba-actions">{!recording ? <button className="primary" disabled={busy} onClick={() => void start()}>{clip ? '다시 녹음하기' : '목소리 녹음 시작'}</button> : <button className="secondary" onClick={stop}>입력 중지</button>}</div>
    {recording && <p className="mccba-recording" role="status">● 목소리를 녹음하고 있습니다.</p>}
    {clip && <div className="mccba-voice-result"><strong>내 목소리 들어보기</strong><LocalAudio blob={clip} /><button className="secondary" disabled={busy} onClick={() => void check()}>{busy ? '전사 중…' : '전사 결과 확인'}</button></div>}
    {result?.audio_check && <div className="mccba-voice-result" aria-live="polite"><strong>전사된 문장</strong><p><MathText value={result.audio_check.transcript} /></p><p className="hint">{result.audio_check.normalized_match ? '예시 문장과 일치합니다.' : '예시 문장과 다릅니다. 잘 들렸는지 확인하고 필요하면 다시 녹음하세요.'}</p><button className="primary" onClick={() => onComplete(result)}>결과 확인하고 문제 준비하기</button></div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}

async function connectTranscription(id: string, stream: MediaStream, onSegment: (segment: Segment) => void): Promise<{ stop: () => Promise<void> }> {
  const token = await api<{ value: string }>(path(id, '/transcription-token'), { method: 'POST' });
  if (!token.value) throw new Error('실시간 전사 키가 없습니다.');
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel('oai-events');
  stream.getAudioTracks().forEach(track => peer.addTrack(track, stream));
  let resolveCommitted: (() => void) | null = null;
  channel.addEventListener('message', event => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === 'conversation.item.input_audio_transcription.completed' && payload.transcript?.trim()) {
        onSegment({ id: payload.item_id || crypto.randomUUID(), text: payload.transcript.trim(), source: 'realtime' });
        resolveCommitted?.(); resolveCommitted = null;
      }
    } catch { /* Ignore unrelated realtime events. */ }
  });
  try {
    const offer = await peer.createOffer(); await peer.setLocalDescription(offer);
    const response = await fetch('https://api.openai.com/v1/realtime/calls', { method: 'POST', body: offer.sdp, headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': 'application/sdp' } });
    if (!response.ok) throw new Error('실시간 전사 연결에 실패했습니다.');
    await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() });
  } catch (error) { peer.close(); throw error; }
  return { stop: async () => {
    if (channel.readyState === 'open') {
      const completed = new Promise<void>(resolve => { resolveCommitted = resolve; });
      channel.send(JSON.stringify({ type: 'input_audio_buffer.commit' }));
      await Promise.race([completed, new Promise<void>(resolve => window.setTimeout(resolve, 5000))]);
    }
    channel.close(); peer.close();
  } };
}

export function MccbaStudent({ id, back }: { id: string; back: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [connected, setConnected] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [hints, setHints] = useState<Hint[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [manualTranscript, setManualTranscript] = useState('');
  const [answer, setAnswer] = useState('');
  const [clock, setClock] = useState(Date.now());
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const realtime = useRef<{ stop: () => Promise<void> } | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stopping = useRef(false);
  useEffect(() => { void api<Session>(path(id, '/session')).then(value => { setSession(value); setSegments(value.transcript_segments || []); }).catch(e => { if (!String(e.message).includes('404') && !String(e.message).includes('기록이 없습니다')) setError(errorText(e)); }).finally(() => setLoadingSession(false)); }, [id]);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => () => { stream.current?.getTracks().forEach(track => track.stop()); recorder.current?.state === 'recording' && recorder.current.stop(); void realtime.current?.stop(); }, []);
  const remaining = session?.deadline_at ? Math.max(0, Math.ceil((new Date(session.deadline_at).getTime() - clock) / 1000)) : 900;
  const clockText = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const stopRecording = useCallback(async () => {
    if (stopping.current) return;
    stopping.current = true;
    setBusy(true);
    const device = recorder.current;
    const stopped = new Promise<void>(resolve => {
      if (!device || device.state !== 'recording') { resolve(); return; }
      const original = device.onstop;
      device.onstop = event => { original?.call(device, event); resolve(); };
      device.stop();
    });
    setConnected(false);
    await realtime.current?.stop().catch(() => undefined);
    await stopped;
    stream.current?.getTracks().forEach(track => track.stop());
    setRecorded(true);
    setBusy(false);
  }, []);
  useEffect(() => { if (session?.state === 'recording' && remaining === 0 && connected) void stopRecording(); }, [session?.state, remaining, connected, stopRecording]);
  async function startRecording() {
    setBusy(true); setError(''); setNote('마이크를 연결하는 중입니다.'); stopping.current = false;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.current = media;
      const preferred = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const device = new MediaRecorder(media, { mimeType: preferred });
      chunks.current = []; device.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data); };
      device.onstop = () => setAudioBlob(new Blob(chunks.current, { type: preferred }));
      recorder.current = device;
      device.start(1000);
      const current = await post<Session>(path(id, '/recording/start'), {});
      if (current.state !== 'recording') { device.stop(); media.getTracks().forEach(track => track.stop()); setSession(current); return; }
      setSession(current); setConnected(true); setRecorded(false); setNote('음성 녹음이 연결되었습니다. 문제를 풀면서 생각을 소리 내어 말해 주세요.');
      try { realtime.current = await connectTranscription(id, media, segment => setSegments(value => [...value, segment])); setNote('음성 녹음과 실시간 전사가 연결되었습니다.'); }
      catch { setNote('음성 녹음이 연결되었습니다. 전사가 안 되면 종료 후 전사문을 입력해 주세요.'); }
    } catch (e) { if (recorder.current?.state === 'recording') recorder.current.stop(); stream.current?.getTracks().forEach(track => track.stop()); setError(errorText(e)); setNote(''); }
    finally { setBusy(false); }
  }
  async function reveal(number: number) {
    setError('');
    try { const hint = await post<Hint>(path(id, `/hints/${number}`), {}); setHints(value => [...value, hint]); }
    catch (e) { setError(errorText(e)); }
  }
  async function finalize() {
    setBusy(true); setError('');
    try {
      if (audioBlob?.size) { const form = new FormData(); form.append('file', audioBlob, 'think-aloud.webm'); await api(path(id, '/audio'), { method: 'POST', body: form }); }
      let finalSegments = segments;
      if (!finalSegments.length && manualTranscript.trim()) finalSegments = [{ id: crypto.randomUUID(), text: manualTranscript.trim(), source: 'manual' }];
      if (finalSegments.length) await post(path(id, '/transcript'), finalSegments);
      else { const recovered = await post<{ transcript_segments: Segment[] }>(path(id, '/transcription/recover'), {}); finalSegments = recovered.transcript_segments; }
      const updated = await post<Session>(path(id, '/recording/complete'), {}); setSession(updated); setSegments(finalSegments); setRecorded(false);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function advance(suffix: string) {
    setBusy(true); setError('');
    try { setSession(await post<Session>(path(id, suffix), {})); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function submitAnswer(event: FormEvent) {
    event.preventDefault(); if (!session) return;
    const question = session.questions[session.current_question_index];
    setBusy(true); setError('');
    try { setSession(await post<Session>(path(id, '/interview/answers'), { question_id: question.id, text: answer })); setAnswer(''); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const activeQuestion = session?.questions[session.current_question_index];
  const interviewing = session?.state === 'interviewing';
  return <main className={`page mccba-page ${interviewing ? 'mccba-interview-page' : ''}`}><button className="back" disabled={busy} onClick={back}>← 문제 목록으로</button>
    <div className="page-intro compact"><p className="section-label">문제풀이대화</p><h1>{session?.problem?.title || '문제 풀이 준비'}</h1><p>{interviewing ? '내 풀이를 보며 그때의 생각과 판단을 이야기해 주세요.' : '녹음과 풀이 내용을 저장한 뒤 회고 대화를 진행합니다.'}</p></div>
    {error && <p className="error" role="alert">{error}</p>}{note && <p className="success" role="status">{note}</p>}
    {loadingSession && <section className="panel">진행 기록을 불러오는 중…</section>}
    {!loadingSession && !session && <VoiceCheck problemId={id} onComplete={setSession} />}
    {session && ['audio_check', 'recording'].includes(session.state) && !connected && !recorded && <section className="panel mccba-start"><h2>본 문제 녹음 연결</h2><p>목소리 테스트를 마쳤습니다. 마이크가 연결되면 문제를 보여 주고 15분 풀이 시간이 시작됩니다. 재접속했다면 처음 시작한 시각을 기준으로 남은 시간이 계산됩니다.</p>{session.audio_check && <p className="hint">테스트 전사: <MathText value={session.audio_check.transcript} /></p>}<button className="primary" disabled={busy || (session.state === 'recording' && remaining === 0)} onClick={() => void startRecording()}>{busy ? '연결 중…' : '마이크 연결하고 문제 보기'}</button>{session.state === 'recording' && remaining === 0 && <button className="secondary" onClick={() => setRecorded(true)}>풀이 시간 종료 · 기록 확정</button>}</section>}
    {session?.state === 'recording' && connected && <><div className="mccba-solve-head"><span className="mccba-recording">● 녹음 중</span><strong>남은 시간 {clockText}</strong></div><section className="panel mccba-problem"><h2><MathText value={session.problem?.title || ''} /></h2><div className="mccba-stem"><MathText value={session.problem?.stem_math || session.problem?.stem || ''} /></div><ProblemImage problemId={id} /><div className="mccba-hint-buttons">{[1, 2, 3, 4].map(number => <button key={number} className="secondary" disabled={remaining === 0} onClick={() => void reveal(number)}>힌트 {number} 보기</button>)}</div>{hints.map((hint, index) => <div className="mccba-hint" key={`${hint.number}-${index}`}><strong>힌트 {hint.number} · {Math.floor(hint.seconds_from_start / 60)}분 {Math.floor(hint.seconds_from_start % 60)}초</strong><div><MathText value={hint.text} /></div></div>)}</section><section className="panel"><h2>음성 풀이 기록</h2><p className="hint">녹음된 음성은 완료 후 저장됩니다. 생각나는 내용을 소리 내어 말해 주세요.</p>{segments.length > 0 && <div className="mccba-transcript"><strong>전사된 내용</strong>{segments.map(item => <p key={item.id}><MathText value={item.text} /></p>)}</div>}<button className="primary" onClick={() => void stopRecording()}>풀이 완료</button></section></>}
    {session?.state === 'recording' && recorded && <section className="panel"><h2>풀이 기록 확정</h2><p>음성 녹음을 저장하고 전사문을 확정합니다.</p>{audioBlob && <div className="mccba-audio"><strong>방금 녹음한 음성</strong><LocalAudio blob={audioBlob} /></div>}{segments.length > 0 ? <div className="mccba-transcript"><strong>실시간 전사 {segments.length}개 구간</strong>{segments.map(item => <p key={item.id}><MathText value={item.text} /></p>)}</div> : <label>전사문 직접 입력<textarea rows={7} value={manualTranscript} onChange={e => setManualTranscript(e.target.value)} placeholder="녹음에서 말한 풀이 내용을 가능한 그대로 입력하세요." /></label>}<button className="primary" disabled={busy || (!audioBlob && !segments.length && !manualTranscript.trim())} onClick={() => void finalize()}>{busy ? '저장 중…' : '녹음과 전사 확정하기'}</button></section>}
    {session && !['audio_check', 'recording', 'interviewing'].includes(session.state) && <section className="panel"><h2>저장된 풀이 기록</h2><StoredAudio sessionId={session.id} available={session.audio_available} /><h3>풀이 전사</h3>{session.transcript_segments?.length ? <div className="mccba-transcript">{session.transcript_segments.map(item => <p key={item.id}><MathText value={item.text} /></p>)}</div> : <p className="hint">저장된 전사가 없습니다.</p>}</section>}
    {session?.state === 'transcript_ready' && <section className="panel"><h2>풀이를 마쳤습니다</h2><p>이제 방금 풀이한 과정을 되짚는 질문을 준비합니다.</p><button className="primary" disabled={busy} onClick={() => void advance('/interview/prepare')}>{busy ? '준비 중…' : '회고 질문 준비하기'}</button></section>}
    {session?.state === 'questions_ready' && <section className="panel"><h2>회고 대화 준비 완료</h2><p>풀이 중 생각과 판단을 묻는 7개 질문에 답해 주세요.</p><button className="primary" disabled={busy} onClick={() => void advance('/interview/start')}>대화 시작하기</button></section>}
    {interviewing && session && activeQuestion && <InterviewWorkspace session={session} problemId={id} answer={answer} busy={busy} setAnswer={setAnswer} submitAnswer={submitAnswer} />}
    {session?.state === 'interview_done' && <section className="panel"><h2>대화를 마쳤습니다</h2><p>대화와 풀이 전사를 바탕으로 영역별 결과를 정리합니다.</p><button className="primary" disabled={busy} onClick={() => void advance('/interview/rate')}>{busy ? '정리 중…' : '결과 보기'}</button></section>}
    {session?.state === 'results_ready' && <section className="panel"><h2>문제풀이대화 완료</h2>{session.execution_mode === 'demo' && <p className="hint">현재 결과는 데모 규칙으로 생성되었습니다.</p>}<div className="mccba-ratings">{session.factor_ratings.map(item => <div key={item.factor}><strong>{factorNames[item.factor]}</strong><span>{item.factor_score === null ? '평정 불가' : `${item.factor_score} / 5`}</span></div>)}</div></section>}
  </main>;
}

export function MccbaResults({ groupId, groupName, back }: { groupId: string; groupName?: string; back: () => void }) {
  const [data, setData] = useState<ResultData | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [studentFilter, setStudentFilter] = useState('');
  const [problemFilter, setProblemFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  useEffect(() => {
    let active = true; setData(null); setSelected(''); setStudentFilter(''); setProblemFilter(''); setStateFilter('');
    void api<ResultData>(`/mccba/groups/${encodeURIComponent(groupId)}/results`).then(value => { if (active) setData(value); }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [groupId]);
  const session = data?.sessions.find(item => item.id === selected);
  const student = (id: string) => data?.students.find(item => item.id === id)?.name || id;
  const problems = [...new Map(data?.sessions.map(item => [item.problem_id, { value: item.problem_id, label: item.problem?.title || item.problem_id }])).values()];
  const records = data?.sessions.filter(item => (!studentFilter || item.student_id === studentFilter) && (!problemFilter || item.problem_id === problemFilter) && (!stateFilter || item.state === stateFilter)) || [];
  return <main className="page mccba-page management-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">MCCBA 결과{groupName ? ` · ${groupName}` : ''}</p><h1>학생별 문제풀이대화 기록</h1><p>학생·문제·진행 상태로 기록을 찾은 뒤 상세 내용을 확인합니다.</p></div>{error && <p className="error" role="alert">{error}</p>}
    {!data && !error && <p>진행 기록을 불러오는 중…</p>}
    {data && <DataBoard title="MCCBA 진행 기록" items={records} rowKey={item => item.id} searchText={item => `${student(item.student_id)} ${item.problem?.title || item.problem_id} ${statusNames[item.state] || item.state}`} filterKey={`${studentFilter}:${problemFilter}:${stateFilter}`} filters={<>
      <SearchSelect label="학생" value={studentFilter} placeholder="전체 학생" onChange={value => { setStudentFilter(value); setSelected(''); }} options={data.students.map(item => ({ value: item.id, label: item.name }))} />
      <SearchSelect label="문제" value={problemFilter} placeholder="전체 문제" onChange={value => { setProblemFilter(value); setSelected(''); }} options={problems} />
      <label>진행 상태<select value={stateFilter} onChange={e => { setStateFilter(e.target.value); setSelected(''); }}><option value="">전체 상태</option>{Object.entries(statusNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
    </>} columns={[
      { label: '학생', render: item => <strong>{student(item.student_id)}</strong> }, { label: '문제', render: item => <span className="board-clamp">{item.problem?.title || item.problem_id}</span> },
      { label: '진행', render: item => <span className={`status-pill ${item.state === 'results_ready' ? 'complete' : ''}`}>{statusNames[item.state] || item.state}</span> }, { label: '시작 시각', render: item => localTime(item.started_at) },
      { label: '기록', render: item => <button className="text-button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>상세 보기</button> },
    ]} />}
    {session && <section className="panel mccba-result-detail"><h2>{student(session.student_id)} · <MathText value={session.problem?.title || ''} /></h2><p>시작: {localTime(session.started_at)} · 풀이 종료: {localTime(session.finished_at)}</p><h3>문제</h3><div className="mccba-stem"><MathText value={session.problem?.stem_math || session.problem?.stem || ''} /></div><ProblemImage problemId={session.problem_id} /><h3>힌트 클릭</h3>{data?.hint_events.filter(item => item.session_id === session.id).sort((a, b) => a.clicked_at.localeCompare(b.clicked_at)).map(item => <p key={item.id}>힌트 {item.hint_number} · {localTime(item.clicked_at)}{item.seconds_from_start !== undefined && ` · 시작 후 ${Math.floor(item.seconds_from_start / 60)}분 ${Math.floor(item.seconds_from_start % 60)}초`}</p>)}{!data?.hint_events.some(item => item.session_id === session.id) && <p className="hint">클릭 기록 없음</p>}
      <h3>녹음</h3><StoredAudio key={session.id} sessionId={session.id} available={session.audio_available} />
      <h3>풀이 전사</h3>{session.transcript_segments?.map(item => <p key={item.id}><MathText value={item.text} /></p>)}{!session.transcript_segments?.length && <p className="hint">전사 기록 없음</p>}
      <h3>회고 대화</h3>{session.interview_turns?.map(item => <p key={item.id}><strong>{item.role === 'student' ? '학생' : '질문'} · </strong><MathText value={item.text} /></p>)}{!session.interview_turns?.length && <p className="hint">대화 기록 없음</p>}
      {!!session.interview_generation_history?.length && <details><summary>질문 생성·모델 실행 기록</summary>{session.interview_generation_history.map((item, index) => <div className="mccba-generation-record" key={index}><p>{({ prepare_interview: '회고 질문 준비', answer_sufficiency: '답변 확인', final_followup: '마지막 후속 질문', next_question_selection: '다음 질문 선택', rate_interview: '평정' } as Record<string, string>)[item.step] || item.step} · {item.llm_called ? `${item.provider} / ${item.model}` : '데모 규칙 · LLM 호출 없음'} · {(item.duration_ms / 1000).toFixed(2)}초</p>{item.evidence_quote && <p>근거 전사 ({item.evidence_segment_id}): <MathText value={item.evidence_quote} /></p>}{item.grounded === false && <p className="hint">풀이 전사에서 확인할 근거가 없어 인터뷰 답변을 바탕으로 질문했습니다.</p>}</div>)}</details>}
      <h3>평정</h3>{session.execution_mode === 'demo' && <p className="hint">데모 규칙 결과</p>}{session.factor_ratings?.map(item => <p key={item.factor}>{factorNames[item.factor]}: {item.factor_score === null ? '평정 불가' : `${item.factor_score} / 5`}</p>)}{!session.factor_ratings?.length && <p className="hint">평정 기록 없음</p>}
    </section>}
  </main>;
}
