// Google Drive's hidden app folder (appDataFolder): only ListSmith can see these files, and they
// count toward your own Drive storage. Files are gzipped JSON.
import { expireGoogleToken, googleToken } from './google';
import { sleep } from './queue';

export type DriveFile = { id: string; name: string; modifiedTime: string; size?: string };
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

export async function gzip(obj: unknown): Promise<Blob> {
  const stream = new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}
export async function gunzip(buf: ArrayBuffer): Promise<any> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

/** fetch with your Drive token, retrying when Drive is busy. */
async function call(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await googleToken()}` } });
    if (res.status === 401 && attempt === 0) { expireGoogleToken(); continue; }
    const busy = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit|userRateLimit/i.test(await res.clone().text()));
    if (busy && attempt < 5) { await sleep(1000 * 2 ** attempt + Math.random() * 500); continue; }
    if (!res.ok && res.status !== 404) throw new Error(`Google Drive ${res.status}: ${(await res.text()).slice(0, 160)}`);
    return res;
  }
}

export async function listFiles(): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page = '';
  do {
    const p = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '1000', fields: 'nextPageToken,files(id,name,modifiedTime,size)' });
    if (page) p.set('pageToken', page);
    const j = await (await call(`${API}?${p}`)).json();
    out.push(...(j.files ?? []));
    page = j.nextPageToken ?? '';
  } while (page);
  return out;
}

export async function readFile(id: string): Promise<any | null> {
  const res = await call(`${API}/${id}?alt=media`);
  if (res.status === 404) return null;
  return gunzip(await res.arrayBuffer());
}

/** Creates the file, or replaces its contents when id is given. */
export async function writeFile(name: string, data: unknown, id?: string): Promise<DriveFile> {
  const body = await gzip(data);
  const fields = 'fields=id,name,modifiedTime';
  if (id) {
    const res = await call(`${UPLOAD}/${id}?uploadType=media&${fields}`, { method: 'PATCH', headers: { 'Content-Type': 'application/gzip' }, body });
    if (res.status !== 404) return res.json();
  }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name, parents: ['appDataFolder'] })], { type: 'application/json' }));
  form.append('file', body);
  return (await call(`${UPLOAD}?uploadType=multipart&${fields}`, { method: 'POST', body: form })).json();
}

export async function deleteFile(id: string) { await call(`${API}/${id}`, { method: 'DELETE' }); }
