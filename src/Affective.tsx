import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, post } from './client';
import { ChoiceList, DataBoard, EditorNavigation, SearchSelect } from './AdminUI';

type Factor = { id: string; name: string; questions: string[]; created_at?: string; updated_at?: string; can_edit?: boolean };
type Page = { factors: Factor[] };
type Survey = { id: string; title: string; pages: Page[]; likert_labels: string[]; student_ids: string[]; group_ids: string[]; created_at: string };
type Student = { id: string; display_name: string; username: string; group_id: string };
type Group = { id: string; name: string };
type EditorData = { factors: Factor[]; surveys: Survey[]; students: Student[]; groups: Group[] };
type MySurvey = { id: string; title: string; page_count: number; page_index: number; submitted_at?: string };
type StudentSurvey = { id: string; title: string; pages: Page[]; likert_labels: string[]; page_index: number; answers: Record<string, number>; question_order: string[]; submitted_at?: string };
type SurveyResults = { survey: StudentSurvey; responses: { student_id: string; student_name: string; page_index: number; answers: Record<string, number>; submitted_at?: string }[] };

const formatTime = (value?: string) => value ? new Date(value).toLocaleString('ko-KR') : '없음';
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'ko', { numeric: true });
const byTitle = <T extends { title: string }>(a: T, b: T) => a.title.localeCompare(b.title, 'ko', { numeric: true });
const initialLabels = ['전혀 그렇지 않다', '그렇지 않다', '보통이다', '그렇다', '매우 그렇다'];
function labelsFor(count: number) {
  if (count === 4) return ['전혀 그렇지 않다', '그렇지 않다', '그렇다', '매우 그렇다'];
  if (count === 5) return initialLabels;
  if (count === 7) return ['전혀 그렇지 않다', '그렇지 않다', '약간 그렇지 않다', '보통이다', '약간 그렇다', '그렇다', '매우 그렇다'];
  return Array.from({ length: count }, (_, index) => `${index + 1}점`);
}
function ErrorLine({ message }: { message: string }) { return message ? <p className="error" role="alert">{message}</p> : null; }

