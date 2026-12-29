'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { changeAssetIdAction, getAssetIdChangePreviewAction } from '@/app/inventoryAssetIdActions';
import type { AssetIdPreview, AssetIdPreviewRow } from '@/lib/inventory/assetIdPreview';
import {
  ASSET_ID_BY_MAX,
  ASSET_ID_CONFIRM_WORD,
  ASSET_ID_MEMO_MAX,
  ASSET_ID_REASONS,
  checkNewAssetId,
  cleanAssetIdBy,
  cleanAssetIdInput,
  isAssetIdCategory,
  type AssetIdReason,
} from '@/lib/inventory/assetIdRules';
import './assetIdChange.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 자산번호 바꾸기 창 — 설계 docs/tasks/2026-12-17-asset-id-change.md §5.
 * 열 때 미리 보기 1번(읽기만) → 줄 고르기 → 새 번호·이유·이름·따라 옮길 것·확인 글자 → [바꾸기].
 * 폴링 0. 끝나면 60초 쿨다운(setInterval 은 이 초읽기 하나).
 * 폭 가정: PC 창 640px(1920·1280 둘 다 들어감) · 핸드폰은 단추를 숨겨 창이 안 열림(그래도 100% 폭으로 짜 둠 — 390px).
 */

type Props = {
  assetId: string;
  categoryHint?: string;
  onClose: () => void;
};

const BY_KEY = 'it_asset_id_by';
const COOLDOWN_SEC = 60;

const FOLLOW_ITEMS: { key: FollowKey; label: string }[] = [
  { key: 'purchase', label: '구입처·금액' },
  { key: 'zone', label: '구역' },
  { key: 'assign', label: '청구 지정' },
  { key: 'reserveMark', label: '예약 표식' },
  { key: 'overhaul', label: '오버홀 기록' },
  { key: 'swSeat', label: '소프트웨어 좌석' },
];
type FollowKey = 'purchase' | 'zone' | 'assign' | 'reserveMark' | 'overhaul' | 'swSeat';

const USE_LABELS: { key: string; label: string }[] = [
  { key: 'movements', label: '자산 이력' },
  { key: 'receiving', label: '입고 대장' },
  { key: 'billingAssign', label: '청구 지정' },
  { key: 'reserveMark', label: '예약 표식' },
  { key: 'overhaul', label: '오버홀 기록' },
  { key: 'confirmUnits', label: '확인서 기기' },
  { key: 'withdrawal', label: '반출 보고' },
  { key: 'swSeats', label: '소프트웨어 좌석' },
  { key: 'purchase', label: '구입처·금액' },
  { key: 'zone', label: '구역' },
];

type Done = {
  oldAssetId: string;
  newAssetId: string;
  follow: Record<string, number | null>;
  movementWarning: boolean;
  followWarning: boolean;
  unsafeTail: boolean;
  /** 앱에서 만든 줄이었나 — 구글시트에 그 줄이 아예 없어 "시트에 옛 번호가 남아요" 안내를 안 띄움 */
  appMade: boolean;
};

/**
 * 줄 고르기 열쇠 — 앱 DB 길이면 **줄 id**(서버가 그 id 로만 고침), 시트 길이면 품목 + 줄 번호.
 * ③ W-G 전에는 `품목#줄번호` 하나였는데, 앱 DB 에서는 줄 번호가 없는 줄(앱이 만든 줄)이 생겨 열쇠가 될 수 없습니다.
 */
function rowKey(r: AssetIdPreviewRow): string {
  return r.rowId || `${r.category}#${r.sheetRow}`;
}

/** 줄 한 개를 한 줄 글자로 — 시트 줄 번호가 없으면(앱이 만든 줄) 그렇게 적습니다 */
function rowWhere(r: AssetIdPreviewRow): string {
  return r.sheetRow > 0 ? `${r.sheetRow}번째 줄` : '앱에서 만든 줄';
}

