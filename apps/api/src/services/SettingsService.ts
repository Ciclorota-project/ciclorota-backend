import { supabaseAdmin } from '../config/supabase.js';

export interface AppSettings {
  geofence_disabled: boolean;
}

const SETTINGS_CACHE_TTL_MS = 60_000;

let cachedSettings: { value: AppSettings; expiresAt: number } | null = null;

export function clearSettingsCache(): void {
  cachedSettings = null;
}

export class SettingsService {
  async getSettings(): Promise<AppSettings> {
    const now = Date.now();
    if (cachedSettings && cachedSettings.expiresAt > now) {
      return cachedSettings.value;
    }

    const { data, error } = await supabaseAdmin
      .from('app_settings')
      .select('geofence_disabled')
      .eq('id', true)
      .maybeSingle();

    if (error) {
      throw new Error(`Erro ao buscar configurações do app: ${error.message}`);
    }

    // A migração já popula a linha singleton; se por algum motivo faltar,
    // assume o padrão seguro (geofence ligado) em vez de quebrar a request.
    const settings: AppSettings = { geofence_disabled: data?.geofence_disabled ?? false };
    cachedSettings = {
      value: settings,
      expiresAt: now + SETTINGS_CACHE_TTL_MS
    };
    return settings;
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    if (patch.geofence_disabled === undefined) {
      return this.getSettings();
    }

    const { data, error } = await supabaseAdmin
      .from('app_settings')
      .update({ geofence_disabled: patch.geofence_disabled })
      .eq('id', true)
      .select('geofence_disabled')
      .single();

    if (error) {
      throw new Error(`Erro ao atualizar configurações do app: ${error.message}`);
    }

    const settings: AppSettings = { geofence_disabled: data.geofence_disabled };
    cachedSettings = {
      value: settings,
      expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS
    };
    return settings;
  }
}
