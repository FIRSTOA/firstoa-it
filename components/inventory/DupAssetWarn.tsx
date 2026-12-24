'use client';

/**
 * **자산번호가 겹친 기기 경고**(2026-12-19 사용자 "임대중인 노트북과 모니터는 중복자산번호로 경고창 따로만들어놔").
 *
 * 같은 자산번호가 두 줄 있으면 앱이 **어느 기기를 고칠지 고르지 못합니다** — 위치·사양을 바꾸면
 * 남의 기기가 바뀔 수 있어요. 그래서 목록 맨 위에 빨간 띠로 알리고, 표의 그 줄에도 표시를 붙입니다.
 *
 * ── 2026-12-24 세 덩이로 나눔 ──
 * 사용자 "미부착이나 0 같은값이 아닌 **정상적인 자산번호인데 중복으로 임대중**인것도 표시되게".
 *   ① **둘 이상 임대 중** — 한 기기가 두 곳에 나가 있을 수 없으니 가장 급합니다(맨 위·빨강)
 *   ② 보통 겹침
 *   ③ **번호 꼴이 아닌 것 같은 값**(`0` 처럼 영문이 없는 글자) — 접어서 따로
 *
 * ★ **빼지 않고 나누기만 합니다.** 영문 없는 진짜 자산번호가 있을 수 있어서, 거르면 진짜 겹침을
 *   놓칩니다. 세 덩이의 합은 예전 목록과 같고, 맨 위 숫자도 그대로입니다.
 *
 * 세는 규칙은 순수 `lib/inventory/assetIdDup.ts` **한 곳** — 재고 DB 옮기기 점검 목록과 숫자가 같아야 합니다.
 * 번호가 원래 없는 기기(공유기처럼 `없음` 이라 적은 줄)는 그 파일이 빼 줍니다.
 *
 * 읽기·쓰기 0 — 화면이 이미 들고 있는 목록으로만 셉니다(서버를 부르지 않음).
 */

import { useMemo, useState } from 'react';
import type { Asset } from '@/lib/types';
import { dupAssetKey, dupAssetKeySet, isOddAssetId } from '@/lib/inventory/assetIdDup';
import { RENTED_STATUS } from '@/lib/inventory/repairPendingRules';
import './dupAsset.css';

type Props = {
  items: Asset[];
  /** 번호를 누르면 그 번호만 걸러 보기 */
  onPick: (assetId: string) => void;
};

type Group = {
  /** 느슨한 열쇠(묶는 데만) */
  key: string;
  /** 사람에게 보여 줄 번호 — 첫 줄 원문 */
  no: string;
  rows: Asset[];
  /** 그 묶음에서 위치가 '임대중' 인 줄 수 */
  rented: number;
};

function GroupRow({ g, onPick }: { g: Group; onPick: (assetId: string) => void }) {
  return (
    <div className="dup-row" key={g.key}>
      <span className="dup-no">{g.no}</span>
      <span className="dup-where">
        {g.rows
          .map((it) => `${it.category} ${it.model || '모델 없음'}${it.location ? ` · ${it.location}` : ''}`)
          .join('  ↔  ')}
      </span>
      <button type="button" className="btn btn-ghost dup-btn" onClick={() => onPick(g.no)}>
        이 번호만 보기
      </button>
    </div>
  );
}

export default function DupAssetWarn({ items, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const { hot, normal, odd, devices, groupCount } = useMemo(() => {
    const keys = dupAssetKeySet(items);
    const by = new Map<string, Asset[]>();
    if (keys.size > 0) {
      for (const it of items) {
        const k = dupAssetKey(it.assetId);
        if (!keys.has(k)) continue;
        const list = by.get(k);
        if (list) list.push(it);
        else by.set(k, [it]);
      }
    }
    const all: Group[] = [...by.entries()]
      .map(([key, rows]) => ({
        key,
        no: String(rows[0].assetId),
        rows,
        rented: rows.filter((r) => r.status === RENTED_STATUS).length,
      }))
      .sort((a, b) => a.no.localeCompare(b.no));
    const hot: Group[] = [];
    const normal: Group[] = [];
    const odd: Group[] = [];
    for (const g of all) {
      // 번호 꼴이 아닌 값을 먼저 뺌 — '0' 끼리 뭉친 묶음이 ① 을 가리지 않게
      if (isOddAssetId(g.no)) odd.push(g);
      else if (g.rented >= 2) hot.push(g);
      else normal.push(g);
    }
    return { hot, normal, odd, devices: all.reduce((t, g) => t + g.rows.length, 0), groupCount: all.length };
  }, [items]);

  if (groupCount === 0) return null;

  return (
    <div className="panel dup-strip">
      <div className="dup-head">
        <div>
          <div className="dup-title">
            ⚠ 자산번호가 겹친 기기 {devices}대 (번호 {groupCount}개)
            {hot.length > 0 && <span className="dup-hot-chip">🔴 둘 이상 임대 중 {hot.length}개</span>}
          </div>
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
        <div className="dup-secs">
          {hot.length > 0 && (
            <section className="dup-sec dup-sec-hot">
              <div className="dup-sec-title">🔴 둘 이상 임대 중 — {hot.length}개</div>
              <div className="dup-sec-text">
                한 기기가 두 곳에 나가 있을 수는 없어요. <b>어느 한쪽이 틀린 번호</b>예요 — 실물 라벨을 보고 고치거나,
                임대리스트(works)의 번호를 바로잡아 주세요. 둘 다 임대 중이면 번호를 바꿀 수 없으니, 회수하거나 방문할 때 고치면 돼요.
              </div>
              <div className="dup-list">
                {hot.map((g) => (
                  <GroupRow key={g.key} g={g} onPick={onPick} />
                ))}
              </div>
            </section>
          )}
          {normal.length > 0 && (
            <section className="dup-sec">
              {hot.length > 0 && <div className="dup-sec-title">그 밖의 겹친 번호 — {normal.length}개</div>}
              <div className="dup-list">
                {normal.map((g) => (
                  <GroupRow key={g.key} g={g} onPick={onPick} />
                ))}
              </div>
            </section>
          )}
          {odd.length > 0 && (
            <details className="dup-sec dup-fold">
              <summary>번호 꼴이 아닌 값 {odd.length}개</summary>
              <div className="dup-sec-text">
                영문이 하나도 없는 값(<code>0</code> 같은 것)이에요. 번호를 아직 안 붙였거나 임시로 적어 둔 줄일 수 있어요 —
                그래도 <b>숨기지 않고</b> 여기에 모아 둡니다.
              </div>
              <div className="dup-list">
                {odd.map((g) => (
                  <GroupRow key={g.key} g={g} onPick={onPick} />
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
