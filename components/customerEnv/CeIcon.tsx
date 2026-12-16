/** 고객 환경 파악 화면의 선 그림 — 글자색(currentColor)을 따름. 뜻은 옆 글자가 말하므로 읽어 주지 않음(aria-hidden) */
const PATHS = {
  pc: 'M5 5h14v10H5zM2.5 19h19M9 19l.5-1.5h5L15 19',
  network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  backup: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  account: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1.5A5.5 5.5 0 0 1 7.5 14h3a5.5 5.5 0 0 1 5.5 5.5V21M16 3.4a4 4 0 0 1 0 7.2M18.5 14.4A5.5 5.5 0 0 1 22 19.5V21',
  security: 'M12 2.5l8 3v6c0 4.6-3.2 8.2-8 10-4.8-1.8-8-5.4-8-10v-6zM8.5 12l2.5 2.5 4.5-5',
  software: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  check: 'M4 4h16v16H4zM8 12l3 3 5.5-6',
  camera: 'M4 7h3.5L9 4.5h6L16.5 7H20a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V8.5A1.5 1.5 0 0 1 4 7zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  save: 'M4 4h12.5L20 7.5V20H4zM8 4v5h7V4M8 20v-6h8v6',
  edit: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5',
  plus: 'M12 5v14M5 12h14',
  swap: 'M20 8a8.5 8.5 0 0 0-15.5 1.5M4 4.5v5h5M4 16a8.5 8.5 0 0 0 15.5-1.5M20 19.5v-5h-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5',
  warn: 'M12 3.5L22 20.5H2zM12 10v4.5M12 17.3v.4',
  close: 'M5 5l14 14M19 5L5 19',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21',
} as const;

export type CeIconName = keyof typeof PATHS;

export default function CeIcon({ name, size = 18 }: { name: CeIconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
