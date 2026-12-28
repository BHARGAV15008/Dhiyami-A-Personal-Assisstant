import { createHash } from 'node:crypto';
import type { AuditChainEntry, AuditChainVerification, ExecutionLog } from '../shared/types';

export const GENESIS_HASH = '0'.repeat(64);

export function computeAuditEntryHash(payload: {
  index: number;
  prevHash: string;
  timestamp: string;
  action: string;
  toolName: string;
  status: string;
  summary: string;
}): string {
  const canonical = JSON.stringify({
    index: payload.index,
    prevHash: payload.prevHash,
    timestamp: payload.timestamp,
    action: payload.action,
    toolName: payload.toolName,
    status: payload.status,
    summary: payload.summary,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function buildAuditChainEntry(
  prevEntries: AuditChainEntry[],
  log: ExecutionLog
): AuditChainEntry {
  const prev = prevEntries.length > 0 ? prevEntries[prevEntries.length - 1] : null;
  const index = prev ? prev.index + 1 : 0;
  const prevHash = prev ? prev.hash : GENESIS_HASH;
  const hash = computeAuditEntryHash({
    index,
    prevHash,
    timestamp: log.timestamp,
    action: `${log.source}:${log.toolName}`,
    toolName: log.toolName,
    status: log.status,
    summary: log.summary,
  });
  return {
    id: `ach-${log.id}`,
    index,
    prevHash,
    hash,
    timestamp: log.timestamp,
    action: `${log.source}:${log.toolName}`,
    toolName: log.toolName,
    status: log.status,
    summary: log.summary,
  };
}

export function verifyAuditChainEntries(entries: AuditChainEntry[]): AuditChainVerification {
  if (entries.length === 0) {
    return {
      valid: true,
      totalEntries: 0,
      headHash: GENESIS_HASH,
      message: 'Audit chain is empty (genesis state).',
    };
  }

  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: entries.length,
        brokenAtIndex: entry.index,
        headHash: entries[entries.length - 1].hash,
        message: `Chain linkage broken at entry #${entry.index}.`,
      };
    }
    const recomputed = computeAuditEntryHash({
      index: entry.index,
      prevHash: entry.prevHash,
      timestamp: entry.timestamp,
      action: entry.action,
      toolName: entry.toolName,
      status: entry.status,
      summary: entry.summary,
    });
    if (recomputed !== entry.hash) {
      return {
        valid: false,
        totalEntries: entries.length,
        brokenAtIndex: entry.index,
        headHash: entries[entries.length - 1].hash,
        message: `Hash mismatch detected at entry #${entry.index} (entry modified).`,
      };
    }
    expectedPrev = entry.hash;
  }

  return {
    valid: true,
    totalEntries: entries.length,
    headHash: entries[entries.length - 1].hash,
    message: `Integrity verified · ${entries.length} intact SHA-256 linked ${entries.length === 1 ? 'record' : 'records'}.`,
  };
}
