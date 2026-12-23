/** Cloudflare 執行環境內建的模組，只宣告用得到的部分。 */
declare module 'cloudflare:workers' {
  export type WorkflowEvent<T = unknown> = { payload: T };
  export interface WorkflowStep {
    do<T>(name: string, options: object, run: () => Promise<T>): Promise<T>;
  }
  export class WorkflowEntrypoint<Env = unknown, Params = unknown> {
    protected env: Env;
    constructor(context: unknown, env: Env);
    run(event: WorkflowEvent<Params>, step: WorkflowStep): Promise<unknown>;
  }
  export class DurableObject<Env = unknown> {
    protected env: Env;
    protected ctx: { container?: any };
    constructor(context: unknown, env: Env);
  }
}
