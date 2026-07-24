export interface AuditEventDraft {
  readonly action: string;
  readonly actorId: string;
  readonly correlationId: string;
  readonly outcome: 'accepted' | 'rejected' | 'succeeded' | 'failed';
  readonly targetId: string;
  readonly targetType: string;
}

export interface AuditSink {
  append(event: AuditEventDraft): Promise<void>;
}

export const AUDIT_IMPLEMENTATION_STATUS = 'abstraction-only' as const;
