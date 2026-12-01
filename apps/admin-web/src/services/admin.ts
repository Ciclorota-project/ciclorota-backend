import type {
  AdminCertificateIssueResponse,
  AdminCertificateRecord,
  AdminCertificatesQuery,
  AdminCheckpoint,
  AdminCheckpointInput,
  AdminCheckpointPatchInput,
  CheckpointImage,
  AdminCheckinsQuery,
  AdminOverviewResponse,
  AdminRecentCheckin,
  AdminSettings,
  AdminSettingsPatchInput,
  AdminUserPatchInput,
  AdminUserRecord,
  AdminUsersQuery
} from '@ciclorota/shared';
import { API_URL } from '../lib/env';
import { requestJson, type ApiResponse } from '../lib/api';
import { compressCheckpointImage } from '../lib/imageCompression';
import { buildCertificatesQueryString, buildCheckinsQueryString, buildUsersQueryString } from '../lib/query';

export function fetchAdminOverview(accessToken: string) {
  return requestJson<AdminOverviewResponse>('/admin/overview', { accessToken });
}

export function fetchAdminSettings(accessToken: string) {
  return requestJson<AdminSettings>('/admin/settings', { accessToken });
}

export function updateAdminSettings(accessToken: string, payload: AdminSettingsPatchInput) {
  return requestJson<AdminSettings>('/admin/settings', {
    method: 'PATCH',
    accessToken,
    body: payload
  });
}

export function fetchAdminUsers(accessToken: string, query: AdminUsersQuery) {
  return requestJson<AdminUserRecord[]>(`/admin/users?${buildUsersQueryString(query)}`, { accessToken });
}

export function fetchAdminUser(accessToken: string, userId: string) {
  return requestJson<AdminUserRecord>(`/admin/users/${userId}`, { accessToken });
}

export function fetchAdminCheckpoints(accessToken: string, options: { page: number; limit: number }) {
  return requestJson<AdminCheckpoint[]>(`/admin/checkpoints?page=${options.page}&limit=${options.limit}`, {
    accessToken
  });
}

export function fetchAdminCheckins(accessToken: string, query: AdminCheckinsQuery) {
  return requestJson<AdminRecentCheckin[]>(`/admin/checkins?${buildCheckinsQueryString(query)}`, {
    accessToken
  });
}

export function fetchAdminCertificates(accessToken: string, query: AdminCertificatesQuery) {
  return requestJson<AdminCertificateRecord[]>(`/admin/certificates?${buildCertificatesQueryString(query)}`, {
    accessToken
  });
}

export function updateAdminUser(accessToken: string, userId: string, payload: AdminUserPatchInput) {
  return requestJson<AdminUserRecord>(`/admin/users/${userId}`, {
    method: 'PATCH',
    accessToken,
    body: payload
  });
}

export function createAdminCheckpoint(accessToken: string, payload: AdminCheckpointInput) {
  return requestJson<AdminCheckpoint>('/admin/checkpoints', {
    method: 'POST',
    accessToken,
    body: payload
  });
}

export function updateAdminCheckpoint(accessToken: string, checkpointId: string, payload: AdminCheckpointPatchInput) {
  return requestJson<AdminCheckpoint>(`/admin/checkpoints/${checkpointId}`, {
    method: 'PATCH',
    accessToken,
    body: payload
  });
}

export function deleteAdminCheckpoint(accessToken: string, checkpointId: string) {
  return requestJson<void>(`/admin/checkpoints/${checkpointId}`, {
    method: 'DELETE',
    accessToken
  });
}

export async function uploadCheckpointImages(
  accessToken: string,
  checkpointId: string,
  files: File[]
): Promise<ApiResponse<CheckpointImage[]>> {
  const uploaded: CheckpointImage[] = [];

  // Comprime no browser e envia 1 arquivo por request para ficar bem abaixo
  // do limite de 4,5 MB por payload de Serverless Function na Vercel.
  for (const file of files) {
    const compressed = await compressCheckpointImage(file);
    const form = new FormData();
    form.append('files', compressed);

    const response = await requestJson<CheckpointImage[]>(`/admin/checkpoints/${checkpointId}/images`, {
      method: 'POST',
      accessToken,
      body: form
    });
    uploaded.push(...response.data);
  }

  return {
    data: uploaded,
    pagination: null
  };
}

/**
 * Baixa o PNG do QR Code do checkpoint via Bearer e devolve uma object URL
 * (use URL.revokeObjectURL no cleanup para liberar memória).
 */
export async function loadCheckpointQrImage(accessToken: string, checkpointId: string): Promise<string> {
  const response = await fetch(`${API_URL}/admin/checkpoints/${checkpointId}/qr.png`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!response.ok) {
    throw new Error(`Não foi possível carregar o QR Code (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export function deleteCheckpointImage(accessToken: string, checkpointId: string, imageId: string) {
  return requestJson<void>(`/admin/checkpoints/${checkpointId}/images/${imageId}`, {
    method: 'DELETE',
    accessToken
  });
}

export function issueAdminCertificate(accessToken: string, userId: string) {
  return requestJson<AdminCertificateIssueResponse>(`/admin/certificates/${userId}/issue`, {
    method: 'POST',
    accessToken
  });
}
