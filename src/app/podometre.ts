import { Component, Injectable, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from './api';
import { Bars } from './shared';

const jourIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Compteur de pas du téléphone (capteur de mouvement) : détecte les pics d'accélération de la marche.
 * Il compte tant que l'application est ouverte, même si on change de page ; le total du jour est enregistré
 * toutes les 20 secondes et à l'arrêt.
 */
@Injectable({ providedIn: 'root' })
export class CompteurPas {
  private api = inject(Api);
  actif = false;
  pasSession = 0;
  base = 0;            // pas déjà enregistrés aujourd'hui au démarrage
  jour = jourIso();
  private lisse = 9.81; private dernierPic = 0; private auDessus = false;
  private minuteur: any = null;
  private dernierEnvoi = -1;
  /** Appelé après chaque enregistrement (le composant recharge son historique). */
  apresEnvoi: (() => void) | null = null;

  get disponible() { return typeof window !== 'undefined' && 'DeviceMotionEvent' in window; }
  get total() { return this.base + this.pasSession; }

  async demarrer(baseDuJour: number) {
    if (this.actif) return;
    const DM: any = (window as any).DeviceMotionEvent;
    // iPhone : autorisation explicite du capteur de mouvement
    if (DM && typeof DM.requestPermission === 'function') {
      try { if ((await DM.requestPermission()) !== 'granted') { this.api.toast('Accès au capteur de mouvement refusé'); return; } }
      catch { this.api.toast('Accès au capteur de mouvement impossible'); return; }
    }
    this.base = baseDuJour; this.pasSession = 0; this.jour = jourIso(); this.dernierEnvoi = -1;
    window.addEventListener('devicemotion', this.mesure);
    this.actif = true;
    this.minuteur = setInterval(() => this.envoyer(), 20000);
    // Aucun signal du capteur au bout de 3 s : ordinateur ou capteur absent
    setTimeout(() => { if (this.actif && this.lisse === 9.81) { this.arreter(); this.api.toast("Pas de capteur de mouvement sur cet appareil : saisis tes pas à la main."); } }, 3000);
  }
  async arreter() {
    if (!this.actif) return;
    window.removeEventListener('devicemotion', this.mesure);
    clearInterval(this.minuteur); this.actif = false;
    await this.envoyer();
    this.lisse = 9.81;
  }
  private mesure = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null) return;
    const norme = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
    this.lisse = this.lisse * 0.8 + norme * 0.2;          // filtre passe-bas
    const t = performance.now();
    if (!this.auDessus && this.lisse > 11.2 && t - this.dernierPic > 280) { this.auDessus = true; this.dernierPic = t; this.pasSession++; }
    else if (this.auDessus && this.lisse < 10.2) this.auDessus = false;
    if (jourIso() !== this.jour) { this.envoyer(); this.jour = jourIso(); this.base = 0; this.pasSession = 0; } // minuit
  };
  async envoyer() {
    if (this.total === this.dernierEnvoi) return;
    try { await this.api.put('/pas/' + this.jour, { pas: this.total, source: 'telephone' }); this.dernierEnvoi = this.total; this.apresEnvoi?.(); }
    catch { /* nouvel essai au prochain envoi */ }
  }
}

/** Carte « Podomètre » : pas du jour, objectif, 7 derniers jours, saisie du total de la montre ou comptage par le téléphone. */
@Component({ selector: 'app-podometre', standalone: true, imports: [FormsModule, Bars], template: `
  <div class="card"><h2>Podomètre</h2>
    <div class="pas-jour">
      <b>{{ fr(affiche()) }}</b><span class="muted"> pas aujourd'hui · objectif {{ fr(objectif) }}</span>
      <u class="pas-barre"><i [style.width.%]="pct()"></i></u>
    </div>
    <div class="pas-actions">
      @if (compteur.disponible) {
        @if (compteur.actif) { <button (click)="compteur.arreter()">■ Arrêter le comptage ({{ compteur.pasSession }})</button> }
        @else { <button class="sec" style="margin-top:10px" (click)="compteur.demarrer(pasDuJour())">▶ Compter avec ce téléphone</button> }
      }
      <span class="pas-saisie"><input type="number" min="0" inputmode="numeric" [(ngModel)]="saisie" placeholder="Pas lus sur ta montre"><button (click)="enregistrer()" [disabled]="saisie === null || saisie === ''">Enregistrer</button></span>
    </div>
    @if (jours.length) { <app-bars [vals]="valeurs()" [labs]="etiquettes()" /> }
    <p class="muted" style="margin:8px 0 0">Les montres connectées (Apple Watch, Garmin, Fitbit, Samsung…) ne partagent pas leurs pas avec une application web :
      recopie le total affiché par ta montre ou ton application santé, ou laisse le téléphone compter pendant ta marche (application ouverte).</p>
  </div>` })
export class Podometre {
  api = inject(Api);
  compteur = inject(CompteurPas);
  objectif = 10000;
  fr = (n: number) => n.toLocaleString('fr-FR');
  jours: { date_jour: string; pas: number }[] = [];
  saisie: any = null;

  constructor() { this.charger(); this.compteur.apresEnvoi = () => this.charger(); }
  ngOnDestroy() { this.compteur.apresEnvoi = null; }

  async charger() {
    const fin = new Date(), debut = new Date(); debut.setDate(fin.getDate() - 6);
    try { this.jours = await this.api.get(`/pas?from=${jourIso(debut)}&to=${jourIso(fin)}`); } catch { this.jours = []; }
  }
  pasDuJour() { return this.jours.find((j) => j.date_jour === jourIso())?.pas || 0; }
  affiche() { return this.compteur.actif ? this.compteur.total : this.pasDuJour(); }
  pct() { return Math.min(100, (this.affiche() / this.objectif) * 100); }
  private semaine() {
    return Array.from({ length: 7 }, (_, k) => { const d = new Date(); d.setDate(d.getDate() - 6 + k); return d; });
  }
  valeurs() { return this.semaine().map((d) => (jourIso(d) === jourIso() ? this.affiche() : this.jours.find((j) => j.date_jour === jourIso(d))?.pas || 0)); }
  etiquettes() { return this.semaine().map((d) => d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')); }
  async enregistrer() {
    const n = Math.round(Number(this.saisie));
    if (!Number.isFinite(n) || n < 0) { this.api.toast('Nombre de pas invalide'); return; }
    try {
      if (this.compteur.actif) await this.compteur.arreter();
      await this.api.put('/pas/' + jourIso(), { pas: n, source: 'montre' });
      this.saisie = null; this.api.toast('Pas enregistrés'); this.charger();
    } catch (e: any) { this.api.toast(e.message); }
  }
}
