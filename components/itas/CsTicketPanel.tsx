'use client';

import Link from 'next/link';
import { fmtDateTime } from '@/components/salesConfirms/format';
import type { CsCompare, CsFieldState, CsHandling, HandlingField, ItasTicketDetail, SheetHandling } from '@/lib/itas/types';
import PhotoStrip from './PhotoStrip';

const FIELD_LABEL: Record<HandlingField, string> = { handler: '처리자', result: '처리여부', handled: '처리내용', start: '시작', end: '종료' };

function cmpBadge(state: CsFieldState | undefined, who: 'CS 앱' | '시트') {
  if (!state) return null;
  const text =
    state === 'same' ? '✓ 같음' : state === 'ours' ? '✎ 아직 안 적음' : state === 'theirs' ? `↔ ${who}에서 바뀜` : '⚠ 둘 다 바뀜';
  return <span className={`itas-cmp is-${state}`}>{text}</span>;
}

function HandlingBox({
  title,
  who,
  rows,
  compare,
  note,
}: {
  title: string;
  who: 'CS 앱' | '시트';
  rows: Array<{ field: HandlingField; value: string }>;
  compare: CsCompare | null;
  note: string;
}) {
  const diff = compare && (compare.state === 'ours' || compare.state === 'theirs' || compare.state === 'both');
  return (
    <div className={`itas-handling${diff ? ' is-diff' : ''}`}>
      <b>{title}</b>
      {rows.map((r) => (
        <div key={r.field}>
          <span style={{ color: 'var(--ink-500)', fontSize: 12, fontWeight: 700 }}>{FIELD_LABEL[r.field]}</span>{' '}
          <span style={{ whiteSpace: 'pre-wrap' }}>{r.value || '(비어 있음)'}</span> {cmpBadge(compare?.fields[r.field], who)}
        </div>
      ))}
      <span className="itas-note">{note}</span>
    </div>
  );
}

function appRows(h: CsHandling): Array<{ field: HandlingField; value: string }> {
  return [
    { field: 'start', value: h.start },
    { field: 'end', value: h.end },
    { field: 'result', value: h.result },
    { field: 'handler', value: h.handler },
    { field: 'handled', value: h.handled },
  ];
}
function sheetRows(h: SheetHandling): Array<{ field: HandlingField; value: string }> {
  return [
    { field: 'result', value: h.result },
    { field: 'handler', value: h.handler },
    { field: 'handled', value: h.handled },
  ];
}

const SRC_LABEL: Record<ItasTicketDetail['sources'], string> = { app: '앱', sheet: '시트', both: '앱+시트' };
const FLAG_NOTE: Record<Exclude<ItasTicketDetail['flag'], ''>, string> = {
  cs_deleted: 'CS 앱에서 지워진 접수예요 — 이미 적은 처리는 그대로 남아 있어요.',
  cs_not_it: 'CS 앱에서 종류가 IT 가 아닌 것으로 바뀌었어요.',
  sheet_gone: '\'IT AS접수\' 시트에서 이 줄이 안 보여요 — 시트에서 지워졌거나 옮겨졌을 수 있어요.',
};

