const config: { enabled?: boolean; port?: number } = {};

/** Call before the first useProxy renders. */
export function configureProxy(options: {
  /** Whether the connector may open a connection. Defaults to on outside production. */
  enabled?: boolean;
  /** The port to connect to when the URL doesn't name one with ?useProxy=<port>. */
  port?: number;
}): void {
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

/** The port configureProxy named, if any. */
export const configuredPort = (): number | undefined => config.port;
