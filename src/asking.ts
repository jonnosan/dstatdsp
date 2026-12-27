/** A question to the owner before something that can't be undone, shown in the page (views/Question.tsx). It names no device. One at a time: a
 *  second question answers the first with no. */
export interface Question {
  lines: readonly string[];
  yes: string;
  no: string;
  /** something else that may be done first, as often as the owner likes */
  extra?: { label: string; act(): void };
}
export class Asking {
  now: Question | null = null;
  private reply: ((yes: boolean) => void) | null = null;
  constructor(private readonly tell: () => void) {}
  ask(q: Question): Promise<boolean> {
    this.reply?.(false);
    this.now = q;
    this.tell();
    return new Promise((r) => (this.reply = r));
  }
  answer(yes: boolean) {
    const r = this.reply;
    this.now = this.reply = null;
    this.tell();
    r?.(yes);
  }
}
