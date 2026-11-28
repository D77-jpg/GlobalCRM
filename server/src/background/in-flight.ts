const activeRuns = new Set<Promise<unknown>>();

export const BACKGROUND_DRAIN_TIMEOUT_MS = 55_000;

export function trackBackgroundRun<T>(run: () => Promise<T>): Promise<T> {
  const task = Promise.resolve().then(run);
  activeRuns.add(task);
  const remove = () => { activeRuns.delete(task); };
  void task.then(remove, remove);
  return task;
}

export async function drainBackgroundRuns(): Promise<void> {
  while (activeRuns.size > 0) await Promise.allSettled([...activeRuns]);
}
