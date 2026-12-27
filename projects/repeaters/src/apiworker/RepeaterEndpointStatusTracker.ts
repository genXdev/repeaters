import type { RepeaterEndpointKey } from "../typescript/shared/RepeaterModels.js";

const StreamFailureConfirmationMilliseconds: number = 8000;
const RequestFailureConfirmationMilliseconds: number = 2000;
const RequestFailureConfirmationCount: number = 2;
const StreamEndpoints: ReadonlySet<RepeaterEndpointKey> = new Set<RepeaterEndpointKey>([
  "events",
  "aprsEvents"
]);

export class RepeaterEndpointStatusTracker {

  private readonly offlineEndpoints: Set<RepeaterEndpointKey> = new Set<RepeaterEndpointKey>();
  private readonly failureCounts: Map<RepeaterEndpointKey, number> = new Map<RepeaterEndpointKey, number>();
  private readonly pendingTimers: Map<RepeaterEndpointKey, ReturnType<typeof setTimeout>> =
    new Map<RepeaterEndpointKey, ReturnType<typeof setTimeout>>();

  constructor(private readonly onChange: (offlineEndpoints: RepeaterEndpointKey[]) => void) {
  }

  public reportSuccess(endpoint: RepeaterEndpointKey): void {
    this.cancelPendingFailure(endpoint);
    this.setConfirmedOffline(endpoint, false);
  }

  public reportFailure(endpoint: RepeaterEndpointKey): void {
    if (this.offlineEndpoints.has(endpoint)) return;

    if (StreamEndpoints.has(endpoint)) {
      if (this.pendingTimers.has(endpoint)) return;

      const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
        this.pendingTimers.delete(endpoint);
        this.setConfirmedOffline(endpoint, true);
      }, StreamFailureConfirmationMilliseconds);
      this.pendingTimers.set(endpoint, timer);
      return;
    }

    const failures: number = (this.failureCounts.get(endpoint) ?? 0) + 1;
    this.failureCounts.set(endpoint, failures);

    if (failures >= RequestFailureConfirmationCount && !this.pendingTimers.has(endpoint)) {
      const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
        this.pendingTimers.delete(endpoint);
        this.setConfirmedOffline(endpoint, true);
      }, RequestFailureConfirmationMilliseconds);
      this.pendingTimers.set(endpoint, timer);
    }
  }

  public cancelPendingFailure(endpoint: RepeaterEndpointKey): void {
    this.failureCounts.delete(endpoint);

    const timer: ReturnType<typeof setTimeout> | undefined = this.pendingTimers.get(endpoint);
    if (timer === undefined) return;

    clearTimeout(timer);
    this.pendingTimers.delete(endpoint);
  }

  public clearEndpoint(endpoint: RepeaterEndpointKey): void {
    this.cancelPendingFailure(endpoint);
    this.setConfirmedOffline(endpoint, false);
  }

  public reset(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }

    this.pendingTimers.clear();
    this.failureCounts.clear();

    if (this.offlineEndpoints.size === 0) return;

    this.offlineEndpoints.clear();
    this.onChange(this.getOfflineEndpoints());
  }

  public getOfflineEndpoints(): RepeaterEndpointKey[] {
    return Array.from(this.offlineEndpoints);
  }

  private setConfirmedOffline(endpoint: RepeaterEndpointKey, offline: boolean): void {
    if (offline === this.offlineEndpoints.has(endpoint)) return;

    if (offline) {
      this.offlineEndpoints.add(endpoint);
    } else {
      this.offlineEndpoints.delete(endpoint);
      this.failureCounts.delete(endpoint);
    }

    this.onChange(this.getOfflineEndpoints());
  }
}
