import * as React from 'react';
import { resolvePath, useLocation, useNavigate, type NavigateFunction, type NavigateOptions, type To } from 'react-router-dom';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import { tabKey } from '@/lib/workspace-model';

/** Keep the source page alive when opening a different business object. */
export function useWorkspaceNavigate(): NavigateFunction {
  const navigate = useNavigate(), scope = useWorkspacePage(), location = useLocation();
  return React.useCallback((to: To | number, options?: NavigateOptions) => {
    if (typeof to === 'number') return navigate(to);
    const resolved = resolvePath(to, location.pathname);
    const target = resolved.pathname + resolved.search + resolved.hash;
    if (scope && tabKey(target) !== tabKey(location.pathname + location.search)) { scope.open(target); return; }
    return navigate(to, options);
  }, [navigate, scope, location]) as NavigateFunction;
}
