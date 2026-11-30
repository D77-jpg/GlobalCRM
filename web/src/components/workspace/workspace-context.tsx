import * as React from 'react';
export interface WorkspacePage {
  id: string; visible: boolean; focused: boolean; layer: HTMLElement | null;
  title: (title: string) => void;
  dirty: (source: string, dirty: boolean) => void;
  open: (path: string) => void;
}
export const WorkspacePageContext = React.createContext<WorkspacePage | null>(null);
export function useWorkspaceDirty(dirty: boolean): void {
  const scope = React.useContext(WorkspacePageContext);
  const id = React.useId();
  const report = scope?.dirty;
  React.useEffect(() => { report?.(id, dirty); return () => report?.(id, false); }, [id, dirty, report]);
}
export function useWorkspacePage(): WorkspacePage | null { return React.useContext(WorkspacePageContext); }
