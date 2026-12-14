import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const projectRef = 'sqifhribgsqfaxgtobsa';
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const pageSize = 100;

const expectedInventory = {
  portfolio: { objectCount: 11, totalBytes: 20773708 },
  'swayphics-budget-receipts': { objectCount: 0, totalBytes: 0 },
  'swayphics-client-files': { objectCount: 2, totalBytes: 7874066 },
  'swayphics-email-attachments': { objectCount: 4, totalBytes: 4618613 },
  'swayphics-payment-proofs': { objectCount: 1, totalBytes: 749671 },
  'swayphics-payment-receipts': { objectCount: 2, totalBytes: 3955 },
};

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in this PowerShell session.');
}

const parsedUrl = new URL(supabaseUrl);
if (parsedUrl.hostname.toLowerCase() !== `${projectRef}.supabase.co`) {
  throw new Error(`SUPABASE_URL does not match the expected project ref ${projectRef}.`);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const localRoot = process.env.LOCALAPPDATA || os.homedir();
const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
const backupDir = path.join(localRoot, 'Swayphics', 'Backups', `storage-${stamp}`);
const manifestPath = path.join(backupDir, 'manifest.json');
const manifest = {
  formatVersion: 1,
  projectRef,
  createdAt: new Date().toISOString(),
  status: 'in_progress',
  bucketDefinitions: [],
  bucketTotals: {},
  objects: [],
  inventoryMatchesPreflight: null,
};

async function saveManifest() {
  const tempPath = `${manifestPath}.tmp`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), 'utf8');
  await rename(tempPath, manifestPath);
}

async function walkBucket(bucketName, prefix = '') {
  let offset = 0;

  for (;;) {
    const { data, error } = await supabase.storage.from(bucketName).list(prefix, {
      limit: pageSize,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });

    if (error) {
      throw new Error(`List failed for ${bucketName}/${prefix}: ${error.message}`);
    }

    const entries = Array.isArray(data) ? data : [];

    for (const item of entries) {
      if (!item || typeof item.name !== 'string' || item.name.length === 0) continue;
      const objectPath = prefix ? `${prefix}/${item.name}` : item.name;

      // Supabase represents folders with a null id; files have an object id.
      if (item.id == null) {
        await walkBucket(bucketName, objectPath);
        continue;
      }

      const { data: blob, error: downloadError } = await supabase.storage
        .from(bucketName)
        .download(objectPath);

      if (downloadError || !blob) {
        throw new Error(`Download failed for ${bucketName}/${objectPath}: ${downloadError?.message ?? 'No file returned'}`);
      }

      const bytes = Buffer.from(await blob.arrayBuffer());
      const remoteSize = Number(item.metadata?.size);
      if (Number.isFinite(remoteSize) && remoteSize >= 0 && remoteSize !== bytes.byteLength) {
        throw new Error(`Size mismatch for ${bucketName}/${objectPath}: listed ${remoteSize}, downloaded ${bytes.byteLength}`);
      }

      const keyHash = createHash('sha256').update(`${bucketName}\\0${objectPath}`).digest('hex');
      const contentHash = createHash('sha256').update(bytes).digest('hex');
      const relativePath = path.posix.join('objects', bucketName, `${keyHash}.blob`);
      const outputPath = path.join(backupDir, ...relativePath.split('/'));

      await mkdir(path.dirname(outputPath), { recursive: true });
      await writeFile(outputPath, bytes, { flag: 'wx' });
      const savedBytes = await readFile(outputPath);
      const savedHash = createHash('sha256').update(savedBytes).digest('hex');
      if (savedHash !== contentHash) {
        throw new Error(`Local checksum mismatch after writing ${bucketName}/${objectPath}`);
      }

      manifest.objects.push({
        bucket: bucketName,
        objectPath,
        localPath: relativePath,
        sizeBytes: bytes.byteLength,
        sha256: contentHash,
        contentType: item.metadata?.mimetype ?? null,
        cacheControl: item.metadata?.cacheControl ?? null,
        createdAt: item.created_at ?? null,
        updatedAt: item.updated_at ?? null,
      });
      manifest.bucketTotals[bucketName].objectCount += 1;
      manifest.bucketTotals[bucketName].totalBytes += bytes.byteLength;

      if (manifest.objects.length % 10 === 0) await saveManifest();
    }

    if (entries.length < pageSize) break;
    offset += entries.length;
  }
}

try {
  await mkdir(backupDir, { recursive: true });
  const { data: buckets, error: bucketError } = await supabase.storage.listBuckets();
  if (bucketError || !buckets) {
    throw new Error(`Could not list Storage buckets: ${bucketError?.message ?? 'No data returned'}`);
  }

  const expectedNames = Object.keys(expectedInventory).sort();
  const actualNames = buckets.map((bucket) => bucket.name).sort();
  if (JSON.stringify(expectedNames) !== JSON.stringify(actualNames)) {
    throw new Error(`Bucket inventory changed. Expected ${expectedNames.join(', ')}; found ${actualNames.join(', ')}. Re-run the inventory query and review before continuing.`);
  }

  manifest.bucketDefinitions = buckets.map((bucket) => ({
    id: bucket.id,
    name: bucket.name,
    public: bucket.public,
    fileSizeLimit: bucket.file_size_limit ?? null,
    allowedMimeTypes: bucket.allowed_mime_types ?? null,
    createdAt: bucket.created_at ?? null,
    updatedAt: bucket.updated_at ?? null,
  }));

  for (const bucketName of expectedNames) {
    manifest.bucketTotals[bucketName] = { objectCount: 0, totalBytes: 0 };
    await walkBucket(bucketName);
  }

  const mismatches = [];
  for (const [bucketName, expected] of Object.entries(expectedInventory)) {
    const actual = manifest.bucketTotals[bucketName];
    if (actual.objectCount !== expected.objectCount || actual.totalBytes !== expected.totalBytes) {
      mismatches.push({ bucketName, expected, actual });
    }
  }

  manifest.inventoryMatchesPreflight = mismatches.length === 0;
  manifest.status = manifest.inventoryMatchesPreflight ? 'complete' : 'complete_inventory_mismatch';
  manifest.completedAt = new Date().toISOString();
  if (mismatches.length) manifest.inventoryMismatches = mismatches;
  await saveManifest();

  console.log(JSON.stringify({
    status: manifest.status,
    backupDir,
    manifestPath,
    objectCount: manifest.objects.length,
    totalBytes: Object.values(manifest.bucketTotals).reduce((sum, item) => sum + item.totalBytes, 0),
    inventoryMatchesPreflight: manifest.inventoryMatchesPreflight,
  }, null, 2));

  if (mismatches.length) process.exitCode = 2;
} catch (error) {
  manifest.status = 'incomplete';
  manifest.failedAt = new Date().toISOString();
  manifest.error = error instanceof Error ? error.message : String(error);
  await mkdir(backupDir, { recursive: true });
  await saveManifest();
  console.error(`STORAGE BACKUP INCOMPLETE: ${manifest.error}`);
  console.error(`Partial manifest: ${manifestPath}`);
  process.exitCode = 1;
}
