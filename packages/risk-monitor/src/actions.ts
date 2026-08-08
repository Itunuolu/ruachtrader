import type { RiskActionType, RiskActionStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};

export interface ActionInput {
  readonly incidentId: string;
  readonly actionType: RiskActionType;
  readonly targetId: string | null;
}

export interface ActionRecord {
  readonly id: string;
  readonly incidentId: string;
  readonly actionType: RiskActionType;
  readonly status: RiskActionStatus;
  readonly executedAt: Date | null;
  readonly errorMessage: string | null;
}

export interface ActionStore {
  create(input: ActionInput): Promise<ActionRecord>;
  findExecutedByType(incidentId: string, actionType: RiskActionType): Promise<ActionRecord | null>;
  markExecuted(actionId: string, result: Record<string, unknown>): Promise<ActionRecord>;
  markFailed(actionId: string, errorMessage: string): Promise<ActionRecord>;
  markSkipped(actionId: string): Promise<ActionRecord>;
}

export type ActionHandler = (action: ActionRecord) => Promise<Record<string, unknown>>;

export class ActionExecutor {
  private readonly handlers: Map<string, ActionHandler> = new Map();

  public constructor(private readonly store: ActionStore) {}

  public registerHandler(actionType: string, handler: ActionHandler): void {
    this.handlers.set(actionType, handler);
  }

  public async execute(input: ActionInput): Promise<ActionRecord> {
    const existing = await this.store.findExecutedByType(input.incidentId, input.actionType);
    if (existing !== null) {
      return existing;
    }

    const action = await this.store.create(input);

    const handler = this.handlers.get(input.actionType);
    if (handler === undefined) {
      return this.store.markSkipped(action.id);
    }

    try {
      const result = await handler(action);
      return this.store.markExecuted(action.id, result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return this.store.markFailed(action.id, message);
    }
  }
}
