// Debug panel + host contract. Only instantiated when `?debug=1` (or in dev).
// Every capability is also exposed on window.__ancientOnslaught for automation.

export interface DebugInfo {
  active: boolean;
  seed: number | null;
  view: string;
  wave: number;
  phase: string;
  hp: number;
  maxHp: number;
  coins: number;
  kills: number;
  score: number;
  enemies: number;
  towers: number;
  boss: string | null;
  wrath: number;
  god: boolean;
  speed: number;
}

export interface DebugHost {
  getDebugInfo(): DebugInfo;
  jumpToWave(wave: number): void;
  addCoins(amount: number): void;
  fillWrath(): void;
  triggerWrath(): void;
  killAll(): void;
  clearWave(): void;
  spawnBoss(): void;
  spawnElites(): void;
  toggleGod(): void;
  cycleSpeed(): void;
  win(): void;
  lose(): void;
  openDecree(): void;
  restart(seed?: number): void;
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export class DebugPanel {
  private root = $<HTMLDivElement>('debug-panel');
  private body = $<HTMLDivElement>('dbg-body');
  private statePre = $<HTMLPreElement>('dbg-state');
  private waveInput = $<HTMLInputElement>('dbg-wave');
  private seedInput = $<HTMLInputElement>('dbg-seed');
  private godBtn = $<HTMLButtonElement>('dbg-god');
  private speedBtn = $<HTMLButtonElement>('dbg-speed');
  private collapseBtn = $<HTMLButtonElement>('dbg-collapse');
  private timer = 0;

  constructor(private host: DebugHost) {
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Backquote' || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      this.toggle();
    });
    this.bind('dbg-jump', () => {
      const n = Number(this.waveInput.value);
      if (Number.isFinite(n) && n >= 1) this.host.jumpToWave(Math.floor(n));
    });
    this.bind('dbg-clearwave', () => this.host.clearWave());
    this.bind('dbg-coins', () => this.host.addCoins(500));
    this.bind('dbg-wrath', () => this.host.fillWrath());
    this.bind('dbg-killall', () => this.host.killAll());
    this.bind('dbg-boss', () => this.host.spawnBoss());
    this.bind('dbg-elite', () => this.host.spawnElites());
    this.bind('dbg-decree', () => this.host.openDecree());
    this.bind('dbg-god', () => { this.host.toggleGod(); this.refresh(); });
    this.bind('dbg-speed', () => { this.host.cycleSpeed(); this.refresh(); });
    this.bind('dbg-win', () => this.host.win());
    this.bind('dbg-lose', () => this.host.lose());
    this.bind('dbg-restart', () => {
      const v = this.seedInput.value.trim();
      this.host.restart(v === '' ? undefined : Number(v));
    });
    this.collapseBtn.addEventListener('click', () => {
      const collapsed = this.root.classList.toggle('is-collapsed');
      this.collapseBtn.textContent = collapsed ? 'SHOW' : 'HIDE';
    });
    // Quake-style console toggle makes screenshots/debugging pleasant.
    (window as unknown as { __debugPanel?: DebugPanel }).__debugPanel = this;
    this.show();
    this.timer = window.setInterval(() => this.refresh(), 140);
    this.refresh();
  }

  private bind(id: string, fn: () => void): void {
    const el = document.getElementById(id);
    el?.addEventListener('click', (e) => {
      e.preventDefault();
      fn();
      this.refresh();
    });
  }

  private refresh(): void {
    if (this.root.classList.contains('is-hidden')) return;
    const info = this.host.getDebugInfo();
    this.godBtn.textContent = `God: ${info.god ? 'ON' : 'OFF'}`;
    this.godBtn.classList.toggle('is-on', info.god);
    this.speedBtn.textContent = `Speed x${info.speed}`;
    this.speedBtn.classList.toggle('is-on', info.speed > 1);
    if (document.activeElement !== this.waveInput && Number.isFinite(info.wave)) {
      this.waveInput.value = String(info.wave);
    }
    this.statePre.textContent = [
      `active   ${info.active ? 'yes' : 'no'}   view ${info.view}`,
      `seed     ${info.seed ?? '-'}`,
      `wave     ${info.wave} (${info.phase})   hp ${info.hp}/${info.maxHp}`,
      `coins    ${info.coins}   kills ${info.kills}   score ${info.score}`,
      `enemies  ${info.enemies}   towers ${info.towers}`,
      `boss     ${info.boss ?? '-'}`,
      `wrath    ${Math.floor(info.wrath)}%   god ${info.god ? 'ON' : 'off'}   speed x${info.speed}`,
    ].join('\n');
  }

  show(): void {
    this.root.classList.remove('is-hidden');
    this.refresh();
  }

  hide(): void {
    this.root.classList.add('is-hidden');
  }

  toggle(): void {
    this.root.classList.toggle('is-hidden');
    if (!this.root.classList.contains('is-hidden')) this.refresh();
  }

  destroy(): void {
    window.clearInterval(this.timer);
  }
}
