'use client';

import { useState } from 'react';
import PhotoLightbox from '@/components/PhotoLightbox';
import { resizeImageFile } from '@/lib/imageResize';
import {
  CE_CAPTION_MAX,
  CE_FIELDS,
  CE_LICENSES,
  CE_MODEL_MAX,
  CE_NOTE_MAX,
  CE_PHOTO_MAX_BYTES,
  CE_PHOTOS_MAX,
  CE_VENDOR_MAX,
  type CeAreaKey,
  type CeLicense,
} from '@/lib/customerEnv/types';
import CeIcon from './CeIcon';
import { newId, type DraftDevice, type DraftPhoto } from './draft';

type Props = {
  area: CeAreaKey;
  index: number;
  device: DraftDevice;
  /** 하나뿐이고 비어 있으면 삭제 단추를 안 보임 */
  canRemove: boolean;
  onChange: (fn: (d: DraftDevice) => DraftDevice) => void;
  onRemove: () => void;
};

async function readPhoto(file: File): Promise<string> {
  let r = await resizeImageFile(file);
  if (r.base64.length * 0.75 > CE_PHOTO_MAX_BYTES) r = await resizeImageFile(file, 1600, 0.55);
  if (r.base64.length * 0.75 > CE_PHOTO_MAX_BYTES) throw new Error('too_big');
  return r.base64;
}

