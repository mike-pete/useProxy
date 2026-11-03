/** The channel a session's commands travel on. On the server it is always built from the verified user, never from client input. */
export const channelFor = (userId: string, sessionId: string) => `u:${userId}:s:${sessionId}`;
