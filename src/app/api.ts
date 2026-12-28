import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { io, Socket } from 'socket.io-client';

/** Adresse du backend (public/config.js) : vide en développement (proxy), sinon l'adresse du backend déployé. */
const BASE: string = ((window as any).__API_URL__ || '').replace(/\/+$/, '');

/** Accès à l'API backend (via le proxy /api), session JWT, WebSocket et toasts. */
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private router = inject(Router);
  token = sessionStorage.getItem('t');
  sock?: Socket;
  nonLus = 0;
  /** Client actuellement géré par l'admin (les données affichées/modifiées sont les siennes). */
  cible: any = JSON.parse(sessionStorage.getItem('cible') || 'null');
  clients: any[] = [];
  get isAdmin() { return this.me()?.role === 'admin'; }
  setCible(u: any) { this.cible = u; u ? sessionStorage.setItem('cible', JSON.stringify(u)) : sessionStorage.removeItem('cible'); }
  async loadClients() { if (!this.isAdmin) return; try { this.clients = (await this.get('/utilisateurs')).filter((u: any) => u.role === 'user'); } catch {} }
  toastMsg = '';

  /** Sexe du corps 3D à afficher pour l'utilisateur (ou le client géré) : modèle féminin si le profil dit « femme ». */
  private sexes = new Map<string, Promise<'homme' | 'femme'>>();
  sexeCorps(): Promise<'homme' | 'femme'> {
    const cle = String(this.isAdmin ? this.cible?.id ?? 'admin' : this.me()?.id);
    let r = this.sexes.get(cle);
    if (!r) {
      r = this.get('/profil').then((p: any) => (p?.sexe === 'femme' ? 'femme' : 'homme') as 'homme' | 'femme', () => 'homme' as const);
      this.sexes.set(cle, r);
    }
    return r;
  }
  oublierSexe() { this.sexes.clear(); }

  me(): any { try { return JSON.parse(atob(this.token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; } }

  // --- Attente du serveur (l'hébergement gratuit s'endort : le réveil peut durer jusqu'à ~1 minute) ---
  pending = 0;          // requêtes en cours (barre de progression)
  lentes = 0;           // requêtes en cours depuis plus de 3,5 s (écran « connexion au serveur »)
  tentative = 0;        // numéro de la tentative affiché pendant les nouvelles tentatives
  reveilEnCours = false;
  reveilEchec = false;
  get serveurLent() { return this.lentes > 0 || this.reveilEnCours; }

  /** Appel à l'API. Les lectures (GET) et la connexion sont retentées si le serveur n'est pas prêt (réseau coupé, 502/503/504). */
  async call<T = any>(m: string, p: string, b?: any): Promise<T> {
    const reessayable = m === 'GET' || p === '/login';
    this.pending++;
    let lente = false;
    const minuteur = setTimeout(() => { lente = true; this.lentes++; }, 3500);
    try {
      for (let essai = 1; ; essai++) {
        try { return await firstValueFrom(this.http.request<T>(m, BASE + '/api' + p, { body: b })); }
        catch (e: any) {
          const indisponible = e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504;
          if (indisponible && reessayable && essai < 8) { this.tentative = essai + 1; await new Promise((r) => setTimeout(r, 4000)); continue; }
          if (this.token && (e.status === 401 || e.status === 403)) this.logout();
          throw new Error(this.messageErreur(e));
        }
      }
    } finally {
      clearTimeout(minuteur);
      this.pending--;
      if (lente) this.lentes--;
      if (this.pending === 0) this.tentative = 0;
    }
  }

  private messageErreur(e: any): string {
    if (e.status === 0) return 'Impossible de joindre le serveur. Vérifie ta connexion Internet, puis réessaie.';
    if (e.status === 502 || e.status === 503 || e.status === 504) return 'Le serveur est momentanément indisponible. Réessaie dans un instant.';
    return typeof e.error === 'string' && e.error ? e.error : e.error?.message || 'Erreur';
  }

  /** Réveille le serveur au lancement : interroge /api/sante jusqu'à la réponse (100 s max). */
  async reveil() {
    this.reveilEchec = false;
    const debut = Date.now();
    const alerte = setTimeout(() => (this.reveilEnCours = true), 1200); // le loader prend le relais de l'écran de lancement
    try {
      while (Date.now() - debut < 100000) {
        try {
          const r = await fetch(BASE + '/api/sante', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
          if (r.ok) return;
        } catch { /* serveur pas encore prêt */ }
        await new Promise((r) => setTimeout(r, 2500));
      }
      this.reveilEchec = true;
    } finally {
      clearTimeout(alerte);
      this.reveilEnCours = this.reveilEchec; // reste affiché seulement pour proposer « Réessayer »
    }
  }

  get = <T = any>(p: string) => this.call<T>('GET', p);
  post = <T = any>(p: string, b?: any) => this.call<T>('POST', p, b);
  put = <T = any>(p: string, b?: any) => this.call<T>('PUT', p, b);
  patch = <T = any>(p: string, b?: any) => this.call<T>('PATCH', p, b);
  del = <T = any>(p: string) => this.call<T>('DELETE', p);

  /** Retire les champs vides avant envoi. */
  clean(o: any) { const r: any = {}; for (const k in o) if (o[k] !== '' && o[k] != null) r[k] = o[k]; return r; }

  toast(m: string) { this.toastMsg = m; setTimeout(() => (this.toastMsg = ''), 2800); }

  async login(name: string, mdp: string) {
    const r = await this.post('/login', { name, mdp });
    this.token = r.token; sessionStorage.setItem('t', r.token);
    this.connect(); this.router.navigate([this.isAdmin ? '/clients' : '/profil']);
  }
  connect() {
    if (!this.token || this.sock) return;
    this.loadClients();
    this.sock = io(BASE || '/', { auth: { token: this.token } });
    this.sock.on('notification:new', (n: any) => {
      this.nonLus++; this.toast('💬 ' + n.contenu);
      // Application en arrière-plan (autre onglet, écran verrouillé) : notification du système
      if (document.hidden) this.notifierSysteme(n.contenu, n.conversation_id);
    });
    this.get('/notifications/non-lues/count').then(r => (this.nonLus = r.non_lues)).catch(() => {});
    this.reabonnerPush();
  }

  // --- Notifications système (Web Push) : alerte même quand l'application est fermée ---
  get pushPossible() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  get permissionNotif(): string { return 'Notification' in window ? Notification.permission : 'unsupported'; }
  pushActif = false;
  private async notifierSysteme(corps: string, conversationId?: number) {
    if (this.permissionNotif !== 'granted') return;
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('Coach John', { body: corps, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'conversation-' + (conversationId ?? ''), data: { url: conversationId ? `/chat?c=${conversationId}` : '/chat' } });
    } catch { /* pas de service worker : le toast suffit */ }
  }
  private cleApplication(b64: string) {
    const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  }
  /** Demande l'autorisation et abonne cet appareil (à lancer depuis un clic). */
  async activerPush() {
    if (!this.pushPossible) { this.toast("Notifications non disponibles ici (sur iPhone : installe d'abord l'app sur l'écran d'accueil)"); return; }
    if ((await Notification.requestPermission()) !== 'granted') { this.toast('Notifications refusées : autorise-les dans les réglages du navigateur'); return; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const { cle } = await this.get('/notifications/push/cle');
      let abo = await reg.pushManager.getSubscription();
      if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this.cleApplication(cle) });
      await this.post('/notifications/push/abonnement', abo.toJSON());
      this.pushActif = true; this.toast('Notifications activées sur cet appareil');
    } catch (e: any) { this.toast('Activation impossible : ' + (e.message || e)); }
  }
  async desactiverPush() {
    try {
      const abo = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (abo) { await this.call('DELETE', '/notifications/push/abonnement', { endpoint: abo.endpoint }).catch(() => {}); await abo.unsubscribe(); }
      this.pushActif = false; this.toast('Notifications désactivées sur cet appareil');
    } catch (e: any) { this.toast(e.message); }
  }
  /** À la connexion : si l'appareil est déjà abonné, on le rattache au compte connecté. */
  private async reabonnerPush() {
    if (!this.pushPossible || this.permissionNotif !== 'granted') return;
    try {
      const abo = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (abo) { await this.post('/notifications/push/abonnement', abo.toJSON()); this.pushActif = true; }
    } catch { /* sans gravité */ }
  }

  async logout() {
    const t = this.token;
    // Cet appareil ne doit plus recevoir les notifications du compte qui se déconnecte
    // (avant l'invalidation du jeton, qui rendrait la requête impossible)
    let avant: Promise<any> = Promise.resolve();
    if (t && this.pushPossible) {
      avant = navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription()).then((abo) => {
        if (abo) return fetch(BASE + '/api/notifications/push/abonnement', { method: 'DELETE', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: abo.endpoint }) });
        return undefined;
      }).catch(() => {});
      this.pushActif = false;
    }
    this.token = null; sessionStorage.removeItem('t'); this.setCible(null);
    this.sock?.close(); this.sock = undefined; this.nonLus = 0;
    if (t) avant.then(() => fetch(BASE + '/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + t } })).catch(() => {});
    this.router.navigate(['/login']);
  }
}
