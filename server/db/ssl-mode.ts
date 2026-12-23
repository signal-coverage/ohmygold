/**
 * Writes out the SSL mode `pg` already applies. It treats `prefer`, `require` and `verify-ca` as `verify-full`
 * and warns that its next major version will not. Neon's connection strings say `require`, so naming
 * `verify-full` keeps today's certificate verification through that upgrade and silences the warning.
 */
export function withExplicitSslMode(url: string): string {
  if (url.includes("uselibpqcompat=true")) return url;
  return url.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/, "$1verify-full");
}
