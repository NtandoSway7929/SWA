import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const sourceProjectRef = 'sqifhribgsqfaxgtobsa';
const backupDir = process.env.STORAGE_BACKUP_DIR;
const supabaseUrl = process.env.RESTORE_SUPABASE_URL;
const serviceRoleKey = process.env.RESTORE_SUPABASE_SERVICE_ROLE_KEY;
const targetProjectRef = process.env.RESTORE_TARGET_PROJECT_REF;
const confirmed = process.env.CONFIRM_ISOLATED_RESTORE === 'YES';

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function requireValue(value, name) {
  if (!value) throw new Error(`Set ${name} in this PowerShell session.`);
  return value;
}

const resolvedBackupDir = path.resolve(requireValue(backupDir, 'STORAGE_BACKUP_DIR'));
const parsedUrl = new URL(requireValue(supabaseUrl, 'RESTORE_SUPABASE_URL'));
requireValue(serviceRoleKey, 'RESTORE_SUPABASE_SERVICE_ROLE_KEY');
requireValue(targetProjectRef, 'RESTORE_TARGET_PROJECT_REF');

if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname.toLowerCase() !== `${targetProjectRef}.supabase.co`) {
  throw new Error('RESTORE_SUPABASE_URL must be the HTTPS project URL matching RESTORE_TARGET_PROJECT_REF.');
}

if (targetProjectRef === sourceProjectRef) {
  throw new Error('Refusing to run: the restore target is the live Swayphics Web source project.');
}

if (!confirmed) {
  throw new Error('No writes were made. Set CONFIRM_ISOLATED_RESTORE=YES only after verifying this is a disposable, isolated restore project.');
}

