import { useQuery } from '@tanstack/react-query';
import type { Course } from '../../api/types';
import { useApi } from '../../app/auth';

export function useAllCourses() {
  const api = useApi();
  return useQuery({
    queryKey: ['courses', 'all'],
    queryFn: async () => {
      const courses: Course[] = [];
      for (let page = 1; ; page++) {
        const result = await api.courses.list({ page, page_size: 100 });
        courses.push(...result.items);
        if (courses.length >= result.total || !result.items.length) return courses;
      }
    },
  });
}
