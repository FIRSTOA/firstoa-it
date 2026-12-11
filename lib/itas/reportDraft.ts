import 'server-only';

/**
 * ITAS 처리 보고 글 만들기 — **읽기만**(접수·처리 줄·앨범·사진 폴더 → 글). 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N26·N27 · §5-3.
 * 미리 보기(previewItasReport)·보내기(sendItasReport)가 이 함수 하나로 같은 글을 만듦(화면 값 안 씀 — K5).
 * - 접수에서 읽는 칸: 글용 vendor·receipt_date·item·model·summary·title, 조건용 merged_into·has_work,
 *   **가리기 목록용** receiver_name·receiver_phone·address·asset_no·serial(K17 — 이 다섯은 서버 밖으로 안 나가고 글에 (가림)으로만 작용).
 * - 처리 줄: handler·result·handled·updated_at(저장된 값 — 폼에 저장 안 한 변경은 안 들어감).
 * - 사진: 앨범 폴더를 다시 읽음(종류마다 앞 15장 — DB 검사 0~15).
 * 로그엔 code 만.
 */
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { isItasMissingTableError, listItasPhotos, readItasAlbumId } from './photoStore';
import { ITAS_PHOTO_MAX_PER_KIND } from './reportConfig';
import { buildItasReportMessage, reportRedactList, type ItasPhoto } from './reportMessage';

export type ItasReportDraft =
  | { ok: true; message: string; photoPaths: string[]; before: number; after: number; workUpdatedAt: string }
  | { ok: false; code: 'not_found' | 'merged' | 'no_work' | 'empty' | 'no_table' | 'db_error'; redirectTo?: string };

type TicketRow = {
  id: string;
  merged_into: string | null;
  has_work: boolean;
  vendor: string | null;
  receipt_date: string | null;
  item: string | null;
  model: string | null;
  summary: string | null;
  title: string | null;
  receiver_name: string | null;
  receiver_phone: string | null;
  address: string | null;
  asset_no: string | null;
  serial: string | null;
};
const TICKET_COLS = 'id,merged_into,has_work,vendor,receipt_date,item,model,summary,title,receiver_name,receiver_phone,address,asset_no,serial';

type WorkRow = { handler: string | null; result: string | null; handled: string | null; updated_at: string };

const isMissing = (code: unknown) => code === '42P01' || code === 'PGRST205';
const s = (v: string | null | undefined) => v ?? '';

/**
 * 접수 하나의 보고 글. seq = 부르는 쪽이 nextItasReportSeq 로 정한 번째(미리 보기·보내기가 같은 규칙 — K12).
 * origin = 앨범 링크 앞부분(https://<우리 주소> — 비면 '/album?id=…' 상대 주소).
 * 처리여부·처리내용·사진이 다 없으면 empty(N27).
 */
export async function buildItasReportDraft(ticketId: string, origin: string, seq: number): Promise<ItasReportDraft> {
  const tid = parseUuid(ticketId);
  if (!tid) return { ok: false, code: 'not_found' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error' };
  const sb = createAdminClient();

  const { data: tData, error: tErr } = await sb.from(ITAS_TICKETS_TABLE).select(TICKET_COLS).eq('id', tid).maybeSingle();
  if (tErr) {
    console.warn('[itas-report] 글 — 접수 읽기 실패', String(tErr.code ?? 'unknown').slice(0, 12));
    return { ok: false, code: isMissing(tErr.code) ? 'no_table' : 'db_error' };
  }
  const t = tData as unknown as TicketRow | null;
  if (!t) return { ok: false, code: 'not_found' };
  if (t.merged_into) return { ok: false, code: 'merged', redirectTo: `/itas/${t.merged_into}` };
  if (t.has_work !== true) return { ok: false, code: 'no_work' };

  const { data: wData, error: wErr } = await sb.from(ITAS_WORK_TABLE).select('handler,result,handled,updated_at').eq('ticket_id', tid).maybeSingle();
  if (wErr) {
    console.warn('[itas-report] 글 — 처리 줄 읽기 실패', String(wErr.code ?? 'unknown').slice(0, 12));
    return { ok: false, code: isMissing(wErr.code) ? 'no_table' : 'db_error' };
  }
  const w = wData as WorkRow | null;
  if (!w) return { ok: false, code: 'no_work' };

  let albumId: string | null;
  let photos: ItasPhoto[] = [];
  try {
    albumId = await readItasAlbumId(tid);
    if (albumId) photos = await listItasPhotos(albumId);
  } catch (err) {
    if (isItasMissingTableError(err)) return { ok: false, code: 'no_table' };
    console.warn('[itas-report] 글 — 사진 읽기 실패', String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12));
    return { ok: false, code: 'db_error' };
  }

  const before = photos.filter((p) => p.kind === 'before').slice(0, ITAS_PHOTO_MAX_PER_KIND);
  const after = photos.filter((p) => p.kind === 'after').slice(0, ITAS_PHOTO_MAX_PER_KIND);
  const result = s(w.result).trim();
  const handled = s(w.handled).trim();
  if (!result && !handled && before.length + after.length === 0) return { ok: false, code: 'empty' };

  const albumUrl = albumId && before.length + after.length > 0 ? `${origin.replace(/\/+$/, '')}/album?id=${albumId}` : '';
  const message = buildItasReportMessage({
    seq,
    vendor: s(t.vendor),
    receiptDate: s(t.receipt_date),
    item: s(t.item),
    model: s(t.model),
    summary: s(t.summary).trim() || s(t.title),
    result,
    handler: s(w.handler),
    handled,
    before: before.length,
    after: after.length,
    albumUrl,
    redact: reportRedactList({
      receiverName: s(t.receiver_name),
      receiverPhone: s(t.receiver_phone),
      address: s(t.address),
      assetNo: s(t.asset_no),
      serial: s(t.serial),
    }),
  });
  return {
    ok: true,
    message,
    photoPaths: [...before, ...after].map((p) => p.path),
    before: before.length,
    after: after.length,
    workUpdatedAt: w.updated_at ?? '',
  };
}
