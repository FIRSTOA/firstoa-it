'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadModelDictRows, saveModelDict } from '@/app/model-catalog/dictActions';
import type { ModelDictRow } from '@/lib/inventory/assetStore';
import {
  INCH_BAD_MESSAGE,
  ITEM_CATALOG_CATEGORIES,
  catalogModelKey,
  checkInch,
  formatInch,
  isItemCatalogCategory,
} from '@/lib/inventory/itemCatalog';
import { MODEL_DICT_WHY_MAX } from '@/lib/inventory/itemCatalogConfig';
import './modelCatalog.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 모델 사전 고치기·새 모델 넣기 창 — 설계 docs/tasks/2026-12-18-item-catalog-app-source.md §5-1(③단계).
 * 값은 **앱 DB `it_model_dict` 한 표**에만 들어갑니다(구글시트 호출 0 · 다른 표 변경 0).
 * [저장]은 **늘 눌리고**, 덜 적은 칸이 있으면 단추 바로 위에 까닭 한 줄(저장소 관례 — OpsDrawer note 와 같은 생각).
 * 폴링 0. 폭 가정: PC 창 520px(1920·1280 둘 다 들어감) · 핸드폰은 여는 단추를 숨겨 창이 안 열림(그래도 100% 폭).
 */

const BY_KEY = 'it_model_dict_by';
const MAKER_MAX = 100;
const MODEL_MAX = 200;

/** 창을 열 때 미리 채울 값(목록 줄에서 가져온 것) */
export type ModelDictSeed = {
  model: string;
  item: string;
  maker: string;
  /** 시트 사본의 인치 글자(숫자일 때만) */
  inch: string;
  /** 겹친 모델에서 고른 '품목항목' 시트 줄 번호(근거) — 없으면 null */
  decidedFrom: number | null;
};

type Props = {
  /** '+ 새 모델' 이면 true — 모델명을 직접 적습니다 */
  isNew: boolean;
  /** 이미 앱에서 정한 줄(없으면 이 모델을 처음 적는 것) */
  appRow: ModelDictRow | null;
  seed: ModelDictSeed;
  onClose: () => void;
  onSaved: (row: ModelDictRow) => void;
};

function inchTextOf(row: ModelDictRow | null, seed: string): string {
  if (!row) return seed;
  return row.inch != null ? formatInch(row.inch) : '';
}

function itemOf(row: ModelDictRow | null, seed: string): string {
  if (row && isItemCatalogCategory(row.item)) return row.item;
  if (isItemCatalogCategory(seed)) return seed;
  return ITEM_CATALOG_CATEGORIES[0];
}

/** 지금 저장된 값 한 줄 — 누가 고쳤는지까지(이 표에 든 것 그대로) */
function rowLine(r: ModelDictRow): string {
  const inch = r.state === 'off' ? '인치 없음' : r.inch != null ? `${formatInch(r.inch)}인치` : '(인치 비었음)';
  const who = r.updatedBy ? ` · ${r.updatedBy}` : '';
  return `${r.item} · ${inch}${r.maker ? ` · ${r.maker}` : ''}${who}`;
}

