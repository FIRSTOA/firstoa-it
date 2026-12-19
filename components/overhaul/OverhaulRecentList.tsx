'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  OverhaulAbsenceCode,
  OverhaulOverrideCode,
  OverhaulRecordView,
  OverhaulSearchDiffView,
  OverhaulSearchResult,
  OverhaulSeenValues,
  OverhaulVoidInput,
  OverhaulWorkTimeInput,
} from '@/lib/overhaulSpec/types';
import { OVERHAUL_FIELD_MAX } from '@/lib/overhaulSpec/config';
import { cleanOverhaulQuery, OVERHAUL_SEARCH_MAX, OVERHAUL_SEARCH_MIN } from '@/lib/overhaulSpec/search';
import { parseWorkTime, workTimeText } from '@/lib/overhaulSpec/workTime';
import { getOverhaulPartsAction } from '@/app/overhaul/actions';
import OverhaulConfirmDialog from './OverhaulConfirmDialog';
import { OhBadge, WorkTimeField } from './OverhaulRowsTable';
import { shortDate, type BoardView, type Tone } from './ohTypes';
import './overhaulParts.css';
import './overhaulDiff.css';

/** 📋 사양 표에 읽어 온 부품 칸(화면 전용 — 원문 없음) */
type PartsRow = { os: string; cpu: string; board: string; memory: string; gpu: string; ssd: string; hdd: string; power: string; case_name: string; serial_raw: string; mac_address: string };
type PartKey = 'os' | 'cpu' | 'board' | 'memory' | 'gpu' | 'ssd' | 'hdd' | 'power' | 'case_name';
/** 칸 → 사양 6조각 이름(spec_unknown 에 들어 있으면 "빈 칸"이 아니라 "못 읽음") */
const UNKNOWN_SLOT: Partial<Record<PartKey, string>> = { cpu: 'CPU', memory: 'RAM', ssd: 'SSD', hdd: 'HDD', gpu: '그래픽' };
const PART_COLS: { key: PartKey; label: string; m: string; w: number }[] = [
  { key: 'os', label: 'OS', m: 'full', w: 120 },
  { key: 'cpu', label: 'CPU', m: 'sub', w: 220 },
  { key: 'board', label: '메인보드', m: 'full', w: 170 },
  { key: 'memory', label: '메모리', m: 'inline', w: 170 },
  { key: 'gpu', label: '그래픽', m: 'inline', w: 160 },
  { key: 'ssd', label: 'SSD', m: 'inline', w: 170 },
  { key: 'hdd', label: 'HDD', m: 'inline', w: 130 },
  { key: 'power', label: '파워', m: 'hide', w: 110 },
  { key: 'case_name', label: '케이스', m: 'hide', w: 120 },
];

