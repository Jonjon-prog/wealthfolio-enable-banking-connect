// British spellings the repository writes the American way, for the bundle check (en.test.ts) and
// the repository check (spelling.test.ts). `cancellation` is American too, so `cancell` skips it.
export const BRITISH =
  /\b\w*(authoris|organis|recognis|realis|initialis|customis|minimis|summaris|colour|behaviour|favour|honour|centre|licence|cancell(?!ation)|travell|catalogue)\w*/i;
