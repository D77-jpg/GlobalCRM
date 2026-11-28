import { useAsync } from '@/hooks/use-async';
import { apiGet } from '@/lib/api';
import { useProjectStore } from '@/store/project.store';

export function useSalesAccess() {
  const projectId = useProjectStore(state => state.activeProject?.id);
  const { data } = useAsync(() => apiGet<{ projectId: string; canReview: boolean }>(
    '/projects/sales-teams/access',
  ), [projectId], { immediate: Boolean(projectId) });
  return data?.projectId === projectId && Boolean(data?.canReview);
}
