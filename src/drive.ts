// Google Drive에서 PDF를 이름으로 찾아 이 브라우저에 내려받습니다. 파일은 사용자의 구글 계정 권한으로만 읽습니다.
import {localPut} from './storage';

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
export const driveEnabled = !!clientId;
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TOKEN_KEY = 'gdrive-token';
type Saved = {token: string; exp: number};

let gisPromise: Promise<void> | undefined;
export function loadGoogle() {
  if (!driveEnabled) return Promise.resolve();
  return gisPromise ??= new Promise<void>((resolve, reject) => {
    if ((window as any).google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = undefined; reject(new Error('구글 로그인 도구를 불러오지 못했어요.')); };
    document.head.appendChild(s);
  });
}

export function savedToken(): string | null {
  try {
    const s: Saved = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    return s && s.exp > Date.now() + 60_000 ? s.token : null;
  } catch { return null; }
}
export function forgetToken() { localStorage.removeItem(TOKEN_KEY); }

/** 버튼 클릭 안에서 호출해야 팝업이 열립니다. */
export function signIn(): Promise<string> {
  const cached = savedToken();
  if (cached) return Promise.resolve(cached);
  const oauth = (window as any).google?.accounts?.oauth2;
  if (!oauth) return Promise.reject(new Error('구글 로그인 준비 중이에요. 잠시 후 다시 눌러주세요.'));
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r: any) => {
        if (r.error || !r.access_token) return reject(new Error('구글 드라이브 연결이 취소되었어요.'));
        localStorage.setItem(TOKEN_KEY, JSON.stringify({token: r.access_token, exp: Date.now() + Number(r.expires_in || 3600) * 1000}));
        resolve(r.access_token);
      },
      error_callback: () => reject(new Error('구글 드라이브 연결 창이 닫혔어요.')),
    });
    client.requestAccessToken({prompt: ''});
  });
}

async function api(url: string, token: string) {
  const res = await fetch(url, {headers: {Authorization: 'Bearer ' + token}});
  if (res.status === 401) { forgetToken(); throw new Error('구글 연결이 만료되었어요. 다시 연결해 주세요.'); }
  if (!res.ok) throw new Error('구글 드라이브 응답 오류 (' + res.status + ')');
  return res;
}

async function findFile(name: string, token: string) {
  const q = `name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and mimeType = 'application/pdf' and trashed = false`;
  const url = 'https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({
    q, fields: 'files(id,name,size,ownedByMe)', pageSize: '10',
    supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
  });
  const {files} = await (await api(url, token)).json();
  const list = (files || []) as {id: string; size?: string; ownedByMe?: boolean}[];
  return list.find(f => f.ownedByMe) || list[0];
}

/** 드라이브에서 name 파일을 찾아 fileKey로 이 기기에 보관합니다. */
export async function openFromDrive(name: string, fileKey: string, token: string, onProgress?: (pct: number) => void) {
  const f = await findFile(name, token);
  if (!f) throw new Error(`구글 드라이브에서 '${name}' 파일을 찾지 못했어요. 업로드한 파일 이름이 같은지 확인해 주세요.`);
  const res = await api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`, token);
  const total = Number(f.size) || Number(res.headers.get('content-length')) || 0;
  const reader = res.body?.getReader();
  let blob: Blob;
  if (reader) {
    const parts: BlobPart[] = []; let got = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (total) onProgress?.(Math.round(got / total * 100));
    }
    blob = new Blob(parts, {type: 'application/pdf'});
  } else blob = await res.blob();
  const file = new File([blob], name, {type: 'application/pdf'});
  await localPut('files', fileKey, file);
  return file;
}
