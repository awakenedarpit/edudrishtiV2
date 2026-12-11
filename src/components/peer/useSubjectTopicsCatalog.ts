import { useCallback, useRef, useState } from 'react';
import { apiClient } from '../../services/apiClient';
import type { SubjectTopicItem } from '../../types';

export function useSubjectTopicsCatalog(isSandboxMode: boolean) {
  const [topicsBySubject, setTopicsBySubject] = useState<
    Record<string, SubjectTopicItem[]>
  >({});
  const [loadingSubjectId, setLoadingSubjectId] = useState<string | null>(null);
  const fetchedRef = useRef<Set<string>>(new Set());

  const ensureSubjectTopics = useCallback(
    async (subjectId?: string | null) => {
      if (!subjectId || isSandboxMode) return;
      if (fetchedRef.current.has(subjectId)) return;
      fetchedRef.current.add(subjectId);
      setLoadingSubjectId(subjectId);
      try {
        const items = await apiClient.listSubjectTopics(subjectId);
        setTopicsBySubject((prev) => ({
          ...prev,
          [subjectId]: items,
        }));
      } catch {
        fetchedRef.current.delete(subjectId);
      } finally {
        setLoadingSubjectId((prev) => (prev === subjectId ? null : prev));
      }
    },
    [isSandboxMode]
  );

  return {
    topicsBySubject,
    loadingSubjectId,
    ensureSubjectTopics,
  };
}
