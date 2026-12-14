import type { Metadata } from 'next';
import { getAlbum } from '@/app/shipment-prep/reportActions';
import AlbumGallery from '@/components/shipmentPrep/AlbumGallery';
import { getItasAlbum } from '@/lib/itas/album';
import { getNoticeAlbum } from '@/lib/notice/album';
import { getReceivingAlbum } from '@/lib/receivingReport/album';
import { shortDateLabel } from '@/lib/shipmentPrep';
import { getWithdrawalAlbum } from '@/lib/withdrawal/album';

export const dynamic = 'force-dynamic';

/** 링크로만 여는 화면 — 검색에 잡히지 않게(반출 확인서 그림에 전화번호가 보임 — 설계 2026-12-01 I20, 출고 준비 앨범도 같이) */
export const metadata: Metadata = { robots: { index: false, follow: false } };

const SECTION_TITLE = { fontSize: 15, margin: '16px 0 8px' } as const;

/** (2026-12-02 V8) 취소된 반출 보고 띠 — 회색, 맨 위 */
const VOID_BAND = {
  background: '#f1f5f9',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  color: '#334155',
  fontSize: 14,
  lineHeight: 1.5,
  padding: '10px 12px',
  margin: '4px 0 12px',
} as const;

/** 카톡 보고의 "📷 사진 모아보기" 공개 뷰어 — 로그인 없이 사진만 보여줍니다. */
export default async function AlbumPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  // 출고 준비 보고에 없으면 반출 보고(둘 다 uuid 라 안 겹침 — 설계 W14)
  const prep = id ? await getAlbum(id) : null;
  const wd = id && !prep ? await getWithdrawalAlbum(id) : null;
  // (2026-12-02 입고 보고 R15) 둘 다 없으면 입고 보고 — 제목·날짜·사진만(요청자 없음 T7)
  const rr = id && !prep && !wd ? await getReceivingAlbum(id) : null;
  // (2026-12-11 ITAS N24) 셋 다 없으면 ITAS 처리 사진(앨범 키 = 앨범 id, 접수 id 아님) — 업체명·접수일·처리 전/후 사진만
  const ia = id && !prep && !wd && !rr ? await getItasAlbum(id) : null;
  // (2026-12-14 공지) 넷 다 없으면 공지 사진 — 제목(title 한 칸)·사진만, 본문·방·이름 없음
  const na = id && !prep && !wd && !rr && !ia ? await getNoticeAlbum(id) : null;
  const album = prep ?? wd ?? rr ?? ia ?? na;
  // (2026-12-01 I19) 반출 보고의 영업 확인서 그림 — 있을 때만 맨 위 "📄 영업 확인서" → 아래 "📷 현장사진". 없으면 예전 화면 그대로
  // (2026-12-02 V8) 취소된 반출 보고는 그림이 [] 로 옴(잘못 고른 확인서) → 현장 사진만 + 맨 위 회색 띠
  const confirms = wd?.confirms ?? [];
  const confirmPages = confirms.reduce((n, c) => n + c.pages.length, 0);
  const voided = wd?.voided ?? null;

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '16px', background: '#fff', minHeight: '100vh' }}>
      {!album ? (
        <p style={{ color: '#64748b' }}>앨범을 찾을 수 없어요.</p>
      ) : na ? (
        <>
          <h1 style={{ fontSize: 18, margin: '4px 0 2px' }}>📢 {na.title}</h1>
          <div style={{ color: '#64748b', fontSize: 13, marginBottom: 12 }}>사진 {na.photos.length}장</div>
          <AlbumGallery photos={na.photos} title={na.title} />
        </>
      ) : ia ? (
        <>
          <h1 style={{ fontSize: 18, margin: '4px 0 2px' }}>📷 {ia.title}</h1>
          <div style={{ color: '#64748b', fontSize: 13, marginBottom: 12 }}>
            {ia.date ? `접수 ${shortDateLabel(ia.date)} · ` : ''}
            {ia.sections.length ? ia.sections.map((s) => `${s.label} ${s.photos.length}장`).join(' · ') : '사진 0장'}
          </div>
          {ia.sections.map((s) => (
            <section key={s.label} style={{ marginBottom: 12 }}>
              <h2 style={SECTION_TITLE}>
                📷 {s.label} {s.photos.length}장
              </h2>
              <AlbumGallery photos={s.photos} title={`${ia.title} · ${s.label}`} />
            </section>
          ))}
        </>
      ) : (
        <>
          {voided && (
            <div role="status" style={VOID_BAND}>
              🚫 이 반출 보고는 취소됐어요(잘못 올림).
              {voided.replacementId ? (
                <>
                  {' '}
                  맞는 보고 사진은{' '}
                  <a href={`/album?id=${encodeURIComponent(voided.replacementId)}`} style={{ color: '#4f46e5', fontWeight: 600 }}>
                    여기
                  </a>
                  에서 봐 주세요.
                </>
              ) : null}
            </div>
          )}
          <h1 style={{ fontSize: 18, margin: '4px 0 2px' }}>📷 {album.title}</h1>
          <div style={{ color: '#64748b', fontSize: 13, marginBottom: 12 }}>
            {album.date ? `${shortDateLabel(album.date)} · ` : ''}
            {confirmPages > 0 ? `현장사진 ${album.photos.length}장 · 확인서 ${confirmPages}장` : `사진 ${album.photos.length}장`}
          </div>
          {confirmPages > 0 ? (
            <>
              <h2 style={SECTION_TITLE}>📄 영업 확인서</h2>
              {confirms.map((c) => (
                <section key={c.confirmId} style={{ marginBottom: 12 }}>
                  <div style={{ color: '#334155', fontSize: 13, marginBottom: 6 }}>
                    {c.label} · {c.pages.length}장
                  </div>
                  <AlbumGallery photos={c.pages} title={c.label} />
                </section>
              ))}
              <h2 style={SECTION_TITLE}>📷 현장사진</h2>
              <AlbumGallery photos={album.photos} title={album.title} />
            </>
          ) : (
            <AlbumGallery photos={album.photos} title={album.title} />
          )}
        </>
      )}
    </main>
  );
}
