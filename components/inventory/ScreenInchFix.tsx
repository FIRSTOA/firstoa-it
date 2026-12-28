'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  loadItemCatalogFor,
  registerModelInch,
  type LoadItemCatalogResult,
  type RegisterInchResult,
  type ScreenActionCode,
} from '@/app/inventoryScreenActions';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { inchLabel } from '@/lib/receivingDetail';
import type { Asset } from '@/lib/types';
import {
  checkInch,
  formatInch,
  pickScreenFixRows,
  type ItemCatalogCategory,
  type ScreenFixGroup,
} from '@/lib/inventory/itemCatalog';
import './screenInch.css';

const CHIPS: Record<ItemCatalogCategory, number[]> = {
  모니터: [24, 27, 32, 34],
  노트북: [13.3, 14, 15.6, 16],
};

const STATE_LABEL: Record<ScreenFixGroup['state'], string> = {
  no_row: '줄 없음',
  empty_inch: '인치 비었음',
};

/**
 * 실패·모름 code → 사람 말 한 줄.
 * 2026-12-24 ③ — 등록은 **앱 사전**에 넣습니다(구글시트에 안 씀). 아래 “시트에 쓰던 때만” 묶음은
 * 이제 안 오는 값인데, 되돌릴 때를 위해 타입에 남겨 둔 것이라 글자도 같이 둡니다.
 */
const CODE_TEXT: Record<ScreenActionCode, string> = {
  not_same_site: '이 앱 화면에서만 할 수 있어요.',
  // 거울 꺼짐(④) 뒤에는 안 옴 — 시트 설정 확인은 거울이 켜진 읽기 쪽에만 있습니다
  off: '지금은 구글시트 연동 중이 아니라 지금 적혀 있는 값을 보여 주지 못해요.',
  not_configured: '구글시트 설정이 없어 지금 적혀 있는 값을 읽지 못해요. 개발 담당에게 알려 주세요.',
  bad_category: '모니터·노트북만 인치를 넣을 수 있어요.',
  bad_model: '모델명에 문제가 있어요. 기기 수정 창에서 모델명을 고친 뒤 다시 해 주세요.',
  bad_inch: '인치 값이 올바르지 않아요. 10~110 사이 숫자(소수 한 자리까지)로 적어 주세요.',
  write_off: '지금은 인치 등록이 꺼져 있어요. 보기만 돼요.',
  no_table: '아직 앱 사전 표가 없어요 — 담당자가 SQL 순서표 72번을 먼저 실행해야 해요.',
  exists: '이미 있는 모델이에요 — 품목항목 화면에서 고쳐 주세요.',
  changed: '그 사이 누가 이 모델을 고쳤어요. 창을 닫고 다시 열어 주세요.',
  db_error: '앱 사전에 저장하지 못했어요 — 아무것도 안 바뀌었어요. 잠시 뒤 다시 눌러 주세요.',
  // 거울 꺼짐(④) 뒤에는 안 옴 — 시트에서 '지금 값'을 읽을 때만 나던 값
  bad_header: "시트 ‘품목항목’ 표 모양이 바뀌었어요 — 지금 적혀 있는 값을 못 봐요. 개발 담당에게 알려 주세요.",
  invalid: '값이 맞지 않아 아무것도 저장하지 않았어요. 창을 닫고 다시 열어 주세요.',
  // 거울 꺼짐(④) 뒤에는 안 옴 — 아래 둘도 시트 읽기에서만 나던 값
  quota: '지금 구글시트가 바빠요(읽기 한도) — 1분쯤 뒤에 다시 열어 주세요.',
  sheet: '지금 적혀 있는 값을 읽지 못했어요 — 잠시 뒤 다시 해 주세요.',
  // ↓ 여기부터 여섯은 **시트에 쓰던 때(③ 전)만** 나던 값 — 지금은 안 옵니다(되돌릴 때를 위해 남겨 둠)
  duplicate: "시트 ‘품목항목’ 에 같은 모델 줄이 둘 이상이에요 — 품목항목 화면에서 정해 주세요.",
  similar: '시트에 글자만 조금 다른 같은 모델이 있어요 — 품목항목 화면에서 확인해 주세요.',
  has_value: '그 모델 줄에 이미 인치 값이 적혀 있어요 — 품목항목 화면에서 고쳐 주세요.',
  formula: '그 줄의 인치 칸이 수식이에요 — 품목항목 화면에서 확인해 주세요.',
  row_missing: '그 모델 줄을 찾지 못했어요. 창을 닫고 다시 열어 확인해 주세요.',
  cannot_fix: '앱이 넣은 줄이 아니라서 앱이 고칠 수 없어요.',
  uncertain: '저장됐는지 알 수 없어요. 창을 닫고 다시 열어 확인해 주세요.',
};

