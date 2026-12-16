/**
 * IT 운영 보고서 — 접수를 IT 관리영역 7개 중 하나로 나누기(순수). 근거는 접수 글자뿐(제목·요약·품목·모델)이라 **어림 분류**.
 * 한 접수 = 한 영역(합계가 접수 건수와 같게). 아래 순서대로 처음 맞는 영역 — 구체적인 영역(저장·백업, 보안, 계정, 네트워크, 소프트웨어)을 먼저 봄. 같은 영역이 두 번 나와도 됨.
 * 낱말이 하나도 안 맞으면 품목이 PC·모니터 꼴이면 PC·노트북, 그 밖은 'etc'(영역 못 정함 — 종이에 따로 셈).
 * 영역의 "상태"는 접수로 정하지 않음 — 고객 환경 파악 점검 결과 또는 담당자(기본 '미확인').
 */
import type { OpsAreaKey } from './types';

const AREA_WORDS: ReadonlyArray<[OpsAreaKey, readonly string[]]> = [
  ['backup', ['백업', '복구', '복원', '데이터유실', '파일삭제', '삭제된파일', '날아', '유실', '휴지통', 'nas', '나스', '시놀로지', 'synology', '큐냅', 'qnap', '저장공간', '용량', '외장하드']],
  ['security', ['백신', '보안', '바이러스', '악성', '랜섬', '방화벽', '디펜더', '알약', '해킹', '스팸', '업데이트', '패치']],
  ['account', ['계정', '로그인', '비밀번호', '암호', '패스워드', '권한', '인증', '잠김', '잠금', '아이디', 'otp']],
  ['network', ['인터넷', '네트워크', '와이파이', 'wifi', '랜선', '랜카드', '공유기', '허브', 'ip충돌', 'dns', 'vpn', '공유폴더', '네트워크드라이브', '접속불가', '끊김']],
  ['pc', ['부팅', '블루스크린', '하드디스크', 'hdd', 'ssd', '디스크']],
  ['software', ['프로그램', '한글', '한컴', '오피스', 'office', '엑셀', '아웃룩', '파워포인트', '라이선스', '라이센스', '정품', '윈도우', 'windows', '캐드', '포토샵', '어도비', 'adobe', '재설치']],
  ['asset', ['교체', '반납', '회수', '증설', '이전설치', '신규설치', '추가설치', '설치요청', '자산', '임대', '재배치', '이설']],
  [
    'pc',
    ['전원', '느림', '느려', '멈춤', '먹통', '모니터', '화면', '키보드', '마우스', '프린터', '인쇄', '스캔', '소리', '스피커', '마이크', '배터리', '충전', '드라이버', '노트북', '데스크탑', '컴퓨터', '본체', '웹캠', '카메라'],
  ],
];

const PC_ITEM = /데스크|노트북|맥북|본체|조립|미니pc|모니터|pc|컴퓨터|올인원/;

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
  if (PC_ITEM.test(item)) return 'pc';
  return 'etc';
}
