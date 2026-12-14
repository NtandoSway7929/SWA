#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');

const apiUrl = process.env.API_URL || process.env.SUPABASE_URL;
const anonKey = process.env.ANON_KEY || process.env.SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

for (const [name, value] of [
  ['API_URL', apiUrl],
  ['ANON_KEY', anonKey],
  ['SERVICE_ROLE_KEY', serviceRoleKey],
]) {
  if (!value) throw new Error(`Missing local Supabase environment value: ${name}`);
}

const baseUrl = new URL(apiUrl);
if (!['127.0.0.1', 'localhost'].includes(baseUrl.hostname)) {
  throw new Error(`Refusing to run Storage HTTP tests against non-local host: ${baseUrl.hostname}`);
}

const runId = `ci-${process.pid}-${Date.now()}`;
const publicPath = `access-control-tests/${runId}-public.txt`;
const privatePath = `access-control-tests/${runId}-private.pdf`;
const privatePdf = Buffer.from('%PDF-1.7\n% Swayphics disposable Storage access-control test\n');
const publicBody = Buffer.from('Swayphics disposable public portfolio object.\n');

function objectUrl(bucket, objectPath, mode = 'private') {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const suffix = mode === 'public' ? `/object/public/${bucket}/${encoded}` : `/object/${bucket}/${encoded}`;
  return new URL(`/storage/v1${suffix}`, baseUrl);
}

async function request(url, options = {}, key = anonKey) {
  return fetch(url, {
    ...options,
    headers: {
      apikey: key,
      ...(options.headers || {}),
    },
  });
}

async function upload(bucket, objectPath, bytes, contentType) {
  const response = await request(
    objectUrl(bucket, objectPath),
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': contentType,
        'x-upsert': 'false',
      },
      body: bytes,
    },
    serviceRoleKey,
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Local Storage upload failed for ${bucket}: HTTP ${response.status} ${detail.slice(0, 300)}`);
  }
}

async function remove(bucket, objectPath) {
  const url = new URL(`/storage/v1/object/${bucket}`, baseUrl);
  const response = await request(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: [objectPath] }),
  }, serviceRoleKey);

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Local Storage cleanup failed for ${bucket}: HTTP ${response.status} ${detail.slice(0, 300)}`);
  }
}

async function run() {
  await upload('portfolio', publicPath, publicBody, 'text/plain');
  await upload('swayphics-payment-proofs', privatePath, privatePdf, 'application/pdf');

  const publicResponse = await request(objectUrl('portfolio', publicPath, 'public'));
  assert.equal(publicResponse.status, 200, 'public portfolio object must be retrievable without a user session');
  assert.deepEqual(Buffer.from(await publicResponse.arrayBuffer()), publicBody,
    'public object response must contain the original uploaded bytes');
  process.stdout.write('PASS: unauthenticated public portfolio download.\n');

  const privateResponse = await request(objectUrl('swayphics-payment-proofs', privatePath));
  assert.equal(privateResponse.ok, false,
    'private payment proof must not be retrievable with only the publishable/anon key');
  process.stdout.write(`PASS: unauthenticated private payment-proof download denied (HTTP ${privateResponse.status}).\n`);

  const signUrl = new URL(
    `/storage/v1/object/sign/swayphics-payment-proofs/${privatePath.split('/').map(encodeURIComponent).join('/')}`,
    baseUrl,
  );
  const signResponse = await request(signUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: 300 }),
  }, serviceRoleKey);

  assert.equal(signResponse.ok, true, `trusted server role should be able to create a time-limited signed URL (HTTP ${signResponse.status})`);
  const signedData = await signResponse.json();
  const signedPath = signedData.signedURL || signedData.signedUrl;
  assert.equal(typeof signedPath, 'string', 'Storage should return a signed URL');
  assert.match(signedPath, /token=/i, 'signed URL must contain a token');

  // The Storage REST API returns a relative path without /storage/v1 in some
  // SDK/API versions. Normalize both forms to the local Storage API endpoint.
  const isAbsoluteSignedUrl = signedPath.startsWith('http://') ||
    signedPath.startsWith('https://');
  const signedUrl = isAbsoluteSignedUrl
    ? new URL(signedPath)
    : new URL(
      signedPath.startsWith('/storage/v1/')
        ? signedPath
        : `/storage/v1${signedPath.startsWith('/') ? signedPath : `/${signedPath}`}`,
      baseUrl,
    );
  const signedResponse = await fetch(signedUrl);
  assert.equal(signedResponse.status, 200, 'valid signed URL must retrieve the private test object');
  assert.deepEqual(Buffer.from(await signedResponse.arrayBuffer()), privatePdf,
    'signed URL response must contain the original private object bytes');
  process.stdout.write('PASS: trusted server-side signed URL retrieves a private proof.\n');
}

run()
  .finally(async () => {
    // The stack is disposable, but remove test objects explicitly as a second safeguard.
    const cleanup = await Promise.allSettled([
      remove('portfolio', publicPath),
      remove('swayphics-payment-proofs', privatePath),
    ]);
    const failed = cleanup.filter((item) => item.status === 'rejected');
    if (failed.length) {
      throw new Error(`Could not clean up ${failed.length} disposable Storage test objects: ${failed.map((item) => item.reason?.message || 'unknown error').join('; ')}`);
    }
  })
  .then(() => {
    process.stdout.write('PASS: Storage HTTP access-control integration checks completed on loopback only.\\n');
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
