import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '../config/supabase.js';
import { PROFILE_AVATARS_BUCKET } from '../config/upload.js';

interface ProfileUpdateData {
  full_name?: string | null;
  avatar_url?: string | null;
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

export class ProfileService {
  async getUserProfile(userId: string) {
    const [profileResult, checkinsResult, certificateResult] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('id, full_name, avatar_url')
        .eq('id', userId)
        .single(),
      supabaseAdmin
        .from('checkins')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId),
      supabaseAdmin
        .from('certificates')
        .select('issued_at')
        .eq('user_id', userId)
        .maybeSingle()
    ]);

    if (profileResult.error) {
      throw new Error('Perfil não encontrado no sistema.');
    }

    return {
      ...profileResult.data,
      estatisticas: {
        total_pontos_visitados: checkinsResult.count || 0,
        possui_certificado: !!certificateResult.data,
        data_certificado: certificateResult.data?.issued_at || null
      }
    };
  }

  async updateProfile(userId: string, data: ProfileUpdateData) {
    const payload = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined)
    ) as ProfileUpdateData;

    if (Object.keys(payload).length === 0) {
      throw new Error('Nenhum campo válido foi enviado para atualização.');
    }

    const { data: updatedData, error } = await supabaseAdmin
      .from('profiles')
      .update(payload)
      .eq('id', userId)
      .select('id, full_name, avatar_url')
      .single();

    if (error) {
      throw new Error('Erro ao atualizar perfil: ' + error.message);
    }

    return updatedData;
  }

  async upsertProfile(userId: string, data: ProfileUpdateData) {
    const payload = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined)
    ) as ProfileUpdateData;

    if (Object.keys(payload).length === 0) {
      throw new Error('Nenhum campo válido foi enviado para atualização.');
    }

    const { data: updatedData, error } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: userId,
          ...payload
        },
        {
          onConflict: 'id'
        }
      )
      .select('id, full_name, avatar_url')
      .single();

    if (error) {
      throw new Error('Erro ao fazer upsert do perfil: ' + error.message);
    }

    return updatedData;
  }

  /** Remove do Storage todos os arquivos de avatar já enviados pelo usuário. */
  private async removeAllAvatarFiles(userId: string): Promise<void> {
    const { data: existing, error: listError } = await supabaseAdmin.storage
      .from(PROFILE_AVATARS_BUCKET)
      .list(userId, { limit: 100 });

    if (listError) {
      throw new Error(`Erro ao listar avatares anteriores: ${listError.message}`);
    }

    if (existing && existing.length > 0) {
      const paths = existing.map((file) => `${userId}/${file.name}`);
      const { error: removeError } = await supabaseAdmin.storage
        .from(PROFILE_AVATARS_BUCKET)
        .remove(paths);

      if (removeError) {
        throw new Error(`Erro ao remover avatares antigos: ${removeError.message}`);
      }
    }
  }

  async replaceAvatar(userId: string, file: { buffer: Buffer; mimetype: string }) {
    // Limpa avatares antigos do usuário (qualquer extensão), depois faz upload
    // novo com um nome único para evitar cache stale do CDN.
    await this.removeAllAvatarFiles(userId);

    const extension = MIME_EXTENSIONS[file.mimetype] ?? 'jpg';
    const storagePath = `${userId}/${randomUUID()}.${extension}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(PROFILE_AVATARS_BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        cacheControl: '31536000',
        upsert: false
      });

    if (uploadError) {
      throw new Error(`Erro ao enviar a foto de perfil: ${uploadError.message}`);
    }

    const {
      data: { publicUrl }
    } = supabaseAdmin.storage.from(PROFILE_AVATARS_BUCKET).getPublicUrl(storagePath);

    // Upsert para suportar o caso de conta nova sem linha em profiles ainda.
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .upsert({ id: userId, avatar_url: publicUrl }, { onConflict: 'id' })
      .select('id, full_name, avatar_url')
      .single();

    if (error) {
      throw new Error(`Erro ao atualizar perfil com novo avatar: ${error.message}`);
    }

    return data;
  }

  /**
   * Exclui a conta por completo: some com os arquivos de avatar no Storage
   * (não cobertos por FK) e remove o usuário do Supabase Auth. As tabelas
   * profiles/checkins/certificates referenciam auth.users com
   * `on delete cascade`, então a remoção do usuário já apaga essas linhas.
   */
  async deleteAccount(userId: string): Promise<void> {
    await this.removeAllAvatarFiles(userId);

    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);

    if (deleteError) {
      throw new Error(`Erro ao excluir a conta: ${deleteError.message}`);
    }
  }

  /** Remove a foto de perfil atual (Storage + campo avatar_url), sem enviar uma nova. */
  async removeAvatar(userId: string) {
    await this.removeAllAvatarFiles(userId);

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .upsert({ id: userId, avatar_url: null }, { onConflict: 'id' })
      .select('id, full_name, avatar_url')
      .single();

    if (error) {
      throw new Error(`Erro ao remover a foto de perfil: ${error.message}`);
    }

    return data;
  }

  async getProfilesByIds(userIds: string[]) {
    if (userIds.length === 0) {
      return [];
    }

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, avatar_url, updated_at')
      .in('id', userIds);

    if (error) {
      throw new Error('Erro ao buscar perfis por lista de IDs.');
    }

    return data ?? [];
  }
}
