export interface AssistantReply { message: string; reviewRequired: boolean; changes: string[] }
type Message = string | Promise<string>;
/** A word problem the bench can solve and simulate itself, or the one value it still needs. */
export type ProblemPlan = { run(): Message } | { ask: string; unit?: string };
export interface AssistantHost {
  solve?(text: string): ProblemPlan | undefined;
  /** True for a physics question that must be answered with a running scene, not left as an unapplied edit. */
  asksProblem?(text: string): boolean;
  /** Shown while a slow model request is pending. */
  waiting?(message: string): void;
  measure?(text: string): string | undefined;
  demo(topic?: string): Message;
  run(seconds?: number): Message;
  pause(): Message;
  step?(): Message;
  measurements?(): Message;
  reset(): Message;
  undo?(): Message;
  baseline(): Message;
  compare(): Message;
  moon?(): Message;
  save(): Message;
  source(): Message;
  select(name: string): Message;
  create?(name: string, seconds?: number): Message;
  hasDrawing?(): boolean;
  interpret?(instruction?: string): Promise<AssistantReply>;
  review(text: string): Promise<AssistantReply>;
  apply(): Message;
  cancel(): Message;
}

const reply = (message: string): AssistantReply => ({ message, reviewRequired: false, changes: [] });
export const normalizeAssistantInput = (text: string) => text.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/^(?:hey\s+)?(?:jarvis|nox|knox)[,:]?\s+/, '').replace(/^please\s+|,?\s+please$/g, '').replace(/^(?:could|can|would) you (?:please )?(?=run|step|pause|resume|restart|reset|stop|save|simulate|change|set|make|start|play|show|create|build|open|select|double|halve)/, '').replace(/\s+/g, ' ');
const cancel = /^(?:no(?:,? thanks)?|cancel(?: (?:it|that|checking|the request|the change|the proposal|the preview))?|stop (?:checking|the request)|never mind|nevermind|discard(?: (?:it|that|the change))?)$/;
export const isAssistantCancellation = (text: string): boolean => cancel.test(normalizeAssistantInput(text));
const confirm = /^(?:yes(?:,? (?:apply|confirm)(?: it| that| the change| the changes)?)?(?:,? please)?|yeah|yep|apply(?: (?:it|that|the change|the changes|the preview))?|confirm(?: (?:it|that|the change|the changes|the preview))?|go ahead|do it)$/;
const builtin = '(spring(?: cart)?|pendulum|collision|fan|domino(?:es)?(?: effect| chain(?: reaction)?)?)';

export class AssistantActions {
  private tail: Promise<void> = Promise.resolve();
  private epoch = 0;
  private reviewId = 0;
  private pending?: { id: number };
  private awaitingAnswer = false;
  private reviewOpen = false;
  private question?: { text: string; ask: string; unit?: string };

  private host: AssistantHost;
  constructor(host: AssistantHost) { this.host = host; }

