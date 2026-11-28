export const SIGN_IN_SLOW = "Sign-in is taking too long. Check that the API and database are running.";

export function loginFailureMessage(error: unknown): string | null {
  if (!(error instanceof Error)) {
    return null;
  }
  if (error.message === SIGN_IN_SLOW) {
    return SIGN_IN_SLOW;
  }
  if (error.name === "MongoServerSelectionError" || error.name === "MongoNetworkError" || error.name === "MongoServerError") {
    return SIGN_IN_SLOW;
  }
  if (/timed out|ETIMEOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND/i.test(error.message)) {
    return SIGN_IN_SLOW;
  }
  return null;
}

export async function withStageTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(SIGN_IN_SLOW)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function logLoginStage(nodeEnv: string, stage: string, ms: number): void {
  if (nodeEnv === "production") {
    return;
  }
  process.stdout.write(`${JSON.stringify({ event: "login.timing", stage, ms })}\n`);
}
