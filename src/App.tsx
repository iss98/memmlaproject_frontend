import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MathText } from './MathText';
import { api, clearSession, downloadModeling, hasSession, imageBlob, login, post } from './client';
import { AffectiveAdmin, AffectiveSelect, AffectiveStudentSurvey } from './Affective';
import { GeometryEditor, GeometryResults, GeometrySelect, GeometryStudent } from './Geometry';
import { MccbaEditor, MccbaResults, MccbaSelect, MccbaStudent } from './Mccba';
import { ChoiceList, DataBoard, EditorNavigation, SearchSelect } from './AdminUI';
import { ModelingSetPicker } from './ModelingSetPicker';
import { AccountDirectory } from './AccountDirectory';

type Role = 'student' | 'teacher' | 'admin';
const genderOptions = [
  { value: 'female', label: '여성' },
  { value: 'male', label: '남성' },
  { value: 'other', label: '기타' },
  { value: 'prefer_not_to_say', label: '응답하지 않음' },
] as const;
type Gender = (typeof genderOptions)[number]['value'];
type User = { id: string; username: string; display_name: string; role: Role; group_id?: string; group_ids?: string[]; grade?: number | null; gender?: Gender | null };
type Group = { id: string; name: string; experiment_ids: string[] };
type Phase = { stem: string; image_url: string };
type CatalogTask = { id: string; name: string; phases: Phase[] };
type ModelingProblem = CatalogTask & { catalog_task_id?: string | null; created_at?: string; updated_at?: string };
type StudySet = { id: string; name: string; problem_ids?: string[]; phases?: Phase[]; created_at?: string; updated_at?: string };
type Subgroup = { id: string; name: string; experiment_code?: string; group_id: string; set_id: string; student_ids: string[]; positions: Record<string, number>; ready: Record<string, boolean> };
type Message = { id: string; sender_id?: string; sender_name: string; text: string; created_at: string; is_mine?: boolean };
type Roster = { groups: Group[]; users: User[]; modeling_problems: ModelingProblem[]; modeling_sets: StudySet[]; subgroups: Subgroup[] };
type Home = { user: User; groups: Group[]; experiment_ids: string[] };
type ModelingState = { subgroup: Subgroup; study_set: StudySet & { phases: Phase[] }; stage: number; ready: boolean; messages: Message[]; typing: string[]; preference?: string; candidates: Record<string, string>; own_candidate: string };
type View = 'home' | 'accounts' | 'modelingAdmin' | 'results' | 'modelingSelect' | 'modeling' | 'logs' | 'affectiveAdmin' | 'affectiveSelect' | 'affective' | 'geometryAdmin' | 'geometrySelect' | 'geometry' | 'geometryResults' | 'mccbaAdmin' | 'mccbaSelect' | 'mccba' | 'mccbaResults';

const experiments = [
  { id: 'modeling', name: '수학적 모델링', description: '문제를 함께 읽고 대화하며 해결합니다.', active: true },
  { id: 'affective', name: '정의적 영역 설문', description: '배정된 설문에 응답하거나 설문을 만듭니다.', active: true },
  { id: 'mccba', name: 'MCCBA', description: '문제를 풀며 생각을 말하고 회고 대화를 진행합니다.', active: true },
  { id: 'geometry', name: '기하문제풀이', description: '문제 위에 손글씨로 풀이하고 정답을 작성합니다.', active: true },
];

function stageText(stage: number) {
  return stage >= 20 ? '완료' : `${Math.floor(stage / 5) + 1}번 문제 · ${stage % 5 + 1}단계`;
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'ko', { numeric: true });
const byStudentName = (a: User, b: User) => a.display_name.localeCompare(b.display_name, 'ko', { numeric: true }) || a.id.localeCompare(b.id);
const formatTime = (value?: string) => value ? new Date(value).toLocaleString('ko-KR') : '기록 없음';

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

