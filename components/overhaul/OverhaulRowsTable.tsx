'use client';

import { useState, type ReactNode } from 'react';
import { OVERHAUL_FIELD_MAX } from '@/lib/overhaulSpec/config';
import { isStockShelfLocation } from '@/lib/overhaulSpec/judge';
import { cleanVendorName, OVERHAUL_VENDOR_NAME_MAX } from '@/lib/overhaulSpec/owner';
import { WORK_TIME_INPUT_MAX, parseWorkTime, workTimeText } from '@/lib/overhaulSpec/workTime';
import type { OverhaulOverrideCode } from '@/lib/overhaulSpec/types';
import OverhaulConfirmDialog from './OverhaulConfirmDialog';
import { PART_LABELS, SLOT_NAMES, shortDate, verdictShort, type BlockEdit, type PasteBlockView, type Tone } from './ohTypes';

export function OhBadge({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span className={`oh-badge tone-${tone}`} title={title}>
      {children}
    </span>
  );
}

/** ⏱ 소요시간 입력칸 — 적는 동안 "= 1시간 20분"(읽은 값) 또는 고칠 점을 바로 보여 줌. 서버가 같은 함수로 다시 읽음 */
export function WorkTimeField({
  value,
  onChange,
  onEnter,
  onEscape,
  autoFocus,
  label = '⏱ 소요시간',
}: {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  onEscape?: () => void;
  autoFocus?: boolean;
  label?: string;
}) {
  const p = parseWorkTime(value);
  return (
    <label className="oh-wt">
      {label ? <span className="oh-wt-label">{label}</span> : null}
      <input
        className="oh-input oh-wt-input"
        value={value}
        maxLength={WORK_TIME_INPUT_MAX}
        placeholder="예: 1시간 20분"
        aria-label="소요시간"
        autoComplete="off"
        autoFocus={autoFocus}
        onChange={(ev) => onChange(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' && onEnter) {
            ev.preventDefault();
            onEnter();
          } else if (ev.key === 'Escape' && onEscape) {
            ev.preventDefault();
            onEscape();
          }
        }}
      />
      {value.trim() ? (
        p.ok ? (
          <span className="oh-wt-hint">= {workTimeText(p.minutes)}</span>
        ) : (
          <span className="oh-wt-hint oh-bad">{p.error}</span>
        )
      ) : null}
    </label>
  );
}

/**
 * 📍 선반 위치 칸(필수 아님 — 2026-12-15 사용자 "필수는 아니고 넣을수있게 칸만들어줘").
 * 적으면 [저장]할 때 IT재고 J 도 같이 바뀜(서버가 judge.checkPlaceLocation·판정을 다시 봄 — 화면 값 그대로 안 씀).
 * 위치 적기 대상이 아닌 기기(임대중·이미 선반 등)는 칸 대신 이유 한 줄만.
 */
export function PlaceField({
  value,
  onChange,
  block,
  stockWriteOn,
}: {
  value: string;
  onChange: (v: string) => void;
  block: PasteBlockView;
  stockWriteOn: boolean;
}) {
  const category = block.stock?.category ?? '';
  if (!block.place.place) {
    return <div className="oh-line oh-dim">📍 위치 — {block.place.text}</div>;
  }
  const typed = value.trim();
  const valid = typed === '' || isStockShelfLocation(typed, category);
  return (
    <div className="oh-wt">
      <span className="oh-wt-label">📍 위치 (안 적어도 돼요)</span>
      <div className="oh-shelf">
        <input
          className="oh-input oh-shelf-input"
          value={value}
          maxLength={OVERHAUL_FIELD_MAX.placed_location}
          placeholder="선반 (예: C2)"
          aria-label="선반 위치"
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(ev) => onChange(ev.target.value)}
        />
        {block.shelfHints.length ? (
          <div className="oh-chips" aria-label="추천 선반">
            {block.shelfHints.map((h) => (
              <button key={h} type="button" className={`chip oh-chip${typed === h ? ' active' : ''}`} onClick={() => onChange(h)}>
                {h}
              </button>
            ))}
          </div>
        ) : null}
        {typed && !valid ? <div className="oh-hint is-warn">재고 선반이 아니에요(예: C2). 이 위치로는 저장 안 돼요.</div> : null}
        {typed && valid && !stockWriteOn ? <div className="oh-hint is-warn">IT재고 쓰기가 아직 꺼져 있어요 — 앱에만 적어요.</div> : null}
      </div>
    </div>
  );
}

function hasTypedParts(edit: BlockEdit | undefined): boolean {
  return Object.values(edit?.parts ?? {}).some((v) => typeof v === 'string' && v.trim() !== '');
}