type Target = {
  model: string;
  category: ItemCatalogCategory;
  maker: string;
  assetId: string;
  suggestInch: number | null;
  total: number;
};

// ───────── 등록 창 ─────────

function RegisterDialog({ target, onClose, onDone }: { target: Target; onClose: () => void; onDone: (key: string) => void }) {
  const [load, setLoad] = useState<LoadItemCatalogResult | null>(null);
  const [inchText, setInchText] = useState('');
  const [maker, setMaker] = useState(target.maker);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RegisterInchResult | null>(null);

  useEffect(() => {
    let alive = true;
    loadItemCatalogFor({ model: target.model, category: target.category })
      .then((r) => alive && setLoad(r))
      .catch(() => alive && setLoad({ ok: false, code: 'sheet', message: '' }));
    return () => {
      alive = false;
    };
  }, [target.model, target.category]);

  const done = Boolean(result?.ok);
  const view = load && load.ok ? load.view : null;
  const writeOff = load && load.ok && !load.writeEnabled;
  // ④ 거울을 끊으면 `view` 가 **시트 '품목항목' 이 아니라 앱 사전**입니다 → 글에서 "시트"라고 말하면 거짓이고,
  //   앱 사전 줄은 `rowNumber` 가 0 이라 "줄 n" 을 쓰면 안 됩니다.
  const mirrorOff = Boolean(load && load.ok && load.mirrorOff);
  const headerBad = Boolean(view?.headerError);
  const suggest = view?.suggestInch ?? target.suggestInch;

  // 모델명 앞뒤에 빈칸이 있으면 서버가 `checkModelName` 으로 **등록을 거절**합니다(bad_model).
  // 시트 인치 수식(MATCH, 정확 일치)이 빈칸까지 가려서 생긴 규칙이고, 시트 사본이 아직 같이 도는 동안은 그대로 둡니다
  // (2026-12-17 실제로 겪음: 앞 빈칸 한 칸 때문에 그 기기만 영영 안 채워졌음).
  const modelHasEdgeSpace = target.model !== target.model.trim();

  // 그 모델 줄 상태 — 새 줄 / 빈 인치 칸 채우기 / 이미 값 있음 / 줄 둘 이상 / 글자만 다른 줄
  let rowNote = '';
  let canWrite = true;
  let fillRow: number | null = null;
  if (view) {
    if (view.rows.length > 1) {
      rowNote = mirrorOff
        ? '모델 사전에 같은 모델 줄이 둘 이상이에요 — 어느 줄이 맞는지는 품목항목 화면에서 정해 주세요.'
        : "시트 ‘품목항목’ 에 같은 모델 줄이 둘 이상이에요 — 어느 줄이 맞는지는 품목항목 화면에서 정해 주세요.";
      canWrite = false;
    } else if (view.rows.length === 0 && view.similar.length > 0) {
      const s = view.similar[0];
      rowNote = mirrorOff
        ? `모델 사전에 글자만 조금 다른 같은 모델(${s.model.trim() || s.model})이 있어요 — 품목항목 화면에서 확인해 주세요.`
        : `시트에 글자만 조금 다른 같은 모델(줄 ${s.rowNumber})이 있어요 — 품목항목 화면에서 확인해 주세요.`;
      canWrite = false;
    } else if (view.rows.length === 1) {
      const r = view.rows[0];
      if (r.inchFormula) {
        // 앱 사전 줄은 수식이 없어 이 갈래는 거울이 켜진 동안만 납니다
        rowNote = '시트 그 줄의 인치 칸이 수식이에요 — 품목항목 화면에서 확인해 주세요.';
        canWrite = false;
      } else if (r.inchText.trim() !== '') {
        rowNote = mirrorOff
          ? `모델 사전에 이미 인치(${r.inchText})가 적혀 있어요 — 여기서 넣을 게 없어요. 바꾸려면 품목항목 화면에서 고쳐 주세요.`
          : `시트에 이미 인치(${r.inchText})가 적혀 있어요 — 여기서 넣을 게 없어요. 바꾸려면 품목항목 화면에서 고쳐 주세요.`;
        canWrite = false;
      } else if (mirrorOff) {
        // 앱 사전에 줄은 있는데 인치가 비었다 = `state:'off'`(이 모델은 인치 없음)로 정해 둔 줄.
        // 그대로 [등록]하면 서버가 'exists' 로 거절하므로 미리 막고 고치는 길을 알려 줍니다.
        rowNote = '모델 사전에 이 모델 줄이 있는데 「인치 없음」으로 정해져 있어요 — 바꾸려면 품목항목 화면에서 고쳐 주세요.';
        canWrite = false;
      } else {
        fillRow = r.rowNumber;
      }
    }
  }

  const parsed = checkInch(inchText);
  // 앱 사전 한 줄에 들어갈 값 — 적는 분·까닭은 서버가 붙입니다(미리 보기 아래 한 줄로 알려 줌)
  const preview = parsed.ok
    ? { item: target.category, maker: maker.trim(), inch: formatInch(parsed.inch), model: target.model }
    : null;

  const disabled = busy || done || !load || !load.ok || writeOff || headerBad || !canWrite || !parsed.ok;

  async function submit() {
    if (disabled) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await registerModelInch({
        model: target.model,
        category: target.category,
        maker,
        inch: inchText.trim(),
        assetId: target.assetId,
      });
      setResult(r);
      if (r.ok) onDone(`${target.category}\u0000${target.model.toLowerCase()}`);
    } catch {
      setResult({ ok: false, code: 'uncertain', message: '' });
    } finally {
      setBusy(false);
    }
  }

  const node = (
    <div className="modal-overlay open si-overlay" onClick={(e) => { e.stopPropagation(); if (!busy) onClose(); }}>
      <div className="modal si-modal" role="dialog" aria-label="인치 넣기" onClick={(e) => e.stopPropagation()}>
        <h2>📐 인치 넣기</h2>
        <div className="sub">
          인치는 기기 줄에 적는 값이 아니라, 모델 이름으로 <b>모델 사전</b>에서 찾아오는 값이에요. 그래서 기기를 고치는 게 아니라 <b>앱 사전</b>에 모델 한 줄을 넣는 일이에요(구글시트에는 안 적어요).
        </div>

        <div className="si-kv">
          <div>
            <span>모델명</span>
            <b>{target.model}</b>
          </div>
          <div>
            <span>품목</span>
            <b>{target.category}</b>
          </div>
          <div className="si-maker">
            <span>제조사</span>
            <input value={maker} onChange={(e) => setMaker(e.target.value)} disabled={busy || done} maxLength={40} placeholder="모르면 비워 두세요" />
          </div>
        </div>

        {!load && <div className="si-note">지금 적혀 있는 값을 읽는 중이에요…</div>}
        {load && !load.ok && (
          <div className={load.code === 'quota' ? 'si-note si-warn' : 'si-note si-bad'}>{CODE_TEXT[load.code]}</div>
        )}
        {headerBad && (
          <div className="si-note si-bad">시트 ‘품목항목’ 표 모양이 바뀌었어요 — 지금 적혀 있는 값을 못 봐요. 개발 담당에게 알려 주세요.</div>
        )}
        {writeOff && <div className="si-note si-off">지금은 인치 등록이 꺼져 있어요. 보기만 돼요.</div>}
        {rowNote && <div className="si-note si-warn">{rowNote}</div>}
        {modelHasEdgeSpace && (
          <div className="si-note si-bad">
            <b>이 기기들은 모델명 앞뒤에 빈칸이 있어요.</b> 이대로는 <b>등록할 수 없어요.</b> 먼저 그 기기
            <b> 수정</b> 창을 열어 모델명 앞뒤 빈칸을 지우고 저장한 뒤 다시 해 주세요.
          </div>
        )}
        {fillRow !== null && !rowNote && (
          <div className="si-note">
            시트 ‘품목항목’ 에 이 모델 줄(줄 {fillRow})이 있고 인치 칸만 비어 있어요 — 앱 사전에 넣어도 <b>시트 줄은 그대로</b>예요.
            기기 화면크기에 ‘인치’ 만 남아 있는 기기는 바로 안 바뀔 수 있어요.
          </div>
        )}

        <div className="si-label">인치 고르기</div>
        <div className="si-chips">
          {CHIPS[target.category].map((c) => (
            <button
              key={c}
              type="button"
              className={`si-chip${inchText === String(c) ? ' on' : ''}`}
              disabled={busy || done}
              onClick={() => setInchText(String(c))}
            >
              {c}
              {suggest === c ? <em>추천</em> : null}
            </button>
          ))}
          {suggest !== null && !CHIPS[target.category].includes(suggest) && (
            <button
              type="button"
              className={`si-chip${inchText === String(suggest) ? ' on' : ''}`}
              disabled={busy || done}
              onClick={() => setInchText(String(suggest))}
            >
              {formatInch(suggest)}
              <em>추천</em>
            </button>
          )}
          <input
            className="si-inch-input"
            inputMode="decimal"
            value={inchText}
            disabled={busy || done}
            onChange={(e) => setInchText(e.target.value)}
            placeholder="직접 입력"
            aria-label="인치 직접 입력"
          />
        </div>
        {suggest !== null && <div className="si-hint">모델 이름으로 보면 {formatInch(suggest)}인치일 수 있어요(추천은 참고만 — 직접 눌러야 들어가요).</div>}
        {inchText.trim() !== '' && !parsed.ok && <div className="si-hint si-hint-bad">{CODE_TEXT.bad_inch}</div>}

        <div className="si-label">앱 사전에 적을 값 미리 보기</div>
        {preview ? (
          <>
            <table className="si-preview">
              <tbody>
                <tr><th>품목</th><td>{preview.item}</td></tr>
                <tr><th>제조사</th><td>{preview.maker || '(비움)'}</td></tr>
                <tr><th>인치</th><td>{preview.inch}</td></tr>
                <tr><th>모델명</th><td>{preview.model}</td></tr>
              </tbody>
            </table>
            <div className="si-hint">적는 분과 까닭(이 화면에서 등록 · 보기 자산번호)은 앱 사전에 저절로 남아요.</div>
          </>
        ) : (
          <div className="si-hint">인치를 고르면 여기에 앱 사전에 적힐 값이 보여요.</div>
        )}

        <div className="si-warnbox">
          이 모델의 <b>모든 기기</b>(지금 {target.total}대 + 앞으로 들어올 기기) 인치가 바뀌어요.
          {target.category === '모니터' ? ' 모니터는 사양 칸과 재고 구분 글자도 같이 바뀌어요.' : ''} 되돌리려면 <b>품목항목</b> 화면에서 그 줄을 고쳐 주세요.
        </div>

        {result && result.ok && (
          <div className="si-note si-good">
            <b>앱 사전에 넣었어요</b>(인치 {result.inch}). 기기 목록에 보이려면 <b>🔄 다시 읽기</b> 를 눌러 주세요.
            {result.device && result.device.found && !result.device.tabsFailed && (
              <div>
                기기 {result.device.assetId}:{' '}
                {result.device.screen && result.device.screen !== '-'
                  ? `${result.device.screen} 로 보여요`
                  : '아직 인치가 안 보여요 — 그 기기 화면크기 칸에 다른 글자가 남아 있거나 모델명 글자가 달라서일 수 있어요.'}
              </div>
            )}
          </div>
        )}
        {result && !result.ok && (
          <div className={result.code === 'uncertain' ? 'si-note si-warn' : result.code === 'quota' ? 'si-note si-warn' : 'si-note si-bad'}>
            {CODE_TEXT[result.code]}
          </div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {done ? '닫기' : '취소'}
          </button>
          {!done && (
            <button type="button" className="btn btn-primary" onClick={submit} disabled={disabled}>
              {busy ? '넣는 중…' : '등록할게요'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? null : createPortal(node, document.body);
}

// ───────── 뒷받침: 수정 창 안내 ─────────

/** 기기 수정 창 화면크기 줄 아래 한 줄 — 누르면 그 모델 창을 바로 엶 */
export function ScreenInchHint({ category, model, brand, assetId, screen }: { category: string; model: string; brand: string; assetId: string; screen: string }) {
  const [open, setOpen] = useState(false);
  const isTarget = (category === '노트북' || category === '모니터') && inchLabel(screen) === '';
  if (!isTarget) return null;
  const m = model.trim();
  const target: Target | null =
    m !== '' && (category === '노트북' || category === '모니터')
      ? { model, category, maker: brand.trim(), assetId, suggestInch: null, total: 1 }
      : null;
  return (
    <div className="si-modal-hint">
      인치는 모델 이름으로 자동으로 채워져요 — <b>✎ 인치 적기</b> 에서 모델을 등록하면 생겨요.
      {target ? (
        <>
          {' '}
          <button type="button" className="si-link" onClick={() => setOpen(true)}>
            이 모델 인치 넣기
          </button>
          {open && <RegisterDialog target={target} onClose={() => setOpen(false)} onDone={() => undefined} />}
        </>
      ) : (
        ' (먼저 모델명을 적어 주세요)'
      )}
    </div>
  );
}

// ───────── 띠 + 목록 ─────────

export default function ScreenInchFix({ items }: { items: Asset[] }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [doneKeys, setDoneKeys] = useState<Set<string>>(() => new Set());

  const rows = useMemo(
    () => pickScreenFixRows(items, { inchLabel, internalStockStatuses: INTERNAL_STOCK_STATUSES }),
    [items],
  );
  const { totals, groups, noModel } = rows;
  if (totals.devices + totals.noModel === 0) return null;

  const doneKeyOf = (g: ScreenFixGroup) => `${g.category}\u0000${g.model.toLowerCase()}`;

  return (
    <div className="panel si-strip">
      <div className="si-strip-head">
        <div className="si-strip-text">
          📐 인치를 모르는 기기 <b>{totals.devices + totals.noModel}대</b>
          {totals.models > 0 && <> · 모델 <b>{totals.models}종</b></>}
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? '접기' : '✎ 인치 적기'}
        </button>
        <Link href="/model-catalog" className="btn btn-ghost">품목항목 전체 보기 →</Link>
      </div>

      {open && (
        <div className="si-body">
          <div className="si-lead">
            인치는 모델 이름으로 <b>모델 사전</b>에서 찾아오는 값이라, 사전에 모델이 없으면 계속 빈칸이에요. 모델 하나에 인치를 넣으면 그 모델 기기 전부가 한 번에 채워져요(구글시트에는 안 적어요).
          </div>
          {groups.length > 0 && (
            <table className="si-table m-cards">
              <thead>
                <tr>
                  <th data-m="title">모델명</th>
                  <th data-m="badge">상태</th>
                  <th data-m="inline">제조사</th>
                  <th data-m="inline">품목</th>
                  <th data-m="inline">기기</th>
                  <th data-m="sub">보기 자산번호</th>
                  <th data-m="actions">인치</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const done = doneKeys.has(doneKeyOf(g));
                  return (
                    <tr key={g.key}>
                      <td>
                        {g.model.trim() || g.model}
                        {g.model !== g.model.trim() && (
                          <div className="si-mismatch">모델명 앞뒤에 빈칸이 있어요 — 이대로는 등록할 수 없어요. 기기 수정 창에서 빈칸을 지워 주세요</div>
                        )}
                        {g.mismatch > 0 && (
                          <div className="si-mismatch">
                            모델명 글자가 조금 다른 기기 {g.mismatch}대 — 띄어쓰기·대소문자 차이는 앱 사전이 가려 주지만, 그래도 안 채워지면 모델명을 맞춰 주세요
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`si-tag ${g.state === 'empty_inch' ? 'si-tag-warn' : 'si-tag-muted'}`}>{done ? '넣었어요' : STATE_LABEL[g.state]}</span>
                      </td>
                      <td>{g.maker || '-'}</td>
                      <td>{g.category}</td>
                      <td>{g.total}대</td>
                      <td>{g.samples[0] ?? '-'}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost si-btn"
                          onClick={() =>
                            setTarget({
                              model: g.model,
                              category: g.category,
                              maker: g.maker,
                              assetId: g.assetId,
                              suggestInch: g.suggestInch,
                              total: g.total,
                            })
                          }
                        >
                          인치 넣기
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {noModel.length > 0 && (
            <div className="si-nomodel">
              <span className="si-tag si-tag-muted">모델명 없음</span> 모델명이 비어 있는 기기 {noModel.length}대 — 먼저 기기 모델명을 적어 주세요(기기 수정 창).
              <div className="si-nomodel-ids">
                {noModel.slice(0, 8).map((n) => n.assetId).join(' · ')}
                {noModel.length > 8 ? ` 외 ${noModel.length - 8}대` : ''}
              </div>
            </div>
          )}
          <div className="si-after">넣은 뒤 기기 목록에 보이려면 <b>🔄 다시 읽기</b> 를 눌러 주세요(담기를 기다릴 것 없어요).</div>
        </div>
      )}

      {target && (
        <RegisterDialog
          target={target}
          onClose={() => setTarget(null)}
          onDone={(k) => setDoneKeys((s) => new Set(s).add(k))}
        />
      )}
    </div>
  );
}
