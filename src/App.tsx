import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { api, auth, imageBlob, post, userEmail } from './client';

type Role = 'student' | 'teacher' | 'admin';
type User = { id: string; username: string; display_name: string; role: Role; group_id?: string; group_ids?: string[] };
type Group = { id: string; name: string; experiment_ids: string[] };
type Phase = { stem: string; image_url: string };
type StudySet = { id: string; name: string; phases: Phase[] };
type Subgroup = { id: string; name: string; group_id: string; set_id: string; student_ids: string[]; positions: Record<string, number>; ready: Record<string, boolean> };
type Message = { id: string; sender_id: string; sender_name: string; text: string; created_at: string };
type Roster = { groups: Group[]; users: User[]; sets: StudySet[]; subgroups: Subgroup[] };
type Home = { user: User; groups: Group[]; experiment_ids: string[] };
type ModelingState = { subgroup: Subgroup; study_set: StudySet; stage: number; ready: boolean; messages: Message[] };
type View = 'home' | 'admin' | 'results' | 'modeling' | 'logs';

const experiments = [
  { id: 'modeling', name: '수학적 모델링', description: '문제를 함께 읽고 대화하며 해결합니다.', active: true },
  { id: 'mccba', name: 'MCCBA', description: '추후 제공 예정', active: false },
  { id: 'geometry', name: '기하문제풀이', description: '추후 제공 예정', active: false },
];

function stageText(stage: number) {
  return stage >= 20 ? '완료' : `${Math.floor(stage / 5) + 1}번 문제 · ${stage % 5 + 1}단계`;
}

function ErrorLine({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

function ProtectedImage({ assetId, alt, className }: { assetId: string; alt: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true; let objectUrl = '';
    imageBlob(assetId).then(blob => { objectUrl = URL.createObjectURL(blob); if (active) setSrc(objectUrl); else URL.revokeObjectURL(objectUrl); }).catch(() => setSrc(''));
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [assetId]);
  return src ? <img className={className} src={src} alt={alt} /> : <p className="hint">이미지를 불러오는 중…</p>;
}

function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    try { await signInWithEmailAndPassword(auth, userEmail(username), password); }
    catch { setError('아이디 또는 비밀번호를 확인하세요.'); }
    finally { setBusy(false); }
  }

  return <div className="login-layout">
    <section className="login-art" aria-label="실험 플랫폼 소개">
      <div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" />
      <div className="art-content">
        <div className="symbol">∑</div>
        <p className="art-kicker">실험 통합 플랫폼</p>
        <h1>생각을 나누고,<br />과정을 기록합니다.</h1>
        <p>수학적 모델링 · MCCBA · 기하문제풀이</p>
      </div>
      <div className="art-foot">한 곳에서 이어지는 세 가지 실험</div>
    </section>
    <main className="login-form-area">
      <form className="login-form" onSubmit={submit}>
        <p className="form-mark">실험 통합 플랫폼</p>
        <h2>로그인</h2>
        <p className="muted">배정받은 계정으로 시작하세요.</p>
        <label>아이디<input autoComplete="username" required value={username} onChange={e => setUsername(e.target.value)} /></label>
        <label>비밀번호<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        <ErrorLine message={error} />
        <button className="primary full" disabled={busy}>{busy ? '로그인 중…' : '로그인'}</button>
      </form>
    </main>
  </div>;
}

function Header({ user, back }: { user: User; back?: () => void }) {
  return <header className="site-header">
    <div className="brand" onClick={back} role={back ? 'button' : undefined} tabIndex={back ? 0 : undefined} onKeyDown={e => { if (back && e.key === 'Enter') back(); }}><span className="brand-icon">∑</span> 실험 통합 플랫폼</div>
    <div className="header-actions"><span>{user.display_name} <small>{user.role === 'admin' ? '관리자' : user.role === 'teacher' ? '교사' : '학생'}</small></span><button className="text-button" onClick={() => signOut(auth)}>로그아웃</button></div>
  </header>;
}

