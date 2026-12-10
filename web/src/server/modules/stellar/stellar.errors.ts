// Domain errors for the Stellar rail. Each message is a sentence a person
// can act on; the routers pass it through unchanged.

export class StellarOffError extends Error {
  constructor(message = "The Stellar rail is not set up on this deployment.") {
    super(message);
    this.name = "StellarOffError";
  }
}

export class NotActivatedError extends Error {
  constructor(message = "This merchant has not turned on USDC payments yet.") {
    super(message);
    this.name = "NotActivatedError";
  }
}

/** The payer's account cannot make this payment yet (no account, trustline, or funds). */
export class PayerNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayerNotReadyError";
  }
}

/** What came back from the chain is not what we asked for. Nothing is recorded. */
export class ChainMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainMismatchError";
  }
}

/** The network refused or failed the transaction. */
export class TxFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TxFailedError";
  }
}

/** Not yet on chain; ask again shortly. */
export class TxPendingError extends Error {
  constructor(message = "The network has not confirmed that transaction yet.") {
    super(message);
    this.name = "TxPendingError";
  }
}