/**
 * 이 줄을 남의 기기로 그릴지 — `owner.ts decideOwner` 와 같은 규칙(업체명이 있으면 남의 기기).
 * 서버가 보낸 `b.owner` 만 보면 **방금 친 업체명**이 다시 미리보기 전까지 화면에 안 먹으므로 친 값을 같이 본다.
 * 판정 사본을 만들지 말 것 — 업체명 정리는 `cleanVendorName` 을 그대로 부른다.
 */
function isForeignRow(b: PasteBlockView, edit: BlockEdit | undefined): boolean {
  if (b.owner === 'foreign') return true;
  return cleanVendorName(edit?.vendorName ?? b.vendorName ?? '') !== '';
}

/** 이 조각을 저장 대상으로 칠지(화면 규칙 — 서버가 다시 확인함) */
export function blockSavable(b: PasteBlockView, edit: BlockEdit | undefined, skipped: boolean): boolean {
  if (skipped || b.format === 'headless' || b.problem === 'headless' || b.problem === 'too_long') return false;
  if (isForeignRow(b, edit)) {
    // 남의 기기 — 자산번호는 없어도 되고, 업체명이 있어야 저장(서버가 decideOwner 로 다시 판정)
    if (!cleanVendorName(edit?.vendorName ?? b.vendorName ?? '')) return false;
  } else if (!(edit?.assetId ?? b.assetId).trim()) return false;
  // 부품을 못 읽은 글은 칸을 직접 적어야 저장돼요(서버도 같은 규칙)
  if (b.problem === 'unreadable' && !hasTypedParts(edit)) return false;
  if (b.duplicateInPaste) return false;
  if (b.existing === 'same') return false;
  if (b.existing === 'different_raw' && !edit?.replaceSameDay) return false;
  return true;
}

/**
 * IT재고 사양도 바꾸기 **기본값** — 오버홀 끝 + 재고에 있음 + 6조각이 다 정해졌고 재고 B 와 다를 때.
 * 시리얼이 다르면 **기본은 꺼짐 그대로**(2026-12-18 2차 — 사람이 `왜 다른지 보기` 창에서 확인해야 켜짐).
 */
export function specToStockDefault(b: PasteBlockView, edit: BlockEdit | undefined): boolean {
  const slots = edit?.slots ?? b.slots;
  if (!b.stock || slots.length !== 6 || slots.some((s) => !s.trim() || s === '?')) return false;
  if (b.serial.blocksStock) return false;
  if (b.verdict.state !== 'done') return false;
  return b.stock.specLabel.trim() !== slots.join('/');
}

const PROBLEM_TEXT: Record<string, string> = {
  headless: '[자산번호]·[호스트네임] 머리말 앞 글이라 저장하지 않아요.',
  too_long: '원문이 너무 길어서 저장하지 않아요.',
  no_asset_id: '자산번호를 적어 주세요.',
  unreadable: '부품을 못 읽었어요 — ✎ 고치기에서 칸을 직접 적으면 저장돼요.',
  no_vendor: '업체명을 적어 주세요 — 남의 기기는 업체명이 있어야 저장돼요',
};

const FOREIGN_NOTE = '남의 기기예요 — IT재고와 대조하지 않고, 시트·IT재고에는 안 적어요';

/** 🏢 업체명 칸 — 모든 줄에 보임(비면 우리 기기, 적으면 남의 기기). 서버가 저장 때 다시 판정 */
export function VendorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="oh-wt">
      <span className="oh-wt-label">🏢 업체명</span>
      <input
        className="oh-input oh-vendor-input"
        value={value}
        maxLength={OVERHAUL_VENDOR_NAME_MAX}
        placeholder="예: OO상사"
        aria-label="업체명"
        autoComplete="off"
        onChange={(ev) => onChange(ev.target.value)}
      />
      <span className="oh-hint oh-vendor-hint">적으면 남의 기기로 저장돼요</span>
    </div>
  );
}

const FORMAT_TEXT: Record<string, string> = {
  new: '새 판',
  hostname: '호스트네임 판',
  old: '옛 판',
  other: '그 밖 글',
  headless: '머리 없는 글',
};

/**
 * 붙여넣기 미리보기 표(한 줄 = 기기 하나). 핸드폰은 m-cards 카드.
 * 고칠 수 있는 칸: 자산번호·`?` 조각·⏱ 소요시간(늘 보임)·(✎ 고치기) 6조각·부품 글·POWER/배터리·케이스. 서버는 [저장] 때 원문을 다시 읽어 고친 칸만 덮음.
 */
