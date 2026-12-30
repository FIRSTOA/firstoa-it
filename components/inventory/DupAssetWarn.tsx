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
import { dupAssetKey, dupAssetKeySet, isNoAssetIdText, isOddAssetId, noIdDupKeySet } from '@/lib/inventory/assetIdDup';
import { RENTED_STATUS } from '@/lib/inventory/repairPendingRules';
import { readDupAssetRental } from '@/app/inventoryDupRentalActions';
import type { DupRentalGroup, DupRentalRead } from '@/lib/inventory/dupRentalTypes';
import './dupAsset.css';

/**
 * 비상 끄기(2026-12-30) — false 면 띠가 임대리스트(works)를 안 부르고 2026-12-24 판과 글자까지 같아집니다
 * (넷째 덩이는 서버를 안 부르므로 이 스위치와 상관없음).
 */
const DUP_RENTAL_LOOKUP_ENABLED = true;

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

function RentalNote({ r }: { r: DupRentalGroup | undefined }) {
  if (!r) return null;
  if (r.state === 'none') return <span className="dup-rental">임대리스트에 이 번호 없음</span>;
  if (r.state !== 'found') return null;
  const names = r.lines.filter((l) => l.renting).map((l) => l.vendor || '거래처 없음');
  return (
    <span className="dup-rental">
      임대리스트 임대중 {r.renting}곳{names.length > 0 ? ` · ${names.join(' / ')}` : ''}
    </span>
  );
}

function GroupRow({
  g,
  onPick,
  rental,
  fromIt,
}: {
  g: Group;
  onPick: (assetId: string) => void;
  rental?: DupRentalGroup;
  /** true 면 임대중 수를 IT재고 위치 기준으로 적음(번호 꼴이 아닌 값) */
  fromIt?: boolean;
}) {
  return (
    <div className="dup-row" key={g.key}>
      <span className="dup-no">{g.no}</span>
      <span className="dup-where">
        {g.rows
          .map((it) => `${it.category} ${it.model || '모델 없음'}${it.location ? ` · ${it.location}` : ''}`)
          .join('  ↔  ')}
      </span>
      {fromIt ? <span className="dup-rental">IT재고에서 임대중 {g.rented}대</span> : <RentalNote r={rental} />}
      <button type="button" className="btn btn-ghost dup-btn" onClick={() => onPick(g.no)}>
        이 번호만 보기
      </button>
    </div>
  );
}

