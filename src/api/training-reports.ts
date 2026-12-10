import type { ApiClient } from './client';
import type { DraftPage, ReportRoster, ReportSubmission, ReportTaskList } from './training-report-types';

function root(classId: string, student = false) {
  return `${student ? '/student' : ''}/classes/${classId}/reports`;
}

export function createReportApi(client: ApiClient) {
  const post = (path: string, payload?: unknown) =>
    client.request<void>(path, { method: 'POST', body: JSON.stringify(payload) });
  return {
    list: (classId: string, student = false) => client.request<ReportTaskList>(root(classId, student)),
    create: (classId: string, title: string) => post(root(classId), { title }),
    preset: (classId: string) => post(`${root(classId)}/preset`),
    publish: (classId: string, taskIds: string[]) => post(`${root(classId)}/publish`, { task_ids: taskIds }),
    close: (classId: string, taskId: string) => post(`${root(classId)}/${taskId}/close`),
    roster: (classId: string, taskId: string) => client.request<ReportRoster>(`${root(classId)}/${taskId}/roster`),
    archive: (classId: string, taskId?: string) =>
      client.download(`${root(classId)}/export.zip${taskId ? `?task_id=${encodeURIComponent(taskId)}` : ''}`),
    page: (classId: string, taskId: string, pageId: string, student = false) =>
      client.download(`${root(classId, student)}/${taskId}/pages/${pageId}`),
    submission: (classId: string, taskId: string) =>
      client.request<ReportSubmission>(`${root(classId, true)}/${taskId}/submission`),
    submit: (classId: string, taskId: string, version: number, draft: DraftPage[]) => {
      const body = new FormData();
      let fileIndex = 0;
      const pages = draft.map(page => {
        if (!page.file) return { page_id: page.id };
        body.append('files', page.file);
        return { file_index: fileIndex++ };
      });
      body.set('manifest', JSON.stringify({ version, pages }));
      return client.request<ReportSubmission>(`${root(classId, true)}/${taskId}/submission`, { method: 'PUT', body });
    },
  };
}
