// Local composition only. This entry never ships in the public or reviewer builds.
import '../src/ui/fonts';
import { anchor, el, type Edition } from '../src/ui/public-edition';
import { renderPublicLanding } from '../src/ui/public-landing';
import { renderMeetingReader } from '../src/ui/public-meeting-reader';

const root = document.querySelector<HTMLElement>('#app')!;
const refresh = document.querySelector<HTMLButtonElement>('#refresh')!;
const landingTitle = document.title;
let active: AbortController | undefined;
let suspended = false;

function clear() {
  active?.abort();
  active = undefined;
  root.replaceChildren();
  root.className = 'wd-reader';
  document.title = landingTitle;
}

function message(title: string, detail?: string) {
  const main = el('main');
  const heading = el('h1', title);
  main.append(heading);
  if (detail) main.append(el('p', detail), anchor('Back to preview', '#app'));
  root.replaceChildren(main);
  if (detail) {
    heading.tabIndex = -1;
    heading.focus();
  }
}

// This endpoint supplies W01's mapped display view only. Raw v3 inputs and
// selection authority remain on the other side of the read adapter.
async function currentView(signal: AbortSignal): Promise<Edition | 'missing' | 'withdrawn'> {
  const response = await fetch('/public/edition.json', {
    method: 'GET', mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
  });
  if (response.status !== 200 || response.redirected ||
      response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new Error('Public edition unavailable');
  }
  const value = await response.json();
  if ((value?.status === 'withdrawn' || value?.status === 'missing') && Object.keys(value).length === 1) {
    return value.status;
  }
  const edition = value?.edition;
  if (value?.status !== 'available' || Object.keys(value).length !== 2 || !edition ||
      Object.keys(edition).some(k => !['editionId', 'verified', 'channels', 'boards', 'meetings'].includes(k)) ||
      typeof edition.editionId !== 'string' || !edition.editionId || typeof edition.verified !== 'string' ||
      !edition.verified || !Array.isArray(edition.meetings) || !Array.isArray(edition.boards)) {
    throw new Error('Unexpected public response');
  }
  return edition;
}

async function navigate() {
  if (suspended || document.hidden) return;
  const hash = location.hash;
  const reading = /^#\/meetings(?:\/|$)/.test(hash);
  refresh.hidden = !reading;
  if (!reading && root.classList.contains('gw-public-root')) return;
  clear();
  if (!reading) {
    renderPublicLanding(root);
    const title = root.querySelector('h1');
    if (hash === '#app' && title) {
      title.tabIndex = -1;
      title.focus();
    }
    return;
  }

  const controller = new AbortController();
  active = controller;
  const current = () => active === controller && !document.hidden && hash === location.hash;
  message('Checking for a current edition…');
  try {
    const view = await currentView(controller.signal);
    if (!current()) return;
    if (view === 'withdrawn') {
      message('Edition withdrawn', 'The previous records are no longer available.');
    } else if (view === 'missing') {
      message('No edition published', 'There are no public meeting records to show yet.');
    } else {
      renderMeetingReader(root, hash, view);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  } catch {
    if (current()) message('Edition unavailable', 'We could not verify the current records. Check again later.');
  }
}

function suspend() {
  suspended = true;
  clear();
}

function resume() {
  if (suspended && !document.hidden) {
    suspended = false;
    void navigate();
  }
}

refresh.addEventListener('click', navigate);
window.addEventListener('hashchange', navigate);
window.addEventListener('pagehide', suspend);
window.addEventListener('pageshow', resume);
document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume());
suspended = document.hidden;
void navigate();