/** 파일 고르기 단추 — 같은 사진을 다시 골라도 잡히게 값을 비움 */
function PickButton({ icon, label, className, camera, multiple, off, onFiles }: { icon: 'plus' | 'camera' | 'swap'; label: string; className: string; camera?: boolean; multiple?: boolean; off?: boolean; onFiles: (f: File[]) => void }) {
  return (
    <label className={`${className}${off ? ' is-off' : ''}`} aria-disabled={off}>
      <CeIcon name={icon} size={16} />
      {label}
      <input
        type="file"
        accept="image/*"
        {...(camera ? { capture: 'environment' as const } : {})}
        multiple={multiple}
        disabled={off}
        aria-label={label}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

/** 장비(소프트웨어 영역은 프로그램) 하나 — 제조사·모델명·비고 + 현장 사진 */
export default function DeviceCard({ area, index, device: d, canRemove, onChange, onRemove }: Props) {
  const f = CE_FIELDS[area];
  const [zoom, setZoom] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<DraftDevice>) => onChange((x) => ({ ...x, ...patch }));
  const setPhoto = (id: string, patch: Partial<DraftPhoto>) => onChange((x) => ({ ...x, photos: x.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const full = d.photos.length >= CE_PHOTOS_MAX;

  const add = async (files: File[]) => {
    setError('');
    setReading(true);
    let failed = 0;
    const room = CE_PHOTOS_MAX - d.photos.length;
    for (const file of files.slice(0, room)) {
      try {
        const base64 = await readPhoto(file);
        onChange((x) => ({ ...x, photos: [...x.photos, { id: newId(), path: '', caption: '', url: `data:image/jpeg;base64,${base64}`, base64 }] }));
      } catch {
        failed += 1;
      }
    }
    setReading(false);
    const notes: string[] = [];
    if (failed) notes.push(`${failed}장을 읽지 못했어요(JPG·PNG 사진으로 올려 주세요)`);
    if (files.length > room) notes.push(`사진은 ${CE_PHOTOS_MAX}장까지라 ${files.length - room}장은 뺐어요`);
    setError(notes.join(' · '));
  };
  const replace = async (id: string, file: File) => {
    setError('');
    setReading(true);
    try {
      const base64 = await readPhoto(file);
      setPhoto(id, { path: '', url: `data:image/jpeg;base64,${base64}`, base64 });
    } catch {
      setError('그 사진을 읽지 못했어요(JPG·PNG 사진으로 올려 주세요)');
    } finally {
      setReading(false);
    }
  };

  const listId = `ce-v-${area}`;
  const addButtons = (
    <>
      <PickButton icon="camera" label="사진 찍기" className="ce-btn ce-touch" camera off={full || reading} onFiles={(x) => void add(x)} />
      <PickButton icon="plus" label="사진 추가" className="ce-btn accent" multiple off={full || reading} onFiles={(x) => void add(x)} />
    </>
  );

  return (
    <section className="ce-device" aria-label={`${f.unit} ${index + 1}`}>
      <div className="ce-device-head">
        <h4>
          {f.unit} {index + 1}
        </h4>
        {canRemove ? (
          <button
            type="button"
            className="ce-btn small"
            onClick={() => {
              const what = [d.vendor, d.model].filter(Boolean).join(' ') || `${f.unit} ${index + 1}`;
              if (window.confirm(`${what}을(를) 지울까요?${d.photos.length ? ` 사진 ${d.photos.length}장도 같이 지워져요.` : ''}\n[저장]을 눌러야 실제로 지워져요.`)) onRemove();
            }}
          >
            <CeIcon name="trash" size={15} />
            {f.unit} 삭제
          </button>
        ) : null}
      </div>

      <div className={`ce-fields${area === 'software' ? ' two' : ''}`}>
        <label className="ce-field">
          <span>{f.vendor}</span>
          <input className="ce-input" list={listId} maxLength={CE_VENDOR_MAX} placeholder="고르거나 직접 입력" value={d.vendor} onChange={(e) => set({ vendor: e.target.value })} />
        </label>
        <label className="ce-field">
          <span>{f.model}</span>
          <input className="ce-input" maxLength={CE_MODEL_MAX} value={d.model} onChange={(e) => set({ model: e.target.value })} />
        </label>
        {area === 'software' ? (
          <>
            <label className="ce-field">
              <span>라이선스 형태</span>
              <select className="ce-input" value={d.license} onChange={(e) => set({ license: e.target.value as CeLicense | '' })}>
                <option value="">골라 주세요</option>
                {CE_LICENSES.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            <label className="ce-field">
              <span>사용 수량</span>
              <input className="ce-input" inputMode="numeric" maxLength={6} value={d.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, '') })} />
            </label>
            <label className="ce-field">
              <span>만료일</span>
              <input className="ce-input" type="date" max="2099-12-31" value={d.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} />
            </label>
          </>
        ) : null}
        <label className="ce-field wide">
          <span>비고</span>
          <textarea className="ce-input" rows={2} maxLength={CE_NOTE_MAX} value={d.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>
      <datalist id={listId}>
        {f.vendors.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>

      <div className="ce-photos">
        <div className="ce-photos-head">
          <CeIcon name="camera" size={19} />
          <h5>현장 사진</h5>
          {d.photos.length ? (
            <small>
              {d.photos.length}/{CE_PHOTOS_MAX}장
            </small>
          ) : (
            addButtons
          )}
        </div>
        {d.photos.map((p, i) => (
          <div className="ce-photo" key={p.id}>
            <button type="button" className="ce-photo-img" onClick={() => setZoom(i)} aria-label={`사진 ${i + 1} 크게 보기`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.caption || `현장 사진 ${i + 1}`} loading="lazy" />
              {p.path ? null : <em>저장 전</em>}
            </button>
            <div className="ce-photo-side">
              <label>
                <span>사진 설명</span>
                <input className="ce-input" maxLength={CE_CAPTION_MAX} value={p.caption} onChange={(e) => setPhoto(p.id, { caption: e.target.value })} />
              </label>
              <div className="ce-photo-btns">
                {i === d.photos.length - 1 ? addButtons : null}
                <PickButton icon="swap" label="교체" className="ce-btn" off={reading} onFiles={(x) => void replace(p.id, x[0])} />
                <button
                  type="button"
                  className="ce-btn"
                  disabled={reading}
                  onClick={() => {
                    if (!p.path || window.confirm('이 사진을 지울까요? [저장]을 눌러야 실제로 지워져요.')) onChange((x) => ({ ...x, photos: x.photos.filter((y) => y.id !== p.id) }));
                  }}
                >
                  <CeIcon name="trash" size={16} />
                  삭제
                </button>
              </div>
            </div>
          </div>
        ))}
        {reading ? (
          <p className="ce-hint" role="status">
            사진을 읽는 중이에요…
          </p>
        ) : null}
        {error ? (
          <p className="ce-err" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {zoom !== null && d.photos.length ? (
        <PhotoLightbox photos={d.photos.map((p) => ({ url: p.url }))} startIndex={Math.min(zoom, d.photos.length - 1)} title="현장 사진" onClose={() => setZoom(null)} />
      ) : null}
    </section>
  );
}
