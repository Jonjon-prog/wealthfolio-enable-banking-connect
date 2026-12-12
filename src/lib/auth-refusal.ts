import type { Refusal } from './auth-callback';
import { msg, type Message } from './message';

/**
 * What the sign-in area says after a stop: a sentence of ours, and apart from it the text the bank,
 * Enable Banking or the host sent, which is in their language and never inserted into ours.
 */
export interface AuthNote {
  message: Message;
  /** The raw text, as sent: shown apart and logged. */
  detail?: string;
  /** `alert`: the sign-in failed or was refused. `neutral`: the user chose to stop it. */
  tone: 'alert' | 'neutral';
}

/** The refusal as the bank sent it, code first. */
export const refusalDetail = ({ error, description }: Refusal) => (description ? `${error}: ${description}` : error);

/**
 * The bank's refusal, explained by its OAuth code (RFC 6749 §4.1.2.1): where it comes from, and
 * whether to try again now or later. `sandbox`: the saved application is a Sandbox one.
 */
export function bankRefusal(refusal: Refusal, { sandbox }: { sandbox: boolean }): AuthNote {
  return { message: refusalMessage(refusal.error, sandbox), detail: refusalDetail(refusal), tone: 'alert' };
}

function refusalMessage(code: string, sandbox: boolean): Message {
  switch (code) {
    case 'access_denied':
      return msg('auth.refused.accessDenied');
    case 'server_error':
    case 'temporarily_unavailable':
      return msg('auth.refused.unavailable');
    // Mock ASPSP, the Sandbox bank, answers this when no test account was added before authorizing.
    case 'invalid_request':
      return sandbox ? msg('auth.refused.invalidRequestSandbox') : msg('auth.refused.invalidRequest');
    default:
      return msg('auth.refused.other');
  }
}