export function AffectiveAdmin({ back }: { back: () => void }) {
  const [data, setData] = useState<EditorData | null>(null);
  const [tab, setTab] = useState<'factors' | 'surveys' | 'results'>('factors');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [factorId, setFactorId] = useState('');
  const [factorName, setFactorName] = useState('');
  const [questions, setQuestions] = useState<string[]>(['', '', '']);
  const [title, setTitle] = useState('');
  const [pages, setPages] = useState<string[][]>([[]]);
  const [labels, setLabels] = useState(initialLabels);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [resultId, setResultId] = useState('');
  const [results, setResults] = useState<SurveyResults | null>(null);
  const [resultStudent, setResultStudent] = useState('');
  const [pane, setPane] = useState<'list' | 'edit'>('list');
  const [resultGroup, setResultGroup] = useState('');
  const [resultStatus, setResultStatus] = useState('');
  const resultRequest = useRef(0);

  const refresh = useCallback(async () => {
    const next = await api<EditorData>('/affective/editor');
    setData({ factors: next.factors.sort(byName), surveys: next.surveys.sort(byTitle),
      students: next.students.sort((a, b) => a.display_name.localeCompare(b.display_name, 'ko', { numeric: true })),
      groups: next.groups.sort(byName) });
  }, []);
  useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);

  function editFactor(factor: Factor) {
    setPane('edit');
    setFactorId(factor.id); setFactorName(factor.name); setQuestions([...factor.questions]);
    setTab('factors'); setError(''); setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function resetFactor() { setFactorId(''); setFactorName(''); setQuestions(['', '', '']); }
  async function saveFactor(event: FormEvent) {
    event.preventDefault();
    if (busy || !factorName.trim() || questions.some(q => !q.trim())) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const body = { name: factorName.trim(), questions: questions.map(q => q.trim()) };
      if (factorId) await api(`/affective/factors/${factorId}`, { method: 'PUT', body: JSON.stringify(body) });
      else await post('/affective/factors', body);
      await refresh(); setNotice(factorId ? 'factor를 수정했습니다.' : 'factor를 만들었습니다.'); resetFactor(); setPane('list');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function changePageCount(value: number) {
    const count = Math.max(1, Math.min(20, value || 1));
    setPages(current => Array.from({ length: count }, (_, index) => current[index] || []));
  }
  function toggleFactor(pageIndex: number, id: string) {
    setPages(current => current.map((page, index) => index === pageIndex
      ? page.includes(id) ? page.filter(item => item !== id) : [...page, id] : page));
  }
  function toggleGroup(id: string) {
    setGroupIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }
  async function saveSurvey(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || pages.some(page => page.length === 0) || labels.some(label => !label.trim()) || !groupIds.length) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await post('/affective/surveys', {
        title: title.trim(), pages: pages.map(factor_ids => ({ factor_ids })),
        likert_labels: labels.map(label => label.trim()), group_ids: groupIds,
      });
      await refresh(); setNotice('설문을 만들고 선택한 그룹에 배정했습니다.');
      setTitle(''); setPages([[]]); setLabels(initialLabels); setGroupIds([]);
      setPane('list');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function openResults(id: string) {
    const request = ++resultRequest.current;
    setResultId(id); setTab('results'); setResults(null); setError('');
    setResultStudent(''); setResultGroup(''); setResultStatus('');
    if (!id) return;
    try {
      const result = await api<SurveyResults>(`/affective/surveys/${id}/results`);
      result.responses.sort((a, b) => a.student_name.localeCompare(b.student_name, 'ko', { numeric: true }));
      if (request === resultRequest.current) setResults(result);
    } catch (e) { if (request === resultRequest.current) setError((e as Error).message); }
  }
  const selectedResponse = results?.responses.find(response => response.student_id === resultStudent);
  const chosenFactors = pages.flat();
  const visibleResponses = results?.responses.filter(response => (!resultGroup || data?.students.some(student => student.id === response.student_id && student.group_id === resultGroup)) && (!resultStatus || (resultStatus === 'submitted' ? !!response.submitted_at : !response.submitted_at))) || [];
  return <main className="page affective-page management-page"><button className="back" onClick={back}>← 실험 선택으로</button>
    <div className="page-intro compact"><p className="section-label">정의적 영역 설문</p><h1>설문 관리</h1><p>문항과 설문을 관리하고 그룹·학생별 응답을 확인합니다.</p></div>
    <nav className="tabs" aria-label="설문 관리"><button className={tab === 'factors' ? 'active' : ''} onClick={() => { setTab('factors'); setPane('list'); }}>factor 문항</button><button className={tab === 'surveys' ? 'active' : ''} onClick={() => { setTab('surveys'); setPane('list'); }}>설문 구성</button><button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>응답 결과</button></nav>
    <ErrorLine message={error} />{notice && <p className="success" role="status">{notice}</p>}
    {!data && !error && <p>설문 자료를 불러오는 중…</p>}
    {pane === 'edit' && tab !== 'results' && <EditorNavigation editing={!!factorId} onList={() => setPane('list')} />}
    {data && tab === 'factors' && <div className="admin-content">{pane === 'edit' && <section className="panel"><h2>{factorId ? 'factor 수정' : 'factor 만들기'}</h2><form onSubmit={saveFactor}>
      <label>factor 이름<input required maxLength={100} value={factorName} onChange={e => setFactorName(e.target.value)} placeholder="예: 수학 학습 자신감" /></label>
      <label>문항 개수<input type="number" min={1} max={100} value={questions.length} onChange={e => { const count = Math.max(1, Math.min(100, Number(e.target.value) || 1)); setQuestions(current => Array.from({ length: count }, (_, index) => current[index] || '')); }} /></label>
      {questions.map((question, index) => <label key={index}>{index + 1}번 문항<textarea rows={2} required maxLength={1000} value={question} onChange={e => setQuestions(current => current.map((item, i) => i === index ? e.target.value : item))} placeholder="학생에게 보여 줄 문항을 입력하세요" /></label>)}
      <div className="editor-actions"><button className="primary" disabled={busy || !factorName.trim() || questions.some(q => !q.trim())}>{busy ? '저장 중…' : factorId ? 'factor 수정 저장' : 'factor 저장'}</button>{factorId && <button className="secondary" type="button" onClick={resetFactor}>취소</button>}</div>
    </form></section>}{pane === 'list' && <DataBoard title="factor 문항 게시판" items={data.factors} rowKey={item => item.id} searchText={item => `${item.name} ${item.questions.join(' ')}`} actions={<button className="primary" onClick={() => { resetFactor(); setPane('edit'); }}>factor 만들기</button>} columns={[
      { label: 'factor', render: item => <strong>{item.name}</strong> }, { label: '문항 수', className: 'board-number', render: item => `${item.questions.length}개` },
      { label: '최근 수정', render: item => formatTime(item.updated_at || item.created_at) }, { label: '관리', render: item => item.can_edit ? <button className="text-button" onClick={() => editFactor(item)}>수정</button> : '조회 전용' },
    ]} />}</div>}
    {data && tab === 'surveys' && <div className="admin-content">{pane === 'edit' && <section className="panel survey-builder"><h2>새 설문</h2><form onSubmit={saveSurvey}>
      <label>설문 이름<input required value={title} onChange={e => setTitle(e.target.value)} placeholder="예: 수학 학습 경험 설문" /></label>
      <label>페이지 수<input type="number" min={1} max={20} value={pages.length} onChange={e => changePageCount(Number(e.target.value))} /></label>
      {pages.map((factorIds, pageIndex) => <fieldset key={pageIndex}><legend>{pageIndex + 1}페이지에 넣을 factor</legend><ChoiceList label={`${pageIndex + 1}페이지 factor`} options={data.factors.map(factor => ({ value: factor.id, label: factor.name, detail: `${factor.questions.length}문항` }))} selected={factorIds} isDisabled={id => !factorIds.includes(id) && chosenFactors.includes(id)} onToggle={id => toggleFactor(pageIndex, id)} />{data.factors.length === 0 && <p className="hint">factor를 먼저 만들어 주세요.</p>}</fieldset>)}
      <fieldset><legend>리커트 척도</legend><label>척도 단계 수<select value={labels.length} onChange={e => setLabels(labelsFor(Number(e.target.value)))}>{Array.from({ length: 9 }, (_, index) => index + 2).map(count => <option value={count} key={count}>{count}점 척도</option>)}</select></label><div className="likert-labels">{labels.map((label, index) => <label key={index}>{index + 1}점 문구<input required value={label} onChange={e => setLabels(current => current.map((item, i) => i === index ? e.target.value : item))} /></label>)}</div></fieldset>
      <fieldset><legend>참여 그룹 배정 ({groupIds.length}개)</legend><p className="hint">선택한 그룹의 학생 전체가 참여합니다. 나중에 그룹에 들어오는 학생도 자동으로 포함됩니다.</p><ChoiceList label="설문 참여 그룹" options={data.groups.map(group => ({ value: group.id, label: group.name, detail: `현재 ${data.students.filter(student => student.group_id === group.id).length}명` }))} selected={groupIds} onToggle={toggleGroup} />{data.groups.length === 0 && <p className="hint">배정할 그룹이 없습니다.</p>}</fieldset>
      <button className="primary" disabled={busy || !title.trim() || pages.some(page => page.length === 0) || !groupIds.length || labels.some(label => !label.trim())}>{busy ? '만드는 중…' : '설문 만들고 배정하기'}</button>
    </form></section>}{pane === 'list' && <DataBoard title="설문 게시판" items={data.surveys} rowKey={item => item.id} searchText={item => `${item.title} ${item.group_ids?.map(id => data.groups.find(group => group.id === id)?.name).join(' ')}`} actions={<button className="primary" onClick={() => setPane('edit')}>설문 만들기</button>} columns={[
      { label: '설문 이름', render: item => <strong>{item.title}</strong> }, { label: '구성', render: item => `${item.pages.length}페이지 · ${item.likert_labels.length}점 척도` },
      { label: '참여 그룹', render: item => <span className="board-clamp">{item.group_ids?.map(id => data.groups.find(group => group.id === id)?.name || id).join(', ')}</span> },
      { label: '등록', render: item => formatTime(item.created_at) }, { label: '결과', render: item => <button className="text-button" onClick={() => void openResults(item.id)}>응답 보기</button> },
    ]} />}</div>}
    {data && tab === 'results' && <section className="panel survey-results"><h2>응답 결과</h2><div className="dashboard-filters"><SearchSelect label="설문" value={resultId} onChange={id => void openResults(id)} options={data.surveys.map(survey => ({ value: survey.id, label: survey.title }))} />
      {results && <><SearchSelect label="소속 그룹" value={resultGroup} onChange={value => { setResultGroup(value); setResultStudent(''); }} placeholder="전체 그룹" options={data.groups.filter(group => data.surveys.find(survey => survey.id === resultId)?.group_ids?.includes(group.id)).map(group => ({ value: group.id, label: group.name }))} />
      <label>제출 상태<select value={resultStatus} onChange={e => { setResultStatus(e.target.value); setResultStudent(''); }}><option value="">전체 상태</option><option value="submitted">제출 완료</option><option value="pending">미제출</option></select></label>
      <SearchSelect label="학생" value={resultStudent} onChange={setResultStudent} options={visibleResponses.map(response => ({ value: response.student_id, label: `${response.student_name} · ${response.submitted_at ? '제출 완료' : `${response.page_index}/${results.survey.pages.length}페이지`}` }))} /></>}
      </div>{!resultId && <p className="board-empty">설문을 선택한 뒤 그룹과 학생으로 응답을 찾으세요.</p>}
      {resultId && !results && !error && <p>응답을 불러오는 중…</p>}{results && <><p className="result-count">선택 범위 {visibleResponses.length}명 · 제출 완료 {visibleResponses.filter(response => response.submitted_at).length}명 · 미제출 {visibleResponses.filter(response => !response.submitted_at).length}명</p>{!resultStudent && <p className="board-empty">학생을 선택하면 문항별 응답을 표시합니다.</p>}
        {selectedResponse && <div className="survey-answer-detail"><h3>{selectedResponse.student_name}의 응답</h3>{results.survey.pages.map((page, pageIndex) => <section key={pageIndex}><h4>{pageIndex + 1}페이지</h4>{page.factors.map(factor => <div key={factor.id}><h5>{factor.name}</h5>{factor.questions.map((question, index) => { const score = selectedResponse.answers[`${factor.id}:${index}`]; return <div className="survey-answer-row" key={index}><span>{question}</span><strong>{score ? `${score}점 · ${results.survey.likert_labels[score - 1]}` : '미응답'}</strong></div>; })}</div>)}</section>)}</div>}
      </>}
    </section>}
  </main>;
}

export function AffectiveSelect({ back, open }: { back: () => void; open: (id: string) => void }) {
  const [surveys, setSurveys] = useState<MySurvey[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<MySurvey[]>('/affective/my').then(setSurveys).catch(e => setError(e.message)); }, []);
  return <main className="page affective-page"><button className="back" onClick={back}>← 실험 선택으로</button><div className="page-intro compact"><p className="section-label">정의적 영역 설문</p><h1>참여할 설문 선택</h1><p>배정된 설문을 선택해 응답하세요.</p></div><ErrorLine message={error} />
    {!surveys && !error && <p>설문을 불러오는 중…</p>}{surveys?.length === 0 && <p className="empty">아직 배정된 설문이 없습니다.</p>}
    <div className="modeling-choices">{surveys?.map(survey => <button className="modeling-choice" key={survey.id} onClick={() => open(survey.id)}><strong>{survey.title}</strong><span>{survey.submitted_at ? '제출 완료' : survey.page_index ? `${survey.page_index}/${survey.page_count}페이지 완료 · 이어하기` : `${survey.page_count}페이지 · 시작하기`}</span></button>)}</div>
  </main>;
}

