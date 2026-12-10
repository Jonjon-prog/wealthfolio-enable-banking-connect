// British spellings the repository writes the American way, for the bundle check (en.test.ts) and
// the repository check (spelling.test.ts). The -ise verbs need their ending, so `realistic` and
// `organism` pass; `cancellation` is American too, so `cancell` skips it.
export const BRITISH =
  /\b\w*(?:(?:authori|organi|recogni|reali|initiali|customi|minimi|summari)s(?:e|ed|es|ing|ation)|colour|behaviour|favour|honour|centre|licence|cancell(?!ation)|travell|catalogue)\w*/i;
