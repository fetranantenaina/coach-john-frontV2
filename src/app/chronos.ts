import { Component, OnDestroy } from '@angular/core';

interface Chrono { cle: 'activite' | 'pause'; titre: string; debut: number | null; cumul: number; x: number | null; y: number | null; }

const STOCKAGE = 'chronos-v1';
function lire(): any { try { return JSON.parse(localStorage.getItem(STOCKAGE) || 'null'); } catch { return null; } }

/**
 * Deux chronomètres flottants et indépendants (activité, pause) : on les déplace au doigt ou à la souris,
 * chacun démarre / s'arrête / repart à zéro seul. Le temps continue si on quitte la page (heure de départ mémorisée).
 * Couleurs identiques en mode jour et nuit : chiffres noirs sur fond gris translucide.
 */
@Component({ selector: 'app-chronos', standalone: true, template: `
  @if (visibles) {
    @for (c of chronos; track c.cle; let i = $index) {
      <div class="chrono" [class.marche]="c.debut !== null" [style.left.px]="pos(c, i).x" [style.top.px]="pos(c, i).y"
           (pointerdown)="saisir($event, c, i)" role="timer" [attr.aria-label]="c.titre + ' ' + texte(c)">
        <small>{{ c.titre }}</small>
        <b>{{ texte(c) }}</b>
        <span class="chrono-btn">
          <button type="button" class="lien" (pointerdown)="$event.stopPropagation()" (click)="basculer(c)" [attr.aria-label]="c.debut !== null ? 'Arrêter ' + c.titre : 'Démarrer ' + c.titre">{{ c.debut !== null ? '❚❚' : '▶' }}</button>
          <button type="button" class="lien" (pointerdown)="$event.stopPropagation()" (click)="zero(c)" [attr.aria-label]="'Remettre ' + c.titre + ' à zéro'">↺</button>
        </span>
      </div>
    }
  }
  <button type="button" class="lien chrono-toggle" (click)="visibles = !visibles; sauver()" [attr.aria-label]="visibles ? 'Masquer les chronomètres' : 'Afficher les chronomètres'" [title]="visibles ? 'Masquer les chronomètres' : 'Chronomètres'">⏱{{ visibles ? '×' : '' }}</button>` })
export class Chronos implements OnDestroy {
  chronos: Chrono[] = [
    { cle: 'activite', titre: 'Activité', debut: null, cumul: 0, x: null, y: null },
    { cle: 'pause', titre: 'Pause', debut: null, cumul: 0, x: null, y: null },
  ];
  visibles = true;
  maintenant = Date.now();
  private tic = setInterval(() => (this.maintenant = Date.now()), 200);
  private glisse: { c: Chrono; dx: number; dy: number; el: HTMLElement } | null = null;

  constructor() {
    const s = lire();
    if (s) {
      this.visibles = s.visibles !== false;
      for (const c of this.chronos) Object.assign(c, s[c.cle] || {});
    }
  }
  ngOnDestroy() { clearInterval(this.tic); this.lacher(); }

  sauver() {
    const s: any = { visibles: this.visibles };
    for (const c of this.chronos) s[c.cle] = { debut: c.debut, cumul: c.cumul, x: c.x, y: c.y };
    try { localStorage.setItem(STOCKAGE, JSON.stringify(s)); } catch { /* navigation privée */ }
  }
  ms(c: Chrono) { return c.cumul + (c.debut !== null ? Math.max(0, this.maintenant - c.debut) : 0); }
  texte(c: Chrono) {
    const t = Math.floor(this.ms(c) / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }
  basculer(c: Chrono) {
    this.maintenant = Date.now();
    if (c.debut !== null) { c.cumul += this.maintenant - c.debut; c.debut = null; } else c.debut = this.maintenant;
    this.sauver();
  }
  zero(c: Chrono) { c.cumul = 0; c.debut = c.debut !== null ? Date.now() : null; this.sauver(); }

  /** Position à l'écran (par défaut : en bas à droite, l'un au-dessus de l'autre), toujours ramenée dans la fenêtre. */
  pos(c: Chrono, i: number) {
    const L = 132, H = 84, W = window.innerWidth, Hh = window.innerHeight;
    const x = c.x ?? W - L - 12, y = c.y ?? Hh - 140 - (2 - i) * (H + 8);
    return { x: Math.min(Math.max(4, x), W - L - 4), y: Math.min(Math.max(4, y), Hh - H - 4) };
  }
  saisir(ev: PointerEvent, c: Chrono, i: number) {
    const el = ev.currentTarget as HTMLElement, p = this.pos(c, i);
    this.glisse = { c, dx: ev.clientX - p.x, dy: ev.clientY - p.y, el };
    el.setPointerCapture?.(ev.pointerId);
    el.addEventListener('pointermove', this.bouger);
    el.addEventListener('pointerup', this.lacher);
    el.addEventListener('pointercancel', this.lacher);
  }
  private bouger = (ev: PointerEvent) => {
    if (!this.glisse) return;
    ev.preventDefault();
    this.glisse.c.x = ev.clientX - this.glisse.dx; this.glisse.c.y = ev.clientY - this.glisse.dy;
  };
  private lacher = () => {
    if (!this.glisse) return;
    const el = this.glisse.el;
    el.removeEventListener('pointermove', this.bouger); el.removeEventListener('pointerup', this.lacher); el.removeEventListener('pointercancel', this.lacher);
    this.glisse = null; this.sauver();
  };
}
