// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderLanding } from '../src/ui/landing';

let root: HTMLElement;
let fetchSpy: ReturnType<typeof vi.fn>;
let submissions: number;

beforeEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
  root = document.createElement('div');
  document.body.append(root);
  fetchSpy = vi.fn(() => { throw new Error('Disclosure must not request a service'); });
  vi.stubGlobal('fetch', fetchSpy);
  submissions = 0;
  root.addEventListener('submit', (event) => { submissions++; event.preventDefault(); });
  renderLanding(root, 'anonymous');
});

afterEach(() => vi.unstubAllGlobals());

function button(name: string): HTMLButtonElement {
  return root.querySelector<HTMLButtonElement>(`[data-test="${name}-btn"]`)!;
}

function section(name: string): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-test="${name === 'login' ? 'ml' : 'waitlist'}-section"]`)!;
}

function expectState(loginOpen: boolean, signupOpen: boolean) {
  for (const [name, open] of [['login', loginOpen], ['signup', signupOpen]] as const) {
    const trigger = button(name);
    const panel = section(name);
    expect(trigger.getAttribute('aria-expanded')).toBe(String(open));
    expect(panel.hidden).toBe(!open);
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.id.length).toBeGreaterThan(0);
    expect(document.getElementById(trigger.getAttribute('aria-controls')!)).toBe(panel);
    expect(panel.getAttribute('aria-label')).toBe(name === 'login' ? 'Login with a magic link' : 'Sign up for updates');
    expect(panel.className).toBe('gw-landing-expand');
    expect(trigger.className).toBe(name === 'login' ? 'gw-cta-primary' : 'gw-cta-secondary');
    expect([...root.querySelectorAll('[id]')].filter((node) => node.id === panel.id)).toEqual([panel]);
  }
}

describe('anonymous landing form disclosures', () => {
  it('starts collapsed with distinct, uniquely resolved controlled regions', () => {
    expectState(false, false);
    expect(section('login').id).not.toBe(section('signup').id);
    expect(button('login').textContent).toBe('Login');
    expect(button('signup').textContent).toBe('Sign up for updates');
  });

  it.each(['login', 'signup'])('opens and closes %s while preserving first input focus', (name) => {
    button(name).click();
    expectState(name === 'login', name === 'signup');
    expect(document.activeElement).toBe(section(name).querySelector('input'));
    button(name).click();
    expectState(false, false);
  });

  it.each(['login', 'signup'])('mutually closes the other form when opening %s', (name) => {
    const other = name === 'login' ? 'signup' : 'login';
    button(other).click();
    button(name).click();
    expectState(name === 'login', name === 'signup');
    expect(document.activeElement).toBe(section(name).querySelector('input'));
  });

  it('resets disclosure state and retains stable IDs on rerender', () => {
    const ids = [section('login').id, section('signup').id];
    button('login').click();
    expectState(true, false);
    renderLanding(root, 'anonymous');
    expectState(false, false);
    expect([section('login').id, section('signup').id]).toEqual(ids);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(submissions).toBe(0);
  });

  it('retains native buttons without cancelling activation keys', () => {
    for (const name of ['login', 'signup']) {
      expect(button(name).tagName).toBe('BUTTON');
      expect(button(name).type).toBe('button');
      for (const key of ['Enter', ' ']) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        button(name).dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
    }
    expect(root.querySelector('[data-state="anonymous"]')).not.toBeNull();
  });

  it('toggles without submitting, requesting services or exposing civic evidence', () => {
    for (const name of ['login', 'signup', 'signup', 'login']) button(name).click();
    expectState(true, false);
    expect(submissions).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(root.querySelector('[data-test="landing"] h1')?.textContent).toBe('Government Watchdog');
    for (const selector of ['record-card', 'timeline', 'source-drawer', 'trust-badge', 'card-feed']) {
      expect(root.querySelector(`[data-test="${selector}"]`)).toBeNull();
    }
  });
});
