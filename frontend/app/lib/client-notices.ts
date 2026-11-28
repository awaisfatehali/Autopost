export const clientNotices = {
  unreachable: {
    title: "We couldn't reach the server",
    message: "We couldn't reach the server. Check your internet connection and try again.",
    next: "Check your connection, then try again.",
  },
  timeout: {
    title: "This is taking too long",
    message: "The request did not finish in time.",
    next: "Try again in a moment.",
  },
  session_expired: {
    title: "Your session ended",
    message: "Your session ended. Sign in again to continue.",
    next: "Sign in. What you typed on this page stays here.",
  },
  internal: {
    title: "Something went wrong",
    message: "Something went wrong on our side. Try again in a moment.",
    next: "Try again. If it keeps happening, use Show details and report the reference.",
  },
} as const;
