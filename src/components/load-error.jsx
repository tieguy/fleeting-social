import { Trans } from '@lingui/react/macro';

import { classifyLoadError } from '../utils/load-error';

// Words why a load failed. `error` is what the request threw, as
// classifyLoadError reads it. Lowercase, to follow the thing that failed:
// "bsky.social — login refused, the session has expired or was revoked".
export default function LoadError({ error }) {
  const { kind, status, detail } = classifyLoadError(error);
  const withStatus = (node) =>
    status ? (
      <>
        {node} <Trans>(HTTP {status})</Trans>
      </>
    ) : (
      node
    );
  return (
    <>
      {kind === 'network' && (
        <Trans>can’t reach the server, a network problem</Trans>
      )}
      {kind === 'timeout' && <Trans>the server took too long to answer</Trans>}
      {kind === 'credentials' && (
        <Trans>login refused, the session has expired or was revoked</Trans>
      )}
      {kind === 'forbidden' &&
        withStatus(<Trans>the server refused the request</Trans>)}
      {kind === 'not-found' &&
        withStatus(<Trans>not found on the server</Trans>)}
      {kind === 'rate-limit' && (
        <Trans>rate limited, try again in a little while</Trans>
      )}
      {kind === 'server' && withStatus(<Trans>the server has a problem</Trans>)}
      {kind === 'unknown' && withStatus(<Trans>unexpected error</Trans>)}
      {detail && `: ${detail}`}
    </>
  );
}