function HomeView({ home, openAdmin, openModeling, openResults }: { home: Home; openAdmin: (role?: 'student' | 'teacher' | 'sets') => void; openModeling: () => void; openResults: (groupId: string) => void }) {
  const user = home.user;
  return <main className="page home-page">
    <div className="page-intro"><p className="section-label">실험 선택</p><h1>{user.display_name}님, 오늘의 실험을 시작하세요.</h1><p>참여할 실험을 선택하면 해당 활동으로 이동합니다.</p></div>
    {user.role === 'admin' && <div className="admin-strip"><div><strong>관리자 작업</strong><p>계정, GROUP, 소그룹과 실험 세트를 설정합니다.</p></div><div className="admin-strip-actions"><button className="secondary" onClick={() => openAdmin('student')}>학생 계정 만들기</button><button className="secondary" onClick={() => openAdmin('teacher')}>교사 계정 만들기</button><button className="text-button" onClick={() => openAdmin()}>전체 관리</button></div></div>}
    <section className="experiments" aria-label="실험 목록">{experiments.map(experiment => {
      const available = experiment.active && (user.role === 'admin' || home.experiment_ids.includes(experiment.id));
      return <article className={`experiment-card ${!available ? 'disabled' : ''}`} key={experiment.id}>
        <div className="experiment-mark">{experiment.id === 'modeling' ? 'ƒ(x)' : experiment.id === 'mccba' ? 'M' : '△'}</div>
        <div><h2>{experiment.name}</h2><p>{experiment.description}</p></div>
        <button disabled={!available} onClick={user.role === 'student' ? openModeling : user.role === 'admin' ? () => openAdmin('sets') : () => document.querySelector('.group-section')?.scrollIntoView({ behavior: 'smooth' })}>{available ? '들어가기' : experiment.active ? '배정되지 않음' : '준비 중'}</button>
      </article>;
    })}</section>
    {user.role !== 'student' && <section className="group-section"><div className="section-head"><h2>GROUP 결과</h2><p>{user.role === 'admin' ? '모든 GROUP의 학생별 진행 상황을 볼 수 있습니다.' : '연결된 GROUP의 학생별 진행 상황을 볼 수 있습니다.'}</p></div>
      <div className="group-grid">{home.groups.map(group => <button className="group-card" key={group.id} onClick={() => openResults(group.id)}><span>{group.name}</span><strong>결과 보기</strong></button>)}{home.groups.length === 0 && <p className="empty">표시할 GROUP이 없습니다.</p>}</div>
    </section>}
  </main>;
}

