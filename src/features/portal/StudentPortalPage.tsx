import { BookOpen, ArrowLeftRight, ChevronRight, LogOut, RefreshCw } from 'lucide-react';
import { LearningMenu, showMaterial } from './LearningMenu';
import type { StudentClass } from '../../api/portal-types';
import './student-portal.css';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi, useAuth } from '../../app/auth';
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncState';
import { categories, displayPoints, displayScore } from '../scores/score-utils';
import { StudentTeachingContent } from '../teaching-content/StudentTeachingContent';
import { StudentReports } from '../training-reports/StudentReports';

const attendanceLabels: Record<string, string> = { pending: '待点名', present: '出勤', absent: '缺勤', leave: '请假', late: '迟到' };

function courseInfo(item: StudentClass) {
  return [item.name, item.term, item.teacher_name].filter(Boolean).join(' · ');
}

export function StudentPortalPage() {
  const api = useApi(); const { user, logout } = useAuth();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const classes = useQuery({ queryKey: ['student-classes', user?.id], queryFn: () => api.portal.classes(), refetchInterval: 15000 });
  const courses = classes.data?.items ?? [];
  const selectedClass = courses.find(item => item.id === params.get('class'))
    ?? (courses.length === 1 ? courses[0] : undefined);
  const tab = params.get('tab') || 'assignments';
  const classId = selectedClass?.id ?? '';
  const detail = useQuery({ queryKey: ['student-class', user?.id, classId], queryFn: () => api.portal.get(classId), enabled: Boolean(classId) && tab === 'records', refetchInterval: 15000, gcTime: 0 });
  const data = detail.data;
  function navigateCourse(id: string, section = 'assignments') {
    setParams(id ? { class: id, tab: section } : {}, { replace: true });
    window.scrollTo(0, 0);
  }
  function refresh() {
    void classes.refetch();
    if (!classId) return;
    if (tab === 'records') void detail.refetch();
    for (const key of ['student-teaching-content', 'student-reports']) {
      void queryClient.invalidateQueries({ queryKey: [key, user?.id, classId] });
    }
  }

  return <main className="student-hub">
    <header className="hub-header">
      <div><h1>我的课程</h1><span>{user?.display_name} · {user?.username}</span></div>
      <div className="hub-tools">
        <button title="刷新数据" aria-label="刷新数据" onClick={refresh}><RefreshCw size={18} /></button>
        <button aria-label="退出登录" onClick={() => void logout()}><LogOut size={18} />退出</button>
      </div>
    </header>
    {user?.quick_until && <p className="quick-notice">学号快捷登录 · 开放至 {new Date(user.quick_until).toLocaleString('zh-CN', { hour12: false })}</p>}
    {classes.isLoading ? <LoadingState /> : classes.error ? <ErrorState message={classes.error.message} retry={refresh} />
      : !courses.length ? <EmptyState title="暂无班级" description="请联系任课老师确认是否在班级名单中。" />
      : !selectedClass ? <section aria-label="课程班级">
        <h2 className="course-prompt">选择要进入的课程 <small>共 {courses.length} 门</small></h2>
        <div className="student-course-grid">{courses.map(item =>
          <button key={item.id} className="student-course-card" onClick={() => navigateCourse(item.id)}>
            <span><BookOpen aria-hidden="true" /></span>
            <div><strong>{item.course_name}</strong><small>{courseInfo(item)}</small></div>
            <ChevronRight aria-hidden="true" size={20} />
          </button>)}</div>
      </section> : <>
      <div className="course-banner">
        <div><h2>{selectedClass.course_name}</h2>{courseInfo(selectedClass)}</div>
        {courses.length > 1 && <button onClick={() => navigateCourse('')}><ArrowLeftRight size={16} />切换课程</button>}
      </div>
      <LearningMenu quick={Boolean(user?.quick_until)} active={tab} onSelect={id => navigateCourse(classId, id)} />
      {(selectedClass.can_record_scores || selectedClass.can_review_registrations) && <div className="monitor-tools">
      {selectedClass.can_record_scores && <p><Link className="btn btn-primary" to={`/student/monitor/${classId}`}>班长登记授权项目</Link></p>}
      {selectedClass.can_review_registrations && <p><Link className="btn btn-secondary" to={`/student/registrations/${classId}`}>审核本班学生注册</Link></p>}
      </div>}
      {!['reports', 'records'].includes(tab) && <StudentTeachingContent key={classId} classId={classId}
        materials={tab === 'materials'} onReference={id => showMaterial(id, next => navigateCourse(classId, next))} />}
      <div hidden={tab !== 'reports'}><StudentReports key={classId} classId={classId} activeTab={tab === 'reports'} /></div>
      {tab === 'records' && (detail.isLoading ? <LoadingState /> : detail.error ? <ErrorState message={detail.error.message} retry={() => void detail.refetch()} /> : data && <>
        <section className="panel personal-records"><h2>本人考勤</h2>{!data.attendance_visible ? <p>老师暂未开放考勤查看</p> : !data.attendance?.length ? <p>暂无考勤记录</p> : <div className="table-scroll"><table><thead><tr><th>日期</th><th>考勤状态</th><th>课堂记录状态</th></tr></thead><tbody>{data.attendance.map((row) => <tr key={row.id}><td>{row.date}</td><td>{attendanceLabels[row.status] ?? row.status}</td><td>{row.session_status === 'COMPLETED' ? '已完成' : '进行中，记录可能更新'}</td></tr>)}</tbody></table></div>}</section>
        {!user?.quick_until && <section className="panel personal-records"><h2>本人平时分</h2>{data.score_visibility === 'HIDDEN' ? <p>老师暂未开放平时分查看</p> : <>
          <p>当前总分：<strong>{displayScore(data.score?.final_score)}</strong></p><p className="form-note">当前计算结果，随教师录入更新。{data.score?.status === 'RULES_PENDING' ? '评分规则尚未配置完整，暂不能生成总分。' : data.score?.status === 'RECORDS_PENDING' ? '还有待评价项目，目前按 0 分计入。' : ''}</p>
          {data.details && <>
            <h3>评分规则</h3><p>基础分：{displayPoints(data.details.settings.base_score)}；最终总分限制在 0～100 分。</p><p>{categories.map((category) => `${category.label}：每积分折合 ${displayPoints(data.details!.settings.factors[category.key])} 分`).join('；')}</p>
            <h3>项目明细</h3><div className="student-points">{data.details.items.map((item) => {
              const record = data.details!.records.find((row) => row.item_id === item.id); const points = record ? record.points : item.default_points;
              return <article key={item.id}>
                <div><small>{item.occurred_on} · {categories.find(category => category.key === item.category)?.label}</small>
                  <strong>{item.name}</strong>{record?.note || item.description}</div>
                <b>{points == null ? '待评价' : displayPoints(points) + ' 积分'}</b>
              </article>;
            })}</div>
            <h3>类别累计</h3><p>{data.details.summary?.categories.map((category) => `${categories.find((item) => item.key === category.category)?.label}：${displayPoints(category.points)} 积分`).join('；')}</p>
          </>}
        </>}</section>}
      </>)}
    </>}
  </main>;
}