/** 왼쪽 접수(읽기 전용) + "CS 앱에 적힌 처리"·"시트에 적힌 처리" 상자. 연락처·주소는 이 상세 화면에서만 보여요. */
export default function CsTicketPanel({ ticket: t, hasWork }: { ticket: ItasTicketDetail; hasWork: boolean }) {
  const phoneHref = `tel:${t.receiverPhone.replace(/[^0-9+]/g, '')}`;
  const sheetOnly = t.sources === 'sheet';
  return (
    <div className="panel">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <span className={`itas-src is-${t.sources}`}>{SRC_LABEL[t.sources]}</span>
        {t.flag !== '' && <span className="itas-badge is-red">{FLAG_NOTE[t.flag].split(' —')[0]}</span>}
        {t.csDone && <span className="itas-badge is-ok">CS 쪽 끝남</span>}
      </div>
      {t.flag !== '' && <div className="itas-note">{FLAG_NOTE[t.flag]}</div>}
      {t.sources === 'both' && (
        <div className="itas-note">
          앱 접수 + 시트 {t.sheetRowNo ? `${t.sheetRowNo}행` : '한 줄'} — {t.linkRule === 'asset' ? '자산번호' : '접수 시각'}로 이어 한 줄로 합쳤어요.
        </div>
      )}
      {t.maybeSame.length > 0 && (
        <div className="itas-handling is-diff" style={{ marginBottom: 8 }}>
          <span className="itas-maybe">같은 건일 수 있어요</span>
          <span>
            {sheetOnly ? '앱' : '시트'}에 비슷한 접수가 있어요. 같은 건이면 한쪽은 처리여부를 &apos;중복접수&apos;로 저장해 두세요.
          </span>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {t.maybeSame.slice(0, 5).map((id) => (
              <Link key={id} href={`/itas/${id}`} className="btn btn-ghost" prefetch={false}>
                그 접수 보기
              </Link>
            ))}
          </span>
        </div>
      )}

      <dl className="itas-cs">
        <div>
          <dt>업체</dt>
          <dd>
            <b>{t.vendor || '(업체 없음)'}</b>
            {t.leaseNo ? ` · 순번 ${t.leaseNo}` : ''}
          </dd>
        </div>
        <div>
          <dt>접수 시각 · 접수자 · 유입</dt>
          <dd>
            {fmtDateTime(t.receivedAt)} · {t.csAuthor || '-'}
            {t.route ? ` · ${t.route}` : ''}
          </dd>
        </div>
        <div>
          <dt>자산번호 · 시리얼 · 모델</dt>
          <dd>{[t.assetNo, t.serial, t.model].filter(Boolean).join(' · ') || '-'}</dd>
        </div>
        <div>
          <dt>지역 · 등급 · 한조처리{t.paid ? ' · 유무상' : ''}</dt>
          <dd>{[t.region, t.grade, t.hanjo, t.paid].filter(Boolean).join(' · ') || '-'}</dd>
        </div>
        <div>
          <dt>접수자 성함 · 연락처</dt>
          <dd>
            {t.receiverName || '-'}
            {t.receiverPhone ? (
              <>
                {' · '}
                <a href={phoneHref}>{t.receiverPhone}</a>
              </>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>주소</dt>
          <dd>{t.address || '-'}</dd>
        </div>
        {t.title && (
          <div>
            <dt>제목</dt>
            <dd>{t.title}</dd>
          </div>
        )}
        <div>
          <dt>증상</dt>
          <dd style={{ whiteSpace: 'pre-wrap' }}>{t.symptom || '-'}</dd>
        </div>
        {t.notes && (
          <div>
            <dt>참고사항</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{t.notes}</dd>
          </div>
        )}
        <div>
          <dt>CS 상태</dt>
          <dd>{t.csState || '-'}</dd>
        </div>
        {t.photos.length > 0 && (
          <div>
            <dt>사진</dt>
            <dd>
              <PhotoStrip photos={t.photos} />
            </dd>
          </div>
        )}
      </dl>

      {t.csHandling && (
        <HandlingBox
          title="CS 앱에 적힌 처리"
          who="CS 앱"
          rows={appRows(t.csHandling)}
          compare={hasWork ? t.appCompare : null}
          note={hasWork ? '우리 처리와 칸마다 비교해요.' : '처리 줄을 열면 우리 값과 비교해요.'}
        />
      )}
      {t.sheetHandling && (
        <div style={{ marginTop: 8 }}>
          <HandlingBox
            title="시트에 적힌 처리"
            who="시트"
            rows={sheetRows(t.sheetHandling)}
            compare={hasWork ? t.sheetCompare : null}
            note={hasWork ? '시트 값은 사람이 옮겨 적어서 CS 앱보다 늦을 수 있어요.' : '처리 줄을 열면 우리 값과 비교해요.'}
          />
        </div>
      )}
    </div>
  );
}
