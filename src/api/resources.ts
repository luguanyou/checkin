import type {
  AdminUserListParams,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSessionBase,
  AttendanceSessionPage,
  ClassGroup,
  Course,
  CoursePage,
  CreateTeacherInput,
  ImportPreview,
  ImportResult,
  LoginResponse,
  QuickIdentity,
  QuickWindow,
  RosterMember,
  RosterPage,
  User,
  UserPage,
  UserStatus,
} from './types';
import { ApiClient } from './client';
import { createReportApi } from './training-reports';
import type { TeacherTeachingContent, TeacherTeachingContentList, TeachingContent, TeachingContentInput } from './teaching-content-types';
import type { RegistrationApplication, RegistrationClass, StudentRegistrationInput } from './registration-types';
import type { MonitorManagement, MonitorProject, MonitorProjectOption, MonitorSaveInput } from './monitor-types';
import type { StudentVisibility, StudentClass, StudentClassData } from './portal-types';
import type { ScoreBook, ScoreHistory, ScoreItemInput, ScoreRecordInput, ScoreSettings } from './scores-types';

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });
  const query = params.toString();
  return query ? `?${query}` : '';
}

function json(method: string, body?: unknown): RequestInit {
  return { method, body: body === undefined ? undefined : JSON.stringify(body) };
}