const manifestPath = path.join(resolvedBackupDir, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

if (manifest.formatVersion !== 1 ||
    manifest.projectRef !== sourceProjectRef ||
    manifest.status !== 'complete' ||
    manifest.inventoryMatchesPreflight !== true) {
  throw new Error('Manifest is not a complete, verified backup from the expected source project.');
}

if (!Array.isArray(manifest.bucketDefinitions) ||
    !Array.isArray(manifest.objects) ||
    manifest.objects.length === 0) {
  throw new Error('Manifest is missing its bucket definitions or object inventory.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

function compareStringArrays(left, right) {
  const a = [...(left ?? [])].sort();
  const b = [...(right ?? [])].sort();
  return JSON.stringify(a) === JSON.stringify(b);
}

async function listAllObjects(bucketName, prefix = '') {
  let offset = 0;
  const files = [];

  for (;;) {
    const { data, error } = await supabase.storage.from(bucketName).list(prefix, {
      limit: 100,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });

    if (error) {
      throw new Error(`Could not list target bucket ${bucketName}/${prefix}: ${error.message}`);
    }

    const entries = Array.isArray(data) ? data : [];
    for (const item of entries) {
      if (!item || typeof item.name !== 'string' || item.name.length === 0) continue;
      const objectPath = prefix ? `${prefix}/${item.name}` : item.name;

      if (item.id == null) {
        files.push(...await listAllObjects(bucketName, objectPath));
      } else {
        files.push(objectPath);
      }
    }

    if (entries.length < 100) break;
    offset += entries.length;
  }

  return files;
}

function resolveLocalObject(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 ||
      path.posix.isAbsolute(localPath) ||
      localPath.split('/').some((part) => part === '..' || part === '')) {
    throw new Error(`Unsafe local object path in manifest: ${String(localPath)}`);
  }

  const fullPath = path.resolve(resolvedBackupDir, ...localPath.split('/'));
  const relative = path.relative(resolvedBackupDir, fullPath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Local object path escapes backup directory: ${localPath}`);
  }
  return fullPath;
}

const expectedBuckets = new Map(manifest.bucketDefinitions.map((bucket) => [bucket.name, bucket]));
if (expectedBuckets.size !== manifest.bucketDefinitions.length) {
  throw new Error('Manifest has duplicate bucket definitions.');
}

const expectedObjectKeys = new Set();
const preparedObjects = [];
const expectedTotals = new Map();

for (const bucket of manifest.bucketDefinitions) {
  expectedTotals.set(bucket.name, { objectCount: 0, totalBytes: 0 });
}

for (const item of manifest.objects) {
  if (!expectedBuckets.has(item.bucket)) {
    throw new Error(`Manifest object references an unknown bucket: ${item.bucket}`);
  }
  if (typeof item.objectPath !== 'string' ||
      item.objectPath.length === 0 ||
      item.objectPath.startsWith('/') ||
      item.objectPath.split('/').some((part) => part === '.' || part === '..' || part.length === 0)) {
    throw new Error(`Unsafe original Storage path in manifest: ${String(item.objectPath)}`);
  }

  const objectKey = `${item.bucket}\\0${item.objectPath}`;
  if (expectedObjectKeys.has(objectKey)) {
    throw new Error(`Duplicate object in manifest: ${item.bucket}/${item.objectPath}`);
  }
  expectedObjectKeys.add(objectKey);

  const bytes = await readFile(resolveLocalObject(item.localPath));
  if (bytes.byteLength !== item.sizeBytes || sha256(bytes) !== item.sha256) {
    throw new Error(`Local backup object failed size or SHA-256 validation: ${item.bucket}/${item.objectPath}`);
  }

  preparedObjects.push({ ...item, bytes });
  const totals = expectedTotals.get(item.bucket);
  totals.objectCount += 1;
  totals.totalBytes += bytes.byteLength;
}

for (const bucket of manifest.bucketDefinitions) {
  const actual = expectedTotals.get(bucket.name);
  const recorded = manifest.bucketTotals?.[bucket.name];
  if (!recorded || actual.objectCount !== recorded.objectCount || actual.totalBytes !== recorded.totalBytes) {
    throw new Error(`Manifest bucket totals do not reconcile for ${bucket.name}.`);
  }
}

for (const bucketName of Object.keys(manifest.bucketTotals ?? {})) {
  if (!expectedBuckets.has(bucketName)) {
    throw new Error(`Manifest contains totals for an unknown bucket: ${bucketName}`);
  }
}

const { data: targetBuckets, error: listBucketsError } = await supabase.storage.listBuckets();
if (listBucketsError || !targetBuckets) {
  throw new Error(`Could not inspect target buckets: ${listBucketsError?.message ?? 'No bucket data'}`);
}

const targetBucketMap = new Map(targetBuckets.map((bucket) => [bucket.name, bucket]));
for (const sourceBucket of manifest.bucketDefinitions) {
  const targetBucket = targetBucketMap.get(sourceBucket.name);
  if (!targetBucket) {
    throw new Error(`Target database is missing bucket metadata for ${sourceBucket.name}. Restore the database archive first; this script will not create or alter bucket definitions.`);
  }

  if (targetBucket.public !== sourceBucket.public ||
      (targetBucket.file_size_limit ?? null) !== (sourceBucket.fileSizeLimit ?? null) ||
      !compareStringArrays(targetBucket.allowed_mime_types, sourceBucket.allowedMimeTypes)) {
    throw new Error(`Bucket settings differ for ${sourceBucket.name}. Reconcile the restored database and bucket configuration before writing objects.`);
  }
}

// The database restore should have restored the Storage object metadata rows.
// Compare paths before any uploads so this script cannot silently merge into a
// target that contains unrelated objects.
const targetObjectKeys = new Set();
for (const bucket of manifest.bucketDefinitions) {
  const paths = await listAllObjects(bucket.name);
  for (const objectPath of paths) targetObjectKeys.add(`${bucket.name}\\0${objectPath}`);
}

const missingMetadata = [...expectedObjectKeys].filter((key) => !targetObjectKeys.has(key));
const extraMetadata = [...targetObjectKeys].filter((key) => !expectedObjectKeys.has(key));
if (missingMetadata.length || extraMetadata.length) {
  throw new Error(
    `Target Storage metadata does not exactly match the backup manifest. Missing paths: ${missingMetadata.length}; unexpected paths: ${extraMetadata.length}. No uploads were attempted.`
  );
}

const results = [];
for (const item of preparedObjects) {
  const { error: uploadError } = await supabase.storage
    .from(item.bucket)
    .upload(item.objectPath, item.bytes, {
      upsert: true,
      contentType: item.contentType ?? 'application/octet-stream',
      ...(item.cacheControl ? { cacheControl: item.cacheControl } : {}),
    });

  if (uploadError) {
    throw new Error(`Upload failed for ${item.bucket}/${item.objectPath}: ${uploadError.message}`);
  }

  const { data: restoredBlob, error: downloadError } = await supabase.storage
    .from(item.bucket)
    .download(item.objectPath);

  if (downloadError || !restoredBlob) {
    throw new Error(`Post-upload download failed for ${item.bucket}/${item.objectPath}: ${downloadError?.message ?? 'No file returned'}`);
  }

  const restoredBytes = Buffer.from(await restoredBlob.arrayBuffer());
  const restoredHash = sha256(restoredBytes);
  if (restoredBytes.byteLength !== item.sizeBytes || restoredHash !== item.sha256) {
    throw new Error(`Restored object failed size or SHA-256 validation: ${item.bucket}/${item.objectPath}`);
  }

  results.push({
    bucket: item.bucket,
    objectPath: item.objectPath,
    sizeBytes: item.sizeBytes,
    sha256: restoredHash,
    verified: true,
  });
}

const finalCounts = new Map();
for (const bucket of manifest.bucketDefinitions) {
  const paths = await listAllObjects(bucket.name);
  finalCounts.set(bucket.name, paths.length);
  const expected = expectedTotals.get(bucket.name);
  if (paths.length !== expected.objectCount) {
    throw new Error(`Final object count mismatch for ${bucket.name}: expected ${expected.objectCount}, found ${paths.length}`);
  }
}

console.log(JSON.stringify({
  status: 'restore_objects_verified',
  sourceProjectRef,
  targetProjectRef,
  verifiedObjects: results.length,
  verifiedBytes: results.reduce((sum, item) => sum + item.sizeBytes, 0),
  bucketObjectCounts: Object.fromEntries(finalCounts),
  allObjectChecksumsMatched: results.every((item) => item.verified),
}, null, 2));
