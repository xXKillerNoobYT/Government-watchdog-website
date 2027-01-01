/**
 * Public Free build entry.
 *
 * Do not import the private application, civic fixtures, private data client,
 * or local beta-admission helpers here. The completed production bundle is
 * scanned after every public build to enforce that dependency boundary.
 */

import './ui/fonts';
import { renderPublicLanding } from './ui/public-landing';
import { renderMeetingReader } from './ui/public-meeting-reader';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app mount');

const landingTitle = document.title;
function navigate(mount: HTMLElement) {
  if (/^#\/meetings(?:\/|$)/.test(location.hash)) {
    // No public snapshot is admitted yet. Never load a private projection here.
    renderMeetingReader(mount, location.hash, null);
    window.scrollTo(0, 0);
  } else if (!mount.classList.contains('gw-public-root')) {
    document.title = landingTitle;
    renderPublicLanding(mount);
    if (location.hash === '#app') {
      const title = mount.querySelector('h1');
      if (title) {
        title.tabIndex = -1;
        title.focus();
      }
    }
  }
}

window.addEventListener('hashchange', () => navigate(root));
navigate(root);