export default function OverhaulRowsTable({
  blocks,
  edits,
  skip,
  stockWriteOn,
  workTimeOn = true,
  onEdit,
  onToggleSkip,
}: {
  blocks: PasteBlockView[];
  edits: Record<number, BlockEdit>;
  skip: Set<number>;
  stockWriteOn: boolean;
  /** 소요시간 칸(SQL 블록 B 전이면 false — 칸을 숨김) */
  workTimeOn?: boolean;
  onEdit: (index: number, patch: BlockEdit) => void;
  onToggleSkip: (index: number) => void;
}) {
  // `왜 다른지 보기` 창을 연 줄(한 대씩만 — D11). 창은 저장하지 않고 **그 줄의 ☑ 를 켜 줄 뿐**이고, 쓰는 것은 아래 [저장]
  const [askIndex, setAskIndex] = useState<number | null>(null);
  const asking = askIndex === null ? null : (blocks.find((b) => b.index === askIndex) ?? null);

  if (!blocks.length) {
    return (
      <div className="empty-state">
        <div>📋</div>
        읽을 수 있는 기기가 없어요. 원문이 [자산번호] 또는 [호스트네임]으로 시작하는지 확인해 주세요.
      </div>
    );
  }

  return (
    <>
      {asking?.confirm ? (
        <OverhaulConfirmDialog
          row={asking.confirm}
          busy={false}
          onConfirm={(overrides, fixSerial) => {
            // 창은 쓰지 않음 — 사람이 확인한 것만 그 줄에 적어 두고, 쓰는 것은 [저장] 한 번(서버가 seen 으로 다시 봄)
            onEdit(asking.index, { specToStock: true, overrides, fixSerial, seen: asking.confirm?.seen });
            setAskIndex(null);
          }}
          onClose={() => setAskIndex(null)}
        />
      ) : null}
      <table className="m-cards oh-table oh-rows">
      <thead>
        <tr>
          <th data-m="check" data-label="저장" className="oh-th-check">
            저장
          </th>
          <th data-m="title">자산번호</th>
          <th data-m="badge">오버홀 판정</th>
          <th data-m="inline" data-label="기기">
            기기
          </th>
          <th data-m="inline" data-label="시리얼">
            시리얼
          </th>
          <th data-m="full" data-label="사양">
            사양 (CPU/세대/RAM/SSD/HDD/그래픽)
          </th>
          <th data-m="full" data-label="상태">
            상태
          </th>
          <th data-m="full nolabel" data-label={workTimeOn ? '소요시간 · 고치기' : '고치기'}>
            {workTimeOn ? '소요시간 · 고치기' : '고치기'}
          </th>
        </tr>
      </thead>
      <tbody>
        {blocks.map((b) => {
          const e = edits[b.index];
          const headless = b.format === 'headless';
          const foreign = isForeignRow(b, e);
          const vendor = e?.vendorName ?? b.vendorName ?? '';
          const skipped = skip.has(b.index);
          const savable = blockSavable(b, e, skipped);
          const assetId = e?.assetId ?? b.assetId;
          const slots = e?.slots ?? b.slots;
          const v = b.verdict;
          const sInfo = b.serial;
          const base = b.base?.label ?? '';
          const idChanged = !!b.assetId && assetId.trim() !== b.assetId.trim();
          const unknownSlots = slots.map((s, i) => (!s.trim() || s === '?' ? i : -1)).filter((i) => i >= 0);
          // 처음 자신 없던 조각 자리(적는 중에도 입력칸이 사라지지 않게 원래 값으로 정함)
          const origUnknown = b.slots.map((s, i) => (!s.trim() || s === '?' ? i : -1)).filter((i) => i >= 0);
          const specDefault = specToStockDefault(b, e);
          // 2026-12-18 2차 — `!b.serial.blocksStock` 를 뗐습니다. 막이가 걸린 줄은 ☑ 대신 `왜 다른지 보기` 를 보여 주고,
          // 창에서 확인해야 ☑ 가 켜집니다(막이를 뚫었는지는 edits 의 overrides·seen 으로 서버가 다시 봄).
          const blocked = !foreign && !!b.stock && b.serial.blocksStock;
          const okd = (e?.overrides?.length ?? 0) > 0 || e?.fixSerial === true;
          const showSpecToStock = !!b.stock && (!blocked || okd) && (specDefault || e?.specToStock !== undefined);
          const specToStock = e?.specToStock ?? specDefault;

          const setSlot = (i: number, val: string) => {
            const next = [...slots];
            while (next.length < 6) next.push('?');
            next[i] = val.trim() === '' ? '?' : val;
            onEdit(b.index, { slots: next });
          };

          return (
            <tr key={b.index} className={`oh-row${savable ? '' : ' is-off'}${!foreign && b.serial.blocksStock && !okd ? ' is-serial-bad' : ''}`}>
              <td className="oh-td-check">
                <input
                  type="checkbox"
                  aria-label={`${b.index + 1}번째 저장`}
                  checked={savable}
                  disabled={headless || b.existing === 'same' || b.duplicateInPaste || (b.existing === 'different_raw' && !e?.replaceSameDay)}
                  onChange={() => onToggleSkip(b.index)}
                />
              </td>
              <td>
                {headless ? (
                  <span className="oh-dim">머리 없는 글</span>
                ) : (
                  <>
                    <input
                      className="oh-input oh-id"
                      value={assetId}
                      maxLength={60}
                      onChange={(ev) => onEdit(b.index, { assetId: ev.target.value })}
                      aria-label="자산번호"
                      placeholder="자산번호"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                    {idChanged ? (
                      <div className="oh-line">
                        <OhBadge tone="warn">원문 번호와 다름</OhBadge>
                      </div>
                    ) : null}
                  </>
                )}
              </td>
              <td>
                {headless ? (
                  <OhBadge tone="muted">못 읽음</OhBadge>
                ) : foreign ? (
                  <span className="oh-dim">-</span>
                ) : (
                  <>
                    <OhBadge tone={v.tone} title={v.text}>
                      {verdictShort(v.state)}
                    </OhBadge>
                    {b.reshipped ? (
                      <div className="oh-line">
                        <OhBadge tone="muted">오버홀 뒤 다시 나감 {shortDate(b.reshipped)}</OhBadge>
                      </div>
                    ) : null}
                  </>
                )}
              </td>
              <td>
                {headless || foreign ? null : b.device === 'found' && b.stock ? (
                  <span>
                    {b.stock.category}
                    {b.stock.model ? ` · ${b.stock.model}` : ''}
                    {b.stock.gubun ? ` · ${b.stock.gubun}` : ''}
                    {b.stock.location ? <span className="oh-dim"> · {b.stock.location}</span> : null}
                  </span>
                ) : b.device === 'not_found' ? (
                  <OhBadge tone="muted">IT재고에 없음</OhBadge>
                ) : b.device === 'not_pc' ? (
                  <OhBadge tone="muted">노트북·데스크탑 아님</OhBadge>
                ) : (
                  <OhBadge tone="warn">재고 못 읽음</OhBadge>
                )}
              </td>
              <td>
                {headless || foreign ? null : (
                  <>
                    <OhBadge tone={sInfo.tone}>{sInfo.text}</OhBadge>
                    {blocked ? (
                      <div className="oh-line">
                        {okd ? (
                          <OhBadge tone="cyan">확인함 — 넣어요</OhBadge>
                        ) : (
                          <span className="oh-bad">IT재고를 안 바꿔요 — 확인하면 넣을 수 있어요</span>
                        )}
                        {b.confirm ? (
                          <button type="button" className="btn oh-btn" onClick={() => setAskIndex(b.index)}>
                            왜 다른지 보기
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {!foreign && b.serial.blocksStock && !b.stock ? <div className="oh-line oh-bad">이 기기는 IT재고에 아무것도 안 써요</div> : null}
                  </>
                )}
              </td>
              <td>
                {headless ? (
                  <span className="oh-dim">[자산번호]·[호스트네임]으로 시작하는 글만 읽어요</span>
                ) : (
                  <>
                    <div className="oh-spec">
                      {slots.length ? (
                        slots.map((s, i) => (
                          <span key={i}>
                            {i > 0 ? '/' : ''}
                            <span className={!s.trim() || s === '?' ? 'oh-q' : undefined}>{s.trim() || '?'}</span>
                          </span>
                        ))
                      ) : (
                        <span className="oh-q">못 읽음</span>
                      )}
                    </div>
                    {origUnknown.length ? (
                      <div className="oh-fill">
                        {origUnknown.map((i) => (
                          <label key={i} className="oh-fill-one">
                            <span className={unknownSlots.includes(i) ? 'oh-bad' : 'oh-good'}>{SLOT_NAMES[i]}{unknownSlots.includes(i) ? '?' : ' ✓'}</span>
                            <input
                              className="oh-input"
                              value={(slots[i] ?? '?') === '?' ? '' : slots[i]}
                              placeholder="직접 적기"
                              aria-label={`${SLOT_NAMES[i]} 직접 적기`}
                              onChange={(ev) => setSlot(i, ev.target.value)}
                            />
                          </label>
                        ))}
                      </div>
                    ) : null}
                    {unknownSlots.length ? <div className="oh-hint is-warn">? 를 다 채워야 사양이 저장돼요(비우면 사양 없이 저장).</div> : null}
                    {/* MAC 주소 — 원문 [MAC 주소] 토막에서 읽은 값(고칠 수 없음). 없으면 칸을 아예 안 보여 줌 */}
                    {b.macAddress ? (
                      <div className="oh-mac" title={`MAC 주소 — ${b.macAddress}`}>
                        <span className="oh-mac-label">MAC</span>
                        {b.macAddress}
                      </div>
                    ) : null}
                  </>
                )}
              </td>
              <td>
                {headless ? null : (
                  <>
                    <div className="oh-line oh-dim">
                      {FORMAT_TEXT[b.format] ?? ''}
                      {base && !foreign ? ` · 기준 ${base}` : ''}
                    </div>
                    {foreign ? <div className="oh-line oh-dim oh-foreign-note">{FOREIGN_NOTE}</div> : null}
                    {foreign && !cleanVendorName(vendor) ? <div className="oh-line oh-bad">{PROBLEM_TEXT.no_vendor}</div> : null}
                    {b.problem && b.problem !== 'headless' && b.problem !== 'no_vendor' ? (
                      <div className="oh-line oh-bad">{PROBLEM_TEXT[b.problem]}</div>
                    ) : null}
                    {b.duplicateInPaste ? <div className="oh-line oh-bad">같은 번호가 두 번 있어요 — 저장 안 해요</div> : null}
                    {b.existing === 'same' ? (
                      <div className="oh-line">
                        <OhBadge tone="cyan">이미 저장됨</OhBadge>
                      </div>
                    ) : null}
                    {b.existing === 'different_raw' ? (
                      <label className="oh-check">
                        <input type="checkbox" checked={!!e?.replaceSameDay} onChange={(ev) => onEdit(b.index, { replaceSameDay: ev.target.checked })} />
                        <span>오늘 이미 있음(다른 원문) — 나중 것으로 바꾸기</span>
                      </label>
                    ) : null}
                    {showSpecToStock && !foreign ? (
                      <label className="oh-check">
                        <input type="checkbox" checked={specToStock} onChange={(ev) => onEdit(b.index, { specToStock: ev.target.checked })} />
                        <span>IT재고 사양도 바꾸기{stockWriteOn ? '' : ' (아직 꺼져 있어요)'}</span>
                      </label>
                    ) : null}
                  </>
                )}
              </td>
              <td>
                {headless || !workTimeOn ? null : <WorkTimeField value={e?.workTime ?? ''} onChange={(v) => onEdit(b.index, { workTime: v })} />}
                {headless ? null : <VendorField value={vendor} onChange={(v) => onEdit(b.index, { vendorName: v })} />}
                {headless || foreign || !b.stock ? null : (
                  <PlaceField value={e?.location ?? ''} onChange={(v) => onEdit(b.index, { location: v })} block={b} stockWriteOn={stockWriteOn} />
                )}
                {headless ? null : (
                  <details className="oh-more">
                    <summary>✎ 고치기</summary>
                    <div className="oh-more-grid">
                      {SLOT_NAMES.map((name, i) => (
                        <label key={name} className="oh-field">
                          <span>{name}</span>
                          <input
                            className="oh-input"
                            value={(slots[i] ?? '?') === '?' ? '' : slots[i]}
                            placeholder="?"
                            onChange={(ev) => setSlot(i, ev.target.value)}
                          />
                        </label>
                      ))}
                      {PART_LABELS.map(({ key, label }) => (
                        <label key={key} className="oh-field oh-wide">
                          <span>{label}</span>
                          <input
                            className="oh-input"
                            value={e?.parts?.[key] ?? b.parts[key]}
                            onChange={(ev) => onEdit(b.index, { parts: { ...(e?.parts ?? {}), [key]: ev.target.value } })}
                          />
                        </label>
                      ))}
                      <label className="oh-field oh-wide">
                        <span>POWER/배터리 (선택)</span>
                        <input className="oh-input" value={e?.power ?? ''} onChange={(ev) => onEdit(b.index, { power: ev.target.value })} />
                      </label>
                      <label className="oh-field oh-wide">
                        <span>케이스 (선택)</span>
                        <input className="oh-input" value={e?.caseName ?? ''} onChange={(ev) => onEdit(b.index, { caseName: ev.target.value })} />
                      </label>
                    </div>
                  </details>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
      </table>
    </>
  );
}