export function createApi(client: ApiClient) {
  return {
    reports: createReportApi(client),
    teachingContent: {
      list: (classId: string) => client.request<TeacherTeachingContentList>(`/classes/${classId}/teaching-content`),
      studentList: (classId: string) => client.request<{ items: TeachingContent[] }>(`/student/classes/${classId}/teaching-content`, { cache: 'no-store' }),
      save: (classId: string, itemId: string | undefined, input: TeachingContentInput, files: File[]) => {
        const body = new FormData();
        body.set('payload', JSON.stringify(input));
        files.forEach(file => body.append('files', file));
        const path = `/classes/${classId}/teaching-content`;
        return client.request<TeacherTeachingContent>(itemId ? `${path}/${itemId}` : path, { method: itemId ? 'PUT' : 'POST', body });
      },
      withdraw: (classId: string, itemId: string) => client.request<void>(`/classes/${classId}/teaching-content/${itemId}`, { method: 'DELETE' }),
      rotateShare: (classId: string) => client.request<{ token: string }>(`/classes/${classId}/teaching-share`, { method: 'PUT' }),
      stopShare: (classId: string) => client.request<void>(`/classes/${classId}/teaching-share`, { method: 'DELETE' }),
      sharedList: (token: string) => client.request<{ course_name: string; class_name: string; items: TeachingContent[] }>('/learn', json('POST', { token }), false),
      sharedDownload: (token: string, itemId: string, fileId: string) => client.download(`/learn/${itemId}/${fileId}`, json('POST', { token })),
      download: (classId: string, itemId: string, student: boolean, fileId: string) => client.download(`${student ? '/student' : ''}/classes/${classId}/teaching-content/${itemId}/attachment?attachment_id=${encodeURIComponent(fileId)}`),
    },
    registrations: {
      lookup: (student_number: string, name: string) => client.request<{ items: RegistrationClass[] }>('/auth/student-registration/classes', json('POST', { student_number, name }), false),
      register: (input: StudentRegistrationInput) => client.request<{ status: string; message: string }>('/auth/student-register', json('POST', input), false),
      list: (classId: string, status: string) => client.request<{ items: RegistrationApplication[] }>(`/classes/${classId}/registrations${queryString({ status })}`, { cache: 'no-store' }),
      review: (classId: string, registration_ids: string[], decision: 'APPROVED'|'REJECTED', reason?: string) => client.request<{ reviewed: number }>(`/classes/${classId}/registrations/review`, json('POST', { registration_ids, decision, reason })),
    },
    monitors: {
      manage: (classId: string) => client.request<MonitorManagement>(`/classes/${classId}/monitors`),
      setGrants: (classId: string, userId: string, item_ids: string[], can_review_registrations = false) => client.request<MonitorManagement>(`/classes/${classId}/monitors/${userId}`, json('PUT', { item_ids, can_review_registrations })),
      projects: () => client.request<{ items: MonitorProjectOption[] }>('/student/monitor-projects'),
      get: (classId: string, itemId: string) => client.request<MonitorProject>(`/student/classes/${classId}/monitor-projects/${itemId}`, { cache: 'no-store' }),
      save: (classId: string, itemId: string, input: MonitorSaveInput) => client.request<MonitorProject>(`/student/classes/${classId}/monitor-projects/${itemId}/records`, json('PUT', input)),
    },
    portal: {
      visibility: (classId: string) => client.request<StudentVisibility>(`/classes/${classId}/student-visibility`),
      setVisibility: (classId: string, input: StudentVisibility) => client.request<StudentVisibility>(`/classes/${classId}/student-visibility`, json('PUT', input)),
      createAccount: (classId: string, studentId: string, temporary_password: string) => client.request<{ username: string }>(`/classes/${classId}/students/${studentId}/account`, json('POST', { temporary_password })),
      resetPassword: (classId: string, studentId: string, temporary_password: string) => client.request<{ username: string }>(`/classes/${classId}/students/${studentId}/reset-password`, json('POST', { temporary_password })),
      classes: () => client.request<{ items: StudentClass[] }>('/student/classes'),
      get: (classId: string) => client.request<StudentClassData>(`/student/classes/${classId}`, { cache: 'no-store' }),
    },
    scores: {
      get: (classId: string) => client.request<ScoreBook>(`/classes/${classId}/scores`),
      saveSettings: (classId: string, input: ScoreSettings & { expected_version: number }) => client.request<ScoreBook>(`/classes/${classId}/scores/settings`, json('PUT', input)),
      createItem: (classId: string, input: ScoreItemInput & { expected_version: number }) => client.request<ScoreBook>(`/classes/${classId}/scores/items`, json('POST', input)),
      updateItem: (classId: string, itemId: string, input: Omit<ScoreItemInput, 'category'> & { expected_version: number }) => client.request<ScoreBook>(`/classes/${classId}/scores/items/${itemId}`, json('PATCH', input)),
      deleteItem: (classId: string, itemId: string, input: { expected_version: number }) => client.request<ScoreBook>(`/classes/${classId}/scores/items/${itemId}`, json('DELETE', input)),
      saveStudent: (classId: string, input: { expected_version: number; enrollment_id: string; records: { item_id: string; points: string | null; note: string }[] }) => client.request<ScoreBook>(`/classes/${classId}/scores/student-records`, json('PUT', input)),
      saveRecords: (classId: string, itemId: string, input: { expected_version: number; records: ScoreRecordInput[] }) => client.request<ScoreBook>(`/classes/${classId}/scores/items/${itemId}/records`, json('PUT', input)),
      history: (classId: string, enrollmentId?: string) => client.request<{ items: ScoreHistory[] }>(`/classes/${classId}/scores/history${queryString({ enrollment_id: enrollmentId })}`),
      export: (classId: string, format: 'csv' | 'xlsx', kind: 'summary' | 'details') => client.download(`/classes/${classId}/scores/export${queryString({ format, kind })}`),
    },
    auth: {
      quickWindow: () => client.request<QuickWindow>('/quick/window', { cache: 'no-store' }, false),
      setQuickWindow: (minutes: number) => client.request<QuickWindow>('/quick/window', json('PUT', { minutes })),
      quickLogin: (student_number: string, name: string) =>
        client.request<{ access_token: string; user: QuickIdentity }>('/quick/login', json('POST', { student_number, name }), false),
      quickMe: (token: string) => client.request<QuickIdentity>('/quick/me', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }, false),
      quickLogout: () => client.request<void>('/quick/logout', { method: 'POST' }, false),
      login: (username: string, password: string) => client.request<LoginResponse>('/auth/login', json('POST', { username, password }), false),
      refresh: () => client.request<LoginResponse>('/auth/refresh', { method: 'POST' }, false),
      logout: () => client.request<void>('/auth/logout', { method: 'POST' }, false),
      me: () => client.request<User>('/auth/me'),
      changePassword: (current_password: string, new_password: string) => client.request<LoginResponse>('/auth/change-password', json('POST', { current_password, new_password })),
    },
    adminUsers: {
      list: (params: AdminUserListParams = {}) => client.request<UserPage>(`/admin/users${queryString(params)}`),
      create: (input: CreateTeacherInput) => client.request<User>('/admin/users', json('POST', input)),
      updateStatus: (userId: string, status: UserStatus) => client.request<User>(`/admin/users/${userId}/status`, json('PATCH', { status })),
      resetPassword: (userId: string, temporary_password: string) => client.request<void>(`/admin/users/${userId}/reset-password`, json('POST', { temporary_password })),
    },
    courses: {
      list: (params: { page?: number; page_size?: number; status?: string; term?: string; q?: string } = {}) => client.request<CoursePage>(`/courses${queryString(params)}`),
      create: (input: { name: string; code: string; term: string }) => client.request<Course>('/courses', json('POST', input)),
      update: (id: string, input: Partial<Pick<Course, 'name' | 'code' | 'term' | 'status'>>) => client.request<Course>(`/courses/${id}`, json('PATCH', input)),
      createClass: (courseId: string, name: string) => client.request(`/courses/${courseId}/classes`, json('POST', { name })),
      updateClass: (classId: string, input: { name?: string; status?: string }) => client.request<ClassGroup>(`/classes/${classId}`, json('PATCH', input)),
      delete: (id: string) => client.request<void>(`/courses/${id}`, { method: 'DELETE' }),
      deleteClass: (classId: string, deleteRelatedData = false) => client.request<void>(
        `/classes/${classId}${queryString({ delete_related_data: deleteRelatedData ? 'true' : undefined })}`,
        { method: 'DELETE' },
      ),
    },
    roster: {
      update: (classId: string, enrollmentId: string, input: { student_number: string; name: string; gender?: string; major?: string }) => client.request<RosterMember>(`/classes/${classId}/roster/${enrollmentId}`, json('PUT', input)),
      create: (classId: string, input: { student_number: string; name: string; gender?: string; major?: string }) => client.request<RosterMember>(`/classes/${classId}/roster`, json('POST', input)),
      list: (classId: string, params: { page?: number; page_size?: number; status?: string; q?: string } = {}) => client.request<RosterPage>(`/classes/${classId}/roster${queryString(params)}`),
      updateStatus: (enrollmentId: string, status: 'ACTIVE' | 'REMOVED') => client.request<RosterMember>(`/enrollments/${enrollmentId}/status`, json('PATCH', { status })),
      preview: (classId: string, file: File) => {
        const form = new FormData();
        form.append('file', file);
        return client.request<ImportPreview>(`/classes/${classId}/roster/import-preview`, { method: 'POST', body: form });
      },
      confirm: (classId: string, preview_id: string, duplicate_policy: 'skip' | 'replace') => client.request<ImportResult>(`/classes/${classId}/roster/import-confirm`, json('POST', { preview_id, duplicate_policy })),
    },
    attendance: {
      list: (params: Record<string, string | number | undefined> = {}) => client.request<AttendanceSessionPage>(`/attendance-sessions${queryString(params)}`),
      create: (classId: string, session_date: string) => client.request<AttendanceSession>(`/classes/${classId}/attendance-sessions`, json('POST', { session_date })),
      get: (sessionId: string) => client.request<AttendanceSession>(`/attendance-sessions/${sessionId}`),
      updateRecord: (recordId: string, input: { status: string; expected_version: number; client_mutation_id: string; reason?: string }) => client.request<AttendanceRecord>(`/attendance-records/${recordId}`, json('PATCH', input)),
      complete: (sessionId: string) => client.request<AttendanceSessionBase>(`/attendance-sessions/${sessionId}/complete`, { method: 'POST' }),
      export: (sessionId: string, format: 'csv' | 'xlsx') => client.download(`/attendance-sessions/${sessionId}/export?format=${format}`),
      exportCourse: (courseId: string, classId?: string) => client.download(`/courses/${courseId}/attendance-export${queryString({ class_group_id: classId })}`),
      exportTemplate: (courseId: string, classId?: string) => client.download(`/courses/${courseId}/attendance-template-export${queryString({ class_group_id: classId })}`),
      exportScores: (courseId: string, classId?: string) => client.download(`/courses/${courseId}/scores-export${queryString({ class_group_id: classId })}`),
    },
    tts: {
      /** 服务器语音合成（点名播报兜底），返回音频 Blob */
      speak: (text: string, rate: number) => client.download(`/tts/speak?text=${encodeURIComponent(text)}&rate=${rate}`).then((file) => file.blob),
    },
  };
}

export type AttendanceApi = ReturnType<typeof createApi>;
