export const CSRF_HEADER = "x-requested-with";
export const CSRF_VALUE = "seo";

export function checkCsrf(request: Request, origin: string): boolean {
  if (request.method === "GET" || request.method === "HEAD") {
    return true;
  }
  if (request.headers.get(CSRF_HEADER) !== CSRF_VALUE) {
    return false;
  }
  const sent = request.headers.get("origin");
  return sent === origin || loopbackMatch(sent, origin);
}

function loopbackMatch(sent: string | null, expected: string): boolean {
  if (sent === null) {
    return false;
  }
  try {
    const left = new URL(sent);
    const right = new URL(expected);
    return left.protocol === right.protocol && left.port === right.port && loopback(left.hostname) && loopback(right.hostname);
  } catch {
    return false;
  }
}

function loopback(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}
