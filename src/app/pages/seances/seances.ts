import { Component, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { Api } from '../../api';
import { Router, RouterLink } from '@angular/router';
import { HBars, d10 } from '../../shared';
import { Corps3d, webglDisponible } from '../../anatomie/corps3d';
import { NEUTRE, NOMS_ACTIVITES, RAMPES, themeSombre } from '../../anatomie/echelle';
import { CibleConnue, ExoCatalogue, LigneForm, construireCibles, norm } from './ligne-form';
import { Chronos } from '../../chronos';
import { Podometre } from '../../podometre';

@Component({ selector: 'app-seances', standalone: true, imports: [FormsModule, NgTemplateOutlet, HBars, RouterLink, Corps3d, LigneForm, Chronos, Podometre], templateUrl: './seances.html' })
export class Seances {
  // --- Fiche d'exercice : muscles travaillés en couleur (une seule visionneuse 3D ouverte à la fois) ---
  router = inject(Router);
  webgl = webglDisponible(); nomsActivites = NOMS_ACTIVITES; Math = Math;
  exoOuvert: number | null = null; exoMuscles: any = null; refMuscles: any[] = [];
  async voirMuscles(e: any) {
    if (this.exoOuvert === e.id) { this.exoOuvert = null; return; }
    this.exoOuvert = e.id; this.exoMuscles = null;
    try {
      const texte = e.cibles || e.groupe_musculaire || '';
      const [r, ref] = await Promise.all([this.api.get('/anatomie/cibles?texte=' + encodeURIComponent(texte)),
        this.refMuscles.length ? Promise.resolve(this.refMuscles) : this.api.get('/anatomie/muscles')]);
      this.refMuscles = ref;
      if (this.exoOuvert === e.id) this.exoMuscles = r;
    } catch (x: any) { this.api.toast(x.message); this.exoOuvert = null; }
  }
  /** Muscle principal (100 %) foncé, secondaire (50 %) moyen, part d'un groupe (33 %) clair. */
  couleursExo() {
    const rampe = themeSombre() ? RAMPES.sombre : RAMPES.clair;
    return Object.fromEntries((this.exoMuscles?.muscles || []).map((m: any) => [m.code, rampe[m.part >= 1 ? 4 : m.part >= 0.5 ? 2 : 0]]));
  }
  neutreExo() { return themeSombre() ? NEUTRE.sombre : NEUTRE.clair; }
  ouvrirMuscle(code: string | null) { if (code) this.router.navigate(['/anatomie'], { queryParams: { muscle: code, periode: 'tout' } }); }
  list: any[] = []; ind: any = {}; s: any = null;
  ns: any = {}; ni: any = {}; ne: any = {}; d10 = d10;
  constructor(public api: Api) { this.load(); this.chargerCatalogue(); this.chargerCibles(); }
  // --- Calendrier : séances chargées mois par mois ---
  mois = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  jourSel: string | null = null;
  semaine = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  private initialise = false;

  async load() {
    try {
      // Au premier affichage, on ouvre le mois de la dernière séance (plutôt qu'un mois vide)
      if (!this.initialise) {
        const derniere = await this.api.get('/seances?limit=1');
        if (derniere.length) this.mois = this.debutMois(d10(derniere[0].date_seance));
        this.initialise = true;
      }
      const [list, ind] = await Promise.all([this.api.get(this.urlMois()), this.api.get('/indicateurs-athletiques/histogramme')]);
      this.list = list; this.ind = ind;
    } catch (e: any) { this.api.toast(e.message); }
  }
  private pad = (n: number) => String(n).padStart(2, '0');
  private cle(a: number, m: number, j: number) { return `${a}-${this.pad(m + 1)}-${this.pad(j)}`; }
  private debutMois(date: string) { return new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, 1); }
  urlMois() {
    const a = this.mois.getFullYear(), m = this.mois.getMonth(), fin = new Date(a, m + 1, 0).getDate();
    return `/seances?from=${this.cle(a, m, 1)}&to=${this.cle(a, m, fin)}`;
  }
  titreMois() { return this.mois.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); }
  async changerMois(delta: number) {
    this.mois = new Date(this.mois.getFullYear(), this.mois.getMonth() + delta, 1);
    this.jourSel = null; await this.chargerMois();
  }
  async chargerMois() { try { this.list = await this.api.get(this.urlMois()); } catch (e: any) { this.api.toast(e.message); } }
  aujourdhui() {
    const n = new Date(); this.mois = new Date(n.getFullYear(), n.getMonth(), 1);
    this.jourSel = this.cle(n.getFullYear(), n.getMonth(), n.getDate()); this.chargerMois();
  }
  /** Va au mois d'une date et sélectionne ce jour (après la création d'une séance). */
  allerA(date: any) { const d = d10(date); if (d) { this.mois = this.debutMois(d); this.jourSel = d; } }
  choisir(date: string) { this.jourSel = this.jourSel === date ? null : date; }
  /** Cases du mois, du lundi au dimanche : cases vides avant le 1er, puis un objet par jour. */
  cases() {
    const a = this.mois.getFullYear(), m = this.mois.getMonth();
    const decalage = (new Date(a, m, 1).getDay() + 6) % 7, nbJours = new Date(a, m + 1, 0).getDate();
    const nb: Record<string, number> = {};
    for (const x of this.list) { const k = d10(x.date_seance); nb[k] = (nb[k] || 0) + 1; }
    const auj = new Date(), cleAuj = this.cle(auj.getFullYear(), auj.getMonth(), auj.getDate());
    const cases: any[] = Array.from({ length: decalage }, () => ({}));
    for (let j = 1; j <= nbJours; j++) { const date = this.cle(a, m, j); cases.push({ date, jour: j, nb: nb[date] || 0, auj: date === cleAuj }); }
    return cases;
  }
  points(n: number) { return Array(Math.min(n, 3)); }
  /** Séances affichées en cards : le jour choisi, sinon tout le mois (ordre chronologique). */
  listeAffichee() {
    const l = this.jourSel ? this.list.filter(x => d10(x.date_seance) === this.jourSel) : [...this.list];
    return l.sort((x, y) => d10(x.date_seance).localeCompare(d10(y.date_seance)) || x.id - y.id);
  }
  jour(date: any) { return d10(date).slice(8, 10); }
  moisCourt(date: any) { const d = d10(date); return new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, 1).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''); }
  libelleJour(date: string) { return new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); }

  // --- Référentiel : recherche croisée (nom, cibles, méthode), ajout, modification, suppression ---
  catalogue: ExoCatalogue[] = [];
  ciblesConnues: CibleConnue[] = [];
  private cache: any = null;
  private cleCache = '';
  norm = norm;
  private uniques(a: string[]) { const vu = new Set<string>(), r: string[] = []; for (const x of a) { const v = String(x || '').trim().toUpperCase(); if (v && !vu.has(v)) { vu.add(v); r.push(v); } } return r; }
  async chargerCatalogue() {
    let lignes: any[] = [];
    try { lignes = await this.api.get('/exercices/catalogue'); }
    catch { try { lignes = await this.api.get('/exercices'); } catch (e: any) { this.api.toast(e.message); } } // ancien backend : groupes et méthodes du référentiel seulement
    this.catalogue = lignes.map((e) => ({
      id: e.id, nom: e.nom, nomN: norm(e.nom), groupe_musculaire: e.groupe_musculaire || '', methode: e.methode || '', description: e.description || '',
      nb: e.nb_utilisations ?? null,
      groupes: this.uniques([...String(e.groupe_musculaire || '').split(','), ...(e.groupes_utilises || [])]),
      methodes: this.uniques([e.methode || '', ...(e.methodes_utilisees || [])]),
    }));
    this.cache = null;
  }
  async chargerCibles() { try { this.ciblesConnues = construireCibles(await this.api.get('/anatomie/libelles')); } catch { /* suggestions sans traduction */ } }
  /** Exercices correspondant aux trois champs, et cibles / méthodes / noms « possibles » déduits de ces résultats. */
  vue() {
    const nom = norm(this.nx.nom), grp = norm(this.nx.groupe_musculaire), met = norm(this.nx.methode);
    const cle = `${nom}|${grp}|${met}|${this.catalogue.length}`;
    if (this.cache && this.cleCache === cle) return this.cache;
    const res = this.catalogue.filter((e) => (!nom || e.nomN.includes(nom)) && (!grp || e.groupes.some((g: string) => norm(g).includes(grp))) && (!met || e.methodes.some((m: string) => norm(m).includes(met))));
    const compte = (k: 'groupes' | 'methodes') => { const c = new Map<string, number>(); for (const e of res) for (const v of e[k]) c.set(v, (c.get(v) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
    this.cleCache = cle;
    return (this.cache = { n: res.length, exercices: res.slice(0, 20), groupes: compte('groupes'), methodes: compte('methodes'), existant: nom ? this.catalogue.find((e) => e.nomN === nom) || null : null });
  }
  choisirNom(n: string) { this.nx.nom = n; }
  choisirGroupe(g: string) { this.nx.groupe_musculaire = norm(this.nx.groupe_musculaire) === norm(g) ? '' : g; }
  choisirMethode(m: string) { this.nx.methode = norm(this.nx.methode) === norm(m) ? '' : m; }
  indRows(): [string, number][] { const l = (a: any[]) => Number(a[a.length - 1]) || 0; return [['Force', l(this.ind.force)], ['Endurance', l(this.ind.endurance)], ['Résistance', l(this.ind.resistance)], ['Puissance', l(this.ind.puissance)]]; }
  nx: any = {};
  async creerExo() { try { await this.api.post('/exercices', this.api.clean(this.nx)); this.nx = {}; this.api.toast('Exercice ajouté'); this.chargerCatalogue(); } catch (e: any) { this.api.toast(e.message); } }
  /** Exercice du référentiel en cours de modification. */
  edRef: any = null;
  editerRef(e: any) { this.edRef = this.edRef?.id === e.id ? null : { id: e.id, nom: e.nom, groupe_musculaire: e.groupe_musculaire, methode: e.methode, description: e.description }; }
  async enregistrerRef() {
    const e = this.edRef;
    if (!e.nom?.trim()) { this.api.toast("Le nom de l'exercice est requis"); return; }
    try {
      await this.api.put('/exercices/' + e.id, { nom: e.nom.trim(), groupe_musculaire: e.groupe_musculaire ?? '', methode: e.methode ?? '', description: e.description ?? '' });
      this.edRef = null; this.api.toast('Exercice modifié'); await this.chargerCatalogue();
      if (this.s) this.ouvrir(this.s.id);
    } catch (x: any) { this.api.toast(x.message); }
  }
  async supprimerRef(e: any) {
    if (!confirm(`Supprimer « ${e.nom} » du référentiel ?`)) return;
    try { await this.api.del('/exercices/' + e.id); this.edRef = null; this.api.toast('Exercice supprimé'); this.chargerCatalogue(); }
    catch (x: any) { this.api.toast(x.message); }
  }

  // --- Séances : création, modification, suppression ---
  async creer() { try { const r = await this.api.post('/seances', this.api.clean(this.ns)); this.ns = {}; this.allerA(r.date_seance); this.ouvrir(r.id); } catch (e: any) { this.api.toast(e.message); } }
  /** Séance en cours de modification (depuis la liste du mois ou depuis le détail). */
  edSeance: any = null;
  editerSeance(x: any, ev?: Event) {
    ev?.stopPropagation();
    this.edSeance = this.edSeance?.id === x.id ? null : { id: x.id, nom_session: x.nom_session || '', cible: x.cible || '', date_seance: d10(x.date_seance), notes: x.notes || '' };
  }
  async enregistrerSeance() {
    const e = this.edSeance;
    if (!e.date_seance) { this.api.toast('La date est requise'); return; }
    try {
      const r = await this.api.put('/seances/' + e.id, { nom_session: e.nom_session, cible: e.cible, date_seance: e.date_seance, notes: e.notes });
      this.edSeance = null; this.api.toast('Séance modifiée');
      if (this.s?.id === r.id) Object.assign(this.s, r);
      if (!this.s) this.allerA(r.date_seance);
      await this.chargerMois();
    } catch (x: any) { this.api.toast(x.message); }
  }
  async supprimerSeance(x: any, ev?: Event) {
    ev?.stopPropagation();
    if (!confirm(`Supprimer la séance « ${x.nom_session || 'Séance'} » du ${d10(x.date_seance).split('-').reverse().join('/')} et tous ses exercices ?`)) return;
    try {
      await this.api.del('/seances/' + x.id); this.api.toast('Séance supprimée');
      if (this.s?.id === x.id) this.s = null;
      this.edSeance = null; await this.load();
    } catch (e: any) { this.api.toast(e.message); }
  }

  // --- Détail d'une séance : exercices (ajout, modification, ordre, fait, retrait) ---
  async ouvrir(id: number) {
    try {
      this.s = await this.api.get('/seances/' + id);
      this.ne = {}; this.edLigne = null; this.commentaire = null; this.edSeance = null;
      if (!this.catalogue.length) this.chargerCatalogue();
    } catch (e: any) { this.api.toast(e.message); }
  }
  async ajouter() { try { await this.api.post(`/seances/${this.s.id}/exercices`, this.api.clean(this.ne)); this.api.toast('Exercice ajouté'); this.ouvrir(this.s.id); } catch (e: any) { this.api.toast(e.message); } }
  /** Création d'un exercice absent du référentiel depuis le formulaire (nom tapé + cibles et méthode saisies). */
  @ViewChild('formAjout') formAjout?: LigneForm;
  @ViewChild('formEdition') formEdition?: LigneForm;
  async creerDepuisForm(nom: string, m: any, form?: LigneForm) {
    try {
      const e = await this.api.post('/exercices', this.api.clean({ nom, groupe_musculaire: m.cibles, methode: m.methode }));
      await this.chargerCatalogue();
      const c = this.catalogue.find((x) => x.id === e.id);
      if (c) form?.selectionner(c);
      this.api.toast('Exercice ajouté au référentiel');
    } catch (x: any) { this.api.toast(x.message); }
  }
  async fait(e: any, v: boolean) { try { await this.api.patch(`/seance-exercices/${e.id}/fait`, { fait: v }); e.fait = v; } catch (x: any) { this.api.toast(x.message); } }
  async retirer(e: any) {
    if (!confirm(`Retirer « ${e.exercice_nom} » de la séance ?`)) return;
    try { await this.api.del('/seance-exercices/' + e.id); this.ouvrir(this.s.id); } catch (x: any) { this.api.toast(x.message); }
  }
  edLigne: any = null;
  editerLigne(e: any) {
    this.edLigne = this.edLigne?.id === e.id ? null : {
      id: e.id, exercice_id: e.exercice_id, cibles: e.cibles || '', series: e.series ?? '', rep_temps: e.rep_temps || '',
      charge: e.charge || '', repos_secondes: e.repos_secondes ?? '', methode: e.methode || '', infos: e.infos || '',
    };
  }
  async enregistrerLigne(m: any) {
    const { id, ...champs } = m;
    try { await this.api.put('/seance-exercices/' + id, champs); this.api.toast('Exercice modifié'); this.ouvrir(this.s.id); }
    catch (x: any) { this.api.toast(x.message); }
  }
  /** Monte ou descend un exercice dans la séance (enregistré aussitôt). */
  async deplacer(i: number, sens: -1 | 1) {
    const l = this.s.exercices, j = i + sens;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    try { await this.api.put(`/seances/${this.s.id}/ordre`, { ids: l.map((e: any) => e.id) }); }
    catch (x: any) { this.api.toast(x.message); this.ouvrir(this.s.id); }
  }
  // Glisser-déposer (souris) en plus des flèches
  glisse: number | null = null;
  deposer(cible: number) {
    const de = this.glisse; this.glisse = null;
    if (de === null || de === cible) return;
    const l = this.s.exercices, [x] = l.splice(de, 1);
    l.splice(cible, 0, x);
    this.api.put(`/seances/${this.s.id}/ordre`, { ids: l.map((e: any) => e.id) }).catch((err: any) => { this.api.toast(err.message); this.ouvrir(this.s.id); });
  }

  // --- Commentaires (séance ou exercice) : envoyés dans la messagerie avec notification ---
  commentaire: { ligne: number | null; texte: string } | null = null;
  commenter(ligne: number | null) { this.commentaire = this.commentaire && this.commentaire.ligne === ligne ? null : { ligne, texte: '' }; }
  async envoyerCommentaire() {
    const c = this.commentaire;
    if (!c?.texte.trim()) return;
    try {
      await this.api.post('/conversations/commentaire', this.api.clean({
        seance_id: this.s.id, seance_exercice_id: c.ligne, contenu: c.texte.trim(),
        utilisateur_id: this.api.isAdmin ? this.api.cible?.id : null,
      }));
      this.commentaire = null;
      this.api.toast(this.api.isAdmin ? 'Commentaire envoyé au client' : 'Commentaire envoyé au coach');
    } catch (x: any) { this.api.toast(x.message); }
  }

  async saveInd() { try { await this.api.post('/indicateurs-athletiques', this.api.clean(this.ni)); this.ni = {}; this.api.toast('Enregistré'); this.load(); } catch (e: any) { this.api.toast(e.message); } }
}
