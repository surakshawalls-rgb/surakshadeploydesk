import { Injectable, inject, signal, computed } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { environment } from '../environments/environment';
@Injectable({ providedIn: 'root' })
export class Desk {
  db = inject(SupabaseService).client;
  auth = this.db.auth;
  user = signal('');
  me = signal<any>(null);
  orgs = signal<any[]>([]);
  org = signal('');
  all = signal<any[]>([]);
  requests = signal<any[]>([]);
  apps = computed(() => this.all().filter((a) => a.organization_id === this.org()));
  rows = computed(() => this.requests().filter((q) => q.org_id === this.org()));
  pending = computed(() => this.requests().filter((q) => q.state === 'PENDING_APPROVAL'));
  busy = signal(false);
  message = signal('');
  constructor() {
    this.auth.onAuthStateChange((event, s) => {
      this.user.set(s?.user.email || '');
      if (!s) {
        this.me.set(null);
        this.all.set([]);
        this.requests.set([]);
        this.orgs.set([]);
        this.org.set('');
      } else if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')
        setTimeout(() => this.run(async () => {}), 0);
    });
    setInterval(() => {
      if (this.me() && !this.busy())
        this.refresh().catch(() => this.message.set('Refresh failed. Check your session.'));
    }, 30000);
  }
  async token() {
    return (await this.auth.getSession()).data.session?.access_token;
  }
  async api(path: string, body?: any) {
    const res = await fetch(environment.apiBaseUrl + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + (await this.token()),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok)
      throw Error(
        (await res.json().catch(() => null))?.message || 'Session expired or API unavailable',
      );
    return res.json();
  }
  async refresh() {
    const email = this.user();
    const [me, orgs, apps, requests] = await Promise.all([
      this.api('/me'),
      this.db.from('dd_organizations').select('*').order('name'),
      this.api('/apps'),
      this.api('/history'),
    ]);
    if (email !== this.user()) return;
    if (orgs.error) throw orgs.error;
    this.orgs.set(orgs.data);
    this.me.set(me);
    this.all.set(apps);
    this.requests.set(requests);
    if (!orgs.data.some((o) => o.id === this.org())) this.org.set(orgs.data[0]?.id || '');
  }
  async run(task: () => Promise<unknown>, message = '') {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    try {
      await task();
      if (this.user()) await this.refresh();
      this.message.set(message);
    } catch (e: any) {
      this.message.set(e.message || 'Operation failed');
    } finally {
      this.busy.set(false);
    }
  }
  async verify(code: string) {
    const { data } = await this.auth.mfa.listFactors();
    const factor = data?.totp[0] || data?.all.find((f) => f.factor_type === 'totp');
    if (!factor) throw Error('Enroll an authenticator in Settings first.');
    const { error } = await this.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) throw error;
  }
}