export function AffectiveStudentSurvey({ id, back }: { id: string; back: () => void }) {
  const [survey, setSurvey] = useState<StudentSurvey | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const next = await api<StudentSurvey>(`/affective/surveys/${id}`);
    setSurvey(next); setAnswers(next.answers);
  }, [id]);
  useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!survey || busy || survey.submitted_at) return;
    const page = survey.pages[survey.page_index];
    const keys = page.factors.flatMap(factor => factor.questions.map((_, index) => `${factor.id}:${index}`));
    if (keys.some(key => !answers[key])) { setError('이 페이지의 모든 문항에 응답하세요.'); return; }
    setBusy(true); setError('');
    try {
      await post(`/affective/surveys/${id}/pages/${survey.page_index}`, { answers: Object.fromEntries(keys.map(key => [key, answers[key]])) });
      await refresh(); window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (!survey) return <main className="page"><button className="back" onClick={back}>← 설문 목록으로</button><p>설문을 불러오는 중…</p><ErrorLine message={error} /></main>;
  if (survey.submitted_at) return <main className="page"><button className="back" onClick={back}>← 설문 목록으로</button><div className="empty-state"><span className="finish-symbol">✓</span><h1>설문을 제출했습니다.</h1><p>제출 시각: {formatTime(survey.submitted_at)}</p></div></main>;
  const page = survey.pages[survey.page_index];
  const questions = page.factors.flatMap(factor => factor.questions.map((question, index) => ({ key: `${factor.id}:${index}`, question })));
  const byKey = new Map(questions.map(item => [item.key, item]));
  const ordered = survey.question_order?.length === questions.length
    ? survey.question_order.map(key => byKey.get(key)).filter((item): item is { key: string; question: string } => !!item)
    : questions;
  const total = ordered.length;
  const completed = ordered.filter(item => !!answers[item.key]).length;
  return <main className="page affective-page"><button className="back" onClick={back}>← 설문 목록으로</button><div className="page-intro compact"><p className="section-label">정의적 영역 설문</p><h1>{survey.title}</h1><p>{survey.page_index + 1} / {survey.pages.length}페이지 · {completed} / {total}문항 응답</p></div>
    <div className="survey-page-progress" role="progressbar" aria-valuenow={survey.page_index + 1} aria-valuemin={1} aria-valuemax={survey.pages.length}><span style={{ width: `${(survey.page_index + 1) / survey.pages.length * 100}%` }} /></div>
    <form onSubmit={submit}><section className="panel survey-factor"><h2>문항</h2>{ordered.map(({ key, question }, index) => <fieldset className="survey-question" key={key}><legend>{index + 1}. {question}</legend><div className="survey-options">{survey.likert_labels.map((label, optionIndex) => <label className="survey-option" key={optionIndex}><input type="radio" name={key} value={optionIndex + 1} checked={answers[key] === optionIndex + 1} onChange={() => setAnswers(current => ({ ...current, [key]: optionIndex + 1 }))} /><span>{optionIndex + 1}</span><small>{label}</small></label>)}</div></fieldset>)}</section>
      <ErrorLine message={error} /><div className="survey-submit"><p>페이지를 저장하면 이전 페이지의 응답은 수정할 수 없습니다.</p><button className="primary" disabled={busy || completed !== total}>{busy ? '저장 중…' : survey.page_index + 1 === survey.pages.length ? '설문 제출하기' : '저장하고 다음 페이지'}</button></div>
    </form>
  </main>;
}
