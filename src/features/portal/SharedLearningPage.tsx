import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '../../app/auth';
import { LoadingState, ErrorState } from '../../components/AsyncState';
import { ContentList } from '../teaching-content/ContentList';
import { LearningMenu, showMaterial } from './LearningMenu';
import './student-portal.css';

export function SharedLearningPage() {
  const token = useLocation().hash.slice(1);
  const api = useApi();
  const [tab, setTab] = useState('assignments');
  const valid = /^[a-f0-9]{48}$/.test(token);
  const query = useQuery({
    queryKey: ['shared-learning', token], enabled: valid,
    queryFn: () => api.teachingContent.sharedList(token),
    retry: false, gcTime: 0, refetchInterval: 60000,
  });
  const data = query.data;
  return <main className="student-hub">
    <header className="hub-header">
      <div><h1>课程学习</h1><span>免登录查看</span></div>
      <Link className="btn btn-secondary" to="/login">登录个人中心</Link>
    </header>
    {!valid ? <ErrorState message="学习链接不完整，请打开老师分享的完整链接。" />
      : query.error ? <ErrorState message={query.error.message} retry={() => void query.refetch()} />
      : !data ? <LoadingState /> : <>
        <div className="course-banner"><div><h2>{data.course_name}</h2>{data.class_name}</div></div>
        <LearningMenu guest active={tab} onSelect={id => { setTab(id); window.scrollTo(0, 0); }} />
        <section className="panel teaching-panel">
          <header><h2>{tab === 'materials' ? '课程资料' : '作业'}</h2></header>
          <ContentList classId="" student shareToken={token} items={data.items}
            kind={tab === 'materials' ? 'MATERIAL' : 'ASSIGNMENT'}
            onReference={id => showMaterial(id, setTab)} />
        </section>
      </>}
  </main>;
}
