import { NextResponse, type NextRequest } from "next/server";

import { pageGate } from "./src/gate";
import { SESSION_COOKIE } from "./src/session";

export function proxy(request: NextRequest): NextResponse {
  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const decision = pageGate(request.nextUrl.pathname, token.length > 0);
  if (decision === "allow") {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
