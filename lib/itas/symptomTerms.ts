/*
 * ITAS ③-a — 증상·조치 낱말 사전(순수 — import 없음). 설계 docs/tasks/2026-12-10-itas-stage3.md §5-2.
 * tag = 같은 뜻 낱말 묶음의 열쇠, label = 화면에 보이는 이름, words = 소문자로 비교하는 낱말들.
 * 낱말은 한글·영숫자만(PostgREST or 문법·ilike 와일드카드가 깨지지 않게 — % _ , ( ) . 없음).
 */
export type TermTag = { tag: string; label: string; words: readonly string[] };

export const SYMPTOM_TAGS: readonly TermTag[] = [
  { tag: 'share', label: '공유폴더', words: ['공유폴더', '공유', '네트워크드라이브', 'smb', '접속불가'] },
  { tag: 'printer', label: '프린터·인쇄', words: ['프린터', '프린트', '인쇄', '출력', '복합기', '토너', '드라이버'] },
  { tag: 'scan', label: '스캔', words: ['스캔', '스캐너'] },
  { tag: 'network', label: '인터넷·네트워크', words: ['인터넷', '네트워크', '와이파이', 'wifi', '랜선', '랜카드', 'ip', '공유기', '인터넷끊김'] },
  { tag: 'remote', label: '원격접속', words: ['원격', '원격접속', '애니데스크', 'anydesk', '팀뷰어', 'teamviewer', 'rdp', '원격데스크톱'] },
  { tag: 'boot', label: '부팅', words: ['부팅', '전원', '켜지지', '안켜', '안켜짐', '재부팅', '무한재부팅'] },
  { tag: 'bsod', label: '블루스크린', words: ['블루스크린', 'bsod', '오류코드', '튕김'] },
  { tag: 'slow', label: '느림', words: ['느림', '느려', '느려요', '버벅', '렉', '멈춤', '먹통', '응답없음'] },
  { tag: 'display', label: '모니터·화면', words: ['모니터', '화면', '디스플레이', '해상도', '깜빡', '검은화면', '블랙스크린', 'hdmi', '듀얼모니터'] },
  { tag: 'sound', label: '소리', words: ['소리', '스피커', '마이크', '음성', '오디오', '헤드셋'] },
  { tag: 'input', label: '키보드·마우스', words: ['키보드', '마우스', '터치패드'] },
  { tag: 'mail', label: '메일', words: ['메일', '아웃룩', 'outlook', '이메일', '메일수신', '메일발송'] },
  { tag: 'office', label: '한글·오피스', words: ['한글', '한컴', '오피스', '엑셀', '워드', '파워포인트', 'excel', 'office'] },
  { tag: 'update', label: '윈도우 업데이트', words: ['업데이트', '윈도우업데이트', '업그레이드', '패치'] },
  { tag: 'login', label: '로그인·암호', words: ['로그인', '비밀번호', '암호', '계정', '잠김', '패스워드', '인증'] },
  { tag: 'security', label: '백신·보안', words: ['백신', '보안', '바이러스', '악성코드', '랜섬', '방화벽', '디펜더'] },
  { tag: 'install', label: '프로그램 설치', words: ['설치', '재설치', '프로그램', '라이선스', '인증키', '정품'] },
  { tag: 'recover', label: '파일 복구', words: ['복구', '복원', '삭제', '데이터', '백업', '날아', '유실'] },
  { tag: 'nas', label: 'NAS', words: ['nas', '나스', '시놀로지', 'synology', '큐냅', 'qnap'] },
  { tag: 'disk', label: '저장장치', words: ['하드', 'hdd', 'ssd', '디스크', '용량', '저장장치', '포맷'] },
  { tag: 'battery', label: '배터리·충전', words: ['배터리', '충전', '어댑터', '충전기'] },
];

export const ACTION_TAGS: readonly TermTag[] = [
  { tag: 'reboot', label: '재부팅', words: ['재부팅', '다시시작', '재시작'] },
  { tag: 'driver', label: '드라이버 재설치', words: ['드라이버', '드라이버재설치', '드라이버설치'] },
  { tag: 'credential', label: '자격 증명 삭제', words: ['자격증명', '자격 증명', '저장된암호', '암호삭제'] },
  { tag: 'sharing', label: '공유 설정', words: ['공유설정', '네트워크검색', '파일및프린터', '권한', '공유폴더'] },
  { tag: 'ip', label: 'IP·네트워크 재설정', words: ['ip', 'dns', '랜선', '공유기', '네트워크초기화', '네트워크재설정'] },
  { tag: 'cable', label: '케이블·연결 확인', words: ['케이블', '연결확인', '재연결', '포트'] },
  { tag: 'reinstall', label: '프로그램 재설치', words: ['재설치', '삭제후설치', '다시설치'] },
  { tag: 'format', label: '포맷·윈도우 재설치', words: ['포맷', '초기화', '윈도우재설치', '복원지점'] },
  { tag: 'updating', label: '업데이트', words: ['업데이트', '패치', '최신'] },
  { tag: 'remote', label: '원격 처리', words: ['원격', '원격접속', '애니데스크', '팀뷰어'] },
  { tag: 'visit', label: '방문', words: ['방문', '현장', '출장'] },
  { tag: 'password', label: '암호 재설정', words: ['비밀번호', '암호변경', '암호재설정', '계정'] },
];

/** 낱말로 안 쓰는 흔한 말 */
export const STOP_WORDS: readonly string[] = [
  '접수', '문의', '요청', '확인', '부탁', '관련', '현재', '증상', '안녕하세요', '감사합니다', '이후', '오늘', '어제', '내일',
  '있음', '없음', '해당', '사용', '문제', '발생', '진행', '처리', '합니다', '해주세요', '바랍니다', '입니다', '있습니다', '않음', '안됨', '안돼요', '안되요',
  'the', 'and', 'pc', '업체', '고객', '담당자', '연락',
];
