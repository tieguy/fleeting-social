import { useLingui } from '@lingui/react/macro';

import { classifyLoadError } from '../utils/load-error';

// "Couldn’t load <subject> — <why>", the one sentence every failed load
// shows. A hook, because the words come from lingui's `t`; a toast calls
// the function it returns.
export function useLoadErrorText() {
  const { t } = useLingui();

  // Why one load failed, to follow what failed: "login refused, the session
  // has expired or was revoked: The access token was revoked". After the
  // colon is the server's own message, when it sent one.
  const causeText = (error) => {
    const { kind, status, detail } = classifyLoadError(error);
    let cause;
    switch (kind) {
      case 'network':
        cause = t`can’t reach the server, a network problem`;
        break;
      case 'timeout':
        cause = t`the server took too long to answer`;
        break;
      case 'credentials':
        cause = t`login refused, the session has expired or was revoked`;
        break;
      case 'forbidden':
        cause = t`the server refused the request (HTTP ${status})`;
        break;
      case 'not-found':
        cause = t`not found on the server (HTTP ${status})`;
        break;
      case 'rate-limit':
        cause = t`rate limited, try again in a little while`;
        break;
      case 'server':
        cause = t`the server has a problem (HTTP ${status})`;
        break;
      default:
        cause = status
          ? t`unexpected error (HTTP ${status})`
          : t`unexpected error`;
    }
    return detail ? t`${cause}: ${detail}` : cause;
  };

  return (subject, error) =>
    t`Couldn’t load ${subject || t`this page`} — ${causeText(error)}`;
}

// Text, for a page to put where it showed a fixed "Unable to load …". The
// page keeps its own container and its own "Try again" button.
export default function LoadError({ subject, error }) {
  return useLoadErrorText()(subject, error);
}
