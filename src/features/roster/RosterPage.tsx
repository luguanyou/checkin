import { MonitorManagementDialog } from '../monitors/MonitorManagementDialog';
import { StudentAccountDialog, StudentPasswordResetDialog, StudentVisibilityDialog } from '../portal/TeacherPortalDialogs';
import type { ClassGroup, Course, Student, RosterMember } from '../../api/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Search, Trash2, Upload, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAllCourses } from '../courses/useAllCourses';
import { useApi } from '../../app/auth';
import { ErrorState, LoadingState, EmptyState } from '../../components/AsyncState';
import { Pagination } from '../../components/Pagination';
import { useToast } from '../../components/ToastProvider';
import { createRosterTemplate } from './import-utils';
import { AddStudentDialog } from './AddStudentDialog';
import { ImportRosterDialog } from './ImportRosterDialog';

type RosterClass = ClassGroup & { course: Course };

export function RosterPage() {
  const { classId } = useParams();
  const context = useAllCourses();
  if (context.isLoading) return <LoadingState label="正在查找班级..." />;
  if (context.error && !context.data) return <ErrorState message={context.error.message} retry={() => void context.refetch()} />;
  const classes = (context.data ?? []).flatMap(course => course.classes.map(item => ({ ...item, course })));
  if (!classes.length) return <EmptyState title="还没有可用班级" description="请先在课程班级页面创建班级。" />;
  if (classId === 'current') {
    const first = classes.find(item => item.status === 'ACTIVE' && item.course.status === 'ACTIVE') ?? classes[0];
    return <Navigate to={`/classes/${first.id}/roster`} replace />;
  }
  const selectedClass = classes.find(item => item.id === classId);
  if (!selectedClass) return <EmptyState title="未找到该班级" description="请重新选择班级。" action={<Link className="btn btn-secondary" to="/classes/current/roster">返回学生名单</Link>} />;
  return <ClassRoster key={selectedClass.id} selectedClass={selectedClass} classes={classes} />;
}

