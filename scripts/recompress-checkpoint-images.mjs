import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../.env') });

const BUCKET = 'checkpoint-images';
const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 80;

const applyChanges = process.argv.includes('--apply');

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Erro: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env antes de rodar este script.');
  process.exit(1);
}

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error(
    'Dependência "sharp" não encontrada. Execute com:\n' +
    '  npm exec --package=sharp -- node scripts/recompress-checkpoint-images.mjs --dry-run'
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false
  }
});

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  console.log(
    applyChanges
      ? 'Modo --apply: baixando, comprimindo em WebP, substituindo no Storage e atualizando o banco.'
      : 'Modo --dry-run (nenhuma alteração será gravada; passe --apply para aplicar).'
  );

  const { data: rows, error } = await supabase
    .from('checkpoint_images')
    .select('id, checkpoint_id, url, storage_path, width, height')
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Erro ao listar checkpoint_images: ${error.message}`);
  }

  if (!rows || rows.length === 0) {
    console.log('Nenhuma imagem encontrada em checkpoint_images.');
    return;
  }

  let totalBeforeBytes = 0;
  let totalAfterBytes = 0;
  let processed = 0;

  for (const row of rows) {
    const { data: blob, error: downloadError } = await supabase.storage
      .from(BUCKET)
      .download(row.storage_path);

    if (downloadError || !blob) {
      console.warn(`[SKIP] ${row.id} (${row.storage_path}): falha no download (${downloadError?.message ?? 'vazio'})`);
      continue;
    }

    const originalBuffer = Buffer.from(await blob.arrayBuffer());
    const { data: webpBuffer, info } = await sharp(originalBuffer)
      .rotate()
      .resize({
        width: MAX_DIMENSION,
        height: MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });

    totalBeforeBytes += originalBuffer.length;
    totalAfterBytes += webpBuffer.length;
    processed += 1;

    const savingsPct = originalBuffer.length > 0
      ? (((originalBuffer.length - webpBuffer.length) / originalBuffer.length) * 100).toFixed(1)
      : '0.0';

    console.log(
      `[${processed}/${rows.length}] ${row.storage_path}: ` +
      `${formatKb(originalBuffer.length)} -> ${formatKb(webpBuffer.length)} ` +
      `(${info.width}x${info.height}, economia ${savingsPct}%)`
    );

    if (!applyChanges) {
      continue;
    }

    const newStoragePath = `${row.checkpoint_id}/${randomUUID()}.webp`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(newStoragePath, webpBuffer, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false
      });

    if (uploadError) {
      console.error(`[ERRO] ${row.id}: falha ao enviar ${newStoragePath}: ${uploadError.message}`);
      continue;
    }

    const {
      data: { publicUrl }
    } = supabase.storage.from(BUCKET).getPublicUrl(newStoragePath);

    const { error: updateError } = await supabase
      .from('checkpoint_images')
      .update({
        url: publicUrl,
        storage_path: newStoragePath,
        width: info.width,
        height: info.height
      })
      .eq('id', row.id);

    if (updateError) {
      console.error(`[ERRO] ${row.id}: falha ao atualizar banco: ${updateError.message}`);
      await supabase.storage.from(BUCKET).remove([newStoragePath]);
      continue;
    }

    if (row.storage_path && row.storage_path !== newStoragePath) {
      const { error: removeError } = await supabase.storage
        .from(BUCKET)
        .remove([row.storage_path]);
      if (removeError) {
        console.warn(`[AVISO] ${row.id}: novo arquivo salvo, mas falhou ao remover antigo (${row.storage_path}): ${removeError.message}`);
      }
    }
  }

  const savedBytes = Math.max(0, totalBeforeBytes - totalAfterBytes);
  console.log('\n===== Resumo =====');
  console.log(`Imagens processadas: ${processed}/${rows.length}`);
  console.log(`Antes:  ${formatMb(totalBeforeBytes)}`);
  console.log(`Depois: ${formatMb(totalAfterBytes)}`);
  console.log(`Economia total: ${formatMb(savedBytes)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
