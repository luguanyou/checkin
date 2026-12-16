import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { useApi } from '../../app/auth';
import type { TeacherTeachingContentList } from '../../api/teaching-content-types';
import { useToast } from '../../components/ToastProvider';

export function ShareControl({ classId, token }: { classId: string; token: string | null }) {
  const api = useApi();
  const toast = useToast();
  const queries = useQueryClient();
  const link = token ? new URL(`${import.meta.env.BASE_URL}learn#${token}`, window.location.origin).href : '';
  const change = useMutation({
    mutationFn: async (enable: boolean) => {
      if (enable) return (await api.teachingContent.rotateShare(classId)).token;
      await api.teachingContent.stopShare(classId);
      return null;
    },
    onSuccess: async share_token => {
      const queryKey = ['teaching-content', classId];
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<TeacherTeachingContentList>(queryKey, old => old && { ...old, share_token });
      toast.show(share_token ? '学习链接已生成' : '已关闭免登录查看');
    },
  });
  return <section className="panel teaching-share">
    <div className="actions">
      <strong>免登录学习链接</strong>
      <span className="status">{token ? '已开启' : '未开启'}</span>
    </div>
    <p>持有链接的任何人都能查看本班当前和以后发布的作业、资料及附件。请确认内容适合分享，再将链接发给学生。</p>
    <div className="actions">
      {link && <>
        <input readOnly aria-label="本班学习链接" value={link} onFocus={e => e.target.select()} />
        <button className="btn btn-primary" onClick={async () => {
          try { await navigator.clipboard.writeText(link); toast.show('链接已复制'); }
          catch { toast.show('请选中学习链接后手动复制', 'error'); }
        }}>复制链接</button>
      </>}
      <button className="btn btn-secondary" disabled={change.isPending} onClick={() => {
        if (!token || window.confirm('重新生成后，旧链接立即失效。确认继续？')) change.mutate(true);
      }}><Link2 />{token ? '重新生成' : '生成学习链接'}</button>
      {token && <button className="btn btn-ghost" disabled={change.isPending} onClick={() => {
        if (window.confirm('确认关闭免登录查看？原链接将立即失效。')) change.mutate(false);
      }}>关闭分享</button>}
    </div>
    {change.error && <p role="alert">{change.error.message}</p>}
  </section>;
}
