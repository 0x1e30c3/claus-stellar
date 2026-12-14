// Domain errors for Gaian. Each message is a sentence; the router passes it on.

export class GaianOffError extends Error {
  constructor(
    message = "Cash-out through Gaian is not set up on this deployment.",
  ) {
    super(message);
    this.name = "GaianOffError";
  }
}

/**
 * Gaian refused a request, or could not be reached. `code` is Gaian's own
 * (`error.code` on payment endpoints, derived from the status elsewhere), and
 * the message is already the sentence to show.
 */
export class GaianError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GaianError";
  }
}
