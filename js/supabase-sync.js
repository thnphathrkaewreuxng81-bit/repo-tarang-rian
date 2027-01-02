/**
 * StudyFlow — optional Supabase backup transport.
 *
 * Local IndexedDB remains the source of truth. This module only transfers
 * a complete backup when an authenticated user explicitly requests it.
 * It never clears or replaces local data.
 *
 * The caller must obtain an access token from Supabase Auth and pass it in.
 * Never put a service_role key in this app.
 */

const BACKUP_TABLE = 'user_backups';

function validateConfig({ url, anonKey, accessToken, userId }) {
  if (!url || !anonKey || !accessToken || !userId) {
    throw new Error('ยังตั้งค่าการเชื่อมต่อ Supabase ไม่ครบ');
  }
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') {
    throw new Error('Supabase URL ต้องใช้ HTTPS');
  }
  if (/service_role/i.test(anonKey)) {
    throw new Error('ห้ามใช้ service_role key ในแอป');
  }
  return parsed.origin;
}

function headers(anonKey, accessToken, extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

/**
 * Upload a backup without modifying local IndexedDB.
 * payload should come from db.exportData().
 */
export async function uploadBackup({ url, anonKey, accessToken, userId, payload }) {
  const origin = validateConfig({ url, anonKey, accessToken, userId });
  if (!payload || payload.app !== 'ตารางเรียน') {
    throw new Error('ข้อมูลสำรองไม่ถูกต้อง');
  }

  const response = await fetch(`${origin}/rest/v1/${BACKUP_TABLE}`, {
    method: 'POST',
    headers: headers(anonKey, accessToken, {
      Prefer: 'resolution=merge-duplicates,return=minimal'
    }),
    body: JSON.stringify({
      user_id: userId,
      payload,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`สำรองข้อมูลไป Supabase ไม่สำเร็จ (${response.status}) ${detail}`.trim());
  }
  return { uploaded: true };
}

/**
 * Download a backup for preview/restore. The caller must ask the user
 * before passing the returned payload to db.importData().
 */
export async function downloadBackup({ url, anonKey, accessToken, userId }) {
  const origin = validateConfig({ url, anonKey, accessToken, userId });
  const query = new URLSearchParams({
    select: 'payload,updated_at',
    user_id: `eq.${userId}`,
    limit: '1'
  });

  const response = await fetch(`${origin}/rest/v1/${BACKUP_TABLE}?${query}`, {
    method: 'GET',
    headers: headers(anonKey, accessToken)
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`อ่านข้อมูลสำรองจาก Supabase ไม่สำเร็จ (${response.status}) ${detail}`.trim());
  }

  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const payload = rows[0]?.payload;
  if (!payload || payload.app !== 'ตารางเรียน') {
    throw new Error('ข้อมูลสำรองบน Supabase ไม่ถูกต้องหรือไม่ใช่ของแอปนี้');
  }
  return { payload, updatedAt: rows[0].updated_at || null };
}
