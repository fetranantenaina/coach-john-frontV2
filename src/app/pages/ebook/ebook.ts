import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../api';
import { DocumentsPdf, LecteurPdf, chargerPdfjs } from '../../lecteur-pdf';

/**
 * E-book : sommaire, lecture et progression.
 * Les chapitres viennent d'un PDF importé (design d'origine affiché tel quel, une plage de pages par chapitre)
 * ou, pour les anciens chapitres, d'un texte.
 */
@Component({ selector: 'app-ebook', standalone: true, imports: [FormsModule, LecteurPdf], templateUrl: './ebook.html' })
export class Ebook {
  list: any[] = []; pr: any; c: any = null; docs: any[] = [];
  constructor(public api: Api, private pdf: DocumentsPdf) { this.load(); }
  async load() {
    try {
      [this.list, this.pr, this.docs] = await Promise.all([this.api.get('/ebook/chapitres'), this.api.get('/ebook/progression'),
        this.api.get('/ebook/documents').catch(() => [])]);
    } catch (e: any) { this.api.toast(e.message); }
  }
  titreDoc(id: number) { return this.docs.find((d) => d.id === id)?.titre || ''; }
  /** Sommaire groupé par PDF (module), les chapitres texte d'abord. */
  groupes() {
    const g: { doc: any; chapitres: any[] }[] = [];
    for (const x of this.list) {
      let grp = g.find((y) => (y.doc?.id ?? null) === (x.document_id ?? null));
      if (!grp) g.push((grp = { doc: this.docs.find((d) => d.id === x.document_id) || null, chapitres: [] }));
      grp.chapitres.push(x);
    }
    return g;
  }
  async lire(id: number) {
    try { this.c = await this.api.get('/ebook/chapitres/' + id); window.scrollTo({ top: 0 }); } catch (e: any) { this.api.toast(e.message); }
  }
  suivant() { const i = this.list.findIndex((x) => x.id === this.c?.id); return i >= 0 ? this.list[i + 1] || null : null; }
  async lu() {
    try { await this.api.put(`/ebook/chapitres/${this.c.id}/lu`, { lu: !this.c.lu }); this.c.lu = !this.c.lu; this.load(); }
    catch (e: any) { this.api.toast(e.message); }
  }
  /** Fin du chapitre : le marquer lu et passer au suivant. */
  async terminer() {
    const s = this.suivant();
    try { if (!this.c.lu) await this.api.put(`/ebook/chapitres/${this.c.id}/lu`, { lu: true }); } catch (e: any) { this.api.toast(e.message); return; }
    if (s) this.lire(s.id); else { this.c = null; this.api.toast('E-book terminé, bravo !'); }
    this.load();
  }