  handle(input: string): Promise<AssistantReply> {
    if (typeof input !== 'string' || input.trim().length > 4000) return Promise.reject(new Error('Use a command of at most 4000 characters.'));
    const text = normalizeAssistantInput(input), epoch = this.epoch, confirmation = this.pending?.id;
    const answer = this.awaitingAnswer ? this.reviewId : undefined;
    if (!text) return Promise.resolve(reply('Tell me what you would like to do.'));
    if (cancel.test(text)) {
      this.epoch++; this.question = undefined; this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false;
      // Cancellation interrupts a pending request; all other actions remain serialized.
      try { return Promise.resolve(this.host.cancel()).then(reply); }
      catch (error) { return Promise.reject(error); }
    }
    const operation = this.tail.then(() => this.execute(input.trim(), text, epoch, confirmation, answer));
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private async execute(input: string, text: string, epoch: number, confirmation?: number, answer?: number): Promise<AssistantReply> {
    if (epoch !== this.epoch) return reply('Cancelled before running.');
    if (confirm.test(text)) {
      if (confirmation !== undefined && this.pending?.id === confirmation) {
        this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false; this.reviewId++;
        try { return reply(await this.host.apply()); }
        catch (error) { await this.host.cancel(); throw error; }
      }
      if (/^(?:yes(?:,? please)?|yeah|yep)$/.test(text) && answer !== undefined && this.awaitingAnswer && answer === this.reviewId) return this.review(input, epoch);
      return reply('There is no reviewed change to apply. Wait for the review, then say yes.');
    }
    if (/^(?:hi|hello|hey|are you there|can you hear me)$/.test(text)) return reply(this.host.hasDrawing?.() ? 'I am here. Your drawing is ready; ask me to build it into a physics model.' : 'I am here. Show me a drawing or tell me what you want to build, then we can change it together.');
    if (/^(?:thanks|thank you)(?: nox)?$/.test(text)) return reply('You are welcome. What would you like to change next?');
    if (/^(?:build (?:a )?3d preview|interpret (?:my|the) (?:sketch|drawing|photo))$/.test(text) && this.host.interpret) {
      if (this.reviewOpen) await this.host.cancel();
      return this.review(input, epoch, () => this.host.interpret!());
    }
    // A visible source takes precedence over named presets and the text-only scene editor.
    if (this.host.hasDrawing?.() && this.host.interpret && /^(?:(?:can|could|would|will) you(?: please)? )?(?:build|make|create|recreate|turn|convert|render|model|simulate|interpret)\b/.test(text)) {
      if (this.reviewOpen) await this.host.cancel();
      return this.review(input, epoch, () => this.host.interpret!(input));
    }
    const plan = this.plan(input);
    if (plan) {
      if (this.reviewOpen) { this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false; this.reviewId++; await this.host.cancel(); }
      return reply('ask' in plan ? plan.ask : await plan.run());
    }
    if (!this.reviewOpen) {
      const measurement = this.host.measure?.(text);
      if (measurement) return reply(measurement);
    }
    let action: (() => Message) | undefined;
    const timed = /^(create a ramp and run|(?:play|run|simulate)(?: (?:it|the simulation|the experiment))?) for (.+?) (?:s|seconds?|secs?)$/.exec(text);
    if (/^(?:compare|rerun|repeat|try)(?: it)? (?:with |under |on )?(?:the )?(?:moon|lunar)(?: gravity)?$/.test(text) && this.host.moon) action = () => this.host.moon!();
    else if (timed) {
      const word = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(timed[2]!);
      const seconds = word >= 0 ? word : /^(?:\d+\.?\d*|\.\d+)$/.test(timed[2]!) ? Number(timed[2]) : NaN;
      if (!Number.isFinite(seconds) || seconds < .1 || seconds > 30) return reply('Choose a duration from 0.1 to 30 seconds, like “run for two seconds”.');
      if (timed[1] === 'create a ramp and run' && this.host.create) action = () => this.host.create!('ramp-ball', seconds);
      else action = () => this.host.run(seconds);
    } else if (/^(?:demo|(?:start|run)(?: a| the)? demo|show (?:me )?(?:a demo|what you can do|everything)|take me through it|what can you do|demonstrate(?: what you can do)?)$/.test(text)) action = () => this.host.demo();
    else if (new RegExp(`^(?:show(?: me)?|demonstrate) (?:a |the )?${builtin}(?: demo| experiment| simulation)?$`).test(text)) action = () => this.host.demo(input);
    else if (/^(?:run|start|play|resume|continue)(?: (?:it|the experiment|experiment|the simulation|simulation))?$/.test(text)) action = () => this.host.run();
    else if (/^(?:step|step forward|advance one frame|advance one step)$/.test(text) && this.host.step) action = () => this.host.step!();
    else if (/^(?:measure|(?:show|open)(?: me)?(?: the)? (?:measurements|graph|plot))$/.test(text) && this.host.measurements) action = () => this.host.measurements!();
    else if (/^(?:pause|stop)(?: (?:it|the experiment|experiment|the simulation|simulation))?$/.test(text)) action = () => this.host.pause();
    else if (/^(?:reset|restart)(?: (?:it|the experiment|experiment|the simulation|simulation))?$|^start over$/.test(text)) action = () => this.host.reset();
    else if (/^(?:undo(?: (?:it|that|the change|the last change))?|go back(?: one version)?)$/.test(text) && this.host.undo) action = () => this.host.undo!();
    else if (/^(?:(?:keep|save|set|remember)(?: this as)?(?: a| the)? )?baseline$/.test(text)) action = () => this.host.baseline();
    else if (/^(?:compare(?: (?:it|with (?:the )?baseline))?|measure|(?:show|open)(?: me)?(?: the)? measurements)$/.test(text)) action = () => this.host.compare();
    else if (/^save(?: (?:it|this experiment|the experiment|experiment|my work))?$/.test(text)) action = () => this.host.save();
    else if (/^(?:source|draw|(?:show|open)(?: me)?(?: the| my| original)? (?:source|sketch|drawing|photo))$/.test(text)) action = () => this.host.source();
    else {
      const selected = /^(?:select|choose|focus on) (?:the )?(.+)$/.exec(text);
      const created = new RegExp(`^(?:(?:can|could|would|will) you(?: please)? )?(?:create|open|make|build|simulate)(?: me)? (?:a |an |the )?(ramp(?: (?:with|and) (?:a |the )?ball)?|ball (?:on|rolling down) (?:a |the )?ramp|${builtin})(?: experiment| simulation)?$`).exec(text);
      if (selected) action = () => this.host.select(selected[1]!);
      else if (created && this.host.create) action = () => this.host.create!(/\bramp\b/.test(created[1]!) ? 'ramp-ball' : /^domino/.test(created[1]!) ? 'dominoes' : created[1]!.replace(' cart', ''));
    }
    if (action) {
      const discarded = this.reviewOpen;
      if (discarded) { this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false; this.reviewId++; await this.host.cancel(); }
      const message = await action();
      return reply(discarded ? `${message} The earlier unapplied change was cancelled.` : message);
    }
    if (this.awaitingAnswer) return this.review(input, epoch);
    let words = input;
    if (/^(?:double (?:its|the|this) mass|make (?:it|this) twice as heavy)$/.test(text)) words = 'set this mass x2';
    else if (/^halve (?:its|the|this) mass$/.test(text)) words = 'set this mass x0.5';
    else {
      const gravity = /^(?:(?:set|change) (?:the )?)?gravity(?: (?:to|at))? ((?:minus |negative )?-?(?:\d+(?:\.\d+)?|\.\d+))(?: (?:m\/s2|m\/s²|meters per second squared))?$/.exec(text);
      if (gravity) words = `gravity ${gravity[1]!.replace(/^(?:minus|negative) /, '-')}`;
    }
    return this.host.asksProblem?.(input) ? this.answer(input, epoch) : this.review(words, epoch);
  }

  /** A short reply such as “35 degrees” completes the question that asked for it. */
  private plan(input: string): ProblemPlan | undefined {
    const open = this.question; this.question = undefined;
    // While the scene editor waits for an answer, only a new question may replace it.
    if (!this.host.solve || this.awaitingAnswer && !this.host.asksProblem?.(input)) return undefined;
    let text = input, plan = this.host.solve(input);
    if (open && (!plan || 'ask' in plan)) {
      const bare = /^(?:\d+\.?\d*|\.\d+|[a-z]+(?:[ -][a-z]+)?)$/i.test(input.replace(/[.!?]+$/, '')) && open.unit;
      const joined = `${open.text} ${input.replace(/[.!?]+$/, '')}`, forms = bare ? [`${joined} ${open.unit}`, joined] : [joined];
      for (const form of forms) {
        const next = this.host.solve(form);
        if (next && (!('ask' in next) || next.ask !== open.ask)) { text = form; plan = next; break; }
      }
    }
    if (plan && 'ask' in plan) this.question = { text, ask: plan.ask, unit: plan.unit };
    return plan;
  }

  /** The model builds questions the bench cannot solve itself. The scene then runs instead of waiting for a yes. */
  private async answer(input: string, epoch: number): Promise<AssistantReply> {
    this.host.waiting?.('This question needs the free AI. It can take about a minute. You can say cancel.');
    let result: AssistantReply;
    try { result = await this.review(input, epoch); }
    catch (error) {
      throw new Error(`I could not solve this one, and nothing was built. Try again, or ask one part at a time. Reason: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    if (epoch !== this.epoch || !result.reviewRequired) return result;
    this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false; this.reviewId++;
    try { await this.host.apply(); } catch (error) { await this.host.cancel(); throw error; }
    const running = await this.host.run();
    return reply(`${result.message}\nThe AI wrote this answer and scene. Nox did not check its numbers.\n${running}`);
  }

  private async review(text: string, epoch: number, request = () => this.host.review(text)): Promise<AssistantReply> {
    const id = ++this.reviewId;
    this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = true;
    try {
      const result = await request();
      if (epoch !== this.epoch || id !== this.reviewId) return reply('The request was cancelled. Nothing was applied.');
      this.pending = result.reviewRequired ? { id } : undefined;
      this.awaitingAnswer = !result.reviewRequired;
      return { ...result, changes: [...result.changes] };
    } catch (error) {
      if (epoch !== this.epoch) return reply('The request was cancelled. Nothing was applied.');
      this.pending = undefined; this.awaitingAnswer = false; this.reviewOpen = false;
      throw error;
    }
  }
}