function Login({ onLogin, initialError }: { onLogin: () => Promise<void>; initialError?: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError || '');

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    try { await login(username, password); await onLogin(); }
    catch (e) { clearSession(); setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="login-layout">
    <section className="login-art" aria-label="제작 정보">
      <div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" />
      <div className="art-foot">서울대학교 수학교육과 출신 연구진 제작</div>
    </section>
    <main className="login-form-area">
      <form className="login-form" onSubmit={submit}>
        <p className="form-mark">수학 학습 플랫폼</p>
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

const schoolGrades = Array.from({ length: 12 }, (_, index) => {
  if (index < 6) return { value: index + 1, label: `초등학교 ${index + 1}학년` };
  if (index < 9) return { value: index + 1, label: `중학교 ${index - 5}학년` };
  return { value: index + 1, label: `고등학교 ${index - 8}학년` };
});

function hasGrade(user: User) {
  return (user.role !== 'student' && user.grade === 0) || schoolGrades.some(option => option.value === user.grade);
}

function hasGender(user: User) {
  return genderOptions.some(option => option.value === user.gender);
}

function ProfileSetup({ user, onSaved, onLogout }: { user: User; onSaved: (profile: User) => void; onLogout: () => void }) {
  const gradeSet = hasGrade(user);
  const genderSet = hasGender(user);
  const [grade, setGrade] = useState(gradeSet ? String(user.grade) : '');
  const [gender, setGender] = useState(genderSet ? user.gender || '' : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || grade === '' || gender === '') return;
    setSaving(true);
    setError('');
    try {
      const profile = await post<User>('/me/demographics', { grade: Number(grade), gender });
      onSaved(profile);
    } catch (e) {
      setError(e instanceof Error ? e.message : '정보를 저장하지 못했습니다. 다시 시도하세요.');
    } finally {
      setSaving(false);
    }
  }

  return <main className="modal-backdrop profile-setup">
    <form className="modal-card profile-form" role="dialog" aria-modal="true" aria-labelledby="profile-title" onSubmit={save}>
      <h2 id="profile-title">학년 및 성별 입력</h2>
      <p>계속하려면 비어 있는 사용자 정보를 입력해 주세요.</p>
      <label>학년
        <select autoFocus={!gradeSet} required value={grade} disabled={gradeSet || saving} onChange={e => setGrade(e.target.value)}>
          <option value="" disabled>학년을 선택하세요</option>
          {user.role !== 'student' && <option value="0">해당 없음</option>}
          {schoolGrades.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label>성별
        <select autoFocus={gradeSet} required value={gender} disabled={genderSet || saving} onChange={e => {
          const selected = genderOptions.find(option => option.value === e.target.value);
          if (selected) setGender(selected.value);
        }}>
          <option value="" disabled>성별을 선택하세요</option>
          {genderOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <ErrorLine message={error} />
      <div className="modal-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onLogout}>로그아웃</button>
        <button className="primary" disabled={saving || grade === '' || gender === ''}>{saving ? '저장 중…' : '저장하고 계속'}</button>
      </div>
    </form>
  </main>;
}

function Header({ user, back, onLogout }: { user: User; back?: () => void; onLogout: () => void }) {
  return <header className="site-header">
    <div className="brand" onClick={back} role={back ? 'button' : undefined} tabIndex={back ? 0 : undefined} onKeyDown={e => { if (back && e.key === 'Enter') back(); }}><span className="brand-icon">ME</span> 수학 학습 플랫폼</div>
    <div className="header-actions"><span>{user.display_name} <small>{user.role === 'admin' ? '관리자' : user.role === 'teacher' ? '교사' : '학생'}</small></span><button className="text-button" onClick={onLogout}>로그아웃</button></div>
  </header>;
}

function HomeView({ home, openAccounts, openModelingAdmin, openModeling, openAffective, openGeometry, openMccba, openResults, openGeometryResults, openMccbaResults }: { home: Home; openAccounts: (role?: 'student' | 'teacher') => void; openModelingAdmin: () => void; openModeling: () => void; openAffective: () => void; openGeometry: () => void; openMccba: () => void; openResults: (groupId: string) => void; openGeometryResults: (groupId: string) => void; openMccbaResults: (groupId: string) => void }) {
  const user = home.user;
  const [resultGroup, setResultGroup] = useState('');
  return <main className="page home-page">
    <div className="page-intro"><p className="section-label">실험 선택</p><h1>{user.role === 'admin' ? '실험 준비하기' : `${user.display_name}님, 오늘의 실험을 시작하세요.`}</h1><p>참여할 실험을 선택하면 해당 활동으로 이동합니다.</p></div>
    {user.role === 'admin' && <div className="admin-strip"><div><strong>그룹·계정 관리</strong><p>그룹을 만들고 학생·교사 계정을 연결합니다.</p></div><div className="admin-strip-actions"><button className="secondary" onClick={() => openAccounts('student')}>학생 계정 만들기</button><button className="secondary" onClick={() => openAccounts('teacher')}>교사 계정 만들기</button><button className="text-button" onClick={() => openAccounts()}>그룹·계정 관리</button></div></div>}
    <section className="experiments" aria-label="실험 목록">{experiments.map(experiment => {
      const available = experiment.active && (experiment.id === 'affective' || user.role === 'admin' || (experiment.id === 'geometry' && user.role === 'teacher') || home.experiment_ids.includes(experiment.id));
      return <article className={`experiment-card ${!available ? 'disabled' : ''}`} key={experiment.id}>
        <div className="experiment-mark">{experiment.id === 'modeling' ? 'ƒ(x)' : experiment.id === 'affective' ? '◉' : experiment.id === 'mccba' ? 'M' : '△'}</div>
        <div><h2>{user.role === 'student' && experiment.id === 'mccba' ? '문제풀이대화' : experiment.name}</h2><p>{experiment.description}</p></div>
        <button disabled={!available} onClick={experiment.id === 'affective' ? openAffective : experiment.id === 'geometry' ? openGeometry : experiment.id === 'mccba' ? openMccba : user.role === 'student' ? openModeling : openModelingAdmin}>{available ? '들어가기' : experiment.active ? '배정되지 않음' : '준비 중'}</button>
      </article>;
    })}</section>
    {user.role !== 'student' && <section className="group-section"><div className="section-head"><h2>그룹 결과</h2><p>{user.role === 'admin' ? '모든 그룹의 학생별 진행 상황을 볼 수 있습니다.' : '연결된 그룹의 학생별 진행 상황을 볼 수 있습니다.'}</p></div>
      <div className="panel result-entry"><SearchSelect label="결과를 확인할 그룹" value={resultGroup} onChange={setResultGroup} options={home.groups.map(group => ({ value: group.id, label: group.name }))} /><div className="result-entry-actions"><button className="secondary" disabled={!resultGroup} onClick={() => openResults(resultGroup)}>모델링 결과</button><button className="secondary" disabled={!resultGroup} onClick={() => openGeometryResults(resultGroup)}>기하 결과</button><button className="secondary" disabled={!resultGroup} onClick={() => openMccbaResults(resultGroup)}>MCCBA 결과</button></div>{home.groups.length === 0 && <p className="empty">표시할 그룹이 없습니다.</p>}</div>
    </section>}
  </main>;
}

function AdminView({ back, scope, initialRole, isAdmin = true }: { back: () => void; scope: 'accounts' | 'modeling'; initialRole?: 'student' | 'teacher'; isAdmin?: boolean }) {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [tab, setTab] = useState<'groups' | 'users' | 'problems' | 'sets' | 'subgroups'>(scope === 'modeling' ? 'problems' : initialRole ? 'users' : 'groups');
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
  const [bulkPrefix, setBulkPrefix] = useState('');
  const [bulkStart, setBulkStart] = useState(1);
  const [bulkEnd, setBulkEnd] = useState(6);
  const [bulkGroup, setBulkGroup] = useState('');
  const [catalog, setCatalog] = useState<CatalogTask[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [problemCatalogTaskId, setProblemCatalogTaskId] = useState('');
  const [problemName, setProblemName] = useState('');
  const [problemPhases, setProblemPhases] = useState<Phase[]>(Array.from({ length: 5 }, () => ({ stem: '', image_url: '' })));
  const [editingProblemId, setEditingProblemId] = useState<string | null>(null);
  const [setName, setSetName] = useState('');
  const [setProblemIds, setSetProblemIds] = useState<string[]>(['', '', '', '']);
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [subgroupName, setSubgroupName] = useState('');
  const [subgroupGroup, setSubgroupGroup] = useState('');
  const [subgroupSet, setSubgroupSet] = useState('');
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [pane, setPane] = useState<'list' | 'edit'>('list');
  const [userCreateMode, setUserCreateMode] = useState<'single' | 'bulk'>(initialRole === 'teacher' ? 'single' : 'bulk');
  const [subgroupFilter, setSubgroupFilter] = useState('');

  const refresh = useCallback(async () => {
    const data = await api<Roster>(scope === 'modeling' && !isAdmin ? '/modeling/editor' : '/admin/roster');
    setRoster({ ...data, groups: data.groups.sort(byName), users: data.users.sort(byStudentName),
      modeling_problems: data.modeling_problems.sort(byName), modeling_sets: data.modeling_sets.sort(byName), subgroups: data.subgroups.sort(byName) });
  }, [scope, isAdmin]);
  useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);
  useEffect(() => {
    if (scope === 'modeling') {
      api<CatalogTask[]>('/admin/modeling/catalog').then(items => setCatalog(items.sort(byName))).catch(() => setCatalogError('연구 과제 목록을 불러오지 못했습니다.'));
    }
  }, [scope]);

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
    try { const form = new FormData(); form.append('file', file); const result = await api<{ url: string }>('/admin/uploads', { method: 'POST', body: form }); setProblemPhases(current => current.map((p, i) => i === index ? { ...p, image_url: result.url } : p)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function resetProblemEditor() {
    setEditingProblemId(null);
    setProblemCatalogTaskId('');
    setProblemName('');
    setProblemPhases(Array.from({ length: 5 }, () => ({ stem: '', image_url: '' })));
  }

  function editProblem(problem: ModelingProblem) {
    setPane('edit');
    setEditingProblemId(problem.id);
    setProblemCatalogTaskId(problem.catalog_task_id || '');
    setProblemName(problem.name);
    setProblemPhases(problem.phases.map(phase => ({ ...phase })));
    setError(''); setNotice('');
    document.querySelector('.problem-editor')?.scrollIntoView({ behavior: 'smooth' });
  }

  const selectedCatalogTask = catalog.find(task => task.id === problemCatalogTaskId);

  function fillProblemFromCatalog() {
    if (!selectedCatalogTask || editingProblemId) return;
    setProblemName(selectedCatalogTask.name);
    setProblemPhases(current => selectedCatalogTask.phases.map((phase, index) => ({
      ...phase,
      image_url: current[index]?.image_url || phase.image_url,
    })));
  }

  async function saveProblem() {
    if (!problemName.trim() || problemPhases.some(phase => !phase.stem.trim()) || busy) return;
    if (editingProblemId && roster?.modeling_sets.some(set => set.problem_ids?.includes(editingProblemId)) &&
      !window.confirm('이 문제를 사용하는 실험 세트에도 수정 내용이 바로 반영됩니다. 저장할까요?')) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const body = { name: problemName.trim(), phases: problemPhases, catalog_task_id: problemCatalogTaskId || null };
      if (editingProblemId) await api(`/admin/modeling/problems/${editingProblemId}`, { method: 'PUT', body: JSON.stringify(body) });
      else await post('/admin/modeling/problems', body);
      await refresh();
      setNotice(editingProblemId ? '모델링 문제를 수정했습니다.' : '모델링 문제를 만들었습니다.');
      resetProblemEditor();
      setPane('list');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function resetSetEditor() {
    setEditingSetId(null);
    setSetName('');
    setSetProblemIds(['', '', '', '']);
  }

  function editSet(studySet: StudySet) {
    setPane('edit');
    setEditingSetId(studySet.id);
    setSetName(studySet.name);
    setSetProblemIds([...(studySet.problem_ids || [])]);
    setError(''); setNotice('');
    document.querySelector('.set-editor')?.scrollIntoView({ behavior: 'smooth' });
  }

  async function saveSet() {
    if (!setName.trim() || setProblemIds.length !== 4 || setProblemIds.some(id => !id) || new Set(setProblemIds).size !== 4 || busy) return;
    if (editingSetId &&
      !window.confirm('세트를 수정하면 이를 사용하는 소그룹의 문제 순서에도 바로 반영됩니다. 저장할까요?')) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const body = { name: setName.trim(), problem_ids: setProblemIds };
      if (editingSetId) await api(`/admin/modeling/sets/${editingSetId}`, { method: 'PUT', body: JSON.stringify(body) });
      else await post('/admin/modeling/sets', body);
      await refresh();
      setNotice(editingSetId ? '실험 세트를 수정했습니다.' : '실험 세트를 만들었습니다.');
      resetSetEditor();
      setPane('list');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const normalizedPrefix = bulkPrefix.trim().toLowerCase();
  const bulkCount = bulkEnd - bulkStart + 1;
  const bulkIds = Number.isSafeInteger(bulkStart) && Number.isSafeInteger(bulkEnd) && bulkStart >= 1 && bulkCount >= 1 && bulkCount <= 100
    ? Array.from({ length: bulkCount }, (_, index) => `${normalizedPrefix}${String(bulkStart + index).padStart(2, '0')}`)
    : [];
  const bulkValid = /^[a-z0-9._-]+$/.test(normalizedPrefix) && bulkIds.length > 0 && bulkIds.every(id => id.length >= 6 && id.length <= 32);

  async function createBulkStudents(event: FormEvent) {
    event.preventDefault();
    if (!bulkValid || !bulkGroup || busy) return;
    if (!window.confirm(`${bulkIds[0]}부터 ${bulkIds[bulkIds.length - 1]}까지 학생 계정 ${bulkIds.length}개를 만들까요? 각 임시 비밀번호는 아이디와 같습니다.`)) return;
    setError(''); setNotice(''); setBusy(true);
    let created = 0;
    let failedId = '';
    try {
      for (const id of bulkIds) {
        failedId = id;
        await post('/admin/users', { username: id, password: id, display_name: id, role: 'student', group_id: bulkGroup });
        created += 1;
      }
      setNotice(`학생 계정 ${created}개를 만들었습니다. 임시 비밀번호는 각 아이디와 같습니다.`);
    } catch (e) {
      setError(`${created}개를 만든 뒤 ${failedId}에서 중단됐습니다: ${(e as Error).message}`);
    } finally {
      try { await refresh(); } catch (e) { setError(`계정 목록을 새로고침하지 못했습니다: ${(e as Error).message}`); }
      setBusy(false);
    }
  }

  const groupStudents = roster?.users.filter(u => u.role === 'student' && u.group_id === subgroupGroup)
    .sort(byStudentName) || [];
  const tabs = scope === 'accounts' ? [['groups', '그룹별 계정'], ['users', '계정 생성']] as const : isAdmin ? [['problems', '모델링 문제'], ['sets', '실험 세트'], ['subgroups', '소그룹']] as const : [['problems', '모델링 문제'], ['sets', '실험 세트']] as const;
  return <main className="page management-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">{isAdmin ? '관리자' : '교사'}</p><h1>{scope === 'accounts' ? '그룹·계정 관리' : '수학적 모델링 관리'}</h1><p>{scope === 'accounts' ? '그룹을 만들고 학생·교사 계정을 연결합니다.' : isAdmin ? '실험 세트를 만들고 소그룹을 배정합니다.' : '모델링 문제와 실험 세트를 관리합니다.'}</p></div>
    <nav className="tabs" aria-label="관리 항목">{tabs.map(([key, title]) => <button className={tab === key ? 'active' : ''} key={key} onClick={() => { setTab(key); setPane('list'); setError(''); setNotice(''); }}>{title}</button>)}</nav>
    <ErrorLine message={error} />{notice && <p className="success" role="status">{notice}</p>}
    {pane === 'edit' && tab !== 'users' && <EditorNavigation editing={!!editingProblemId || !!editingSetId} onList={() => setPane('list')} />}
    {!roster ? <p>불러오는 중…</p> : <div className="admin-content">
      {tab === 'groups' && <>{pane === 'edit' && <section className="panel"><h2>그룹 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/groups', { name: groupName, experiment_ids: groupExperiments }), '그룹을 만들었습니다.').then(() => setGroupName('')); }}>
        <label>그룹 이름<input required value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="예: 1학년 A반" /></label>
        <fieldset><legend>참여할 실험</legend>{experiments.filter(exp => exp.id !== 'affective').map(exp => <label className="check" key={exp.id}><input type="checkbox" checked={groupExperiments.includes(exp.id)} onChange={() => toggle(groupExperiments, exp.id, setGroupExperiments)} />{exp.name}</label>)}</fieldset>
        <button className="primary" disabled={busy}>그룹 만들기</button></form></section>}{pane === 'list' && <AccountDirectory groups={roster.groups} users={roster.users} actions={<button className="primary" onClick={() => setPane('edit')}>그룹 만들기</button>} />}</>}
      {tab === 'users' && <><nav className="subtabs" aria-label="계정 생성 방식"><button className={userCreateMode === 'bulk' ? 'active' : ''} onClick={() => setUserCreateMode('bulk')}>학생 계정 일괄 생성</button><button className={userCreateMode === 'single' ? 'active' : ''} onClick={() => setUserCreateMode('single')}>개별 계정 생성</button><button onClick={() => setTab('groups')}>그룹별 계정 보기</button></nav><div className="account-forms">{userCreateMode === 'single' && <section className="panel"><h2>계정 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/users', { username, password, display_name: displayName, role, group_id: role === 'student' ? userGroup : null, group_ids: role === 'teacher' ? teacherGroups : [] }), '계정을 만들었습니다.').then(() => { setUsername(''); setPassword(''); setDisplayName(''); }); }}>
        <div className="role-choice"><label className="check"><input type="radio" checked={role === 'student'} onChange={() => setRole('student')} />학생</label><label className="check"><input type="radio" checked={role === 'teacher'} onChange={() => setRole('teacher')} />교사</label></div>
        <label>이름<input required value={displayName} onChange={e => setDisplayName(e.target.value)} /></label><label>아이디<input required minLength={3} value={username} onChange={e => setUsername(e.target.value)} placeholder="영문 소문자와 숫자" /></label><label>임시 비밀번호<input required type="password" minLength={6} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {role === 'student' ? <SearchSelect label="소속 그룹" required value={userGroup} onChange={setUserGroup} options={roster.groups.map(group => ({ value: group.id, label: group.name }))} /> : <fieldset><legend>담당 그룹</legend><ChoiceList label="담당 그룹" options={roster.groups.map(g => ({ value: g.id, label: g.name }))} selected={teacherGroups} onToggle={id => toggle(teacherGroups, id, setTeacherGroups)} /></fieldset>}
        <button className="primary" disabled={busy}>계정 만들기</button></form></section>}
        {userCreateMode === 'bulk' && <section className="panel"><h2>학생 계정 여러 개 만들기</h2><p className="muted">번호 앞에 0을 붙여 아이디를 만듭니다. 학생 이름과 임시 비밀번호도 각 아이디로 설정됩니다.</p>
          <form onSubmit={createBulkStudents}>
            <label>그룹 코드<input required value={bulkPrefix} onChange={e => setBulkPrefix(e.target.value.toLowerCase())} placeholder="그룹 코드를 입력하세요" /></label>
            <div className="bulk-range"><label>시작 번호<input required type="number" min="1" value={bulkStart} onChange={e => setBulkStart(Number(e.target.value))} /></label><label>끝 번호<input required type="number" min={bulkStart} value={bulkEnd} onChange={e => setBulkEnd(Number(e.target.value))} /></label></div>
            <SearchSelect label="소속 그룹" required value={bulkGroup} onChange={setBulkGroup} options={roster.groups.map(group => ({ value: group.id, label: group.name }))} />
            <p className="bulk-preview">{bulkValid ? `${bulkIds[0]} ~ ${bulkIds[bulkIds.length - 1]} · ${bulkIds.length}개` : '공통 아이디와 번호를 확인하세요. 한 번에 최대 100개, 아이디는 6~32자입니다.'}</p>
            <button className="primary" disabled={busy || !bulkValid || !bulkGroup}>{busy ? '처리 중…' : '학생 계정 만들기'}</button>
          </form>
        </section>}</div></>}
      {tab === 'problems' && <>{pane === 'edit' && <section className="panel problem-editor"><h2>{editingProblemId ? '모델링 문제 수정' : '모델링 문제 만들기'}</h2><p className="muted">문제 하나에 5단계의 글과 사진을 입력합니다.</p>
        <label>연결할 연구 과제<select value={problemCatalogTaskId} disabled={busy} onChange={e => setProblemCatalogTaskId(e.target.value)}>
          <option value="">선택 안 함</option>
          {problemCatalogTaskId && !selectedCatalogTask && <option value={problemCatalogTaskId}>{problemCatalogTaskId}</option>}
          {catalog.map(task => <option value={task.id} key={task.id}>{task.name}</option>)}
        </select></label>
        <ErrorLine message={catalogError} />
        {!editingProblemId && selectedCatalogTask && <button className="text-button list-action" type="button" onClick={fillProblemFromCatalog} disabled={busy}>과제 이름과 문제 글 불러오기</button>}
        <label>문제 이름<input required value={problemName} onChange={e => setProblemName(e.target.value)} placeholder="예: 모델링 문제 A" /></label>
        {problemPhases.map((phase, index) => <div className="phase-editor" key={index}><h3>{index + 1}단계</h3><label>문제 글<textarea rows={4} value={phase.stem} onChange={e => setProblemPhases(current => current.map((item, i) => i === index ? { ...item, stem: e.target.value } : item))} /></label><label>문제 사진<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => e.target.files?.[0] && upload(index, e.target.files[0])} /></label>{phase.image_url && <><ProtectedImage className="image-preview" assetId={phase.image_url} alt={`${index + 1}단계 문제 자료`} /><button className="text-button remove-image" type="button" onClick={() => setProblemPhases(current => current.map((item, i) => i === index ? { ...item, image_url: '' } : item))}>사진 제거</button></>}</div>)}
        <div className="editor-actions"><button className="primary" disabled={busy || !problemName.trim() || problemPhases.some(phase => !phase.stem.trim())} onClick={saveProblem}>{busy ? '저장 중…' : editingProblemId ? '문제 수정 저장' : '문제 저장'}</button>{editingProblemId && <button className="secondary" disabled={busy} onClick={resetProblemEditor}>취소</button>}</div></section>}{pane === 'list' && <DataBoard title="모델링 문제 게시판" items={roster.modeling_problems} rowKey={item => item.id} searchText={item => `${item.name} ${item.phases.map(phase => phase.stem).join(' ')}`} actions={<button className="primary" onClick={() => { resetProblemEditor(); setPane('edit'); }}>문제 만들기</button>} columns={[
        { label: '문제 이름', render: item => <button className="board-title-button" onClick={() => editProblem(item)}>{item.name}</button> },
        { label: '구성', render: () => '5단계' }, { label: '최근 수정', render: item => formatTime(item.updated_at || item.created_at) },
        { label: '관리', render: item => <button className="text-button" onClick={() => editProblem(item)}>수정</button> },
      ]} />}</>}
      {tab === 'sets' && <>{pane === 'edit' && <section className="panel set-editor"><h2>{editingSetId ? '실험 세트 수정' : '실험 세트 만들기'}</h2><p className="muted">저장된 모델링 문제 4개를 순서대로 선택합니다.</p><label>세트 이름<input required value={setName} onChange={e => setSetName(e.target.value)} placeholder="예: 모델링 1차 실험" /></label>
        <ModelingSetPicker problems={roster.modeling_problems} catalog={catalog} selected={setProblemIds} disabled={busy} onChange={setSetProblemIds} />
        <div className="editor-actions"><button className="primary" disabled={busy || !setName.trim() || setProblemIds.some(id => !id) || new Set(setProblemIds).size !== 4} onClick={saveSet}>{busy ? '저장 중…' : editingSetId ? '세트 수정 저장' : '세트 저장'}</button>{editingSetId && <button className="secondary" disabled={busy} onClick={resetSetEditor}>취소</button>}</div>{editingSetId && roster.subgroups.some(subgroup => subgroup.set_id === editingSetId) && <p className="hint">이 세트를 사용하는 소그룹에도 변경 사항이 바로 반영됩니다.</p>}</section>}{pane === 'list' && <DataBoard title="모델링 실험 세트" items={roster.modeling_sets} rowKey={item => item.id} searchText={item => `${item.name} ${item.problem_ids?.map(id => roster.modeling_problems.find(problem => problem.id === id)?.name).join(' ')}`} actions={<button className="primary" onClick={() => { resetSetEditor(); setPane('edit'); }}>세트 만들기</button>} columns={[
        { label: '세트 이름', render: item => <strong>{item.name}</strong> }, { label: '문제 구성', render: item => <span className="board-clamp">{item.problem_ids?.map((id, index) => `${index + 1}. ${roster.modeling_problems.find(problem => problem.id === id)?.name || '없는 문제'}`).join(' · ') || '이전 형식의 세트'}</span> },
        { label: '최근 수정', render: item => formatTime(item.updated_at || item.created_at) }, { label: '관리', render: item => item.problem_ids && <button className="text-button" onClick={() => editSet(item)}>수정</button> },
      ]} />}</>}
      {tab === 'subgroups' && <>{pane === 'edit' && <section className="panel"><h2>소그룹 만들기</h2><form onSubmit={e => { e.preventDefault(); act(() => post('/admin/subgroups', { name: subgroupName, group_id: subgroupGroup, set_id: subgroupSet, student_ids: selectedStudents }), '소그룹을 만들었습니다.').then(() => { setSubgroupName(''); setSelectedStudents([]); }); }}>
        <label>소그룹 이름<input required value={subgroupName} onChange={e => setSubgroupName(e.target.value)} /></label><SearchSelect label="소속 그룹" required value={subgroupGroup} onChange={value => { setSubgroupGroup(value); setSelectedStudents([]); }} options={roster.groups.map(group => ({ value: group.id, label: group.name }))} /><SearchSelect label="실험 세트" required value={subgroupSet} onChange={setSubgroupSet} options={roster.modeling_sets.filter(studySet => studySet.problem_ids?.length === 4).map(studySet => ({ value: studySet.id, label: studySet.name }))} />
        <fieldset><legend>학생 3명 선택 ({selectedStudents.length}/3)</legend><ChoiceList label="소그룹 학생" options={groupStudents.map(u => ({ value: u.id, label: u.display_name, detail: u.username }))} selected={selectedStudents} isDisabled={id => !selectedStudents.includes(id) && selectedStudents.length >= 3} onToggle={id => toggle(selectedStudents, id, setSelectedStudents)} />{subgroupGroup && groupStudents.length < 3 && <p className="hint">이 그룹에 학생 3명 이상을 먼저 등록하세요.</p>}</fieldset><button className="primary" disabled={busy || selectedStudents.length !== 3}>소그룹 만들기</button></form></section>}{pane === 'list' && <DataBoard title="모델링 소그룹" items={roster.subgroups.filter(item => !subgroupFilter || item.group_id === subgroupFilter)} rowKey={item => item.id} searchText={item => `${item.name} ${item.experiment_code || ''} ${roster.groups.find(group => group.id === item.group_id)?.name || ''}`} filterKey={subgroupFilter} filters={<SearchSelect label="소속 그룹" value={subgroupFilter} onChange={setSubgroupFilter} placeholder="전체 그룹" options={roster.groups.map(group => ({ value: group.id, label: group.name }))} />} actions={<button className="primary" onClick={() => setPane('edit')}>소그룹 만들기</button>} columns={[
        { label: '소그룹', render: item => <strong>{item.name}</strong> }, { label: '실험 코드', render: item => item.experiment_code || item.id.slice(0, 8) },
        { label: '그룹', render: item => roster.groups.find(group => group.id === item.group_id)?.name || '미지정' }, { label: '실험 세트', render: item => roster.modeling_sets.find(studySet => studySet.id === item.set_id)?.name || '미지정' },
      ]} />}</>}
    </div>}
  </main>;
}

function ResultsView({ groupId, user, back, openLogs }: { groupId: string; user: User; back: () => void; openLogs: (id: string) => void }) {
  const [data, setData] = useState<{ group: Group; students: User[]; subgroups: Subgroup[] } | null>(null);
  const [error, setError] = useState('');
  const [selectedSubgroups, setSelectedSubgroups] = useState<string[]>([]);
  const [selectedProblems, setSelectedProblems] = useState<number[]>([1, 2, 3, 4]);
  const [resultSubgroup, setResultSubgroup] = useState('');
  const [downloading, setDownloading] = useState(false);
  useEffect(() => { api<{ group: Group; students: User[]; subgroups: Subgroup[] }>(`/groups/${groupId}/results`).then(result => {
    result.students.sort(byStudentName);
    result.subgroups.sort(byName); setData(result); setSelectedSubgroups(result.subgroups.map(s => s.id));
  }).catch(e => setError(e.message)); }, [groupId]);
  async function download() {
    if (!selectedSubgroups.length || !selectedProblems.length) return;
    setDownloading(true); setError('');
    try {
      const blob = await downloadModeling(selectedSubgroups, selectedProblems);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = `모델링_${data?.group.name || '결과'}.xlsx`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
    finally { setDownloading(false); }
  }
  return <main className="page management-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">{user.role === 'admin' ? '관리자 대시보드' : '교사 대시보드'}</p><h1>{data?.group.name || '그룹 결과'}</h1><p>학생별 진행 상황과 소그룹 대화 기록을 확인합니다.</p></div><ErrorLine message={error} />
    {data && <><div className="results-layout"><DataBoard title="학생별 진행 상황" items={data.students.filter(student => !resultSubgroup || data.subgroups.some(group => group.id === resultSubgroup && group.student_ids.includes(student.id)))} rowKey={student => student.id} searchText={student => `${student.display_name} ${student.username}`} filterKey={resultSubgroup} filters={<SearchSelect label="소그룹" value={resultSubgroup} onChange={setResultSubgroup} placeholder="전체 소그룹" options={data.subgroups.map(group => ({ value: group.id, label: group.name }))} />} columns={[
        { label: '학생', render: student => <><strong>{student.display_name}</strong><small>{student.username}</small></> },
        { label: '진행 상황', render: student => { const matches = data.subgroups.filter(group => group.student_ids.includes(student.id) && (!resultSubgroup || group.id === resultSubgroup)); return matches.length ? matches.map(group => <div key={group.id}><strong>{group.name}</strong> · {stageText(group.positions[student.id])}</div>) : '소그룹 미배정'; } },
      ]} /><DataBoard title="소그룹 대화 기록" items={data.subgroups} rowKey={group => group.id} searchText={group => `${group.name} ${group.experiment_code || ''} ${group.student_ids.map(id => data.students.find(student => student.id === id)?.display_name).join(' ')}`} columns={[
        { label: '소그룹', render: group => <strong>{group.name}</strong> }, { label: '실험 코드', render: group => group.experiment_code || group.id.slice(0, 8) },
        { label: '구성원', render: group => group.student_ids.map(id => data.students.find(student => student.id === id)?.display_name || '학생').join(', ') },
        { label: '기록', render: group => <button className="text-button" onClick={() => openLogs(group.id)}>대화 보기</button> },
      ]} /></div>
      <details className="panel export-panel"><summary>데이터 다운로드</summary><p className="muted">소그룹과 문제를 여러 개 선택하면 조합마다 Excel 시트를 만듭니다. 대화 시각과 단계별 선호도를 포함합니다.</p><div className="export-choices"><fieldset><legend>소그룹</legend><ChoiceList label="내려받을 소그룹" options={data.subgroups.map(group => ({ value: group.id, label: group.name, detail: group.experiment_code || group.id.slice(0, 8) }))} selected={selectedSubgroups} onToggle={id => setSelectedSubgroups(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])} /></fieldset><fieldset><legend>문제</legend>{[1, 2, 3, 4].map(number => <label className="check" key={number}><input type="checkbox" checked={selectedProblems.includes(number)} onChange={() => setSelectedProblems(current => current.includes(number) ? current.filter(n => n !== number) : [...current, number])} />{number}번 문제</label>)}</fieldset></div><button className="primary" disabled={downloading || !selectedSubgroups.length || !selectedProblems.length} onClick={download}>{downloading ? '파일 만드는 중…' : 'Excel 다운로드'}</button></details></>}
  </main>;
}

type ModelingPreference = { id: string; alias: string; student_id: string; choice?: string; voter_alias?: string; choice_alias?: string };
type ModelingLog = { stage: number; audience: string; messages: Message[]; preferences: ModelingPreference[] };

function LogsView({ subgroupId, back }: { subgroupId: string; back: () => void }) {
  const [data, setData] = useState<{ subgroup: Subgroup; students: Record<string, string>; logs: ModelingLog[] } | null>(null);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState(1);
  const [student, setStudent] = useState('group');
  useEffect(() => { api(`/modeling/${subgroupId}/logs`).then(setData).catch(e => setError(e.message)); }, [subgroupId]);
  const orderedStudentIds = [...(data?.subgroup.student_ids || [])].sort((a, b) =>
    (data?.students[a] || a).localeCompare(data?.students[b] || b, 'ko', { numeric: true }) || a.localeCompare(b));
  const stages = new Map<number, { messages: Message[]; preferences: ModelingPreference[] }>();
  for (const log of data?.logs ?? []) {
    const selectedChat = log.audience === student;
    if (Math.floor(log.stage / 5) + 1 !== problem || (!selectedChat && !log.preferences.length)) continue;
    const stage = stages.get(log.stage) ?? { messages: [], preferences: [] };
    if (selectedChat) stage.messages = log.messages;
    stage.preferences.push(...log.preferences);
    stages.set(log.stage, stage);
  }
  const voterName = (vote: ModelingPreference) => vote.voter_alias || data?.students[vote.student_id] || '참여자';
  return <main className="page"><button className="back" onClick={back}>← 그룹 결과로</button><div className="page-intro compact"><p className="section-label">대화 기록</p><h1>{data?.subgroup.name || '소그룹'}</h1><p>문제와 학생을 고르면 해당 단계의 대화가 순서대로 표시됩니다.</p></div><ErrorLine message={error} />
    <div className="log-filters"><label>문제<select value={problem} onChange={e => { const number = Number(e.target.value); setProblem(number); setStudent(number === 1 || number === 4 ? 'group' : orderedStudentIds[0] || ''); }}>{[1, 2, 3, 4].map(n => <option value={n} key={n}>{n}번 문제</option>)}</select></label><label>학생 / 대화<select value={student} onChange={e => setStudent(e.target.value)}>{problem === 1 || problem === 4 ? <option value="group">공동 대화</option> : orderedStudentIds.map((id, index) => <option value={id} key={id}>{data?.students[id] || `${index + 1}번 학생`}</option>)}</select></label></div>
    {stages.size === 0 && <p className="empty">선택한 문제의 대화가 없습니다.</p>}
    {[...stages].sort(([a], [b]) => a - b).map(([stage, { messages, preferences }]) => (
      <section className="panel log-panel" key={stage}>
        <h2>{stageText(stage)}</h2>
        {messages.map(message => <div className="log-message" key={message.id}>
          <div className="log-meta"><strong>{message.sender_name}</strong><time>{formatTime(message.created_at)}</time></div>
          <p><MathText value={message.text} /></p>
        </div>)}
        {preferences.length > 0 && <div className="preference-summary">
          <strong>단계별 선호도</strong>
          <ul>
            {preferences.sort((a, b) => voterName(a).localeCompare(voterName(b), 'ko')).map(vote => {
              const choice = vote.choice_alias || vote.alias || '참여자';
              const peerLabel = vote.choice === 'peer_realistic' || vote.choice === 'peer_mathematical' ? '(AI 피어)' : '';
              return <li key={vote.id}>{voterName(vote)} 님은 {choice}{peerLabel}의 답변을 선호합니다.</li>;
            })}
          </ul>
        </div>}
      </section>
    ))}
  </main>;
}

function ModelingSelect({ open, back }: { open: (id: string) => void; back: () => void }) {
  const [subgroups, setSubgroups] = useState<Subgroup[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<Subgroup[]>('/modeling/my').then(items => setSubgroups(items.sort(byName))).catch(e => setError(e.message)); }, []);
  return <main className="page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><h1>수학적 모델링 참여</h1><p>참여할 실험 코드를 선택하세요.</p></div><ErrorLine message={error} />
    {!subgroups && !error && <p>실험을 불러오는 중…</p>}{subgroups?.length === 0 && <p className="empty">배정된 실험이 없습니다. 관리자에게 소그룹 배정을 요청하세요.</p>}
    <div className="modeling-choices">{subgroups?.map(s => <button className="modeling-choice" key={s.id} onClick={() => open(s.id)}><strong>[{s.experiment_code || s.id.slice(0, 8)}] 모델링 참여</strong><span>{s.name} · {s.positions && Math.max(...Object.values(s.positions)) >= 20 ? '완료' : '진행 중'}</span></button>)}</div>
  </main>;
}

type PendingModelingMessage = { stage: number; message: Message; priorIds: Set<string> };

function includesSentMessage(state: ModelingState, pending: PendingModelingMessage) {
  return state.stage === pending.stage && state.messages.some(message =>
    message.is_mine && message.text === pending.message.text && !pending.priorIds.has(message.id));
}

function ModelingView({ subgroupId, back }: { subgroupId: string; back: () => void }) {
  const [state, setState] = useState<ModelingState | null>(null);
  const [history, setHistory] = useState<{ stage: number; messages: Message[] }[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingMessage, setPendingMessage] = useState<PendingModelingMessage | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const [boundary, setBoundary] = useState<number | null>(null);
  const [preferenceOpen, setPreferenceOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const currentState = useRef<ModelingState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const typingAt = useRef(0);
  const typingTimeout = useRef<number | null>(null);
  const activePending = state && pendingMessage && pendingMessage.stage === state.stage
    && !includesSentMessage(state, pendingMessage) ? pendingMessage.message : null;
  const busy = sending || advancing || activePending !== null;

  const refresh = useCallback(async () => {
    const next = await api<ModelingState>(`/modeling/${subgroupId}/state`);
    const current = currentState.current;
    if (current && (next.stage < current.stage
      || (next.stage === current.stage && next.messages.length < current.messages.length))) return current;
    currentState.current = next;
    if (next.stage > 0 && next.stage < 20 && next.stage % 5 === 0 && !sessionStorage.getItem(`boundary-${subgroupId}-${next.stage}`)) setBoundary(next.stage);
    setState(next);
    setPendingMessage(pending =>
      pending && (next.stage !== pending.stage || includesSentMessage(next, pending)) ? null : pending);
    return next;
  }, [subgroupId]);
  useEffect(() => { refresh().catch(e => setError(e.message)); const timer = window.setInterval(() => refresh().catch(e => setError(e.message)), 2000); return () => window.clearInterval(timer); }, [refresh]);
  useEffect(() => { if (state?.stage === undefined) return; let active = true; setHistory([]); api<{ stage: number; messages: Message[] }[]>(`/modeling/${subgroupId}/history`).then(items => { if (active) setHistory(items); }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, [subgroupId, state?.stage]);
  useEffect(() => {
    if (messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [state?.messages.length, state?.stage, state?.typing.length, activePending]);
  useEffect(() => () => { if (typingTimeout.current) window.clearTimeout(typingTimeout.current); }, []);

  function typing(active: boolean) {
    if (!state || state.ready) return;
    const now = Date.now();
    if (active && now - typingAt.current < 3000) return;
    typingAt.current = active ? now : 0;
    post(`/modeling/${subgroupId}/typing`, { stage: state.stage, active }).catch(() => {});
  }
  function changeText(value: string) {
    setText(value); typing(!!value.trim());
    if (typingTimeout.current) window.clearTimeout(typingTimeout.current);
    typingTimeout.current = window.setTimeout(() => typing(false), 4500);
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    const draft = text;
    const content = draft.trim();
    if (!state || !content || state.ready || busy) return;

    const pending: PendingModelingMessage = {
      stage: state.stage,
      message: {
        id: 'pending-message',
        sender_name: state.own_candidate,
        text: content,
        created_at: new Date().toISOString(),
        is_mine: true,
      },
      priorIds: new Set(state.messages.map(message => message.id)),
    };
    setPendingMessage(pending);
    setText('');
    setSending(true);
    setError('');
    typing(false);

    let posted = false;
    try {
      await post(`/modeling/${subgroupId}/messages`, { stage: pending.stage, text: content });
      posted = true;
      await refresh();
    } catch (e) {
      if (!posted) {
        const latest = await refresh().catch(() => currentState.current);
        if (latest && includesSentMessage(latest, pending)) return;
        setPendingMessage(null);
        if (latest?.stage === pending.stage) setText(draft);
      }
      setError((e as Error).message);
    } finally {
      setSending(false);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }
  async function ready() {
    if (!state || !choice || busy) return;
    setAdvancing(true); setError('');
    try {
      await post(`/modeling/${subgroupId}/preference`, { stage: state.stage, choice });
      await post(`/modeling/${subgroupId}/ready`, { stage: state.stage });
      setPreferenceOpen(false); setChoice(''); await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setAdvancing(false); }
  }
  if (!state) return <main className="page"><button className="back" onClick={back}>← 모델링 선택으로</button><p>문제를 불러오는 중…</p><ErrorLine message={error} /></main>;
  if (state.stage >= 20) return <main className="page"><button className="back" onClick={back}>← 모델링 선택으로</button><div className="empty-state"><span className="finish-symbol">✓</span><h1>모든 문제를 마쳤습니다.</h1><p>진행 기록이 저장되었습니다.</p></div></main>;

  const phase = state.study_set.phases[state.stage];
  const shared = state.stage < 5 || state.stage >= 15;
  const messages = activePending ? [...state.messages, activePending] : state.messages;
  const previousHistory = history.filter(part =>
    part.stage < state.stage && Math.floor(part.stage / 5) === Math.floor(state.stage / 5));
  return <main className="modeling-page"><div className="modeling-top"><button className="back" onClick={back}>← 모델링 선택</button><div><strong>수학적 모델링</strong><span>{state.study_set.name} · {state.subgroup.name}</span></div><span className="stage-label">{stageText(state.stage)}</span></div>
    <div className="progress" aria-label="실험 진행 상황">{[0, 1, 2, 3].map(q => <div className={Math.floor(state.stage / 5) === q ? 'current' : Math.floor(state.stage / 5) > q ? 'done' : ''} key={q}><span>{q + 1}번 문제</span><small>{Math.floor(state.stage / 5) === q ? `${state.stage % 5 + 1}/5 단계` : Math.floor(state.stage / 5) > q ? '완료' : '대기'}</small></div>)}</div>
    <div className="workbench"><section className="problem-pane"><div className="pane-heading"><span>문제</span><strong>{stageText(state.stage)}</strong></div><div className="problem-body"><p className="conversation-type">{shared ? '소그룹 공동 활동' : '친구와 함께하는 활동'}</p><h1>{Math.floor(state.stage / 5) + 1}번 문제</h1><div className="stem"><MathText value={phase?.stem || '관리자가 이 단계의 문제를 입력하지 않았습니다.'} /></div>{phase?.image_url && <ProtectedImage assetId={phase.image_url} alt={`${stageText(state.stage)} 문제 자료`} />}</div>
      <div className="prior-history">
        <h2>이 문제의 이전 대화</h2>
        <div>
          {previousHistory.length === 0 ? <p className="hint">이전 단계의 대화가 없습니다.</p> : previousHistory.map(part => (
            <section className="history-stage" key={part.stage}>
              <h3>{stageText(part.stage)}</h3>
              {part.messages.length === 0 ? <p className="hint">이 단계의 대화가 없습니다.</p>
                : part.messages.map(message => <p key={message.id}><b>{message.sender_name}</b> <MathText value={message.text} /></p>)}
            </section>
          ))}
        </div>
      </div>
    </section>
      <section className="chat-pane"><div className="pane-heading"><span>대화</span><strong>참여자 3명</strong></div><div className="messages" ref={messagesRef} aria-live="polite">{messages.length === 0 && <p className="chat-empty">문제를 읽고 첫 생각을 나눠보세요.</p>}{messages.map(message => <div className={`message ${message.is_mine ? 'mine' : ''}`} key={message.id}><span>{message.sender_name}{message.is_mine ? ' (나)' : ''} · {formatTime(message.created_at)}</span><p><MathText value={message.text} /></p></div>)}</div>
        {(state.typing?.length > 0 || sending) && <div className="typing-indicator" role="status"><span className="waiting-pulse" aria-hidden="true" />채팅 작성 중…</div>}
        {state.ready ? <div className="waiting" role="status"><span className="waiting-pulse" />{shared || state.stage === 14 ? '다른 친구가 넘어갈지 결정하고 있습니다.' : '다음 단계로 이동하고 있습니다.'}</div> : <form className="chat-form" onSubmit={send}><textarea ref={textareaRef} rows={2} aria-label="대화 입력" placeholder="생각을 입력하세요 · Shift+Enter로 줄바꿈" value={text} onChange={e => changeText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} disabled={busy} /><button disabled={busy || !text.trim()}>보내기</button></form>}
        <div className="chat-actions"><ErrorLine message={error} /><button className="primary" onClick={() => { setChoice(state.preference || ''); setPreferenceOpen(true); }} disabled={state.ready || busy}>다음 단계로 넘어가기</button></div>
      </section></div>
    {boundary !== null && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="다음 문제 안내"><div className="modal-card"><p className="section-label">문제 전환</p><h2>{Math.floor(boundary / 5)}번 문제를 마쳤습니다.</h2><p>이제 {Math.floor(boundary / 5) + 1}번 문제를 시작합니다.</p><button className="primary" onClick={() => { sessionStorage.setItem(`boundary-${subgroupId}-${boundary}`, 'seen'); setBoundary(null); }}>다음 문제 시작하기</button></div></div>}
    {preferenceOpen && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="도움이 된 참여자 선택"><div className="modal-card"><h2>이번 단계에서 누가 더 도움이 되었나요?</h2><p>한 명을 고른 뒤 다음 단계로 넘어가세요. 이후에는 이 단계에 채팅할 수 없습니다.</p><div className="preference-options">{Object.entries(state.candidates).map(([id, name]) => <label className="check" key={id}><input type="radio" name="preference" checked={choice === id} onChange={() => setChoice(id)} />{name}{id === state.own_candidate ? ' (나)' : ''}</label>)}</div><ErrorLine message={error} /><div className="modal-actions"><button className="secondary" onClick={() => setPreferenceOpen(false)} disabled={advancing}>취소</button><button className="primary" disabled={!choice || advancing} onClick={ready}>{advancing ? '저장 중…' : '선택하고 넘어가기'}</button></div></div></div>}
  </main>;
}

export default function App() {
  const saved = useRef((() => { try { return JSON.parse(sessionStorage.getItem('experiment-view') || '{}') as { view?: View; groupId?: string; subgroupId?: string; affectiveId?: string; geometryId?: string; mccbaId?: string }; } catch { return {}; } })());
  const [user, setUser] = useState<User | null>(null);
  const [home, setHome] = useState<Home | null>(null);
  const [view, setView] = useState<View>(saved.current.view || 'home');
  const [groupId, setGroupId] = useState(saved.current.groupId || '');
  const [subgroupId, setSubgroupId] = useState(saved.current.subgroupId || '');
  const [affectiveId, setAffectiveId] = useState(saved.current.affectiveId || '');
  const [geometryId, setGeometryId] = useState(saved.current.geometryId || '');
  const [mccbaId, setMccbaId] = useState(saved.current.mccbaId || '');
  const [accountEntry, setAccountEntry] = useState<'student' | 'teacher' | undefined>();
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState('');

  const loadHome = useCallback(async () => { const data = await api<Home>('/home'); setHome(data); setUser(data.user); }, []);
  useEffect(() => { sessionStorage.setItem('experiment-view', JSON.stringify({ view, groupId, subgroupId, affectiveId, geometryId, mccbaId })); }, [view, groupId, subgroupId, affectiveId, geometryId, mccbaId]);
  useEffect(() => { if (hasSession()) { loadHome().catch(e => { clearSession(); setView('home'); setError(e.message); }).finally(() => setAuthReady(true)); } else { setView('home'); setAuthReady(true); } }, [loadHome]);
  useEffect(() => { const expired = () => { setUser(null); setHome(null); setView('home'); setError('로그인이 만료되었습니다. 다시 로그인하세요.'); }; window.addEventListener('experiment-session-expired', expired); return () => window.removeEventListener('experiment-session-expired', expired); }, []);
  const backHome = () => { loadHome().catch(e => setError(e.message)); setView('home'); };
  const logout = () => { clearSession(); sessionStorage.removeItem('experiment-view'); setUser(null); setHome(null); setView('home'); setError(''); };

  if (!authReady) return <div className="boot">실험 플랫폼을 여는 중…</div>;
  if (!user || !home) return <Login onLogin={async () => { await loadHome(); setView('home'); }} initialError={error} />;
  if (!hasGrade(user) || !hasGender(user)) {
    return <ProfileSetup key={user.id} user={user} onLogout={logout} onSaved={profile => {
      setUser(profile);
      setHome(current => current ? { ...current, user: profile } : current);
    }} />;
  }
  return <><Header user={user} back={view === 'geometry' ? undefined : backHome} onLogout={logout} />
    {view === 'home' && <HomeView home={home} openAccounts={entry => { setAccountEntry(entry); setView('accounts'); }} openModelingAdmin={() => setView('modelingAdmin')} openModeling={() => setView('modelingSelect')} openAffective={() => setView(user.role === 'student' ? 'affectiveSelect' : 'affectiveAdmin')} openGeometry={() => setView(user.role === 'student' ? 'geometrySelect' : 'geometryAdmin')} openMccba={() => setView(user.role === 'student' ? 'mccbaSelect' : 'mccbaAdmin')} openResults={id => { setGroupId(id); setView('results'); }} openGeometryResults={id => { setGroupId(id); setView('geometryResults'); }} openMccbaResults={id => { setGroupId(id); setView('mccbaResults'); }} />}
    {view === 'accounts' && <AdminView key={`accounts-${accountEntry || 'groups'}`} scope="accounts" initialRole={accountEntry} back={backHome} />}
    {view === 'modelingAdmin' && <AdminView key="modelingAdmin" scope="modeling" isAdmin={user.role === 'admin'} back={backHome} />}
    {view === 'results' && <ResultsView groupId={groupId} user={user} back={backHome} openLogs={id => { setSubgroupId(id); setView('logs'); }} />}
    {view === 'logs' && <LogsView subgroupId={subgroupId} back={() => setView('results')} />}
    {view === 'modelingSelect' && <ModelingSelect open={id => { setSubgroupId(id); setView('modeling'); }} back={backHome} />}
    {view === 'modeling' && (subgroupId ? <ModelingView subgroupId={subgroupId} back={() => setView('modelingSelect')} /> : <ModelingSelect open={id => { setSubgroupId(id); setView('modeling'); }} back={backHome} />)}
    {view === 'affectiveAdmin' && <AffectiveAdmin back={backHome} />}
    {view === 'affectiveSelect' && <AffectiveSelect back={backHome} open={id => { setAffectiveId(id); setView('affective'); }} />}
    {view === 'affective' && (affectiveId ? <AffectiveStudentSurvey id={affectiveId} back={() => setView('affectiveSelect')} /> : <AffectiveSelect back={backHome} open={id => { setAffectiveId(id); setView('affective'); }} />)}
    {view === 'geometryAdmin' && <GeometryEditor back={backHome} />}
    {view === 'geometrySelect' && <GeometrySelect back={backHome} open={id => { setGeometryId(id); setView('geometry'); }} />}
    {view === 'geometry' && (geometryId ? <GeometryStudent id={geometryId} back={() => setView('geometrySelect')} /> : <GeometrySelect back={backHome} open={id => { setGeometryId(id); setView('geometry'); }} />)}
    {view === 'geometryResults' && <GeometryResults groupId={groupId} groupName={home.groups.find(group => group.id === groupId)?.name} back={backHome} />}
    {view === 'mccbaAdmin' && <MccbaEditor back={backHome} isAdmin={user.role === 'admin'} />}
    {view === 'mccbaSelect' && <MccbaSelect back={backHome} open={id => { setMccbaId(id); setView('mccba'); }} />}
    {view === 'mccba' && (mccbaId ? <MccbaStudent key={mccbaId} id={mccbaId} back={() => setView('mccbaSelect')} /> : <MccbaSelect back={backHome} open={id => { setMccbaId(id); setView('mccba'); }} />)}
    {view === 'mccbaResults' && <MccbaResults groupId={groupId} groupName={home.groups.find(group => group.id === groupId)?.name} back={backHome} />}
  </>;
}