/** 📋 사양 표 — 예전 오버홀사양 시트처럼 칸별(원문·시트 거울 칸 없음). 읽기만. */
function PartsTable({ rows, parts }: { rows: OverhaulRecordView[]; parts: Record<string, PartsRow> }) {
  return (
    <div className="sc-scroll oh-parts-scroll">
      <table className="m-cards oh-table oh-parts-table">
        <colgroup>
          <col style={{ width: 70 }} />
          <col style={{ width: 120 }} />
          <col style={{ width: 90 }} />
          {PART_COLS.map((c) => (
            <col key={c.key} style={{ width: c.w }} />
          ))}
          <col style={{ width: 80 }} />
          <col style={{ width: 200 }} />
          <col style={{ width: 130 }} />
          <col style={{ width: 150 }} />
        </colgroup>
        <thead>
          <tr>
            <th data-m="badge" data-label="날짜">날짜</th>
            <th data-m="title">자산번호</th>
            <th data-m="inline" data-label="구분">구분</th>
            {PART_COLS.map((c) => (
              <th key={c.key} data-m={c.m} data-label={c.label}>{c.label}</th>
            ))}
            <th data-m="inline" data-label="작업자">작업자</th>
            <th data-m="full" data-label="사양">사양</th>
            <th data-m="sub" data-label="시리얼">시리얼</th>
            <th data-m="hide" data-label="MAC">MAC</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const foreign = r.owner === 'foreign';
            const p = parts[r.id];
            const loading = <span className="oh-dim">…</span>;
            const cell = (k: PartKey) => {
              if (!p) return loading;
              if (p[k]) return p[k];
              const slot = UNKNOWN_SLOT[k];
              return slot && r.specUnknown.includes(slot) ? <span className="oh-dim" title="원문에서 못 읽었어요">?</span> : '';
            };
            return (
              <tr key={r.id} className="oh-row">
                <td>{r.overhaulDate ? shortDate(r.overhaulDate) : ''}</td>
                <td>
                  <b>{foreign ? `🏢 ${r.vendorName ?? ''}${r.assetId ? ` · ${r.assetId}` : ''}` : r.assetId}</b>
                </td>
                <td>{r.gubun}</td>
                {PART_COLS.map((c) => (
                  <td key={c.key} className="oh-parts-cell">{cell(c.key)}</td>
                ))}
                <td>{r.worker}</td>
                <td className="oh-spec">{r.specLabel}</td>
                <td className="oh-parts-cell">{p ? p.serial_raw : loading}</td>
                <td className="oh-parts-cell">{p ? p.mac_address || r.macAddress : loading}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const MIRROR_BADGE: Partial<Record<OverhaulRecordView['mirrorState'], { text: string; tone: Tone }>> = {
  done: { text: '시트 적음', tone: 'good' },
  pending: { text: '시트 못 적음', tone: 'warn' },
  writing: { text: '시트 쓰는 중', tone: 'warn' },
  conflict: { text: '시트 칸 다름', tone: 'bad' },
  error: { text: '시트 못 적음', tone: 'bad' },
};
const RETRY_STATES = new Set(['pending', 'writing', 'conflict', 'error']);
const VOID_REASONS = ['잘못 붙여 넣음', '자산번호 잘못', '중복', '시험'];
/** 글자를 멈춘 뒤 이만큼 있다가 한 번만 찾음(확인서 find 와 같은 0.45초) */
const FIND_DELAY_MS = 450;

function summaryOf(r: OverhaulRecordView): string {
  const spec = r.specLabel || (r.specUnknown.length ? `사양 미정(${r.specUnknown.join('·')} ?)` : '사양 없음');
  return [r.category, r.gubun, spec].filter(Boolean).join(' · ');
}

type WorkTimeRes = { ok: true; minutes: number | null; updatedAt: string } | { ok: false; error: string; conflict?: boolean; noColumn?: boolean };

/**
 * ★ 되돌리기 한 줄(설계 2026-12-19 W-B) — **false 로 바꾸면 `왜 다른지 보기` 단추가 사라집니다**(액션·서버 길은 남아도 아무도 안 부름).
 * 찾은 줄에서 바로 고치는 길을 급히 닫아야 할 때 이 줄만 고치면 예전 화면 그대로가 됩니다.
 */
const SEARCH_FIX_ENABLED = true;

/** [왜 다른지 보기] 결과(위 OverhaulPage 가 서버 액션을 감싸 넘김) */
export type RecentDiffResult =
  | { ok: true; row: OverhaulSearchDiffView; absent: { code: OverhaulAbsenceCode; text: string } }
  | { ok: false; error: string };

/** 확인 창에서 켠 것으로 IT재고에 쓰기 — **한 대씩**(D11). 위치(J)는 어느 길로도 안 씀 */
export type RecentWriteInput = {
  recordId: string;
  assetId: string;
  /** IT재고 사양(B)을 바꿀 것인가(넣을 값이 지금 값과 다를 때만 true) */
  spec: boolean;
  fixSerial: boolean;
  overrides: OverhaulOverrideCode[];
  seen: OverhaulSeenValues;
};

/** 줄 아래 한 줄(결과·왜 목록에 없나) */
type RowNote = { tone: 'muted' | 'good' | 'warn' | 'bad'; text: string; fixAssetId?: string };

/**
 * 최근 기록(60일·100건) + 🔎 기록 찾기(전 기간) — 접힌 목록. 날짜·자산번호·요약·작업자·⏱ 소요시간 + [취소](이유·이름 필수, 진짜 삭제 없음) + 거울 못 적은 것 🔁.
 * 원문은 응답에 없음. 취소·🔁 뒤에는 위(OverhaulPage)가 판을 다시 읽음(onChanged).
 * 소요시간 적기·고치기는 판을 다시 읽지 않고(시트·IT재고 읽기 아낌) 이 목록에만 새 값·updated_at 을 덮어 둠 — 판을 다시 읽으면 비움.
 *
 * 찾기(2026-12-17): 자산번호·업체명(남의 기기)·시리얼로 **전 기간**. 글자를 **멈춘 뒤 0.45초에 한 번**만 부르고,
 * 같은 글자는 다시 안 부름. 찾는 칸이 비면 예전처럼 최근 기록을 그대로 보여 줌(폴링 없음).
 *
 * 줄에서 바로 고치기(2026-12-19 W-B — 설계 docs/tasks/2026-12-19-overhaul-fix-anywhere.md §2-4):
 *   줄마다 `왜 다른지 보기` → 그때 한 번만 읽어(IT재고 1회) 기존 확인 창(OverhaulConfirmDialog)을 그대로 엽니다.
 *   · **남의 기기(`owner === 'foreign'`) 줄에는 단추를 안 그립니다**(세 겹 막기 ⓐ — D8. 서버도 다시 거절합니다).
 *   · 서버로 돌려보내는 것은 **기록 줄 id(recordId)** — 자산번호가 아닙니다(불변식 F·D7).
 *   · 창의 `[번호가 틀렸어요]`는 안 넘깁니다(여기서는 번호를 못 고침) · 체크박스·묶음 없음(한 대씩 — D11) · 폴링 없음.
 */
export default function OverhaulRecentList({
  records,
  mirrorOn,
  defaultName,
  workTimeColumn,
  onSearch,
  onSetWorkTime,
  onVoid,
  onRetry,
  onChanged,
  onDiff,
  onWrite,
}: {
  records: OverhaulRecordView[];
  mirrorOn: boolean;
  defaultName: string;
  workTimeColumn: BoardView['workTimeColumn'];
  onSearch: (q: string) => Promise<OverhaulSearchResult>;
  onSetWorkTime: (input: OverhaulWorkTimeInput) => Promise<WorkTimeRes>;
  onVoid: (input: OverhaulVoidInput) => Promise<{ ok: true; sheetRowLeft: boolean } | { ok: false; error: string; conflict?: boolean }>;
  onRetry: (id: string) => Promise<string>;
  onChanged: () => void;
  /** [왜 다른지 보기] — 누를 때만 그 기록 한 줄을 읽음. 안 넘기면 단추를 안 그림 */
  onDiff?: (recordId: string) => Promise<RecentDiffResult>;
  /** 확인 창에서 켠 것으로 IT재고에 쓰기(사양 B · 시리얼). 안 넘기면 단추를 안 그림 */
  onWrite?: (input: RecentWriteInput) => Promise<{ ok: boolean; message: string }>;
}) {
  const [target, setTarget] = useState<OverhaulRecordView | null>(null);
  const [reason, setReason] = useState('');
  const [by, setBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const [retrying, setRetrying] = useState('');

  // 🔎 기록 찾기(전 기간) — 찾는 칸이 비면 최근 기록 그대로
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [found, setFound] = useState<OverhaulRecordView[]>([]);
  /** 지금 손에 든 결과가 어느 글자의 것인가('' = 없음 — 같은 글자를 다시 안 부르려고) */
  const [foundFor, setFoundFor] = useState('');
  const [finding, setFinding] = useState(false);
  const [findMsg, setFindMsg] = useState('');
  const [capped, setCapped] = useState(false);
  const searchMode = query.trim() !== '';

  // 📋 사양 표 보기 — 켤 때만 부품 칸을 읽음(기본은 요약)
  const [view, setView] = useState<'summary' | 'table'>('summary');
  const [parts, setParts] = useState<Record<string, PartsRow>>({});
  const [partsBusy, setPartsBusy] = useState(false);
  const [partsMsg, setPartsMsg] = useState('');
  const [partsTick, setPartsTick] = useState(0);

  // 왜 다른지 보기 → 확인 창 → IT재고에 쓰기(2026-12-19 W-B) — 한 대씩, 누를 때만. 확인한 것은 저장하지 않음(창을 닫으면 사라짐)
  const [diffBusy, setDiffBusy] = useState('');
  const [diff, setDiff] = useState<{ row: OverhaulSearchDiffView; absent: { code: OverhaulAbsenceCode; text: string } } | null>(null);
  const [writeBusy, setWriteBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, RowNote>>({});

  // 소요시간 — 이 목록에서 고친 값(판을 다시 읽으면 비움)
  const [over, setOver] = useState<Record<string, { minutes: number | null; updatedAt: string }>>({});
  const [timeId, setTimeId] = useState('');
  const [timeText, setTimeText] = useState('');
  const [timeBusy, setTimeBusy] = useState(false);
  const [timeError, setTimeError] = useState('');
  const [timeConflict, setTimeConflict] = useState(false);
  useEffect(() => {
    setOver({});
    setTimeId('');
    // 목록이 바뀌면 그 줄에 적어 둔 결과·열린 확인 창은 낡은 값이라 버림
    setNotes({});
    setDiff(null);
  }, [records, found]);

  // 위에서 내려준 찾기 함수는 ref 로 들고 씀 — 화면이 다시 그려져도(함수가 새로 만들어져도) 아래 효과가 다시 안 돌게
  const onSearchRef = useRef(onSearch);
  useEffect(() => {
    onSearchRef.current = onSearch;
  });

  /**
   * 찾기 — 글자가 멈춘 뒤 0.45초에 한 번. 같은 글자면 안 부르고, 치는 동안 바뀌면 앞 요청 결과는 버림(AbortController).
   * (서버 액션이라 요청 자체를 끊지는 못해서, 늦게 온 답을 안 쓰는 데에 씀.)
   */
  useEffect(() => {
    const clean = cleanOverhaulQuery(query);
    if (!clean.ok) {
      setFinding(false);
      setFound((f) => (f.length ? [] : f)); // 이미 비었으면 그대로(쓸데없이 다시 그리지 않게)
      setFoundFor('');
      setCapped(false);
      setFindMsg(clean.reason === 'short' ? `${OVERHAUL_SEARCH_MIN}글자 이상 적어 주세요.` : '');
      return;
    }
    if (clean.q === foundFor) return; // 같은 글자 — 다시 안 부름
    setListOpen(true);
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setFinding(true);
      try {
        const res = await onSearchRef.current(clean.q);
        if (ctrl.signal.aborted) return; // 그 사이 글자가 바뀜 — 늦게 온 답은 버림
        setFound(res.rows);
        setFoundFor(clean.q);
        setCapped(res.capped);
        setFindMsg(res.ok ? '' : res.message);
      } catch {
        if (ctrl.signal.aborted) return;
        setFound([]);
        setFoundFor(clean.q);
        setCapped(false);
        setFindMsg('찾지 못했어요 — 잠시 뒤 다시 해 주세요.');
      } finally {
        if (!ctrl.signal.aborted) setFinding(false);
      }
    }, FIND_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, foundFor]);

  /** 취소·고치기 뒤 지금 글자로 다시 찾기(손에 든 결과를 버리면 위 효과가 다시 부름) */
  const findAgain = () => setFoundFor('');

  const base = searchMode ? found : records;
  const rows = useMemo(
    () => base.map((r) => (over[r.id] ? { ...r, workMinutes: over[r.id].minutes, updatedAt: over[r.id].updatedAt } : r)),
    [base, over],
  );
  const canTime = workTimeColumn === 'ready';

  // 사양 표 — 보이는 줄 중 아직 안 읽은 id 만 한 번에(칩을 켤 때·찾는 글자/목록이 바뀔 때·🔄). 폴링 없음.
  const rowIdsKey = rows.map((r) => r.id).join(',');
  const partsRef = useRef(parts);
  partsRef.current = parts;
  useEffect(() => {
    if (view !== 'table' || !rowIdsKey) return;
    const need = rowIdsKey.split(',').filter((id) => !partsRef.current[id]).slice(0, 100);
    if (!need.length) return;
    let dead = false;
    setPartsBusy(true);
    setPartsMsg('');
    getOverhaulPartsAction(need)
      .then((res) => {
        if (dead) return;
        if (!res.ok) {
          setPartsMsg(res.message || '사양 칸을 못 읽었어요 — 🔄 를 눌러 주세요.');
          return;
        }
        setParts((p) => {
          const next = { ...p };
          for (const r of res.rows) next[r.id] = r;
          return next;
        });
      })
      .catch(() => {
        if (!dead) setPartsMsg('사양 칸을 못 읽었어요 — 🔄 를 눌러 주세요.');
      })
      .finally(() => {
        if (!dead) setPartsBusy(false);
      });
    return () => {
      dead = true;
    };
  }, [view, rowIdsKey, partsTick]);

  const openTime = (r: OverhaulRecordView) => {
    setTimeId(r.id);
    setTimeText(workTimeText(r.workMinutes)); // "1시간 20분" 은 parseWorkTime 이 다시 읽음
    setTimeError('');
    setTimeConflict(false);
  };

  const saveTime = async (r: OverhaulRecordView) => {
    if (timeBusy) return;
    const p = parseWorkTime(timeText);
    if (!p.ok) {
      setTimeError(p.error);
      return;
    }
    if (p.minutes === r.workMinutes) {
      setTimeId('');
      return;
    }
    setTimeBusy(true);
    setTimeError('');
    try {
      const res = await onSetWorkTime({ id: r.id, updatedAt: r.updatedAt, text: timeText });
      if (res.ok) {
        setOver((o) => ({ ...o, [r.id]: { minutes: res.minutes, updatedAt: res.updatedAt } }));
        setTimeId('');
        setNotice(res.minutes ? `${r.assetId} 소요시간을 ${workTimeText(res.minutes)}으로 적었어요.` : `${r.assetId} 소요시간을 지웠어요.`);
      } else {
        setTimeError(res.error);
        setTimeConflict(!!res.conflict);
      }
    } catch {
      setTimeError('끊겼어요. 🔄 다시 읽기로 적혔는지 확인해 주세요.');
    } finally {
      setTimeBusy(false);
    }
  };

  // ── 왜 다른지 보기 → 확인 창 → IT재고에 쓰기(2026-12-19 W-B) ──

  const noteOf = (id: string, note: RowNote) => setNotes((p) => ({ ...p, [id]: note }));

  /** 그 줄 하나를 **누를 때만** 읽음(IT재고 1회). 창이 열려 있는 동안은 다시 안 읽음 */
  const openDiff = async (r: OverhaulRecordView) => {
    if (!onDiff || diffBusy || writeBusy) return;
    setDiffBusy(r.id);
    setNotes((p) => {
      const n = { ...p };
      delete n[r.id];
      return n;
    });
    try {
      const res = await onDiff(r.id);
      if (!res.ok) {
        noteOf(r.id, { tone: 'bad', text: res.error });
        return;
      }
      setDiff({ row: res.row, absent: res.absent });
      // "왜 기기 목록에 안 떠요?" 한 줄은 줄에 남겨 둠(확인 창은 1차·2차 그대로 — 한 글자도 안 고침)
      noteOf(r.id, {
        tone: res.absent.code === 'listed' ? 'muted' : 'warn',
        text: res.absent.text,
        fixAssetId: res.absent.code === 'dup_asset' ? r.assetId : undefined,
      });
    } catch {
      noteOf(r.id, { tone: 'bad', text: '읽다가 끊겼어요 — 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setDiffBusy('');
    }
  };

  /** 확인 창 [맞아요, 넣어요] — 사양(B)·시리얼만(위치 J 는 안 보냄). 서버가 seen·recordId 로 다시 봄 */
  const confirmWrite = async (overrides: OverhaulOverrideCode[], fixSerial: boolean) => {
    if (!diff || !onWrite || writeBusy) return;
    const row = diff.row;
    const after = row.specAfter.trim();
    const specWrites = after !== '' && after !== row.specBefore.trim();
    if (!specWrites && !fixSerial) {
      noteOf(row.recordId, { tone: 'muted', text: '넣을 것이 없어요 — IT재고 사양이 이미 같아요.' });
      setDiff(null);
      return;
    }
    setWriteBusy(true);
    try {
      const res = await onWrite({ recordId: row.recordId, assetId: row.assetId, spec: specWrites, fixSerial, overrides, seen: row.seen });
      noteOf(row.recordId, { tone: res.ok ? 'good' : 'bad', text: res.message });
      setDiff(null);
    } catch {
      noteOf(row.recordId, { tone: 'bad', text: '쓰다가 끊겼어요 — 🔄 다시 읽기로 들어갔는지 확인해 주세요.' });
      setDiff(null);
    } finally {
      setWriteBusy(false);
    }
  };

  const open = (r: OverhaulRecordView) => {
    setTarget(r);
    setReason('');
    setBy(defaultName);
    setError('');
    setConflict(false);
  };

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await onVoid({ id: target.id, updatedAt: target.updatedAt, reason: reason.trim(), by: by.trim() });
      if (res.ok) {
        setNotice(`${target.assetId} 기록을 취소했어요${res.sheetRowLeft ? ' — 오버홀 시트에 적힌 줄은 사람이 직접 지워 주세요(앱은 시트 줄을 안 지워요).' : '.'}`);
        setTarget(null);
        onChanged();
        if (searchMode) findAgain(); // 찾은 목록에서도 취소한 줄이 빠지게 다시 찾음
      } else {
        setError(res.error);
        setConflict(!!res.conflict);
      }
    } catch {
      setError('취소 중에 끊겼어요. 🔄 다시 읽기로 취소됐는지 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const retry = async (r: OverhaulRecordView) => {
    if (retrying) return;
    setRetrying(r.id);
    try {
      setNotice(`${r.assetId}: ${await onRetry(r.id)}`);
    } finally {
      setRetrying('');
    }
  };

  const canSubmit = !!reason.trim() && !!by.trim() && !busy;
  /** 줄에서 바로 고치기를 쓸 수 있나 — 위 SEARCH_FIX_ENABLED 한 줄로 끌 수 있음(되돌리기) */
  const canFix = SEARCH_FIX_ENABLED && !!onDiff && !!onWrite;
  // 줄이 없을 때 보여 줄 말(찾기 안내는 띠가 따로 보여 주므로 그때는 빈 자리를 안 만듦)
  const emptyText = searchMode ? (finding ? '찾는 중…' : findMsg ? '' : '찾은 기록이 없어요.') : '최근 60일 안에 저장된 오버홀 기록이 없어요.';

  return (
    <>
      {/* 왜 다른지 보기 — 1차·2차가 쓰는 **그 확인 창 그대로**(onFix 는 안 넘김: 여기서는 번호를 못 고침) */}
      {diff ? (
        <OverhaulConfirmDialog
          row={diff.row}
          busy={writeBusy}
          onConfirm={(overrides, fixSerial) => void confirmWrite(overrides, fixSerial)}
          onClose={() => {
            if (!writeBusy) setDiff(null);
          }}
        />
      ) : null}

      {/* 🔎 찾기 — 자산번호·업체명(남의 기기)·시리얼, 전 기간 */}
      <div className="oh-find">
        <label className="oh-find-label" htmlFor="oh-find-q">
          🔎 기록 찾기
        </label>
        <div className="oh-find-box">
          <input
            id="oh-find-q"
            className="oh-input oh-find-input"
            type="text"
            value={query}
            maxLength={OVERHAUL_SEARCH_MAX}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="자산번호 · 업체명 · 시리얼"
            autoComplete="off"
            aria-label="자산번호·업체명·시리얼로 오버홀 기록 찾기"
          />
          {query ? (
            <button type="button" className="oh-find-clear" onClick={() => setQuery('')} aria-label="찾는 글자 지우기">
              ×
            </button>
          ) : null}
        </div>
        <span className={`oh-dim oh-find-state${searchMode && findMsg && !finding ? ' is-warn' : ''}`}>
          {searchMode
            ? finding
              ? '찾는 중…'
              : findMsg || `${rows.length}건${capped ? '+' : ''}`
            : '전 기간에서 찾아요(두 글자 이상).'}
        </span>
      </div>

      <details className="oh-recent" open={listOpen} onToggle={(e) => setListOpen(e.currentTarget.open)}>
        <summary>
          {searchMode ? (finding ? '기록 찾는 중…' : `찾은 기록 ${rows.length}건${capped ? '+' : ''} (전 기간)`) : `최근 기록 ${records.length}건 (60일 · 최대 100건)`}
        </summary>
        {notice ? <div className="oh-band">{notice}</div> : null}
        {searchMode && findMsg ? <div className="oh-band is-warn">{findMsg}</div> : null}
        {searchMode && capped ? <p className="oh-hint">처음 {rows.length}건만 보여요 — 더 좁혀서 찾아 주세요.</p> : null}
        {/* 100건에서 잘렸는지 사람이 알 길이 없었어요(2026-12-19) — 위 🔎 기록 찾기 는 전 기간을 봅니다 */}
        {!searchMode && records.length >= 100 ? (
          <p className="oh-hint">여기서 잘렸어요 — 더 오래된 기록은 위 <b>🔎 기록 찾기</b> 에 자산번호를 넣어 주세요.</p>
        ) : null}
        <div className="oh-view-chips">
          <button type="button" className={`chip oh-chip${view === 'summary' ? ' active' : ''}`} onClick={() => setView('summary')}>
            📝 요약
          </button>
          <button type="button" className={`chip oh-chip${view === 'table' ? ' active' : ''}`} onClick={() => setView('table')}>
            📋 사양 표
          </button>
          {view === 'table' ? (
            <button
              type="button"
              className="btn btn-ghost oh-btn"
              disabled={partsBusy}
              onClick={() => {
                setParts({});
                setPartsTick((n) => n + 1);
              }}
            >
              {partsBusy ? '읽는 중…' : '🔄 다시 읽기'}
            </button>
          ) : null}
        </div>
        {view === 'table' && partsMsg ? <div className="oh-band is-warn">{partsMsg}</div> : null}
        {rows.length === 0 ? (
          emptyText ? (
            <div className="empty-state">
              <div>🗂️</div>
              {emptyText}
            </div>
          ) : null
        ) : view === 'table' ? (
          <PartsTable rows={rows} parts={parts} />
        ) : (
          <table className="m-cards oh-table oh-recent-table">
            <thead>
              <tr>
                <th data-m="badge" data-label="날짜">
                  날짜
                </th>
                <th data-m="title">자산번호</th>
                <th data-m="sub">요약</th>
                <th data-m="inline" data-label="작업자">
                  작업자
                </th>
                <th data-m="inline" data-label="소요시간">
                  소요시간
                </th>
                <th data-m="inline" data-label="상태">
                  상태
                </th>
                <th data-m="actions" data-label="고치기">
                  {canFix ? '고치기 · 취소' : '취소'}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const foreign = r.owner === 'foreign';
                const mb = foreign ? undefined : MIRROR_BADGE[r.mirrorState];
                return (
                  <tr key={r.id} className="oh-row">
                    <td>{r.overhaulDate ? shortDate(r.overhaulDate) : '-'}</td>
                    <td>
                      <b>{foreign ? `🏢 ${r.vendorName ?? ''}${r.assetId ? ` · ${r.assetId}` : ''}` : r.assetId}</b>
                    </td>
                    <td>
                      {summaryOf(r)}
                      {/* MAC 주소 — 적힌 기록만(옛 기록·SQL 블록 C 전 기록은 빈 값이라 안 보임) */}
                      {r.macAddress ? (
                        <div className="oh-mac" title={`MAC 주소 — ${r.macAddress}`}>
                          <span className="oh-mac-label">MAC</span>
                          {r.macAddress}
                        </div>
                      ) : null}
                      {/* 왜 다른지 보기 결과·"왜 목록에 없나" 한 줄(2026-12-19 W-B) — 이 줄에만 보임 */}
                      {notes[r.id] ? (
                        <div className={`oh-df-note is-${notes[r.id].tone}`}>
                          {notes[r.id].text}
                          {notes[r.id].fixAssetId ? (
                            <a
                              className="oh-df-fixlink"
                              href={`/?asset=${encodeURIComponent(notes[r.id].fixAssetId as string)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              🔢 자산번호 바꾸기 열기 ↗
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td>{r.worker || '-'}</td>
                    <td className="oh-wt-cell">
                      {timeId === r.id ? (
                        <div className="oh-wt-edit">
                          <WorkTimeField label="" value={timeText} onChange={setTimeText} onEnter={() => saveTime(r)} onEscape={() => setTimeId('')} autoFocus />
                          <div className="oh-wt-btns">
                            <button type="button" className="btn btn-primary oh-btn" disabled={timeBusy} onClick={() => saveTime(r)}>
                              {timeBusy ? '적는 중…' : '저장'}
                            </button>
                            <button type="button" className="btn btn-ghost oh-btn" disabled={timeBusy} onClick={() => setTimeId('')}>
                              닫기
                            </button>
                          </div>
                          {timeError ? (
                            <div className="oh-wt-hint oh-bad">
                              {timeError}
                              {timeConflict ? (
                                <button type="button" className="oh-link" onClick={onChanged}>
                                  다시 읽기
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <>
                          {r.workMinutes ? <span className="oh-wt-val">{workTimeText(r.workMinutes)}</span> : canTime ? null : '-'}
                          {canTime ? (
                            <button type="button" className="oh-link oh-wt-open" onClick={() => openTime(r)} aria-label={`${r.assetId} 소요시간 ${r.workMinutes ? '고치기' : '적기'}`}>
                              {r.workMinutes ? '✎' : '⏱ 적기'}
                            </button>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td>
                      {r.source === 'sheet' ? <OhBadge tone="muted">시트에서 옴</OhBadge> : null}
                      {r.serialCheck === 'different' ? <OhBadge tone="bad">시리얼 다름</OhBadge> : null}
                      {r.placedLocation ? <OhBadge tone="cyan">위치 {r.placedLocation}</OhBadge> : null}
                      {r.stockSpecAt ? <OhBadge tone="cyan">IT재고 사양 반영</OhBadge> : null}
                      {mb ? (
                        <OhBadge tone={mb.tone} title={r.mirrorNote}>
                          {mb.text}
                        </OhBadge>
                      ) : null}
                      {foreign ? <span className="oh-dim oh-foreign-note">남의 기기라 시트에는 안 적어요</span> : null}
                    </td>
                    <td>
                      {/* 남의 기기 줄에는 안 그림(세 겹 막기 ⓐ — D8) · 자산번호가 없는 줄은 IT재고를 찾을 수 없어 숨김 */}
                      {canFix && !foreign && r.assetId ? (
                        <button
                          type="button"
                          className="btn oh-btn"
                          disabled={!!diffBusy || writeBusy}
                          title="IT재고와 무엇이 다른지 보고, 그 자리에서 사양·시리얼을 넣을 수 있어요"
                          onClick={() => void openDiff(r)}
                        >
                          {diffBusy === r.id ? '읽는 중…' : '왜 다른지 보기'}
                        </button>
                      ) : null}
                      {mirrorOn && !foreign && RETRY_STATES.has(r.mirrorState) ? (
                        <button type="button" className="btn btn-ghost oh-btn" disabled={!!retrying} onClick={() => retry(r)}>
                          {retrying === r.id ? '적는 중…' : '🔁 시트에 다시'}
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-ghost oh-btn" onClick={() => open(r)}>
                        취소
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {canFix ? (
          <p className="oh-hint">
            줄마다 <b>왜 다른지 보기</b> 를 누르면 IT재고와 무엇이 다른지 보고 그 자리에서 사양·시리얼을 넣을 수 있어요(한 대씩). 남의 기기 줄은 IT재고와 대조하지 않아요.
          </p>
        ) : null}
        {!mirrorOn ? <p className="oh-hint">시트 거울이 꺼져 있어서 🔁 다시 적기는 숨겼어요.</p> : null}
        {workTimeColumn === 'no_column' ? <p className="oh-hint">⏱ 소요시간은 SQL(오버홀 블록 B)을 실행한 뒤에 적을 수 있어요.</p> : null}
        {workTimeColumn === 'read_failed' ? <p className="oh-hint">⏱ 소요시간을 이번엔 못 읽었어요 — 🔄 다시 읽기를 눌러 주세요.</p> : null}

        {target ? (
          <div className="modal-overlay open" role="dialog" aria-modal="true" aria-label="기록 취소" onClick={busy ? undefined : () => setTarget(null)}>
            <div className="modal oh-dialog" onClick={(e) => e.stopPropagation()}>
              <h2>{target.assetId} 기록을 취소할까요?</h2>
              <p className="sub">
                {target.overhaulDate ? `${shortDate(target.overhaulDate)} ` : ''}
                {summaryOf(target)} — 기록은 지워지지 않고 "취소됨"으로만 남아요. IT재고·시트에 이미 쓴 값은 되돌리지 않아요.
              </p>
              <div className="oh-field oh-wide">
                <label htmlFor="oh-void-reason">
                  취소 이유 <span className="oh-req">필수</span>
                </label>
                <input id="oh-void-reason" type="text" value={reason} maxLength={OVERHAUL_FIELD_MAX.void_reason} onChange={(e) => setReason(e.target.value)} placeholder="이유" autoComplete="off" />
                <div className="oh-chips">
                  {VOID_REASONS.map((t) => (
                    <button key={t} type="button" className={`chip oh-chip${reason === t ? ' active' : ''}`} onClick={() => setReason(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div className="oh-field oh-wide">
                <label htmlFor="oh-void-by">
                  이름 <span className="oh-req">필수</span>
                </label>
                <input id="oh-void-by" type="text" value={by} maxLength={OVERHAUL_FIELD_MAX.voided_by} onChange={(e) => setBy(e.target.value)} placeholder="이름" autoComplete="off" />
              </div>
              {error ? <div className="oh-band is-bad">{error}</div> : null}
              <div className="modal-footer oh-dlg-foot">
                {conflict ? (
                  <button
                    type="button"
                    className="btn oh-btn"
                    onClick={() => {
                      setTarget(null);
                      onChanged();
                    }}
                  >
                    🔄 다시 읽기
                  </button>
                ) : null}
                <button type="button" className="btn btn-ghost oh-btn" onClick={() => setTarget(null)} disabled={busy}>
                  닫기
                </button>
                <button type="button" className="btn btn-primary oh-btn" onClick={submit} disabled={!canSubmit}>
                  {busy ? '취소하는 중…' : '기록 취소'}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </details>
    </>
  );
}
