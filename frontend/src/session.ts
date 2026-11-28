export const SESSION_COOKIE = "seo_session";
const SESSION_SECONDS = 12 * 60 * 60;

export function cookieOptions(secure: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
} {
  return { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: SESSION_SECONDS };
}
