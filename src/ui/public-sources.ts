import { anchor, el, type Source } from './public-edition';

function publicUrl(raw: string): URL | null {
  if (!/^https:\/\//i.test(raw) || /[\s\\]/u.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

export function external(label: string, href: string): HTMLElement {
  const url = publicUrl(href);
  if (!url) return el('span', label + ' · Link unavailable');
  const a = anchor(label, url.href);
  a.rel = 'noreferrer';
  return a;
}

function citation({ platform, location }: Source): HTMLElement {
  const unavailable = el('span', platform + ' · Link unavailable');
  if (location.kind === 'unavailable') {
    if (location.archive) unavailable.append(' · ', external('Public archive', location.archive));
    return unavailable;
  }
  const url = publicUrl(location.href);
  if (!url) return unavailable;
  let label = platform;
  if (location.kind === 'page') {
    if (!Number.isSafeInteger(location.page) || location.page < 1) return unavailable;
    url.hash = 'page=' + location.page;
    label += ' · Page ' + location.page;
  } else if (location.kind === 'recording') {
    const t = location.seconds;
    if (!Number.isSafeInteger(t) || t < 0) return unavailable;
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(url.hostname)) {
      url.searchParams.delete('start');
      url.searchParams.set('t', t + 's');
      url.hash = '';
    } else {
      url.hash = 't=' + t;
    }
    label += ' · ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  } else if (location.kind !== 'post') return unavailable;
  return external(label, url.href);
}

export function sourceList(sources: readonly Source[]): HTMLElement {
  if (!sources.length) return el('p', 'No verified source available.', 'wd-gap');
  const section = el('section', undefined, 'wd-sources');
  section.append(el('h3', 'Verified sources'));
  const list = el('ul');
  for (const source of sources) {
    const item = el('li');
    item.append(citation(source), el('small', [
      source.issuer, source.account, source.posted, source.version,
    ].filter(Boolean).join(' · ')), el('span', source.supports));
    if (source.crossPost) item.append(el('small', 'Cross-post · ' + source.crossPost));
    list.append(item);
  }
  section.append(list);
  return section;
}
