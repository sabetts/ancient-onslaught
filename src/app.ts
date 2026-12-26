// Application controller: owns the loop, modes/overlays, DOM HUD and input wiring.

import {
  COMBO_WINDOW, ENEMIES, FINAL_WAVE, TOWER_ORDER, TOWERS, TOWER_MAX_LEVEL,
  bossKeyForWave, bossTitle, isBossWave, type EnemyKey, type TowerKey,
} from './game/defs';
import {
  EMPTY_INPUT, applyBoon, buildTower, continueEndless, createGame, currentBoss,
  debugAddCoins, debugKillAll, debugLose as simDebugLose, debugSpawn, drainEvents,
  ownedBoons, previewTowerStats, rollBoons, sellTower, sellValueFor, step,
  towerAtPad, towerStats, triggerWrath, upgradeCostFor, upgradeTower,
  type GameState, type SimEvent,
} from './game/sim';
import { randomSeed } from './game/rng';
import { ICONS, icon } from './icons';
import { InputManager } from './input';
import { computeLayout, isLandscapePhone, type Layout } from './layout';
import { SoundEngine } from './audio';
import { Renderer, renderTowerIcon, type RenderUI } from './render/renderer';
import type { DebugHost, DebugInfo } from './debug';

const LS_SETTINGS = 'ao_settings_v1';
const LS_BEST = 'ao_best_v1';
const LS_HINTS = 'ao_hints_done_v1';

type View = 'title' | 'playing' | 'build' | 'decree' | 'paused' | 'end';
type Hero = 'king' | 'queen';
type DecreeContext = 'starter' | 'boss' | 'debug';
type EndKind = 'victory' | 'defeat';

interface Settings { muted: boolean; shake: boolean; hero: Hero; }
interface Best { score: number; wave: number; }
interface DecreeChoice { def: { id: string; name: string; icon: string; rarity: 'common' | 'uncommon' | 'rare'; maxStacks: number; describe(s: number): string }; stacksBefore: number; stacksAfter: number; }

const SPEEDS = [1, 2, 4];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch { return fallback; }
}
function saveJson(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode / file:// restrictions */ }
}
function loadBool(key: string): boolean {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
function saveBool(key: string, value: boolean): void {
  try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* ignore */ }
}

function fmtInt(n: number): string {
  return Math.floor(n + 1e-6).toLocaleString('en-US');
}
function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function fmtStat(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1);
}
function fmtRate(cooldown: number): string {
  return `${(1 / cooldown).toFixed(2)}/s`;
}

export class App {
  private readonly $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  private canvas = this.$<HTMLCanvasElement>('game');
  private shell = this.$<HTMLDivElement>('shell');
  private hud = this.$<HTMLDivElement>('hud');
  private renderer: Renderer;
  private input: InputManager;
  private audio = new SoundEngine();
  private layout: Layout;

  // persistent data
  private settings: Settings;
  private best: Best = { score: 0, wave: 0 };
  private hintsDone: boolean;

  // run state
  state: GameState | null = null;
  view: View = 'title';
  private hero: Hero;
  private endKind: EndKind | null = null;
  private selectedPad: number | null = null;
  private decreeChoices: DecreeChoice[] = [];
  private decreeContext: DecreeContext = 'starter';
  private pendingBossDecree = false;
  private pendingVictoryBoon = false;
  private endShown = false;
  private lastWords: 'hp' | 'boss' = 'hp';
  private slowmo = 0;
  private hintsActive = false;
  private helpOpen = false;
  private lastCoins = -1;
  private touchMode = false;
  private nextSeed: number | null = null;

  // debug
  readonly debugEnabled: boolean;
  private debugGod = false;
  private debugSpeedIndex = 0;
  private debugHotkeyKb = false;

  private lastTs = 0;
  private toastTimer = 0;
  private helpReturnView: View | null = null;

  // cached HUD nodes
  private crownMeter = this.$<HTMLDivElement>('crown-meter');
  private crownText = this.$<HTMLElement>('crown-text');
  private crownFill = this.$<HTMLDivElement>('crown-fill');
  private waveNum = this.$<HTMLElement>('wave-num');
  private coinPill = this.$<HTMLDivElement>('coin-pill');
  private coinNum = this.$<HTMLElement>('coin-num');
  private bossBar = this.$<HTMLDivElement>('boss-bar');
  private bossName = this.$<HTMLElement>('boss-name');
  private bossHpText = this.$<HTMLElement>('boss-hp-text');
  private bossFill = this.$<HTMLDivElement>('boss-fill');
  private comboBadge = this.$<HTMLDivElement>('combo-badge');
  private comboX = this.$<HTMLElement>('combo-x');
  private comboFill = this.$<HTMLDivElement>('combo-fill');
  private wrathBtn = this.$<HTMLButtonElement>('btn-wrath');
  private wrathPct = this.$<HTMLElement>('wrath-pct');
  private toastEl = this.$<HTMLDivElement>('toast');

  private titleScreen = this.$<HTMLElement>('screen-title');
  private overlayHelp = this.$<HTMLElement>('overlay-help');
  private overlayBuild = this.$<HTMLElement>('overlay-build');
  private overlayDecree = this.$<HTMLElement>('overlay-decree');
  private overlayPause = this.$<HTMLElement>('overlay-pause');
  private overlayEnd = this.$<HTMLElement>('overlay-end');
  private buildBody = this.$<HTMLDivElement>('build-body');
  private buildTitle = this.$<HTMLElement>('build-title');
  private buildKicker = this.$<HTMLElement>('build-kicker');
  private decreeCards = this.$<HTMLDivElement>('decree-cards');
  private rotateOverlay = this.$<HTMLDivElement>('rotate-overlay');

