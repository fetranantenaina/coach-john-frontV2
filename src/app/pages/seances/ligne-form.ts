import { Component, EventEmitter, Input, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';

/** Entrée du référentiel préparée pour la recherche (voir Seances.chargerCatalogue). */
export interface ExoCatalogue { id: number; nom: string; nomN: string; groupe_musculaire?: string; methode?: string; groupes: string[]; methodes: string[]; [k: string]: any; }
/** Intitulé de cible (CHEST, CARDIO...) avec sa traduction et les muscles associés, pour chercher en français. */
export interface CibleConnue { libelle: string; texte: string; nom_fr?: string; }

export const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Mots de recherche ajoutés aux activités hors du corps (on peut taper « souplesse », « endurance »…). */
const MOTS_ACTIVITES: Record<string, string> = {
  cardio: 'cardio endurance stamina course velo rameur',
  echauffement: 'echauffement mobilite souplesse',
  recuperation: 'recuperation souplesse etirements stretching relaxation',
  qualite: 'qualites athletiques equilibre explosivite',
};
/** Texte de recherche d'un intitulé : intitulé + traduction + muscles + mots de l'activité. */
export function texteCible(c: { libelle?: string; cible?: string; nom_fr?: string; activite?: string; muscles?: any[] }) {
  const muscles = (c.muscles || []).map((m: any) => (typeof m === 'string' ? m : m.nom_fr)).join(' ');
  return norm([c.libelle ?? c.cible, c.nom_fr, muscles, c.activite ? MOTS_ACTIVITES[c.activite] || c.activite : 'musculation muscle'].join(' '));
}
/** Intitulés de /anatomie/libelles prêts pour les suggestions. */
export const construireCibles = (libelles: any[]): CibleConnue[] =>
  libelles.map((l) => ({ libelle: l.libelle, nom_fr: l.nom_fr, texte: texteCible(l) }));

/**
 * Formulaire d'une ligne d'exercice (ajout ou modification) :
 *  - « Cibles » en premier : taper un muscle, du cardio, de la souplesse… propose des intitulés et filtre les exercices ;
 *  - « Exercice » : recherche dans le référentiel avec suggestions dès la première lettre (ou dès qu'une cible est choisie) ;
 *  - les autres champs sont facultatifs.
 */
@Component({ selector: 'app-ligne-form', standalone: true, imports: [FormsModule], template: `
  <div class="champs-recherche">
    <div class="auto"><label>Cibles <small class="muted">(muscle, cardio, souplesse…)</small></label>
      <input [(ngModel)]="m.cibles" (focus)="focus = 'cible'" (blur)="quitter()" autocomplete="off" placeholder="ex. CHEST, pectoraux, cardio">
      @if (focus === 'cible' && ciblesProposees().length) {
        <div class="suggestions">@for (c of ciblesProposees(); track c.libelle) {
          <button type="button" class="lien" (mousedown)="$event.preventDefault()" (click)="choisirCible(c.libelle)">{{ c.libelle }}@if (c.nom_fr) { <small>{{ c.nom_fr }}</small> }</button> }</div>
      }</div>
    <div class="auto"><label>Exercice</label>
      <input [(ngModel)]="texte" (ngModelChange)="m.exercice_id = null" (focus)="focus = 'exo'" (blur)="quitter()" autocomplete="off" placeholder="Tape pour chercher dans le référentiel">
      @if (focus === 'exo') {
        <div class="suggestions">
          @for (e of exosProposes(); track e.id) {
            <button type="button" class="lien" (mousedown)="$event.preventDefault()" (click)="choisirExo(e)">{{ e.nom }}@if (e.groupes.length) { <small>{{ e.groupes.slice(0, 3).join(', ') }}</small> }</button>
          }
          @if (peutCreer && texte.trim() && !exact()) {
            <button type="button" class="lien creer" (mousedown)="$event.preventDefault()" (click)="creer.emit(texte.trim())">+ Créer « {{ texte.trim() }} » dans le référentiel</button>
          }
          @if (!exosProposes().length && !texte.trim()) { <span class="muted">Tape le nom d'un exercice ou choisis d'abord une cible.</span> }
        </div>
      }</div>
  </div>
  @if (m.exercice_id) { <p class="muted" style="margin:4px 0 0">✓ {{ nomChoisi() }}</p> }
  <div class="grid">
    <div><label>Séries</label><input type="number" min="0" [(ngModel)]="m.series"></div>
    <div><label>Répétitions / temps <small class="muted">(15, 20sec, 15mn)</small></label><input [(ngModel)]="m.rep_temps"></div>
    <div><label>Charge / niveau / vitesse <small class="muted">(4kg, Lvl 2, speed 8)</small></label><input [(ngModel)]="m.charge"></div>
    <div><label>Repos (s)</label><input type="number" min="0" [(ngModel)]="m.repos_secondes"></div>
    <div><label>Méthode</label><input [(ngModel)]="m.methode" placeholder="STRAIGHT SET, SUPERSET…"></div>
    <div><label>Notes</label><input [(ngModel)]="m.infos"></div>
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    <button type="button" (click)="valider.emit(m)" [disabled]="!m.exercice_id">{{ libelleBouton }}</button>
    @if (annulable) { <button type="button" class="sec" style="margin-top:10px" (click)="annuler.emit()">Annuler</button> }
  </div>` })
export class LigneForm {
  /** Modèle modifié en place : { exercice_id, cibles, series, rep_temps, charge, repos_secondes, methode, infos } */
  @Input() m: any = {};
  @Input() catalogue: ExoCatalogue[] = [];
  @Input() cibles: CibleConnue[] = [];
  @Input() libelleBouton = 'Ajouter';
  @Input() annulable = false;
  @Input() peutCreer = false;
  @Output() valider = new EventEmitter<any>();
  @Output() annuler = new EventEmitter<void>();
  /** Demande de création d'un exercice absent du référentiel (nom tapé). */
  @Output() creer = new EventEmitter<string>();
  focus: '' | 'cible' | 'exo' = '';
  texte = '';
  private initialise = false;

  ngOnChanges(ch: SimpleChanges) {
    if (ch['m']) { this.initialise = false; this.texte = ''; } // nouveau modèle (formulaire vidé après un ajout)
    // Modification : le champ Exercice affiche le nom de l'exercice déjà choisi
    if (!this.initialise && this.m?.exercice_id && this.catalogue.length) { this.texte = this.nomChoisi(); this.initialise = true; }
  }
  /** Après la création d'un exercice par le parent : on le sélectionne. */
  selectionner(e: ExoCatalogue) { this.choisirExo(e); }

  quitter() { setTimeout(() => (this.focus = ''), 150); }
  nomChoisi() { return this.catalogue.find((e) => e.id === this.m.exercice_id)?.nom || ''; }
  exact() { const t = norm(this.texte); return this.catalogue.some((e) => e.nomN === t); }

  /** Cibles saisies (séparées par des virgules) ; la dernière est celle en cours de frappe. */
  private jetons() { return String(this.m.cibles || '').split(',').map((x) => x.trim()).filter(Boolean); }
  private enCours() { const s = String(this.m.cibles || ''); return norm(s.slice(s.lastIndexOf(',') + 1)); }

  ciblesProposees() {
    const t = this.enCours(), deja = new Set(this.jetons().map((x) => x.toUpperCase()));
    const connus = new Map<string, CibleConnue>();
    for (const c of this.cibles) connus.set(c.libelle, c);
    for (const e of this.catalogue) for (const g of e.groupes) if (!connus.has(g)) connus.set(g, { libelle: g, texte: norm(g) });
    return [...connus.values()]
      .filter((c) => (!t || c.texte.includes(t)) && (!deja.has(c.libelle) || norm(c.libelle) === t))
      .sort((a, b) => Number(!norm(a.libelle).startsWith(t)) - Number(!norm(b.libelle).startsWith(t)) || a.libelle.localeCompare(b.libelle))
      .slice(0, 10);
  }
  choisirCible(libelle: string) {
    const j = this.jetons(), s = String(this.m.cibles || '');
    if (s.trim() && !/,\s*$/.test(s)) j.pop(); // remplace le mot en cours de frappe
    if (!j.map((x) => x.toUpperCase()).includes(libelle)) j.push(libelle);
    this.m.cibles = j.join(', ');
    this.focus = 'exo'; // l'étape suivante : choisir l'exercice parmi les suggestions
  }

  /** Exercices du référentiel qui correspondent au texte tapé et aux cibles choisies. */
  exosProposes() {
    const t = norm(this.texte);
    const cs = this.jetons().map(norm);
    // une cible tapée en français (ex. « pectoraux ») est traduite en intitulés (CHEST…)
    const libs = cs.flatMap((c) => {
      const l = this.cibles.filter((x) => x.texte.includes(c)).map((x) => norm(x.libelle));
      return l.length ? l : [c];
    });
    if (!t && !libs.length) return [];
    return this.catalogue
      .filter((e) => (!t || e.nomN.includes(t)) && (!libs.length || e.groupes.some((g) => libs.some((l) => norm(g).includes(l)))))
      .sort((a, b) => Number(!a.nomN.startsWith(t)) - Number(!b.nomN.startsWith(t)) || a.nom.localeCompare(b.nom))
      .slice(0, 12);
  }
  choisirExo(e: ExoCatalogue) {
    this.m.exercice_id = e.id; this.texte = e.nom; this.focus = '';
    if (!String(this.m.cibles || '').trim() && e.groupe_musculaire) this.m.cibles = e.groupe_musculaire;
    if (!this.m.methode && e.methode) this.m.methode = e.methode;
  }
}
