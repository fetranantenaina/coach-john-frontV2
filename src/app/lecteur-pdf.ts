import { Component, ElementRef, Injectable, Input, OnChanges, OnDestroy, ViewChild, inject } from '@angular/core';

/** Adresse du backend (même règle que api.ts). */
const BASE: string = ((window as any).__API_URL__ || '').replace(/\/+$/, '');

let pdfjs: Promise<any> | null = null;
/** PDF.js n'est chargé qu'à l'ouverture de l'e-book (bibliothèque lourde). Version « legacy » : compatible avec les anciens iPhone. */
export function chargerPdfjs(): Promise<any> {
  if (!pdfjs) pdfjs = import('pdfjs-dist/legacy/build/pdf.mjs').then((m: any) => {
    m.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    return m;
  });
  return pdfjs;
}

/** Documents PDF de l'e-book, téléchargés une seule fois par session (connexion requise). */
@Injectable({ providedIn: 'root' })
export class DocumentsPdf {
  private cache = new Map<number, Promise<any>>();
  ouvrir(id: number): Promise<any> {
    let p = this.cache.get(id);
    if (!p) {
      p = (async () => {
        const r = await fetch(`${BASE}/api/ebook/documents/${id}/fichier`, { headers: { Authorization: 'Bearer ' + sessionStorage.getItem('t') } });
        if (!r.ok) throw new Error(r.status === 404 ? 'Document introuvable' : 'Impossible de charger le PDF');
        const data = new Uint8Array(await r.arrayBuffer());
        return (await chargerPdfjs()).getDocument({ data }).promise;
      })();
      p.catch(() => this.cache.delete(id));
      this.cache.set(id, p);
    }
    return p;
  }
  oublier(id: number) { this.cache.delete(id); }
}

/**
 * Affiche des pages d'un PDF telles qu'elles ont été dessinées (polices, couleurs, images) :
 * lecture d'un chapitre (une page sous l'autre, pleine largeur) ou miniatures numérotées (admin).
 * Les pages sont dessinées quand elles approchent de l'écran.
 */
@Component({ selector: 'app-lecteur-pdf', standalone: true, template: `
  @if (erreur) { <p class="err">{{ erreur }}</p> }
  @else if (!pages.length) { <div class="spin-ligne"><i class="spinner"></i>Chargement du PDF…</div> }
  <div #zone class="pdf-pages" [class.miniatures]="colonnes > 1" [style.grid-template-columns]="'repeat(' + colonnes + ', minmax(0, 1fr))'">
    @for (n of pages; track n) {
      <figure class="pdf-page" [attr.data-page]="n" [style.aspect-ratio]="ratio">
        <canvas [attr.aria-label]="'Page ' + n"></canvas>
        @if (colonnes > 1) { <figcaption>{{ n }}</figcaption> }
      </figure>
    }
  </div>` })
export class LecteurPdf implements OnChanges, OnDestroy {
  @Input() documentId!: number;
  @Input() debut = 1;
  @Input() fin: number | null = null;
  @Input() colonnes = 1;
  @ViewChild('zone', { static: true }) zone!: ElementRef<HTMLElement>;
  private docs = inject(DocumentsPdf);
  pages: number[] = [];
  ratio = '9 / 16';
  erreur = '';
  private doc: any = null;
  private obs?: IntersectionObserver;
  private dessinees = new Set<number>();
  private jeton = 0;

  async ngOnChanges() {
    const j = ++this.jeton;
    this.obs?.disconnect(); this.dessinees.clear(); this.pages = []; this.erreur = '';
    try {
      const doc = await this.docs.ouvrir(this.documentId);
      if (j !== this.jeton) return;
      this.doc = doc;
      const premiere = await doc.getPage(Math.min(Math.max(1, this.debut), doc.numPages));
      const v = premiere.getViewport({ scale: 1 });
      this.ratio = `${v.width} / ${v.height}`;
      const fin = Math.min(this.fin || doc.numPages, doc.numPages);
      this.pages = Array.from({ length: Math.max(0, fin - this.debut + 1) }, (_, i) => this.debut + i);
      setTimeout(() => this.observer(j));
    } catch (e: any) { if (j === this.jeton) this.erreur = e.message || 'PDF illisible'; }
  }
  ngOnDestroy() { this.jeton++; this.obs?.disconnect(); }

  private observer(j: number) {
    if (j !== this.jeton) return;
    this.obs = new IntersectionObserver((entrees) => {
      for (const e of entrees) if (e.isIntersecting) this.dessiner(Number((e.target as HTMLElement).dataset['page']), e.target as HTMLElement, j);
    }, { rootMargin: '600px 0px' });
    this.zone.nativeElement.querySelectorAll('.pdf-page').forEach((el) => this.obs!.observe(el));
  }

  private async dessiner(n: number, fig: HTMLElement, j: number) {
    if (this.dessinees.has(n) || !this.doc) return;
    this.dessinees.add(n);
    try {
      const page = await this.doc.getPage(n);
      const canvas = fig.querySelector('canvas') as HTMLCanvasElement;
      const largeur = fig.clientWidth || 360;
      const dpr = Math.min(window.devicePixelRatio || 1, this.colonnes > 1 ? 1.5 : 2.5);
      const v = page.getViewport({ scale: (largeur * dpr) / page.getViewport({ scale: 1 }).width });
      canvas.width = Math.floor(v.width); canvas.height = Math.floor(v.height);
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport: v }).promise;
      if (j !== this.jeton) return;
      this.obs?.unobserve(fig);
    } catch { this.dessinees.delete(n); }
  }
}
