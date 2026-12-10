/**
 * 영업웹 기기 상세 사양 창구 — 응답 만들기(순수, 설계 2026-12-10-it-device-spec-export.md §1·§1-5·§2-1 · DV9~DV14).
 * server-only 아님(시험·서버 공용). 시트·DB 안 읽음 — 입력은 서버가 이미 읽은 값.
 *
 * **칸 이름을 적어 옮겨 담음 — `...asset`·`...record` 펼치기 금지.** Asset 에 칸이 늘어도 시리얼·업체명·위치·구입처·매입가·담당자·비고·예약자가
 * 저절로 나가지 않게(시리얼·비고는 "같은 PC 확인"·"들어온 날 찾기"에만 쓰고 응답엔 안 담음).
 */
import { kstTodayOf, checkSerial, findBaseDate, judgeVerdict } from '@/lib/overhaulSpec/judge';
import { parseOverhaulDateText } from '@/lib/overhaulSpec/config';
import type { Asset } from '@/lib/types';
import {
  DEVICE_NOT_TRACKED,
  DEVICE_SERIAL_MISMATCH,
  DEVICE_TEXT_MAX,
  type DeviceExportCore,
  type DeviceExportDevice,
  type DeviceExportWarning,
  type DeviceOverhaulRecord,
  type DeviceSpecFrom,
  type DeviceSpecStatus,
} from './deviceTypes';

export type BuildDeviceInput = {
  asset: Asset;
  /** 앱 DB 가장 최근 기록(없으면 null). 읽기에 실패했으면 null + recordFailed */
  record: DeviceOverhaulRecord | null;
  recordFailed: boolean;
  now: number;
  /** 시험용 — 기본은 deviceTypes 의 스위치 */
  serialMismatch?: 'blank' | 'warn';
};

/** 사람이 적은 글 정리 — 줄바꿈은 공백으로, 그 밖 제어 문자는 뗌, 앞뒤 공백 뗌, 300자에서 자름 */
export function cleanDeviceText(v: unknown): string {
  return String(v ?? '')
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .trim()
    .slice(0, DEVICE_TEXT_MAX);
}

type Parts = {
  os: string;
  cpu: string;
  mainboard: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  case: string;
  power: string;
};

const EMPTY_PARTS: Parts = { os: '', cpu: '', mainboard: '', memory: '', gpu: '', ssd: '', hdd: '', case: '', power: '' };

const hasAny = (p: Parts) => Object.values(p).some((v) => v !== '');

function partsFromRecord(r: DeviceOverhaulRecord): Parts {
  return {
    os: cleanDeviceText(r.os),
    cpu: cleanDeviceText(r.cpu),
    mainboard: cleanDeviceText(r.board),
    memory: cleanDeviceText(r.memory),
    gpu: cleanDeviceText(r.gpu),
    ssd: cleanDeviceText(r.ssd),
    hdd: cleanDeviceText(r.hdd),
    case: cleanDeviceText(r.caseName),
    power: cleanDeviceText(r.power),
  };
}

function partsFromAsset(a: Asset): Parts {
  return {
    os: cleanDeviceText(a.os),
    cpu: cleanDeviceText(a.cpu),
    mainboard: cleanDeviceText(a.motherboard),
    memory: cleanDeviceText(a.ram),
    gpu: cleanDeviceText(a.gpu),
    ssd: cleanDeviceText(a.ssd),
    hdd: cleanDeviceText(a.hdd),
    case: cleanDeviceText(a.caseName),
    power: cleanDeviceText(a.power),
  };
}

function screenOf(a: Asset): string {
  const s = cleanDeviceText(a.screen);
  return s === '-' ? '' : s;
}

export function buildDeviceExport(input: BuildDeviceInput): DeviceExportCore {
  const a = input.asset;
  const category = String(a.category ?? '');
  const isPc = category === '노트북' || category === '데스크탑';
  const warnings: DeviceExportWarning[] = [];
  const today = kstTodayOf(input.now);

  let parts: Parts = EMPTY_PARTS;
  let specFrom: DeviceSpecFrom = 'none';
  let specAt: string | null = null;

  if (isPc) {
    const rec = input.record;
    const dbParts = rec ? partsFromRecord(rec) : EMPTY_PARTS;
    const shParts = partsFromAsset(a);
    const dbHas = !!rec && hasAny(dbParts);
    const shHas = hasAny(shParts);
    const dbDate = dbHas && rec ? rec.overhaulDate || null : null;
    const shDate = shHas ? parseOverhaulDateText(a.overhaulDate ?? '') : null;

    let pick: DeviceSpecFrom = 'none';
    if (dbHas && shHas) pick = shDate && (!dbDate || shDate > dbDate) ? 'sheet' : 'overhaul';
    else if (dbHas) pick = 'overhaul';
    else if (shHas) pick = 'sheet';

    if (pick === 'overhaul' && rec) {
      parts = dbParts;
      specFrom = 'overhaul';
      specAt = dbDate;
      const serialState = checkSerial(rec.serialRaw, String(a.serialNo ?? '')).state;
      if (serialState === 'different') {
        if ((input.serialMismatch ?? DEVICE_SERIAL_MISMATCH) === 'blank') {
          parts = EMPTY_PARTS;
          specFrom = 'none';
          specAt = null;
          warnings.push('serial_mismatch');
        } else {
          warnings.push('serial_check_needed');
        }
      }
    } else if (pick === 'sheet') {
      parts = shParts;
      specFrom = 'sheet';
      specAt = shDate;
    }

    if (specFrom !== 'none') {
      const base = findBaseDate({
        assetId: String(a.assetId ?? ''),
        serials: [],
        history: String(a.history ?? ''),
        withdrawals: [],
        movements: [],
        today,
      });
      const v = judgeVerdict(specAt, base, today).state;
      if (v === 'before' || v === 'same_day') warnings.push('spec_before_return');
    }
    if (input.recordFailed) warnings.push('overhaul_db_unavailable');
  }

  const isNotebook = category === '노트북';
  const hasScreen = isNotebook || category === '모니터' || category === '빔프로젝트';
  const device: DeviceExportDevice = {
    assetId: cleanDeviceText(a.assetId),
    category,
    status: cleanDeviceText(a.status),
    brand: cleanDeviceText(a.brand),
    model: cleanDeviceText(a.model),
    specLabel: cleanDeviceText(a.specLabel),
    os: parts.os,
    cpu: parts.cpu,
    mainboard: isNotebook ? '' : parts.mainboard, // 노트북의 보드 칸은 PC 모델 글이라 안 보냄(설계 §1-2)
    memory: parts.memory,
    gpu: parts.gpu,
    ssd: parts.ssd,
    hdd: parts.hdd,
    case: isNotebook ? '' : parts.case,
    power: parts.power,
    screen: hasScreen ? screenOf(a) : '',
  };

  const tracked = (DEVICE_NOT_TRACKED as Record<string, readonly string[]>)[category] ?? [];
  const specStatus: DeviceSpecStatus = warnings.includes('serial_mismatch') ? 'mismatch' : specFrom === 'none' ? 'none' : 'ok';
  return { device, specStatus, specFrom, specAt, warnings, notTracked: [...tracked] };
}
