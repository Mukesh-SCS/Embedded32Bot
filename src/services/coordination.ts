// One writer per PR in a single Probot worker. Check events can arrive together,
// and overlapping list-then-create calls used to create duplicate status comments.
export class Coordinator {
  private tails = new Map<number, Promise<void>>();
  private deliveries = new Map<string, Promise<void>>();

  run<T>(number: number, operation: () => Promise<T>): Promise<T> {
    const task = (this.tails.get(number) ?? Promise.resolve()).then(operation);
    const tail = task.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(number, tail);
    void tail.then(() => {
      if (this.tails.get(number) === tail) this.tails.delete(number);
    });
    return task;
  }

  // Redeliveries reuse a comment ID. Allow retry on an unhandled exception.
  once(id: string, operation: () => Promise<void>): Promise<void> {
    const existing = this.deliveries.get(id);
    if (existing) return existing;
    const task = operation().catch((error) => {
      this.deliveries.delete(id);
      throw error;
    });
    if (this.deliveries.size >= 2048) this.deliveries.delete(this.deliveries.keys().next().value!);
    this.deliveries.set(id, task);
    return task;
  }
}
