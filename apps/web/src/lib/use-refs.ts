'use client';
import * as React from 'react';
import { authClient } from './auth-client';
import { useApi } from './use-api';
import type { ApiList, ApiSequence, ApiStage } from './api-types';

/** Étapes du pipeline configurées pour l'organisation. */
export function useStages(enabled = true) {
  const r = useApi<{ items: ApiStage[] }>(enabled ? '/api/pipeline/stages' : null);
  return r.data?.items ?? [];
}

export function useLists(enabled = true) {
  return useApi<{ items: ApiList[] }>(enabled ? '/api/lists' : null);
}

export function useSequences(enabled = true) {
  return useApi<{ items: ApiSequence[] }>(enabled ? '/api/sequences' : null);
}

/** Membres de l'organisation (Better Auth). */
export function useMembers(enabled = true) {
  const [members, setMembers] = React.useState<{ userId: string; name: string; role: string }[]>(
    [],
  );
  React.useEffect(() => {
    if (!enabled) return;
    void authClient.organization.getFullOrganization().then(({ data }) => {
      const d = data as unknown as {
        members?: { userId: string; role: string; user: { name: string } }[];
      } | null;
      setMembers(
        (d?.members ?? []).map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
      );
    });
  }, [enabled]);
  return members;
}
