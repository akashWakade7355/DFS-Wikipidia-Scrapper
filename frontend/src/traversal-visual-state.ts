import type { TraversalEvent } from '@wikipath/shared';

export type TraversalVisualCue =
  | { kind: 'entry'; nodeId: string; sequence: number }
  | {
      kind: 'return';
      fromNodeId: string;
      toNodeId: string | null;
      sequence: number;
    }
  | {
      kind: 'option';
      nodeId: string;
      optionId: string;
      sequence: number;
      status: 'considered' | 'skipped';
    };

export function getTraversalVisualCue(
  event: TraversalEvent,
): TraversalVisualCue | null {
  switch (event.kind) {
    case 'node_entered':
      return {
        kind: 'entry',
        nodeId: event.nodeId,
        sequence: event.sequence,
      };
    case 'branch_returned':
      return {
        kind: 'return',
        fromNodeId: event.fromNodeId,
        toNodeId: event.toNodeId,
        sequence: event.sequence,
      };
    case 'link_considered':
    case 'link_skipped':
      return {
        kind: 'option',
        nodeId: event.nodeId,
        optionId: event.optionId,
        sequence: event.sequence,
        status: event.kind === 'link_skipped' ? 'skipped' : 'considered',
      };
    default:
      return null;
  }
}
