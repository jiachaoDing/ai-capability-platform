import { atom } from 'jotai';
import { atomFamily } from 'jotai/utils';
import { Constants } from 'librechat-data-provider';
import { createTabIsolatedAtom } from '~/store/jotai-utils';

export const actionToolsByConversation = atomFamily((conversationId: string) =>
  conversationId === Constants.NEW_CONVO
    ? atom<string[]>([])
    : createTabIsolatedAtom<string[]>(`actionTools:${conversationId}`, []),
);
