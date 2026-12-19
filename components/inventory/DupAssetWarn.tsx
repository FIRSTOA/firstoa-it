'use client';

/**
 * **자산번호가 겹친 기기 경고**(2026-12-19 사용자 "임대중인 노트북과 모니터는 중복자산번호로 경고창 따로만들어놔").
 *
 * 같은 자산번호가 두 줄 있으면 앱이 **어느 기기를 고칠지 고르지 못합니다** — 위치·사양을 바꾸면
 * 남의 기기가 바뀔 수 있어요. 그래서 목록 맨 위에 빨간 띠로 알리고, 표의 그 줄에도 표시를 붙입니다.
 *
 * 세는 규칙은 순수 `lib/inventory/assetIdDup.ts` **한 곳** — 재고 DB 옮기기 점검 목록과 숫자가 같아야 합니다.
 * 번호가 원래 없는 기기(공유기처럼 `없음` 이라 적은 줄)는 그 파일이 빼 줍니다.
 *
 * 읽기·쓰기 0 — 화면이 이미 들고 있는 목록으로만 셉니다(서버를 부르지 않음).
 */

import { useMemo, useState } from 'react';
import type { Asset } from '@/lib/types';
import { dupAssetKey, dupAssetKeySet } from '@/lib/inventory/assetIdDup';
import './dupAsset.css';

type Props = {
  items: Asset[];
  /** 번호를 누르면 그 번호만 걸러 보기 */
  onPick: (assetId: string) => void;
};

export default function DupAssetWarn({ items, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => {
    const keys = dupAssetKeySet(items);
    if (keys.size === 0) return [];
    const by = new Map<string, Asset[]>();
    for (const it of items) {
      const k = dupAssetKey(it.assetId);
      if (!keys.has(k)) continue;
      const list = by.get(k);
      if (list) list.push(it);
      else by.set(k, [it]);
    }
    return [...by.values()].sort((a, b) => String(a[0].assetId).localeCompare(String(b[0].assetId)));
  }, [items]);

  if (groups.length === 0) return null;
  const devices = groups.reduce((t, g) => t + g.length, 0);

  return (
    <div className="panel dup-strip">
      <div className="dup-head">
        <div>
          <div className="dup-title">⚠ 자산번호가 겹친 기기 {devices}대 (번호 {groups.length}개)</div>
          <div className="dup-text">
            같은 번호가 두 줄이라 <b>앱이 어느 기기를 고칠지 고르지 못해요</b>. 고치기 전에는 이 기기들을 앱에서 바꾸지 마세요 —
            실물 라벨을 보고 한쪽 번호를 <b>🔢 자산번호 바꾸기</b> 로 바꾸거나, 잘못 등록된 줄을 지우면 사라져요.
          </div>
        </div>
        <button type="button" className="btn btn-ghost dup-btn" onClick={() => setOpen((v) => !v)}>
          {open ? '접기' : '어느 기기인가요'}
        </button>
      </div>
      {open && (
        <div className="dup-list">
          {groups.map((g) => (
            <div className="dup-row" key={dupAssetKey(g[0].assetId)}>
              <span className="dup-no">{g[0].assetId}</span>
              <span className="dup-where">
                {g.map((it) => `${it.category} ${it.model || '모델 없음'}${it.location ? ` · ${it.location}` : ''}`).join('  ↔  ')}
              </span>
              <button type="button" className="btn btn-ghost dup-btn" onClick={() => onPick(String(g[0].assetId))}>
                이 번호만 보기
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
