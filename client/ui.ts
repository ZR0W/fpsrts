// Small helpers for building the page. Text always goes in as text, never as HTML, so a player's name can't inject anything.
type Props = { class?: string; title?: string; disabled?: boolean; type?: string; value?: string; maxLength?: number; on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>; css?: Partial<Record<keyof CSSStyleDeclaration & string, string>>; data?: Record<string, string> };
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, p: Props = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag), { class: c, on, css, data, ...rest } = p;
  Object.assign(e, rest); if (c) e.className = c; if (css) Object.assign(e.style, css); if (data) Object.assign(e.dataset, data);
  for (const k in on) e.addEventListener(k, on[k as keyof HTMLElementEventMap]!);
  e.append(...kids.filter((k): k is Node | string => k !== null && k !== false)); return e;
}
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const show = (id: string, on: boolean) => { const e = $(id); if (e.hidden === on) e.hidden = !on; };
export const text = (id: string, t: string) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
export const typing = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement || document.activeElement instanceof HTMLTextAreaElement;

let toastTimer = 0;
export function toast(t: string) { const e = $('toast'); e.textContent = t; e.style.opacity = '1'; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { e.style.opacity = '0'; }, 2800); }

export interface Prefs { name: string; sens: number; volume: number; low: boolean }
const saved = (() => { try { return JSON.parse(localStorage.getItem('squad-command-prefs') ?? '{}') as Partial<Prefs>; } catch { return {}; } })();
export const prefs: Prefs = { name: typeof saved.name === 'string' ? saved.name : '', sens: Number(saved.sens) || 1, volume: typeof saved.volume === 'number' ? saved.volume : 0.8, low: saved.low === true };
export const savePrefs = () => { try { localStorage.setItem('squad-command-prefs', JSON.stringify(prefs)); } catch { /* not remembered, still works */ } };
