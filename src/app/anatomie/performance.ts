import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../api';
import { Courbe, SerieCourbe } from '../courbe';
import { NOMS_ACTIVITES } from './echelle';
import { norm, texteCible } from '../pages/seances/ligne-form';

/** Mesures possibles d'une ligne de journal, dans l'ordre de préférence d'affichage. */
const MESURES: { cle: string; nom: string; unite: string; couleur: string; val: (r: any) => number | null }[] = [
  { cle: 'kg', nom: 'Charge', unite: 'kg', couleur: '#d8b25a', val: (r) => r.poids_kg },
  { cle: 'lvl', nom: 'Niveau', unite: 'Lvl', couleur: '#7fb0c4', val: (r) => r.niveau_num },
  { cle: 'vitesse', nom: 'Vitesse', unite: 'km/h', couleur: '#e0703c', val: (r) => r.vitesse },
  { cle: 'temps', nom: 'Temps', unite: 'min', couleur: '#5aa469', val: (r) => (r.duree_secondes ? Math.round((r.duree_secondes / 60) * 10) / 10 : null) },
  { cle: 'reps', nom: 'Répétitions', unite: 'rép.', couleur: '#a37fc4', val: (r) => r.repetitions },
];

/**
 * « Performance personnelle » : on cherche une cible (muscle, cardio, souplesse, endurance…), on choisit l'exercice,
 * et la courbe montre l'évolution par date (x) : charge en kg / niveau pour la musculation, vitesse et temps pour le cardio.
 * Une valeur par jour : la meilleure de la journée.
 */
@Component({ selector: 'app-performance', standalone: true, imports: [FormsModule, Courbe], template: `
  <div class="card" id="performance"><h2>Performance personnelle</h2>
    <input [(ngModel)]="q" placeholder="Rechercher une cible : pectoraux, cardio, souplesse, endurance…" aria-label="Rechercher une cible">
    <div class="chips" style="margin-top:8px">
      @for (c of ciblesFiltrees(); track c.cible) {
        <span class="chip" role="button" tabindex="0" [class.on]="cible === c.cible" (click)="choisir(c.cible)" (keyup.enter)="choisir(c.cible)">
          {{ c.nom_fr || c.cible }}@if (c.nom_fr && c.nom_fr.toUpperCase() !== c.cible) { <small>{{ c.cible }}</small> }</span>
      } @empty { <span class="muted">{{ cibles.length ? 'Aucune cible ne correspond.' : 'Aucun exercice enregistré pour le moment.' }}</span> }
    </div>
    @if (cible) {
      @if (!lignes) { <div class="spin-ligne"><i class="spinner"></i>Chargement…</div> }
      @else if (!lignes.length) { <p class="muted">Aucun exercice sur cette cible.</p> }
      @else {
        <p class="facette-titre">Exercice</p>
        <div class="chips">@for (e of exercices(); track e.id) {
          <span class="chip" role="button" tabindex="0" [class.on]="exo === e.id" (click)="choisirExo(e.id)" (keyup.enter)="choisirExo(e.id)">{{ e.nom }} <small>{{ e.n }}</small></span> }</div>
        @if (mesuresDispo().length) {
          <p class="facette-titre">Courbes</p>
          <div class="chips">@for (m of mesuresDispo(); track m.cle) {
            <span class="chip" role="button" tabindex="0" [class.on]="affichees.has(m.cle)" (click)="basculer(m.cle)" (keyup.enter)="basculer(m.cle)"><i class="pastille" [style.background]="m.couleur"></i>{{ m.nom }} ({{ m.unite }})</span> }</div>
          @if (graphe.series.length) {
            <app-courbe [dates]="graphe.dates" [series]="graphe.series" />
            <div class="stats" style="margin-top:8px">@for (r of resume(); track r.nom) {
              <div class="stat"><small>{{ r.nom }}</small><b>{{ r.dernier }} <em>{{ r.unite }}</em></b><small>record {{ r.record }} · {{ r.evol }}</small></div> }</div>
          } @else { <p class="muted">Choisis au moins une courbe.</p> }
        } @else {
          <p class="muted">Pas de valeur chiffrée pour cet exercice (charge, niveau, vitesse ou temps). Saisis par ex. « 20kg », « Lvl 3 », « speed 8 » ou « 15mn ».</p>
        }
      }
    }
  </div>` })