export default function ModelDictDialog({ isNew, appRow, seed, onClose, onSaved }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  /** 지금 저장돼 있는 앱 줄 — 충돌(changed·exists) 때 다시 읽어 갈아 끼웁니다 */
  const [cur, setCur] = useState<ModelDictRow | null>(appRow);
  const [model, setModel] = useState(appRow?.modelRaw ?? seed.model);
  const [item, setItem] = useState<string>(itemOf(appRow, seed.item));
  const [inch, setInch] = useState(inchTextOf(appRow, seed.inch));
  const [maker, setMaker] = useState(appRow?.maker ?? seed.maker);
  const [off, setOff] = useState(appRow?.state === 'off');
  const [why, setWhy] = useState('');
  const [by, setBy] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [warn, setWarn] = useState('');
  const [done, setDone] = useState<ModelDictRow | null>(null);
  const modelBox = useRef<HTMLInputElement>(null);

  // 쓰는 분 이름 기억(로그인 이름이 있으면 서버가 그것을 씁니다)
  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 빈 칸 */
    }
  }, []);
  useEffect(() => {
    if (isNew) modelBox.current?.focus();
  }, [isNew]);

  const modelClean = model.trim();
  const byClean = by.trim().slice(0, 50);
  const whyClean = why.trim();
  const inchCheck = off ? null : checkInch(inch);
  // 설계 §4-3 5) — '인치 없음'으로 끄거나 **남이 정한 줄**을 고칠 때는 까닭을 받습니다(그 밖에는 안 적어도 됨)
  const whyNeeded = off || (cur !== null && cur.updatedBy !== '' && cur.updatedBy !== byClean);

  const note =
    modelClean === ''
      ? '모델명을 적어 주세요.'
      : catalogModelKey(modelClean) === ''
        ? '모델명에 글자나 숫자가 있어야 해요.'
        : !isItemCatalogCategory(item)
          ? '품목을 골라 주세요(모니터·노트북).'
          : inchCheck && !inchCheck.ok
            ? INCH_BAD_MESSAGE[inchCheck.reason]
            : whyClean.length > MODEL_DICT_WHY_MAX
              ? `까닭은 ${MODEL_DICT_WHY_MAX}자까지 적을 수 있어요.`
              : byClean === ''
                ? '쓰는 분 이름을 적어 주세요(누가 정했는지 남겨요).'
                : whyNeeded && whyClean === ''
                  ? off
                    ? "'인치 없음'으로 정할 때는 까닭을 한 줄 적어 주세요."
                    : '다른 분이 정한 줄이에요 — 왜 고치는지 한 줄 적어 주세요.'
                  : '';

  /** 충돌 뒤 지금 저장된 값 다시 읽기 — 적던 값은 그대로 두고 비교만 보여 줍니다 */
  async function reload(kind: 'changed' | 'exists') {
    const key = catalogModelKey(modelClean);
    try {
      const r = await loadModelDictRows();
      if (r.ok) {
        const found = r.rows.find((x) => x.modelKey === key) ?? null;
        if (found) {
          setCur(found);
          setWarn(
            kind === 'exists'
              ? `이미 앱에 있는 모델이에요 — 지금 저장된 값은 「${rowLine(found)}」 예요. 적은 값이 맞으면 [저장]을 한 번 더 눌러 그 줄을 고쳐요.`
              : `그 사이 누가 고쳤어요 — 지금 저장된 값은 「${rowLine(found)}」 예요. 적은 값이 맞으면 [저장]을 한 번 더 눌러 주세요.`,
          );
          setMsg('');
          return;
        }
      }
      setMsg('지금 저장된 값을 다시 읽지 못했어요 — 창을 닫고 🔄 다시 읽기를 눌러 주세요.');
    } catch {
      setMsg('지금 저장된 값을 다시 읽지 못했어요 — 창을 닫고 🔄 다시 읽기를 눌러 주세요.');
    }
  }

  async function submit() {
    setTried(true);
    if (note || busy) return; // 까닭은 단추 바로 위에 이미 보입니다
    setBusy(true);
    setMsg('');
    try {
      window.localStorage.setItem(BY_KEY, byClean);
    } catch {
      /* 기억 못 해도 저장은 진행 */
    }
    try {
      const r = await saveModelDict({
        model: modelClean,
        item,
        inch,
        maker: maker.trim().slice(0, MAKER_MAX),
        state: off ? 'off' : 'use',
        why: whyClean,
        decidedFrom: seed.decidedFrom,
        by: byClean,
        seenUpdatedAt: cur?.updatedAt ?? '',
      });
      if (r.ok) {
        onSaved(r.row);
        setCur(r.row);
        setWarn('');
        setDone(r.row);
      } else if (r.code === 'changed' || r.code === 'exists') {
        await reload(r.code);
      } else {
        setMsg(r.message);
      }
    } catch {
      setMsg('서버에 닿지 못했어요 — 적은 값을 그대로 두고 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  function again() {
    setDone(null);
    setCur(null);
    setModel('');
    setInch('');
    setMaker('');
    setWhy('');
    setOff(false);
    setTried(false);
    setWarn('');
    setMsg('');
    window.setTimeout(() => modelBox.current?.focus(), 0);
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  if (!mounted) return null;

  return createPortal(
    <div
      className="modal-overlay open spec-dialog-overlay mcd-overlay"
      {...overlay}
    >
      <div className="modal mcd-modal" role="dialog" aria-label={isNew ? '새 모델 넣기' : '모델 인치 고치기'}>
        <h2>{isNew ? '➕ 새 모델 넣기' : '✎ 모델 인치 고치기'}</h2>
        <div className="mcd-lead">
          여기서 정한 값은 <b>앱에만</b> 저장돼요(구글시트에는 안 써요). 앱 값이 시트 사본을 이겨서, 이 모델 기기 중{' '}
          <b>인치가 비어 있는 기기는 바로 채워지고, 이미 인치가 적힌 기기는 그대로예요.</b>
        </div>

        {done ? (
          <>
            <div className="mcd-note mcd-good">
              ✅ 저장했어요 — {done.modelRaw}
              <div className="mcd-sub">{rowLine(done)}</div>
            </div>
            <div className="mcd-note">
              기기 화면에 보이려면 그 화면에서 <b>🔄 다시 읽기</b>를 한 번 눌러 주세요.
            </div>
            <div className="modal-footer">
              {isNew ? (
                <button type="button" className="btn btn-ghost" onClick={again}>
                  또 넣기
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="mcd-label" htmlFor="mcd-model">
              모델명
            </label>
            {isNew ? (
              <input
                id="mcd-model"
                ref={modelBox}
                className="mcd-input"
                value={model}
                disabled={busy}
                maxLength={MODEL_MAX}
                placeholder="예: 24F390"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setModel(e.target.value)}
              />
            ) : (
              <div className="mcd-fixed">{modelClean === '' ? '(모델명 없음)' : modelClean}</div>
            )}
            {seed.decidedFrom != null && !isNew ? (
              <div className="mcd-hint">품목항목 {seed.decidedFrom}번째 줄 값으로 채웠어요.</div>
            ) : null}
            {cur ? <div className="mcd-hint">지금 앱에 저장된 값: {rowLine(cur)}</div> : null}

            <label className="mcd-label" htmlFor="mcd-item">
              품목
            </label>
            <select
              id="mcd-item"
              className="mcd-input"
              value={item}
              disabled={busy}
              onChange={(e) => setItem(e.target.value)}
            >
              {ITEM_CATALOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <label className="mcd-label" htmlFor="mcd-inch">
              인치
            </label>
            <input
              id="mcd-inch"
              className="mcd-input"
              value={inch}
              disabled={busy || off}
              inputMode="decimal"
              maxLength={6}
              placeholder="예: 24 · 23.8"
              autoComplete="off"
              onChange={(e) => setInch(e.target.value)}
            />
            <label className="mcd-check">
              <input type="checkbox" checked={off} disabled={busy} onChange={(e) => setOff(e.target.checked)} />
              <span>이 모델은 인치 없음 (화면크기를 비워 둬요)</span>
            </label>

            <label className="mcd-label" htmlFor="mcd-maker">
              제조사 (안 적어도 돼요)
            </label>
            <input
              id="mcd-maker"
              className="mcd-input"
              value={maker}
              disabled={busy}
              maxLength={MAKER_MAX}
              placeholder="예: LG전자"
              autoComplete="off"
              onChange={(e) => setMaker(e.target.value)}
            />

            <label className="mcd-label" htmlFor="mcd-why">
              까닭 한 줄 (왜 이렇게 정했나요){whyNeeded ? '' : ' — 안 적어도 돼요'}
            </label>
            <input
              id="mcd-why"
              className="mcd-input"
              value={why}
              disabled={busy}
              maxLength={MODEL_DICT_WHY_MAX}
              placeholder="예: 제품 뒷면 라벨을 보고 정함"
              autoComplete="off"
              onChange={(e) => setWhy(e.target.value)}
            />

            <label className="mcd-label" htmlFor="mcd-by">
              쓰는 분 이름
            </label>
            <input
              id="mcd-by"
              className="mcd-input"
              value={by}
              disabled={busy}
              maxLength={50}
              placeholder="이름 (꼭 적어 주세요)"
              autoComplete="off"
              onChange={(e) => setBy(e.target.value)}
            />

            {warn ? (
              <div className="mcd-note mcd-warn" role="alert">
                {warn}
              </div>
            ) : null}
            {msg ? (
              <div className="mcd-note mcd-bad" role="alert">
                {msg}
              </div>
            ) : null}
            {note ? (
              <div className={`mcd-need${tried ? ' on' : ''}`} role={tried ? 'alert' : 'status'}>
                {note}
              </div>
            ) : null}

            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
                취소
              </button>
              <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
                {busy ? '저장하는 중…' : '저장'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