function AdminView({ back, initialRole }: { back: () => void; initialRole?: 'student' | 'teacher' | 'sets' }) {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [tab, setTab] = useState<'groups' | 'users' | 'sets' | 'subgroups'>(initialRole === 'sets' ? 'sets' : initialRole ? 'users' : 'groups');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupExperiments, setGroupExperiments] = useState(['modeling']);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'student' | 'teacher'>(initialRole === 'teacher' ? 'teacher' : 'student');
  const [userGroup, setUserGroup] = useState('');
  const [teacherGroups, setTeacherGroups] = useState<string[]>([]);
  const [setName, setSetName] = useState('');
  const [phases, setPhases] = useState<Phase[]>(Array.from({ length: 20 }, () => ({ stem: '', image_url: '' })));
  const [selectedQuestion, setSelectedQuestion] = useState(0);
  const [subgroupName, setSubgroupName] = useState('');
  const [subgroupGroup, setSubgroupGroup] = useState('');
  const [subgroupSet, setSubgroupSet] = useState('');
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);

  const refresh = useCallback(async () => setRoster(await api('/admin/roster')), []);
  useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);

  async function act(action: () => Promise<unknown>, success: string) {
    setError(''); setNotice(''); setBusy(true);
    try { await action(); await refresh(); setNotice(success); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function toggle(list: string[], value: string, setter: (values: string[]) => void) {
    setter(list.includes(value) ? list.filter(x => x !== value) : [...list, value]);
  }

  async function upload(index: number, file: File) {
    setError(''); setBusy(true);
    try { const form = new FormData(); form.append('file', file); const result = await api<{ url: string }>('/admin/uploads', { method: 'POST', body: form }); setPhases(current => current.map((p, i) => i === index ? { ...p, image_url: result.url } : p)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const groupStudents = roster?.users.filter(u => u.role === 'student' && u.group_id === subgroupGroup) || [];
  return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">관리자</p><h1>실험 운영</h1><p>계정과 GROUP, 문제 세트를 설정합니다.</p></div>
    <nav className="tabs" aria-label="관리 항목">{([['groups', 'GROUP'], ['users', '계정'], ['sets', '실험 세트'], ['subgroups', '소그룹']] as const).map(([key, title]) => <button className={tab === key ? 'active' : ''} key={key} onClick={() => { setTab(key); setError(''); setNotice(''); }}>{title}</button>)}</nav>
    <ErrorLine message={error} />{notice && <p className="success" role="status">{notice}</p>}
    {!roster ? <p>불러오는 중…</p> : <div className="admin-content">
      {tab === 'groups' && <><section className="panel"><h2>GROUP 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/groups', { name: groupName, experiment_ids: groupExperiments }), 'GROUP을 만들었습니다.').then(() => setGroupName('')); }}>
        <label>GROUP 이름<input required value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="예: 1학년 A반" /></label>
        <fieldset><legend>참여할 실험</legend>{experiments.map(exp => <label className="check" key={exp.id}><input type="checkbox" checked={groupExperiments.includes(exp.id)} onChange={() => toggle(groupExperiments, exp.id, setGroupExperiments)} />{exp.name}</label>)}</fieldset>
        <button className="primary" disabled={busy}>GROUP 만들기</button></form></section><section className="panel list-panel"><h2>등록된 GROUP</h2>{roster.groups.map(g => <div className="list-row" key={g.id}><strong>{g.name}</strong><small>{g.experiment_ids.map(id => experiments.find(e => e.id === id)?.name || id).join(', ')}</small></div>)}{roster.groups.length === 0 && <p className="empty">먼저 GROUP을 만들어 주세요.</p>}</section></>}
      {tab === 'users' && <><section className="panel"><h2>계정 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/users', { username, password, display_name: displayName, role, group_id: role === 'student' ? userGroup : null, group_ids: role === 'teacher' ? teacherGroups : [] }), '계정을 만들었습니다.').then(() => { setUsername(''); setPassword(''); setDisplayName(''); }); }}>
        <div className="role-choice"><label className="check"><input type="radio" checked={role === 'student'} onChange={() => setRole('student')} />학생</label><label className="check"><input type="radio" checked={role === 'teacher'} onChange={() => setRole('teacher')} />교사</label></div>
        <label>이름<input required value={displayName} onChange={e => setDisplayName(e.target.value)} /></label><label>아이디<input required minLength={3} value={username} onChange={e => setUsername(e.target.value)} placeholder="영문 소문자와 숫자" /></label><label>임시 비밀번호<input required type="password" minLength={6} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {role === 'student' ? <label>소속 GROUP<select required value={userGroup} onChange={e => setUserGroup(e.target.value)}><option value="">선택</option>{roster.groups.map(g => <option value={g.id} key={g.id}>{g.name}</option>)}</select></label> : <fieldset><legend>담당 GROUP</legend>{roster.groups.map(g => <label className="check" key={g.id}><input type="checkbox" checked={teacherGroups.includes(g.id)} onChange={() => toggle(teacherGroups, g.id, setTeacherGroups)} />{g.name}</label>)}</fieldset>}
        <button className="primary" disabled={busy}>계정 만들기</button></form></section><section className="panel list-panel"><h2>등록된 계정</h2>{roster.users.map(u => <div className="list-row" key={u.id}><strong>{u.display_name} <small>({u.username})</small></strong><small>{u.role === 'admin' ? '관리자' : u.role === 'teacher' ? '교사' : '학생'} · {roster.groups.filter(g => g.id === u.group_id || u.group_ids?.includes(g.id)).map(g => g.name).join(', ')}</small></div>)}</section></>}
      {tab === 'sets' && <><section className="panel set-editor"><h2>실험 세트 만들기</h2><p className="muted">4문제의 각 5단계에 문제 글과 사진을 입력합니다.</p><label>세트 이름<input required value={setName} onChange={e => setSetName(e.target.value)} placeholder="예: 모델링 1차 실험" /></label>
        <div className="question-tabs">{[0, 1, 2, 3].map(q => <button className={selectedQuestion === q ? 'active' : ''} key={q} onClick={() => setSelectedQuestion(q)}>{q + 1}번 문제</button>)}</div>
        {[0, 1, 2, 3, 4].map(p => { const index = selectedQuestion * 5 + p; return <div className="phase-editor" key={index}><h3>{p + 1}단계</h3><label>문제 글<textarea rows={4} value={phases[index].stem} onChange={e => setPhases(current => current.map((item, i) => i === index ? { ...item, stem: e.target.value } : item))} /></label><label>문제 사진<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => e.target.files?.[0] && upload(index, e.target.files[0])} /></label>{phases[index].image_url && <ProtectedImage className="image-preview" assetId={phases[index].image_url} alt={`${selectedQuestion + 1}번 문제 ${p + 1}단계`} />}</div>; })}
        <button className="primary" disabled={busy || !setName.trim() || phases.some(p => !p.stem.trim())} onClick={() => act(() => post('/admin/sets', { name: setName, phases }), '실험 세트를 저장했습니다.')}>{busy ? '저장 중…' : '실험 세트 저장'}</button><p className="hint">모든 단계의 문제 글을 입력한 뒤 저장할 수 있습니다. 사진은 필요한 단계에 올리세요.</p></section><section className="panel list-panel"><h2>저장된 세트</h2>{roster.sets.map(s => <div className="list-row" key={s.id}><strong>{s.name}</strong><small>4문제 · 20단계</small></div>)}{roster.sets.length === 0 && <p className="empty">저장된 세트가 없습니다.</p>}</section></>}
      {tab === 'subgroups' && <><section className="panel"><h2>소그룹 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/subgroups', { name: subgroupName, group_id: subgroupGroup, set_id: subgroupSet, student_ids: selectedStudents }), '소그룹을 만들었습니다.').then(() => { setSubgroupName(''); setSelectedStudents([]); }); }}>
        <label>소그룹 이름<input required value={subgroupName} onChange={e => setSubgroupName(e.target.value)} /></label><label>소속 GROUP<select required value={subgroupGroup} onChange={e => { setSubgroupGroup(e.target.value); setSelectedStudents([]); }}><option value="">선택</option>{roster.groups.map(g => <option value={g.id} key={g.id}>{g.name}</option>)}</select></label><label>실험 세트<select required value={subgroupSet} onChange={e => setSubgroupSet(e.target.value)}><option value="">선택</option>{roster.sets.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
        <fieldset><legend>학생 3명 선택 ({selectedStudents.length}/3)</legend>{groupStudents.map(u => <label className="check" key={u.id}><input type="checkbox" checked={selectedStudents.includes(u.id)} disabled={!selectedStudents.includes(u.id) && selectedStudents.length >= 3} onChange={() => toggle(selectedStudents, u.id, setSelectedStudents)} />{u.display_name} ({u.username})</label>)}{subgroupGroup && groupStudents.length < 3 && <p className="hint">이 GROUP에 학생 3명 이상을 먼저 등록하세요.</p>}</fieldset><button className="primary" disabled={busy || selectedStudents.length !== 3}>소그룹 만들기</button></form></section><section className="panel list-panel"><h2>등록된 소그룹</h2>{roster.subgroups.map(s => <div className="list-row" key={s.id}><strong>{s.name}</strong><small>{roster.groups.find(g => g.id === s.group_id)?.name} · {roster.sets.find(t => t.id === s.set_id)?.name}</small></div>)}{roster.subgroups.length === 0 && <p className="empty">등록된 소그룹이 없습니다.</p>}</section></>}
    </div>}
  </main>;
}

function ResultsView({ groupId, user, back, openLogs }: { groupId: string; user: User; back: () => void; openLogs: (id: string) => void }) {
  const [data, setData] = useState<{ group: Group; students: User[]; subgroups: Subgroup[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/groups/${groupId}/results`).then(setData).catch(e => setError(e.message)); }, [groupId]);
  return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">{user.role === 'admin' ? '관리자 대시보드' : '교사 대시보드'}</p><h1>{data?.group.name || 'GROUP 결과'}</h1><p>학생별 진행 상황과 소그룹 대화 기록을 확인합니다.</p></div><ErrorLine message={error} />
    {data && <div className="results-layout"><section className="panel"><h2>학생별 진행 상황</h2>{data.students.map(student => { const subgroup = data.subgroups.find(s => s.student_ids.includes(student.id)); const position = subgroup?.positions[student.id]; return <div className="student-row" key={student.id}><span><strong>{student.display_name}</strong><small>{subgroup?.name || '소그룹 미배정'}</small></span><em>{position === undefined ? '대기' : stageText(position)}</em></div>; })}{data.students.length === 0 && <p className="empty">등록된 학생이 없습니다.</p>}</section><section className="panel"><h2>수학적 모델링 소그룹</h2>{data.subgroups.map(s => <button className="subgroup-row" key={s.id} onClick={() => openLogs(s.id)}><span><strong>{s.name}</strong><small>{s.student_ids.map(id => data.students.find(u => u.id === id)?.display_name || '학생').join(', ')}</small></span><span>대화 로그 보기</span></button>)}{data.subgroups.length === 0 && <p className="empty">등록된 소그룹이 없습니다.</p>}</section></div>}
  </main>;
}

function LogsView({ subgroupId, back }: { subgroupId: string; back: () => void }) {
  const [data, setData] = useState<{ subgroup: Subgroup; logs: { chat_id: string; messages: Message[] }[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/modeling/${subgroupId}/logs`).then(setData).catch(e => setError(e.message)); }, [subgroupId]);
  return <main className="page"><button className="back" onClick={back}>← GROUP 결과로</button><div className="page-intro compact"><p className="section-label">대화 기록</p><h1>{data?.subgroup.name || '소그룹'}</h1><p>1·4번 문제는 공동 대화, 2·3번 문제는 학생별 대화입니다.</p></div><ErrorLine message={error} />{data?.logs.length === 0 && <p className="empty">아직 기록된 대화가 없습니다.</p>}{data?.logs.map(log => { const [stage, audience] = log.chat_id.split('_'); return <section className="panel log-panel" key={log.chat_id}><h2>{stageText(Number(stage))} <small>{audience === 'group' ? '공동 대화' : '개인 대화'}</small></h2>{log.messages.map(m => <div className="log-message" key={m.id}><strong>{m.sender_name}</strong><p>{m.text}</p></div>)}</section>; })}</main>;
}

function ModelingView({ user, back }: { user: User; back: () => void }) {
  const [subgroup, setSubgroup] = useState<Subgroup | null>(null);
  const [state, setState] = useState<ModelingState | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => { api<Subgroup | null>('/modeling/my').then(setSubgroup).catch(e => setError(e.message)).finally(() => setLoading(false)); }, []);
  const refresh = useCallback(async () => { if (!subgroup) return; const next = await api<ModelingState>(`/modeling/${subgroup.id}/state`); setState(previous => { if (previous?.stage !== next.stage) setWaiting(false); return next; }); }, [subgroup]);
  useEffect(() => { if (!subgroup) return; refresh().catch(e => setError(e.message)); const timer = window.setInterval(() => refresh().catch(e => setError(e.message)), 2000); return () => window.clearInterval(timer); }, [subgroup, refresh]);

  async function send(event: FormEvent) {
    event.preventDefault(); if (!state || !text.trim() || state.ready || waiting) return;
    setBusy(true); setError('');
    try { await post(`/modeling/${subgroup!.id}/messages`, { stage: state.stage, text: text.trim() }); setText(''); await refresh(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function ready() {
    if (!state || !window.confirm('다음 단계로 넘어가겠습니까? 넘어간 뒤에는 이 단계에서 채팅할 수 없습니다.')) return;
    setWaiting(true); setBusy(true); setError('');
    try { await post(`/modeling/${subgroup!.id}/ready`, { stage: state.stage }); window.setTimeout(() => refresh().catch(e => setError(e.message)), 900); }
    catch (e) { setWaiting(false); setError((e as Error).message); }
    finally { setBusy(false); }
  }

  if (loading) return <main className="page"><p>실험을 불러오는 중…</p></main>;
  if (!subgroup) return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="empty-state"><h1>배정된 소그룹이 없습니다.</h1><p>관리자에게 소그룹 배정을 요청하세요.</p></div><ErrorLine message={error} /></main>;
  if (!state) return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><p>문제를 불러오는 중…</p><ErrorLine message={error} /></main>;
  if (state.stage >= 20) return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="empty-state"><span className="finish-symbol">✓</span><h1>모든 문제를 마쳤습니다.</h1><p>수고했습니다. 진행 기록이 저장되었습니다.</p></div></main>;

  const phase = state.study_set.phases[state.stage];
  const shared = state.stage < 5 || state.stage >= 15;
  const locked = state.ready || waiting;
  return <main className="modeling-page"><div className="modeling-top"><button className="back" onClick={back}>← 실험 선택</button><div><strong>수학적 모델링</strong><span>{state.study_set.name} · {subgroup.name}</span></div><span className="stage-label">{stageText(state.stage)}</span></div>
    <div className="progress" aria-label="실험 진행 상황">{[0, 1, 2, 3].map(q => <div className={Math.floor(state.stage / 5) === q ? 'current' : Math.floor(state.stage / 5) > q ? 'done' : ''} key={q}><span>{q + 1}번 문제</span><small>{Math.floor(state.stage / 5) === q ? `${state.stage % 5 + 1}/5 단계` : Math.floor(state.stage / 5) > q ? '완료' : '대기'}</small></div>)}</div>
    <div className="workbench"><section className="problem-pane"><div className="pane-heading"><span>문제</span><strong>{stageText(state.stage)}</strong></div><div className="problem-body"><p className="conversation-type">{shared ? '소그룹 공동 활동' : '개인 활동'}</p><h1>{Math.floor(state.stage / 5) + 1}번 문제</h1><div className="stem">{phase?.stem || '관리자가 이 단계의 문제를 입력하지 않았습니다.'}</div>{phase?.image_url && <ProtectedImage assetId={phase.image_url} alt={`${stageText(state.stage)} 문제 자료`} />}</div></section>
      <section className="chat-pane"><div className="pane-heading"><span>대화</span><strong>{shared ? '소그룹 3명' : '참여자 3명'}</strong></div><div className="messages" aria-live="polite">{state.messages.length === 0 && <p className="chat-empty">문제를 읽고 첫 생각을 나눠보세요.</p>}{state.messages.map(message => <div className={`message ${message.sender_id === user.id ? 'mine' : ''}`} key={message.id}><span>{message.sender_id === user.id ? '나' : message.sender_name}</span><p>{message.text}</p></div>)}</div>
        {locked ? <div className="waiting" role="status"><span className="waiting-pulse" />다른 학생의 동의를 기다리는 중입니다.</div> : <form className="chat-form" onSubmit={send}><input aria-label="대화 입력" placeholder="생각을 입력하세요" value={text} onChange={e => setText(e.target.value)} disabled={busy} /><button disabled={busy || !text.trim()}>보내기</button></form>}
        <div className="chat-actions"><ErrorLine message={error} /><button className="primary" onClick={ready} disabled={locked || busy}>다음 단계로 넘어가기</button></div>
      </section></div>
  </main>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [home, setHome] = useState<Home | null>(null);
  const [view, setView] = useState<View>('home');
  const [groupId, setGroupId] = useState('');
  const [subgroupId, setSubgroupId] = useState('');
  const [adminEntry, setAdminEntry] = useState<'student' | 'teacher' | 'sets' | undefined>();
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState('');

  const loadHome = useCallback(async () => { const data = await api<Home>('/home'); setHome(data); setUser(data.user); }, []);
  useEffect(() => onAuthStateChanged(auth, async signedIn => { if (signedIn) { try { await loadHome(); setError(''); } catch (e) { setError((e as Error).message); } } else { setUser(null); setHome(null); setView('home'); } setAuthReady(true); }), [loadHome]);
  const backHome = () => { loadHome().catch(e => setError(e.message)); setView('home'); };

  if (!authReady) return <div className="boot">실험 플랫폼을 여는 중…</div>;
  if (!auth.currentUser) return <Login />;
  if (!user || !home) return <div className="boot"><p>계정을 확인할 수 없습니다.</p><ErrorLine message={error} /><button className="secondary" onClick={() => signOut(auth)}>로그아웃</button></div>;
  return <><Header user={user} back={backHome} />{view === 'home' && <HomeView home={home} openAdmin={entry => { setAdminEntry(entry); setView('admin'); }} openModeling={() => setView('modeling')} openResults={id => { setGroupId(id); setView('results'); }} />}{view === 'admin' && <AdminView key={adminEntry || 'all'} initialRole={adminEntry} back={backHome} />}{view === 'results' && <ResultsView groupId={groupId} user={user} back={backHome} openLogs={id => { setSubgroupId(id); setView('logs'); }} />}{view === 'logs' && <LogsView subgroupId={subgroupId} back={() => setView('results')} />}{view === 'modeling' && <ModelingView user={user} back={backHome} />}</>;
}
