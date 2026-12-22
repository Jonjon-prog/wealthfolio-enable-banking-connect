import { describe, expect, it } from 'vitest';
import type { CheckedApplication } from './credentials';
import { formatEnglish } from './message';
import { addressCorrectable, checkedNote, credentialsState, refusedNote, returnAddressState } from './settings-page';

const WEB = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
const RELAY = 'https://example.com/wf-callback';
const DESKTOP = 'wealthfolio://addon/enable-banking-connect/callback';
const APPLICATION: CheckedApplication = {
  kid: 'app',
  name: 'My app',
  environment: 'PRODUCTION',
  active: true,
  redirectUrls: [RELAY],
  checkedOn: '2026-12-14',
  checkedAt: Date.UTC(2026, 11, 14, 2, 10),
};

describe('credentialsState', () => {
  it('says nothing until the credentials are read', () => {
    expect(credentialsState({ configured: undefined, application: undefined })).toBe('loading');
  });

  it('tells credentials that could not be read, until they are', () => {
    expect(credentialsState({ configured: undefined, credentialsUnread: true, application: undefined })).toBe('unread');
    expect(credentialsState({ configured: true, credentialsUnread: true, application: undefined })).toBe('unchecked');
  });

  it('tells credentials never saved, or saved and never checked', () => {
    expect(credentialsState({ configured: false, application: undefined, refusedAt: 5 })).toBe('empty');
    expect(credentialsState({ configured: true, application: undefined })).toBe('unchecked');
  });

  it('tells a refusal before anything the last accepted check said', () => {
    const inactive = { ...APPLICATION, active: false };
    expect(credentialsState({ configured: true, application: undefined, refusedAt: 5 })).toBe('refused');
    expect(credentialsState({ configured: true, application: inactive, refusedAt: 5 })).toBe('refused');
    expect(credentialsState({ configured: true, application: inactive })).toBe('inactive');
    expect(credentialsState({ configured: true, application: APPLICATION })).toBe('ok');
  });
});

describe('returnAddressState', () => {
  const state = (more: Partial<Parameters<typeof returnAddressState>[0]>) =>
    returnAddressState({
      redirectUrl: RELAY,
      hostRedirectUri: DESKTOP,
      credentials: 'ok',
      application: APPLICATION,
      ...more,
    });

  it('tells the web from an app and from a host that does not say', () => {
    expect(state({ hostRedirectUri: WEB }).variant).toBe('web');
    expect(state({ hostRedirectUri: 'http://localhost:8088/addon-callback/x' }).variant).toBe('web');
    expect(state({}).variant).toBe('relay');
    expect(state({ hostRedirectUri: undefined }).variant).toBe('unknown');
  });

  it("tells whether the saved address is the web host's own", () => {
    expect(state({ hostRedirectUri: WEB, redirectUrl: WEB }).saved).toBe('host');
    expect(state({ hostRedirectUri: WEB, redirectUrl: `${WEB}/` }).saved).toBe('other');
    expect(state({ hostRedirectUri: WEB, redirectUrl: '' }).saved).toBe('none');
    expect(state({}).saved).toBe('other');
  });

  it('tells whether the saved address was declared at the last check', () => {
    expect(state({}).declared).toBe('declared');
    expect(state({ redirectUrl: `${RELAY}/` }).declared).toBe('missing');
    expect(state({ credentials: 'inactive' }).declared).toBe('declared');
  });

  it('says nothing of an address that is not saved, not checked, or whose credentials are refused', () => {
    expect(state({ redirectUrl: '' }).declared).toBe('notSaved');
    expect(state({ credentials: 'unchecked', application: undefined }).declared).toBe('unchecked');
    expect(state({ credentials: 'empty', application: undefined }).declared).toBe('unchecked');
    expect(state({ credentials: 'refused' }).declared).toBe('refused');
  });
});

describe('addressCorrectable', () => {
  const HTTP = 'http://localhost:8088/addon-callback/enable-banking-connect';

  it('leaves out only the address Wealthfolio gives, unless it has no https', () => {
    expect(addressCorrectable(WEB, WEB)).toBe(false);
    expect(addressCorrectable(HTTP, HTTP)).toBe(true);
    expect(addressCorrectable(RELAY, WEB)).toBe(true);
    expect(addressCorrectable(RELAY, DESKTOP)).toBe(true);
    expect(addressCorrectable(RELAY, undefined)).toBe(true);
  });
});

describe('the date of a check', () => {
  it('has its time, or its day alone when an older version saved it', () => {
    expect(formatEnglish(checkedNote(APPLICATION))).toBe('Checked with Enable Banking on 2026-12-14 at 02:10');
    const { checkedAt: _, ...older } = APPLICATION;
    expect(formatEnglish(checkedNote(older))).toBe('Checked with Enable Banking on 2026-12-14');
  });

  it('has its time when it was refused', () => {
    expect(formatEnglish(refusedNote(APPLICATION.checkedAt!))).toBe('Refused by Enable Banking on 2026-12-14 at 02:10');
  });
});
