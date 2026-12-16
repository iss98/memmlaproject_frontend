import { useEffect, useId, useState, type ReactNode } from 'react';

const PAGE_SIZE = 20;
export type SelectOption = { value: string; label: string; detail?: string; disabled?: boolean };
export const matchesSearch = (text: string, query: string) => query.trim().toLocaleLowerCase().split(/\s+/).every(word => text.toLocaleLowerCase().includes(word));

function Pagination({ total, page, onPage }: { total: number; page: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return <div className="board-pagination"><span>{total ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} / ${total}개` : '0개'}</span><nav aria-label="페이지 이동"><button type="button" className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>이전</button><span aria-live="polite">{page} / {pages}</span><button type="button" className="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>다음</button></nav></div>;
}

export function DataBoard<T>({ title, items, rowKey, searchText, columns, actions, filters, filterKey = '', empty = '등록된 항목이 없습니다.', searchPlaceholder = '이름이나 내용 검색' }: {
  title: string; items: T[]; rowKey: (item: T) => string; searchText: (item: T) => string;
  columns: { label: string; render: (item: T) => ReactNode; className?: string }[];
  actions?: ReactNode; filters?: ReactNode; filterKey?: string; empty?: string; searchPlaceholder?: string;
}) {
  const [query, setQuery] = useState(''); const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [query, filterKey]);
  const filtered = items.filter(item => matchesSearch(searchText(item), query));
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  return <section className="panel data-board" aria-label={title}>
    <header className="board-heading"><div><h2>{title}</h2><span>{items.length}개 항목 · 페이지당 {PAGE_SIZE}개</span></div>{actions && <div className="board-actions">{actions}</div>}</header>
    <div className="board-toolbar"><label className="board-search">검색<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={`${title} 검색`} /></label>{filters}</div>
    <div className="board-table-scroll"><table className="board-table"><thead><tr>{columns.map((column, index) => <th className={column.className} scope="col" key={index}>{column.label}</th>)}</tr></thead><tbody>{rows.map(item => <tr key={rowKey(item)}>{columns.map((column, index) => <td className={column.className} key={index}>{column.render(item)}</td>)}</tr>)}</tbody></table></div>
    {!rows.length && <p className="board-empty">{items.length ? '조건에 맞는 항목이 없습니다. 검색어나 필터를 바꿔 주세요.' : empty}</p>}
    <Pagination total={filtered.length} page={current} onPage={setPage} />
  </section>;
}

export function SearchSelect({ label, value, options, onChange, placeholder = '선택하세요', disabled = false, required = false }: {
  label: string; value: string; options: SelectOption[]; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; required?: boolean;
}) {
  const id = useId(); const [query, setQuery] = useState('');
  const filtered = options.filter(option => matchesSearch(`${option.label} ${option.detail || ''}`, query));
  const selected = options.find(option => option.value === value);
  return <div className="search-select"><label htmlFor={id}>{label}</label>{(options.length > PAGE_SIZE || !!query) && <input type="search" disabled={disabled} aria-label={`${label} 검색`} placeholder={`${label} 검색`} value={query} onChange={e => setQuery(e.target.value)} />}
    <select id={id} value={value} disabled={disabled} required={required} onChange={e => onChange(e.target.value)}><option value="">{placeholder}</option>{selected && !filtered.some(option => option.value === value) && <option value={selected.value}>{selected.label}</option>}{filtered.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select>
    {query && !filtered.length && <small className="hint">조건에 맞는 항목이 없습니다.</small>}
  </div>;
}

export function ChoiceList({ label, options, selected, onToggle, disabled = false, isDisabled }: {
  label: string; options: SelectOption[]; selected: string[]; onToggle: (value: string) => void; disabled?: boolean; isDisabled?: (value: string) => boolean;
}) {
  const [query, setQuery] = useState(''); const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [query]);
  const filtered = options.filter(option => matchesSearch(`${option.label} ${option.detail || ''}`, query));
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  return <div className="choice-list" role="group" aria-label={label}>
    <div className="choice-list-toolbar"><input type="search" aria-label={`${label} 검색`} placeholder={`${label} 검색`} value={query} disabled={disabled} onChange={e => setQuery(e.target.value)} /><span>선택 {selected.length}개</span></div>
    {!!selected.length && <p className="choice-summary">{options.filter(option => selected.includes(option.value)).slice(0, 3).map(option => option.label).join(', ')}{selected.length > 3 ? ` 외 ${selected.length - 3}개` : ''}</p>}
    {filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(option => <label className="check choice-row" key={option.value}><input type="checkbox" checked={selected.includes(option.value)} disabled={disabled || option.disabled || isDisabled?.(option.value)} onChange={() => onToggle(option.value)} /><span>{option.label}{option.detail && <small>{option.detail}</small>}</span></label>)}
    {!filtered.length && <p className="hint">표시할 항목이 없습니다.</p>}
    {options.length > PAGE_SIZE && <Pagination total={filtered.length} page={current} onPage={setPage} />}
  </div>;
}

export function EditorNavigation({ editing, onList, title = '새로 만들기' }: { editing: boolean; onList: () => void; title?: string }) {
  return <div className="editor-navigation"><button type="button" className="text-button" onClick={onList}>← 목록으로</button><span>{editing ? '항목 수정' : title}</span></div>;
}
