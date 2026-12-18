'use server';

/**
 * 기기 상세 창 전용 — 앱 DB 오버홀 사양 덧입힘(설계 2026-12-19-inventory-write-to-db.md B3).
 * 읽기만(쓰기·시트·revalidatePath 0). 기기 한 대당 앱 DB 질의 1번(readOverhaulLatestForExport — oursOnly 를 거침, 불변식 F).
 * 영업웹 창구(it-device/1)와 같은 판정(buildDeviceExport)을 그대로 불러 두 화면 사양이 같게. 결과는 이 화면 전용.
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { readOverhaulLatestForExport, type OverhaulExportRecord } from '@/lib/overhaulSpec/store';
import { buildDeviceExport } from '@/lib/stockExport/deviceBuild';
import type { Asset } from '@/lib/types';

export type DetailSpecInput = {
  assetId: string;
  category: string;
  serialNo: string;
  overhaulDate: string;
  history: string;
  os: string;
  cpu: string;
  motherboard: string;
  ram: string;
  gpu: string;
  ssd: string;
  hdd: string;
  caseName: string;
  power: string;
};

export type DetailSpecResult =
  | { use: false; warning: 'serial_mismatch' | '' }
  | {
      use: true;
      at: string | null;
      os: string;
      cpu: string;
      mainboard: string;
      memory: string;
      gpu: string;
      ssd: string;
      hdd: string;
      caseName: string;
      power: string;
    };

const NONE: DetailSpecResult = { use: false, warning: '' };
const s = (v: unknown, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '');

export async function getAssetOverhaulSpec(input: DetailSpecInput): Promise<DetailSpecResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return NONE;
  const category = s(input?.category, 20);
  if (category !== '노트북' && category !== '데스크탑') return NONE;
  const key = overhaulAssetKey(s(input?.assetId, 60));
  if (!key || !isSupabaseConfigured()) return NONE;
  let record: OverhaulExportRecord | null = null;
  try {
    record = await readOverhaulLatestForExport(key);
  } catch {
    return NONE; // 읽기 실패 — 상세 창은 시트 값 그대로
  }
  if (!record) return NONE;
  const asset = {
    assetId: s(input.assetId, 60),
    category,
    serialNo: s(input.serialNo, 80),
    overhaulDate: s(input.overhaulDate, 40),
    history: s(input.history, 20000),
    os: s(input.os),
    cpu: s(input.cpu),
    motherboard: s(input.motherboard),
    ram: s(input.ram),
    gpu: s(input.gpu),
    ssd: s(input.ssd),
    hdd: s(input.hdd),
    caseName: s(input.caseName),
    power: s(input.power),
  } as unknown as Asset;
  const built = buildDeviceExport({ asset, record, recordFailed: false, now: Date.now() });
  if (built.warnings.includes('serial_mismatch')) return { use: false, warning: 'serial_mismatch' };
  if (built.specFrom !== 'overhaul') return NONE;
  const d = built.device;
  return {
    use: true,
    at: built.specAt,
    os: d.os,
    cpu: d.cpu,
    mainboard: d.mainboard,
    memory: d.memory,
    gpu: d.gpu,
    ssd: d.ssd,
    hdd: d.hdd,
    caseName: d.case,
    power: d.power,
  };
}
