/**
 * Failure from a model provider. outcome is what the usage log records:
 *   provider_error  network, HTTP, timeout or auth failure
 *   invalid_output  the model answered, but not in a usable shape
 *   refused         the model declined the request
 */
export class AiError extends Error {
  constructor(outcome, message) {
    super(message);
    this.name = 'AiError';
    this.outcome = outcome;
  }
}
