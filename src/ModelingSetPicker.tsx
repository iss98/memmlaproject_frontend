import { useState } from 'react';
import { DataBoard, SearchSelect } from './AdminUI';
import { MathText } from './MathText';

type Problem = { id: string; name: string; catalog_task_id?: string | null; phases: { stem: string }[] };

export function ModelingSetPicker({ problems, catalog, selected, disabled, onChange }: {
  problems: Problem[]; catalog: { id: string; name: string }[]; selected: string[];
  disabled: boolean; onChange: (ids: string[]) => void;
}) {
  const [slot, setSlot] = useState(0);
  const [source, setSource] = useState('');
  const [selection, setSelection] = useState('');
  const sourceName = (item: Problem) => catalog.find(task => task.id === item.catalog_task_id)?.name || '직접 등록';
  function choose(id: string) {
    const next = Array.from({ length: 4 }, (_, index) => index === slot ? id : selected[index] || '');
    onChange(next);
    const empty = next.findIndex((value, index) => !value && index > slot);
    if (empty >= 0) setSlot(empty);
  }
  return <div className="modeling-set-picker">
    <p className="hint">먼저 넣을 순서를 고르고, 검색한 문제에서 ‘넣기’를 누르세요. 같은 문제를 중복 선택할 수 없습니다.</p>
    <div className="modeling-set-slots" role="group" aria-label="모델링 문제 순서">{[0, 1, 2, 3].map(index => <button type="button" key={index} disabled={disabled} aria-pressed={slot === index} className={slot === index ? 'active' : ''} onClick={() => setSlot(index)}><strong>{index + 1}번 문제</strong><span>{problems.find(item => item.id === selected[index])?.name || (selected[index] ? '목록에 없는 문제' : '아직 선택하지 않음')}</span></button>)}</div>
    <div className="picker-slot-actions"><strong>현재 {slot + 1}번 문제 선택 중</strong>{selected[slot] && <button type="button" className="text-button" disabled={disabled} onClick={() => onChange(Array.from({ length: 4 }, (_, index) => index === slot ? '' : selected[index] || ''))}>{slot + 1}번 선택 해제</button>}</div>
    <DataBoard title="모델링 세트에 넣을 문제" items={problems.filter(item => (!source || (source === '__custom__' ? !item.catalog_task_id : item.catalog_task_id === source)) && (!selection || selected.includes(item.id) === (selection === 'selected')))}
      rowKey={item => item.id} filterKey={`${source}|${selection}`} searchPlaceholder="문제 이름 또는 단계별 본문 검색" searchText={item => `${item.name} ${sourceName(item)} ${item.phases.map(phase => phase.stem).join(' ')}`}
      filters={<><SearchSelect label="모델링 원본 과제" value={source} onChange={setSource} placeholder="전체 과제" options={[{ value: '__custom__', label: '직접 등록' }, ...catalog.map(item => ({ value: item.id, label: item.name }))]} /><label>선택 상태<select value={selection} onChange={e => setSelection(e.target.value)}><option value="">전체 문제</option><option value="selected">선택한 문제</option><option value="unselected">미선택 문제</option></select></label>{(source || selection) && <button type="button" className="text-button" onClick={() => { setSource(''); setSelection(''); }}>필터 초기화</button>}</>}
      columns={[
        { label: '문제', render: item => <><strong>{item.name}</strong><details className="picker-preview"><summary>단계별 내용 보기</summary>{item.phases.map((phase, index) => <div key={index}><strong>{index + 1}단계</strong><MathText value={phase.stem} /></div>)}</details></> },
        { label: '원본 과제', render: sourceName },
        { label: '선택한 순서', render: item => selected.includes(item.id) ? `${selected.indexOf(item.id) + 1}번 문제` : '미선택' },
        { label: '선택', render: item => <button type="button" className="secondary" disabled={disabled || selected.includes(item.id)} onClick={() => choose(item.id)}>{selected.includes(item.id) ? '선택됨' : `${slot + 1}번에 넣기`}</button> },
      ]}
    />
  </div>;
}