function ClassRoster({ selectedClass, classes }: { selectedClass: RosterClass; classes: RosterClass[] }) {
  const classId = selectedClass.id;
  const api = useApi(); const navigate = useNavigate(); const queryClient = useQueryClient(); const toast = useToast();
  const [params, setParams] = useSearchParams(); const [editingMember, setEditingMember] = useState<RosterMember | null>(null); const [showMonitors, setShowMonitors] = useState(false); const [showVisibility, setShowVisibility] = useState(false); const [accountStudent, setAccountStudent] = useState<Student | null>(null); const [showImport, setShowImport] = useState(false); const [showAdd, setShowAdd] = useState(false);
  const page = Number(params.get('page') || 1); const q = params.get('q') || ''; const status = params.get('status') || 'ACTIVE';
  const [resetStudent, setResetStudent] = useState<Student | null>(null);
  const query = useQuery({ queryKey: ['roster', classId, { page, q, status }], queryFn: () => api.roster.list(classId, { page, page_size: 20, q: q || undefined, status }) });
  const updateStatus = useMutation({ mutationFn: ({ id, next }: { id: string; next: 'ACTIVE' | 'REMOVED' }) => api.roster.updateStatus(id, next), onSuccess: () => { toast.show('名单成员状态已更新'); void queryClient.invalidateQueries({ queryKey: ['roster', classId] }); } });
  const deleteClass = useMutation({ mutationFn: () => api.courses.deleteClass(classId, true), onSuccess: () => { toast.show('班级及关联数据已删除'); void queryClient.invalidateQueries({ queryKey: ['courses'] }); navigate('/courses'); }, onError: (reason) => toast.show((reason as Error).message) });
  function update(key: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); if (key !== 'page') next.set('page', '1'); setParams(next); }
  function downloadTemplate() { const url = URL.createObjectURL(createRosterTemplate()); const anchor = document.createElement('a'); anchor.href = url; anchor.download = '学生名单导入模板.csv'; anchor.click(); URL.revokeObjectURL(url); }
  const header = <div className="page-header">
    <div>
      <p className="eyebrow">{selectedClass.course.name}</p>
      <h1>{selectedClass.name}</h1>
      {query.data && <p>共 {query.data.total} 名成员</p>}
    </div>
    <label className="field roster-selector">
      <span>选择班级</span>
      <select value={classId} onChange={event => navigate(`/classes/${event.target.value}/roster`)}>
        {classes.map(item => <option key={item.id} value={item.id}>
          {item.name} · {item.course.name} · {item.course.term}{item.status === 'ARCHIVED' || item.course.status === 'ARCHIVED' ? '（已归档）' : ''}
        </option>)}
      </select>
    </label>
  </div>;
  if (query.isLoading || query.error) return <section className="page roster-page">
    {header}
    {query.error ? <ErrorState message={query.error.message} retry={() => void query.refetch()} /> : <LoadingState label="正在加载学生名单..." />}
  </section>;
  const archived = selectedClass.status === 'ARCHIVED' || selectedClass.course.status === 'ARCHIVED';
  const members = query.data?.items ?? [];
  function confirmDeleteClass() { if (window.confirm(`确定删除班级“${selectedClass.name || '当前班级'}”吗？该班级的学生名单和全部历史考勤记录将永久删除，且无法恢复。平时成绩项目、积分和换算规则也将同时永久删除。`)) deleteClass.mutate(); }
  return <section className="page roster-page">
    {header}
    <div className="actions">
      <Link className="btn btn-secondary" to={`/classes/${classId}/registrations`}>学生注册审核</Link>
      <button className="btn btn-secondary" onClick={() => setShowMonitors(true)}>班长授权管理</button>
      <button className="btn btn-secondary" onClick={() => setShowVisibility(true)}>学生查看设置</button>
      <button className="btn btn-primary" onClick={() => setShowAdd(true)}><UserPlus />新增学生</button>
      <button className="btn btn-secondary" onClick={downloadTemplate}><Download />下载模板</button>
      <button className="btn btn-primary" onClick={() => setShowImport(true)}><Upload />导入名单</button>
      <button className="btn btn-ghost" aria-label="删除班级" title="删除班级" disabled={deleteClass.isPending} onClick={confirmDeleteClass}><Trash2 />删除班级</button>
    </div>
    <div className="toolbar"><label className="search-field"><Search /><span className="sr-only">搜索名单</span><input value={q} placeholder="搜索姓名、学号或专业" onChange={(e) => update('q', e.target.value)} /></label><label><span className="sr-only">成员状态</span><select value={status} onChange={(e) => update('status', e.target.value)}><option value="ACTIVE">当前成员</option><option value="REMOVED">已移除</option><option value="all">全部成员</option></select></label></div>
    {!members.length ? <EmptyState title="没有匹配的学生" description="调整搜索条件，或新增学生、导入学生名单。" /> : <div className="panel table-scroll"><table><thead><tr><th>学号</th><th>姓名</th><th>性别</th><th>专业</th><th>状态</th><th>操作</th></tr></thead><tbody>{members.map((member) => <tr key={member.enrollment_id}><td className="mono">{member.student.student_number}</td><td><Link className="scores-student-link" title="查看和编辑各项积分" to={`/scores?class_group_id=${classId}&enrollment_id=${member.enrollment_id}`}>{member.student.name}</Link></td><td>{member.student.gender || '-'}</td><td>{member.student.major || '-'}</td><td><span className={`status ${member.enrollment_status.toLowerCase()}`}>{member.enrollment_status === 'ACTIVE' ? '在名单中' : '已移除'}</span></td><td><button className="btn btn-ghost btn-sm" aria-label={`编辑${member.student.name}`} disabled={archived} onClick={() => setEditingMember(member)}>编辑</button>{member.enrollment_status === 'ACTIVE' && <button className="btn btn-ghost btn-sm" aria-label={`重置${member.student.name}密码`} disabled={archived} onClick={() => setResetStudent(member.student)}>重置密码</button>}{member.enrollment_status === 'ACTIVE' && <button className="btn btn-ghost btn-sm" onClick={() => setAccountStudent(member.student)}>开通学生账号</button>}<button className="btn btn-ghost btn-sm" disabled={updateStatus.isPending} onClick={() => updateStatus.mutate({ id: member.enrollment_id, next: member.enrollment_status === 'ACTIVE' ? 'REMOVED' : 'ACTIVE' })}>{member.enrollment_status === 'ACTIVE' ? <><UserMinus />移除</> : <><UserPlus />恢复</>}</button></td></tr>)}</tbody></table></div>}
    <Pagination page={page} pageSize={query.data?.page_size ?? 20} total={query.data?.total ?? 0} onChange={(value) => update('page', String(value))} />
    {showMonitors && <MonitorManagementDialog classId={classId} onClose={() => setShowMonitors(false)} />}
    {showVisibility && <StudentVisibilityDialog classId={classId} onClose={() => setShowVisibility(false)} />}
    {accountStudent && <StudentAccountDialog classId={classId} student={accountStudent} onClose={() => setAccountStudent(null)} />}
    {resetStudent && <StudentPasswordResetDialog classId={classId} student={resetStudent} onClose={() => setResetStudent(null)} />}
    {editingMember && <AddStudentDialog classId={classId} member={editingMember} onClose={() => setEditingMember(null)} onSaved={() => {}} />}
    {showAdd && <AddStudentDialog classId={classId} onClose={() => setShowAdd(false)} onSaved={() => setParams({ status: 'ACTIVE', page: '1' })} />}
    {showImport && <ImportRosterDialog classId={classId} onClose={() => setShowImport(false)} />}
  </section>;
}
