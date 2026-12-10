/*
 * ITAS ⑥-a 기본 양식 2개(순수) — 설계 §7-1 글 그대로(사용자 본보기, IT 확인본). 글을 고치면 rev 를 올릴 것(이미 낸 점검표는 스냅숏이라 그대로).
 * 양식 글에 실제 업체·사람·IP 를 넣지 말 것(`\\192.168.0.100\공유폴더` 는 일반 예시 주소).
 */
import type { ChecklistBody, ChecklistTemplate, CkCell } from './types';

const blankCell = (label: string): CkCell => ({ label, kind: 'blank', options: [], other: false });
const checkCell = (label: string, options: string[], other = false): CkCell => ({ label, kind: 'check', options, other });

const SHARE_FOLDER_BODY: ChecklistBody = {
  v: 1,
  title: '공유폴더가 안 열릴 때 현장 점검표',
  subtitle: '비전공자용 · 위에서부터 차례대로 확인하세요.',
  warning:
    '**중요:** Windows 11 26H2라고 해서 SMB1을 바로 켜지 않습니다. 먼저 주소·계정·권한·보안 설정을 확인하고, !!아주 오래된 장비가 SMB1만 지원할 때만 마지막에 임시 테스트!!합니다.',
  boxes: [
    {
      title: '공유장비와 연결되는지 확인',
      lines: [
        { k: 'text', t: '키보드에서 **Windows 키 + R**을 누르고 아래 주소 입력:' },
        { k: 'code', t: '\\\\192.168.0.100\\공유폴더' },
        { k: 'note', t: '※ 숫자와 폴더 이름은 현장 장비 정보로 바꿉니다.' },
      ],
      outcomes: [
        { when: '열림', then: 'SMB1 문제 아님', tone: 'ok' },
        { when: '로그인창', then: '2번으로', tone: 'bad' },
        { when: '주소를 찾을 수 없음', then: '케이블·Wi-Fi·IP 확인', tone: 'bad' },
      ],
      foot: null,
    },
    {
      title: '아이디와 비밀번호 확인',
      lines: [
        { k: 'bullet', t: 'NAS/서버용 아이디와 비밀번호를 다시 입력' },
        { k: 'bullet', t: '대소문자와 한/영 키 확인' },
        { k: 'bullet', t: '기존 암호가 저장되어 있으면 **자격 증명 관리자**에서 삭제 후 재입력' },
      ],
      outcomes: [],
      foot: { t: '**액세스 거부** → 아이디가 있어도 해당 폴더 권한이 없을 수 있음. 관리자에게 권한 확인 요청', tone: 'bad' },
    },
    {
      title: 'Windows 공유 설정 확인',
      lines: [
        { k: 'bullet', t: '설정 → 네트워크 및 인터넷 → 현재 연결 → **개인 네트워크**' },
        { k: 'bullet', t: '고급 공유 설정 → **네트워크 검색 켬**' },
        { k: 'bullet', t: '고급 공유 설정 → **파일 및 프린터 공유 켬**' },
        { k: 'bullet', t: '다른 PC도 같은 증상인지 확인' },
      ],
      outcomes: [
        { when: '한 PC만 안 됨', then: '그 PC 설정 문제 가능성', tone: 'ok' },
        { when: '모두 안 됨', then: 'NAS/서버 또는 네트워크 점검', tone: 'bad' },
      ],
      foot: null,
    },
    {
      title: '오류 문구를 사진으로 남기기',
      lines: [
        { k: 'bullet', t: '**아이디/암호 오류** → 계정 확인' },
        { k: 'bullet', t: '**액세스 거부** → 폴더 권한 확인' },
        { k: 'bullet', t: '**보안 정책/서명 오류** → 담당자가 SMB Signing·Guest 인증 확인' },
        { k: 'bullet', t: '**경로 없음** → IP·폴더명·네트워크 확인' },
      ],
      outcomes: [],
      foot: { t: '오류창을 닫기 전에 휴대폰 사진 또는 캡처를 남깁니다. 추측으로 설정을 바꾸지 않습니다.', tone: 'info' },
    },
    {
      title: '모두 확인해도 안 될 때 안내',
      lines: [
        { k: 'head', t: '안 되는 이유 설명' },
        {
          k: 'quote',
          t: 'PC 설정과 아이디·권한을 확인했지만 연결되지 않습니다. 기존 공유장비가 오래되어 새 Windows의 보안 방식과 맞지 않거나 장비 자체에 문제가 있을 가능성이 있습니다.',
        },
        { k: 'head', t: 'NAS 제안 멘트' },
        {
          k: 'quote',
          t: '보안 설정을 낮춰 억지로 연결하기보다 NAS를 사용하면 여러 PC가 자료를 안정적으로 공유할 수 있습니다. 사용자별 권한과 자동 백업도 관리할 수 있어 현재 인원과 자료 용량에 맞는 구성을 제안드리겠습니다.',
        },
      ],
      outcomes: [],
      foot: { t: '**꼭 기록:** 오류 사진 · PC 수 · 사용자 수 · 현재 저장 위치 · 대략적인 자료 용량', tone: 'info' },
    },
    {
      title: '현장 방문 시 하지 말아야 할 것',
      lines: [
        { k: 'bullet', t: '**SMB1을 바로 켜지 않기**' },
        { k: 'bullet', t: '방화벽이나 보안 기능을 무조건 끄지 않기' },
        { k: 'bullet', t: '관리자 허락 없이 계정·권한을 바꾸지 않기' },
        { k: 'bullet', t: '공유폴더나 자료를 임의로 삭제·이동하지 않기' },
        { k: 'bullet', t: '원인을 모른 채 Windows를 초기화하지 않기' },
      ],
      outcomes: [],
      foot: { t: '**중요:** 해결되지 않으면 설정을 더 바꾸지 말고, 오류 화면과 확인 결과를 담당자에게 전달합니다.', tone: 'bad' },
    },
  ],
  flow: ['IP로 접속', '오류 사진', '계정·권한', 'Windows 공유 설정', '원인 설명 + NAS 제안', '임의 설정 변경 금지'],
  record: [
    [blankCell('Windows 버전'), blankCell('장비 IP')],
    [checkCell('IP로 접속', ['정상', '불가']), checkCell('다른 PC', ['정상', '불가'])],
    [checkCell('오류 종류', ['로그온', '권한', '경로 없음', '보안 정책'], true)],
    [blankCell('장비/모델'), checkCell('후속 조치', ['원격 확인', '재방문', 'NAS 제안'])],
    [blankCell('최종 원인')],
    [blankCell('최종 조치')],
  ],
  principle: '원칙: 설정을 함부로 바꾸지 말고, 오류 화면과 확인 결과를 남긴다.',
  shortName: '공유폴더 접속 불가 현장 점검표',
};

const BLANK_BODY: ChecklistBody = {
  v: 1,
  title: '현장 점검표',
  subtitle: '',
  warning: '',
  boxes: [{ title: '점검 내용', lines: [], outcomes: [], foot: null }],
  flow: [],
  record: [],
  principle: '',
  shortName: '현장 점검표',
};

export const BUILTIN_CHECKLISTS: readonly ChecklistTemplate[] = [
  {
    key: 'share-folder',
    rev: 1,
    title: '공유폴더가 안 열릴 때',
    keywords: ['공유폴더', '공유 폴더', '네트워크 드라이브', 'NAS', 'SMB', '액세스 거부', '경로를 찾을 수 없', '자격 증명'],
    body: SHARE_FOLDER_BODY,
    origin: 'builtin',
  },
  { key: 'blank', rev: 1, title: '빈 양식 (손으로 쓰기)', keywords: [], body: BLANK_BODY, origin: 'builtin' },
];