const BLOCKED_TEXT: Record<NonNullable<AssetIdPreviewRow['blocked']>, string> = {
  category_off: '이 품목은 아직 구글시트가 원본이라 지금은 못 바꿔요',
};

export default function AssetIdChangeDialog({ assetId, categoryHint, onClose }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [preview, setPreview] = useState<AssetIdPreview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pickedKey, setPickedKey] = useState('');
  const [newId, setNewId] = useState('');
  const [newIdTouched, setNewIdTouched] = useState(false);
  const [reason, setReason] = useState<AssetIdReason | ''>('');
  const [memo, setMemo] = useState('');
  const [by, setBy] = useState('');
  const [follow, setFollow] = useState<Record<FollowKey, boolean>>({
    purchase: true,
    zone: true,
    assign: true,
    reserveMark: true,
    overhaul: true,
    swSeat: true,
  });
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failMsg, setFailMsg] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [cool, setCool] = useState(0);
  const loadNo = useRef(0);

  // 쓰는 분 이름 기억
  useEffect(() => {
    try {
      setBy(cleanAssetIdBy(window.localStorage.getItem(BY_KEY) ?? ''));
    } catch {
      // 저장소를 못 써도 창은 열림
    }
  }, []);

  function load() {
    const no = ++loadNo.current;
    setPreview(null);
    setLoadError('');
    getAssetIdChangePreviewAction({ assetId, category: categoryHint })
      .then((r) => {
        if (no !== loadNo.current) return;
        if (r.ok && 'rows' in r) {
          setPreview(r as AssetIdPreview);
          // 한 줄뿐이고 바꿀 수 있는 줄이면 저절로 고름
          if (r.rows.length === 1 && !r.rows[0].blocked) setPickedKey(rowKey(r.rows[0]));
        } else {
          setPreview(r as AssetIdPreview);
        }
      })
      .catch(() => {
        if (no === loadNo.current) setLoadError('읽는 중 연결이 끊겼어요. 다시 읽어 주세요.');
      });
  }
  useEffect(() => {
    load();
    return () => {
      loadNo.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetId, categoryHint]);

  // 쿨다운 초읽기(이 창의 유일한 interval)
  useEffect(() => {
    if (cool <= 0) return;
    const t = setInterval(() => setCool((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [cool > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const okPreview = preview && preview.ok ? preview : null;
  const rows = okPreview?.rows ?? [];
  const picked = rows.find((r) => rowKey(r) === pickedKey) ?? null;
  const sheetFailed = okPreview?.sheetFailed ?? [];
  const noTable = !!preview && !preview.ok && preview.code === 'no_table';
  /** 'db' = 앱 DB 가 원본(③ W-G) — 구글시트에는 안 바뀝니다 */
  const toDb = okPreview?.from === 'db';

  const idCheck = newId ? checkNewAssetId(newId, picked?.assetId ?? assetId) : null;
  const byClean = cleanAssetIdBy(by);
  const confirmOk = confirmText.trim() === ASSET_ID_CONFIRM_WORD;

  const lockReason = !okPreview
    ? ''
    : sheetFailed.length > 0
      ? '못 읽은 시트 탭이 있어서 바꿀 수 없어요.'
      : '';

  const canSubmit =
    !!okPreview &&
    !!picked &&
    !picked.blocked &&
    !!idCheck &&
    idCheck.ok &&
    !!reason &&
    !!byClean &&
    confirmOk &&
    sheetFailed.length === 0 &&
    !busy &&
    cool === 0 &&
    !done &&
    !noTable;

  async function submit() {
    if (!canSubmit || !picked || picked.blocked || !idCheck || !idCheck.ok || !reason || !isAssetIdCategory(picked.category)) return;
    setBusy(true);
    setFailMsg('');
    setUnknown(false);
    try {
      window.localStorage.setItem(BY_KEY, byClean);
    } catch {
      // 기억 못 해도 진행
    }
    try {
      const r = await changeAssetIdAction({
        category: picked.category,
        rowNumber: picked.sheetRow,
        // ③ W-G — 앱 DB 길에서 줄을 가리키는 값(미리 보기가 준 그대로 되돌려 보냄). 시트 길에서는 빈 글자라 안 씀
        rowId: picked.rowId,
        oldAssetId: picked.assetId,
        serialNo: picked.serialTail, // 뒤 4자리 그대로 — 서버가 뒤 4자리로 맞춰 봄
        model: picked.model,
        newAssetId: idCheck.value,
        reason,
        memo: memo.trim(),
        by: byClean,
        confirm: confirmText.trim(),
        follow,
      });
      if (r.ok) {
        setDone({
          oldAssetId: r.oldAssetId,
          newAssetId: r.newAssetId,
          follow: r.follow,
          movementWarning: r.movementWarning,
          followWarning: r.followWarning,
          unsafeTail: r.historyReason === 'unsafe',
          appMade: picked.sheetRow === 0,
        });
        setCool(COOLDOWN_SEC);
      } else if (r.state === 'unknown') {
        setUnknown(true);
        setFailMsg(r.message);
        setCool(COOLDOWN_SEC);
      } else {
        setFailMsg(r.message);
      }
    } catch {
      setUnknown(true);
      setFailMsg('연결이 끊겼어요.');
      setCool(COOLDOWN_SEC);
    } finally {
      setBusy(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (closeOk) {
      onClose();
    }
  });

  if (!mounted) return null;

  const closeOk = !busy;
  return createPortal(
    <div
      className="modal-overlay open spec-dialog-overlay aid-overlay"
      {...overlay}
    >
      <div className="modal aid-modal" role="dialog" aria-label="자산번호 바꾸기">
        <h2>🔢 자산번호 바꾸기 — {assetId}</h2>
        <div className="aid-lead">
          {toDb
            ? 'IT재고의 자산번호를 바꾸고, 앱에 있는 기록이 새 번호를 따라오게 해요. 구글시트에는 안 바뀌어요(이제 앱이 원본이에요). 한 번 바꾸면 되돌릴 수 없어요.'
            : 'IT재고 시트의 자산번호 칸을 바꾸고, 앱에 있는 기록이 새 번호를 따라오게 해요. 한 번 바꾸면 앱에서 되돌릴 수 없어요.'}
        </div>

        {preview === null && !loadError && <div className="detail-empty">지금 재고와 기록을 읽는 중…</div>}

        {loadError && (
          <>
            <div className="aid-note aid-bad" role="alert">
              {loadError}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={load}>
                다시 읽기
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}

        {preview && !preview.ok && (
          <>
            {noTable ? (
              <div className="aid-note aid-warn" role="alert">
                SQL 순서표 61번을 먼저 실행해 주세요. 그 전에는 자산번호를 바꿀 수 없어요.
              </div>
            ) : (
              <div className="aid-note aid-bad" role="alert">
                {preview.message}
              </div>
            )}
            <div className="modal-footer">
              {!noTable && (
                <button type="button" className="btn btn-ghost" onClick={load}>
                  다시 읽기
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}

        {okPreview && !done && (
          <>
            {okPreview.sheetFailed.length > 0 && (
              <div className="aid-note aid-bad" role="alert">
                못 읽은 시트 탭이 있어요: {okPreview.sheetFailed.join(', ')} — 겹친 번호를 확인할 수 없어서 바꾸기를 막았어요. 다시 읽어 주세요.
                <div>
                  <button type="button" className="btn btn-ghost aid-small" onClick={load}>
                    다시 읽기
                  </button>
                </div>
              </div>
            )}
            {okPreview.warnings.length > 0 && (
              <div className="aid-note aid-warn">
                {okPreview.warnings.map((w, i) => (
                  <div key={i}>⚠ {w}</div>
                ))}
              </div>
            )}

            {/* 1. 줄 고르기 */}
            <div className="aid-label">1. 어느 줄의 번호를 바꾸나요</div>
            {rows.length === 0 ? (
              <div className="aid-note aid-bad">IT재고에서 이 번호의 줄을 찾지 못했어요. 🔄 다시 읽은 뒤 열어 주세요.</div>
            ) : rows.length === 1 ? (
              <div className={`aid-one${rows[0].blocked ? ' off' : ''}`}>
                <b>{rows[0].category}</b> · {rowWhere(rows[0])} · {rows[0].model || '(모델 없음)'}
                {rows[0].serialTail ? ` · ${rows[0].serialTail}` : ''} · {rows[0].location || '위치 없음'}
                {rows[0].blocked && <div className="aid-row-off">⛔ {BLOCKED_TEXT[rows[0].blocked]}</div>}
              </div>
            ) : (
              <div className="aid-rows" role="radiogroup" aria-label="바꿀 줄">
                <div className="aid-rows-note">같은 번호가 {rows.length}줄에 있어요. 바꿀 줄을 하나 골라 주세요.</div>
                {rows.map((r) => {
                  const k = rowKey(r);
                  return (
                    <label key={k} className={`aid-row${pickedKey === k ? ' on' : ''}${r.blocked ? ' off' : ''}`}>
                      <input
                        type="radio"
                        name="aid-row"
                        checked={pickedKey === k}
                        disabled={busy || !!r.blocked}
                        onChange={() => setPickedKey(k)}
                      />
                      <span className="aid-row-main">
                        <b>{r.category}</b> · {rowWhere(r)}
                      </span>
                      <span className="aid-row-sub">
                        {r.model || '(모델 없음)'}
                        {r.serialTail ? ` · ${r.serialTail}` : ''} · {r.location || '위치 없음'}
                        {r.blocked ? ` · ⛔ ${BLOCKED_TEXT[r.blocked]}` : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* 2. 이 번호가 쓰이는 곳 */}
            <div className="aid-label">이 번호가 쓰이는 곳</div>
            <div className="aid-uses">
              {USE_LABELS.map((u) => {
                const v = (okPreview.uses as Record<string, number | null | undefined>)[u.key];
                return (
                  <span key={u.key} className="aid-use">
                    {u.label} <b>{typeof v === 'number' ? v : '-'}</b>
                  </span>
                );
              })}
            </div>

            {/* 3. 새 번호 */}
            <div className="aid-label">2. 새 자산번호</div>
            <input
              className="aid-input"
              value={newId}
              disabled={busy}
              placeholder="예: A0001"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setNewId(cleanAssetIdInput(e.target.value))}
              onBlur={() => setNewIdTouched(true)}
            />
            {newId && idCheck && !idCheck.ok && newIdTouched && (
              <div className="aid-hint aid-hint-bad" role="alert">
                {idCheck.message}
              </div>
            )}
            {idCheck && idCheck.ok && !idCheck.typical && (
              <div className="aid-hint">흔한 번호 꼴이 아니에요. 맞게 적었는지 한 번 더 봐 주세요(막지는 않아요).</div>
            )}

            {/* 4. 이유·메모·이름 */}
            <div className="aid-label">3. 왜 바꾸나요</div>
            <div className="aid-chips">
              {ASSET_ID_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`aid-chip${reason === r ? ' on' : ''}`}
                  disabled={busy}
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              className="aid-input aid-gap"
              value={memo}
              disabled={busy}
              maxLength={ASSET_ID_MEMO_MAX}
              placeholder="한 줄 메모 (안 적어도 돼요)"
              onChange={(e) => setMemo(e.target.value)}
            />
            <input
              className="aid-input aid-gap"
              value={by}
              disabled={busy}
              maxLength={ASSET_ID_BY_MAX}
              placeholder="쓰는 분 이름 (꼭 적어 주세요)"
              onChange={(e) => setBy(e.target.value)}
            />

            {/* 5. 따라 옮길 것 */}
            <div className="aid-label">새 번호를 따라 옮길 것</div>
            <div className="aid-follow">
              {FOLLOW_ITEMS.map((f) => (
                <label key={f.key} className="aid-check">
                  <input
                    type="checkbox"
                    checked={follow[f.key]}
                    disabled={busy}
                    onChange={(e) => setFollow((s) => ({ ...s, [f.key]: e.target.checked }))}
                  />
                  <span>{f.label}</span>
                </label>
              ))}
            </div>

            {/* 6. 확인 */}
            <div className="aid-label">4. 확인 — 아래 칸에 「{ASSET_ID_CONFIRM_WORD}」 라고 적어 주세요</div>
            <input
              className="aid-input"
              value={confirmText}
              disabled={busy}
              placeholder={ASSET_ID_CONFIRM_WORD}
              autoComplete="off"
              onChange={(e) => setConfirmText(e.target.value)}
            />

            {failMsg && (
              <div className={`aid-note ${unknown ? 'aid-warn' : 'aid-bad'}`} role="alert">
                {unknown ? (
                  <>
                    {toDb
                      ? '바꿨는지 확인이 안 됐어요 — 🔄 다시 읽어 지금 번호를 보고, 이미 바뀌었으면 다시 누르지 마세요.'
                      : '시트에 썼는지 알 수 없어요 — 시트에서 그 줄을 보고, 이미 바뀌었으면 다시 누르지 마세요.'}
                    <div className="aid-sub">{failMsg}</div>
                  </>
                ) : (
                  failMsg
                )}
              </div>
            )}
            {lockReason && <div className="aid-hint aid-hint-bad">{lockReason}</div>}
            {cool > 0 && !done && <div className="aid-hint">{cool}초 뒤에 다시 누를 수 있어요.</div>}

            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
                취소
              </button>
              <button type="button" className="btn aid-danger" onClick={submit} disabled={!canSubmit}>
                {busy ? '바꾸는 중… 창을 닫지 마세요' : '바꾸기'}
              </button>
            </div>
          </>
        )}

        {done && (
          <>
            <div className="aid-note aid-good">
              ✅ {done.oldAssetId} → {done.newAssetId} 로 바꿨어요
              <div className="aid-sub">
                {Object.entries(done.follow)
                  .filter(([, v]) => typeof v === 'number')
                  .map(([k, v]) => `${followLabel(k)} ${v}`)
                  .join(' · ') || '따라 옮긴 기록 없음'}
              </div>
            </div>
            {(done.movementWarning || done.followWarning || done.unsafeTail) && (
              <div className="aid-note aid-warn">
                {done.movementWarning && <div>⚠ 자산 이력을 일부 남기지 못했어요. 이력 화면에서 확인해 주세요.</div>}
                {done.followWarning && <div>⚠ 따라 옮기기를 일부 못 했어요. 해당 화면에서 확인해 주세요.</div>}
                {done.unsafeTail && <div>⚠ 옛 번호에 쓸 수 없는 글자가 있어 비고에는 남기지 않았어요(앱 기록에는 남아 있어요).</div>}
              </div>
            )}
            <div className="aid-todo">
              <div className="aid-label">사람이 할 일</div>
              <ul>
                {toDb &&
                  (done.appMade ? (
                    <li>이 기기는 <b>앱에서 만든 기기</b>라 구글시트에는 줄이 없어요 — 시트에서 할 일은 없어요</li>
                  ) : (
                    <li>구글시트에는 <b>옛 번호가 그대로</b> 남아 있어요 — 이제 앱이 원본이라 고치지 않아도 돼요</li>
                  ))}
                <li>임대리스트(works)는 앱이 못 고쳐요 — 임대 담당에게 알려 주세요</li>
                <li>기기에 붙은 라벨도 새 번호로 바꿔 주세요</li>
                <li>
                  <button
                    type="button"
                    className="aid-link"
                    onClick={() => {
                      onClose();
                      window.location.reload();
                    }}
                  >
                    🔄 IT 재고 다시 읽기
                  </button>
                </li>
              </ul>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function followLabel(k: string): string {
  return FOLLOW_ITEMS.find((f) => f.key === k)?.label ?? USE_LABELS.find((u) => u.key === k)?.label ?? k;
}
