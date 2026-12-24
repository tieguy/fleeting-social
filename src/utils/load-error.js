// Says why a load failed, from what the request threw: masto.js for
// Mastodon, @atproto/api for Bluesky (through the facade in
// ./bluesky/client.js). The result is data; src/components/load-error.jsx
// words it.
//
// Reads the errors by shape and imports nothing, so it runs under vitest's
// node runner and keeps @atproto/api out of the main bundle.

// `code` on the error the Bluesky facade throws when the account has no
// usable session
export const BLUESKY_SESSION_EXPIRED = 'BLUESKY_SESSION_EXPIRED';

// fetch() rejects with a TypeError when the request gets no answer. Each
// engine words it its own way.
const NO_ANSWER =
  /^(failed to fetch|load failed|networkerror when attempting to fetch resource\.?)$/i;

const noAnswer = (error) =>
  error?.name === 'TypeError' && NO_ANSWER.test(error.message || '');

const text = (value) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

// The same status means the same thing on both networks. A Bluesky PDS
// answers an expired access token with 400 ExpiredToken, not 401.
function kindFor(status, xrpcError) {
  if (status === 401 || xrpcError === 'ExpiredToken') return 'credentials';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status === 429) return 'rate-limit';
  if (status >= 500) return 'server';
  return 'unknown';
}

// → { kind, status, detail }: `kind` is one of network, timeout,
// credentials, forbidden, not-found, rate-limit, server, unknown; `status`
// is the HTTP status when one came back; `detail` is the server's own
// message when it sent one.
export function classifyLoadError(error) {
  if (error?.code === BLUESKY_SESSION_EXPIRED) {
    return { kind: 'credentials', status: null, detail: null };
  }

  // masto.js: an HTTP error, with the body's `error` as its message
  if (typeof error?.statusCode === 'number') {
    return {
      kind: kindFor(error.statusCode),
      status: error.statusCode,
      detail: text(error.message),
    };
  }

  // @atproto/api: every failure is an XRPCError. Status 1 means no
  // response came; its cause says whether the network failed
  if (typeof error?.status === 'number' && typeof error.error === 'string') {
    if (error.status === 1) {
      if (noAnswer(error.cause)) {
        return { kind: 'network', status: null, detail: null };
      }
      return { kind: 'unknown', status: null, detail: text(error.message) };
    }
    return {
      kind: kindFor(error.status, error.error),
      status: error.status,
      // Without a message, the code name stands in for one
      detail: error.message === error.error ? null : text(error.message),
    };
  }

  // Any other error that carries an HTTP status, such as the Fleeting
  // service's ServiceError
  if (typeof error?.status === 'number') {
    return {
      kind: kindFor(error.status),
      status: error.status,
      detail: text(error.message),
    };
  }

  if (noAnswer(error)) return { kind: 'network', status: null, detail: null };
  if (error?.name === 'MastoTimeoutError') {
    return { kind: 'timeout', status: null, detail: null };
  }
  return {
    kind: 'unknown',
    status: null,
    detail: typeof error === 'string' ? error : text(error?.message),
  };
}
