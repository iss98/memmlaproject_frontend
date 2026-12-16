import { useMemo, useState, type ReactNode } from 'react';
import { DataBoard } from './AdminUI';

type DirectoryUser = { id: string; username: string; display_name: string; role: string; group_id?: string; group_ids?: string[]; grade?: number | null; gender?: string | null };
type DirectoryGroup = { id: string; name: string; experiment_ids: string[] };
const roleName = (role: string) => ({ student: '학생', teacher: '교사', admin: '관리자' }[role] || role);
const experimentName = (id: string) => ({ modeling: '수학적 모델링', geometry: '기하문제풀이', mccba: 'MCCBA', affective: '정의적 영역 설문' }[id] || id);

export function accountRanges(users: DirectoryUser[]) {
  const ids = users.filter(user => user.role === 'student' && user.username === user.display_name).map(user => user.username).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  const ranges: string[] = [];
  let start = 0;
  while (start < ids.length) {
    const first = ids[start].match(/^(.*?)(\d+)$/); let end = start;
    if (first) while (end + 1 < ids.length) {
      const next = ids[end + 1].match(/^(.*?)(\d+)$/);
      if (!next || next[1] !== first[1] || next[2].length !== first[2].length || Number(next[2]) !== Number(first[2]) + end - start + 1) break;
      end++;
    }
    ranges.push(end > start ? `${ids[start]} ~ ${ids[end]}` : ids[start]); start = end + 1;
  }
  return ranges;
}

export function AccountDirectory({ groups, users, actions }: { groups: DirectoryGroup[]; users: DirectoryUser[]; actions?: ReactNode }) {
  const [selected, setSelected] = useState(''); const [role, setRole] = useState('');
  const byGroup = useMemo(() => {
    const result = new Map<string, DirectoryUser[]>(groups.map(group => [group.id, []]));
    result.set('__unassigned__', []);
    for (const user of users) {
      const ids = [...new Set([user.group_id, ...(user.group_ids || [])])].filter((id): id is string => !!id && result.has(id));
      for (const id of ids.length ? ids : ['__unassigned__']) result.get(id)!.push(user);
    }
    return result;
  }, [groups, users]);
  const members = (id: string) => byGroup.get(id) || [];
  const unassigned = members('__unassigned__');
  const rows = [...groups, ...(unassigned.length ? [{ id: '__unassigned__', name: '그룹 미지정 계정', experiment_ids: [] }] : [])];
  const group = rows.find(item => item.id === selected); const current = members(selected);
  if (group) return <div className="account-directory"><div className="editor-navigation"><button className="text-button" onClick={() => { setSelected(''); setRole(''); }}>← 그룹 목록으로</button><strong>{group.name}</strong></div>
    <div className="directory-summary"><span>학생 <strong>{current.filter(user => user.role === 'student').length}명</strong></span><span>교사 <strong>{current.filter(user => user.role === 'teacher').length}명</strong></span><p>{accountRanges(current).join(', ') || '번호형 학생 계정 없음'}</p>{group.experiment_ids.length > 0 && <p>참여 실험: {group.experiment_ids.map(experimentName).join(', ')}</p>}</div>
    <DataBoard title="그룹 구성원" items={current.filter(user => !role || user.role === role)} rowKey={user => user.id} searchText={user => `${user.username} ${user.display_name} ${roleName(user.role)}`} filterKey={role} searchPlaceholder="이름 또는 아이디 검색" filters={<label>역할<select value={role} onChange={e => setRole(e.target.value)}><option value="">전체 역할</option><option value="student">학생</option><option value="teacher">교사</option><option value="admin">관리자</option></select></label>} columns={[
      { label: '이름', render: user => <strong>{user.display_name}</strong> }, { label: '아이디', render: user => user.username },
      { label: '역할', render: user => roleName(user.role) }, { label: '학년', render: user => user.grade ? user.grade <= 6 ? `초등 ${user.grade}학년` : user.grade <= 9 ? `중학교 ${user.grade - 6}학년` : `고등학교 ${user.grade - 9}학년` : '미입력' },
    ]} />
  </div>;
  return <DataBoard title="그룹별 계정" items={rows} rowKey={item => item.id} searchText={item => `${item.name} ${members(item.id).map(user => `${user.username} ${user.display_name}`).join(' ')}`} actions={actions} searchPlaceholder="그룹 이름, 소속 학생 이름·아이디 검색" columns={[
    { label: '그룹', render: item => <button className="board-title-button" onClick={() => setSelected(item.id)}>{item.name}</button> },
    { label: '학생', className: 'board-number', render: item => `${members(item.id).filter(user => user.role === 'student').length}명` },
    { label: '교사', className: 'board-number', render: item => `${members(item.id).filter(user => user.role === 'teacher').length}명` },
    { label: '계정 요약', render: item => { const ranges = accountRanges(members(item.id)); return <span className="board-clamp">{ranges.slice(0, 2).join(', ') || '구성원 상세에서 확인'}{ranges.length > 2 ? ` 외 ${ranges.length - 2}개 범위` : ''}</span>; } },
    { label: '상세', render: item => <button className="text-button" onClick={() => setSelected(item.id)}>구성원 보기</button> },
  ]} />;
}
