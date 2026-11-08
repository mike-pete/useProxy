// Bundlers replace process.env.NODE_ENV; the library itself needs no Node types.
declare const process: { env: { NODE_ENV?: string } };

const config: { enabled?: boolean } = {};

/** Call before the first useProxy renders. */
export function configureProxy(options: { enabled?: boolean }): void {
  Object.assign(config, options);
}

/** Whether the connector may open a connection: on outside production unless configureProxy says otherwise. */
export function connectorEnabled(): boolean {
  if (config.enabled !== undefined) return config.enabled;
  try {
    // Written out in full so bundlers can inline it.
    return process.env.NODE_ENV !== "production";
  } catch {
    return true;
  }
}
