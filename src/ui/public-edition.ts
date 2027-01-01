// Display values supplied by the public release adapter after admission. No private DTOs.
export const areas = {
  alpine: 'Alpine, Wyoming',
  sandy: 'Sandy City, Utah',
  anchorage: 'Anchorage, Alaska',
} as const;

export type Area = keyof typeof areas;
export type View = 'simple' | 'kanban';

export interface Source {
  platform: string;
  issuer: string;
  account?: string;
  posted?: string;
  supports: string;
  crossPost?: string;
  version?: string;
  location:
    | { kind: 'page'; href: string; page: number }
    | { kind: 'recording'; href: string; seconds: number }
    | { kind: 'post'; href: string }
    | { kind: 'unavailable'; archive?: string };
}

export interface Board {
  id: string;
  area: Area;
  name: string;
  formerNames: readonly string[];
  coverage: string;
  gaps: readonly string[];
  channels: readonly { platform: string; label: string; href: string; period: string; current: boolean }[];
}

export interface Appearance {
  id: string;
  label: string;
  title: string;
  summary?: string;
  matterId?: string;
  evidence: readonly Source[];
  outcome?: { text: string; evidence: readonly Source[] };
}

export interface Meeting {
  id: string;
  boardId: string;
  date: string;
  time?: string;
  title: string;
  kind: string;
  status: 'Announced' | 'Scheduled' | 'Held' | 'Postponed' | 'Cancelled';
  sources: readonly Source[];
  changes: readonly { date: string; text: string; sources: readonly Source[] }[];
  gaps: readonly string[];
  items: readonly Appearance[];
}

export interface Edition {
  verified: string;
  channels?: Partial<Record<Area, Board['channels']>>;
  boards: readonly Board[];
  meetings: readonly Meeting[];
}

export type Selection = {
  view: View;
  area?: Area;
  board?: Board;
  meeting?: Meeting;
  item?: Appearance;
};

export function link(view: View, area?: Area, board?: string, meeting?: string, item?: string): string {
  return '#/meetings/' + [view, area, board, meeting, item]
    .filter((part): part is string => part !== undefined).map(encodeURIComponent).join('/');
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, text?: string, className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function anchor(label: string, href: string): HTMLAnchorElement {
  const a = el('a', label);
  a.href = href;
  return a;
}
