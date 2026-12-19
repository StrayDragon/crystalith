// Source connector wire types — re-export shared Zod SSOT (was local parallel island).
export type {
  SourceConnectorDescriptor,
  SourceConnectorsListResponse,
  SnapshotEntry,
  Snapshot,
  ImportScope,
  SyncCandidate,
  SyncCheckResult,
  SourceConnectorBinding as ConnectorBindingRead,
  ImportResultItem,
  ImportScopeApplyResponse,
} from '@crystalith/shared';
