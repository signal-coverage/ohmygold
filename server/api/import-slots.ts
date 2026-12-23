import { TRPCError } from "@trpc/server";

/**
 * Previews and imports that may run at once in this process. Each holds a database connection for up to minutes and a
 * whole workbook in memory, and the rest of the app shares the same pool.
 */
export const MAX_RUNNING_IMPORTS = 3;

/** Seconds a refused client is told to wait. A guess: how long the running ones take depends on their size. */
export const RETRY_AFTER_SECONDS = 30;

/** Who is previewing or importing now. It only sees its own process: several instances would need a shared limiter. */
export class ImportSlots {
  private readonly users = new Set<string>();

  /** Runs `work` in a free slot, or refuses at once: at most one per user and `MAX_RUNNING_IMPORTS` in all. */
  async run<T>(userId: string, work: () => Promise<T>): Promise<T> {
    if (this.users.has(userId)) throw busy("Todavía hay otra revisión o importación suya en curso. Espere a que termine e inténtelo de nuevo.");
    if (this.users.size >= MAX_RUNNING_IMPORTS) throw busy("El servidor está ocupado con otras importaciones. Inténtelo de nuevo en un minuto.");
    this.users.add(userId);
    try {
      return await work();
    } finally {
      this.users.delete(userId);
    }
  }
}

const busy = (message: string) => new TRPCError({ code: "TOO_MANY_REQUESTS", message });
