import { create } from 'zustand';

export type CompanionActivity = 'idle' | 'working' | 'review' | 'answer';
// Presentation metadata only. Messages, credentials and business data stay in
// the existing agent services, never in a second companion conversation store.
export const useCompanionState = create<{
  position: { x: number; y: number } | null;
  hidden: boolean;
  activity: CompanionActivity;
  briefingView: 'closed' | 'feed' | 'settings';
  showBriefing: (view: 'closed' | 'feed' | 'settings') => void;
  move: (position: { x: number; y: number } | null) => void;
  hide: (hidden: boolean) => void;
  setActivity: (activity: CompanionActivity) => void;
}>(set => ({
  position: null, hidden: false, activity: 'idle',
  briefingView: 'closed',
  showBriefing: briefingView => set({ briefingView }),
  move: position => set({ position }),
  hide: hidden => set({ hidden }),
  setActivity: activity => set({ activity }),
}));

export function clampCompanion(position: { x: number; y: number } | null, width: number, height: number) {
  return {
    x: Math.max(12, Math.min(width - 116, position?.x ?? width - 116)),
    y: Math.max(24, Math.min(height - 116, position?.y ?? height - 120)),
  };
}
