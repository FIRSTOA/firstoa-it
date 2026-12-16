/**
 * IT 운영 보고서 — 접수를 IT 관리영역 7개 중 하나로 나누기(순수). 근거는 접수 글자뿐(제목·요약·품목·모델)이라 **어림 분류**.
 * 한 접수 = 한 영역(합계가 접수 건수와 같게). 아래 순서대로 처음 맞는 영역 — 구체적인 영역(백업·보안·계정·NAS·네트워크)을 먼저 봄.
 * 낱말이 하나도 안 맞으면 품목이 PC·모니터 꼴이면 PC·노트북, NAS 꼴이면 NAS, 그 밖은 'etc'(영역 못 정함 — 종이에 따로 셈).
 * 영역의 "상태"(정상·주의·조치 필요)는 자동으로 정하지 않음 — 담당자가 고름(기본 '미확인').
 */
import type { OpsAreaKey } from './types';

const AREA_WORDS: ReadonlyArray<[OpsAreaKey, readonly string[]]> = [
  ['backup', ['백업', '복구', '복원', '데이터유실', '파일삭제', '삭제된파일', '날아', '유실', '휴지통']],
  ['security', ['백신', '보안', '바이러스', '악성', '랜섬', '방화벽', '디펜더', '알약', '해킹', '스팸', '업데이트', '패치']],
  ['account', ['계정', '로그인', '비밀번호', '암호', '패스워드', '권한', '인증', '잠김', '잠금', '아이디', 'otp']],
  ['nas', ['nas', '나스', '시놀로지', 'synology', '큐냅', 'qnap', '저장공간', '용량', '외장하드', '하드디스크', 'hdd', 'ssd', '디스크']],
  ['network', ['인터넷', '네트워크', '와이파이', 'wifi', '랜선', '랜카드', '공유기', '허브', 'ip충돌', 'dns', 'vpn', '공유폴더', '네트워크드라이브', '접속불가', '끊김']],
  ['asset', ['교체', '반납', '회수', '증설', '이전설치', '신규설치', '추가설치', '설치요청', '자산', '임대', '재배치', '이설']],
  [
    'pc',
    ['부팅', '전원', '블루스크린', '느림', '느려', '멈춤', '먹통', '모니터', '화면', '키보드', '마우스', '프린터', '인쇄', '스캔', '소리', '스피커', '마이크', '배터리', '충전', '한글', '오피스', '엑셀', '프로그램', '드라이버', '노트북', '데스크탑', '컴퓨터', '본체', '웹캠', '카메라', '윈도우'],
  ],
];

const PC_ITEM = /데스크|노트북|맥북|본체|조립|미니pc|모니터|pc|컴퓨터|올인원/;
const NAS_ITEM = /nas|나스|시놀로지|synology|큐냅|qnap/;

function squash(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '');
}

/** 접수 글자 → 영역 열쇠(못 정하면 'etc') */
export function areaOf(t: { title: string; summary: string; item: string; model: string }): OpsAreaKey | 'etc' {
  const text = squash(`${t.title} ${t.summary} ${t.item} ${t.model}`);
  for (const [key, words] of AREA_WORDS) {
    if (words.some((w) => text.includes(w))) return key;
  }
  const item = squash(`${t.item} ${t.model}`);
  if (NAS_ITEM.test(item)) return 'nas';
  if (PC_ITEM.test(item)) return 'pc';
  return 'etc';
}
