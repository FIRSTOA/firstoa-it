'use client';

/**
 * 계정 칸(비밀 칸 'account') — 아이디 · 비밀번호 · 관리하는 사람을 칸으로 나눠 보이고 고침. 2026-12-31.
 * 사용자 "마스터아이디 비밀번호 쓰는란과 사용자 아이디 비밀번호가 있어야하고 그걸 누가 쓰는지까지" → 답 "응".
 *  - 상품(계약) 쪽: <AccountBox> — 마스터 계정 상자(늘 보임, 자기 [저장] 단추)
 *  - 좌석 쪽: 표 칸은 <AccountView compact>, 고치기는 좌석 수정 창의 <AccountInputs>(좌석 저장과 같이)
 * 값 꼴·읽기·만들기는 lib/contracts/accountValue.ts 한 곳. 저장은 예전과 같은 saveSecret(owner,'account') 하나(SQL 0).
 * 예전 글(시트에서 옮긴 값 등)은 지우지 않고 그대로 보여 주고, 사람이 [칸에 나눠 적기]를 눌러 고칠 때만 바뀜.
 */
import { useState } from 'react';
import { saveSecret } from '@/app/contracts/secretActions';
import {
  ACCOUNT_HOLDER_MAX,
  ACCOUNT_ID_MAX,
  ACCOUNT_PW_MAX,
  buildAccountValue,
  checkAccountParts,
  guessAccountParts,
  parseAccountValue,
  type AccountParts,
} from '@/lib/contracts/accountValue';
import type { SecretOwner } from '@/lib/contracts/types';
import { copyText } from './SecretValue';
import { requireActor, useContractsCtx } from './UnlockDialog';
import './accountBox.css';

const EMPTY: AccountParts = { id: '', pw: '', holder: '' };

/** 값 한 줄: 이름표 · 값 · [복사] */
function CopyRow({ label, value, compact }: { label: string; value: string; compact?: boolean }) {
  const { toast } = useContractsCtx();
  if (!value) return null;
  return (
    <div className={`acc-row${compact ? ' compact' : ''}`}>
      <span className="acc-label">{label}</span>
      <code className="acc-val">{value}</code>
      <button
        type="button"
        className="btn btn-ghost ct-small acc-copy"
        onClick={async () => toast((await copyText(value)) ? `${label} 복사했어요.` : '복사하지 못했어요. 값을 길게 눌러 직접 복사해 주세요.')}
      >
        복사
      </button>
    </div>
  );
}

/** 보기만 — 좌석 표 칸(compact)·마스터 상자 보기 모드 공용 */
export function AccountView({ value, compact, emptyText }: { value: string | undefined; compact?: boolean; emptyText?: string }) {
  const parsed = parseAccountValue(value);
  if (parsed.kind === 'empty') return <span className="ct-muted">{emptyText ?? '-'}</span>;
  if (parsed.kind === 'legacy') {
    return (
      <div className="acc-view">
        <CopyRow label={compact ? '예전 글' : '예전에 적은 글'} value={parsed.raw} compact={compact} />
      </div>
    );
  }
  const p = parsed.parts;
  return (
    <div className="acc-view">
      <CopyRow label="아이디" value={p.id} compact={compact} />
      <CopyRow label="비밀번호" value={p.pw} compact={compact} />
      {p.holder && (
        <div className={`acc-row${compact ? ' compact' : ''}`}>
          <span className="acc-label">관리하는 사람</span>
          <span className="acc-holder">{p.holder}</span>
        </div>
      )}
    </div>
  );
}

