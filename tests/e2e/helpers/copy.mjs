// Exact strings from Wren's flow specs (docs/design/flows/*.md). A builder who changes the words breaks
// the test on purpose: the spec is the contract. Change here and in the flow spec together.
export const AUTH = {
  loginH1: "Welcome back",
  signupH1: "Create your account",
  forgotH1: "Forgot password",
  checkEmail: "Check your email",
  wrongCreds: "That email and password don't match. Check them and try again, or reset your password.",
  tooShort: "Use at least 12 characters.",
  emailEmpty: "Enter your email.",
  loggedOut: "You're logged out.",
  googleCancelled: "Google sign-in was cancelled. Try again, or use your email.",
  expiredLink: "That link has expired",
};
export const SHELL = {
  cantStartH1: "Hearthlist can't start right now",
  cantStartBody: "Something isn't ready on our side. Nothing you did caused it.",
  // v2 replaced the v1 "Home" page: a signed-in person with no household lands on first run (F1). Name kept so the v1 specs read the same.
  homeH1: "Let's set up your home",
  youreIn: "You're in.",
  accountH1: "Account",
};
export const CONSOLE = {
  s9H1: "This page isn't available",
  codeH1: "Enter your code",
  setupH1: "Set up two-step verification",
  setupOn: "Two-step verification is on",
  agentsH1: "Agents",
  approveDialog: "Enter the 6-digit code to approve",
  wrongCode: "That code didn't work. Codes change every 30 seconds, so wait for the next one and try again.",
  hashMismatch: "This proposal changed after you opened it. Nothing was committed. Reload it and read it again.",
  stale: /The site changed since this was proposed\. Nothing was committed\./,
  freshCode: "Enter a new code from your app.",
};