export default function DupAssetWarn({ items, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const [rental, setRental] = useState<DupRentalRead | null>(null);
  const [rentalErr, setRentalErr] = useState('');
  const [loading, setLoading] = useState(false);

  const base = useMemo(() => {
    const keys = dupAssetKeySet(items);
    const noIdKeys = noIdDupKeySet(items);
    const by = new Map<string, Asset[]>();
    const byNoId = new Map<string, Asset[]>();
    if (keys.size > 0 || noIdKeys.size > 0) {
      for (const it of items) {
        const k = dupAssetKey(it.assetId);
        const target = keys.has(k) ? by : noIdKeys.has(k) && isNoAssetIdText(it.assetId) ? byNoId : null;
        if (!target) continue;
        const list = target.get(k);
        if (list) list.push(it);
        else target.set(k, [it]);
      }
    }
    const toGroups = (m: Map<string, Asset[]>): Group[] =>
      [...m.entries()]
        .map(([key, rows]) => ({
          key,
          no: String(rows[0].assetId),
          rows,
          rented: rows.filter((r) => r.status === RENTED_STATUS).length,
        }))
        .sort((a, b) => a.no.localeCompare(b.no));
    const all = toGroups(by);
    const odd: Group[] = [];
    const real: Group[] = [];
    for (const g of all) {
      // 번호 꼴이 아닌 값을 먼저 뺌 — '0' 끼리 뭉친 묶음이 ① 을 가리지 않게
      if (isOddAssetId(g.no)) odd.push(g);
      else real.push(g);
    }
    return {
      real,
      odd,
      noId: toGroups(byNoId),
      devices: all.reduce((t, g) => t + g.rows.length, 0),
      groupCount: all.length,
    };
  }, [items]);

  const rentalByNo = useMemo(() => {
    const m = new Map<string, DupRentalGroup>();
    if (rental) for (const g of rental.groups) m.set(dupAssetKey(g.no), g);
    return m;
  }, [rental]);

  const { hot, normal } = useMemo(() => {
    const hot: Group[] = [];
    const normal: Group[] = [];
    for (const g of base.real) {
      const r = rentalByNo.get(g.key);
      // 임대리스트를 읽었으면 그 기준, 아니면 IT재고 위치 기준
      const count = r && r.state === 'found' ? r.renting : g.rented;
      if (count >= 2) hot.push(g);
      else normal.push(g);
    }
    return { hot, normal };
  }, [base.real, rentalByNo]);

  const { odd, noId, devices, groupCount } = base;
  const worksBased = rental !== null && rental.source === 'works';

  async function loadRental() {
    if (!DUP_RENTAL_LOOKUP_ENABLED || loading) return;
    const nos = base.real.map((g) => g.no);
    if (nos.length === 0) return;
    setLoading(true);
    setRentalErr('');
    try {
      const res = await readDupAssetRental(nos);
      if (res.ok) setRental(res.read);
      else setRentalErr(res.error);
    } catch {
      setRentalErr('임대리스트를 못 읽었어요 — 아래 임대중 수는 IT재고 위치 기준이에요.');
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    // 처음 펼칠 때만 1번 — 접었다 펴도 다시 안 부름(🔄 다시 확인만 새로)
    if (next && rental === null && rentalErr === '') void loadRental();
  }

  if (groupCount === 0 && noId.length === 0) return null;

  const noIdChip =
    noId.length > 0 ? <span className="dup-noid-chip">번호 대신 글자 {noId.length}개</span> : null;

  if (groupCount === 0) {
    return (
      <div className="panel dup-strip dup-strip-soft">
        <div className="dup-head">
          <div>
            <div className="dup-title dup-title-soft">⚠ 번호 대신 글자가 적힌 기기가 겹쳤어요 {noIdChip}</div>
            <div className="dup-text">같은 글자(<code>미확인</code>·<code>없음</code> 등)가 여러 줄이라 앱이 어느 기기인지 못 골라요.</div>
          </div>
          <button type="button" className="btn btn-ghost dup-btn" onClick={() => setOpen((v) => !v)}>
            {open ? '접기' : '어느 기기인가요'}
          </button>
        </div>
        {open && <div className="dup-secs"><NoIdSection noId={noId} onPick={onPick} /></div>}
      </div>
    );
  }

  return (
    <div className="panel dup-strip">
      <div className="dup-head">
        <div>
          <div className="dup-title">
            ⚠ 자산번호가 겹친 기기 {devices}대 (번호 {groupCount}개)
            {hot.length > 0 && (
              <span className="dup-hot-chip">
                🔴 둘 이상 임대 중 {hot.length}개{worksBased ? '' : ' (IT재고 위치 기준)'}
              </span>
            )}
            {noIdChip}
          </div>
          <div className="dup-text">
            같은 번호가 두 줄이라 <b>앱이 어느 기기를 고칠지 고르지 못해요</b>. 고치기 전에는 이 기기들을 앱에서 바꾸지 마세요 —
            실물 라벨을 보고 한쪽 번호를 <b>🔢 자산번호 바꾸기</b> 로 바꾸거나, 잘못 등록된 줄을 지우면 사라져요.
          </div>
        </div>
        <button type="button" className="btn btn-ghost dup-btn" onClick={toggle}>
          {open ? '접기' : '어느 기기인가요'}
        </button>
      </div>
      {open && DUP_RENTAL_LOOKUP_ENABLED && (loading || rentalErr !== '' || rental !== null) && (
        <div className={`dup-note${rentalErr !== '' || (rental && rental.source === 'rental_copy') ? ' dup-note-warn' : ''}`}>
          {loading && '임대리스트 확인 중…'}
          {!loading && rentalErr !== '' && (
            <>
              {rentalErr}{' '}
              <button type="button" className="btn btn-ghost dup-btn" onClick={() => void loadRental()}>
                🔄 다시 확인
              </button>
            </>
          )}
          {!loading && rentalErr === '' && rental && rental.source === 'rental_copy' && (
            <>
              임대리스트(works)를 못 읽어 사본으로 봤어요
              {rental.syncedWhen ? `(${rental.syncedWhen} 반영)` : ''} — 대조를 누르면 새로 들어와요{' '}
              <button type="button" className="btn btn-ghost dup-btn" onClick={() => void loadRental()}>
                🔄 다시 확인
              </button>
            </>
          )}
          {!loading && rentalErr === '' && rental && rental.source === 'works' && rental.warning !== '' && rental.warning}
        </div>
      )}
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
                  <GroupRow key={g.key} g={g} onPick={onPick} rental={rentalByNo.get(g.key)} />
                ))}
              </div>
            </section>
          )}
          {normal.length > 0 && (
            <section className="dup-sec">
              {hot.length > 0 && <div className="dup-sec-title">그 밖의 겹친 번호 — {normal.length}개</div>}
              <div className="dup-list">
                {normal.map((g) => (
                  <GroupRow key={g.key} g={g} onPick={onPick} rental={rentalByNo.get(g.key)} />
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
                  <GroupRow key={g.key} g={g} onPick={onPick} fromIt />
                ))}
              </div>
            </details>
          )}
          <NoIdSection noId={noId} onPick={onPick} />
          {DUP_RENTAL_LOOKUP_ENABLED && (
            <div className="dup-sec-text">
              임대리스트 쪽만 겹친 것(IT재고엔 한 줄뿐)은 PC 세대·교체 검토(/pc-lifecycle)에서 보여요.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** ④ 번호 대신 글자가 적힌 값 — 접힌 채. 임대중 수는 IT재고 위치 기준(임대리스트로는 같은 기기인지 못 가려요) */
function NoIdSection({ noId, onPick }: { noId: Group[]; onPick: (assetId: string) => void }) {
  if (noId.length === 0) return null;
  return (
    <details className="dup-sec dup-fold dup-sec-noid">
      <summary>번호 대신 글자가 적힌 값 {noId.length}개</summary>
      <div className="dup-sec-text">
        <code>미확인</code>·<code>없음</code> 같은 글자가 여러 줄이에요. <b>지금도 앱에서 위치·사양을 못 고쳐요</b> — 실물 라벨을 보고{' '}
        <b>🔢 자산번호 바꾸기</b> 로 번호를 넣어 주세요. 임대중 수는 IT재고 위치 기준이에요(임대리스트로는 같은 기기인지 가릴 수 없어요).
      </div>
      <div className="dup-list">
        {noId.map((g) => (
          <GroupRow key={g.key} g={g} onPick={onPick} fromIt />
        ))}
      </div>
    </details>
  );
}
