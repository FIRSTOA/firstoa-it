'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { lookupRentalAsset } from '@/app/actions';
import { upsertAssetPurchaseInfo } from '@/app/billing/actions';
import type { DataSource } from '@/lib/dataSource';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { BRAND_MAX, BRANDS, CATEGORIES, SPECS, STATUSES, type Asset } from '@/lib/types';
import { inventoryMoveToDb } from '@/lib/inventory/config';
import CategoryMoveConfirm from './inventory/CategoryMoveConfirm';
import './inventory/categoryMove.css';
import { ScreenInchHint } from './inventory/ScreenInchFix';
import SpecSlotsEditor, { type SpecEditorResult } from './inventory/SpecSlotsEditor';
import { useOverlayClose } from '@/lib/useOverlayClose';

const BLANK: Asset = {
  assetId: '',
  category: '노트북',
  brand: '삼성',
  model: '',
  cpu: '',
  spec: '사무용',
  specLabel: '',
  cpuType: '',
  gubunCode: '',
  subItem: '',
  ram: '',
  storage: '',
  screen: '',
  location: '',
  status: '상품화준비중',
  history: '',
  isNew: false,
  malicious: false,
  serialNo: '',
  vendor: '',
  purchasePrice: '',
  clientName: '',
  endDate: '',
  overhaulDate: '',
  manager: '',
  os: '',
  motherboard: '',
  gpu: '',
  power: '',
  caseName: '',
  usageClass: '',
};

type RentalLookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'found'; specHint: string }
  | { status: 'not-found' };

type Props = {
  open: boolean;
  editing: Asset | null;
  pending: boolean;
  dataSource: DataSource;
  /** 지금 IT재고에 있는 브랜드(많은 순) — 브랜드 칸 추천에 기본 목록과 함께 보여 줌. 없으면 기본 목록만 */
  knownBrands?: string[];
  onClose: () => void;
  onSave: (asset: Asset) => void;
};

