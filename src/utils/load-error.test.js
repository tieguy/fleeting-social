import { XRPCError } from '@atproto/api';
import {
  MastoDeserializeError,
  MastoHttpError,
  MastoTimeoutError,
} from 'masto';
import { describe, expect, it } from 'vitest';

import { createBlueskyClient } from './bluesky/client';
import { ServiceError } from './fleeting-service';
import { classifyLoadError } from './load-error';

// What masto.js throws for an HTTP error whose JSON body is { error }
const mastoHttp = (statusCode, message) =>
  new MastoHttpError({ statusCode, message }, {});

// The values a page's `Promise.allSettled` receives, built with the real
// library classes as the browser showed them (tests/load-error.spec.js
// drives the page's end): masto.js for Mastodon, @atproto/api for Bluesky.
describe('classifyLoadError', () => {
  it.each([
    [
      'Mastodon: the request never got an answer (Safari)',
      new TypeError('Load failed'),
      'network',
      null,
      null,
    ],
    [
      'Mastodon: the request never got an answer (Chrome)',
      new TypeError('Failed to fetch'),
      'network',
      null,
      null,
    ],
    [
      'Mastodon: the request never got an answer (Firefox)',
      new TypeError('NetworkError when attempting to fetch resource.'),
      'network',
      null,
      null,
    ],
    [
      'Mastodon: the server took too long',
      new MastoTimeoutError('Request timed out'),
      'timeout',
      null,
      null,
    ],
    [
      'Mastodon 401',
      mastoHttp(401, 'The access token was revoked'),
      'credentials',
      401,
      'The access token was revoked',
    ],
    [
      'Mastodon 403',
      mastoHttp(403, 'This action is not allowed'),
      'forbidden',
      403,
      'This action is not allowed',
    ],
    [
      'Mastodon 404',
      mastoHttp(404, 'Record not found'),
      'not-found',
      404,
      'Record not found',
    ],
    [
      'Mastodon 429',
      mastoHttp(429, 'Rate limit exceeded'),
      'rate-limit',
      429,
      'Rate limit exceeded',
    ],
    [
      'Mastodon 500',
      mastoHttp(500, "Oops! We're sorry, something went wrong"),
      'server',
      500,
      "Oops! We're sorry, something went wrong",
    ],
    [
      'Mastodon 502 whose body has no message',
      mastoHttp(502, undefined),
      'server',
      502,
      null,
    ],
    [
      'Mastodon: an HTML error page, which masto.js cannot read',
      new TypeError(
        "Cannot destructure property 'error' from null or undefined value",
      ),
      'unknown',
      null,
      "Cannot destructure property 'error' from null or undefined value",
    ],
    [
      'Mastodon: an empty body',
      new MastoDeserializeError('Malformed JSON  returned from the server.'),
      'unknown',
      null,
      'Malformed JSON  returned from the server.',
    ],
    [
      'Bluesky: the request never got an answer (Safari)',
      XRPCError.from(new TypeError('Load failed')),
      'network',
      null,
      null,
    ],
    [
      'Bluesky 401',
      new XRPCError(401, 'AuthenticationRequired', 'Token not valid'),
      'credentials',
      401,
      'Token not valid',
    ],
    [
      'Bluesky 401 whose body has no message',
      new XRPCError(401, undefined, undefined),
      'credentials',
      401,
      null,
    ],
    [
      'Bluesky: an expired token, which the PDS answers with 400',
      new XRPCError(400, 'ExpiredToken', 'Token has expired'),
      'credentials',
      400,
      'Token has expired',
    ],
    [
      'Bluesky 400 for any other reason',
      new XRPCError(400, 'InvalidRequest', 'Bad request'),
      'unknown',
      400,
      'Bad request',
    ],
    [
      'Bluesky 403',
      new XRPCError(403, 'Forbidden', 'No permission'),
      'forbidden',
      403,
      'No permission',
    ],
    [
      'Bluesky 429',
      new XRPCError(429, 'RateLimitExceeded', 'Rate limit exceeded'),
      'rate-limit',
      429,
      'Rate limit exceeded',
    ],
    [
      'Bluesky 500',
      new XRPCError(500, 'InternalServerError', 'oops'),
      'server',
      500,
      'oops',
    ],
    [
      'Bluesky 502: an HTML page, where only the code name comes through',
      new XRPCError(502, 'UpstreamFailure', 'UpstreamFailure'),
      'server',
      502,
      null,
    ],
    [
      'Bluesky: a failure inside the request that is not the network',
      XRPCError.from(new Error('No Bluesky session for this account')),
      'unknown',
      null,
      'No Bluesky session for this account',
    ],
    [
      'the Fleeting service answering 503',
      new ServiceError('server error', 503),
      'server',
      503,
      'server error',
    ],
    [
      'the Fleeting service not answering',
      new ServiceError('The Fleeting service cannot be reached'),
      'unknown',
      null,
      'The Fleeting service cannot be reached',
    ],
  ])('%s', (_, error, kind, status, detail) => {
    expect(classifyLoadError(error)).toEqual({ kind, status, detail });
  });

  it('names the error the Bluesky facade throws without a session', async () => {
    const client = createBlueskyClient({
      instance: 'bsky.social',
      did: 'did:plc:alice',
      getSession: () => null,
      requestAccess: async () => null,
    });
    const reason = await client.masto.v1.notifications
      .list()
      .values()
      .next()
      .catch((e) => e);
    expect(reason).toBeInstanceOf(Error);
    expect(classifyLoadError(reason)).toEqual({
      kind: 'credentials',
      status: null,
      detail: null,
    });
  });

  it.each([
    ['null', null, null],
    ['undefined', undefined, null],
    ['a string', 'boom', 'boom'],
    ['an Error', new Error('boom'), 'boom'],
  ])('an unrecognized value (%s) keeps its message', (_, error, detail) => {
    expect(classifyLoadError(error)).toEqual({
      kind: 'unknown',
      status: null,
      detail,
    });
  });
});