export class PerformancePerso {
  api = inject(Api);
  q = '';
  cibles: any[] = [];
  cible: string | null = null;
  lignes: any[] | null = null;
  exo: number | null = null;
  affichees = new Set<string>();
  graphe: { dates: string[]; series: SerieCourbe[] } = { dates: [], series: [] };

  constructor() { this.charger(); }
  async charger() {
    try {
      this.cibles = (await this.api.get('/performances/cibles')).map((c: any) => ({ ...c, texte: texteCible(c) + ' ' + norm(NOMS_ACTIVITES[c.activite] || '') }));
    } catch (e: any) { this.api.toast(e.message); }
  }
  ciblesFiltrees() { const t = norm(this.q); return this.cibles.filter((c) => !t || c.texte.includes(t)).slice(0, t ? 24 : 12); }

  async choisir(c: string) {
    if (this.cible === c) return;
    this.cible = c; this.lignes = null; this.exo = null;
    try {
      const l = await this.api.get('/performances?cible=' + encodeURIComponent(c));
      if (this.cible !== c) return;
      this.lignes = l;
      this.choisirExo(this.exercices()[0]?.id ?? null);
    } catch (e: any) { this.api.toast(e.message); this.cible = null; }
  }
  /** Exercices de la cible, le plus pratiqué en premier. */
  exercices() {
    const m = new Map<number, { id: number; nom: string; n: number }>();
    for (const r of this.lignes || []) { const e = m.get(r.exercice_id) || { id: r.exercice_id, nom: r.exercice, n: 0 }; e.n++; m.set(r.exercice_id, e); }
    return [...m.values()].sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
  }
  private lignesExo() { return (this.lignes || []).filter((r) => r.exercice_id === this.exo); }
  mesuresDispo() { const l = this.lignesExo(); return MESURES.filter((m) => l.some((r) => m.val(r) !== null && m.val(r) !== undefined)); }

  choisirExo(id: number | null) {
    this.exo = id;
    // Par défaut : charge et niveau (musculation), sinon vitesse et temps (cardio), sinon répétitions
    const dispo = this.mesuresDispo().map((m) => m.cle);
    const prefs = [['kg', 'lvl'], ['vitesse', 'temps'], ['temps'], ['reps']].map((p) => p.filter((k) => dispo.includes(k))).find((p) => p.length) || [];
    this.affichees = new Set(prefs);
    this.construire();
  }
  basculer(cle: string) { this.affichees.has(cle) ? this.affichees.delete(cle) : this.affichees.add(cle); this.construire(); }

  /** Une valeur par date et par mesure : le maximum de la journée. */
  private construire() {
    const l = this.lignesExo();
    const dates = [...new Set(l.map((r) => r.date))].sort();
    const series = MESURES.filter((m) => this.affichees.has(m.cle)).map((m) => ({
      nom: `${m.nom} (${m.unite})`, couleur: m.couleur,
      valeurs: dates.map((d) => {
        const v = l.filter((r) => r.date === d).map(m.val).filter((x): x is number => x !== null && x !== undefined);
        return v.length ? Math.max(...v) : null;
      }),
    })).filter((s) => s.valeurs.some((v) => v !== null));
    this.graphe = { dates, series };
  }
  resume() {
    return this.graphe.series.map((s) => {
      const v = s.valeurs.filter((x): x is number => x !== null), d = v[v.length - 1], p = v[0];
      const f = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
      const ecart = d - p;
      return { nom: s.nom.replace(/ \(.*\)$/, ''), unite: s.nom.match(/\((.*)\)$/)?.[1] || '', dernier: f(d), record: f(Math.max(...v)),
        evol: v.length < 2 ? '1 mesure' : `${ecart > 0 ? '+' : ''}${f(ecart)} depuis le début` };
    });
  }
}