export default function AssetModal({ open, editing, pending, dataSource, knownBrands, onClose, onSave }: Props) {
  const [form, setForm] = useState<Asset>(BLANK);
  const [brandError, setBrandError] = useState('');
  // 브랜드 추천 = 기본 목록 + 지금 IT재고에 있는 브랜드(겹치면 한 번). 목록에 없는 브랜드도 직접 적을 수 있음
  const brandOptions = Array.from(new Set([...BRANDS, ...(knownBrands ?? [])].map((b) => b.trim()).filter(Boolean)));
  const [rentalLookup, setRentalLookup] = useState<RentalLookupState>({ status: 'idle' });
  const [specEdit, setSpecEdit] = useState<SpecEditorResult | null>(null);
  const [specError, setSpecError] = useState('');
  const [moveAsk, setMoveAsk] = useState<Asset | null>(null);

  // 사양 칸 편집기: 구글시트 모드의 노트북·데스크탑만(수정은 원래 품목이 그 둘일 때만 — 모니터 글을 노트북 사양 칸으로 옮기지 않게)
  const sheetsMode = dataSource === 'sheets';
  const isPcCategory = (c: string) => c === '노트북' || c === '데스크탑';
  const specEditable =
    sheetsMode && isPcCategory(form.category) && (editing ? isPcCategory(editing.category) : true);

  // 모달을 열 때마다 수정 대상(또는 빈 값)으로 폼을 다시 채웁니다.
  // 창을 연 순간의 값 — 사람이 뭔가 적었는지(dirty) 보려고 담아 둠(2026-12-29)
  const openedSnap = useRef('');

  useEffect(() => {
    if (open) {
      const next = editing ?? BLANK;
      setForm(next);
      setRentalLookup({ status: 'idle' });
      setSpecEdit(null);
      setSpecError('');
      setMoveAsk(null);
      openedSnap.current = JSON.stringify(next);
    }
  }, [open, editing]);

  const set = <K extends keyof Asset>(key: K, value: Asset[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // 구글시트 소스일 때는 "상태"가 별도 컬럼이 아니라 위치값에서 파생되므로,
  // 위치를 입력하는 대로 실시간으로 예상 상태를 미리 보여줍니다 (저장은 안 함).
  const derivedStatus = useMemo(
    () => parseLocationStatus_(form.location, form.category, form.history).status,
    [form.location, form.category, form.history],
  );

  // 신규 등록 시 자산번호를 입력하고 다른 칸으로 넘어가면 임대리스트(구글시트)에서
  // 모델명/시리얼을 찾아 자동으로 채워줍니다. 수정 모드에서는 자산번호가 잠겨 있어 동작하지 않습니다.
  async function handleAssetIdBlur() {
    if (editing) return;
    const assetId = form.assetId.trim();
    if (!assetId) {
      setRentalLookup({ status: 'idle' });
      return;
    }
    setRentalLookup({ status: 'loading' });
    const result = await lookupRentalAsset(assetId);
    if (!result.found) {
      setRentalLookup({ status: 'not-found' });
      return;
    }
    setForm((prev) => ({
      ...prev,
      model: result.model || prev.model,
      serialNo: result.serialNo || prev.serialNo,
    }));
    setRentalLookup({ status: 'found', specHint: result.specHint ?? '' });
  }

  function handleSave() {
    const assetId = form.assetId.trim();
    const brand = form.brand.trim();
    if (!brand) {
      setBrandError('브랜드를 적어 주세요(목록에 없으면 직접 적어도 돼요).');
      return;
    }
    setBrandError('');
    // 사양 칸 편집기(노트북·데스크탑) — 오류가 있으면 저장 안 함
    if (specEditable && specEdit?.error) {
      setSpecError(specEdit.error);
      return;
    }
    setSpecError('');
    const specLabel = specEditable && specEdit ? specEdit.label : form.specLabel;
    // 구매단가/구입처는 구글시트(buildRowArray)가 아니라 별도 Supabase 오버레이에
    // 저장됩니다 — 공유 스프레드시트에 금액을 쓰는 걸 피하고, 그 컬럼 자체가 없는
    // 품목(예: 노트북)도 동일하게 다루기 위함입니다. 본 저장(onSave)을 막지 않는
    // best-effort 호출입니다(실패해도 자산 저장 자체는 그대로 진행).
    const payload: Asset = {
      ...form,
      specLabel,
      assetId,
      brand,
      model: form.model.trim(),
      ram: form.ram.trim(),
      storage: form.storage.trim(),
      screen: form.screen.trim() || '-',
      location: form.location.trim(),
      history: form.history.trim(),
      serialNo: form.serialNo.trim(),
    };
    // 품목 바꾸기가 앱 DB 로 켜져 있을 때만, 저장 전에 확인(꺼져 있으면 예전 그대로 — 서버가 안내를 돌려줌)
    if (editing && editing.category !== form.category && inventoryMoveToDb(editing.category, form.category)) {
      setMoveAsk(payload);
      return;
    }
    commitSave(payload);
  }

  function commitSave(payload: Asset) {
    const vendor = (form.vendor ?? '').trim();
    const purchasePrice = (form.purchasePrice ?? '').trim();
    if (payload.assetId && (vendor || purchasePrice)) {
      void upsertAssetPurchaseInfo(payload.assetId, vendor, purchasePrice);
    }
    onSave(payload);
  }

  /**
   * 글자를 끌어 고르다 손을 창 밖에서 떼도, 다른 창(엑셀)에서 복사하고 돌아와 브라우저 창을
   * 다시 누르는 클릭이 어두운 곳에 떨어져도 안 닫히게(2026-12-29 신고 "시리얼 고치려면 자꾸 닫혀").
   * 적던 값이 있으면 바깥 클릭을 무시 — 닫으려면 창 아래 `취소`.
   */
  // ★ specEdit.changed 를 그대로 쓰면 안 됨 — 사양 칸이 전부 빈 새 등록 창에서 편집기가 마운트되는
  //   것만으로 changed=true 가 되어(label 이 '//////') 창을 열자마자 못 닫게 됨(2026-12-29 검사실).
  //   창을 열 때 값(before)과 견줌 — 사양을 지운 경우도 잡힘.
  const blankLabel = (x: string) => x.replace(/\//g, '').trim() === '';
  const specNow = specEdit?.label ?? '';
  const specBefore = editing?.specLabel ?? '';
  const specChanged = specEdit ? (blankLabel(specNow) ? !blankLabel(specBefore) : specNow !== specBefore) : false;
  const dirty = JSON.stringify(form) !== openedSnap.current || specChanged;
  const overlay = useOverlayClose(() => {
    if (!pending && !dirty) {
      onClose();
    }
  });

  return (
    <div
      className={`modal-overlay${open ? ' open' : ''}`}
      {...overlay}
    >
      <div className="modal">
        <h2>{editing ? '자산 수정' : '재고입력'}</h2>
        <div className="sub">신규 자산을 등록하면 목록과 통계에 바로 반영돼요.</div>
        <div className="form-grid">
          <div className="form-field">
            <label>
              자산번호 <span className="required">*</span>
            </label>
            <input
              value={form.assetId}
              disabled={!!editing}
              onChange={(e) => set('assetId', e.target.value)}
              onBlur={handleAssetIdBlur}
              placeholder="예: P2400"
            />
            {!editing && rentalLookup.status !== 'idle' && (
              <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
                {rentalLookup.status === 'loading' && '임대리스트 조회 중…'}
                {rentalLookup.status === 'not-found' &&
                  '임대리스트에서 못 찾았어요 — 직접 입력해주세요.'}
                {rentalLookup.status === 'found' &&
                  `임대리스트에서 모델명/시리얼을 채웠어요.${
                    rentalLookup.specHint ? ` (${rentalLookup.specHint})` : ''
                  }`}
              </div>
            )}
          </div>
          <div className={`form-field${editing ? ' cmv-lockable' : ''}`}>
            <label>
              품목 <span className="required">*</span>
            </label>
            <select className="cmv-select" value={form.category} onChange={(e) => set('category', e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {editing && (
              <div className="cmv-lock">
                <div className="cmv-lock-value">{editing.category}</div>
                <div className="cmv-lock-note">품목 바꾸기는 PC 에서 해 주세요.</div>
              </div>
            )}
          </div>
          <div className="form-field">
            <label>
              브랜드 <span className="required">*</span>
            </label>
            {/* 고르기만 하던 칸 → 직접 적기 + 추천(조립PC·지금 재고에 있는 브랜드). 목록에 없는 기기를 열면 '삼성'으로 잘못 보이던 것도 없어짐 */}
            <input
              value={form.brand}
              list="asset-brand-options"
              maxLength={BRAND_MAX}
              autoComplete="off"
              placeholder="예: 삼성 · 조립PC · 목록에 없으면 직접"
              onChange={(e) => {
                set('brand', e.target.value);
                if (brandError) setBrandError('');
              }}
            />
            <datalist id="asset-brand-options">
              {brandOptions.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            {brandError && <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--red-600)' }}>{brandError}</div>}
          </div>
          <div className="form-field">
            <label>
              모델명 <span className="required">*</span>
            </label>
            <input
              value={form.model}
              onChange={(e) => set('model', e.target.value)}
              placeholder="예: EliteBook 840 G7"
            />
          </div>
          {sheetsMode ? (
            specEditable && (
              <div className="form-field full">
                <label>사양(PC라벨) — CPU / 세대 / RAM / SSD / HDD / 그래픽</label>
                <SpecSlotsEditor
                  key={`${editing?.assetId ?? 'new'}-${open ? 'open' : 'closed'}`}
                  before={editing?.specLabel ?? ''}
                  category={form.category}
                  sheetGubun={editing ? editing.gubunCode : undefined}
                  disabled={pending}
                  onChange={setSpecEdit}
                />
              </div>
            )
          ) : (
            <>
              <div className="form-field">
                <label>CPU종류</label>
                <input
                  value={form.cpu}
                  onChange={(e) => set('cpu', e.target.value)}
                  placeholder="예: i7-1165G7"
                />
              </div>
              <div className="form-field">
                <label>사양분류</label>
                <select value={form.spec} onChange={(e) => set('spec', e.target.value)}>
                  {/* 사양 분류는 PC 전용이라 모니터·빔·기타는 빈 값 — 목록에 없는 값이면 '-' 선택지를 앞에 둡니다 */}
                  {!(SPECS as readonly string[]).includes(form.spec) && <option value="">-</option>}
                  {SPECS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>RAM(GB)</label>
                <input value={form.ram} onChange={(e) => set('ram', e.target.value)} placeholder="예: 16" />
              </div>
              <div className="form-field">
                <label>저장용량(GB)</label>
                <input
                  value={form.storage}
                  onChange={(e) => set('storage', e.target.value)}
                  placeholder="예: 256"
                />
              </div>
            </>
          )}
          <div className="form-field">
            <label>화면크기</label>
            <input
              value={form.screen}
              onChange={(e) => set('screen', e.target.value)}
              placeholder="예: 15.6인치"
            />
            {sheetsMode && (form.category === '노트북' || form.category === '모니터') && (
              <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
                화면크기는 시트가 모델명으로 &apos;품목항목&apos; 탭에서 찾아 넣어요(앱에서 직접 못 바꿈).
              </div>
            )}
            {sheetsMode && <ScreenInchHint category={form.category} model={form.model} brand={form.brand} assetId={form.assetId} screen={form.screen} />}
          </div>
          <div className="form-field">
            <label>위치</label>
            <input
              value={form.location}
              onChange={(e) => set('location', e.target.value)}
              placeholder="예: J1"
            />
            {dataSource === 'sheets' && (
              <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
                예상 상태: {derivedStatus} (구글시트에는 상태 컬럼이 따로 없어서 위치값으로 자동
                계산돼요 — 저장되는 값 아님)
              </div>
            )}
          </div>
          {dataSource === 'supabase' && (
            <div className="form-field">
              <label>
                상태 <span className="required">*</span>
              </label>
              <select value={form.status} onChange={(e) => set('status', e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-field">
            <label>시리얼번호</label>
            <input
              value={form.serialNo}
              onChange={(e) => set('serialNo', e.target.value)}
              placeholder="예: 5CG0444MXO"
            />
          </div>
          <div className="form-field">
            <label>구입처</label>
            <input
              value={form.vendor}
              onChange={(e) => set('vendor', e.target.value)}
              placeholder="예: 다나와"
            />
          </div>
          <div className="form-field">
            <label>구매단가</label>
            <input
              value={form.purchasePrice}
              onChange={(e) => set('purchasePrice', e.target.value)}
              placeholder="예: 1200000"
            />
            <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
              VAT 별도(공급가) 기준으로 입력해주세요 — 원가회수율 계산 기준과 맞춰야 해요.
            </div>
          </div>
          <div className="form-field">
            <label>{dataSource === 'sheets' ? '이력(비고)' : '이력(건)'}</label>
            <input
              value={form.history}
              onChange={(e) => set('history', e.target.value)}
              placeholder={
                dataSource === 'sheets' ? '예: 26.05.06 고객사명 / 새기기' : '예: 1건 (없으면 비워두세요)'
              }
            />
          </div>
          <div className="form-field full toggle-row">
            <label className="toggle">
              <input
                type="checkbox"
                checked={form.isNew}
                onChange={(e) => set('isNew', e.target.checked)}
              />{' '}
              새기기
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={form.malicious}
                onChange={(e) => set('malicious', e.target.checked)}
              />{' '}
              악성(불량)
            </label>
          </div>
        </div>
        {specError && (
          <div style={{ fontSize: '12px', color: 'var(--red-600)', marginTop: '8px' }} role="alert">
            {specError}
          </div>
        )}
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={pending}>
            {pending ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
      {moveAsk && editing && (
        <CategoryMoveConfirm
          assetId={moveAsk.assetId}
          from={editing.category}
          to={moveAsk.category}
          busy={pending}
          onCancel={() => setMoveAsk(null)}
          onConfirm={() => {
            setMoveAsk(null);
            commitSave(moveAsk);
          }}
        />
      )}
    </div>
  );
}
