export interface ReportTask {
  id: string;
  title: string;
  status: 'OPEN' | 'CLOSED' | 'DRAFT';
  version: number;
  page_count: number;
  submitted_at: string | null;
}

export interface ReportTaskList {
  items: ReportTask[];
  course_name: string;
  class_name: string;
  writable: boolean;
}

export interface ReportPage {
  id: string;
  position: number;
}

export interface ReportSubmission {
  version: number;
  pages: ReportPage[];
  submitted_at: string | null;
}

export interface ReportRosterRow {
  enrollment_id: string;
  student_number: string;
  name: string;
  submitted_at: string | null;
  page_count: number;
  pages: ReportPage[];
}

export interface ReportRoster {
  items: ReportRosterRow[];
  total: number;
  submitted: number;
  missing: number;
}

export type DraftPage = { id: string; file?: File };
