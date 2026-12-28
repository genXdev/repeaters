export class ThrottledAction {

  private lastRunAt: number = 0;
  private timerId: number = 0;

  constructor(
    private readonly intervalMilliseconds: number,
    private readonly action: () => void
  ) {
  }

  public schedule(): void {
    const elapsed: number = Date.now() - this.lastRunAt;
    if (elapsed >= this.intervalMilliseconds) {
      this.runNow();
      return;
    }

    if (this.timerId !== 0) return;

    this.timerId = window.setTimeout((): void => {
      this.timerId = 0;
      this.runNow();
    }, this.intervalMilliseconds - elapsed);
  }

  public markRun(): void {
    this.lastRunAt = Date.now();
  }

  public runNow(): void {
    this.lastRunAt = Date.now();
    this.action();
  }

  public cancel(): void {
    if (this.timerId !== 0) {
      window.clearTimeout(this.timerId);
      this.timerId = 0;
    }
  }
}
