import { z } from 'zod';

// Keep schema constants independent of service imports. These services can be
// loaded first by either the HTTP router or a standalone background process.
export const MEMORY_SOURCE_KINDS = ['workbench', 'mail', 'channel', 'followup'] as const;
export type MemorySourceKind = typeof MEMORY_SOURCE_KINDS[number];
export const memorySourceRef = z.object({ kind: z.enum(MEMORY_SOURCE_KINDS), id: z.string().regex(/^[a-f\d]{24}$/i) }).strict();