  // ---------- Admin : import d'un PDF ----------
  fichier: File | null = null; titrePdf = ''; envoi = false;
  choisirFichier(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] || null;
    this.fichier = f;
    if (f && !this.titrePdf) this.titrePdf = f.name.replace(/\.pdf$/i, '').replace(/_/g, ' ');
  }
  async importer() {
    const f = this.fichier;
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { this.api.toast('PDF trop lourd (15 Mo maximum)'); return; }
    this.envoi = true;
    try {
      const octets = new Uint8Array(await f.arrayBuffer());
      // Nombre de pages et signets (sommaire intégré) lus dans le navigateur
      const lib = await chargerPdfjs();
      const doc = await lib.getDocument({ data: octets.slice() }).promise;
      const signets = await this.lireSignets(doc);
      const q = new URLSearchParams({ titre: this.titrePdf || f.name, nb_pages: String(doc.numPages), nom_fichier: f.name });
      const r = await fetch(`${((window as any).__API_URL__ || '').replace(/\/+$/, '')}/api/ebook/documents?${q}`, {
        method: 'POST', body: octets, headers: { 'Content-Type': 'application/pdf', Authorization: 'Bearer ' + this.api.token },
      });
      if (!r.ok) throw new Error((await r.text()) || 'Import impossible');
      const d = await r.json();
      // Signets présents : un chapitre par signet de premier niveau
      for (let i = 0; i < signets.length; i++) {
        const fin = i + 1 < signets.length ? Math.max(signets[i].page, signets[i + 1].page - 1) : doc.numPages;
        await this.api.post('/ebook/chapitres', { titre: signets[i].titre, ordre: i + 1, document_id: d.id, page_debut: signets[i].page, page_fin: fin });
      }
      this.api.toast(signets.length ? `PDF importé : ${signets.length} chapitres créés d'après ses signets` : 'PDF importé : découpe-le maintenant en chapitres');
      this.fichier = null; this.titrePdf = ''; this.docOuvert = d.id; this.nouveau = { titre: '', debut: 1, fin: doc.numPages };
      await this.load();
    } catch (e: any) { this.api.toast(e.message); }
    finally { this.envoi = false; }
  }
  private async lireSignets(doc: any): Promise<{ titre: string; page: number }[]> {
    try {
      const o = (await doc.getOutline()) || [];
      const r: { titre: string; page: number }[] = [];
      for (const s of o) {
        const dest = typeof s.dest === 'string' ? await doc.getDestination(s.dest) : s.dest;
        if (!dest) continue;
        r.push({ titre: s.title.trim().slice(0, 150), page: (await doc.getPageIndex(dest[0])) + 1 });
      }
      return r.sort((a, b) => a.page - b.page);
    } catch { return []; }
  }

  // ---------- Admin : découpage en chapitres ----------
  docOuvert: number | null = null;
  apercu = false;
  nouveau: { titre: string; debut: number; fin: number } = { titre: '', debut: 1, fin: 1 };
  chapitresDe(id: number) { return this.list.filter((x) => x.document_id === id); }
  ouvrirDoc(d: any) {
    this.docOuvert = this.docOuvert === d.id ? null : d.id; this.apercu = false;
    const ch = this.chapitresDe(d.id), dernier = ch[ch.length - 1];
    const debut = dernier ? Math.min((dernier.page_fin || 0) + 1, d.nb_pages || 1) : 1;
    this.nouveau = { titre: '', debut, fin: d.nb_pages || debut };
  }
  async ajouterChapitrePdf(d: any) {
    const n = this.nouveau;
    if (!n.titre.trim()) { this.api.toast('Donne un titre au chapitre'); return; }
    try {
      await this.api.post('/ebook/chapitres', { titre: n.titre.trim(), ordre: this.chapitresDe(d.id).length + 1, document_id: d.id, page_debut: n.debut, page_fin: n.fin });
      await this.load();
      const fin = Number(n.fin);
      this.nouveau = { titre: '', debut: Math.min(fin + 1, d.nb_pages || fin + 1), fin: d.nb_pages || fin + 1 };
      this.api.toast('Chapitre ajouté');
    } catch (e: any) { this.api.toast(e.message); }
  }
  edChap: any = null;
  editerChap(x: any) { this.edChap = this.edChap?.id === x.id ? null : { id: x.id, titre: x.titre, ordre: x.ordre, page_debut: x.page_debut, page_fin: x.page_fin }; }
  async enregistrerChap() {
    const e = this.edChap;
    try { await this.api.put('/ebook/chapitres/' + e.id, { titre: e.titre, ordre: e.ordre, page_debut: e.page_debut, page_fin: e.page_fin }); this.edChap = null; this.load(); }
    catch (x: any) { this.api.toast(x.message); }
  }
  async supprimerChap(x: any) {
    if (!confirm(`Supprimer le chapitre « ${x.titre} » ?`)) return;
    try { await this.api.del('/ebook/chapitres/' + x.id); this.load(); } catch (e: any) { this.api.toast(e.message); }
  }
  async supprimerDoc(d: any) {
    if (!confirm(`Supprimer le PDF « ${d.titre} » et ses ${d.nb_chapitres} chapitre(s) ?`)) return;
    try { await this.api.del('/ebook/documents/' + d.id); this.pdf.oublier(d.id); this.docOuvert = null; this.load(); } catch (e: any) { this.api.toast(e.message); }
  }
  /** Anciens chapitres en texte (avant l'import du PDF). */
  chapitresTexte() { return this.list.filter((x) => !x.document_id); }
  taille(o: number) { return o > 1048576 ? (o / 1048576).toFixed(1) + ' Mo' : Math.round(o / 1024) + ' Ko'; }
}
