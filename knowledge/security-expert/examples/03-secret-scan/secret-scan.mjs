// Scan a proposed change for secrets before the owner can approve it (OWASP Secrets Management: detect leaks).
// Patterns are deliberately broad; a hit blocks Approve and is shown to the owner with the value masked.
export const PATTERNS = [
  ["Anthropic API key", /sk-ant-[A-Za-z0-9_-]{20,}/g],
  ["GitHub token", /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/g],
  ["Stripe secret key", /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}\b/g],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{16,}\b/g],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}\b/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["Supabase secret key (never allowed anywhere, review V4)", /\bsb_secret_[A-Za-z0-9_-]{8,}\b/g],
  ["Private key block", /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/g],
  ["JWT (e.g. Supabase service role)", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ["Generic secret assignment", /\b(api[_-]?key|secret|password|token)\b\s*[:=]\s*["'][^"'\s]{12,}["']/gi],
];

const mask = (s) => (s.length <= 8 ? "****" : `${s.slice(0, 4)}…${s.slice(-2)}`);

export function scanFiles(files) {
  const findings = [];
  for (const { path, content } of files) {
    content.split("\n").forEach((line, i) => {
      for (const [kind, re] of PATTERNS) {
        for (const m of line.matchAll(re)) findings.push({ path, line: i + 1, kind, match: mask(m[0]) });
      }
    });
  }
  return findings;
}
