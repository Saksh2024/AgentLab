import { useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { runsFromConversations } from './dashboardData';

/**
 * True while no conversation has been analysed in this browser session, which is when the dashboard falls back to
 * labelled placeholder runs. Shared by the dashboard (to tag figures) and the sidebar (to show the explanatory note),
 * so both always agree.
 */
export function usePlaceholderMode(): boolean {
  const conversations = useAppStore(s => s.conversations);
  const testCases = useAppStore(s => s.testCases);
  return useMemo(() => runsFromConversations(conversations, testCases).length === 0, [conversations, testCases]);
}
