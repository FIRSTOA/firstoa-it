'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CE_AREAS, type CeCompany } from '@/lib/customerEnv/types';
import { companyFlagOf, nameCore } from '@/lib/opsReport/company';
import CeIcon from './CeIcon';

const SHOW_MAX = 60;

/** 업체 선택 + 검색 — 임대리스트 거래처와 저장한 적 있는 업체에서 찾고, 없으면 적은 이름 그대로 새로 씀 */
export default function CompanyPicker({ list, value, disabled, onPick }: { list: readonly CeCompany[]; value: CeCompany | null; disabled: boolean; onPick: (c: CeCompany) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();

  const found = useMemo(() => {
    const k = nameCore(q) || q.replace(/\s+/g, '').toLowerCase();
    const hits = k ? list.filter((c) => c.key.includes(k) || c.name.replace(/\s+/g, '').toLowerCase().includes(k)) : [...list].sort((a, b) => (a.updatedAt === b.updatedAt ? 0 : a.updatedAt > b.updatedAt ? -1 : 1));
    // 똑같은 이름 → 앞부분이 같은 이름 순으로 위에
    if (k) hits.sort((a, b) => Number(b.key === k) - Number(a.key === k) || Number(b.key.startsWith(k)) - Number(a.key.startsWith(k)));
    return hits;
  }, [list, q]);
  const typed = q.replace(/\s+/g, ' ').trim();
  const typedKey = nameCore(typed);
  const canNew = typedKey !== '' && companyFlagOf(typedKey) === '' && !list.some((c) => c.key === typedKey);
  const shown = found.slice(0, SHOW_MAX);
  const options: { c: CeCompany; isNew: boolean }[] = [
    ...shown.map((c) => ({ c, isNew: false })),
    ...(canNew ? [{ c: { key: typedKey, name: typed, pc: null, checked: null, updatedAt: '' }, isNew: true }] : []),
  ];

  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [open]);
  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, open]);

  const pick = (c: CeCompany) => {
    setOpen(false);
    setQ('');
    onPick(c);
  };

  return (
    <div className="ce-picker" ref={box}>
      <input
        id={`${id}-in`}
        className="ce-input ce-picker-input"
        role="combobox"
        aria-label="업체 선택(이름으로 검색)"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && options[at] ? `${id}-${at}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        placeholder={open ? '업체명 검색' : '업체를 골라 주세요'}
        value={open ? q : (value?.name ?? '')}
        onFocus={() => {
          setQ('');
          setAt(0);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setAt((i) => Math.max(0, Math.min(options.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Enter' && open && options[at]) {
            e.preventDefault();
            pick(options[at].c);
            e.currentTarget.blur();
          } else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
        }}
      />
      <span className="ce-picker-ico">
        <CeIcon name="search" size={16} />
      </span>
      {open ? (
        <ul className="ce-picker-list" id={`${id}-list`} role="listbox" ref={listRef} aria-label="업체 목록">
          {options.map(({ c, isNew }, i) => (
            <li
              key={isNew ? '~new' : c.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              className={isNew ? 'new' : undefined}
              onPointerEnter={() => setAt(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                pick(c);
                (document.activeElement as HTMLElement | null)?.blur();
              }}
            >
              {isNew ? (
                <span>
                  <b>{c.name}</b> — 목록에 없는 업체로 쓰기
                </span>
              ) : (
                <>
                  <span>{c.name}</span>
                  <small>
                    {c.checked !== null ? `점검 ${c.checked}/${CE_AREAS.length}` : ''}
                    {c.checked !== null && c.pc !== null ? ' · ' : ''}
                    {c.pc !== null ? `${c.pc}대` : ''}
                  </small>
                </>
              )}
            </li>
          ))}
          {found.length > SHOW_MAX ? <li className="more">그 밖 {found.length - SHOW_MAX}곳 — 이름을 더 적어 주세요</li> : null}
          {!options.length ? <li className="more">찾는 업체가 없어요 — 업체명을 정확히 적으면 새로 쓸 수 있어요</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
