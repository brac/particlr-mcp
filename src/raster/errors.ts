// A typed error the render tool turns into an agent-actionable `isError` result
// (as opposed to an unexpected throw). Thrown for inputs the CPU renderer cannot
// honor: an unsupported embedded texture format, a corrupt PNG, an oversize
// request. The message is written for an agent to act on.
export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenderError";
  }
}
