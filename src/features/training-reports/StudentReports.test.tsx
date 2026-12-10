import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { StudentReports } from './StudentReports';
import { createReportApi } from '../../api/training-reports';
import { ApiClient } from '../../api/client';

const reports = { list: vi.fn(), submission: vi.fn(), submit: vi.fn(), page: vi.fn() };
vi.mock('../../app/auth', () => ({ useApi: () => ({ reports }), useAuth: () => ({ user: { id: 'u1' } }) }));
const task = { id: 't1', title: '实训一', status: 'OPEN', version: 0, page_count: 0, submitted_at: null };

beforeEach(() => {
  vi.resetAllMocks();
  reports.list.mockResolvedValue({ items: [task], writable: true });
  reports.submission.mockResolvedValue({ version: 0, submitted_at: null, pages: [] });
  reports.page.mockResolvedValue({ blob: new Blob() });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

async function openTask() {
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <StudentReports classId="c1" />
  </QueryClientProvider>);
  await user.selectOptions(await screen.findByLabelText('实训任务'), 't1');
  return user;
}

it('keeps the ordered draft after failure and shows the successful retry', async () => {
  const user = await openTask();
  const first = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
  const second = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
  await user.upload(await screen.findByLabelText('选择照片'), [first, second]);
  await user.click(screen.getByRole('button', { name: '前移第 2 页' }));
  reports.submit.mockRejectedValueOnce(new Error('网络中断')).mockResolvedValueOnce({
    version: 1, submitted_at: '2026-12-10T08:00:00Z', pages: [{ id: 'b', position: 1 }, { id: 'a', position: 2 }],
  });
  await user.click(screen.getByRole('button', { name: '提交报告' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络中断');
  expect(reports.submit.mock.lastCall?.[3].map((page: { file: File }) => page.file)).toEqual([second, first]);
  await user.click(screen.getByRole('button', { name: '提交报告' }));
  expect(await screen.findByText(/已提交 · 共 2 页/)).toBeInTheDocument();
  await waitFor(() => expect(reports.page).toHaveBeenCalledWith('c1', 't1', 'b', true));
});

it('shows a closed submission without edit controls', async () => {
  reports.list.mockResolvedValue({ items: [{ ...task, status: 'CLOSED' }], writable: true });
  await openTask();
  expect(await screen.findByText(/已结束收取/)).toBeInTheDocument();
  expect(screen.queryByLabelText('选择照片')).not.toBeInTheDocument();
});

it('encodes retained pages and new files into one ordered multipart request', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
  const api = createReportApi(new ApiClient({ fetcher }));
  const file = new File(['x'], 'new.jpg', { type: 'image/jpeg' });
  await api.submit('c1', 't1', 2, [{ id: 'local', file }, { id: 'old' }]);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toContain('/student/classes/c1/reports/t1/submission');
  expect(init.method).toBe('PUT');
  expect(JSON.parse(init.body.get('manifest'))).toEqual({ version: 2, pages: [{ file_index: 0 }, { page_id: 'old' }] });
  expect(init.body.getAll('files')[0].name).toBe('new.jpg');
});
