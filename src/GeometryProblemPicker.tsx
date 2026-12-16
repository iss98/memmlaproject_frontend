import { useState } from 'react';
import { DataBoard, SearchSelect } from './AdminUI';
import { MathText } from './MathText';

type Catalog = { id: string; name: string; description: string; source_ids?: string[] };
type Candidate = {
  id: string; title?: string; stem: string; course?: string; difficulty: string;
  cognitive_attribute_ids?: string[]; misconception_ids?: string[];
  target_cognitive_element_ids?: string[]; target_misconception_ids?: string[];
  steps?: unknown[]; hints?: { image: string }[];
};

function hasCatalog(problem: Candidate, item: Catalog, kind: 'attributes' | 'misconceptions') {
  const linked = kind === 'attributes' ? problem.cognitive_attribute_ids : problem.misconception_ids;
  const targets = kind === 'attributes' ? problem.target_cognitive_element_ids : problem.target_misconception_ids;
  const aliases = [item.id, item.name, ...(item.source_ids || [])];
  return !!linked?.includes(item.id) || !!targets?.some(id => aliases.includes(id));
}

export function GeometryProblemPicker({ problems, attributes, misconceptions, selected, disabled, onToggle }: {
  problems: Candidate[]; attributes: Catalog[]; misconceptions: Catalog[]; selected: string[];
  disabled: boolean; onToggle: (id: string) => void;
}) {
  const [difficulty, setDifficulty] = useState('');
  const [course, setCourse] = useState('');
  const [attribute, setAttribute] = useState('');
  const [misconception, setMisconception] = useState('');
  const [selection, setSelection] = useState('');
  const courses = [...new Set(problems.map(item => item.course).filter((value): value is string => !!value))].sort();
  const catalogNames = (item: Candidate, kind: 'attributes' | 'misconceptions') =>
    (kind === 'attributes' ? attributes : misconceptions).filter(catalog => hasCatalog(item, catalog, kind)).map(catalog => catalog.name).join(', ');
  const filtered = problems.filter(item => (!difficulty || item.difficulty === difficulty) && (!course || item.course === course)
    && (!attribute || attributes.some(catalog => catalog.id === attribute && hasCatalog(item, catalog, 'attributes')))
    && (!misconception || misconceptions.some(catalog => catalog.id === misconception && hasCatalog(item, catalog, 'misconceptions')))
    && (!selection || selected.includes(item.id) === (selection === 'selected')));
  return <div className="geometry-problem-picker">
    <p className="hint">제목·문제 본문·인지요소·오개념으로 검색하세요. 검색과 필터를 바꿔도 선택한 문제와 순서는 유지됩니다.</p>
    <DataBoard title="세트에 넣을 문제" items={filtered} rowKey={item => item.id}
      filterKey={[difficulty, course, attribute, misconception, selection].join('|')}
      searchPlaceholder="제목, 본문, 인지요소·오개념 이름 또는 코드"
      searchText={item => [item.title, item.stem, item.course, item.id, catalogNames(item, 'attributes'), catalogNames(item, 'misconceptions'), ...(item.target_cognitive_element_ids || []), ...(item.target_misconception_ids || [])].join(' ')}
      actions={<span aria-live="polite">전체 {problems.length}개 중 선택 {selected.length}개</span>}
      filters={<>
        <label>난이도<select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">전체 난이도</option><option value="easy">easy</option><option value="medium">medium</option><option value="difficult">difficult</option></select></label>
        <SearchSelect label="과정" value={course} onChange={setCourse} placeholder="전체 과정" options={courses.map(value => ({ value, label: value }))} />
        <label>선택 상태<select value={selection} onChange={e => setSelection(e.target.value)}><option value="">전체 문제</option><option value="selected">선택한 문제</option><option value="unselected">미선택 문제</option></select></label>
        <SearchSelect label="인지요소 필터" value={attribute} onChange={setAttribute} placeholder="전체 인지요소" options={attributes.map(item => ({ value: item.id, label: item.name, detail: `${item.description} ${(item.source_ids || []).join(' ')}` }))} />
        <SearchSelect label="오개념 필터" value={misconception} onChange={setMisconception} placeholder="전체 오개념" options={misconceptions.map(item => ({ value: item.id, label: item.name, detail: `${item.description} ${(item.source_ids || []).join(' ')}` }))} />
        {(difficulty || course || attribute || misconception || selection) && <button type="button" className="text-button" onClick={() => { setDifficulty(''); setCourse(''); setAttribute(''); setMisconception(''); setSelection(''); }}>필터 초기화</button>}
      </>}
      columns={[
        { label: '선택', render: item => <input type="checkbox" aria-label={`${item.title || item.stem.slice(0, 50)} 선택`} checked={selected.includes(item.id)} disabled={disabled} onChange={() => onToggle(item.id)} /> },
        { label: '문제', render: item => <><strong>{item.title || item.stem.slice(0, 80)}</strong><details className="picker-preview"><summary>문제 내용 보기</summary><MathText value={item.stem} /></details></> },
        { label: '과정 / 난이도', render: item => <>{item.course || '미지정'}<small>{item.difficulty || '미입력'}</small></> },
        { label: '인지요소 / 오개념', render: item => <><span>{catalogNames(item, 'attributes') || item.target_cognitive_element_ids?.join(', ') || '인지요소 없음'}</span><small>{catalogNames(item, 'misconceptions') || item.target_misconception_ids?.join(', ') || '오개념 없음'}</small></> },
        { label: '스캐폴딩', render: item => item.steps?.length && item.hints?.length && item.hints.every(hint => hint.image) ? '준비됨' : '미등록 / 미완료' },
      ]}
    />
  </div>;
}
