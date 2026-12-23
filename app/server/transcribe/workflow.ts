import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../core/env';
import { migrate } from '../db/migrate';
import { transcribe } from './pipeline';

export class TranscriptWorkflow extends WorkflowEntrypoint<Env, { trackId: string }> {
  async run(event: WorkflowEvent<{ trackId: string }>, step: WorkflowStep) {
    await migrate(this.env);
    return transcribe(this.env, event.payload, step);
  }
}
