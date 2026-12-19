// Source connector API types — re-export shared Zod SSOT (was local parallel island).
export type {
  ConnectorDiagnostic as Diagnostic,
  SourceConnectorDescriptor,
  FrontmatterSummary,
  SnapshotEntry,
  Snapshot,
  ImportScope,
  SyncCandidate,
  SyncCandidates,
  SourceConnectorBinding as ConnectorBindingRead,
  ImportResultItem,
  ImportScopeApplyResponse,
} from '@crystalith/shared';
