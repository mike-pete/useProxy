/** Everything stored or sent for a user starts with this, so one user can never address another's data. */
export const userPrefix = (userId: string) => `u:${userId}:`;

/** The prefix of every channel a user may subscribe to. */
export const channelPrefix = (userId: string) => `${userPrefix(userId)}s:`;

/** The channel a session's commands and override changes travel on. On the server it is always built from the verified user, never from client input. */
export const channelFor = (userId: string, sessionId: string) => `${channelPrefix(userId)}${sessionId}`;
