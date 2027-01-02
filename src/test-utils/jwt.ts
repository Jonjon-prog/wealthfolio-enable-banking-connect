const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A token that reads as one the addon signed, for `kid` until `exp`, with the signature of nobody. */
export const fakeJwt = (kid: unknown, exp: unknown, signature = 'signature') =>
  `${part({ typ: 'JWT', alg: 'RS256', kid })}.${part({ iss: 'enablebanking.com', exp })}.${signature}`;
