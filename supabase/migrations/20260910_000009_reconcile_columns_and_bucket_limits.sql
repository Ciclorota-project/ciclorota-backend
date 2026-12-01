-- Reconcilia colunas usadas pela API que estavam ausentes nas migrations
-- e aplica limites de tamanho e MIME types diretamente nos buckets do Storage.

alter table public.checkins
  add column if not exists latitude_scanned double precision null,
  add column if not exists longitude_scanned double precision null,
  add column if not exists distance_meters double precision null;

alter table public.checkpoints
  add column if not exists info text null;

update storage.buckets
set
  file_size_limit = 4194304, -- 4 MB (abaixo do teto de 4.5 MB da Vercel)
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'checkpoint-images';

update storage.buckets
set
  file_size_limit = 1048576, -- 1 MB
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'profile-avatars';