/** 입력칸 셋(관리하는 사람은 withHolder 일 때만) — 값은 위에서 들고 있음 */
export function AccountInputs({
  parts,
  onChange,
  withHolder,
  disabled,
  idPrefix,
}: {
  parts: AccountParts;
  onChange: (next: AccountParts) => void;
  withHolder: boolean;
  disabled?: boolean;
  idPrefix: string;
}) {
  const set = (k: keyof AccountParts, v: string) => onChange({ ...parts, [k]: v });
  const common = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false, disabled } as const;
  return (
    <div className="acc-inputs">
      <div className="form-field">
        <label htmlFor={`${idPrefix}-id`}>아이디</label>
        <input
          id={`${idPrefix}-id`}
          className="acc-mono"
          value={parts.id}
          maxLength={ACCOUNT_ID_MAX}
          onChange={(e) => set('id', e.target.value)}
          placeholder="예: admin@oo-sangsa.co.kr"
          {...common}
        />
      </div>
      <div className="form-field">
        <label htmlFor={`${idPrefix}-pw`}>비밀번호</label>
        <input
          id={`${idPrefix}-pw`}
          className="acc-mono"
          value={parts.pw}
          maxLength={ACCOUNT_PW_MAX}
          onChange={(e) => set('pw', e.target.value)}
          {...common}
        />
      </div>
      {withHolder && (
        <div className="form-field">
          <label htmlFor={`${idPrefix}-holder`}>관리하는 사람</label>
          <input
            id={`${idPrefix}-holder`}
            value={parts.holder}
            maxLength={ACCOUNT_HOLDER_MAX}
            onChange={(e) => set('holder', e.target.value)}
            placeholder="예: 홍길동(고객사 전산담당)"
            {...common}
          />
        </div>
      )}
    </div>
  );
}

/** 예전 글 안내 — 고칠 때 위에 그대로 보여 줌 */
export function LegacyNote({ raw, where }: { raw: string; where: string }) {
  return (
    <div className="acc-legacy">
      <div className="acc-legacy-title">예전에 한 칸에 적은 글</div>
      <code className="acc-val">{raw}</code>
      <div className="ct-muted">
        아래 칸에 나눠 넣고 저장하면 이 글은 칸으로 바뀌어요. 다른 내용이 섞여 있으면 {where}에 옮겨 적어 주세요.
      </div>
    </div>
  );
}

/** 상품(계약)의 마스터 계정 상자 — 늘 보임, 자기 [저장] */
export default function AccountBox({ owner, value, onChanged }: { owner: SecretOwner; value: string | undefined; onChanged: () => void }) {
  const { toast, fail } = useContractsCtx();
  const parsed = parseAccountValue(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AccountParts>(EMPTY);
  const [busy, setBusy] = useState(false);
  const idPrefix = `acc-${'contractId' in owner ? owner.contractId : owner.seatId}`;

  function startEdit() {
    setDraft(parsed.kind === 'parts' ? { ...parsed.parts } : parsed.kind === 'legacy' ? guessAccountParts(parsed.raw) : { ...EMPTY });
    setEditing(true);
  }

  async function save() {
    const problem = checkAccountParts(draft);
    if (problem) {
      toast(problem);
      return;
    }
    const next = buildAccountValue(draft);
    const before = parsed.kind === 'parts' ? buildAccountValue(parsed.parts) : parsed.kind === 'legacy' ? parsed.raw : '';
    if (next === before) {
      setEditing(false);
      return;
    }
    if (!next && !window.confirm('마스터 계정을 지울까요? 되돌릴 수 없어요.')) return;
    if (next && parsed.kind === 'legacy' && !window.confirm('예전에 한 칸에 적은 글이 지금 칸 내용으로 바뀌어요. 칸에 옮기지 않은 내용은 사라져요. 저장할까요?')) return;
    const actor = requireActor();
    if (!actor) {
      toast('이름을 적어야 저장할 수 있어요.');
      return;
    }
    setBusy(true);
    try {
      const r = await saveSecret(owner, 'account', next, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast(next ? '마스터 계정을 저장했어요.' : '마스터 계정을 지웠어요.');
      setEditing(false);
      onChanged();
    } catch {
      toast('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="acc-box">
      <div className="acc-head">
        <span className="acc-title">👤 마스터 계정</span>
        <span className="ct-muted">관리 콘솔에 들어가는 대표 계정</span>
        {!editing && (
          <button type="button" className="btn btn-ghost ct-small acc-edit-btn" onClick={startEdit}>
            {parsed.kind === 'empty' ? '넣기' : parsed.kind === 'legacy' ? '칸에 나눠 적기' : '수정'}
          </button>
        )}
      </div>
      {editing ? (
        <div className="acc-edit">
          {parsed.kind === 'legacy' && <LegacyNote raw={parsed.raw} where="상품 메모" />}
          <AccountInputs parts={draft} onChange={setDraft} withHolder disabled={busy} idPrefix={idPrefix} />
          <div className="ct-btnrow">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {busy ? '저장 중…' : '저장'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setEditing(false)}>
              취소
            </button>
          </div>
        </div>
      ) : (
        <AccountView value={value} emptyText="아직 안 적었어요. [넣기]로 아이디·비밀번호·관리하는 사람을 적어 주세요." />
      )}
    </div>
  );
}
