import { describe, expect, it } from 'vitest';
import { unapprovedHost, unapprovedMessage } from './host-approval';
import { formatEnglish } from './message';

const NETWORK = "Addon network host 'api.enablebanking.com' is not approved";
const PAGE = 'Addon external URL host is not an approved network host';

describe('unapprovedHost', () => {
  it('reads the host a refused network call names', () => {
    expect(unapprovedHost(new Error(NETWORK))).toBe('api.enablebanking.com');
    expect(unapprovedHost(NETWORK)).toBe('api.enablebanking.com');
  });

  it('takes the host of a refused page from the address, since the host does not name it', () => {
    expect(unapprovedHost(new Error(PAGE), 'https://Tilisy.EnableBanking.com/ais/start?x=1')).toBe(
      'tilisy.enablebanking.com',
    );
  });

  it('does not guess a host for a refused page when no valid address is known', () => {
    expect(unapprovedHost(new Error(PAGE))).toBeUndefined();
    expect(unapprovedHost(new Error(PAGE), 'not an address')).toBeUndefined();
  });

  it('ignores the refusals for local hosts, which approving would not fix', () => {
    expect(unapprovedHost(new Error('Addon network host is not allowed'))).toBeUndefined();
    expect(unapprovedHost(new Error('Addon external URL host is not allowed'), 'https://localhost/')).toBeUndefined();
  });

  it('ignores any other error', () => {
    expect(unapprovedHost(new Error('The user declined to open the external URL'))).toBeUndefined();
    expect(unapprovedHost(new Error('Failed to fetch'))).toBeUndefined();
    expect(unapprovedHost(undefined)).toBeUndefined();
    expect(unapprovedHost({ message: NETWORK })).toBeUndefined();
  });
});

describe('unapprovedMessage', () => {
  it('names the host and the way to tick it, for a request', () => {
    expect(formatEnglish(unapprovedMessage(new Error(NETWORK))!)).toBe(
      "Wealthfolio blocked this request because api.enablebanking.com is not approved for this addon. In Wealthfolio's Settings, open Add-ons, choose Enable Banking Connect, then View permissions, tick api.enablebanking.com and try again.",
    );
  });

  it('asks to open the page again, for a page', () => {
    const text = formatEnglish(unapprovedMessage(new Error(PAGE), 'https://enablebanking.com/cp/applications')!);
    expect(text).toContain('enablebanking.com is not approved');
    expect(text).toContain('open the page again');
  });

  it('says tilisy-sandbox is only for a Sandbox application', () => {
    const text = formatEnglish(unapprovedMessage(new Error(PAGE), 'https://tilisy-sandbox.enablebanking.com/ais')!);
    expect(text).toContain('tilisy-sandbox.enablebanking.com');
    expect(text).toContain('only for a Sandbox application');
  });

  it('leaves another error alone', () => {
    expect(unapprovedMessage(new Error('Addon network host is not allowed'))).toBeUndefined();
    expect(unapprovedMessage(new Error('boom'), 'https://enablebanking.com/')).toBeUndefined();
  });
});