  constructor() {
    this.settings = loadJson<Settings>(LS_SETTINGS, {
      muted: false,
      shake: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      hero: 'king',
    });
    this.best = loadJson<Best>(LS_BEST, { score: 0, wave: 0 });
    this.hintsDone = loadBool(LS_HINTS);
    this.hero = this.settings.hero === 'queen' ? 'queen' : 'king';
    this.touchMode = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

    const params = new URLSearchParams(location.search);
    this.debugEnabled = import.meta.env.DEV || params.get('debug') === '1';
    const seedParam = Number(params.get('seed'));
    if (params.get('seed') != null && Number.isFinite(seedParam)) this.nextSeed = seedParam >>> 0;

    this.applyIcons();
    this.audio.setMuted(this.settings.muted);
    this.renderer = new Renderer(this.canvas);
    this.layout = computeLayout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    this.input = new InputManager(this.canvas, this.layout);
    this.input.onPadTap = (i) => this.onPadTap(i);

    this.bindDom();
    this.bindGlobalKeys();
    this.applyLayout();
    this.syncSettingsUi();
    this.updateHeroUi();
    this.updateBestLine();
    this.hideOverlay(this.overlayHelp);
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayDecree);
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayEnd);
    this.hud.classList.add('is-hidden');
    this.view = 'title';
    this.input.enabled = false;

    window.addEventListener('resize', () => this.applyLayout());
    window.addEventListener('orientationchange', () => this.applyLayout());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.view === 'playing') this.pauseGame();
    });
    requestAnimationFrame(this.frame);
  }

  // -----------------------------------------------------------------------
  // Setup helpers
  // -----------------------------------------------------------------------

  private applyIcons(): void {
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const name = el.dataset.icon!;
      el.classList.add('icon');
      el.innerHTML = ICONS[name] ?? ICONS.star;
    });
  }

  private setIcon(el: HTMLElement | null, name: string): void {
    if (!el) return;
    el.dataset.icon = name;
    el.classList.add('icon');
    el.innerHTML = ICONS[name] ?? ICONS.star;
  }

  private applyLayout(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.layout = computeLayout(w, h, window.devicePixelRatio || 1);
    this.shell.style.height = `${this.layout.logicalH}px`;
    this.shell.style.transform = `translate(-50%, -50%) scale(${this.layout.scale})`;
    this.renderer.resize(this.layout);
    this.input.setLayout(this.layout);
    const rotate = isLandscapePhone(w, h) && (this.touchMode || navigator.maxTouchPoints > 0 || w < 900);
    this.rotateOverlay.classList.toggle('is-hidden', !rotate);
  }

  private syncSettingsUi(): void {
    const on = !this.settings.muted;
    const label = on ? 'SOUND ON' : 'SOUND OFF';
    const labelPause = on ? 'SOUND: ON' : 'SOUND: OFF';
    this.$('sound-label-title').textContent = label;
    this.$('sound-label-pause').textContent = labelPause;
    this.setIcon(this.$('sound-ico-title'), on ? 'soundOn' : 'soundOff');
    this.setIcon(this.$('sound-ico-pause'), on ? 'soundOn' : 'soundOff');
    this.$('shake-label').textContent = this.settings.shake ? 'SHAKE: ON' : 'SHAKE: OFF';
    this.$<HTMLButtonElement>('btn-sound-title').setAttribute('aria-pressed', String(!this.settings.muted));
    this.$<HTMLButtonElement>('btn-pause-sound').setAttribute('aria-pressed', String(!this.settings.muted));
    this.$<HTMLButtonElement>('btn-pause-shake').setAttribute('aria-pressed', String(this.settings.shake));
  }

  private updateHeroUi(): void {
    const king = this.$<HTMLButtonElement>('pick-king');
    const queen = this.$<HTMLButtonElement>('pick-queen');
    king.classList.toggle('is-active', this.hero === 'king');
    queen.classList.toggle('is-active', this.hero === 'queen');
    king.setAttribute('aria-pressed', String(this.hero === 'king'));
    queen.setAttribute('aria-pressed', String(this.hero === 'queen'));
  }

  private updateBestLine(): void {
    const el = this.$<HTMLDivElement>('best-line');
    el.innerHTML = this.best.score > 0 || this.best.wave > 0
      ? `BEST REIGN &middot; <b>WAVE ${this.best.wave}</b> &middot; <b>${fmtInt(this.best.score)} PTS</b>`
      : 'FIRST REIGN &middot; NO RECORD YET';
  }

  private blurActive(): void {
    const el = document.activeElement as HTMLElement | null;
    if (el && typeof el.blur === 'function') el.blur();
  }

  private hideOverlay(el: HTMLElement): void { el.classList.add('is-hidden'); }
  private showOverlay(el: HTMLElement): void { el.classList.remove('is-hidden'); }

  private setHudVisible(visible: boolean): void {
    this.hud.classList.toggle('is-hidden', !visible);
    this.hud.setAttribute('aria-hidden', String(!visible));
  }

  private bindDom(): void {
    window.addEventListener('pointerdown', (e) => {
      this.touchMode = e.pointerType !== 'mouse';
    }, true);

    this.$('btn-start').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.click();
      this.beginRun(undefined, { starterDecree: true });
    });
    this.$('pick-king').addEventListener('click', () => this.pickHero('king'));
    this.$('pick-queen').addEventListener('click', () => this.pickHero('queen'));
    this.$('btn-howto-title').addEventListener('click', () => { this.audio.unlock(); this.openHelp(); });
    this.$('btn-sound-title').addEventListener('click', () => this.toggleMute());
    this.$('btn-help-close').addEventListener('click', () => this.closeHelp());
    this.$('btn-help-ok').addEventListener('click', () => this.closeHelp());

    this.$('btn-pause').addEventListener('click', () => this.pauseGame());
    this.$('btn-resume').addEventListener('click', () => this.resumeGame());
    this.$('btn-pause-help').addEventListener('click', () => this.openHelp());
    this.$('btn-pause-sound').addEventListener('click', () => this.toggleMute());
    this.$('btn-pause-shake').addEventListener('click', () => this.toggleShake());
    this.$('btn-restart').addEventListener('click', () => {
      this.audio.click();
      this.hideOverlay(this.overlayPause);
      this.beginRun(undefined, { starterDecree: true });
    });
    this.$('btn-quit').addEventListener('click', () => this.goTitle(true));

    this.$('btn-build-close').addEventListener('click', () => this.closeBuild());
    this.overlayBuild.addEventListener('click', (e) => {
      if (e.target === this.overlayBuild) this.closeBuild();
    });
    this.wrathBtn.addEventListener('click', () => this.handleWrathClick());

    this.$('btn-end-primary').addEventListener('click', () => {
      this.audio.click();
      if (this.endKind === 'victory') this.continueEndlessFlow();
      else this.beginRun(undefined, { starterDecree: true });
    });
    this.$('btn-end-new').addEventListener('click', () => {
      this.audio.click();
      this.beginRun(undefined, { starterDecree: true });
    });
    this.$('btn-end-title').addEventListener('click', () => this.goTitle(true));
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.code === 'KeyM') {
        if (!e.repeat) this.toggleMute();
        return;
      }
      if (this.helpOpen) {
        if (e.code === 'Escape') { e.preventDefault(); this.closeHelp(); }
        return;
      }
      if (this.view === 'playing') {
        if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.pauseGame(); return; }
        if (e.code === 'Space') {
          e.preventDefault();
          if (!e.repeat) this.handleWrathClick();
        }
      } else if (this.view === 'paused') {
        if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.resumeGame(); }
      } else if (this.view === 'build') {
        if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.closeBuild(); }
      }
    });
  }

  private pickHero(hero: Hero): void {
    this.hero = hero;
    this.settings.hero = hero;
    saveJson(LS_SETTINGS, this.settings);
    this.audio.unlock();
    this.audio.click();
    this.updateHeroUi();
  }

  private toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    saveJson(LS_SETTINGS, this.settings);
    if (!this.settings.muted) this.audio.unlock();
    this.audio.setMuted(this.settings.muted);
    this.audio.click();
    this.syncSettingsUi();
  }

  private toggleShake(): void {
    this.settings.shake = !this.settings.shake;
    saveJson(LS_SETTINGS, this.settings);
    this.audio.click();
    this.syncSettingsUi();
  }

  private openHelp(): void {
    this.audio.click();
    this.helpReturnView = this.view;
    this.helpOpen = true;
    this.showOverlay(this.overlayHelp);
  }

  private closeHelp(): void {
    this.audio.back();
    this.helpOpen = false;
    this.hideOverlay(this.overlayHelp);
    this.helpReturnView = null;
  }

  private toast(message: string, ms = 1500): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('is-hidden');
    // retrigger the enter animation
    this.toastEl.style.animation = 'none';
    void this.toastEl.offsetWidth;
    this.toastEl.style.animation = '';
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.add('is-hidden'), ms);
  }

  // -----------------------------------------------------------------------
  // Run lifecycle
  // -----------------------------------------------------------------------

  private beginRun(seed?: number, opts: { starterDecree?: boolean; debug?: boolean } = {}): void {
    const chosen = seed ?? this.nextSeed ?? randomSeed();
    this.nextSeed = null;
    const state = createGame(chosen);
    state.godMode = this.debugGod;
    this.state = state;
    this.lastCoins = -1;
    this.slowmo = 0;
    this.lastWords = 'hp';
    this.pendingBossDecree = false;
    this.pendingVictoryBoon = false;
    this.decreeChoices = [];
    this.endKind = null;
    this.endShown = false;
    this.selectedPad = null;
    this.helpOpen = false;
    this.debugSpeedIndex = 0;
    this.renderer.resetFx();
    this.input.reset();
    this.input.resetHints();
    this.input.enabled = false;
    this.input.pads = state.pads.map((p) => ({ x: p.x, y: p.y, unlocked: state.wave.number >= p.unlockWave }));

    this.hideOverlay(this.titleScreen);
    this.hideOverlay(this.overlayHelp);
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayDecree);
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayEnd);
    this.setHudVisible(true);
    this.toastEl.classList.add('is-hidden');

    this.hintsActive = !opts.debug && !this.hintsDone;
    this.view = 'playing';
    this.updateHud(true);
    if (opts.starterDecree) {
      this.openDecree('starter');
    } else {
      this.input.enabled = true;
      this.blurActive();
    }
  }

  private goTitle(withSound = false): void {
    if (withSound) this.audio.back();
    this.state = null;
    this.view = 'title';
    this.endKind = null;
    this.endShown = false;
    this.selectedPad = null;
    this.decreeChoices = [];
    this.helpOpen = false;
    this.hintsActive = false;
    this.slowmo = 0;
    this.pendingBossDecree = false;
    this.pendingVictoryBoon = false;
    this.input.enabled = false;
    this.input.reset();
    this.toastEl.classList.add('is-hidden');
    this.renderer.resetFx();
    this.hideOverlay(this.overlayHelp);
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayDecree);
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayEnd);
    this.setHudVisible(false);
    this.showOverlay(this.titleScreen);
    this.updateBestLine();
    this.blurActive();
  }

  private pauseGame(): void {
    if (this.view !== 'playing' || !this.state) return;
    this.slowmo = 0;
    this.view = 'paused';
    this.input.enabled = false;
    this.input.reset();
    const s = this.state;
    this.$('pause-stats').innerHTML =
      `WAVE <b>${s.wave.number}</b> &middot; SCORE <b>${fmtInt(s.score)}</b> &middot; KILLS <b>${fmtInt(s.kills)}</b> &middot; BOSSES <b>${s.bossesKilled}</b>`;
    this.showOverlay(this.overlayPause);
    this.audio.back();
    this.blurActive();
  }

  private resumeGame(): void {
    if (this.view !== 'paused') return;
    this.hideOverlay(this.overlayPause);
    this.view = 'playing';
    this.slowmo = 0;
    this.input.reset();
    this.input.enabled = true;
    this.audio.click();
    this.blurActive();
  }

  // -----------------------------------------------------------------------
  // Build panel
  // -----------------------------------------------------------------------

  private onPadTap(padIndex: number): void {
    const s = this.state;
    if (!s || this.view !== 'playing') return;
    const pad = s.pads[padIndex];
    if (!pad) return;
    if (s.wave.number < pad.unlockWave) {
      this.audio.error();
      this.toast(`This defence pad unlocks on wave ${pad.unlockWave}.`);
      return;
    }
    this.selectedPad = padIndex;
    this.view = 'build';
    this.input.enabled = false;
    this.input.reset();
    this.slowmo = 0;
    this.renderBuild();
    this.showOverlay(this.overlayBuild);
    // A tap that opened the panel can produce a trailing synthetic click at
    // the same screen position. Swallow it so it doesn't instantly buy or
    // dismiss the panel on touch devices.
    this.overlayBuild.classList.add('ghost-guard');
    window.setTimeout(() => this.overlayBuild.classList.remove('ghost-guard'), 280);
    this.audio.click();
  }

  private closeBuild(): void {
    if (this.view !== 'build') return;
    this.hideOverlay(this.overlayBuild);
    this.selectedPad = null;
    this.view = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.slowmo = 0;
    this.audio.back();
    this.blurActive();
  }

  private renderBuild(): void {
    const s = this.state;
    const padIndex = this.selectedPad;
    if (!s || padIndex == null) return;
    const tower = towerAtPad(s, padIndex);
    if (!tower) {
      this.buildKicker.textContent = `PAD ${padIndex + 1} · FORTIFY THE ROAD`;
      this.buildTitle.textContent = 'BUILD A DEFENCE';
      const cards = TOWER_ORDER.map((kind) => {
        const def = TOWERS[kind];
        const afford = s.coins + 1e-6 >= def.cost;
        return `
          <button type="button" class="build-card${afford ? '' : ' cant-afford'}" data-kind="${kind}" style="--accent:${def.color}">
            <span class="build-card-art"><canvas data-art="${kind}"></canvas></span>
            <span class="build-card-name">${def.name}</span>
            <span class="build-card-desc">${def.blurb}</span>
            <span class="build-card-cost">${icon('coin')}${def.cost}</span>
          </button>`;
      }).join('');
      this.buildBody.innerHTML = `
        <div class="build-options">${cards}</div>
        <p class="build-note">You have <b>${fmtInt(s.coins)}</b> coins. The battle is paused while you build.</p>`;
      this.buildBody.querySelectorAll<HTMLCanvasElement>('canvas[data-art]').forEach((c) => {
        renderTowerIcon(c, c.dataset.art as TowerKey, 3);
      });
      this.buildBody.querySelectorAll<HTMLButtonElement>('.build-card').forEach((btn) => {
        btn.addEventListener('click', () => this.tryBuild(btn.dataset.kind as TowerKey));
      });
    } else {
      const def = TOWERS[tower.kind];
      const stats = towerStats(s, tower);
      const next = tower.level < TOWER_MAX_LEVEL ? previewTowerStats(s, tower.kind, tower.level + 1) : null;
      const cost = upgradeCostFor(tower);
      const refund = sellValueFor(tower);
      const afford = cost != null && s.coins + 1e-6 >= cost;
      this.buildKicker.textContent = `PAD ${padIndex + 1} · LEVEL ${tower.level} OF ${TOWER_MAX_LEVEL}`;
      this.buildTitle.textContent = tower.level >= TOWER_MAX_LEVEL ? 'MAX LEVEL' : 'UPGRADE DEFENCE';

      const rows = [
        { label: 'Damage', cur: fmtStat(stats.damage), next: next ? fmtStat(next.damage) : '', changed: !!next && Math.abs(next.damage - stats.damage) > 1e-6, mult: false },
        { label: tower.kind === 'flame' ? 'Burn rate' : 'Attack rate', cur: fmtRate(stats.cooldown), next: next ? fmtRate(next.cooldown) : '', changed: !!next && Math.abs(next.cooldown - stats.cooldown) > 1e-6, mult: false },
        { label: 'Range', cur: String(Math.round(stats.range)), next: next ? String(Math.round(next.range)) : '', changed: !!next && Math.abs(next.range - stats.range) > 1e-6, mult: false },
        {
          label: def.specialLabel,
          cur: def.specialValue(stats, tower.level),
          next: next ? def.specialValue(next, tower.level + 1) : '',
          changed: !!next && def.specialValue(next, tower.level + 1) !== def.specialValue(stats, tower.level),
          mult: true,
        },
      ];
      const statsHtml = rows.map((r) => `
        <div class="stat-row${!next || !r.changed ? ' is-max' : ''}${r.changed && r.mult ? ' is-mult' : ''}">
          <span class="stat-label">${r.label}</span>
          <span class="stat-cur">${r.cur}</span>
          <span class="stat-arrow">&rarr;</span>
          <span class="stat-next">${r.next || '—'}</span>
        </div>`).join('');

      const pips = Array.from({ length: TOWER_MAX_LEVEL }, (_, i) =>
        `<span class="level-pip${i < tower.level ? ' is-filled' : ''}"></span>`).join('');

      const upgradeHtml = next
        ? `<button type="button" class="btn btn-primary btn-upgrade${afford ? '' : ' cant-afford'}" data-action="upgrade">
             <span>UPGRADE</span><span class="upgrade-cost">${icon('coin')}${cost}</span>
           </button>`
        : `<div class="tower-max">${icon('star')} MAX LEVEL &mdash; AN ABSOLUTE UNIT ${icon('star')}</div>`;
      const sellHtml = `<button type="button" class="btn-sell" data-action="sell">
          <span>SELL +${refund}</span><small>60% BACK</small>
        </button>`;

      this.buildBody.innerHTML = `
        <div class="tower-view">
          <div class="tower-top">
            <div class="tower-portrait"><canvas data-tower-art></canvas></div>
            <div class="tower-headline">
              <h3 class="tower-name">${def.name}</h3>
              <div class="tower-level-row">${pips}<span class="tower-level-text">LV ${tower.level}</span></div>
              <p class="tower-role">${def.blurb}</p>
            </div>
          </div>
          <div class="tower-stats">${statsHtml}</div>
          ${next ? `<div class="tower-actions">${upgradeHtml}${sellHtml}</div>` : `<div class="tower-actions">${sellHtml.replace('class="btn-sell"', 'class="btn-sell" style="flex:1;width:auto"')}</div>`}
          <p class="build-note">You have <b>${fmtInt(s.coins)}</b> coins. ${next ? `Next level costs <b>${cost}</b>.` : 'This defence has reached its peak.'}</p>
        </div>`;

      const portrait = this.buildBody.querySelector<HTMLCanvasElement>('canvas[data-tower-art]');
      if (portrait) renderTowerIcon(portrait, tower.kind, tower.level);
      this.buildBody.querySelector<HTMLButtonElement>('[data-action="upgrade"]')?.addEventListener('click', () => this.tryUpgrade());
      this.buildBody.querySelector<HTMLButtonElement>('[data-action="sell"]')?.addEventListener('click', () => this.trySell());
    }
  }

  private tryBuild(kind: TowerKey): void {
    const s = this.state;
    const padIndex = this.selectedPad;
    if (!s || padIndex == null) return;
    if (!buildTower(s, padIndex, kind)) {
      this.audio.error();
      this.toast(`Not enough coins for ${TOWERS[kind].name} — it costs ${TOWERS[kind].cost}.`);
      return;
    }
    this.flushEvents();
    this.hideOverlay(this.overlayBuild);
    this.selectedPad = null;
    this.view = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.slowmo = 0;
    this.updateHud(true);
    this.blurActive();
  }

  private tryUpgrade(): void {
    const s = this.state;
    const padIndex = this.selectedPad;
    if (!s || padIndex == null) return;
    const tower = towerAtPad(s, padIndex);
    if (!tower) return;
    const cost = upgradeCostFor(tower);
    if (cost == null) return;
    if (!upgradeTower(s, padIndex)) {
      this.audio.error();
      this.toast(`Not enough coins — that upgrade costs ${cost}.`);
      return;
    }
    this.flushEvents();
    this.updateHud(true);
    this.renderBuild();
  }

  private trySell(): void {
    const s = this.state;
    const padIndex = this.selectedPad;
    if (!s || padIndex == null) return;
    const tower = towerAtPad(s, padIndex);
    if (!tower) return;
    const refund = sellValueFor(tower);
    if (!sellTower(s, padIndex)) return;
    this.flushEvents();
    this.hideOverlay(this.overlayBuild);
    this.selectedPad = null;
    this.view = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.slowmo = 0;
    this.updateHud(true);
    this.toast(`Defence sold for ${refund} coins.`);
    this.blurActive();
  }

  // -----------------------------------------------------------------------
  // Royal Decrees
  // -----------------------------------------------------------------------

  private openDecree(context: DecreeContext): void {
    const s = this.state;
    if (!s) return;
    const choices = rollBoons(s, 3) as unknown as DecreeChoice[];
    if (!choices.length) {
      // Every boon is maxed; simply carry on.
      this.view = 'playing';
      this.input.enabled = true;
      return;
    }
    this.decreeChoices = choices;
    this.decreeContext = context;
    this.slowmo = 0;
    this.selectedPad = null;
    this.view = 'decree';
    this.input.enabled = false;
    this.input.reset();
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayEnd);
    this.hideOverlay(this.overlayHelp);
    this.helpOpen = false;

    this.decreeCards.innerHTML = choices.map((c, i) => {
      const d = c.def;
      const pips = Array.from({ length: d.maxStacks }, (_, p) =>
        `<span class="pip${p < c.stacksAfter ? ' is-on' : ''}"></span>`).join('');
      const stackText = c.stacksBefore === 0 ? 'NEW BOON' : `LV ${c.stacksBefore} &rarr; ${c.stacksAfter} OF ${d.maxStacks}`;
      return `
        <button type="button" class="decree-card rarity-${d.rarity}" data-index="${i}" style="animation-delay:${i * 70}ms">
          <span class="decree-icon">${icon(d.icon)}</span>
          <span class="decree-info">
            <span class="decree-name">${d.name}<span class="decree-rarity">${d.rarity.toUpperCase()}</span></span>
            <span class="decree-desc">${d.describe(c.stacksAfter)}</span>
            <span class="decree-stack">${pips}<span>${stackText}</span></span>
          </span>
        </button>`;
    }).join('');
    this.decreeCards.querySelectorAll<HTMLButtonElement>('.decree-card').forEach((btn) => {
      btn.addEventListener('click', () => this.chooseDecree(Number(btn.dataset.index)));
    });
    this.showOverlay(this.overlayDecree);
    this.audio.click();
    this.blurActive();
  }

  private chooseDecree(index: number): void {
    if (this.view !== 'decree' || !this.state) return;
    const choice = this.decreeChoices[index];
    if (!choice) return;
    this.decreeChoices = [];
    this.hideOverlay(this.overlayDecree);
    this.view = 'playing';
    this.slowmo = 0;
    applyBoon(this.state, choice.def.id);
    this.flushEvents();
    this.input.reset();
    this.input.enabled = this.view === 'playing' && this.state.mode === 'playing';
    this.updateHud(true);
    this.blurActive();
  }

  // -----------------------------------------------------------------------
  // Crownfire
  // -----------------------------------------------------------------------

  private handleWrathClick(): void {
    const s = this.state;
    if (!s || this.view !== 'playing' || s.mode !== 'playing') return;
    if (s.wrath.active > 0) return;
    if (triggerWrath(s)) {
      this.slowmo = Math.max(this.slowmo, 0.86);
      this.flushEvents();
      this.updateHud(true);
    } else {
      this.audio.error();
      this.toast(`Crown Fire is ${Math.floor(s.wrath.meter)}% charged — slay more monsters!`, 1100);
    }
  }

  // -----------------------------------------------------------------------
  // End states
  // -----------------------------------------------------------------------

  private showEnd(kind: EndKind): void {
    const s = this.state;
    if (!s || this.endShown) return;
    this.endShown = true;
    this.endKind = kind;
    this.view = 'end';
    this.slowmo = 0;
    this.input.enabled = false;
    this.input.reset();
    this.selectedPad = null;
    this.pendingBossDecree = false;
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayHelp);
    this.helpOpen = false;

    // Records. (Victory score counts; wave reached is 20 on victory.)
    const oldBest = { ...this.best };
    const wave = s.wave.number;
    const scoreRecord = s.score > this.best.score;
    const waveRecord = wave > this.best.wave;
    if (scoreRecord) this.best.score = s.score;
    if (waveRecord) this.best.wave = wave;
    if (scoreRecord || waveRecord) saveJson(LS_BEST, this.best);

    const sheet = this.$<HTMLDivElement>('end-sheet');
    sheet.classList.toggle('is-defeat', kind === 'defeat');
    this.$('end-kicker').textContent = kind === 'victory' ? 'THE CAMPAIGN IS WON' : 'THE REIGN ENDS';
    this.$('end-title').textContent = kind === 'victory' ? 'THE REALM ENDURES' : 'THE CROWN HAS FALLEN';
    this.$('end-blurb').textContent = kind === 'victory'
      ? 'Twenty waves shattered against your banner. The bards will need a bigger tavern — keep riding for glory and ever-growing hordes.'
      : this.lastWords === 'boss'
        ? 'A champion of the horde reached the palace gate and tore it from its hinges. Forge a new legend.'
        : 'The horde overwhelmed the Crown and poured through the streets. Sharpen your scepter and ride again.';
    this.$('end-score').textContent = fmtInt(s.score);
    const bestEl = this.$('end-best');
    bestEl.textContent = scoreRecord ? '★ NEW BEST SCORE ★' : waveRecord ? '★ NEW BEST WAVE ★' : `BEST · ${fmtInt(oldBest.score)} PTS`;
    bestEl.classList.toggle('is-record', scoreRecord || waveRecord);

    const stats: Array<[string, string]> = [
      ['WAVE', String(wave)],
      ['KILLS', fmtInt(s.kills)],
      ['BEST COMBO', `x${s.bestCombo}`],
      ['BOSSES', String(s.bossesKilled)],
      ['COINS EARNED', fmtInt(s.totalCoins)],
      ['TIME', fmtTime(s.time)],
    ];
    this.$('end-stats').innerHTML = stats.map(([label, val]) =>
      `<div class="end-stat"><span>${label}</span><b>${val}</b></div>`).join('');

    const owned = ownedBoons(s);
    this.$('end-boons').innerHTML = owned.length
      ? owned.map(({ def, stacks }) =>
        `<span class="boon-chip">${icon(def.icon)}${def.name}${stacks > 1 ? ` &times;${stacks}` : ''}</span>`).join('')
      : '<span class="boon-chip">NO DECREES CHOSEN</span>';

    this.$('btn-end-primary').textContent = kind === 'victory' ? 'CONTINUE ENDLESS' : 'RIDE AGAIN';
    this.$<HTMLButtonElement>('btn-end-new').classList.toggle('is-hidden', kind !== 'victory');
    this.$('btn-end-new').textContent = 'NEW RUN';
    this.showOverlay(this.overlayEnd);
    this.updateHud(true);
    if (kind === 'victory') this.audio.hornSting();
    this.blurActive();
  }

  private continueEndlessFlow(): void {
    const s = this.state;
    if (!s || this.endKind !== 'victory') return;
    if (!continueEndless(s)) return;
    this.hideOverlay(this.overlayEnd);
    this.endKind = null;
    this.endShown = false;
    this.lastWords = 'hp';
    this.slowmo = 0;
    this.view = 'playing';
    this.input.reset();
    this.input.enabled = false;
    this.updateHud(true);
    if (this.pendingVictoryBoon) {
      this.pendingVictoryBoon = false;
      this.openDecree('boss');
    } else {
      this.input.enabled = true;
      this.blurActive();
    }
  }

  // -----------------------------------------------------------------------
  // Event processing
  // -----------------------------------------------------------------------

  private flushEvents(): void {
    const s = this.state;
    if (!s) return;
    const events = drainEvents(s);
    if (!events.length) return;
    this.renderer.handleEvents(events);
    this.audio.handleEvents(events);
    this.processEvents(events);
  }

  private processEvents(events: SimEvent[]): void {
    let bossWaveCleared = false;
    for (const e of events) {
      if (e.type === 'waveCleared') {
        if (e.boss) { bossWaveCleared = true; this.pendingBossDecree = true; }
      } else if (e.type === 'wrathTrigger') {
        this.slowmo = Math.max(this.slowmo, 0.86);
      } else if (e.type === 'bossKilled') {
        this.slowmo = Math.max(this.slowmo, 0.36);
      } else if (e.type === 'enemyLeak' && e.boss) {
        this.lastWords = 'boss';
      } else if (e.type === 'victory') {
        this.pendingVictoryBoon = bossWaveCleared || this.state?.wave.hasBoss === true;
        this.pendingBossDecree = false;
        this.showEnd('victory');
        return;
      } else if (e.type === 'gameOver') {
        this.pendingBossDecree = false;
        this.showEnd('defeat');
        return;
      }
    }
    if (this.pendingBossDecree && this.state && this.state.mode === 'playing' && this.view === 'playing') {
      this.pendingBossDecree = false;
      this.openDecree('boss');
    }
  }

  // -----------------------------------------------------------------------
  // Debug host
  // -----------------------------------------------------------------------

  get debugHost(): DebugHost {
    return {
      getDebugInfo: () => this.getDebugInfo(),
      jumpToWave: (w) => this.debugJumpToWave(w),
      addCoins: (n) => this.debugAddCoins(n),
      fillWrath: () => this.debugFillWrath(),
      triggerWrath: () => this.debugTriggerWrath(),
      killAll: () => this.debugKillAll(),
      clearWave: () => this.debugClearWave(),
      spawnBoss: () => this.debugSpawnBoss(),
      spawnElites: () => this.debugSpawnElites(),
      toggleGod: () => this.debugToggleGod(),
      cycleSpeed: () => this.debugCycleSpeed(),
      win: () => this.debugWin(),
      lose: () => this.debugLoseNow(),
      openDecree: () => this.debugOpenDecree(),
      restart: (seed) => this.debugRestart(seed),
    };
  }

  private getDebugInfo(): DebugInfo {
    const s = this.state;
    const boss = s ? currentBoss(s) : null;
    return {
      active: !!s,
      seed: s ? s.seed : null,
      view: this.view,
      wave: s ? s.wave.number : 0,
      phase: s ? s.wave.phase : '-',
      hp: s ? s.crownHp : 0,
      maxHp: s ? s.crownMaxHp : 0,
      coins: s ? Math.floor(s.coins) : 0,
      kills: s ? s.kills : 0,
      score: s ? s.score : 0,
      enemies: s ? s.enemies.length : 0,
      towers: s ? s.towers.length : 0,
      boss: boss ? bossTitle(s!.wave.number) : null,
      wrath: s ? s.wrath.meter : 0,
      god: this.debugGod,
      speed: SPEEDS[this.debugSpeedIndex],
    };
  }

  /** Close overlays and make sure a live run is in the playing state. */
  private debugEnsurePlaying(): GameState {
    if (!this.state || this.view === 'title') {
      this.beginRun(undefined, { debug: true });
    }
    const s = this.state!;
    this.hideOverlay(this.overlayPause);
    this.hideOverlay(this.overlayBuild);
    this.hideOverlay(this.overlayDecree);
    this.hideOverlay(this.overlayEnd);
    this.hideOverlay(this.overlayHelp);
    this.helpOpen = false;
    this.endShown = false;
    this.endKind = null;
    this.selectedPad = null;
    this.decreeChoices = [];
    if (s.mode !== 'playing') {
      s.mode = 'playing';
      s.endless = false;
      s.wave.phase = 'intermission';
      s.wave.timeLeft = 0.4;
      s.wave.queue = [];
      s.wave.queueIndex = 0;
      s.wave.hasBoss = false;
      s.wave.bossId = null;
    }
    this.view = 'playing';
    this.hintsActive = false;
    this.slowmo = 0;
    this.pendingBossDecree = false;
    this.input.reset();
    this.input.enabled = true;
    this.setHudVisible(true);
    this.hideOverlay(this.overlayEnd);
    return s;
  }

  private debugJumpToWave(n: number): void {
    const s = this.debugEnsurePlaying();
    const wave = Math.max(1, Math.min(999, Math.floor(n)));
    s.enemies = [];
    s.bolts = [];
    s.arrows = [];
    s.enemyShots = [];
    s.shockwaves = [];
    s.wrath.active = 0;
    s.wrath.elapsed = 0;
    s.wrath.strikes = [];
    s.wave.number = wave;
    s.wave.phase = 'intermission';
    s.wave.timeLeft = 0.25;
    s.wave.queue = [];
    s.wave.queueIndex = 0;
    s.wave.hasBoss = false;
    s.wave.bossId = null;
    s.wave.leaked = 0;
    s.wave.killsThisWave = 0;
    s.mode = 'playing';
    s.timeScale = 1;
    this.input.pads = s.pads.map((p) => ({ x: p.x, y: p.y, unlocked: s.wave.number >= p.unlockWave }));
    this.updateHud(true);
    this.toast(`Debug: jumped to wave ${wave}.`, 1100);
  }

  private debugAddCoins(amount: number): void {
    const s = this.debugEnsurePlaying();
    debugAddCoins(s, amount);
    this.updateHud(true);
    this.toast(`Debug: +${amount} coins.`, 1000);
  }

  private debugFillWrath(): void {
    const s = this.debugEnsurePlaying();
    s.wrath.meter = 100;
    this.updateHud(true);
    this.toast('Debug: Crown Fire charged.', 1000);
  }

  private debugTriggerWrath(): void {
    const s = this.debugEnsurePlaying();
    if (triggerWrath(s)) {
      this.slowmo = 0.86;
      this.flushEvents();
      this.updateHud(true);
    } else {
      this.toast('Debug: Wrath not ready.', 1000);
    }
  }

  private debugKillAll(): void {
    const s = this.debugEnsurePlaying();
    debugKillAll(s);
    step(s, EMPTY_INPUT, 1 / 60);
    this.flushEvents();
    this.updateHud(true);
  }

  private debugClearWave(): void {
    const s = this.debugEnsurePlaying();
    debugKillAll(s);
    s.wave.queue = [];
    s.wave.queueIndex = 0;
    s.wave.phase = 'clearing';
    step(s, EMPTY_INPUT, 1 / 60);
    this.flushEvents();
    this.updateHud(true);
  }

  private debugSpawnBoss(): void {
    const s = this.debugEnsurePlaying();
    let bossWave = Math.max(4, Math.ceil((s.wave.number + 1) / 4) * 4);
    if (isBossWave(s.wave.number) && !currentBoss(s)) bossWave = s.wave.number;
    const kind: EnemyKey = bossKeyForWave(bossWave);
    debugSpawn(s, kind, { dist: 150, wave: bossWave });
    this.flushEvents();
    this.updateHud(true);
    this.toast(`Debug: ${bossTitle(bossWave)} spawned.`, 1200);
  }

  private debugSpawnElites(): void {
    const s = this.debugEnsurePlaying();
    const w = s.wave.number;
    debugSpawn(s, 'ogre', { elite: true, dist: 380, wave: w });
    debugSpawn(s, 'ogre', { elite: true, dist: 620, wave: w });
    debugSpawn(s, 'orc', { elite: true, dist: 500, wave: w });
    debugSpawn(s, 'orc', { elite: true, dist: 760, wave: w });
    this.flushEvents();
    this.updateHud(true);
    this.toast('Debug: elite pack spawned.', 1000);
  }

  private debugToggleGod(): void {
    this.debugGod = !this.debugGod;
    if (this.state) this.state.godMode = this.debugGod;
    this.toast(`Debug: god mode ${this.debugGod ? 'ON' : 'OFF'}.`, 1000);
  }

  private debugCycleSpeed(): void {
    this.debugSpeedIndex = (this.debugSpeedIndex + 1) % SPEEDS.length;
    this.toast(`Debug: sim speed x${SPEEDS[this.debugSpeedIndex]}.`, 1000);
  }

  private debugWin(): void {
    const s = this.debugEnsurePlaying();
    s.endless = false;
    s.enemies = [];
    s.bolts = [];
    s.arrows = [];
    s.enemyShots = [];
    s.shockwaves = [];
    s.wrath.active = 0;
    s.wave.number = FINAL_WAVE;
    s.wave.phase = 'clearing';
    s.wave.queue = [];
    s.wave.queueIndex = 0;
    s.wave.hasBoss = true;
    s.wave.bossId = null;
    step(s, EMPTY_INPUT, 1 / 60);
    this.flushEvents();
    this.updateHud(true);
  }

  private debugLoseNow(): void {
    const s = this.debugEnsurePlaying();
    this.lastWords = 'hp';
    simDebugLose(s);
    this.flushEvents();
    this.updateHud(true);
  }

  private debugOpenDecree(): void {
    const s = this.debugEnsurePlaying();
    // If the wave was just set to intermission this still rolls fresh boons.
    void s;
    this.openDecree('debug');
  }

  private debugRestart(seed?: number): void {
    const sd = seed != null && Number.isFinite(seed) ? Math.abs(Math.floor(seed)) >>> 0 : undefined;
    this.hideOverlay(this.overlayHelp);
    this.helpOpen = false;
    this.beginRun(sd, { debug: true });
    this.updateHud(true);
  }

  // -----------------------------------------------------------------------
  // HUD
  // -----------------------------------------------------------------------

  private updateHud(force = false): void {
    const s = this.state;
    if (!s) return;
    const ratio = s.crownMaxHp > 0 ? s.crownHp / s.crownMaxHp : 0;
    this.crownText.textContent = `${s.crownHp} / ${s.crownMaxHp}`;
    this.crownFill.style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
    this.crownMeter.classList.toggle('is-low', ratio <= 0.25);
    this.crownMeter.classList.toggle('is-mid', ratio > 0.25 && ratio <= 0.5);
    this.waveNum.textContent = String(s.wave.number);

    const coins = Math.floor(s.coins + 1e-6);
    if (coins !== this.lastCoins) {
      const gained = this.lastCoins >= 0 && coins > this.lastCoins;
      this.coinNum.textContent = coins.toLocaleString('en-US');
      if (gained) {
        this.coinPill.classList.remove('bump');
        void this.coinPill.offsetWidth;
        this.coinPill.classList.add('bump');
      }
      this.lastCoins = coins;
    }

    const boss = currentBoss(s);
    this.bossBar.classList.toggle('is-hidden', !boss);
    if (boss) {
      const label = isBossWave(s.wave.number) && bossKeyForWave(s.wave.number) === boss.kind
        ? bossTitle(s.wave.number)
        : ENEMIES[boss.kind].name;
      this.bossName.textContent = label.toUpperCase();
      this.bossHpText.textContent = `${Math.ceil(boss.hp).toLocaleString('en-US')} / ${Math.ceil(boss.maxHp).toLocaleString('en-US')}`;
      this.bossFill.style.width = `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`;
    }

    const showCombo = s.combo >= 3;
    this.comboBadge.classList.toggle('is-hidden', !showCombo);
    if (showCombo) {
      this.comboX.textContent = `x${s.combo}`;
      this.comboFill.style.width = `${Math.max(0, Math.min(100, (s.comboTimer / COMBO_WINDOW) * 100))}%`;
      this.comboBadge.classList.toggle('is-hot', s.combo >= 25);
    }

    const meter = Math.max(0, Math.min(100, s.wrath.meter));
    this.wrathBtn.style.setProperty('--wrath', `${meter}%`);
    const busy = s.wrath.active > 0;
    const ready = meter >= 99.999 && !busy && s.mode === 'playing';
    this.wrathBtn.classList.toggle('is-ready', ready);
    this.wrathBtn.classList.toggle('is-busy', busy);
    this.wrathBtn.setAttribute('aria-disabled', String(!ready && !busy));
    this.wrathPct.textContent = busy ? 'BURN!' : ready ? 'READY' : `${Math.floor(meter)}%`;
  }

  // -----------------------------------------------------------------------
  // Main loop
  // -----------------------------------------------------------------------

  private frame = (ts: number): void => {
    const now = ts / 1000;
    let dt = this.lastTs ? now - this.lastTs : 1 / 60;
    this.lastTs = now;
    dt = Math.max(0, Math.min(0.05, dt));

    const s = this.state;
    if (this.view === 'playing' && s) {
      this.input.pads = s.pads.map((p) => ({ x: p.x, y: p.y, unlocked: s.wave.number >= p.unlockWave }));
      const frame = this.input.getFrame(s.player.x, s.player.y);
      const speed = SPEEDS[this.debugSpeedIndex];
      for (let k = 0; k < speed; k++) {
        if (!this.state || this.view !== 'playing') break;
        const st = this.state;
        st.timeScale = this.slowmo > 0 ? 0.3 : 1;
        step(st, frame, dt);
        this.flushEvents();
      }
      if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - dt);

      if (this.hintsActive && this.state) {
        const inp = this.input;
        if ((inp.usedMove && inp.usedAim && inp.usedBuild) || this.state.wave.number > 2) {
          this.hintsActive = false;
          this.hintsDone = true;
          saveBool(LS_HINTS, true);
        }
      }
      if (this.state) this.updateHud();
    } else if (this.state && (this.view === 'build' || this.view === 'decree' || this.view === 'paused' || this.view === 'end')) {
      this.updateHud();
    }

    // Render.
    if (this.view === 'title') {
      this.renderer.renderAttract(dt, this.hero);
    } else if (this.state) {
      const ui: RenderUI = {
        hero: this.hero,
        selectedPad: this.selectedPad,
        sticks: this.view === 'playing' ? this.input.getSticks() : { move: null, aim: null },
        hints: this.view === 'playing' && this.hintsActive
          ? { move: !this.input.usedMove, aim: !this.input.usedAim, build: !this.input.usedBuild, touch: this.touchMode }
          : null,
        reducedShake: !this.settings.shake,
      };
      this.renderer.render(this.state, this.view === 'playing' ? dt : 0, ui);
    }

    const bossOut = this.state ? !!currentBoss(this.state) : false;
    this.audio.updateMusic(this.view === 'playing', bossOut);

    requestAnimationFrame(this.frame);
  };
}
