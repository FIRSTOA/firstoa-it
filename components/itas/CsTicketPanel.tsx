'use client';

import Link from 'next/link';
import { agoText, fmtDateTime } from '@/components/salesConfirms/format';
import type { ItasTicketDetailFull } from '@/lib/itas/pushPlan';
import type { CsCompare, CsFieldState, CsHandling, HandlingField, ItasTicketDetail, SheetHandling } from '@/lib/itas/types';
import PhotoStrip from './PhotoStrip';

const FIELD_LABEL: Record<HandlingField, string> = { handler: '처리자', result: '처리여부', handled: '처리내용', start: '시작', end: '종료' };

/** 칸 비교 표시. CS 쪽(창구)은 M33 말("CS 에 안 보냄"), 누적 시트는 참고용(숫자에 안 셈 — Q4) */
function cmpBadge(state: CsFieldState | undefined, who: 'CS' | '누적 시트') {
  if (!state) return null;
  const text =
    state === 'same'
      ? '✓ 같음'
      : state === 'ours'
        ? who === 'CS'
          ? '✎ CS 에 안 보냄'
          : '✎ 시트엔 안 적혀 있어요'
        : state === 'theirs'
          ? `↔ ${who === 'CS' ? 'CS 에서' : '시트에서'} 바뀜`
          : '⚠ 둘 다 바뀜';
  return <span className={`itas-cmp is-${state}`}>{text}</span>;
}

function HandlingBox({
  title,
  who,
  rows,
  compare,
  unknown,
  note,
  lines,
}: {
  title: string;
  who: 'CS' | '누적 시트';
  rows: Array<{ field: HandlingField; value: string }>;
  compare: CsCompare | null;
  /** CS 가 값을 모르는 칸(null) — 비어 있음이 아니라 "모름"으로 */
  unknown?: HandlingField[];
  note: string;
  /** 상자 안 안내 줄들(오래된 값·원격 시트 처리여부 등) */
  lines?: string[];
}) {
  const diff = compare && (compare.state === 'ours' || compare.state === 'theirs' || compare.state === 'both');
  return (
    <div className={`itas-handling${diff ? ' is-diff' : ''}`}>
      <b>{title}</b>
      {rows.map((r) => {
        const unk = unknown?.includes(r.field) === true;
        return (
          <div key={r.field}>
            <span style={{ color: 'var(--ink-500)', fontSize: 12, fontWeight: 700 }}>{FIELD_LABEL[r.field]}</span>{' '}
            {unk ? (
              <span className="itas-note">(모름 — 잠시 뒤 채워져요)</span>
            ) : (
              <>
                <span style={{ whiteSpace: 'pre-wrap' }}>{r.value || '(비어 있음)'}</span> {cmpBadge(compare?.fields[r.field], who)}
              </>
            )}
          </div>
        );
      })}
      {lines?.map((l) => (
        <span key={l} className="itas-note" suppressHydrationWarning>
          {l}
        </span>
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

/** 처리여부 글 비교용(공백·'/' 무시) */
function resultKeyOf(s: string): string {
  return s.replace(/[\s/]+/g, '').toLowerCase();
}

/** 출처 배지 — 앱 / 원격 시트 / 누적 시트 / 묶음(둘 이상) */
function srcOf(t: ItasTicketDetailFull): { label: string; cls: string } {
  const app = t.sources !== 'sheet';
  const remote = !!t.csSheetKey;
  const ledger = t.sheetHandling !== null || (!app && !remote);
  const n = [app, remote, ledger].filter(Boolean).length;
  if (n > 1) return { label: '묶음', cls: 'is-both' };
  if (app) return { label: '앱', cls: 'is-app' };
  if (remote) return { label: '원격 시트', cls: 'is-sheet' };
  return { label: '누적 시트', cls: 'is-sheet' };
}
const FLAG_NOTE: Record<Exclude<ItasTicketDetail['flag'], ''>, string> = {
  cs_deleted: 'CS 앱에서 지워진 접수예요 — 이미 적은 처리는 그대로 남아 있어요.',
  cs_not_it: 'CS 앱에서 종류가 IT 가 아닌 것으로 바뀌었어요.',
  sheet_gone: '\'IT AS접수\' 시트에서 이 줄이 안 보여요 — 시트에서 지워졌거나 옮겨졌을 수 있어요.',
};

/** 왼쪽 접수(읽기 전용) + "CS 앱에 적힌 처리"·"시트에 적힌 처리" 상자. 연락처·주소는 이 상세 화면에서만 보여요. */
export default function CsTicketPanel({ ticket: t, hasWork }: { ticket: ItasTicketDetailFull; hasWork: boolean }) {
  const phoneHref = `tel:${t.receiverPhone.replace(/[^0-9+]/g, '')}`;
  const sheetOnly = t.sources === 'sheet';
  const src = srcOf(t);
  // CS 쪽 처리 상자 안내 줄(M13·M14·M15) — 값은 창구가 준 것
  const csLines: string[] = [];
  if (t.csHandling) {
    const ago = agoText(t.csFreshAt, Date.now());
    if (t.csStale) csLines.push('원격 시트를 바로 못 읽어서 1시간 안쪽 옛 값일 수 있어요.');
    else if (ago) csLines.push(`CS 에서 ${ago} 확인한 값이에요.`);
    const sheetResult = (t.sheetState ?? '').trim();
    if (sheetResult && resultKeyOf(sheetResult) !== resultKeyOf(t.csHandling.result)) csLines.push(`원격 시트 처리여부: ${sheetResult}`);
  }
  return (
    <div className="panel">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <span className={`itas-src ${src.cls}`}>{src.label}</span>
        {t.flag !== '' && <span className="itas-badge is-red">{FLAG_NOTE[t.flag].split(' —')[0]}</span>}
        {t.csDone && <span className="itas-badge is-ok">CS 쪽 끝남</span>}
      </div>
      {t.flag !== '' && <div className="itas-note">{FLAG_NOTE[t.flag]}</div>}
      {t.sources === 'both' && (
        <div className="itas-note">
          앱 접수 + 시트 {t.sheetRowNo ? `${t.sheetRowNo}행` : '한 줄'} —{' '}
          {t.linkRule === 'cs' ? 'CS 가 이어 둔 원격 시트 줄과' : `${t.linkRule === 'asset' ? '자산번호' : '접수 시각'}로 이어`} 한 줄로 합쳤어요.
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
          {/* CS 가 준 종류 글자 그대로(다듬지 않음) — 원격 ↔ IT 를 가르는 근거라 빈 값이면 '-' 로 보여 줌 */}
          <dt>접수 종류</dt>
          <dd>{t.csType || '-'}</dd>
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
          title="CS 에 적힌 처리"
          who="CS"
          rows={appRows(t.csHandling)}
          compare={hasWork ? t.appCompare : null}
          unknown={t.csUnknown}
          lines={csLines}
          note={hasWork ? '우리 처리와 칸마다 비교해요.' : '처리 줄을 열면 우리 값과 비교해요.'}
        />
      )}
      {t.sheetHandling && (
        <div style={{ marginTop: 8 }}>
          <HandlingBox
            title="IT AS접수 시트(누적)에 적힌 처리"
            who="누적 시트"
            rows={sheetRows(t.sheetHandling)}
            compare={hasWork ? t.sheetCompare : null}
            note={hasWork ? '누적 시트는 원격팀이 며칠 뒤 옮겨 적는 값이라 CS 보다 늦을 수 있어요. 목록 숫자에는 안 세요(참고만).' : '처리 줄을 열면 우리 값과 비교해요.'}
          />
        </div>
      )}
    </div>
  );
}
