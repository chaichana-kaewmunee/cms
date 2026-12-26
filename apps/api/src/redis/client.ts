let sharedClient: Bun.RedisClient | null | undefined;

export function getSharedRedisClient(): Bun.RedisClient | null {
  if (sharedClient !== undefined) {
    return sharedClient;
  }
  const url = process.env.REDIS_URL;
  sharedClient = url ? new Bun.RedisClient(url) : null;
  return sharedClient;
}

export async function closeSharedRedisClient(): Promise<void> {
  if (!sharedClient) return;
  try {
    sharedClient.close();
  } catch {
    // Best-effort shutdown
  } finally {
    sharedClient = undefined;
  }
}
